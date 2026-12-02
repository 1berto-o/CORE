import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import {
  AccountingAccountType,
  AccountingEntryOrigin,
  AccountingEntryStatus,
  AccountingNature,
  Prisma,
} from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  assertNoHierarchyCycle,
  buildBalanceSheet,
  buildIncomeStatement,
  buildTrialBalance,
  computeClosingReclassificationLines,
  EntryLineInput,
  moneyDecimal,
  RawAccountActivity,
  signedNetByNature,
  validateDateRangeNoOverlap,
  validateDoubleEntry,
} from './accounting-engine';
import {
  AccountingCompanyQueryDto,
  CloneChartDto,
  CloseFiscalYearDto,
  ClosePeriodDto,
  CreateAccountDto,
  CreateChartDto,
  CreateEntryDto,
  CreateFiscalYearDto,
  CreateJournalDto,
  CreatePeriodDto,
  EntryQueryDto,
  ReopenPeriodDto,
  ReportQueryDto,
  ReverseEntryDto,
  UpdateAccountDto,
  UpdateChartDto,
  UpdateEntryDto,
  UpdateJournalDto,
} from './dto/accounting.dto';

function toUtcDateOnly(input: string | Date): Date {
  const raw = typeof input === 'string' ? input : input.toISOString();
  const ymd = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    throw new BadRequestException(`Data inválida: ${raw}`);
  }
  return new Date(`${ymd}T00:00:00.000Z`);
}

function splitDebitCreditByNature(
  nature: AccountingNature,
  signed: Prisma.Decimal,
): { debit: Prisma.Decimal; credit: Prisma.Decimal } {
  if (signed.equals(0)) return { debit: d(0), credit: d(0) };
  if (nature === 'DEBIT') {
    return signed.greaterThan(0)
      ? { debit: roundMoney(signed), credit: d(0) }
      : { debit: d(0), credit: roundMoney(signed.abs()) };
  }
  return signed.greaterThan(0)
    ? { debit: d(0), credit: roundMoney(signed) }
    : { debit: roundMoney(signed.abs()), credit: d(0) };
}

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authz: AuthorizationService,
  ) {}

  /* ──────────────────────────────────────────────────────────
   * Multi-Tenant / Multi-Company Security Helpers
   * ────────────────────────────────────────────────────────── */

  async resolveCompanyId(ctx: AuthContext, requestedCompanyId?: string | null): Promise<string> {
    if (requestedCompanyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, requestedCompanyId);
      return requestedCompanyId;
    }
    if (ctx.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, ctx.companyId);
      return ctx.companyId;
    }
    await this.authz.assertOrganizationAccess(ctx.userId, ctx.organizationId);
    const membership = await this.prisma.companyMembership.findFirst({
      where: {
        userId: ctx.userId,
        organizationId: ctx.organizationId,
        status: 'ACTIVE',
        company: { deletedAt: null },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (membership) return membership.companyId;

    const firstCompany = await this.prisma.company.findFirst({
      where: { organizationId: ctx.organizationId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (!firstCompany) {
      throw new BadRequestException('Nenhuma empresa ativa encontrada na organização.');
    }
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, firstCompany.id);
    return firstCompany.id;
  }

  private async assertChartAccess(ctx: AuthContext, chartId: string) {
    const chart = await this.prisma.accountingChart.findFirst({
      where: { id: chartId, organizationId: ctx.organizationId },
    });
    if (!chart) throw new NotFoundException('Plano de contas não encontrado.');
    if (chart.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, chart.companyId);
    } else {
      await this.authz.assertOrganizationAccess(ctx.userId, ctx.organizationId);
    }
    return chart;
  }

  /* ──────────────────────────────────────────────────────────
   * Charts & Accounts (Plano de Contas)
   * ────────────────────────────────────────────────────────── */

  async listCharts(ctx: AuthContext, query: AccountingCompanyQueryDto) {
    const companyId = await this.resolveCompanyId(ctx, query.companyId);
    return this.prisma.accountingChart.findMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ companyId }, { companyId: null, isTemplate: true }],
      },
      orderBy: [{ isTemplate: 'asc' }, { isDefault: 'desc' }, { code: 'asc' }],
      include: { _count: { select: { accounts: true } } },
    });
  }

  async createChart(ctx: AuthContext, dto: CreateChartDto, requestId?: string) {
    const companyId = dto.isTemplate ? null : await this.resolveCompanyId(ctx, dto.companyId);
    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault && companyId) {
        await tx.accountingChart.updateMany({
          where: { organizationId: ctx.organizationId, companyId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.accountingChart.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          code: dto.code.trim(),
          name: dto.name.trim(),
          description: dto.description,
          isTemplate: Boolean(dto.isTemplate),
          isDefault: companyId ? Boolean(dto.isDefault) : false,
          sourceTemplateId: dto.sourceTemplateId,
          createdById: ctx.userId,
        },
      });
    });

    await this.audit.record({
      ctx,
      action: 'accounting.chart.create',
      resourceType: 'accounting_chart',
      resourceId: created.id,
      changes: { after: { code: created.code, companyId: created.companyId } },
      requestId,
    });
    return created;
  }

  async cloneChart(ctx: AuthContext, dto: CloneChartDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    const source = await this.assertChartAccess(ctx, dto.sourceChartId);
    const sourceAccounts = await this.prisma.accountingAccount.findMany({
      where: { chartId: source.id, organizationId: ctx.organizationId },
      orderBy: [{ level: 'asc' }, { code: 'asc' }],
    });

    const cloned = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.accountingChart.updateMany({
          where: { organizationId: ctx.organizationId, companyId, isDefault: true },
          data: { isDefault: false },
        });
      }
      const newChart = await tx.accountingChart.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          code: dto.code.trim(),
          name: dto.name.trim(),
          description: source.description,
          isTemplate: false,
          isDefault: Boolean(dto.isDefault),
          sourceTemplateId: source.id,
          createdById: ctx.userId,
        },
      });

      const oldToNew = new Map<string, string>();
      for (const acc of sourceAccounts) {
        const mappedParent = acc.parentId ? oldToNew.get(acc.parentId) ?? null : null;
        const createdAcc = await tx.accountingAccount.create({
          data: {
            organizationId: ctx.organizationId,
            chartId: newChart.id,
            parentId: mappedParent,
            code: acc.code,
            name: acc.name,
            description: acc.description,
            accountType: acc.accountType,
            nature: acc.nature,
            isAnalytical: acc.isAnalytical,
            level: acc.level,
            allowsCostCenter: acc.allowsCostCenter,
            allowsProject: acc.allowsProject,
            dreGroup: acc.dreGroup,
            balanceGroup: acc.balanceGroup,
            status: acc.status,
          },
        });
        oldToNew.set(acc.id, createdAcc.id);
      }
      return newChart;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.chart.clone',
      resourceType: 'accounting_chart',
      resourceId: cloned.id,
      changes: { after: { code: cloned.code, sourceChartId: source.id, accountsCount: sourceAccounts.length } },
      requestId,
    });
    return cloned;
  }

  async updateChart(ctx: AuthContext, id: string, dto: UpdateChartDto, requestId?: string) {
    const chart = await this.assertChartAccess(ctx, id);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault && chart.companyId) {
        await tx.accountingChart.updateMany({
          where: { organizationId: ctx.organizationId, companyId: chart.companyId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }
      return tx.accountingChart.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: chart.companyId ? dto.isDefault : false } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
    });

    await this.audit.record({
      ctx,
      action: 'accounting.chart.update',
      resourceType: 'accounting_chart',
      resourceId: id,
      changes: { before: { name: chart.name, status: chart.status }, after: dto },
      requestId,
    });
    return updated;
  }

  async listAccounts(ctx: AuthContext, chartId: string, search?: string) {
    await this.assertChartAccess(ctx, chartId);
    return this.prisma.accountingAccount.findMany({
      where: {
        chartId,
        organizationId: ctx.organizationId,
        ...(search?.trim()
          ? {
              OR: [
                { code: { contains: search.trim(), mode: 'insensitive' } },
                { name: { contains: search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { code: 'asc' },
      include: { _count: { select: { entryLines: true, children: true } } },
    });
  }

  async getAccountDetails(ctx: AuthContext, accountId: string) {
    const account = await this.prisma.accountingAccount.findFirst({
      where: { id: accountId, organizationId: ctx.organizationId },
      include: {
        chart: true,
        parent: { select: { id: true, code: true, name: true } },
        children: {
          select: { id: true, code: true, name: true, isAnalytical: true, status: true },
          orderBy: { code: 'asc' },
        },
      },
    });
    if (!account) throw new NotFoundException('Conta contábil não encontrada.');
    if (account.chart.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, account.chart.companyId);
    }

    const [recentLines, balanceRows] = await Promise.all([
      this.prisma.accountingEntryLine.findMany({
        where: {
          accountId,
          organizationId: ctx.organizationId,
          entry: { status: { in: ['POSTED', 'REVERSED'] } },
        },
        orderBy: [{ entry: { competenceDate: 'desc' } }, { entry: { number: 'desc' } }],
        take: 30,
        include: {
          entry: {
            select: {
              id: true,
              number: true,
              competenceDate: true,
              postingDate: true,
              memo: true,
              status: true,
              sourceDocType: true,
              sourceDocNumber: true,
              journal: { select: { code: true, name: true } },
            },
          },
        },
      }),
      this.prisma.accountingAccountBalance.findMany({
        where: { accountId, organizationId: ctx.organizationId },
        include: { period: { select: { id: true, code: true, name: true, status: true, startDate: true } } },
        orderBy: { period: { startDate: 'desc' } },
        take: 12,
      }),
    ]);

    return { account, recentLines, balances: balanceRows };
  }

  async createAccount(ctx: AuthContext, dto: CreateAccountDto, requestId?: string) {
    await this.assertChartAccess(ctx, dto.chartId);
    let level = 1;
    if (dto.parentId) {
      const parent = await this.prisma.accountingAccount.findFirst({
        where: { id: dto.parentId, chartId: dto.chartId, organizationId: ctx.organizationId },
      });
      if (!parent) throw new BadRequestException('Conta pai não pertence ao mesmo plano de contas.');
      if (parent.isAnalytical) {
        throw new BadRequestException('Conta pai deve ser sintética (não analítica).');
      }
      level = parent.level + 1;
    }

    const dup = await this.prisma.accountingAccount.findUnique({
      where: { chartId_code: { chartId: dto.chartId, code: dto.code.trim() } },
    });
    if (dup) throw new ConflictException(`Código contábil ${dto.code} já existe neste plano.`);

    const created = await this.prisma.accountingAccount.create({
      data: {
        organizationId: ctx.organizationId,
        chartId: dto.chartId,
        parentId: dto.parentId ?? null,
        code: dto.code.trim(),
        name: dto.name.trim(),
        description: dto.description,
        accountType: dto.accountType as AccountingAccountType,
        nature: dto.nature as AccountingNature,
        isAnalytical: dto.isAnalytical ?? true,
        level,
        allowsCostCenter: Boolean(dto.allowsCostCenter),
        allowsProject: Boolean(dto.allowsProject),
        dreGroup: dto.dreGroup,
        balanceGroup: dto.balanceGroup,
      },
    });

    await this.audit.record({
      ctx,
      action: 'accounting.account.create',
      resourceType: 'accounting_account',
      resourceId: created.id,
      changes: { after: { code: created.code, name: created.name, isAnalytical: created.isAnalytical } },
      requestId,
    });
    return created;
  }

  async updateAccount(ctx: AuthContext, accountId: string, dto: UpdateAccountDto, requestId?: string) {
    const account = await this.prisma.accountingAccount.findFirst({
      where: { id: accountId, organizationId: ctx.organizationId },
      include: { chart: true },
    });
    if (!account) throw new NotFoundException('Conta contábil não encontrada.');
    if (account.chart.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, account.chart.companyId);
    }

    const postedLinesCount = await this.prisma.accountingEntryLine.count({
      where: { accountId, entry: { status: { in: ['POSTED', 'REVERSED'] } } },
    });

    if (dto.isAnalytical === false && account.isAnalytical && postedLinesCount > 0) {
      throw new ConflictException('Conta já possui lançamentos contabilizados e não pode se tornar sintética.');
    }
    if (dto.isAnalytical === true && !account.isAnalytical) {
      const childCount = await this.prisma.accountingAccount.count({ where: { parentId: accountId } });
      if (childCount > 0) {
        throw new ConflictException('Conta sintética possui subcontas e não pode se tornar analítica.');
      }
    }

    let level = account.level;
    if (dto.parentId !== undefined && dto.parentId !== account.parentId) {
      const allAccounts = await this.prisma.accountingAccount.findMany({
        where: { chartId: account.chartId, organizationId: ctx.organizationId },
        select: { id: true, parentId: true, isAnalytical: true, level: true },
      });
      const parentMap = new Map<string, string | null>(allAccounts.map((a) => [a.id, a.parentId]));
      try {
        assertNoHierarchyCycle(accountId, dto.parentId, parentMap);
      } catch (err) {
        throw new BadRequestException((err as Error).message);
      }
      if (dto.parentId) {
        const newParent = allAccounts.find((a) => a.id === dto.parentId);
        if (!newParent) throw new BadRequestException('Conta pai não pertence ao plano de contas.');
        if (newParent.isAnalytical) throw new BadRequestException('Conta pai deve ser sintética.');
        level = newParent.level + 1;
      } else {
        level = 1;
      }
    }

    if (dto.status === 'INACTIVE') {
      const activeChildren = await this.prisma.accountingAccount.count({
        where: { parentId: accountId, status: 'ACTIVE' },
      });
      if (activeChildren > 0) {
        throw new ConflictException('Inative as subcontas ativas antes de inativar a conta pai.');
      }
    }

    const updated = await this.prisma.accountingAccount.update({
      where: { id: accountId },
      data: {
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.accountType !== undefined ? { accountType: dto.accountType as AccountingAccountType } : {}),
        ...(dto.nature !== undefined ? { nature: dto.nature as AccountingNature } : {}),
        ...(dto.isAnalytical !== undefined ? { isAnalytical: dto.isAnalytical } : {}),
        ...(dto.allowsCostCenter !== undefined ? { allowsCostCenter: dto.allowsCostCenter } : {}),
        ...(dto.allowsProject !== undefined ? { allowsProject: dto.allowsProject } : {}),
        ...(dto.dreGroup !== undefined ? { dreGroup: dto.dreGroup } : {}),
        ...(dto.balanceGroup !== undefined ? { balanceGroup: dto.balanceGroup } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        level,
      },
    });

    await this.audit.record({
      ctx,
      action: 'accounting.account.update',
      resourceType: 'accounting_account',
      resourceId: accountId,
      changes: { before: { name: account.name, status: account.status }, after: dto },
      requestId,
    });
    return updated;
  }

  async deleteAccount(ctx: AuthContext, accountId: string, requestId?: string) {
    const account = await this.prisma.accountingAccount.findFirst({
      where: { id: accountId, organizationId: ctx.organizationId },
      include: { chart: true },
    });
    if (!account) throw new NotFoundException('Conta contábil não encontrada.');
    if (account.chart.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, account.chart.companyId);
    }

    const [childCount, linesCount, rulesCount] = await Promise.all([
      this.prisma.accountingAccount.count({ where: { parentId: accountId } }),
      this.prisma.accountingEntryLine.count({ where: { accountId } }),
      this.prisma.accountingPostingRule.count({
        where: { OR: [{ debitAccountId: accountId }, { creditAccountId: accountId }] },
      }),
    ]);

    if (childCount > 0) throw new ConflictException('Conta possui subcontas vinculadas.');
    if (linesCount > 0) throw new ConflictException('Contas utilizadas em lançamentos não podem ser excluídas. Utilize inativação.');
    if (rulesCount > 0) throw new ConflictException('Conta vinculada a regras de contabilização.');

    await this.prisma.accountingAccount.delete({ where: { id: accountId } });
    await this.audit.record({
      ctx,
      action: 'accounting.account.delete',
      resourceType: 'accounting_account',
      resourceId: accountId,
      changes: { before: { code: account.code, name: account.name } },
      requestId,
    });
    return { deleted: true };
  }

  /* ──────────────────────────────────────────────────────────
   * Fiscal Years & Accounting Periods (Exercícios & Períodos)
   * ────────────────────────────────────────────────────────── */

  async listFiscalYears(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.accountingFiscalYear.findMany({
      where: { organizationId: ctx.organizationId, companyId },
      orderBy: { startDate: 'desc' },
      include: {
        periods: {
          orderBy: { periodNumber: 'asc' },
          include: {
            history: { orderBy: { createdAt: 'desc' }, take: 5 },
          },
        },
        closing: true,
      },
    });
  }

  async createFiscalYear(ctx: AuthContext, dto: CreateFiscalYearDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    const startDate = toUtcDateOnly(dto.startDate);
    const endDate = toUtcDateOnly(dto.endDate);

    const existing = await this.prisma.accountingFiscalYear.findMany({
      where: { organizationId: ctx.organizationId, companyId },
      select: { id: true, code: true, startDate: true, endDate: true },
    });
    try {
      validateDateRangeNoOverlap(startDate, endDate, existing);
    } catch (err) {
      throw new ConflictException((err as Error).message);
    }

    const dupCode = existing.find((e) => e.code === dto.code.trim());
    if (dupCode) throw new ConflictException(`Exercício ${dto.code} já existe.`);

    const created = await this.prisma.$transaction(async (tx) => {
      const fy = await tx.accountingFiscalYear.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          code: dto.code.trim(),
          name: dto.name.trim(),
          startDate,
          endDate,
          status: 'OPEN',
          createdById: ctx.userId,
        },
      });

      if (dto.generateMonthlyPeriods !== false) {
        const startYear = startDate.getUTCFullYear();
        const startMonth = startDate.getUTCMonth();
        const endYear = endDate.getUTCFullYear();
        const endMonth = endDate.getUTCMonth();
        const totalMonths = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;

        for (let i = 0; i < totalMonths && i < 24; i++) {
          const y = startYear + Math.floor((startMonth + i) / 12);
          const m = (startMonth + i) % 12;
          const pStart = new Date(Date.UTC(y, m, 1));
          const pEnd = new Date(Date.UTC(y, m + 1, 0));
          const clampedStart = pStart < startDate ? startDate : pStart;
          const clampedEnd = pEnd > endDate ? endDate : pEnd;
          if (clampedStart > clampedEnd) continue;

          const mm = String(m + 1).padStart(2, '0');
          const period = await tx.accountingPeriod.create({
            data: {
              organizationId: ctx.organizationId,
              companyId,
              fiscalYearId: fy.id,
              periodNumber: i + 1,
              code: `${y}-${mm}`,
              name: `${mm}/${y}`,
              startDate: clampedStart,
              endDate: clampedEnd,
              status: 'OPEN',
            },
          });
          await tx.accountingPeriodHistory.create({
            data: {
              organizationId: ctx.organizationId,
              periodId: period.id,
              action: 'OPENED',
              toStatus: 'OPEN',
              reason: `Geração automática no exercício ${fy.code}`,
              actorUserId: ctx.userId,
            },
          });
        }
      }

      return tx.accountingFiscalYear.findUniqueOrThrow({
        where: { id: fy.id },
        include: { periods: { orderBy: { periodNumber: 'asc' } } },
      });
    });

    await this.audit.record({
      ctx,
      action: 'accounting.fiscal_year.create',
      resourceType: 'accounting_fiscal_year',
      resourceId: created.id,
      changes: { after: { code: created.code, periodsCount: created.periods.length } },
      requestId,
    });
    return created;
  }

  async listPeriods(ctx: AuthContext, requestedCompanyId?: string, fiscalYearId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.accountingPeriod.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(fiscalYearId ? { fiscalYearId } : {}),
      },
      orderBy: [{ startDate: 'asc' }],
      include: {
        fiscalYear: { select: { id: true, code: true, name: true, status: true } },
        history: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
  }

  async createPeriod(ctx: AuthContext, dto: CreatePeriodDto, requestId?: string) {
    const fy = await this.prisma.accountingFiscalYear.findFirst({
      where: { id: dto.fiscalYearId, organizationId: ctx.organizationId },
    });
    if (!fy) throw new NotFoundException('Exercício fiscal não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, fy.companyId);
    if (fy.status === 'CLOSED') {
      throw new ConflictException('Exercício fiscal já está encerrado.');
    }

    const startDate = toUtcDateOnly(dto.startDate);
    const endDate = toUtcDateOnly(dto.endDate);
    if (startDate < fy.startDate || endDate > fy.endDate) {
      throw new BadRequestException('Datas do período devem estar dentro do intervalo do exercício fiscal.');
    }

    const existing = await this.prisma.accountingPeriod.findMany({
      where: { organizationId: ctx.organizationId, companyId: fy.companyId },
      select: { id: true, code: true, startDate: true, endDate: true },
    });
    try {
      validateDateRangeNoOverlap(startDate, endDate, existing);
    } catch (err) {
      throw new ConflictException((err as Error).message);
    }

    const period = await this.prisma.$transaction(async (tx) => {
      const p = await tx.accountingPeriod.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: fy.companyId,
          fiscalYearId: fy.id,
          periodNumber: dto.periodNumber,
          code: dto.code.trim(),
          name: dto.name.trim(),
          startDate,
          endDate,
          status: 'OPEN',
        },
      });
      await tx.accountingPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: p.id,
          action: 'OPENED',
          toStatus: 'OPEN',
          reason: 'Criação manual de período contábil',
          actorUserId: ctx.userId,
        },
      });
      return p;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.period.create',
      resourceType: 'accounting_period',
      resourceId: period.id,
      changes: { after: { code: period.code } },
      requestId,
    });
    return period;
  }

  async closePeriod(ctx: AuthContext, periodId: string, dto: ClosePeriodDto, requestId?: string) {
    const period = await this.prisma.accountingPeriod.findFirst({
      where: { id: periodId, organizationId: ctx.organizationId },
      include: { fiscalYear: true },
    });
    if (!period) throw new NotFoundException('Período contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, period.companyId);

    if (period.status === 'CLOSED') {
      throw new ConflictException('Período contábil já está fechado.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const draftCount = await tx.accountingEntry.count({
        where: { periodId: period.id, status: 'DRAFT' },
      });
      if (draftCount > 0) {
        throw new ConflictException(
          `Não é possível fechar o período ${period.code}: há ${draftCount} lançamento(s) em rascunho pendente(s).`,
        );
      }

      const pendingIntegrations = await tx.accountingIntegration.count({
        where: {
          organizationId: ctx.organizationId,
          companyId: period.companyId,
          status: { in: ['PENDING', 'FAILED', 'RETRY'] },
          createdAt: { gte: period.startDate, lte: new Date(period.endDate.getTime() + 86_399_999) },
        },
      });
      if (pendingIntegrations > 0) {
        throw new ConflictException(
          `Existem ${pendingIntegrations} integração(ões) contábil(is) pendente(s)/com falha no período ${period.code}. Reprocesse ou ignore antes do fechamento.`,
        );
      }

      const lines = await tx.accountingEntryLine.findMany({
        where: {
          organizationId: ctx.organizationId,
          entry: { periodId: period.id, status: { in: ['POSTED', 'REVERSED'] } },
        },
      });
      let sumD = d(0);
      let sumC = d(0);
      for (const l of lines) {
        if (l.nature === 'DEBIT') sumD = roundMoney(sumD.plus(l.amount));
        else sumC = roundMoney(sumC.plus(l.amount));
      }
      if (!sumD.equals(sumC)) {
        throw new UnprocessableEntityException(
          `Desequilíbrio detectado no período ${period.code}: Débitos ${sumD.toFixed(2)} ≠ Créditos ${sumC.toFixed(2)}.`,
        );
      }

      await this.rebuildFiscalYearBalancesTx(tx, ctx.organizationId, period.companyId, period.fiscalYearId);

      const updated = await tx.accountingPeriod.update({
        where: { id: period.id },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: ctx.userId,
        },
      });

      await tx.accountingPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: period.id,
          action: 'CLOSED',
          fromStatus: period.status,
          toStatus: 'CLOSED',
          reason: dto.reason?.trim() || 'Fechamento mensal de período contábil',
          actorUserId: ctx.userId,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.ACCOUNTING_PERIOD_CLOSED,
        aggregateType: 'accounting_period',
        aggregateId: period.id,
        idempotencyKey: `acct.period.closed:${period.id}:${Date.now()}`,
        payload: {
          companyId: period.companyId,
          periodId: period.id,
          code: period.code,
          totalDebit: sumD.toFixed(4),
          totalCredit: sumC.toFixed(4),
        },
        tx,
      });

      return updated;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.period.close',
      resourceType: 'accounting_period',
      resourceId: period.id,
      changes: { before: { status: period.status }, after: { status: 'CLOSED', reason: dto.reason } },
      requestId,
    });
    return result;
  }

  async reopenPeriod(ctx: AuthContext, periodId: string, dto: ReopenPeriodDto, requestId?: string) {
    const period = await this.prisma.accountingPeriod.findFirst({
      where: { id: periodId, organizationId: ctx.organizationId },
      include: { fiscalYear: true },
    });
    if (!period) throw new NotFoundException('Período contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, period.companyId);

    if (period.status === 'OPEN') {
      throw new ConflictException('Período já está aberto.');
    }
    if (period.fiscalYear.status === 'CLOSED') {
      throw new ConflictException('Não é possível reabrir um período cujo exercício fiscal já foi encerrado.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.accountingPeriod.update({
        where: { id: period.id },
        data: {
          status: 'OPEN',
          reopenedAt: new Date(),
          reopenedById: ctx.userId,
          reopenReason: dto.reason.trim(),
        },
      });
      await tx.accountingPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: period.id,
          action: 'REOPENED',
          fromStatus: period.status,
          toStatus: 'OPEN',
          reason: dto.reason.trim(),
          actorUserId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.ACCOUNTING_PERIOD_REOPENED,
        aggregateType: 'accounting_period',
        aggregateId: period.id,
        idempotencyKey: `acct.period.reopened:${period.id}:${Date.now()}`,
        payload: { companyId: period.companyId, periodId: period.id, code: period.code, reason: dto.reason.trim() },
        tx,
      });
      return res;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.period.reopen',
      resourceType: 'accounting_period',
      resourceId: period.id,
      changes: { before: { status: period.status }, after: { status: 'OPEN', reason: dto.reason } },
      requestId,
    });
    return updated;
  }

  /* ──────────────────────────────────────────────────────────
   * Journals (Diários)
   * ────────────────────────────────────────────────────────── */

  async listJournals(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.accountingJournal.findMany({
      where: { organizationId: ctx.organizationId, companyId },
      orderBy: { code: 'asc' },
    });
  }

  async createJournal(ctx: AuthContext, dto: CreateJournalDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    const dup = await this.prisma.accountingJournal.findUnique({
      where: {
        organizationId_companyId_code: {
          organizationId: ctx.organizationId,
          companyId,
          code: dto.code.trim(),
        },
      },
    });
    if (dup) throw new ConflictException(`Diário ${dto.code} já existe nesta empresa.`);

    const created = await this.prisma.accountingJournal.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        code: dto.code.trim(),
        name: dto.name.trim(),
        journalType: dto.journalType,
        description: dto.description,
        status: 'ACTIVE',
      },
    });

    await this.audit.record({
      ctx,
      action: 'accounting.journal.create',
      resourceType: 'accounting_journal',
      resourceId: created.id,
      changes: { after: { code: created.code, journalType: created.journalType } },
      requestId,
    });
    return created;
  }

  async updateJournal(ctx: AuthContext, id: string, dto: UpdateJournalDto, requestId?: string) {
    const journal = await this.prisma.accountingJournal.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!journal) throw new NotFoundException('Diário não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, journal.companyId);

    const updated = await this.prisma.accountingJournal.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.isActive !== undefined ? { status: dto.isActive ? 'ACTIVE' : 'INACTIVE' } : {}),
      },
    });

    await this.audit.record({
      ctx,
      action: 'accounting.journal.update',
      resourceType: 'accounting_journal',
      resourceId: id,
      changes: { before: { name: journal.name, status: journal.status }, after: dto },
      requestId,
    });
    return updated;
  }

  /* ──────────────────────────────────────────────────────────
   * Entries, Atomic Double-Entry Posting & Reversal
   * ────────────────────────────────────────────────────────── */

  async listEntries(ctx: AuthContext, query: EntryQueryDto) {
    const companyId = await this.resolveCompanyId(ctx, query.companyId);
    const { page, pageSize } = normalizePagination(query);

    const where: Prisma.AccountingEntryWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.periodId ? { periodId: query.periodId } : {}),
      ...(query.journalId ? { journalId: query.journalId } : {}),
      ...(query.status ? { status: query.status as AccountingEntryStatus } : {}),
      ...(query.originModule ? { sourceModule: query.originModule } : {}),
      ...(query.accountId ? { lines: { some: { accountId: query.accountId } } } : {}),
      ...((query.from || query.to)
        ? {
            competenceDate: {
              ...(query.from ? { gte: toUtcDateOnly(query.from) } : {}),
              ...(query.to ? { lte: toUtcDateOnly(query.to) } : {}),
            },
          }
        : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { number: { contains: query.search.trim(), mode: 'insensitive' } },
              { memo: { contains: query.search.trim(), mode: 'insensitive' } },
              { sourceDocNumber: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.accountingEntry.findMany({
        where,
        orderBy: [{ competenceDate: 'desc' }, { number: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          journal: { select: { id: true, code: true, name: true } },
          period: { select: { id: true, code: true, name: true, status: true } },
          reversalRecord: { select: { id: true, reversalEntryId: true, reason: true } },
          reversedRecord: { select: { id: true, originalEntryId: true, reason: true } },
          _count: { select: { lines: true } },
        },
      }),
      this.prisma.accountingEntry.count({ where }),
    ]);

    return { items, pagination: buildPagination(page, pageSize, total) };
  }

  async getEntry(ctx: AuthContext, id: string) {
    const entry = await this.prisma.accountingEntry.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        company: { select: { id: true, tradeName: true, legalName: true } },
        journal: { select: { id: true, code: true, name: true, journalType: true } },
        period: { select: { id: true, code: true, name: true, status: true } },
        fiscalYear: { select: { id: true, code: true, name: true, status: true } },
        reversalRecord: {
          include: { reversalEntry: { select: { id: true, number: true, competenceDate: true } } },
        },
        reversedRecord: {
          include: { originalEntry: { select: { id: true, number: true, competenceDate: true } } },
        },
        integrations: { select: { id: true, eventType: true, sourceDocType: true, sourceDocId: true, status: true } },
        lines: {
          orderBy: { lineNumber: 'asc' },
          include: {
            account: { select: { id: true, code: true, name: true, nature: true, accountType: true, isAnalytical: true } },
          },
        },
      },
    });
    if (!entry) throw new NotFoundException('Lançamento contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, entry.companyId);

    // Enrich dimension names (costCenter, department, project, contract, partner, branch) cleanly
    const ccIds = [...new Set(entry.lines.map((l) => l.costCenterId).filter(Boolean) as string[])];
    const projIds = [...new Set(entry.lines.map((l) => l.projectId).filter(Boolean) as string[])];
    const deptIds = [...new Set(entry.lines.map((l) => l.departmentId).filter(Boolean) as string[])];
    const contractIds = [...new Set(entry.lines.map((l) => l.contractId).filter(Boolean) as string[])];
    const partnerIds = [...new Set(entry.lines.map((l) => l.partnerId).filter(Boolean) as string[])];

    const [ccs, projs, depts, contracts, partners] = await Promise.all([
      ccIds.length ? this.prisma.costCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } }) : [],
      projIds.length ? this.prisma.project.findMany({ where: { id: { in: projIds } }, select: { id: true, number: true, name: true } }) : [],
      deptIds.length ? this.prisma.hrDepartment.findMany({ where: { id: { in: deptIds } }, select: { id: true, code: true, name: true } }) : [],
      contractIds.length ? this.prisma.contract.findMany({ where: { id: { in: contractIds } }, select: { id: true, number: true, title: true } }) : [],
      partnerIds.length ? this.prisma.businessPartner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, legalName: true, tradeName: true } }) : [],
    ]);

    const ccMap = new Map(ccs.map((x) => [x.id, x]));
    const projMap = new Map(projs.map((x) => [x.id, x]));
    const deptMap = new Map(depts.map((x) => [x.id, x]));
    const contractMap = new Map(contracts.map((x) => [x.id, x]));
    const partnerMap = new Map(partners.map((x) => [x.id, x]));

    return {
      ...entry,
      lines: entry.lines.map((l) => ({
        ...l,
        costCenter: l.costCenterId ? ccMap.get(l.costCenterId) ?? null : null,
        project: l.projectId ? projMap.get(l.projectId) ?? null : null,
        department: l.departmentId ? deptMap.get(l.departmentId) ?? null : null,
        contract: l.contractId ? contractMap.get(l.contractId) ?? null : null,
        partner: l.partnerId ? partnerMap.get(l.partnerId) ?? null : null,
      })),
    };
  }

  private async resolvePeriodForCompetenceTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId: string,
    competenceDate: Date,
    explicitPeriodId?: string,
    requireOpen = true,
  ) {
    if (explicitPeriodId) {
      const p = await tx.accountingPeriod.findFirst({
        where: { id: explicitPeriodId, organizationId, companyId },
        include: { fiscalYear: true },
      });
      if (!p) throw new BadRequestException('Período contábil não encontrado para esta empresa.');
      if (competenceDate < p.startDate || competenceDate > p.endDate) {
        throw new BadRequestException(
          `Data de competência (${competenceDate.toISOString().slice(0, 10)}) fora do intervalo do período ${p.code}.`,
        );
      }
      if (requireOpen && (p.status !== 'OPEN' || p.fiscalYear.status !== 'OPEN')) {
        throw new ConflictException(`Período ${p.code} está fechado e não aceita novos lançamentos.`);
      }
      return p;
    }

    const p = await tx.accountingPeriod.findFirst({
      where: {
        organizationId,
        companyId,
        startDate: { lte: competenceDate },
        endDate: { gte: competenceDate },
      },
      include: { fiscalYear: true },
    });
    if (!p) {
      throw new BadRequestException(
        `Nenhum período contábil configurado para a competência ${competenceDate.toISOString().slice(0, 10)}.`,
      );
    }
    if (requireOpen && (p.status !== 'OPEN' || p.fiscalYear.status !== 'OPEN')) {
      throw new ConflictException(`Período ${p.code} está fechado e não aceita lançamentos.`);
    }
    return p;
  }

  private async validateLinesAccountsAndDimensionsTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId: string,
    lines: EntryLineInput[],
    requireBalanced: boolean,
  ) {
    if (!lines || lines.length < 2) {
      throw new BadRequestException('Lançamento exige pelo menos duas linhas.');
    }

    const accountIds = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await tx.accountingAccount.findMany({
      where: { id: { in: accountIds }, organizationId },
      include: { chart: { select: { id: true, companyId: true, status: true } } },
    });
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const acc = accMap.get(l.accountId);
      if (!acc) {
        throw new BadRequestException(`Linha ${i + 1}: conta contábil inválida ou de outra organização.`);
      }
      if (acc.chart.companyId && acc.chart.companyId !== companyId) {
        throw new BadRequestException(`Linha ${i + 1}: conta ${acc.code} pertence a outra empresa.`);
      }
      if (acc.chart.status !== 'ACTIVE' || acc.status !== 'ACTIVE') {
        throw new ConflictException(`Linha ${i + 1}: conta ${acc.code} ou seu plano encontra-se inativo.`);
      }
      if (!acc.isAnalytical) {
        throw new BadRequestException(
          `Linha ${i + 1}: conta sintética (${acc.code} - ${acc.name}) não pode receber lançamentos diretamente.`,
        );
      }
      let amt: Prisma.Decimal;
      try {
        amt = moneyDecimal(l.amount);
      } catch {
        throw new BadRequestException(`Linha ${i + 1}: valor inválido.`);
      }
      if (!amt.isFinite() || amt.lessThanOrEqualTo(0)) {
        throw new BadRequestException(`Linha ${i + 1}: valor deve ser positivo.`);
      }
    }

    const costCenterIds = [...new Set(lines.map((l) => l.costCenterId).filter(Boolean) as string[])];
    if (costCenterIds.length) {
      const cnt = await tx.costCenter.count({ where: { id: { in: costCenterIds }, organizationId } });
      if (cnt !== costCenterIds.length) throw new BadRequestException('Centro de custo inválido para esta organização.');
    }
    const departmentIds = [...new Set(lines.map((l) => l.departmentId).filter(Boolean) as string[])];
    if (departmentIds.length) {
      const cnt = await tx.hrDepartment.count({ where: { id: { in: departmentIds }, organizationId } });
      if (cnt !== departmentIds.length) throw new BadRequestException('Departamento inválido para esta organização.');
    }
    const projectIds = [...new Set(lines.map((l) => l.projectId).filter(Boolean) as string[])];
    if (projectIds.length) {
      const cnt = await tx.project.count({ where: { id: { in: projectIds }, organizationId } });
      if (cnt !== projectIds.length) throw new BadRequestException('Projeto inválido para esta organização.');
    }
    const contractIds = [...new Set(lines.map((l) => l.contractId).filter(Boolean) as string[])];
    if (contractIds.length) {
      const cnt = await tx.contract.count({ where: { id: { in: contractIds }, organizationId } });
      if (cnt !== contractIds.length) throw new BadRequestException('Contrato inválido para esta organização.');
    }
    const partnerIds = [...new Set(lines.map((l) => l.partnerId).filter(Boolean) as string[])];
    if (partnerIds.length) {
      const cnt = await tx.businessPartner.count({ where: { id: { in: partnerIds }, organizationId } });
      if (cnt !== partnerIds.length) throw new BadRequestException('Parceiro inválido para esta organização.');
    }
    const branchIds = [...new Set(lines.map((l) => l.branchId).filter(Boolean) as string[])];
    if (branchIds.length) {
      const cnt = await tx.branch.count({ where: { id: { in: branchIds }, organizationId, companyId } });
      if (cnt !== branchIds.length) throw new BadRequestException('Filial inválida para esta empresa.');
    }

    const check = validateDoubleEntry(lines);
    if (requireBalanced && !check.valid) {
      throw new UnprocessableEntityException(check.errors.join(' '));
    }
    return { check, accMap };
  }

  async createEntry(ctx: AuthContext, dto: CreateEntryDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);

    if (dto.idempotencyKey) {
      const existing = await this.prisma.accountingEntry.findFirst({
        where: { organizationId: ctx.organizationId, idempotencyKey: dto.idempotencyKey },
        include: { lines: true },
      });
      if (existing) return existing;
    }

    const competenceDate = toUtcDateOnly(dto.competenceDate);
    const documentDate = toUtcDateOnly(dto.documentDate);
    const postingDate = dto.postingDate ? toUtcDateOnly(dto.postingDate) : competenceDate;

    const entry = await this.prisma.$transaction(async (tx) => {
      const journal = await tx.accountingJournal.findFirst({
        where: { id: dto.journalId, organizationId: ctx.organizationId, companyId, status: 'ACTIVE' },
      });
      if (!journal) throw new BadRequestException('Diário contábil inválido ou inativo para esta empresa.');

      if (dto.branchId) {
        const br = await tx.branch.findFirst({
          where: { id: dto.branchId, organizationId: ctx.organizationId, companyId },
        });
        if (!br) throw new BadRequestException('Filial inválida para esta empresa.');
      }

      const period = await this.resolvePeriodForCompetenceTx(
        tx,
        ctx.organizationId,
        companyId,
        competenceDate,
        dto.periodId,
        true,
      );

      const { check } = await this.validateLinesAccountsAndDimensionsTx(
        tx,
        ctx.organizationId,
        companyId,
        dto.lines,
        Boolean(dto.postImmediately),
      );

      const number = await this.numbers.next(ctx.organizationId, companyId, 'ACCOUNTING_ENTRY', tx);
      const created = await tx.accountingEntry.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? null,
          journalId: journal.id,
          periodId: period.id,
          fiscalYearId: period.fiscalYearId,
          number,
          entryOrigin: 'MANUAL',
          status: 'DRAFT',
          documentDate,
          competenceDate,
          postingDate,
          memo: dto.memo.trim(),
          currency: dto.currency || 'BRL',
          totalDebit: check.totalDebit,
          totalCredit: check.totalCredit,
          sourceModule: 'ACCOUNTING',
          sourceDocType: dto.sourceDocType,
          sourceDocId: dto.sourceDocId,
          sourceDocNumber: dto.sourceDocNumber,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          lines: {
            create: dto.lines.map((l, idx) => ({
              organizationId: ctx.organizationId,
              companyId,
              lineNumber: idx + 1,
              accountId: l.accountId,
              nature: l.nature as AccountingNature,
              amount: moneyDecimal(l.amount),
              memo: l.memo?.trim() || null,
              costCenterId: l.costCenterId ?? null,
              departmentId: l.departmentId ?? null,
              projectId: l.projectId ?? null,
              contractId: l.contractId ?? null,
              partnerId: l.partnerId ?? null,
              branchId: l.branchId ?? null,
            })),
          },
        },
        include: { lines: { orderBy: { lineNumber: 'asc' } } },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.ACCOUNTING_ENTRY_CREATED,
        aggregateType: 'accounting_entry',
        aggregateId: created.id,
        idempotencyKey: `acct.entry.created:${created.id}`,
        payload: {
          companyId,
          entryId: created.id,
          number: created.number,
          totalDebit: check.totalDebit.toFixed(4),
          totalCredit: check.totalCredit.toFixed(4),
        },
        tx,
      });

      if (dto.postImmediately) {
        return this.postEntryTx(tx, ctx, created.id, requestId);
      }
      return created;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.entry.create',
      resourceType: 'accounting_entry',
      resourceId: entry.id,
      changes: { after: { number: entry.number, status: entry.status, totalDebit: entry.totalDebit.toString() } },
      requestId,
    });
    return entry;
  }

  async updateEntry(ctx: AuthContext, id: string, dto: UpdateEntryDto, requestId?: string) {
    const existing = await this.prisma.accountingEntry.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { lines: true },
    });
    if (!existing) throw new NotFoundException('Lançamento contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, existing.companyId);

    if (existing.status !== 'DRAFT') {
      throw new ConflictException('Lançamentos contabilizados são imutáveis. Utilize estorno para correções.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const competenceDate = dto.competenceDate ? toUtcDateOnly(dto.competenceDate) : existing.competenceDate;
      const documentDate = dto.documentDate ? toUtcDateOnly(dto.documentDate) : existing.documentDate;
      const postingDate = dto.postingDate ? toUtcDateOnly(dto.postingDate) : existing.postingDate;

      if (dto.journalId) {
        const j = await tx.accountingJournal.findFirst({
          where: { id: dto.journalId, organizationId: ctx.organizationId, companyId: existing.companyId, status: 'ACTIVE' },
        });
        if (!j) throw new BadRequestException('Diário inválido ou inativo.');
      }

      const period = await this.resolvePeriodForCompetenceTx(
        tx,
        ctx.organizationId,
        existing.companyId,
        competenceDate,
        undefined,
        true,
      );

      let totalDebit = existing.totalDebit;
      let totalCredit = existing.totalCredit;

      if (dto.lines) {
        const { check } = await this.validateLinesAccountsAndDimensionsTx(
          tx,
          ctx.organizationId,
          existing.companyId,
          dto.lines,
          false,
        );
        totalDebit = check.totalDebit;
        totalCredit = check.totalCredit;

        await tx.accountingEntryLine.deleteMany({ where: { entryId: id } });
        await tx.accountingEntryLine.createMany({
          data: dto.lines.map((l, idx) => ({
            organizationId: ctx.organizationId,
            companyId: existing.companyId,
            entryId: id,
            lineNumber: idx + 1,
            accountId: l.accountId,
            nature: l.nature as AccountingNature,
            amount: moneyDecimal(l.amount),
            memo: l.memo?.trim() || null,
            costCenterId: l.costCenterId ?? null,
            departmentId: l.departmentId ?? null,
            projectId: l.projectId ?? null,
            contractId: l.contractId ?? null,
            partnerId: l.partnerId ?? null,
            branchId: l.branchId ?? null,
          })),
        });
      }

      return tx.accountingEntry.update({
        where: { id },
        data: {
          ...(dto.journalId ? { journalId: dto.journalId } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          periodId: period.id,
          fiscalYearId: period.fiscalYearId,
          documentDate,
          competenceDate,
          postingDate,
          ...(dto.memo !== undefined ? { memo: dto.memo.trim() } : {}),
          totalDebit,
          totalCredit,
          version: { increment: 1 },
        },
        include: { lines: { orderBy: { lineNumber: 'asc' } } },
      });
    });

    await this.audit.record({
      ctx,
      action: 'accounting.entry.update',
      resourceType: 'accounting_entry',
      resourceId: id,
      changes: { after: { memo: updated.memo, totalDebit: updated.totalDebit.toString() } },
      requestId,
    });
    return updated;
  }

  async deleteEntry(ctx: AuthContext, id: string, requestId?: string) {
    const existing = await this.prisma.accountingEntry.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Lançamento contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, existing.companyId);

    if (existing.status !== 'DRAFT') {
      throw new ConflictException('Lançamentos contabilizados não podem ser excluídos. Utilize estorno.');
    }

    await this.prisma.accountingEntry.delete({ where: { id } });
    await this.audit.record({
      ctx,
      action: 'accounting.entry.delete_draft',
      resourceType: 'accounting_entry',
      resourceId: id,
      changes: { before: { number: existing.number, status: existing.status } },
      requestId,
    });
    return { deleted: true };
  }

  async postEntry(ctx: AuthContext, id: string, requestId?: string) {
    const existing = await this.prisma.accountingEntry.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true, companyId: true },
    });
    if (!existing) throw new NotFoundException('Lançamento contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, existing.companyId);

    const posted = await this.prisma.$transaction((tx) => this.postEntryTx(tx, ctx, id, requestId));
    await this.audit.record({
      ctx,
      action: 'accounting.entry.post',
      resourceType: 'accounting_entry',
      resourceId: posted.id,
      changes: { after: { number: posted.number, status: posted.status, totalDebit: posted.totalDebit.toString() } },
      requestId,
    });
    return posted;
  }

  async postEntryTx(
    tx: Prisma.TransactionClient,
    ctx: { userId: string | null; organizationId: string },
    entryId: string,
    _requestId?: string,
  ) {
    const entry = await tx.accountingEntry.findFirst({
      where: { id: entryId, organizationId: ctx.organizationId },
      include: { lines: { orderBy: { lineNumber: 'asc' } }, period: { include: { fiscalYear: true } } },
    });
    if (!entry) throw new NotFoundException('Lançamento não encontrado.');
    if (entry.status !== 'DRAFT') {
      throw new ConflictException(`Lançamento ${entry.number} já está com status ${entry.status}.`);
    }

    await this.resolvePeriodForCompetenceTx(
      tx,
      ctx.organizationId,
      entry.companyId,
      entry.competenceDate,
      entry.periodId,
      true,
    );

    const { check, accMap } = await this.validateLinesAccountsAndDimensionsTx(
      tx,
      ctx.organizationId,
      entry.companyId,
      entry.lines.map((l) => ({
        accountId: l.accountId,
        nature: l.nature,
        amount: l.amount,
        memo: l.memo,
        costCenterId: l.costCenterId,
        departmentId: l.departmentId,
        projectId: l.projectId,
        contractId: l.contractId,
        partnerId: l.partnerId,
        branchId: l.branchId,
      })),
      true,
    );

    const claimed = await tx.accountingEntry.updateMany({
      where: { id: entryId, status: 'DRAFT', version: entry.version },
      data: {
        status: 'POSTED',
        postedAt: new Date(),
        postedById: ctx.userId,
        totalDebit: check.totalDebit,
        totalCredit: check.totalCredit,
        version: { increment: 1 },
      },
    });
    if (claimed.count === 0) {
      throw new ConflictException('Conflito de concorrência: lançamento já contabilizado ou alterado.');
    }

    await this.applyLinesToBalancesTx(
      tx,
      ctx.organizationId,
      entry.companyId,
      entry.period.fiscalYearId,
      entry.periodId,
      entry.lines.map((l) => ({
        accountId: l.accountId,
        nature: l.nature,
        amount: l.amount,
        accountNature: accMap.get(l.accountId)!.nature,
      })),
    );

    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.ACCOUNTING_ENTRY_POSTED,
      aggregateType: 'accounting_entry',
      aggregateId: entry.id,
      idempotencyKey: `acct.entry.posted:${entry.id}`,
      payload: {
        companyId: entry.companyId,
        entryId: entry.id,
        number: entry.number,
        periodId: entry.periodId,
        totalDebit: check.totalDebit.toFixed(4),
        totalCredit: check.totalCredit.toFixed(4),
      },
      tx,
    });

    return tx.accountingEntry.findUniqueOrThrow({
      where: { id: entryId },
      include: { lines: { orderBy: { lineNumber: 'asc' } } },
    });
  }

  private async applyLinesToBalancesTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId: string,
    fiscalYearId: string,
    periodId: string,
    lines: Array<{
      accountId: string;
      nature: AccountingNature;
      amount: Prisma.Decimal;
      accountNature: AccountingNature;
    }>,
  ) {
    const grouped = new Map<
      string,
      { debitDelta: Prisma.Decimal; creditDelta: Prisma.Decimal; accountNature: AccountingNature }
    >();
    for (const l of lines) {
      const cur = grouped.get(l.accountId) ?? {
        debitDelta: d(0),
        creditDelta: d(0),
        accountNature: l.accountNature,
      };
      if (l.nature === 'DEBIT') cur.debitDelta = roundMoney(cur.debitDelta.plus(l.amount));
      else cur.creditDelta = roundMoney(cur.creditDelta.plus(l.amount));
      grouped.set(l.accountId, cur);
    }

    const period = await tx.accountingPeriod.findUniqueOrThrow({ where: { id: periodId } });
    const laterPeriods = await tx.accountingPeriod.findMany({
      where: {
        organizationId,
        companyId,
        fiscalYearId,
        periodNumber: { gt: period.periodNumber },
      },
      orderBy: { periodNumber: 'asc' },
    });

    const sortedAccountIds = [...grouped.keys()].sort();
    for (const accountId of sortedAccountIds) {
      const delta = grouped.get(accountId)!;
      const netSignedDelta = signedNetByNature(
        delta.accountNature,
        delta.debitDelta,
        delta.creditDelta,
      );

      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM accounting_account_balances
        WHERE company_id = ${companyId}::uuid
          AND period_id = ${periodId}::uuid
          AND account_id = ${accountId}::uuid
        FOR UPDATE
      `;

      if (locked.length === 0) {
        const priorBal = await tx.accountingAccountBalance.findFirst({
          where: {
            companyId,
            accountId,
            period: { fiscalYearId, periodNumber: { lt: period.periodNumber } },
          },
          orderBy: { period: { periodNumber: 'desc' } },
        });
        const openSigned = priorBal
          ? signedNetByNature(delta.accountNature, d(priorBal.closingDebit), d(priorBal.closingCredit))
          : d(0);
        const openDC = splitDebitCreditByNature(delta.accountNature, openSigned);
        const closeSigned = roundMoney(openSigned.plus(netSignedDelta));
        const closeDC = splitDebitCreditByNature(delta.accountNature, closeSigned);

        await tx.accountingAccountBalance.create({
          data: {
            organizationId,
            companyId,
            periodId,
            accountId,
            openingDebit: openDC.debit,
            openingCredit: openDC.credit,
            periodDebit: delta.debitDelta,
            periodCredit: delta.creditDelta,
            closingDebit: closeDC.debit,
            closingCredit: closeDC.credit,
          },
        });
      } else {
        const existingRow = await tx.accountingAccountBalance.findUniqueOrThrow({
          where: { id: locked[0].id },
        });
        const newDebit = roundMoney(d(existingRow.periodDebit).plus(delta.debitDelta));
        const newCredit = roundMoney(d(existingRow.periodCredit).plus(delta.creditDelta));
        const openSigned = signedNetByNature(
          delta.accountNature,
          d(existingRow.openingDebit),
          d(existingRow.openingCredit),
        );
        const closeSigned = roundMoney(
          openSigned.plus(signedNetByNature(delta.accountNature, newDebit, newCredit)),
        );
        const closeDC = splitDebitCreditByNature(delta.accountNature, closeSigned);
        await tx.accountingAccountBalance.update({
          where: { id: existingRow.id },
          data: {
            periodDebit: newDebit,
            periodCredit: newCredit,
            closingDebit: closeDC.debit,
            closingCredit: closeDC.credit,
            version: { increment: 1 },
          },
        });
      }

      // Cascade delta to already-materialized subsequent periods in same FY
      for (const lp of laterPeriods) {
        const laterRow = await tx.accountingAccountBalance.findUnique({
          where: { periodId_accountId: { periodId: lp.id, accountId } },
        });
        if (laterRow) {
          const openSigned = roundMoney(
            signedNetByNature(delta.accountNature, d(laterRow.openingDebit), d(laterRow.openingCredit)).plus(netSignedDelta),
          );
          const closeSigned = roundMoney(
            signedNetByNature(delta.accountNature, d(laterRow.closingDebit), d(laterRow.closingCredit)).plus(netSignedDelta),
          );
          const openDC = splitDebitCreditByNature(delta.accountNature, openSigned);
          const closeDC = splitDebitCreditByNature(delta.accountNature, closeSigned);
          await tx.accountingAccountBalance.update({
            where: { id: laterRow.id },
            data: {
              openingDebit: openDC.debit,
              openingCredit: openDC.credit,
              closingDebit: closeDC.debit,
              closingCredit: closeDC.credit,
              version: { increment: 1 },
            },
          });
        }
      }
    }
  }

  async reverseEntry(ctx: AuthContext, entryId: string, dto: ReverseEntryDto, requestId?: string) {
    const existing = await this.prisma.accountingEntry.findFirst({
      where: { id: entryId, organizationId: ctx.organizationId },
      select: { id: true, companyId: true },
    });
    if (!existing) throw new NotFoundException('Lançamento contábil não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, existing.companyId);

    const revDate = dto.reversalDate ? toUtcDateOnly(dto.reversalDate) : undefined;
    const reversal = await this.prisma.$transaction((tx) =>
      this.reverseEntryTx(tx, ctx, entryId, dto.reason, revDate, dto.idempotencyKey),
    );

    await this.audit.record({
      ctx,
      action: 'accounting.entry.reverse',
      resourceType: 'accounting_entry',
      resourceId: reversal.id,
      changes: { after: { originalEntryId: entryId, reversalNumber: reversal.number, reason: dto.reason } },
      requestId,
    });
    return reversal;
  }

  async reverseEntryTx(
    tx: Prisma.TransactionClient,
    ctx: { userId: string | null; organizationId: string },
    entryId: string,
    reason: string,
    reversalDate?: Date,
    idempotencyKey?: string,
  ) {
    const original = await tx.accountingEntry.findFirst({
      where: { id: entryId, organizationId: ctx.organizationId },
      include: {
        lines: { orderBy: { lineNumber: 'asc' }, include: { account: true } },
        period: { include: { fiscalYear: true } },
      },
    });
    if (!original) throw new NotFoundException('Lançamento original não encontrado.');
    if (original.status === 'DRAFT') {
      throw new ConflictException('Lançamento em rascunho não pode ser estornado; edite ou exclua.');
    }
    if (original.status === 'REVERSED') {
      throw new ConflictException(`Lançamento ${original.number} já foi estornado.`);
    }

    const dupReversal = await tx.accountingEntryReversal.findUnique({
      where: { originalEntryId: original.id },
    });
    if (dupReversal) {
      throw new ConflictException(`Lançamento ${original.number} já possui registro de estorno.`);
    }

    const effDate = reversalDate ?? original.competenceDate;
    const period = await this.resolvePeriodForCompetenceTx(
      tx,
      ctx.organizationId,
      original.companyId,
      effDate,
      undefined,
      true,
    );

    const claimed = await tx.accountingEntry.updateMany({
      where: { id: original.id, status: 'POSTED', version: original.version },
      data: { status: 'REVERSED', version: { increment: 1 } },
    });
    if (claimed.count === 0) {
      throw new ConflictException('Conflito ao estornar: lançamento alterado concorrentemente.');
    }

    const revNumber = await this.numbers.next(
      ctx.organizationId,
      original.companyId,
      'ACCOUNTING_REVERSAL',
      tx,
    );

    const reversalEntry = await tx.accountingEntry.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: original.companyId,
        branchId: original.branchId,
        journalId: original.journalId,
        periodId: period.id,
        fiscalYearId: period.fiscalYearId,
        number: revNumber,
        entryOrigin: 'REVERSAL' as AccountingEntryOrigin,
        status: 'POSTED',
        documentDate: effDate,
        competenceDate: effDate,
        postingDate: new Date(),
        postedAt: new Date(),
        memo: `Estorno de ${original.number}: ${reason.trim()}`,
        currency: original.currency,
        totalDebit: original.totalCredit,
        totalCredit: original.totalDebit,
        sourceModule: original.sourceModule,
        sourceDocType: 'ACCOUNTING_REVERSAL',
        sourceDocId: original.id,
        sourceDocNumber: original.number,
        reversesEntryId: original.id,
        idempotencyKey: idempotencyKey || `acct-rev:${original.id}`,
        createdById: ctx.userId,
        postedById: ctx.userId,
        lines: {
          create: original.lines.map((l, idx) => ({
            organizationId: ctx.organizationId,
            companyId: original.companyId,
            lineNumber: idx + 1,
            accountId: l.accountId,
            nature: (l.nature === 'DEBIT' ? 'CREDIT' : 'DEBIT') as AccountingNature,
            amount: l.amount,
            memo: `Estorno: ${l.memo || original.memo}`,
            costCenterId: l.costCenterId,
            departmentId: l.departmentId,
            projectId: l.projectId,
            contractId: l.contractId,
            partnerId: l.partnerId,
            branchId: l.branchId,
          })),
        },
      },
      include: { lines: { orderBy: { lineNumber: 'asc' }, include: { account: true } } },
    });

    await tx.accountingEntry.update({
      where: { id: original.id },
      data: { reversedByEntryId: reversalEntry.id },
    });

    await tx.accountingEntryReversal.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: original.companyId,
        originalEntryId: original.id,
        reversalEntryId: reversalEntry.id,
        reason: reason.trim(),
        reversedById: ctx.userId,
      },
    });

    await this.applyLinesToBalancesTx(
      tx,
      ctx.organizationId,
      original.companyId,
      period.fiscalYearId,
      period.id,
      reversalEntry.lines.map((l) => ({
        accountId: l.accountId,
        nature: l.nature,
        amount: l.amount,
        accountNature: l.account.nature,
      })),
    );

    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.ACCOUNTING_ENTRY_REVERSED,
      aggregateType: 'accounting_entry',
      aggregateId: reversalEntry.id,
      idempotencyKey: `acct.entry.reversed:${reversalEntry.id}`,
      payload: {
        companyId: original.companyId,
        originalEntryId: original.id,
        reversalEntryId: reversalEntry.id,
        reversalNumber: reversalEntry.number,
        reason: reason.trim(),
      },
      tx,
    });

    return reversalEntry;
  }

  /* ──────────────────────────────────────────────────────────
   * Year-End Closing & Balance Rebuild / Verification
   * ────────────────────────────────────────────────────────── */

  async closeFiscalYear(ctx: AuthContext, fiscalYearId: string, dto: CloseFiscalYearDto, requestId?: string) {
    const fy = await this.prisma.accountingFiscalYear.findFirst({
      where: { id: fiscalYearId, organizationId: ctx.organizationId },
      include: {
        periods: { orderBy: { periodNumber: 'asc' } },
        closing: true,
      },
    });
    if (!fy) throw new NotFoundException('Exercício fiscal não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, fy.companyId);

    if (fy.status === 'CLOSED' || fy.closing) {
      throw new ConflictException(`Exercício ${fy.code} já foi encerrado.`);
    }
    if (!fy.periods.length) {
      throw new ConflictException(`Exercício ${fy.code} não possui períodos cadastrados.`);
    }

    const openPeriods = fy.periods.filter((p) => p.status !== 'CLOSED');
    if (openPeriods.length > 0) {
      throw new ConflictException(
        `Feche todos os períodos do exercício antes do encerramento anual. Em aberto: ${openPeriods.map((p) => p.code).join(', ')}.`,
      );
    }

    const closingResult = await this.prisma.$transaction(async (tx) => {
      const draftCount = await tx.accountingEntry.count({
        where: {
          organizationId: ctx.organizationId,
          companyId: fy.companyId,
          periodId: { in: fy.periods.map((p) => p.id) },
          status: 'DRAFT',
        },
      });
      if (draftCount > 0) {
        throw new ConflictException(`Existem ${draftCount} rascunho(s) no exercício.`);
      }

      const defaultChart = await tx.accountingChart.findFirst({
        where: { organizationId: ctx.organizationId, companyId: fy.companyId, status: 'ACTIVE' },
        orderBy: { isDefault: 'desc' },
      });
      if (!defaultChart) throw new BadRequestException('Plano de contas ativo não encontrado para a empresa.');

      const accounts = await tx.accountingAccount.findMany({
        where: { chartId: defaultChart.id, organizationId: ctx.organizationId },
        orderBy: { code: 'asc' },
      });

      const resultAccount = dto.resultAccountId
        ? accounts.find((a) => a.id === dto.resultAccountId)
        : accounts.find((a) => a.code === '5.1.01.001') ||
          accounts.find((a) => a.isAnalytical && a.accountType === 'RESULT');
      if (!resultAccount || !resultAccount.isAnalytical) {
        throw new BadRequestException('Conta analítica de Apuração de Resultado (ARE) não configurada.');
      }

      const equityAccount = dto.equityAccountId
        ? accounts.find((a) => a.id === dto.equityAccountId)
        : accounts.find((a) => a.code === '2.3.02.001') ||
          accounts.find((a) => a.isAnalytical && a.accountType === 'EQUITY');
      if (!equityAccount || !equityAccount.isAnalytical) {
        throw new BadRequestException('Conta analítica de Lucros/Prejuízos Acumulados no PL não configurada.');
      }

      const closingJournal = dto.closingJournalId
        ? await tx.accountingJournal.findFirst({
            where: { id: dto.closingJournalId, organizationId: ctx.organizationId, companyId: fy.companyId },
          })
        : await tx.accountingJournal.findFirst({
            where: {
              organizationId: ctx.organizationId,
              companyId: fy.companyId,
              status: 'ACTIVE',
              OR: [{ journalType: 'CLOSING' }, { code: 'ENC' }, { code: 'DIARIO' }],
            },
            orderBy: { journalType: 'desc' },
          });
      if (!closingJournal) {
        throw new BadRequestException('Diário de encerramento não encontrado para esta empresa.');
      }

      const periodIds = fy.periods.map((p) => p.id);
      const postedLines = await tx.accountingEntryLine.findMany({
        where: {
          organizationId: ctx.organizationId,
          entry: {
            companyId: fy.companyId,
            periodId: { in: periodIds },
            status: { in: ['POSTED', 'REVERSED'] },
            isClosingEntry: false,
          },
        },
      });

      const totalsByAcc = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
      for (const l of postedLines) {
        const cur = totalsByAcc.get(l.accountId) ?? { debit: d(0), credit: d(0) };
        if (l.nature === 'DEBIT') cur.debit = roundMoney(cur.debit.plus(l.amount));
        else cur.credit = roundMoney(cur.credit.plus(l.amount));
        totalsByAcc.set(l.accountId, cur);
      }

      const plan = computeClosingReclassificationLines(
        accounts
          .filter((a) => a.isAnalytical)
          .map((a) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            accountType: a.accountType,
            nature: a.nature,
            debitTotal: totalsByAcc.get(a.id)?.debit ?? d(0),
            creditTotal: totalsByAcc.get(a.id)?.credit ?? d(0),
          })),
        resultAccount.id,
        equityAccount.id,
      );

      const lastPeriod = fy.periods[fy.periods.length - 1];
      const closingNumber = await this.numbers.next(
        ctx.organizationId,
        fy.companyId,
        'ACCOUNTING_CLOSING',
        tx,
      );

      // Even if net movement is zero, create balanced zero-impact or reclassification lines
      const closingLines: EntryLineInput[] =
        plan.lines.length >= 2
          ? plan.lines
          : [
              { accountId: resultAccount.id, nature: 'DEBIT', amount: d('0.01'), memo: 'Fechamento simbólico (sem saldo de resultado)' },
              { accountId: resultAccount.id, nature: 'CREDIT', amount: d('0.01'), memo: 'Contrapartida fechamento simbólico' },
            ];

      const check = validateDoubleEntry(closingLines);
      if (!check.valid) {
        throw new UnprocessableEntityException(`Erro no lançamento de encerramento: ${check.errors.join(' ')}`);
      }

      const closingEntry = await tx.accountingEntry.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: fy.companyId,
          journalId: closingJournal.id,
          periodId: lastPeriod.id,
          fiscalYearId: fy.id,
          number: closingNumber,
          entryOrigin: 'CLOSING' as AccountingEntryOrigin,
          status: 'POSTED',
          documentDate: fy.endDate,
          competenceDate: fy.endDate,
          postingDate: new Date(),
          postedAt: new Date(),
          memo: `Apuração e Encerramento do Exercício ${fy.code}`,
          currency: 'BRL',
          totalDebit: check.totalDebit,
          totalCredit: check.totalCredit,
          sourceModule: 'ACCOUNTING',
          sourceDocType: 'FISCAL_YEAR_CLOSING',
          sourceDocId: fy.id,
          sourceDocNumber: fy.code,
          isClosingEntry: true,
          idempotencyKey: `acct-fy-close:${fy.id}`,
          createdById: ctx.userId,
          postedById: ctx.userId,
          lines: {
            create: closingLines.map((l, idx) => ({
              organizationId: ctx.organizationId,
              companyId: fy.companyId,
              lineNumber: idx + 1,
              accountId: l.accountId,
              nature: l.nature as AccountingNature,
              amount: moneyDecimal(l.amount),
              memo: l.memo || null,
            })),
          },
        },
      });

      const accLookup = new Map(accounts.map((a) => [a.id, a]));
      await this.applyLinesToBalancesTx(
        tx,
        ctx.organizationId,
        fy.companyId,
        fy.id,
        lastPeriod.id,
        closingLines.map((l) => ({
          accountId: l.accountId,
          nature: l.nature as AccountingNature,
          amount: moneyDecimal(l.amount),
          accountNature: accLookup.get(l.accountId)!.nature,
        })),
      );

      const sumPnLType = (type: AccountingAccountType, isCreditNormal: boolean) =>
        accounts
          .filter((a) => a.isAnalytical && a.accountType === type)
          .reduce((acc, a) => {
            const t = totalsByAcc.get(a.id);
            if (!t) return acc;
            return isCreditNormal
              ? roundMoney(acc.plus(t.credit).minus(t.debit))
              : roundMoney(acc.plus(t.debit).minus(t.credit));
          }, d(0));

      const totalRevenue = sumPnLType('REVENUE', true);
      const totalDeduction = sumPnLType('DEDUCTION', false);
      const totalCost = sumPnLType('COST', false);
      const totalExpense = sumPnLType('EXPENSE', false);

      const closingRecord = await tx.accountingFiscalYearClosing.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: fy.companyId,
          fiscalYearId: fy.id,
          closingEntryId: closingEntry.id,
          resultAccountId: resultAccount.id,
          equityAccountId: equityAccount.id,
          totalRevenue,
          totalDeduction,
          totalCost,
          totalExpense,
          netResult: plan.netResult,
          executedById: ctx.userId,
        },
      });

      await tx.accountingFiscalYear.update({
        where: { id: fy.id },
        data: { status: 'CLOSED', closedAt: new Date(), closedById: ctx.userId },
      });

      let nextFyId = dto.nextFiscalYearId ?? null;
      if (!nextFyId) {
        const nextFy = await tx.accountingFiscalYear.findFirst({
          where: {
            organizationId: ctx.organizationId,
            companyId: fy.companyId,
            startDate: { gt: fy.endDate },
          },
          orderBy: { startDate: 'asc' },
        });
        nextFyId = nextFy?.id ?? null;
      }

      let carriedAccountsCount = 0;
      if (nextFyId) {
        const nextFirstPeriod = await tx.accountingPeriod.findFirst({
          where: { fiscalYearId: nextFyId, organizationId: ctx.organizationId, companyId: fy.companyId },
          orderBy: { periodNumber: 'asc' },
        });
        if (nextFirstPeriod) {
          const closingBalances = await tx.accountingAccountBalance.findMany({
            where: { companyId: fy.companyId, periodId: lastPeriod.id },
            include: { account: true },
          });
          for (const cb of closingBalances) {
            if (
              cb.account.accountType !== 'ASSET' &&
              cb.account.accountType !== 'LIABILITY' &&
              cb.account.accountType !== 'EQUITY'
            ) {
              continue;
            }
            const carrySigned = signedNetByNature(
              cb.account.nature,
              d(cb.closingDebit),
              d(cb.closingCredit),
            );
            if (carrySigned.equals(0)) continue;
            const carryDC = splitDebitCreditByNature(cb.account.nature, carrySigned);

            const existingNext = await tx.accountingAccountBalance.findUnique({
              where: {
                periodId_accountId: {
                  periodId: nextFirstPeriod.id,
                  accountId: cb.accountId,
                },
              },
            });
            if (!existingNext) {
              await tx.accountingAccountBalance.create({
                data: {
                  organizationId: ctx.organizationId,
                  companyId: fy.companyId,
                  periodId: nextFirstPeriod.id,
                  accountId: cb.accountId,
                  openingDebit: carryDC.debit,
                  openingCredit: carryDC.credit,
                  periodDebit: d(0),
                  periodCredit: d(0),
                  closingDebit: carryDC.debit,
                  closingCredit: carryDC.credit,
                },
              });
              carriedAccountsCount++;
            }
          }
        }
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.ACCOUNTING_FISCAL_YEAR_CLOSED,
        aggregateType: 'accounting_fiscal_year',
        aggregateId: fy.id,
        idempotencyKey: `acct.fy.closed:${fy.id}`,
        payload: {
          companyId: fy.companyId,
          fiscalYearId: fy.id,
          code: fy.code,
          closingEntryId: closingEntry.id,
          closingEntryNumber: closingEntry.number,
          netResult: plan.netResult.toFixed(4),
          carriedAccountsCount,
        },
        tx,
      });

      return {
        fiscalYearId: fy.id,
        code: fy.code,
        closingId: closingRecord.id,
        closingEntryId: closingEntry.id,
        closingEntryNumber: closingEntry.number,
        revenueTotal: totalRevenue.toFixed(4),
        deductionTotal: totalDeduction.toFixed(4),
        costTotal: totalCost.toFixed(4),
        expenseTotal: totalExpense.toFixed(4),
        netResult: plan.netResult.toFixed(4),
        profitOrLoss: plan.profitOrLoss,
        carriedAccountsCount,
      };
    });

    await this.audit.record({
      ctx,
      action: 'accounting.fiscal_year.close',
      resourceType: 'accounting_fiscal_year',
      resourceId: fy.id,
      changes: { after: closingResult },
      requestId,
    });
    return closingResult;
  }

  private async rebuildFiscalYearBalancesTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId: string,
    fiscalYearId: string,
  ) {
    const fy = await tx.accountingFiscalYear.findUniqueOrThrow({
      where: { id: fiscalYearId },
      include: { periods: { orderBy: { periodNumber: 'asc' } } },
    });
    if (!fy.periods.length) return { rebuiltPeriods: 0 };

    const periodIds = fy.periods.map((p) => p.id);

    const priorClosingBalances = new Map<string, Prisma.Decimal>();
    const prevFy = await tx.accountingFiscalYear.findFirst({
      where: { organizationId, companyId, endDate: { lt: fy.startDate } },
      orderBy: { endDate: 'desc' },
      include: { periods: { orderBy: { periodNumber: 'desc' }, take: 1 } },
    });
    if (prevFy && prevFy.periods[0]) {
      const prevRows = await tx.accountingAccountBalance.findMany({
        where: { companyId, periodId: prevFy.periods[0].id },
        include: { account: true },
      });
      for (const pr of prevRows) {
        if (
          pr.account.accountType === 'ASSET' ||
          pr.account.accountType === 'LIABILITY' ||
          pr.account.accountType === 'EQUITY'
        ) {
          priorClosingBalances.set(
            pr.accountId,
            signedNetByNature(pr.account.nature, d(pr.closingDebit), d(pr.closingCredit)),
          );
        }
      }
    }

    await tx.accountingAccountBalance.deleteMany({
      where: { organizationId, companyId, periodId: { in: periodIds } },
    });

    const lines = await tx.accountingEntryLine.findMany({
      where: {
        organizationId,
        entry: {
          companyId,
          periodId: { in: periodIds },
          status: { in: ['POSTED', 'REVERSED'] },
        },
      },
      include: {
        entry: { select: { periodId: true } },
        account: { select: { id: true, nature: true } },
      },
    });

    const perPeriodAcc = new Map<
      string,
      Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal; nature: AccountingNature }>
    >();
    const touchedAccountNatures = new Map<string, AccountingNature>();

    for (const accId of priorClosingBalances.keys()) {
      const acc = await tx.accountingAccount.findUnique({ where: { id: accId }, select: { nature: true } });
      if (acc) touchedAccountNatures.set(accId, acc.nature);
    }

    for (const l of lines) {
      touchedAccountNatures.set(l.accountId, l.account.nature);
      let mapP = perPeriodAcc.get(l.entry.periodId);
      if (!mapP) {
        mapP = new Map();
        perPeriodAcc.set(l.entry.periodId, mapP);
      }
      const cur = mapP.get(l.accountId) ?? { debit: d(0), credit: d(0), nature: l.account.nature };
      if (l.nature === 'DEBIT') cur.debit = roundMoney(cur.debit.plus(l.amount));
      else cur.credit = roundMoney(cur.credit.plus(l.amount));
      mapP.set(l.accountId, cur);
    }

    const runningOpening = new Map<string, Prisma.Decimal>(priorClosingBalances);
    for (const p of fy.periods) {
      const mapP = perPeriodAcc.get(p.id);
      for (const [accountId, nature] of touchedAccountNatures.entries()) {
        const activity = mapP?.get(accountId);
        const opening = runningOpening.get(accountId) ?? d(0);
        const debitTotal = activity?.debit ?? d(0);
        const creditTotal = activity?.credit ?? d(0);
        const closing = roundMoney(opening.plus(signedNetByNature(nature, debitTotal, creditTotal)));
        if (!opening.equals(0) || !debitTotal.equals(0) || !creditTotal.equals(0)) {
          const openDC = splitDebitCreditByNature(nature, opening);
          const closeDC = splitDebitCreditByNature(nature, closing);
          await tx.accountingAccountBalance.create({
            data: {
              organizationId,
              companyId,
              periodId: p.id,
              accountId,
              openingDebit: openDC.debit,
              openingCredit: openDC.credit,
              periodDebit: debitTotal,
              periodCredit: creditTotal,
              closingDebit: closeDC.debit,
              closingCredit: closeDC.credit,
            },
          });
        }
        runningOpening.set(accountId, closing);
      }
    }

    return { rebuiltPeriods: fy.periods.length, accountsProcessed: touchedAccountNatures.size };
  }

  async rebuildBalances(ctx: AuthContext, requestedCompanyId: string | undefined, fiscalYearId: string, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    const fy = await this.prisma.accountingFiscalYear.findFirst({
      where: { id: fiscalYearId, organizationId: ctx.organizationId, companyId },
    });
    if (!fy) throw new NotFoundException('Exercício fiscal não encontrado.');

    const res = await this.prisma.$transaction((tx) =>
      this.rebuildFiscalYearBalancesTx(tx, ctx.organizationId, companyId, fiscalYearId),
    );
    await this.audit.record({
      ctx,
      action: 'accounting.balances.rebuild',
      resourceType: 'accounting_fiscal_year',
      resourceId: fiscalYearId,
      changes: { after: res },
      requestId,
    });
    return res;
  }

  async verifyBalanceConsistency(ctx: AuthContext, requestedCompanyId?: string, periodId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    const periodFilter = periodId
      ? { id: periodId, companyId, organizationId: ctx.organizationId }
      : { companyId, organizationId: ctx.organizationId };
    const periods = await this.prisma.accountingPeriod.findMany({ where: periodFilter });
    const periodIds = periods.map((p) => p.id);

    const [materialized, postedLines] = await Promise.all([
      this.prisma.accountingAccountBalance.findMany({
        where: { companyId, organizationId: ctx.organizationId, periodId: { in: periodIds } },
      }),
      this.prisma.accountingEntryLine.findMany({
        where: {
          organizationId: ctx.organizationId,
          entry: { companyId, periodId: { in: periodIds }, status: { in: ['POSTED', 'REVERSED'] } },
        },
        include: { entry: { select: { periodId: true } } },
      }),
    ]);

    const liveMap = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    for (const l of postedLines) {
      const key = `${l.entry.periodId}:${l.accountId}`;
      const cur = liveMap.get(key) ?? { debit: d(0), credit: d(0) };
      if (l.nature === 'DEBIT') cur.debit = roundMoney(cur.debit.plus(l.amount));
      else cur.credit = roundMoney(cur.credit.plus(l.amount));
      liveMap.set(key, cur);
    }

    const matMap = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    for (const m of materialized) {
      matMap.set(`${m.periodId}:${m.accountId}`, {
        debit: roundMoney(d(m.periodDebit)),
        credit: roundMoney(d(m.periodCredit)),
      });
    }

    const allKeys = new Set([...liveMap.keys(), ...matMap.keys()]);
    const mismatches: Array<{ key: string; liveDebit: string; matDebit: string; liveCredit: string; matCredit: string }> = [];
    for (const key of allKeys) {
      const live = liveMap.get(key) ?? { debit: d(0), credit: d(0) };
      const mat = matMap.get(key) ?? { debit: d(0), credit: d(0) };
      if (!live.debit.equals(mat.debit) || !live.credit.equals(mat.credit)) {
        mismatches.push({
          key,
          liveDebit: live.debit.toFixed(4),
          matDebit: mat.debit.toFixed(4),
          liveCredit: live.credit.toFixed(4),
          matCredit: mat.credit.toFixed(4),
        });
      }
    }

    return { isConsistent: mismatches.length === 0, checkedKeys: allKeys.size, mismatches };
  }

  /* ──────────────────────────────────────────────────────────
   * Accounting Reports & Books (Diário, Razão, Balancete, BP, DRE)
   * ────────────────────────────────────────────────────────── */

  private async resolveReportContext(ctx: AuthContext, query: ReportQueryDto) {
    const companyId = await this.resolveCompanyId(ctx, query.companyId);
    const chart = await this.prisma.accountingChart.findFirst({
      where: { organizationId: ctx.organizationId, companyId, status: 'ACTIVE' },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (!chart) throw new NotFoundException('Plano de contas ativo não encontrado para a empresa.');

    const accounts = await this.prisma.accountingAccount.findMany({
      where: { chartId: chart.id, organizationId: ctx.organizationId },
      orderBy: { code: 'asc' },
    });

    let startDate: Date;
    let endDate: Date;
    let period: { id: string; code: string; name: string; fiscalYearId: string; status: string; startDate: Date; endDate: Date } | null = null;
    let fiscalYear: { id: string; code: string; name: string; status: string; startDate: Date; endDate: Date } | null = null;

    if (query.periodId) {
      period = await this.prisma.accountingPeriod.findFirst({
        where: { id: query.periodId, organizationId: ctx.organizationId, companyId },
      });
      if (!period) throw new NotFoundException('Período não encontrado.');
      startDate = period.startDate;
      endDate = period.endDate;
    } else if (query.fiscalYearId) {
      fiscalYear = await this.prisma.accountingFiscalYear.findFirst({
        where: { id: query.fiscalYearId, organizationId: ctx.organizationId, companyId },
      });
      if (!fiscalYear) throw new NotFoundException('Exercício fiscal não encontrado.');
      startDate = fiscalYear.startDate;
      endDate = fiscalYear.endDate;
    } else if (query.from && query.to) {
      startDate = toUtcDateOnly(query.from);
      endDate = toUtcDateOnly(query.to);
    } else {
      const today = new Date();
      const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
      period =
        (await this.prisma.accountingPeriod.findFirst({
          where: {
            organizationId: ctx.organizationId,
            companyId,
            startDate: { lte: todayUtc },
            endDate: { gte: todayUtc },
          },
        })) ??
        (await this.prisma.accountingPeriod.findFirst({
          where: { organizationId: ctx.organizationId, companyId },
          orderBy: { startDate: 'desc' },
        }));
      if (period) {
        startDate = period.startDate;
        endDate = period.endDate;
      } else {
        startDate = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
        endDate = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));
      }
    }

    return { companyId, chart, accounts, period, fiscalYear, startDate, endDate };
  }

  private async buildActivityMap(
    organizationId: string,
    companyId: string,
    accounts: Array<{ id: string; nature: AccountingNature; accountType: AccountingAccountType }>,
    startDate: Date,
    endDate: Date,
    filters?: { costCenterId?: string; projectId?: string; contractId?: string; excludeClosingEntries?: boolean },
  ): Promise<Map<string, RawAccountActivity>> {
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const hasDimensionFilter = Boolean(filters?.costCenterId || filters?.projectId || filters?.contractId);
    const dimWhere = {
      ...(filters?.costCenterId ? { costCenterId: filters.costCenterId } : {}),
      ...(filters?.projectId ? { projectId: filters.projectId } : {}),
      ...(filters?.contractId ? { contractId: filters.contractId } : {}),
    };

    const [priorLines, periodLines] = await Promise.all([
      hasDimensionFilter
        ? Promise.resolve([])
        : this.prisma.accountingEntryLine.findMany({
            where: {
              organizationId,
              entry: {
                companyId,
                status: { in: ['POSTED', 'REVERSED'] },
                competenceDate: { lt: startDate },
              },
            },
            select: { accountId: true, nature: true, amount: true },
          }),
      this.prisma.accountingEntryLine.findMany({
        where: {
          organizationId,
          ...dimWhere,
          entry: {
            companyId,
            status: { in: ['POSTED', 'REVERSED'] },
            competenceDate: { gte: startDate, lte: endDate },
            ...(filters?.excludeClosingEntries ? { isClosingEntry: false } : {}),
          },
        },
        select: { accountId: true, nature: true, amount: true },
      }),
    ]);

    const result = new Map<string, RawAccountActivity>();
    const ensure = (id: string) => {
      let cur = result.get(id);
      if (!cur) {
        cur = { openingSigned: d(0), periodDebit: d(0), periodCredit: d(0) };
        result.set(id, cur);
      }
      return cur;
    };

    for (const l of priorLines) {
      const acc = accMap.get(l.accountId);
      if (!acc) continue;
      const cur = ensure(l.accountId);
      const amt = d(l.amount);
      const signed = signedNetByNature(
        acc.nature,
        l.nature === 'DEBIT' ? amt : d(0),
        l.nature === 'CREDIT' ? amt : d(0),
      );
      cur.openingSigned = roundMoney(cur.openingSigned.plus(signed));
    }

    for (const l of periodLines) {
      const cur = ensure(l.accountId);
      const amt = d(l.amount);
      if (l.nature === 'DEBIT') cur.periodDebit = roundMoney(cur.periodDebit.plus(amt));
      else cur.periodCredit = roundMoney(cur.periodCredit.plus(amt));
    }

    return result;
  }

  async getDashboard(ctx: AuthContext, query: ReportQueryDto) {
    const rCtx = await this.resolveReportContext(ctx, query);
    const activity = await this.buildActivityMap(
      ctx.organizationId,
      rCtx.companyId,
      rCtx.accounts,
      rCtx.startDate,
      rCtx.endDate,
    );
    const trialBalance = buildTrialBalance(rCtx.accounts, activity);
    const balanceSheet = buildBalanceSheet(trialBalance);
    const dreActivity = await this.buildActivityMap(
      ctx.organizationId,
      rCtx.companyId,
      rCtx.accounts,
      rCtx.startDate,
      rCtx.endDate,
      { excludeClosingEntries: true },
    );
    const incomeStatement = buildIncomeStatement(rCtx.accounts, dreActivity);

    const [draftEntries, postedEntries, pendingIntegrations, failedIntegrations, openPeriodsCount, closedPeriodsCount] =
      await Promise.all([
        this.prisma.accountingEntry.count({
          where: { organizationId: ctx.organizationId, companyId: rCtx.companyId, status: 'DRAFT' },
        }),
        this.prisma.accountingEntry.count({
          where: {
            organizationId: ctx.organizationId,
            companyId: rCtx.companyId,
            status: { in: ['POSTED', 'REVERSED'] },
            competenceDate: { gte: rCtx.startDate, lte: rCtx.endDate },
          },
        }),
        this.prisma.accountingIntegration.count({
          where: { organizationId: ctx.organizationId, companyId: rCtx.companyId, status: { in: ['PENDING', 'RETRY'] } },
        }),
        this.prisma.accountingIntegration.count({
          where: { organizationId: ctx.organizationId, companyId: rCtx.companyId, status: 'FAILED' },
        }),
        this.prisma.accountingPeriod.count({
          where: { organizationId: ctx.organizationId, companyId: rCtx.companyId, status: 'OPEN' },
        }),
        this.prisma.accountingPeriod.count({
          where: { organizationId: ctx.organizationId, companyId: rCtx.companyId, status: 'CLOSED' },
        }),
      ]);

    return {
      companyId: rCtx.companyId,
      period: rCtx.period,
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      kpis: {
        totalAssets: balanceSheet.totals.totalAssets,
        totalLiabilities: balanceSheet.totals.totalLiabilities,
        totalEquity: balanceSheet.totals.totalEquityWithResult,
        netRevenue: incomeStatement.summary.netRevenue,
        netResult: incomeStatement.summary.netResult,
        isBalanced: trialBalance.totals.isBalanced && balanceSheet.totals.isBalanced,
        draftEntries,
        postedEntries,
        pendingIntegrations,
        failedIntegrations,
        openPeriodsCount,
        closedPeriodsCount,
      },
    };
  }

  async getGeneralJournal(ctx: AuthContext, query: ReportQueryDto) {
    const rCtx = await this.resolveReportContext(ctx, query);
    const { page, pageSize } = normalizePagination(query);

    const where: Prisma.AccountingEntryWhereInput = {
      organizationId: ctx.organizationId,
      companyId: rCtx.companyId,
      status: { in: ['POSTED', 'REVERSED'] },
      competenceDate: { gte: rCtx.startDate, lte: rCtx.endDate },
    };

    const [entries, total] = await Promise.all([
      this.prisma.accountingEntry.findMany({
        where,
        orderBy: [{ competenceDate: 'asc' }, { number: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          journal: { select: { code: true, name: true } },
          lines: {
            orderBy: { lineNumber: 'asc' },
            include: {
              account: { select: { id: true, code: true, name: true, nature: true } },
            },
          },
        },
      }),
      this.prisma.accountingEntry.count({ where }),
    ]);

    const agg = await this.prisma.accountingEntry.aggregate({
      where,
      _sum: { totalDebit: true, totalCredit: true },
    });

    return {
      companyId: rCtx.companyId,
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      entries,
      totals: {
        totalDebit: roundMoney(d(agg._sum.totalDebit ?? 0)).toFixed(4),
        totalCredit: roundMoney(d(agg._sum.totalCredit ?? 0)).toFixed(4),
      },
      pagination: buildPagination(page, pageSize, total),
    };
  }

  async getAccountLedger(ctx: AuthContext, query: ReportQueryDto) {
    if (!query.accountId) {
      throw new BadRequestException('accountId é obrigatório para consultar o Razão.');
    }
    const rCtx = await this.resolveReportContext(ctx, query);
    const account = rCtx.accounts.find((a) => a.id === query.accountId);
    if (!account) {
      throw new NotFoundException('Conta contábil não pertence ao plano da empresa selecionada.');
    }

    const priorLines = await this.prisma.accountingEntryLine.findMany({
      where: {
        organizationId: ctx.organizationId,
        accountId: account.id,
        ...(query.costCenterId ? { costCenterId: query.costCenterId } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
        entry: {
          companyId: rCtx.companyId,
          status: { in: ['POSTED', 'REVERSED'] },
          competenceDate: { lt: rCtx.startDate },
        },
      },
      select: { nature: true, amount: true },
    });

    let openingSigned = d(0);
    for (const l of priorLines) {
      const amt = d(l.amount);
      openingSigned = roundMoney(
        openingSigned.plus(
          signedNetByNature(
            account.nature,
            l.nature === 'DEBIT' ? amt : d(0),
            l.nature === 'CREDIT' ? amt : d(0),
          ),
        ),
      );
    }

    const periodLines = await this.prisma.accountingEntryLine.findMany({
      where: {
        organizationId: ctx.organizationId,
        accountId: account.id,
        ...(query.costCenterId ? { costCenterId: query.costCenterId } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
        entry: {
          companyId: rCtx.companyId,
          status: { in: ['POSTED', 'REVERSED'] },
          competenceDate: { gte: rCtx.startDate, lte: rCtx.endDate },
        },
      },
      orderBy: [{ entry: { competenceDate: 'asc' } }, { entry: { number: 'asc' } }, { lineNumber: 'asc' }],
      include: {
        entry: {
          select: {
            id: true,
            number: true,
            competenceDate: true,
            postingDate: true,
            memo: true,
            status: true,
            entryOrigin: true,
            sourceDocType: true,
            sourceDocNumber: true,
            journal: { select: { code: true, name: true } },
          },
        },
      },
    });

    let running = openingSigned;
    let totalDebit = d(0);
    let totalCredit = d(0);
    const movements = periodLines.map((l) => {
      const amt = d(l.amount);
      const debit = l.nature === 'DEBIT' ? amt : d(0);
      const credit = l.nature === 'CREDIT' ? amt : d(0);
      totalDebit = roundMoney(totalDebit.plus(debit));
      totalCredit = roundMoney(totalCredit.plus(credit));
      running = roundMoney(running.plus(signedNetByNature(account.nature, debit, credit)));
      return {
        lineId: l.id,
        entryId: l.entry.id,
        entryNumber: l.entry.number,
        entryOrigin: l.entry.entryOrigin,
        entryStatus: l.entry.status,
        competenceDate: l.entry.competenceDate,
        journalCode: l.entry.journal.code,
        memo: l.memo || l.entry.memo,
        sourceDocType: l.entry.sourceDocType,
        sourceDocNumber: l.entry.sourceDocNumber,
        costCenterId: l.costCenterId,
        projectId: l.projectId,
        debit: debit.toFixed(4),
        credit: credit.toFixed(4),
        runningBalance: running.toFixed(4),
      };
    });

    return {
      companyId: rCtx.companyId,
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        nature: account.nature,
        accountType: account.accountType,
      },
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      openingBalance: openingSigned.toFixed(4),
      totalDebit: totalDebit.toFixed(4),
      totalCredit: totalCredit.toFixed(4),
      closingBalance: running.toFixed(4),
      movements,
    };
  }

  async getTrialBalance(ctx: AuthContext, query: ReportQueryDto) {
    const rCtx = await this.resolveReportContext(ctx, query);
    const activity = await this.buildActivityMap(
      ctx.organizationId,
      rCtx.companyId,
      rCtx.accounts,
      rCtx.startDate,
      rCtx.endDate,
      { costCenterId: query.costCenterId, projectId: query.projectId, contractId: query.contractId },
    );
    const tb = buildTrialBalance(rCtx.accounts, activity);
    return {
      companyId: rCtx.companyId,
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      period: rCtx.period,
      ...tb,
    };
  }

  async getBalanceSheet(ctx: AuthContext, query: ReportQueryDto) {
    const tb = await this.getTrialBalance(ctx, query);
    const bs = buildBalanceSheet(tb);
    return {
      companyId: tb.companyId,
      startDate: tb.startDate,
      endDate: tb.endDate,
      period: tb.period,
      ...bs,
    };
  }

  async getIncomeStatement(ctx: AuthContext, query: ReportQueryDto) {
    const rCtx = await this.resolveReportContext(ctx, query);
    const activity = await this.buildActivityMap(
      ctx.organizationId,
      rCtx.companyId,
      rCtx.accounts,
      rCtx.startDate,
      rCtx.endDate,
      {
        costCenterId: query.costCenterId,
        projectId: query.projectId,
        contractId: query.contractId,
        excludeClosingEntries: true,
      },
    );
    const dre = buildIncomeStatement(rCtx.accounts, activity);
    return {
      companyId: rCtx.companyId,
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      period: rCtx.period,
      ...dre,
    };
  }

  async getPeriodComparison(ctx: AuthContext, query: ReportQueryDto) {
    const current = await this.getIncomeStatement(ctx, query);
    if (!query.comparePeriodId) {
      return { current, previous: null };
    }
    const previous = await this.getIncomeStatement(ctx, {
      companyId: query.companyId,
      periodId: query.comparePeriodId,
      costCenterId: query.costCenterId,
      projectId: query.projectId,
      contractId: query.contractId,
    });
    return {
      current,
      previous,
      variance: {
        netRevenue: roundMoney(
          d(current.summary.netRevenue).minus(d(previous.summary.netRevenue)),
        ).toFixed(4),
        netResult: roundMoney(
          d(current.summary.netResult).minus(d(previous.summary.netResult)),
        ).toFixed(4),
      },
    };
  }

  async getDimensionReport(ctx: AuthContext, query: ReportQueryDto) {
    const rCtx = await this.resolveReportContext(ctx, query);
    const lines = await this.prisma.accountingEntryLine.findMany({
      where: {
        organizationId: ctx.organizationId,
        entry: {
          companyId: rCtx.companyId,
          status: { in: ['POSTED', 'REVERSED'] },
          isClosingEntry: false,
          competenceDate: { gte: rCtx.startDate, lte: rCtx.endDate },
        },
      },
      select: {
        nature: true,
        amount: true,
        costCenterId: true,
        projectId: true,
        contractId: true,
      },
    });

    const ccIds = [...new Set(lines.map((l) => l.costCenterId).filter(Boolean) as string[])];
    const projIds = [...new Set(lines.map((l) => l.projectId).filter(Boolean) as string[])];

    const [ccs, projs] = await Promise.all([
      ccIds.length ? this.prisma.costCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } }) : [],
      projIds.length ? this.prisma.project.findMany({ where: { id: { in: projIds } }, select: { id: true, number: true, name: true } }) : [],
    ]);
    const ccLookup = new Map(ccs.map((c) => [c.id, c]));
    const projLookup = new Map(projs.map((p) => [p.id, p]));

    const byCostCenter = new Map<string, { id: string; code: string; name: string; debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    const byProject = new Map<string, { id: string; code: string; name: string; debit: Prisma.Decimal; credit: Prisma.Decimal }>();

    for (const l of lines) {
      if (l.costCenterId) {
        const meta = ccLookup.get(l.costCenterId);
        const cur = byCostCenter.get(l.costCenterId) ?? {
          id: l.costCenterId,
          code: meta?.code || '-',
          name: meta?.name || l.costCenterId,
          debit: d(0),
          credit: d(0),
        };
        if (l.nature === 'DEBIT') cur.debit = roundMoney(cur.debit.plus(l.amount));
        else cur.credit = roundMoney(cur.credit.plus(l.amount));
        byCostCenter.set(l.costCenterId, cur);
      }
      if (l.projectId) {
        const meta = projLookup.get(l.projectId);
        const cur = byProject.get(l.projectId) ?? {
          id: l.projectId,
          code: meta?.number || '-',
          name: meta?.name || l.projectId,
          debit: d(0),
          credit: d(0),
        };
        if (l.nature === 'DEBIT') cur.debit = roundMoney(cur.debit.plus(l.amount));
        else cur.credit = roundMoney(cur.credit.plus(l.amount));
        byProject.set(l.projectId, cur);
      }
    }

    return {
      companyId: rCtx.companyId,
      startDate: rCtx.startDate,
      endDate: rCtx.endDate,
      costCenters: [...byCostCenter.values()].map((c) => ({
        ...c,
        debit: c.debit.toFixed(4),
        credit: c.credit.toFixed(4),
        net: roundMoney(c.debit.minus(c.credit)).toFixed(4),
      })),
      projects: [...byProject.values()].map((p) => ({
        ...p,
        debit: p.debit.toFixed(4),
        credit: p.credit.toFixed(4),
        net: roundMoney(p.debit.minus(p.credit)).toFixed(4),
      })),
    };
  }
}
