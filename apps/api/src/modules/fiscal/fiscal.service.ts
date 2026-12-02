import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES,
  FiscalOperationTypeCode,
} from '@core/contracts';
import {
  FiscalDocumentDirection,
  FiscalTaxType,
  Prisma,
} from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import {
  buildInternalDraftFiscalXml,
  computeTaxCalculation,
  deriveOperationScope,
  TaxRuleCandidate,
  TaxRuleConflictError,
  validateCestFormat,
  validateCfopFormat,
  validateCfopScopeCompatibility,
  validateNcmFormat,
  validateOriginCodeFormat,
  validateUf,
} from '../../common/fiscal/tax-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CalculateTaxDto,
  CancelFiscalDocumentDto,
  CreateApurationAdjustmentDto,
  CreateFiscalDocumentDto,
  CreateFiscalPeriodDto,
  CreateReturnDocumentDto,
  CreateTaxRuleDto,
  CreateTaxRuleVersionDto,
  FiscalDocumentQueryDto,
  FiscalPeriodQueryDto,
  GenerateAccessoryReportDto,
  GenerateObligationDto,
  ImportReferenceTableDto,
  PeriodReasonDto,
  PostApurationAccountingDto,
  PrepareFromSourceDto,
  ReferenceTableQueryDto,
  ResolveDivergenceDto,
  RunFiscalApurationDto,
  TaxRuleQueryDto,
  UpsertCatalogFiscalDto,
  UpsertCompanyFiscalProfileDto,
  VoidFiscalDocumentDto,
} from './dto/fiscal.dto';

function toUtcDateOnly(input: string | Date): Date {
  const dt = typeof input === 'string' ? new Date(input) : input;
  return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
}

function monthDateBounds(year: number, month: number): { startDate: Date; endDate: Date } {
  const startDate = new Date(Date.UTC(year, month - 1, 1));
  const endDate = new Date(Date.UTC(year, month, 0));
  return { startDate, endDate };
}

function crtForRegime(regime: string): number {
  if (regime === 'SIMPLES_NACIONAL') return 1;
  if (regime === 'SIMPLES_EXCESSO') return 2;
  if (regime === 'MEI') return 4;
  return 3;
}

@Injectable()
export class FiscalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authz: AuthorizationService,
    private readonly accounting: AccountingService,
  ) {}

  async resolveCompanyId(ctx: AuthContext, requestedCompanyId?: string, systemMode = false): Promise<string> {
    const companyId = requestedCompanyId || ctx.companyId;
    if (!companyId) {
      const first = await this.prisma.company.findFirst({
        where: { organizationId: ctx.organizationId, deletedAt: null, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (!first) {
        throw new BadRequestException('Nenhuma empresa ativa encontrada para o contexto fiscal.');
      }
      if (!systemMode) {
        await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, first.id);
      }
      return first.id;
    }
    if (!systemMode) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, companyId);
    }
    return companyId;
  }

  /* ──────────────────────────────────────────────────────────
   * Dashboard & Conference Reports
   * ────────────────────────────────────────────────────────── */

  async getDashboard(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    const [profile, openPeriods, docCounts, latestApuration, openDivergences, pendingIntegrations, obligations] =
      await Promise.all([
        this.prisma.companyFiscalProfile.findFirst({
          where: { organizationId: ctx.organizationId, companyId },
          include: { company: { select: { id: true, legalName: true, tradeName: true, document: true, state: true } } },
        }),
        this.prisma.fiscalPeriod.findMany({
          where: { organizationId: ctx.organizationId, companyId, status: 'OPEN' },
          orderBy: [{ year: 'desc' }, { month: 'desc' }],
          take: 6,
        }),
        this.prisma.fiscalDocument.groupBy({
          by: ['status'],
          where: { organizationId: ctx.organizationId, companyId },
          _count: true,
        }),
        this.prisma.fiscalApuration.findFirst({
          where: { organizationId: ctx.organizationId, companyId },
          orderBy: [{ executedAt: 'desc' }],
          include: {
            period: { select: { id: true, code: true, year: true, month: true, status: true } },
            lines: { orderBy: { taxType: 'asc' } },
          },
        }),
        this.prisma.fiscalDivergence.count({
          where: { organizationId: ctx.organizationId, companyId, status: 'OPEN' },
        }),
        this.prisma.fiscalIntegration.count({
          where: { organizationId: ctx.organizationId, status: { in: ['PENDING', 'RETRY', 'FAILED'] } },
        }),
        this.prisma.fiscalTaxObligation.findMany({
          where: { organizationId: ctx.organizationId, companyId, status: { in: ['OPEN', 'SENT_TO_FINANCE'] } },
          orderBy: { dueDate: 'asc' },
          take: 8,
        }),
      ]);

    const activeRulesCount = await this.prisma.taxRule.count({
      where: {
        organizationId: ctx.organizationId,
        status: 'ACTIVE',
        OR: [{ companyId }, { companyId: null }],
      },
    });

    const docsByStatus: Record<string, number> = {};
    for (const g of docCounts) docsByStatus[g.status] = g._count;

    return {
      companyId,
      profile,
      activeRulesCount,
      openPeriods,
      docsByStatus,
      latestApuration,
      openDivergencesCount: openDivergences,
      pendingIntegrationsCount: pendingIntegrations,
      upcomingObligations: obligations,
    };
  }

  async getConferenceReport(ctx: AuthContext, requestedCompanyId?: string, periodId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    const docs = await this.prisma.fiscalDocument.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(periodId ? { periodId } : {}),
        status: { in: ['VALIDATED', 'PREPARED_UNTRANSMITTED', 'AUTHORIZED_EXTERNAL'] },
      },
      include: {
        items: {
          include: { taxes: true },
        },
      },
      orderBy: { issueDate: 'asc' },
    });

    const byCfop = new Map<string, { cfop: string; count: number; totalNet: Prisma.Decimal; totalTaxes: Prisma.Decimal }>();
    const byTax = new Map<string, { taxType: string; taxableBase: Prisma.Decimal; taxAmount: Prisma.Decimal; creditAmount: Prisma.Decimal }>();

    let totalInbound = d(0);
    let totalOutbound = d(0);

    for (const doc of docs) {
      if (doc.direction === 'INBOUND') totalInbound = totalInbound.plus(doc.totalDocument);
      else totalOutbound = totalOutbound.plus(doc.totalDocument);

      for (const item of doc.items) {
        const cfopEntry = byCfop.get(item.cfop) || {
          cfop: item.cfop,
          count: 0,
          totalNet: d(0),
          totalTaxes: d(0),
        };
        cfopEntry.count += 1;
        cfopEntry.totalNet = cfopEntry.totalNet.plus(item.netTotal);
        cfopEntry.totalTaxes = cfopEntry.totalTaxes.plus(item.totalTaxes);
        byCfop.set(item.cfop, cfopEntry);

        for (const t of item.taxes) {
          const tEntry = byTax.get(t.taxType) || {
            taxType: t.taxType,
            taxableBase: d(0),
            taxAmount: d(0),
            creditAmount: d(0),
          };
          tEntry.taxableBase = tEntry.taxableBase.plus(t.taxableBase);
          tEntry.taxAmount = tEntry.taxAmount.plus(t.taxAmount);
          tEntry.creditAmount = tEntry.creditAmount.plus(t.creditAmount);
          byTax.set(t.taxType, tEntry);
        }
      }
    }

    return {
      companyId,
      periodId: periodId ?? null,
      documentCount: docs.length,
      totalInbound: roundMoney(totalInbound).toFixed(2),
      totalOutbound: roundMoney(totalOutbound).toFixed(2),
      byCfop: [...byCfop.values()].map((r) => ({
        cfop: r.cfop,
        count: r.count,
        totalNet: roundMoney(r.totalNet).toFixed(2),
        totalTaxes: roundMoney(r.totalTaxes).toFixed(2),
      })),
      byTax: [...byTax.values()].map((r) => ({
        taxType: r.taxType,
        taxableBase: roundMoney(r.taxableBase).toFixed(2),
        taxAmount: roundMoney(r.taxAmount).toFixed(2),
        creditAmount: roundMoney(r.creditAmount).toFixed(2),
      })),
    };
  }

  /* ──────────────────────────────────────────────────────────
   * Reference Tables (NCM, CEST, CFOP, CST, CSOSN, LC116, ClassTrib)
   * ────────────────────────────────────────────────────────── */

  async listReferenceTables(ctx: AuthContext, query: ReferenceTableQueryDto) {
    return this.prisma.fiscalReferenceTable.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(query.tableType ? { tableType: query.tableType } : {}),
      },
      orderBy: [{ tableType: 'asc' }, { validFrom: 'desc' }],
      include: { _count: { select: { items: true } } },
    });
  }

  async listReferenceItems(ctx: AuthContext, query: ReferenceTableQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.FiscalReferenceItemWhereInput = {
      organizationId: ctx.organizationId,
      isActive: true,
      ...(query.tableType ? { tableType: query.tableType } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { code: { contains: query.search.trim(), mode: 'insensitive' } },
              { description: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.fiscalReferenceItem.findMany({
        where,
        orderBy: [{ tableType: 'asc' }, { code: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { table: { select: { version: true, source: true, validFrom: true } } },
      }),
      this.prisma.fiscalReferenceItem.count({ where }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  async importReferenceTable(ctx: AuthContext, dto: ImportReferenceTableDto, requestId?: string) {
    const validFrom = toUtcDateOnly(dto.validFrom);
    const validTo = dto.validTo ? toUtcDateOnly(dto.validTo) : null;
    if (validTo && validTo < validFrom) {
      throw new BadRequestException('Data final de vigência não pode ser anterior à inicial.');
    }

    for (const item of dto.items) {
      const code = item.code.trim();
      if (dto.tableType === 'NCM' && !validateNcmFormat(code)) {
        throw new BadRequestException(`NCM "${code}" inválido: deve conter exatamente 8 dígitos.`);
      }
      if (dto.tableType === 'CEST' && !validateCestFormat(code)) {
        throw new BadRequestException(`CEST "${code}" inválido: deve conter exatamente 7 dígitos.`);
      }
      if (dto.tableType === 'CFOP' && !validateCfopFormat(code)) {
        throw new BadRequestException(`CFOP "${code}" inválido: formato esperado [123567]XXX.`);
      }
      if (dto.tableType === 'ORIGIN' && !validateOriginCodeFormat(code)) {
        throw new BadRequestException(`Origem "${code}" inválida: esperado dígito entre 0 e 8.`);
      }
    }

    const table = await this.prisma.$transaction(async (tx) => {
      const created = await tx.fiscalReferenceTable.upsert({
        where: {
          organizationId_tableType_version: {
            organizationId: ctx.organizationId,
            tableType: dto.tableType,
            version: dto.version.trim(),
          },
        },
        update: {
          source: dto.source.trim(),
          validFrom,
          validTo,
          notes: dto.notes?.trim() || null,
          status: 'ACTIVE',
          importedById: ctx.userId,
          importedAt: new Date(),
        },
        create: {
          organizationId: ctx.organizationId,
          tableType: dto.tableType,
          version: dto.version.trim(),
          source: dto.source.trim(),
          validFrom,
          validTo,
          notes: dto.notes?.trim() || null,
          importedById: ctx.userId,
        },
      });

      for (const item of dto.items) {
        await tx.fiscalReferenceItem.upsert({
          where: { tableId_code: { tableId: created.id, code: item.code.trim() } },
          update: {
            description: item.description.trim(),
            parentCode: item.parentCode?.trim() || null,
            metadataJson: (item.metadataJson ?? {}) as Prisma.InputJsonValue,
            validFrom,
            validTo,
            isActive: true,
          },
          create: {
            organizationId: ctx.organizationId,
            tableId: created.id,
            tableType: dto.tableType,
            code: item.code.trim(),
            description: item.description.trim(),
            parentCode: item.parentCode?.trim() || null,
            metadataJson: (item.metadataJson ?? {}) as Prisma.InputJsonValue,
            validFrom,
            validTo,
          },
        });
      }

      return tx.fiscalReferenceTable.findUniqueOrThrow({
        where: { id: created.id },
        include: { _count: { select: { items: true } } },
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.reference_table.import',
      resourceType: 'fiscal_reference_table',
      resourceId: table.id,
      changes: { after: { tableType: dto.tableType, version: dto.version, count: dto.items.length } },
      requestId,
    });

    return table;
  }

  /* ──────────────────────────────────────────────────────────
   * Company & Catalog Fiscal Profiles
   * ────────────────────────────────────────────────────────── */

  async listCompanyProfiles(ctx: AuthContext) {
    const companies = await this.prisma.company.findMany({
      where: { organizationId: ctx.organizationId, deletedAt: null },
      orderBy: { legalName: 'asc' },
      include: { fiscalProfile: true },
    });
    return companies;
  }

  async getCompanyProfile(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, organizationId: ctx.organizationId },
      include: { fiscalProfile: true },
    });
    if (!company) throw new NotFoundException('Empresa não encontrada.');
    return company;
  }

  async upsertCompanyProfile(
    ctx: AuthContext,
    dto: UpsertCompanyFiscalProfileDto,
    requestId?: string,
  ) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    const uf = dto.uf.trim().toUpperCase();
    if (!validateUf(uf)) {
      throw new BadRequestException(`UF "${uf}" inválida.`);
    }

    if (dto.taxAuthorityPartnerId) {
      const partner = await this.prisma.businessPartner.findFirst({
        where: { id: dto.taxAuthorityPartnerId, organizationId: ctx.organizationId },
      });
      if (!partner) throw new NotFoundException('Parceiro fazendário não encontrado na organização.');
    }

    const before = await this.prisma.companyFiscalProfile.findUnique({ where: { companyId } });
    const profile = await this.prisma.companyFiscalProfile.upsert({
      where: { companyId },
      update: {
        taxRegime: dto.taxRegime,
        crt: dto.crt ?? crtForRegime(dto.taxRegime),
        cnaeCode: dto.cnaeCode?.trim() || null,
        stateRegistration: dto.stateRegistration?.trim() || null,
        municipalRegistration: dto.municipalRegistration?.trim() || null,
        uf,
        municipalityCode: dto.municipalityCode?.trim() || null,
        municipalityName: dto.municipalityName?.trim() || null,
        nfeSeries: dto.nfeSeries?.trim() || '1',
        nfceSeries: dto.nfceSeries?.trim() || '1',
        nfseSeries: dto.nfseSeries?.trim() || '1',
        environment: dto.environment ?? 'HOMOLOGATION',
        taxReformMode: dto.taxReformMode ?? 'TRANSITION_COEXISTENCE',
        taxAuthorityPartnerId: dto.taxAuthorityPartnerId ?? null,
        defaultPayableCategoryId: dto.defaultPayableCategoryId ?? null,
        notes: dto.notes?.trim() || null,
        updatedById: ctx.userId,
      },
      create: {
        organizationId: ctx.organizationId,
        companyId,
        taxRegime: dto.taxRegime,
        crt: dto.crt ?? crtForRegime(dto.taxRegime),
        cnaeCode: dto.cnaeCode?.trim() || null,
        stateRegistration: dto.stateRegistration?.trim() || null,
        municipalRegistration: dto.municipalRegistration?.trim() || null,
        uf,
        municipalityCode: dto.municipalityCode?.trim() || null,
        municipalityName: dto.municipalityName?.trim() || null,
        nfeSeries: dto.nfeSeries?.trim() || '1',
        nfceSeries: dto.nfceSeries?.trim() || '1',
        nfseSeries: dto.nfseSeries?.trim() || '1',
        environment: dto.environment ?? 'HOMOLOGATION',
        taxReformMode: dto.taxReformMode ?? 'TRANSITION_COEXISTENCE',
        taxAuthorityPartnerId: dto.taxAuthorityPartnerId ?? null,
        defaultPayableCategoryId: dto.defaultPayableCategoryId ?? null,
        notes: dto.notes?.trim() || null,
        updatedById: ctx.userId,
      },
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.company_profile.upsert',
      resourceType: 'company_fiscal_profile',
      resourceId: profile.id,
      changes: { before: before ?? null, after: profile },
      requestId,
    });

    return profile;
  }

  async listCatalogFiscalProfiles(ctx: AuthContext, search?: string) {
    const items = await this.prisma.catalogItem.findMany({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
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
      take: 100,
      include: { fiscalProfile: true, unit: { select: { code: true } } },
    });
    return items;
  }

  async upsertCatalogFiscalProfile(
    ctx: AuthContext,
    catalogItemId: string,
    dto: UpsertCatalogFiscalDto,
    requestId?: string,
  ) {
    const item = await this.prisma.catalogItem.findFirst({
      where: { id: catalogItemId, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!item) throw new NotFoundException('Item de catálogo não encontrado.');

    if (item.type === 'PRODUCT' && dto.ncm && !validateNcmFormat(dto.ncm)) {
      throw new BadRequestException('NCM inválido (esperado 8 dígitos numéricos).');
    }

    const before = await this.prisma.catalogItemFiscalProfile.findUnique({ where: { catalogItemId } });
    const saved = await this.prisma.catalogItemFiscalProfile.upsert({
      where: { catalogItemId },
      update: {
        ncm: dto.ncm ?? null,
        cest: dto.cest ?? null,
        exTipi: dto.exTipi ?? null,
        originCode: dto.originCode ?? '0',
        defaultCfopInternal: dto.defaultCfopInternal ?? null,
        defaultCfopInterstate: dto.defaultCfopInterstate ?? null,
        cstIcms: dto.cstIcms ?? null,
        csosn: dto.csosn ?? null,
        cstIpi: dto.cstIpi ?? null,
        cstPis: dto.cstPis ?? null,
        cstCofins: dto.cstCofins ?? null,
        serviceCode: dto.serviceCode ?? null,
        taxClassificationCode: dto.taxClassificationCode ?? null,
        benefitCode: dto.benefitCode ?? null,
        isSubjectToSt: dto.isSubjectToSt ?? false,
        isSubjectToIs: dto.isSubjectToIs ?? false,
        isExempt: dto.isExempt ?? false,
        notes: dto.notes ?? null,
        updatedById: ctx.userId,
      },
      create: {
        organizationId: ctx.organizationId,
        catalogItemId,
        ncm: dto.ncm ?? null,
        cest: dto.cest ?? null,
        exTipi: dto.exTipi ?? null,
        originCode: dto.originCode ?? '0',
        defaultCfopInternal: dto.defaultCfopInternal ?? null,
        defaultCfopInterstate: dto.defaultCfopInterstate ?? null,
        cstIcms: dto.cstIcms ?? null,
        csosn: dto.csosn ?? null,
        cstIpi: dto.cstIpi ?? null,
        cstPis: dto.cstPis ?? null,
        cstCofins: dto.cstCofins ?? null,
        serviceCode: dto.serviceCode ?? null,
        taxClassificationCode: dto.taxClassificationCode ?? null,
        benefitCode: dto.benefitCode ?? null,
        isSubjectToSt: dto.isSubjectToSt ?? false,
        isSubjectToIs: dto.isSubjectToIs ?? false,
        isExempt: dto.isExempt ?? false,
        notes: dto.notes ?? null,
        updatedById: ctx.userId,
      },
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.catalog_profile.upsert',
      resourceType: 'catalog_item_fiscal_profile',
      resourceId: saved.id,
      changes: { before: before ?? null, after: saved },
      requestId,
    });

    return saved;
  }

  /* ──────────────────────────────────────────────────────────
   * Versioned Tax Rules
   * ────────────────────────────────────────────────────────── */

  async listTaxRules(ctx: AuthContext, query: TaxRuleQueryDto) {
    const companyId = query.companyId
      ? await this.resolveCompanyId(ctx, query.companyId)
      : ctx.companyId ?? undefined;
    return this.prisma.taxRule.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(companyId ? { OR: [{ companyId }, { companyId: null }] } : {}),
        ...(query.taxType ? { taxType: query.taxType } : {}),
        ...(query.search?.trim()
          ? {
              OR: [
                { code: { contains: query.search.trim(), mode: 'insensitive' } },
                { name: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ taxType: 'asc' }, { code: 'asc' }],
      include: {
        versions: {
          orderBy: { version: 'desc' },
        },
      },
    });
  }

  async getTaxRule(ctx: AuthContext, id: string) {
    const rule = await this.prisma.taxRule.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    if (!rule) throw new NotFoundException('Regra tributária não encontrada.');
    if (rule.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rule.companyId);
    }
    return rule;
  }

  private validateVersionDatesAndFields(dto: CreateTaxRuleVersionDto) {
    const validFrom = toUtcDateOnly(dto.validFrom);
    const validTo = dto.validTo ? toUtcDateOnly(dto.validTo) : null;
    if (validTo && validTo < validFrom) {
      throw new BadRequestException('Data final de vigência da regra deve ser >= validFrom.');
    }
    if (dto.originUf && !validateUf(dto.originUf)) {
      throw new BadRequestException(`UF de origem "${dto.originUf}" inválida.`);
    }
    if (dto.destUf && !validateUf(dto.destUf)) {
      throw new BadRequestException(`UF de destino "${dto.destUf}" inválida.`);
    }
    const red = d(dto.baseReductionPercent ?? '0');
    if (red.lessThan(0) || red.greaterThan(100)) {
      throw new BadRequestException('Redução de base deve estar entre 0% e 100%.');
    }
    return { validFrom, validTo };
  }

  async createTaxRule(ctx: AuthContext, dto: CreateTaxRuleDto, requestId?: string) {
    if (dto.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, dto.companyId);
    }
    const { validFrom, validTo } = this.validateVersionDatesAndFields(dto);

    const dup = await this.prisma.taxRule.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code: dto.code.trim() } },
    });
    if (dup) {
      throw new ConflictException(`Já existe regra tributária com o código "${dto.code}".`);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.taxRule.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId ?? null,
          code: dto.code.trim(),
          name: dto.name.trim(),
          taxType: dto.taxType,
          currentVersion: 1,
          status: 'ACTIVE',
          createdById: ctx.userId,
        },
      });
      await tx.taxRuleVersion.create({
        data: {
          organizationId: ctx.organizationId,
          ruleId: rule.id,
          version: 1,
          status: 'ACTIVE',
          validFrom,
          validTo,
          taxRegime: dto.taxRegime ?? null,
          operationType: dto.operationType ?? null,
          scope: dto.scope ?? null,
          originUf: dto.originUf?.toUpperCase() ?? null,
          destUf: dto.destUf?.toUpperCase() ?? null,
          municipalityCode: dto.municipalityCode ?? null,
          ncmPrefix: dto.ncmPrefix ?? null,
          cestCode: dto.cestCode ?? null,
          cfopCode: dto.cfopCode ?? null,
          serviceCode: dto.serviceCode ?? null,
          taxClassificationCode: dto.taxClassificationCode ?? null,
          originCode: dto.originCode ?? null,
          cstOrCsosn: dto.cstOrCsosn ?? null,
          baseReductionPercent: d(dto.baseReductionPercent ?? '0'),
          baseAdditionPercent: d(dto.baseAdditionPercent ?? '0'),
          ratePercent: d(dto.ratePercent),
          creditRatePercent: dto.creditRatePercent != null ? d(dto.creditRatePercent) : null,
          stMvaPercent: dto.stMvaPercent != null ? d(dto.stMvaPercent) : null,
          stRatePercent: dto.stRatePercent != null ? d(dto.stRatePercent) : null,
          isExempt: dto.isExempt ?? false,
          generatesCredit: dto.generatesCredit ?? false,
          benefitCode: dto.benefitCode ?? null,
          priority: dto.priority ?? 100,
          legalBasis: dto.legalBasis.trim(),
          ruleOrigin: dto.ruleOrigin.trim(),
          accountingAccountId: dto.accountingAccountId ?? null,
          changeReason: dto.changeReason?.trim() || 'Versão inicial',
          createdById: ctx.userId,
        },
      });
      return tx.taxRule.findUniqueOrThrow({
        where: { id: rule.id },
        include: { versions: { orderBy: { version: 'desc' } } },
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.tax_rule.create',
      resourceType: 'tax_rule',
      resourceId: created.id,
      changes: { after: { code: created.code, taxType: created.taxType, version: 1 } },
      requestId,
    });
    return created;
  }

  /** Creates an immutable new version and supersedes previous active version without altering old snapshots. */
  async createTaxRuleVersion(
    ctx: AuthContext,
    ruleId: string,
    dto: CreateTaxRuleVersionDto,
    requestId?: string,
  ) {
    const rule = await this.getTaxRule(ctx, ruleId);
    const { validFrom, validTo } = this.validateVersionDatesAndFields(dto);

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextVersion = rule.currentVersion + 1;
      await tx.taxRuleVersion.updateMany({
        where: { ruleId: rule.id, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });
      await tx.taxRuleVersion.create({
        data: {
          organizationId: ctx.organizationId,
          ruleId: rule.id,
          version: nextVersion,
          status: 'ACTIVE',
          validFrom,
          validTo,
          taxRegime: dto.taxRegime ?? null,
          operationType: dto.operationType ?? null,
          scope: dto.scope ?? null,
          originUf: dto.originUf?.toUpperCase() ?? null,
          destUf: dto.destUf?.toUpperCase() ?? null,
          municipalityCode: dto.municipalityCode ?? null,
          ncmPrefix: dto.ncmPrefix ?? null,
          cestCode: dto.cestCode ?? null,
          cfopCode: dto.cfopCode ?? null,
          serviceCode: dto.serviceCode ?? null,
          taxClassificationCode: dto.taxClassificationCode ?? null,
          originCode: dto.originCode ?? null,
          cstOrCsosn: dto.cstOrCsosn ?? null,
          baseReductionPercent: d(dto.baseReductionPercent ?? '0'),
          baseAdditionPercent: d(dto.baseAdditionPercent ?? '0'),
          ratePercent: d(dto.ratePercent),
          creditRatePercent: dto.creditRatePercent != null ? d(dto.creditRatePercent) : null,
          stMvaPercent: dto.stMvaPercent != null ? d(dto.stMvaPercent) : null,
          stRatePercent: dto.stRatePercent != null ? d(dto.stRatePercent) : null,
          isExempt: dto.isExempt ?? false,
          generatesCredit: dto.generatesCredit ?? false,
          benefitCode: dto.benefitCode ?? null,
          priority: dto.priority ?? 100,
          legalBasis: dto.legalBasis.trim(),
          ruleOrigin: dto.ruleOrigin.trim(),
          accountingAccountId: dto.accountingAccountId ?? null,
          changeReason: dto.changeReason?.trim() || `Atualização legislativa v${nextVersion}`,
          createdById: ctx.userId,
        },
      });
      await tx.taxRule.update({
        where: { id: rule.id },
        data: { currentVersion: nextVersion, status: 'ACTIVE' },
      });
      return tx.taxRule.findUniqueOrThrow({
        where: { id: rule.id },
        include: { versions: { orderBy: { version: 'desc' } } },
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.tax_rule.version',
      resourceType: 'tax_rule',
      resourceId: rule.id,
      changes: {
        before: { currentVersion: rule.currentVersion },
        after: { currentVersion: updated.currentVersion, reason: dto.changeReason },
      },
      requestId,
    });
    return updated;
  }

  async deactivateTaxRule(ctx: AuthContext, ruleId: string, requestId?: string) {
    const rule = await this.getTaxRule(ctx, ruleId);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.taxRuleVersion.updateMany({
        where: { ruleId: rule.id, status: 'ACTIVE' },
        data: { status: 'INACTIVE' },
      });
      return tx.taxRule.update({
        where: { id: rule.id },
        data: { status: 'INACTIVE' },
        include: { versions: { orderBy: { version: 'desc' } } },
      });
    });
    await this.audit.record({
      ctx,
      action: 'fiscal.tax_rule.deactivate',
      resourceType: 'tax_rule',
      resourceId: rule.id,
      changes: { before: { status: rule.status }, after: { status: 'INACTIVE' } },
      requestId,
    });
    return updated;
  }

  /* ──────────────────────────────────────────────────────────
   * Calculation Engine Execution & Snapshot Persistence
   * ────────────────────────────────────────────────────────── */

  private async loadRuleCandidates(organizationId: string, companyId: string): Promise<TaxRuleCandidate[]> {
    const rules = await this.prisma.taxRule.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        OR: [{ companyId }, { companyId: null }],
      },
      include: {
        versions: { where: { status: 'ACTIVE' } },
      },
    });

    const candidates: TaxRuleCandidate[] = [];
    for (const r of rules) {
      for (const v of r.versions) {
        candidates.push({
          ruleId: r.id,
          ruleCode: r.code,
          ruleName: r.name,
          companyId: r.companyId,
          taxType: r.taxType,
          versionId: v.id,
          versionNumber: v.version,
          status: v.status,
          ruleStatus: r.status,
          validFrom: v.validFrom,
          validTo: v.validTo,
          taxRegime: v.taxRegime,
          operationType: v.operationType,
          scope: v.scope,
          originUf: v.originUf,
          destUf: v.destUf,
          municipalityCode: v.municipalityCode,
          ncmPrefix: v.ncmPrefix,
          cestCode: v.cestCode,
          cfopCode: v.cfopCode,
          serviceCode: v.serviceCode,
          taxClassificationCode: v.taxClassificationCode,
          originCode: v.originCode,
          cstOrCsosn: v.cstOrCsosn,
          baseReductionPercent: v.baseReductionPercent,
          baseAdditionPercent: v.baseAdditionPercent,
          ratePercent: v.ratePercent,
          creditRatePercent: v.creditRatePercent,
          stMvaPercent: v.stMvaPercent,
          stRatePercent: v.stRatePercent,
          isExempt: v.isExempt,
          generatesCredit: v.generatesCredit,
          benefitCode: v.benefitCode,
          roundingMode: v.roundingMode,
          priority: v.priority,
          legalBasis: v.legalBasis,
          ruleOrigin: v.ruleOrigin,
          accountingAccountId: v.accountingAccountId,
        });
      }
    }
    return candidates;
  }

  async calculateTaxes(ctx: AuthContext, dto: CalculateTaxDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    if (dto.idempotencyKey && dto.persistSnapshot) {
      const existing = await this.prisma.fiscalTaxCalculation.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return existing;
    }

    const company = await this.prisma.company.findFirst({
      where: { id: companyId, organizationId: ctx.organizationId },
      include: { fiscalProfile: true },
    });
    if (!company) throw new NotFoundException('Empresa não encontrada.');

    const originUf = (dto.originUf || company.fiscalProfile?.uf || company.state || 'SP').toUpperCase();
    const destUf = dto.destUf.toUpperCase();
    const taxRegime = dto.taxRegime || company.fiscalProfile?.taxRegime || 'LUCRO_REAL';
    const taxReformMode = dto.taxReformMode || company.fiscalProfile?.taxReformMode || 'TRANSITION_COEXISTENCE';
    const referenceDate = dto.referenceDate ? toUtcDateOnly(dto.referenceDate) : toUtcDateOnly(new Date());

    const candidates = await this.loadRuleCandidates(ctx.organizationId, companyId);
    let computed;
    try {
      computed = computeTaxCalculation(
        {
          companyId,
          referenceDate,
          taxRegime,
          taxReformMode,
          operationType: dto.operationType as FiscalOperationTypeCode,
          originUf,
          destUf,
          destMunicipalityCode: dto.destMunicipalityCode ?? null,
        },
        dto.items.map((it, idx) => ({
          lineNumber: idx + 1,
          catalogItemId: it.catalogItemId,
          itemCode: it.itemCode,
          itemName: it.itemName,
          itemType: it.itemType ?? 'PRODUCT',
          ncm: it.ncm,
          cest: it.cest,
          cfop: it.cfop,
          originCode: it.originCode ?? '0',
          cstOrCsosn: it.cstOrCsosn,
          serviceCode: it.serviceCode,
          taxClassificationCode: it.taxClassificationCode,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: it.discountAmount,
          freightAmount: it.freightAmount,
        })),
        candidates,
      );
    } catch (err) {
      if (err instanceof TaxRuleConflictError) {
        throw new ConflictException(err.message);
      }
      throw err;
    }

    const serializedResult = {
      scope: computed.scope,
      referenceDate: referenceDate.toISOString().slice(0, 10),
      originUf,
      destUf,
      taxRegime,
      taxReformMode,
      totalGrossAmount: computed.totalGrossAmount.toFixed(2),
      totalNetAmount: computed.totalNetAmount.toFixed(2),
      totalTaxes: computed.totalTaxes.toFixed(2),
      totalCredit: computed.totalCredit.toFixed(2),
      totalsByTax: Object.fromEntries(
        Object.entries(computed.totalsByTax).map(([k, v]) => [k, v.toFixed(2)]),
      ),
      items: computed.items.map((it) => ({
        lineNumber: it.lineNumber,
        grossTotal: it.grossTotal.toFixed(2),
        netTotal: it.netTotal.toFixed(2),
        totalTaxes: it.totalTaxes.toFixed(2),
        totalCredit: it.totalCredit.toFixed(2),
        taxes: it.taxes.map((t) => ({
          ...t,
          baseAmount: t.baseAmount.toFixed(2),
          reductionPercent: t.reductionPercent.toFixed(2),
          additionPercent: t.additionPercent.toFixed(2),
          taxableBase: t.taxableBase.toFixed(2),
          ratePercent: t.ratePercent.toFixed(2),
          taxAmount: t.taxAmount.toFixed(2),
          creditAmount: t.creditAmount.toFixed(2),
          stBaseAmount: t.stBaseAmount.toFixed(2),
          stAmount: t.stAmount.toFixed(2),
        })),
      })),
    };

    if (!dto.persistSnapshot) {
      return serializedResult;
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      const calc = await tx.fiscalTaxCalculation.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          referenceDate,
          operationType: dto.operationType,
          scope: computed.scope,
          originUf,
          destUf,
          taxRegime,
          totalGrossAmount: computed.totalGrossAmount,
          totalTaxableBase: computed.totalNetAmount,
          totalTaxAmount: computed.totalTaxes,
          totalCreditAmount: computed.totalCredit,
          contextJson: {
            originUf,
            destUf,
            destMunicipalityCode: dto.destMunicipalityCode ?? null,
            taxReformMode,
            itemsCount: dto.items.length,
          },
          appliedRulesSnapshotJson: serializedResult as Prisma.InputJsonValue,
          idempotencyKey: dto.idempotencyKey ?? null,
          createdById: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_TAX_CALCULATION_COMPLETED,
        aggregateType: 'fiscal_tax_calculation',
        aggregateId: calc.id,
        payload: {
          companyId,
          totalTaxes: computed.totalTaxes.toFixed(2),
          totalCredit: computed.totalCredit.toFixed(2),
        },
        idempotencyKey: `fiscal-calc:${calc.id}`,
        tx,
      });
      return calc;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.tax_calculation.create',
      resourceType: 'fiscal_tax_calculation',
      resourceId: saved.id,
      changes: { after: { totalTaxes: serializedResult.totalTaxes, scope: computed.scope } },
      requestId,
    });

    return { ...serializedResult, calculationId: saved.id };
  }

  /* ──────────────────────────────────────────────────────────
   * Fiscal Periods (Open / Close / Reopen)
   * ────────────────────────────────────────────────────────── */

  async listPeriods(ctx: AuthContext, query: FiscalPeriodQueryDto) {
    const companyId = await this.resolveCompanyId(ctx, query.companyId);
    return this.prisma.fiscalPeriod.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: {
        history: { orderBy: { createdAt: 'desc' }, take: 5 },
        _count: { select: { documents: true, apurations: true, divergences: true } },
      },
    });
  }

  async ensureOpenPeriodTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId: string,
    competenceDate: Date,
  ) {
    const year = competenceDate.getUTCFullYear();
    const month = competenceDate.getUTCMonth() + 1;
    const code = `${year}-${String(month).padStart(2, '0')}`;
    const existing = await tx.fiscalPeriod.findUnique({
      where: { organizationId_companyId_year_month: { organizationId, companyId, year, month } },
    });
    if (existing) {
      if (existing.status === 'CLOSED') {
        throw new ConflictException(`Período fiscal ${existing.code} está fechado e bloqueia novas alterações.`);
      }
      return existing;
    }
    const { startDate, endDate } = monthDateBounds(year, month);
    const created = await tx.fiscalPeriod.create({
      data: {
        organizationId,
        companyId,
        year,
        month,
        code,
        startDate,
        endDate,
        status: 'OPEN',
      },
    });
    await tx.fiscalPeriodHistory.create({
      data: {
        organizationId,
        periodId: created.id,
        action: 'OPENED',
        toStatus: 'OPEN',
        reason: 'Abertura automática por competência operacional',
      },
    });
    return created;
  }

  async createPeriod(ctx: AuthContext, dto: CreateFiscalPeriodDto, requestId?: string) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId);
    const dup = await this.prisma.fiscalPeriod.findUnique({
      where: {
        organizationId_companyId_year_month: {
          organizationId: ctx.organizationId,
          companyId,
          year: dto.year,
          month: dto.month,
        },
      },
    });
    if (dup) throw new ConflictException(`Período fiscal ${dup.code} já cadastrado.`);

    const { startDate, endDate } = monthDateBounds(dto.year, dto.month);
    const code = `${dto.year}-${String(dto.month).padStart(2, '0')}`;
    const period = await this.prisma.$transaction(async (tx) => {
      const p = await tx.fiscalPeriod.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          year: dto.year,
          month: dto.month,
          code,
          startDate,
          endDate,
          status: 'OPEN',
        },
      });
      await tx.fiscalPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: p.id,
          action: 'OPENED',
          toStatus: 'OPEN',
          reason: 'Abertura manual do período fiscal',
          actorUserId: ctx.userId,
        },
      });
      return p;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.period.create',
      resourceType: 'fiscal_period',
      resourceId: period.id,
      changes: { after: { code: period.code } },
      requestId,
    });
    return period;
  }

  async closePeriod(ctx: AuthContext, id: string, dto: PeriodReasonDto, requestId?: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!period) throw new NotFoundException('Período fiscal não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, period.companyId);
    if (period.status === 'CLOSED') {
      throw new ConflictException(`Período fiscal ${period.code} já está fechado.`);
    }

    const draftCount = await this.prisma.fiscalDocument.count({
      where: { periodId: period.id, status: 'DRAFT' },
    });
    if (draftCount > 0) {
      throw new ConflictException(
        `Existem ${draftCount} documento(s) fiscal(is) em rascunho no período ${period.code}. Valide ou cancele antes do fechamento.`,
      );
    }

    const apuration = await this.prisma.fiscalApuration.findFirst({
      where: { periodId: period.id },
      orderBy: { version: 'desc' },
    });
    if (!apuration) {
      throw new ConflictException(
        `Execute a apuração fiscal do período ${period.code} antes de encerrá-lo.`,
      );
    }

    const closed = await this.prisma.$transaction(async (tx) => {
      await tx.fiscalApuration.update({
        where: { id: apuration.id },
        data: { status: 'CLOSED' },
      });
      const updated = await tx.fiscalPeriod.update({
        where: { id: period.id },
        data: { status: 'CLOSED', closedAt: new Date(), closedById: ctx.userId },
      });
      await tx.fiscalPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: period.id,
          action: 'CLOSED',
          fromStatus: 'OPEN',
          toStatus: 'CLOSED',
          reason: dto.reason.trim(),
          actorUserId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_PERIOD_CLOSED,
        aggregateType: 'fiscal_period',
        aggregateId: period.id,
        payload: { companyId: period.companyId, code: period.code, apurationId: apuration.id },
        idempotencyKey: `fiscal-period-close:${period.id}:${Date.now()}`,
        tx,
      });
      return updated;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.period.close',
      resourceType: 'fiscal_period',
      resourceId: period.id,
      changes: { before: { status: 'OPEN' }, after: { status: 'CLOSED', reason: dto.reason } },
      requestId,
    });
    return closed;
  }

  async reopenPeriod(ctx: AuthContext, id: string, dto: PeriodReasonDto, requestId?: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!period) throw new NotFoundException('Período fiscal não encontrado.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, period.companyId);
    if (period.status === 'OPEN') {
      throw new ConflictException(`Período fiscal ${period.code} já está aberto.`);
    }

    const reopened = await this.prisma.$transaction(async (tx) => {
      await tx.fiscalApuration.updateMany({
        where: { periodId: period.id, status: 'CLOSED' },
        data: { status: 'CONSOLIDATED' },
      });
      const updated = await tx.fiscalPeriod.update({
        where: { id: period.id },
        data: { status: 'OPEN', reopenedAt: new Date(), reopenedById: ctx.userId },
      });
      await tx.fiscalPeriodHistory.create({
        data: {
          organizationId: ctx.organizationId,
          periodId: period.id,
          action: 'REOPENED',
          fromStatus: 'CLOSED',
          toStatus: 'OPEN',
          reason: dto.reason.trim(),
          actorUserId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_PERIOD_REOPENED,
        aggregateType: 'fiscal_period',
        aggregateId: period.id,
        payload: { companyId: period.companyId, code: period.code, reason: dto.reason.trim() },
        idempotencyKey: `fiscal-period-reopen:${period.id}:${Date.now()}`,
        tx,
      });
      return updated;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.period.reopen',
      resourceType: 'fiscal_period',
      resourceId: period.id,
      changes: { before: { status: 'CLOSED' }, after: { status: 'OPEN', reason: dto.reason } },
      requestId,
    });
    return reopened;
  }

  /* ──────────────────────────────────────────────────────────
   * Fiscal Documents (Create, Prepare, Source Link, Cancel, Void, Return)
   * ────────────────────────────────────────────────────────── */

  async listDocuments(ctx: AuthContext, query: FiscalDocumentQueryDto) {
    const companyId = await this.resolveCompanyId(ctx, query.companyId);
    const { page, pageSize } = normalizePagination(query);

    const where: Prisma.FiscalDocumentWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.model ? { model: query.model } : {}),
      ...(query.direction ? { direction: query.direction } : {}),
      ...(query.periodId ? { periodId: query.periodId } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { number: { contains: query.search.trim(), mode: 'insensitive' } },
              { sourceDocNumber: { contains: query.search.trim(), mode: 'insensitive' } },
              { accessKey: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.fiscalDocument.findMany({
        where,
        orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          partner: { select: { id: true, legalName: true, tradeName: true, document: true } },
          period: { select: { id: true, code: true, status: true } },
          _count: { select: { items: true, events: true } },
        },
      }),
      this.prisma.fiscalDocument.count({ where }),
    ]);

    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  async getDocument(ctx: AuthContext, id: string, systemMode = false) {
    const doc = await this.prisma.fiscalDocument.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        company: { select: { id: true, legalName: true, tradeName: true, document: true, state: true } },
        partner: { select: { id: true, legalName: true, tradeName: true, document: true, stateRegistration: true } },
        period: true,
        returnedDocument: { select: { id: true, number: true, model: true, status: true } },
        returnDocuments: { select: { id: true, number: true, model: true, status: true, issueDate: true } },
        items: {
          orderBy: { lineNumber: 'asc' },
          include: {
            catalogItem: { select: { id: true, code: true, name: true } },
            taxes: { orderBy: { taxType: 'asc' } },
          },
        },
        events: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!doc) throw new NotFoundException('Documento fiscal não encontrado.');
    if (!systemMode) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, doc.companyId);
    }
    return doc;
  }

  async createDocument(
    ctx: AuthContext,
    dto: CreateFiscalDocumentDto,
    requestId?: string,
    systemMode = false,
  ) {
    const companyId = await this.resolveCompanyId(ctx, dto.companyId, systemMode);
    if (dto.idempotencyKey) {
      const existing = await this.prisma.fiscalDocument.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return this.getDocument(ctx, existing.id, systemMode);
    }

    const company = await this.prisma.company.findFirst({
      where: { id: companyId, organizationId: ctx.organizationId },
      include: { fiscalProfile: true },
    });
    if (!company) throw new NotFoundException('Empresa não encontrada.');

    const direction = dto.direction as FiscalDocumentDirection;
    const originUf = (dto.originUf || company.fiscalProfile?.uf || company.state || 'SP').toUpperCase();
    const destUf = (dto.destUf || originUf).toUpperCase();
    const scope = deriveOperationScope(originUf, destUf, dto.operationType as FiscalOperationTypeCode);
    const taxRegime = company.fiscalProfile?.taxRegime || 'LUCRO_REAL';
    const taxReformMode = company.fiscalProfile?.taxReformMode || 'TRANSITION_COEXISTENCE';
    const issueDate = dto.issueDate ? new Date(dto.issueDate) : new Date();
    const competenceDate = dto.competenceDate ? toUtcDateOnly(dto.competenceDate) : toUtcDateOnly(issueDate);

    // Validate CFOP compatibility with direction & scope
    for (const item of dto.items) {
      const cfopErr = validateCfopScopeCompatibility(item.cfop, direction, scope);
      if (cfopErr) throw new BadRequestException(cfopErr);
      if ((item.itemType ?? 'PRODUCT') === 'PRODUCT' && item.ncm && !validateNcmFormat(item.ncm)) {
        throw new BadRequestException(`NCM inválido no item "${item.itemCode}": ${item.ncm}`);
      }
    }

    const candidates = await this.loadRuleCandidates(ctx.organizationId, companyId);
    let computed;
    try {
      computed = computeTaxCalculation(
        {
          companyId,
          referenceDate: competenceDate,
          taxRegime,
          taxReformMode,
          operationType: dto.operationType as FiscalOperationTypeCode,
          originUf,
          destUf,
          destMunicipalityCode: dto.destMunicipalityCode ?? company.fiscalProfile?.municipalityCode ?? null,
        },
        dto.items.map((it, idx) => ({
          lineNumber: idx + 1,
          catalogItemId: it.catalogItemId,
          itemCode: it.itemCode,
          itemName: it.itemName,
          itemType: it.itemType ?? 'PRODUCT',
          ncm: it.ncm,
          cest: it.cest,
          cfop: it.cfop,
          originCode: it.originCode ?? '0',
          cstOrCsosn: it.cstOrCsosn,
          serviceCode: it.serviceCode,
          taxClassificationCode: it.taxClassificationCode,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: it.discountAmount,
          freightAmount: it.freightAmount,
        })),
        candidates,
      );
    } catch (err) {
      if (err instanceof TaxRuleConflictError) {
        throw new ConflictException(err.message);
      }
      throw err;
    }

    const doc = await this.prisma.$transaction(async (tx) => {
      const period = await this.ensureOpenPeriodTx(tx, ctx.organizationId, companyId, competenceDate);
      const number = await this.numbers.next(ctx.organizationId, companyId, 'FISCAL_DOCUMENT', tx);

      let totalProducts = d(0);
      let totalServices = d(0);
      let totalFreight = d(0);
      let totalDiscounts = d(0);

      dto.items.forEach((it, idx) => {
        const compIt = computed.items[idx];
        if ((it.itemType ?? 'PRODUCT') === 'SERVICE') {
          totalServices = totalServices.plus(compIt.grossTotal);
        } else {
          totalProducts = totalProducts.plus(compIt.grossTotal);
        }
        totalFreight = totalFreight.plus(d(it.freightAmount ?? 0));
        totalDiscounts = totalDiscounts.plus(d(it.discountAmount ?? 0));
      });

      const totalDocument = roundMoney(
        computed.totalNetAmount.plus(computed.totalsByTax.IPI).plus(computed.totalsByTax.ICMS_ST),
      );

      const created = await tx.fiscalDocument.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? null,
          partnerId: dto.partnerId ?? null,
          periodId: period.id,
          number,
          model: dto.model,
          series: dto.series || company.fiscalProfile?.nfeSeries || '1',
          fiscalNumber: dto.fiscalNumber ?? null,
          direction,
          operationType: dto.operationType,
          scope,
          status: 'DRAFT',
          transmissionStatus: 'NOT_TRANSMITTED',
          issueDate,
          competenceDate,
          originUf,
          destUf,
          destMunicipalityCode: dto.destMunicipalityCode ?? null,
          taxRegimeSnapshot: taxRegime,
          totalProducts: roundMoney(totalProducts),
          totalServices: roundMoney(totalServices),
          totalFreight: roundMoney(totalFreight),
          totalDiscounts: roundMoney(totalDiscounts),
          totalTaxBase: computed.totalNetAmount,
          totalIcms: computed.totalsByTax.ICMS,
          totalIcmsSt: computed.totalsByTax.ICMS_ST,
          totalIpi: computed.totalsByTax.IPI,
          totalPis: computed.totalsByTax.PIS,
          totalCofins: computed.totalsByTax.COFINS,
          totalIss: computed.totalsByTax.ISS,
          totalIbs: computed.totalsByTax.IBS,
          totalCbs: computed.totalsByTax.CBS,
          totalIs: computed.totalsByTax.IS,
          totalTaxes: computed.totalTaxes,
          totalCredit: computed.totalCredit,
          totalDocument,
          sourceModule: dto.sourceModule ?? null,
          sourceDocType: dto.sourceDocType ?? null,
          sourceDocId: dto.sourceDocId ?? null,
          sourceDocNumber: dto.sourceDocNumber ?? null,
          taxSnapshotJson: {
            taxRegime,
            taxReformMode,
            scope,
            totalsByTax: Object.fromEntries(
              Object.entries(computed.totalsByTax).map(([k, v]) => [k, v.toFixed(2)]),
            ),
          },
          notes: dto.notes ?? null,
          idempotencyKey: dto.idempotencyKey ?? null,
          createdById: ctx.userId || null,
        },
      });

      for (let i = 0; i < dto.items.length; i++) {
        const inputItem = dto.items[i];
        const compItem = computed.items[i];
        const createdItem = await tx.fiscalDocumentItem.create({
          data: {
            organizationId: ctx.organizationId,
            documentId: created.id,
            lineNumber: i + 1,
            catalogItemId: inputItem.catalogItemId ?? null,
            itemCode: inputItem.itemCode,
            itemName: inputItem.itemName,
            itemType: inputItem.itemType ?? 'PRODUCT',
            ncm: inputItem.ncm ?? null,
            cest: inputItem.cest ?? null,
            cfop: inputItem.cfop,
            originCode: inputItem.originCode ?? '0',
            cstOrCsosn: inputItem.cstOrCsosn ?? compItem.taxes[0]?.cstOrCsosn ?? null,
            serviceCode: inputItem.serviceCode ?? null,
            taxClassificationCode: inputItem.taxClassificationCode ?? null,
            quantity: d(inputItem.quantity),
            unitPrice: d(inputItem.unitPrice),
            discountAmount: d(inputItem.discountAmount ?? 0),
            freightAmount: d(inputItem.freightAmount ?? 0),
            grossTotal: compItem.grossTotal,
            netTotal: compItem.netTotal,
            totalTaxes: compItem.totalTaxes,
            totalCredit: compItem.totalCredit,
          },
        });

        for (const t of compItem.taxes) {
          await tx.fiscalDocumentItemTax.create({
            data: {
              organizationId: ctx.organizationId,
              documentItemId: createdItem.id,
              taxType: t.taxType,
              ruleId: t.ruleId,
              ruleVersionId: t.ruleVersionId,
              ruleCodeSnapshot: t.ruleCodeSnapshot,
              ruleVersionNumber: t.ruleVersionNumber,
              legalBasis: t.legalBasis,
              ruleOrigin: t.ruleOrigin,
              cstOrCsosn: t.cstOrCsosn,
              baseAmount: t.baseAmount,
              reductionPercent: t.reductionPercent,
              additionPercent: t.additionPercent,
              taxableBase: t.taxableBase,
              ratePercent: t.ratePercent,
              taxAmount: t.taxAmount,
              creditAmount: t.creditAmount,
              stBaseAmount: t.stBaseAmount,
              stAmount: t.stAmount,
              isExempt: t.isExempt,
              benefitCode: t.benefitCode,
              accountingAccountId: t.accountingAccountId,
            },
          });
        }
      }

      await tx.fiscalDocumentEvent.create({
        data: {
          organizationId: ctx.organizationId,
          documentId: created.id,
          eventType: 'CREATED',
          reason: 'Documento fiscal criado em rascunho com cálculo tributário snapshot',
          payloadJson: { totalTaxes: computed.totalTaxes.toFixed(2), scope },
          actorUserId: ctx.userId || null,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_DOCUMENT_CREATED,
        aggregateType: 'fiscal_document',
        aggregateId: created.id,
        payload: {
          companyId,
          number: created.number,
          model: created.model,
          direction: created.direction,
          sourceDocType: created.sourceDocType,
          sourceDocId: created.sourceDocId,
        },
        idempotencyKey: `fiscal-doc-created:${created.id}`,
        tx,
      });

      return created;
    });

    await this.audit.record({
      ctx: systemMode ? { ...ctx, userId: ctx.userId || undefined } as unknown as AuthContext : ctx,
      action: 'fiscal.document.create',
      resourceType: 'fiscal_document',
      resourceId: doc.id,
      changes: { after: { number: doc.number, model: doc.model, totalDocument: doc.totalDocument.toString() } },
      requestId,
    });

    return this.getDocument(ctx, doc.id, systemMode);
  }

  /** System-facing entry point for Outbox worker integration without needing user role claims. */
  async prepareSystemDocumentFromSource(
    organizationId: string,
    sourceDocType: 'SALES_ORDER' | 'SHIPMENT' | 'GOODS_RECEIPT' | 'STOCK_TRANSFER',
    sourceDocId: string,
    actorUserId?: string | null,
  ) {
    const sysCtx: AuthContext = {
      userId: actorUserId || '',
      organizationId,
      companyId: null,
      branchId: null,
      email: 'system-worker@core.local',
      name: 'System Worker',
      sessionId: '',
      permissions: [],
    };
    return this.prepareFromSource(
      sysCtx,
      { sourceDocType, sourceDocId, prepareImmediately: false },
      undefined,
      true,
    );
  }

  /** Prepares a fiscal document directly from an operational ERP document (SalesOrder, Shipment, GoodsReceipt, StockTransfer). */
  async prepareFromSource(
    ctx: AuthContext,
    dto: PrepareFromSourceDto,
    requestId?: string,
    systemMode = false,
  ) {
    const existing = await this.prisma.fiscalDocument.findFirst({
      where: {
        organizationId: ctx.organizationId,
        sourceDocType: dto.sourceDocType,
        sourceDocId: dto.sourceDocId,
        status: { notIn: ['CANCELLED', 'VOIDED_INUTILIZED'] },
      },
    });
    if (existing) {
      return this.getDocument(ctx, existing.id, systemMode);
    }

    let docPayload: CreateFiscalDocumentDto;

    if (dto.sourceDocType === 'SALES_ORDER') {
      const order = await this.prisma.salesOrder.findFirst({
        where: { id: dto.sourceDocId, organizationId: ctx.organizationId },
        include: {
          partner: { include: { addresses: { where: { isPrimary: true }, take: 1 } } },
          items: { include: { catalogItem: { include: { fiscalProfile: true } } } },
        },
      });
      if (!order) throw new NotFoundException('Pedido de venda não encontrado.');
      if (!systemMode) {
        await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, order.companyId);
      }

      const company = await this.prisma.company.findUniqueOrThrow({
        where: { id: order.companyId },
        include: { fiscalProfile: true },
      });
      const originUf = (company.fiscalProfile?.uf || company.state || 'SP').toUpperCase();
      const destUf = (order.partner.addresses[0]?.state || originUf).toUpperCase();
      const isInternal = originUf === destUf;

      docPayload = {
        companyId: order.companyId,
        branchId: order.branchId ?? undefined,
        partnerId: order.partnerId,
        model: dto.model || 'NFE',
        direction: 'OUTBOUND',
        operationType: 'SALE',
        originUf,
        destUf,
        sourceModule: 'commercial',
        sourceDocType: 'SALES_ORDER',
        sourceDocId: order.id,
        sourceDocNumber: order.number,
        idempotencyKey: `fiscal-src:SALES_ORDER:${order.id}`,
        items: order.items.map((it) => {
          const fp = it.catalogItem?.fiscalProfile;
          const cfop =
            it.itemType === 'SERVICE'
              ? '5933'
              : isInternal
                ? fp?.defaultCfopInternal || '5102'
                : fp?.defaultCfopInterstate || '6102';
          return {
            catalogItemId: it.catalogItemId ?? undefined,
            itemCode: it.itemCode,
            itemName: it.itemName,
            itemType: it.itemType,
            ncm: fp?.ncm ?? undefined,
            cest: fp?.cest ?? undefined,
            cfop,
            originCode: fp?.originCode ?? '0',
            cstOrCsosn: fp?.csosn || fp?.cstIcms || undefined,
            serviceCode: fp?.serviceCode ?? undefined,
            taxClassificationCode: fp?.taxClassificationCode ?? undefined,
            quantity: it.quantity.toString(),
            unitPrice: it.unitPrice.toString(),
          };
        }),
      };
    } else if (dto.sourceDocType === 'SHIPMENT') {
      const shipment = await this.prisma.shipment.findFirst({
        where: { id: dto.sourceDocId, organizationId: ctx.organizationId },
        include: {
          salesOrder: {
            include: {
              partner: { include: { addresses: { where: { isPrimary: true }, take: 1 } } },
            },
          },
          items: true,
        },
      });
      if (!shipment) throw new NotFoundException('Expedição não encontrada.');
      if (!systemMode) {
        await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, shipment.companyId);
      }

      const company = await this.prisma.company.findUniqueOrThrow({
        where: { id: shipment.companyId },
        include: { fiscalProfile: true },
      });
      const originUf = (company.fiscalProfile?.uf || company.state || 'SP').toUpperCase();
      const destUf = (shipment.salesOrder.partner.addresses[0]?.state || originUf).toUpperCase();
      const isInternal = originUf === destUf;

      const catalogIds = [...new Set(shipment.items.map((x) => x.catalogItemId))];
      const [soItems, catItems] = await Promise.all([
        this.prisma.salesOrderItem.findMany({ where: { salesOrderId: shipment.salesOrderId } }),
        catalogIds.length
          ? this.prisma.catalogItem.findMany({
              where: { id: { in: catalogIds } },
              include: { fiscalProfile: true },
            })
          : [],
      ]);
      const priceByCatalog = new Map(soItems.map((x) => [x.catalogItemId, x.unitPrice.toString()]));
      const catMap = new Map(catItems.map((c) => [c.id, c]));

      docPayload = {
        companyId: shipment.companyId,
        branchId: shipment.salesOrder.branchId ?? undefined,
        partnerId: shipment.salesOrder.partnerId,
        model: dto.model || 'NFE',
        direction: 'OUTBOUND',
        operationType: 'SALE',
        originUf,
        destUf,
        sourceModule: 'fulfillment',
        sourceDocType: 'SHIPMENT',
        sourceDocId: shipment.id,
        sourceDocNumber: shipment.number,
        idempotencyKey: `fiscal-src:SHIPMENT:${shipment.id}`,
        items: shipment.items.map((it) => {
          const cat = catMap.get(it.catalogItemId);
          const fp = cat?.fiscalProfile;
          return {
            catalogItemId: it.catalogItemId,
            itemCode: it.itemCode,
            itemName: it.itemName,
            itemType: cat?.type || 'PRODUCT',
            ncm: fp?.ncm ?? undefined,
            cest: fp?.cest ?? undefined,
            cfop: isInternal ? fp?.defaultCfopInternal || '5102' : fp?.defaultCfopInterstate || '6102',
            originCode: fp?.originCode ?? '0',
            cstOrCsosn: fp?.csosn || fp?.cstIcms || undefined,
            taxClassificationCode: fp?.taxClassificationCode ?? undefined,
            quantity: it.quantity.toString(),
            unitPrice: priceByCatalog.get(it.catalogItemId) || cat?.referencePrice?.toString() || '0',
          };
        }),
      };
    } else if (dto.sourceDocType === 'GOODS_RECEIPT') {
      const receipt = await this.prisma.goodsReceipt.findFirst({
        where: { id: dto.sourceDocId, organizationId: ctx.organizationId },
        include: {
          purchaseOrder: {
            include: {
              partner: { include: { addresses: { where: { isPrimary: true }, take: 1 } } },
            },
          },
          items: true,
        },
      });
      if (!receipt) throw new NotFoundException('Recebimento de mercadoria não encontrado.');
      if (!systemMode) {
        await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, receipt.companyId);
      }

      const company = await this.prisma.company.findUniqueOrThrow({
        where: { id: receipt.companyId },
        include: { fiscalProfile: true },
      });
      const destUf = (company.fiscalProfile?.uf || company.state || 'SP').toUpperCase();
      const originUf = (receipt.purchaseOrder.partner.addresses[0]?.state || destUf).toUpperCase();
      const isInternal = originUf === destUf;

      const catalogIds = [...new Set(receipt.items.map((x) => x.catalogItemId))];
      const catItems = catalogIds.length
        ? await this.prisma.catalogItem.findMany({
            where: { id: { in: catalogIds } },
            include: { fiscalProfile: true },
          })
        : [];
      const catMap = new Map(catItems.map((c) => [c.id, c]));

      docPayload = {
        companyId: receipt.companyId,
        branchId: receipt.purchaseOrder.branchId ?? undefined,
        partnerId: receipt.purchaseOrder.partnerId,
        model: dto.model || 'INTERNAL_ENTRY',
        direction: 'INBOUND',
        operationType: 'PURCHASE',
        originUf,
        destUf,
        sourceModule: 'purchasing',
        sourceDocType: 'GOODS_RECEIPT',
        sourceDocId: receipt.id,
        sourceDocNumber: receipt.number,
        idempotencyKey: `fiscal-src:GOODS_RECEIPT:${receipt.id}`,
        items: receipt.items.map((it) => {
          const cat = catMap.get(it.catalogItemId);
          const fp = cat?.fiscalProfile;
          return {
            catalogItemId: it.catalogItemId,
            itemCode: it.itemCode,
            itemName: it.itemName,
            itemType: cat?.type || 'PRODUCT',
            ncm: fp?.ncm ?? undefined,
            cest: fp?.cest ?? undefined,
            cfop: isInternal ? '1102' : '2102',
            originCode: fp?.originCode ?? '0',
            cstOrCsosn: fp?.csosn || fp?.cstIcms || undefined,
            taxClassificationCode: fp?.taxClassificationCode ?? undefined,
            quantity: it.quantityReceived.toString(),
            unitPrice: it.unitCost.toString(),
          };
        }),
      };
    } else {
      const transfer = await this.prisma.stockTransfer.findFirst({
        where: { id: dto.sourceDocId, organizationId: ctx.organizationId },
        include: {
          fromWarehouse: { include: { company: true } },
          toWarehouse: { include: { company: true } },
          items: true,
        },
      });
      if (!transfer) throw new NotFoundException('Transferência de estoque não encontrada.');
      if (!systemMode) {
        await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, transfer.fromWarehouse.companyId);
      }

      const originUf = (transfer.fromWarehouse.company.state || 'SP').toUpperCase();
      const destUf = (transfer.toWarehouse.company.state || originUf).toUpperCase();
      const isInternal = originUf === destUf;

      const catalogIds = [...new Set(transfer.items.map((x) => x.catalogItemId))];
      const catItems = catalogIds.length
        ? await this.prisma.catalogItem.findMany({
            where: { id: { in: catalogIds } },
            include: { fiscalProfile: true },
          })
        : [];
      const catMap = new Map(catItems.map((c) => [c.id, c]));

      docPayload = {
        companyId: transfer.fromWarehouse.companyId,
        model: dto.model || 'NFE',
        direction: 'OUTBOUND',
        operationType: 'TRANSFER',
        originUf,
        destUf,
        sourceModule: 'inventory',
        sourceDocType: 'STOCK_TRANSFER',
        sourceDocId: transfer.id,
        sourceDocNumber: transfer.number,
        idempotencyKey: `fiscal-src:STOCK_TRANSFER:${transfer.id}`,
        items: transfer.items.map((it) => {
          const cat = catMap.get(it.catalogItemId);
          const fp = cat?.fiscalProfile;
          return {
            catalogItemId: it.catalogItemId,
            itemCode: it.itemCode,
            itemName: it.itemName,
            itemType: cat?.type || 'PRODUCT',
            ncm: fp?.ncm ?? undefined,
            cfop: isInternal ? '5152' : '6152',
            originCode: fp?.originCode ?? '0',
            quantity: it.quantity.toString(),
            unitPrice: cat?.avgUnitCost?.toString() || cat?.costPrice?.toString() || '0',
          };
        }),
      };
    }

    const created = await this.createDocument(ctx, docPayload, requestId, systemMode);
    if (dto.prepareImmediately) {
      return this.prepareDocument(ctx, created.id, requestId, systemMode);
    }
    return created;
  }

  /**
   * Validates fiscal data and generates internal XML draft WITHOUT claiming SEFAZ transmission or authorization.
   */
  async prepareDocument(ctx: AuthContext, id: string, requestId?: string, systemMode = false) {
    const doc = await this.getDocument(ctx, id, systemMode);
    if (!['DRAFT', 'VALIDATED'].includes(doc.status)) {
      throw new ConflictException(`Documento ${doc.number} no estado "${doc.status}" não pode ser preparado.`);
    }
    if (doc.period?.status === 'CLOSED') {
      throw new ConflictException(`Período fiscal ${doc.period.code} fechado.`);
    }

    const profile = await this.prisma.companyFiscalProfile.findUnique({ where: { companyId: doc.companyId } });
    if (!profile) {
      throw new BadRequestException('Configure o perfil fiscal da empresa antes de validar/preparar o documento.');
    }

    if (doc.model === 'NFE') {
      for (const it of doc.items) {
        if (it.itemType === 'PRODUCT' && !validateNcmFormat(it.ncm)) {
          throw new BadRequestException(`Item ${it.itemCode} exige NCM de 8 dígitos para NF-e.`);
        }
      }
    }

    const xmlContent = buildInternalDraftFiscalXml({
      model: doc.model,
      series: doc.series,
      number: doc.number,
      direction: doc.direction,
      operationType: doc.operationType,
      issueDate: doc.issueDate,
      companyName: doc.company.legalName,
      companyDocument: doc.company.document,
      originUf: doc.originUf,
      destUf: doc.destUf,
      totalDocument: doc.totalDocument.toString(),
      totalTaxes: doc.totalTaxes.toString(),
      items: doc.items.map((it) => ({
        lineNumber: it.lineNumber,
        itemCode: it.itemCode,
        itemName: it.itemName,
        ncm: it.ncm,
        cfop: it.cfop,
        quantity: it.quantity.toString(),
        unitPrice: it.unitPrice.toString(),
        netTotal: it.netTotal.toString(),
        taxes: it.taxes.map((t) => ({
          taxType: t.taxType,
          taxableBase: t.taxableBase.toString(),
          ratePercent: t.ratePercent.toString(),
          taxAmount: t.taxAmount.toString(),
        })),
      })),
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.fiscalDocument.update({
        where: { id: doc.id },
        data: {
          status: 'PREPARED_UNTRANSMITTED',
          transmissionStatus: 'NOT_TRANSMITTED',
          xmlContent,
          version: { increment: 1 },
        },
      });
      await tx.fiscalDocumentEvent.create({
        data: {
          organizationId: ctx.organizationId,
          documentId: doc.id,
          eventType: 'PREPARED',
          reason: 'XML rascunho validado internamente (não transmitido à SEFAZ/Prefeitura)',
          payloadJson: { transmissionStatus: 'NOT_TRANSMITTED', model: doc.model },
          actorUserId: ctx.userId || null,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_DOCUMENT_PREPARED,
        aggregateType: 'fiscal_document',
        aggregateId: doc.id,
        payload: {
          companyId: doc.companyId,
          number: doc.number,
          model: doc.model,
          transmissionStatus: 'NOT_TRANSMITTED',
          totalTaxes: doc.totalTaxes.toString(),
        },
        idempotencyKey: `fiscal-doc-prepared:${doc.id}`,
        tx,
      });
      return saved;
    });

    await this.audit.record({
      ctx: systemMode ? ({ ...ctx, userId: ctx.userId || undefined } as unknown as AuthContext) : ctx,
      action: 'fiscal.document.prepare',
      resourceType: 'fiscal_document',
      resourceId: doc.id,
      changes: { before: { status: doc.status }, after: { status: updated.status, transmissionStatus: 'NOT_TRANSMITTED' } },
      requestId,
    });
    return this.getDocument(ctx, doc.id, systemMode);
  }

  async cancelDocument(ctx: AuthContext, id: string, dto: CancelFiscalDocumentDto, requestId?: string) {
    const doc = await this.getDocument(ctx, id);
    if (['CANCELLED', 'VOIDED_INUTILIZED'].includes(doc.status)) {
      throw new ConflictException(`Documento ${doc.number} já está ${doc.status}.`);
    }
    if (doc.period?.status === 'CLOSED') {
      throw new ConflictException(`Período fiscal ${doc.period.code} fechado impede cancelamento.`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.fiscalDocument.update({
        where: { id: doc.id },
        data: {
          status: 'CANCELLED',
          cancellationReason: dto.reason.trim(),
          cancelledAt: new Date(),
          cancelledById: ctx.userId,
          version: { increment: 1 },
        },
      });
      await tx.fiscalDocumentEvent.create({
        data: {
          organizationId: ctx.organizationId,
          documentId: doc.id,
          eventType: 'CANCELLED',
          reason: dto.reason.trim(),
          actorUserId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_DOCUMENT_CANCELLED,
        aggregateType: 'fiscal_document',
        aggregateId: doc.id,
        payload: { companyId: doc.companyId, number: doc.number, reason: dto.reason.trim() },
        idempotencyKey: `fiscal-doc-cancel:${doc.id}`,
        tx,
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.document.cancel',
      resourceType: 'fiscal_document',
      resourceId: doc.id,
      changes: { before: { status: doc.status }, after: { status: 'CANCELLED', reason: dto.reason } },
      requestId,
    });
    return this.getDocument(ctx, doc.id);
  }

  async voidDocument(ctx: AuthContext, id: string, dto: VoidFiscalDocumentDto, requestId?: string) {
    const doc = await this.getDocument(ctx, id);
    if (doc.status !== 'DRAFT') {
      throw new ConflictException('Inutilização interna permitida apenas para numeração em rascunho não transmitida.');
    }
    if (doc.period?.status === 'CLOSED') {
      throw new ConflictException(`Período fiscal ${doc.period.code} fechado.`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.fiscalDocument.update({
        where: { id: doc.id },
        data: {
          status: 'VOIDED_INUTILIZED',
          voidReason: dto.reason.trim(),
          voidedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.fiscalDocumentEvent.create({
        data: {
          organizationId: ctx.organizationId,
          documentId: doc.id,
          eventType: 'VOIDED_INUTILIZED',
          reason: dto.reason.trim(),
          actorUserId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_DOCUMENT_VOIDED,
        aggregateType: 'fiscal_document',
        aggregateId: doc.id,
        payload: { companyId: doc.companyId, number: doc.number, reason: dto.reason.trim() },
        idempotencyKey: `fiscal-doc-void:${doc.id}`,
        tx,
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.document.void',
      resourceType: 'fiscal_document',
      resourceId: doc.id,
      changes: { before: { status: doc.status }, after: { status: 'VOIDED_INUTILIZED', reason: dto.reason } },
      requestId,
    });
    return this.getDocument(ctx, doc.id);
  }

  async createReturnDocument(
    ctx: AuthContext,
    originalId: string,
    dto: CreateReturnDocumentDto,
    requestId?: string,
  ) {
    const orig = await this.getDocument(ctx, originalId);
    if (['CANCELLED', 'VOIDED_INUTILIZED'].includes(orig.status)) {
      throw new ConflictException('Não é possível gerar devolução de documento cancelado ou inutilizado.');
    }

    const returnDirection: FiscalDocumentDirection = orig.direction === 'OUTBOUND' ? 'INBOUND' : 'OUTBOUND';
    const returnOpType: FiscalOperationTypeCode = returnDirection === 'INBOUND' ? 'RETURN_IN' : 'RETURN_OUT';
    const defaultReturnCfop =
      returnDirection === 'INBOUND'
        ? orig.scope === 'INTERSTATE'
          ? '2202'
          : '1202'
        : orig.scope === 'INTERSTATE'
          ? '6202'
          : '5202';

    const cfopToUse = dto.cfopOverride || defaultReturnCfop;
    const created = await this.createDocument(
      ctx,
      {
        companyId: orig.companyId,
        branchId: orig.branchId ?? undefined,
        partnerId: orig.partnerId ?? undefined,
        model: orig.model,
        direction: returnDirection,
        operationType: returnOpType,
        originUf: orig.destUf,
        destUf: orig.originUf,
        sourceModule: 'fiscal',
        sourceDocType: 'FISCAL_RETURN',
        sourceDocId: orig.id,
        sourceDocNumber: orig.number,
        notes: `Devolução de ${orig.number}: ${dto.reason.trim()}`,
        items: orig.items.map((it) => ({
          catalogItemId: it.catalogItemId ?? undefined,
          itemCode: it.itemCode,
          itemName: it.itemName,
          itemType: it.itemType,
          ncm: it.ncm ?? undefined,
          cest: it.cest ?? undefined,
          cfop: cfopToUse,
          originCode: it.originCode,
          cstOrCsosn: it.cstOrCsosn ?? undefined,
          serviceCode: it.serviceCode ?? undefined,
          taxClassificationCode: it.taxClassificationCode ?? undefined,
          quantity: it.quantity.toString(),
          unitPrice: it.unitPrice.toString(),
          discountAmount: it.discountAmount.toString(),
          freightAmount: it.freightAmount.toString(),
        })),
      },
      requestId,
    );

    await this.prisma.fiscalDocument.update({
      where: { id: created.id },
      data: { returnedDocumentId: orig.id },
    });
    await this.prisma.fiscalDocumentEvent.create({
      data: {
        organizationId: ctx.organizationId,
        documentId: orig.id,
        eventType: 'RETURN_LINKED',
        reason: dto.reason.trim(),
        payloadJson: { returnDocumentId: created.id, returnNumber: created.number },
        actorUserId: ctx.userId,
      },
    });

    return this.getDocument(ctx, created.id);
  }

  /* ──────────────────────────────────────────────────────────
   * Apuration, Adjustments, Finance Tax Payables & Divergences
   * ────────────────────────────────────────────────────────── */

  async listApurations(ctx: AuthContext, requestedCompanyId?: string, periodId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.fiscalApuration.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(periodId ? { periodId } : {}),
      },
      orderBy: [{ executedAt: 'desc' }],
      include: {
        period: true,
        lines: { orderBy: { taxType: 'asc' } },
        adjustments: { orderBy: { createdAt: 'desc' } },
        obligations: true,
      },
    });
  }

  async getApuration(ctx: AuthContext, id: string) {
    const ap = await this.prisma.fiscalApuration.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        period: true,
        lines: { orderBy: { taxType: 'asc' } },
        adjustments: { orderBy: { createdAt: 'desc' } },
        obligations: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!ap) throw new NotFoundException('Apuração fiscal não encontrada.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, ap.companyId);
    return ap;
  }

  async runApuration(ctx: AuthContext, dto: RunFiscalApurationDto, requestId?: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id: dto.periodId, organizationId: ctx.organizationId },
    });
    if (!period) throw new NotFoundException('Período fiscal não encontrado.');
    const companyId = await this.resolveCompanyId(ctx, dto.companyId || period.companyId);
    if (companyId !== period.companyId) {
      throw new BadRequestException('Período não pertence à empresa informada.');
    }
    if (period.status === 'CLOSED') {
      throw new ConflictException(`Período fiscal ${period.code} está fechado.`);
    }

    const docs = await this.prisma.fiscalDocument.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        periodId: period.id,
        status: { in: ['VALIDATED', 'PREPARED_UNTRANSMITTED', 'AUTHORIZED_EXTERNAL'] },
      },
      include: { items: { include: { taxes: true } } },
    });

    // Carry over adjustments from previous apuration of same period if user already recorded adjustments
    const prevApuration = await this.prisma.fiscalApuration.findFirst({
      where: { periodId: period.id },
      orderBy: { version: 'desc' },
      include: { adjustments: true },
    });
    const nextVersion = (prevApuration?.version ?? 0) + 1;

    const taxAgg = new Map<
      FiscalTaxType,
      { taxableBase: Prisma.Decimal; debit: Prisma.Decimal; credit: Prisma.Decimal; adjDebit: Prisma.Decimal; adjCredit: Prisma.Decimal }
    >();
    const ensureTax = (t: FiscalTaxType) => {
      let cur = taxAgg.get(t);
      if (!cur) {
        cur = { taxableBase: d(0), debit: d(0), credit: d(0), adjDebit: d(0), adjCredit: d(0) };
        taxAgg.set(t, cur);
      }
      return cur;
    };

    let totalOutbound = d(0);
    let totalInbound = d(0);

    for (const doc of docs) {
      if (doc.direction === 'OUTBOUND') totalOutbound = totalOutbound.plus(doc.totalDocument);
      else totalInbound = totalInbound.plus(doc.totalDocument);

      for (const item of doc.items) {
        for (const t of item.taxes) {
          const entry = ensureTax(t.taxType);
          entry.taxableBase = entry.taxableBase.plus(t.taxableBase);
          if (doc.direction === 'OUTBOUND') {
            entry.debit = entry.debit.plus(t.taxAmount);
          } else {
            // Inbound recovery credit or return debit/credit
            const credit = d(t.creditAmount).greaterThan(0) ? d(t.creditAmount) : d(t.taxAmount);
            entry.credit = entry.credit.plus(credit);
          }
        }
      }
    }

    if (prevApuration) {
      for (const adj of prevApuration.adjustments) {
        const entry = ensureTax(adj.taxType);
        if (adj.kind === 'DEBIT_ADJUST' || adj.kind === 'REVERSAL') {
          entry.adjDebit = entry.adjDebit.plus(adj.amount);
        } else {
          entry.adjCredit = entry.adjCredit.plus(adj.amount);
        }
      }
    }

    // Check divergences vs operational confirmed SalesOrders & GoodsReceipts in period window
    const periodEndPlusOne = new Date(period.endDate.getTime() + 24 * 60 * 60 * 1000);
    const [confirmedSos, confirmedGrs] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where: {
          organizationId: ctx.organizationId,
          companyId,
          status: { in: ['CONFIRMED', 'IN_FULFILLMENT', 'COMPLETED'] },
          confirmedAt: { gte: period.startDate, lt: periodEndPlusOne },
        },
        select: { id: true, number: true, totalAmount: true },
      }),
      this.prisma.goodsReceipt.findMany({
        where: {
          organizationId: ctx.organizationId,
          companyId,
          status: 'CONFIRMED',
          confirmedAt: { gte: period.startDate, lt: periodEndPlusOne },
        },
        select: { id: true, number: true },
      }),
    ]);

    const linkedDocKeys = new Set(
      (
        await this.prisma.fiscalDocument.findMany({
          where: {
            organizationId: ctx.organizationId,
            companyId,
            status: { notIn: ['CANCELLED', 'VOIDED_INUTILIZED'] },
            sourceDocId: { not: null },
          },
          select: { sourceDocType: true, sourceDocId: true },
        })
      ).map((x) => `${x.sourceDocType}:${x.sourceDocId}`),
    );

    const apuration = await this.prisma.$transaction(async (tx) => {
      let totalDebits = d(0);
      let totalCredits = d(0);
      let totalNetPayable = d(0);

      const lineCreates: Prisma.FiscalApurationLineCreateWithoutApurationInput[] = [];
      for (const [taxType, agg] of taxAgg.entries()) {
        const grossDeb = agg.debit.plus(agg.adjDebit);
        const grossCred = agg.credit.plus(agg.adjCredit);
        const diff = grossDeb.minus(grossCred);
        const netPayable = diff.greaterThan(0) ? roundMoney(diff) : d(0);
        const carriedCredit = diff.lessThan(0) ? roundMoney(diff.abs()) : d(0);

        totalDebits = totalDebits.plus(grossDeb);
        totalCredits = totalCredits.plus(grossCred);
        totalNetPayable = totalNetPayable.plus(netPayable);

        lineCreates.push({
          taxType,
          taxableBase: roundMoney(agg.taxableBase),
          debitAmount: roundMoney(agg.debit),
          creditAmount: roundMoney(agg.credit),
          adjustmentsDebit: roundMoney(agg.adjDebit),
          adjustmentsCredit: roundMoney(agg.adjCredit),
          netPayableAmount: netPayable,
          carriedCreditAmount: carriedCredit,
        });
      }

      const created = await tx.fiscalApuration.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          periodId: period.id,
          version: nextVersion,
          status: 'CONSOLIDATED',
          documentCount: docs.length,
          totalOutbound: roundMoney(totalOutbound),
          totalInbound: roundMoney(totalInbound),
          totalDebits: roundMoney(totalDebits),
          totalCredits: roundMoney(totalCredits),
          totalNetPayable: roundMoney(totalNetPayable),
          notes: dto.notes?.trim() || null,
          executedById: ctx.userId,
          snapshotJson: {
            periodCode: period.code,
            documentIds: docs.map((x) => x.id),
            version: nextVersion,
          },
          lines: { create: lineCreates },
        },
        include: { lines: true, period: true },
      });

      if (prevApuration?.adjustments.length) {
        for (const adj of prevApuration.adjustments) {
          await tx.fiscalApurationAdjustment.create({
            data: {
              organizationId: ctx.organizationId,
              companyId,
              apurationId: created.id,
              taxType: adj.taxType,
              kind: adj.kind,
              amount: adj.amount,
              reason: adj.reason,
              legalBasis: adj.legalBasis,
              createdById: adj.createdById,
            },
          });
        }
      }

      for (const so of confirmedSos) {
        if (!linkedDocKeys.has(`SALES_ORDER:${so.id}`) && !linkedDocKeys.has(`SHIPMENT:${so.id}`)) {
          const existingDiv = await tx.fiscalDivergence.findFirst({
            where: {
              organizationId: ctx.organizationId,
              companyId,
              sourceDocType: 'SALES_ORDER',
              sourceDocId: so.id,
              status: 'OPEN',
            },
          });
          if (!existingDiv) {
            await tx.fiscalDivergence.create({
              data: {
                organizationId: ctx.organizationId,
                companyId,
                periodId: period.id,
                code: 'MISSING_FISCAL_DOC',
                sourceDocType: 'SALES_ORDER',
                sourceDocId: so.id,
                sourceDocNum: so.number,
                severity: 'WARNING',
                description: `Pedido de venda confirmado ${so.number} sem documento fiscal associado no período ${period.code}.`,
                expectedValue: so.totalAmount,
                actualValue: d(0),
              },
            });
          }
        }
      }

      for (const gr of confirmedGrs) {
        if (!linkedDocKeys.has(`GOODS_RECEIPT:${gr.id}`)) {
          const existingDiv = await tx.fiscalDivergence.findFirst({
            where: {
              organizationId: ctx.organizationId,
              companyId,
              sourceDocType: 'GOODS_RECEIPT',
              sourceDocId: gr.id,
              status: 'OPEN',
            },
          });
          if (!existingDiv) {
            await tx.fiscalDivergence.create({
              data: {
                organizationId: ctx.organizationId,
                companyId,
                periodId: period.id,
                code: 'MISSING_INBOUND_DOC',
                sourceDocType: 'GOODS_RECEIPT',
                sourceDocId: gr.id,
                sourceDocNum: gr.number,
                severity: 'INFO',
                description: `Recebimento ${gr.number} sem documento fiscal de entrada escriturado no período ${period.code}.`,
              },
            });
          }
        }
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_APURATION_COMPLETED,
        aggregateType: 'fiscal_apuration',
        aggregateId: created.id,
        payload: {
          companyId,
          periodId: period.id,
          periodCode: period.code,
          totalNetPayable: totalNetPayable.toFixed(2),
          documentCount: docs.length,
        },
        idempotencyKey: `fiscal-apuration:${created.id}`,
        tx,
      });

      return created;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.apuration.run',
      resourceType: 'fiscal_apuration',
      resourceId: apuration.id,
      changes: { after: { periodCode: period.code, version: apuration.version, totalNetPayable: apuration.totalNetPayable.toString() } },
      requestId,
    });
    return this.getApuration(ctx, apuration.id);
  }

  async addApurationAdjustment(
    ctx: AuthContext,
    apurationId: string,
    dto: CreateApurationAdjustmentDto,
    requestId?: string,
  ) {
    const ap = await this.getApuration(ctx, apurationId);
    if (ap.period.status === 'CLOSED' || ap.status === 'CLOSED') {
      throw new ConflictException('Período fiscal fechado não permite ajustes.');
    }

    const amount = roundMoney(d(dto.amount));
    if (amount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Valor do ajuste deve ser maior que zero.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.fiscalApurationAdjustment.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: ap.companyId,
          apurationId: ap.id,
          taxType: dto.taxType,
          kind: dto.kind,
          amount,
          reason: dto.reason.trim(),
          legalBasis: dto.legalBasis?.trim() || null,
          createdById: ctx.userId,
        },
      });

      const existingLine = await tx.fiscalApurationLine.findUnique({
        where: { apurationId_taxType: { apurationId: ap.id, taxType: dto.taxType } },
      });

      const isDebitSide = dto.kind === 'DEBIT_ADJUST' || dto.kind === 'REVERSAL';
      const baseDeb = existingLine ? d(existingLine.debitAmount) : d(0);
      const baseCred = existingLine ? d(existingLine.creditAmount) : d(0);
      const adjDeb = (existingLine ? d(existingLine.adjustmentsDebit) : d(0)).plus(isDebitSide ? amount : d(0));
      const adjCred = (existingLine ? d(existingLine.adjustmentsCredit) : d(0)).plus(!isDebitSide ? amount : d(0));
      const diff = baseDeb.plus(adjDeb).minus(baseCred.plus(adjCred));
      const netPayable = diff.greaterThan(0) ? roundMoney(diff) : d(0);
      const carriedCredit = diff.lessThan(0) ? roundMoney(diff.abs()) : d(0);

      await tx.fiscalApurationLine.upsert({
        where: { apurationId_taxType: { apurationId: ap.id, taxType: dto.taxType } },
        update: {
          adjustmentsDebit: roundMoney(adjDeb),
          adjustmentsCredit: roundMoney(adjCred),
          netPayableAmount: netPayable,
          carriedCreditAmount: carriedCredit,
        },
        create: {
          apurationId: ap.id,
          taxType: dto.taxType,
          adjustmentsDebit: roundMoney(adjDeb),
          adjustmentsCredit: roundMoney(adjCred),
          netPayableAmount: netPayable,
          carriedCreditAmount: carriedCredit,
        },
      });

      const allLines = await tx.fiscalApurationLine.findMany({ where: { apurationId: ap.id } });
      let sumDeb = d(0);
      let sumCred = d(0);
      let sumPay = d(0);
      for (const l of allLines) {
        sumDeb = sumDeb.plus(l.debitAmount).plus(l.adjustmentsDebit);
        sumCred = sumCred.plus(l.creditAmount).plus(l.adjustmentsCredit);
        sumPay = sumPay.plus(l.netPayableAmount);
      }
      await tx.fiscalApuration.update({
        where: { id: ap.id },
        data: {
          totalDebits: roundMoney(sumDeb),
          totalCredits: roundMoney(sumCred),
          totalNetPayable: roundMoney(sumPay),
        },
      });
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.apuration.adjust',
      resourceType: 'fiscal_apuration',
      resourceId: ap.id,
      changes: { after: { taxType: dto.taxType, kind: dto.kind, amount: amount.toString(), reason: dto.reason } },
      requestId,
    });
    return this.getApuration(ctx, ap.id);
  }

  async listObligations(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.fiscalTaxObligation.findMany({
      where: { organizationId: ctx.organizationId, companyId },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      include: {
        period: { select: { id: true, code: true } },
      },
    });
  }

  async generateTaxObligation(
    ctx: AuthContext,
    apurationId: string,
    dto: GenerateObligationDto,
    requestId?: string,
  ) {
    const ap = await this.getApuration(ctx, apurationId);
    const line = ap.lines.find((l) => l.taxType === dto.taxType);
    if (!line || d(line.netPayableAmount).lessThanOrEqualTo(0)) {
      throw new BadRequestException(`Não há saldo devedor apurado para ${dto.taxType} nesta apuração.`);
    }

    const idempotencyKey = `fiscal-obl:${ap.id}:${dto.taxType}`;
    const existing = await this.prisma.fiscalTaxObligation.findUnique({ where: { idempotencyKey } });
    if (existing) return existing;

    const dueDate = toUtcDateOnly(dto.dueDate);
    const profile = await this.prisma.companyFiscalProfile.findUnique({ where: { companyId: ap.companyId } });
    const taxPartnerId = dto.taxAuthorityPartnerId || profile?.taxAuthorityPartnerId || null;

    if (dto.createFinancePayable && !taxPartnerId) {
      throw new BadRequestException(
        'Para enviar obrigação tributária ao Financeiro (Contas a Pagar), informe o parceiro fazendário (SEFAZ/RFB/Prefeitura) ou configure-o no perfil fiscal da empresa.',
      );
    }

    const obligation = await this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(ctx.organizationId, ap.companyId, 'FISCAL_OBLIGATION', tx);
      const created = await tx.fiscalTaxObligation.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: ap.companyId,
          periodId: ap.periodId,
          apurationId: ap.id,
          number,
          taxType: dto.taxType,
          revenueCode: dto.revenueCode?.trim() || null,
          dueDate,
          amount: line.netPayableAmount,
          status: dto.createFinancePayable ? 'SENT_TO_FINANCE' : 'OPEN',
          idempotencyKey,
          notes: dto.notes?.trim() || `Guia ${dto.taxType} competência ${ap.period.code}`,
          createdById: ctx.userId,
        },
      });

      if (dto.createFinancePayable && taxPartnerId) {
        const payRecognitionKey = `AP:FISCAL_OBLIGATION:${created.id}`;
        const existingPayable = await tx.payable.findUnique({ where: { recognitionKey: payRecognitionKey } });
        if (!existingPayable) {
          const payNumber = await this.numbers.next(ctx.organizationId, ap.companyId, 'PAYABLE', tx);
          const payable = await tx.payable.create({
            data: {
              organizationId: ctx.organizationId,
              companyId: ap.companyId,
              partnerId: taxPartnerId,
              number: payNumber,
              installment: 1,
              installmentCount: 1,
              status: 'OPEN',
              issueDate: toUtcDateOnly(new Date()),
              competenceDate: ap.period.endDate,
              dueDate,
              originalAmount: line.netPayableAmount,
              openAmount: line.netPayableAmount,
              categoryId: profile?.defaultPayableCategoryId ?? null,
              sourceDocType: 'FISCAL_OBLIGATION',
              sourceDocId: created.id,
              recognitionKey: payRecognitionKey,
              notes: `Tributo a recolher ${dto.taxType} (${ap.period.code}) — ${created.number}`,
              history: { create: { toStatus: 'OPEN', reason: 'Obrigação fiscal apurada' } },
            },
          });
          await tx.fiscalTaxObligation.update({
            where: { id: created.id },
            data: { payableId: payable.id },
          });
          created.payableId = payable.id;
        }
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FISCAL_OBLIGATION_CREATED,
        aggregateType: 'fiscal_tax_obligation',
        aggregateId: created.id,
        payload: {
          companyId: ap.companyId,
          taxType: dto.taxType,
          amount: line.netPayableAmount.toString(),
          dueDate: dueDate.toISOString().slice(0, 10),
          payableId: created.payableId ?? null,
        },
        idempotencyKey: `outbox:${idempotencyKey}`,
        tx,
      });

      return created;
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.obligation.create',
      resourceType: 'fiscal_tax_obligation',
      resourceId: obligation.id,
      changes: { after: { number: obligation.number, taxType: dto.taxType, payableId: obligation.payableId } },
      requestId,
    });
    return obligation;
  }

  /**
   * Builds accounting traceability breakdown from an apuration without creating duplicate entries
   * against existing Finance/Sales/Purchasing accounting rules.
   */
  async getApurationAccountingSummary(ctx: AuthContext, apurationId: string) {
    const ap = await this.getApuration(ctx, apurationId);
    const docs = await this.prisma.fiscalDocument.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId: ap.companyId,
        periodId: ap.periodId,
        status: { in: ['VALIDATED', 'PREPARED_UNTRANSMITTED', 'AUTHORIZED_EXTERNAL'] },
      },
      include: {
        items: { include: { taxes: true } },
      },
    });

    const accountTotals = new Map<string, { accountingAccountId: string | null; taxType: string; totalAmount: Prisma.Decimal }>();
    for (const doc of docs) {
      for (const it of doc.items) {
        for (const t of it.taxes) {
          const key = `${t.taxType}:${t.accountingAccountId || 'UNMAPPED'}`;
          const cur = accountTotals.get(key) || {
            accountingAccountId: t.accountingAccountId,
            taxType: t.taxType,
            totalAmount: d(0),
          };
          cur.totalAmount = cur.totalAmount.plus(t.taxAmount);
          accountTotals.set(key, cur);
        }
      }
    }

    const accountIds = [...new Set([...accountTotals.values()].map((x) => x.accountingAccountId).filter(Boolean) as string[])];
    const accounts = accountIds.length
      ? await this.prisma.accountingAccount.findMany({
          where: { id: { in: accountIds }, organizationId: ctx.organizationId },
          select: { id: true, code: true, name: true, nature: true },
        })
      : [];
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    return {
      apurationId: ap.id,
      periodCode: ap.period.code,
      totalDebits: ap.totalDebits.toString(),
      totalCredits: ap.totalCredits.toString(),
      totalNetPayable: ap.totalNetPayable.toString(),
      accountBreakdown: [...accountTotals.values()].map((x) => ({
        taxType: x.taxType,
        accountingAccount: x.accountingAccountId ? accMap.get(x.accountingAccountId) ?? null : null,
        totalAmount: roundMoney(x.totalAmount).toFixed(2),
      })),
    };
  }

  /**
   * Explicitly posts net payable tax accrual to AccountingService using a deterministic idempotency key
   * so repeated calls never generate duplicate accounting entries.
   */
  async postApurationToAccounting(
    ctx: AuthContext,
    apurationId: string,
    dto: PostApurationAccountingDto,
    requestId?: string,
  ) {
    const ap = await this.getApuration(ctx, apurationId);
    const amount = roundMoney(d(ap.totalNetPayable));
    if (amount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Apuração não possui saldo devedor líquido a contabilizar.');
    }

    const idempotencyKey = `fiscal-apuration-acct:${ap.id}`;
    const existing = await this.prisma.accountingEntry.findFirst({
      where: { organizationId: ctx.organizationId, idempotencyKey },
      include: { lines: true },
    });
    if (existing) {
      return existing;
    }

    const competenceDateStr = ap.period.endDate.toISOString().slice(0, 10);
    const entry = await this.accounting.createEntry(
      ctx,
      {
        companyId: ap.companyId,
        journalId: dto.journalId,
        documentDate: competenceDateStr,
        competenceDate: competenceDateStr,
        memo: dto.memo?.trim() || `Apuração fiscal consolidada ${ap.period.code} (v${ap.version})`,
        sourceDocType: 'FISCAL_APURATION',
        sourceDocId: ap.id,
        sourceDocNumber: ap.period.code,
        idempotencyKey,
        postImmediately: true,
        lines: [
          {
            accountId: dto.debitAccountId,
            nature: 'DEBIT',
            amount: amount.toFixed(2),
            memo: `Despesa / Apuração de tributos ${ap.period.code}`,
          },
          {
            accountId: dto.creditAccountId,
            nature: 'CREDIT',
            amount: amount.toFixed(2),
            memo: `Tributos a recolher ${ap.period.code}`,
          },
        ],
      },
      requestId,
    );

    const snap = (ap.snapshotJson && typeof ap.snapshotJson === 'object' ? ap.snapshotJson : {}) as Record<
      string,
      unknown
    >;
    await this.prisma.fiscalApuration.update({
      where: { id: ap.id },
      data: {
        snapshotJson: {
          ...snap,
          accountingEntryId: entry.id,
          accountingEntryNumber: entry.number,
        } as Prisma.InputJsonValue,
      },
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.apuration.post_accounting',
      resourceType: 'fiscal_apuration',
      resourceId: ap.id,
      changes: { after: { accountingEntryId: entry.id, accountingEntryNumber: entry.number, amount: amount.toFixed(2) } },
      requestId,
    });
    return entry;
  }

  /* ──────────────────────────────────────────────────────────
   * Divergences & Accessory Obligations Pre-validation
   * ────────────────────────────────────────────────────────── */

  async listDivergences(ctx: AuthContext, requestedCompanyId?: string, status?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.fiscalDivergence.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(status ? { status: status as 'OPEN' | 'RESOLVED' | 'IGNORED' } : {}),
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: { period: { select: { id: true, code: true } } },
    });
  }

  async resolveDivergence(ctx: AuthContext, id: string, dto: ResolveDivergenceDto, requestId?: string) {
    const div = await this.prisma.fiscalDivergence.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!div) throw new NotFoundException('Divergência fiscal não encontrada.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, div.companyId);

    const updated = await this.prisma.fiscalDivergence.update({
      where: { id },
      data: {
        status: dto.status,
        resolutionNote: dto.resolutionNote.trim(),
        resolvedById: ctx.userId,
        resolvedAt: new Date(),
      },
    });
    await this.audit.record({
      ctx,
      action: 'fiscal.divergence.resolve',
      resourceType: 'fiscal_divergence',
      resourceId: id,
      changes: { before: { status: div.status }, after: { status: dto.status, resolutionNote: dto.resolutionNote } },
      requestId,
    });
    return updated;
  }

  async listAccessoryReports(ctx: AuthContext, requestedCompanyId?: string, periodId?: string) {
    const companyId = await this.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.fiscalObligationReport.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(periodId ? { periodId } : {}),
      },
      orderBy: { generatedAt: 'desc' },
      include: { period: { select: { id: true, code: true } } },
    });
  }

  /**
   * Pre-validates data and builds an internal non-official preparation summary for SPED/EFD/ECD/ECF.
   * Explicitly marks readiness and never claims official Receita Federal/SEFAZ transmission.
   */
  async generateAccessoryReport(ctx: AuthContext, dto: GenerateAccessoryReportDto, requestId?: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id: dto.periodId, organizationId: ctx.organizationId },
    });
    if (!period) throw new NotFoundException('Período fiscal não encontrado.');
    const companyId = await this.resolveCompanyId(ctx, dto.companyId || period.companyId);
    if (companyId !== period.companyId) {
      throw new BadRequestException('Período não pertence à empresa selecionada.');
    }

    const [company, profile, docs, apuration, openDivergences] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
      this.prisma.companyFiscalProfile.findUnique({ where: { companyId } }),
      this.prisma.fiscalDocument.findMany({
        where: { periodId: period.id, status: { in: ['VALIDATED', 'PREPARED_UNTRANSMITTED', 'AUTHORIZED_EXTERNAL'] } },
        include: { items: true },
      }),
      this.prisma.fiscalApuration.findFirst({
        where: { periodId: period.id },
        orderBy: { version: 'desc' },
        include: { lines: true },
      }),
      this.prisma.fiscalDivergence.count({ where: { periodId: period.id, status: 'OPEN' } }),
    ]);

    const issues: string[] = [];
    if (!profile) issues.push('Perfil fiscal da empresa não configurado.');
    if (profile && !profile.stateRegistration && ['SPED_FISCAL'].includes(dto.obligationType)) {
      issues.push('Inscrição Estadual (IE) ausente no perfil fiscal para EFD ICMS/IPI.');
    }
    if (profile && !profile.municipalityCode) {
      issues.push('Código IBGE do município ausente no perfil fiscal.');
    }
    if (!apuration) {
      issues.push(`Apuração fiscal do período ${period.code} ainda não consolidada.`);
    }
    if (openDivergences > 0) {
      issues.push(`Existem ${openDivergences} divergência(s) aberta(s) no período ${period.code}.`);
    }
    for (const doc of docs) {
      for (const it of doc.items) {
        if (it.itemType === 'PRODUCT' && !validateNcmFormat(it.ncm)) {
          issues.push(`Documento ${doc.number} item ${it.itemCode}: NCM ausente ou inválido.`);
        }
      }
    }

    const readiness = issues.length === 0 ? 'INTERNAL_DRAFT_READY' : 'HAS_PREVALIDATION_ISSUES';
    const layoutVersion =
      dto.obligationType === 'SPED_FISCAL'
        ? 'EFD-ICMS-IPI-PREP-v1'
        : dto.obligationType === 'EFD_CONTRIBUICOES'
          ? 'EFD-CONTRIB-PREP-v1'
          : `${dto.obligationType}-PREP-v1`;

    const previewLines = [
      `|0000|PREP_INTERNA_NAO_OFICIAL|${dto.obligationType}|${period.startDate.toISOString().slice(0, 10)}|${period.endDate.toISOString().slice(0, 10)}|${company.legalName}|${company.document}|${profile?.uf || company.state || ''}|`,
      `|DOCS|COUNT=${docs.length}|APURATION=${apuration ? `v${apuration.version}` : 'NONE'}|ISSUES=${issues.length}|`,
      ...(apuration?.lines.map(
        (l) =>
          `|APUR|${l.taxType}|BC=${l.taxableBase.toString()}|DEB=${l.debitAmount.toString()}|CRED=${l.creditAmount.toString()}|PAY=${l.netPayableAmount.toString()}|`,
      ) ?? []),
      '|9999|FIM_ESTRUTURA_PREPARATORIA|',
    ];

    const report = await this.prisma.fiscalObligationReport.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        periodId: period.id,
        obligationType: dto.obligationType,
        layoutVersion,
        readiness,
        issuesCount: issues.length,
        summaryJson: {
          disclaimer: 'Estrutura preparatória interna. Não validada em PVA oficial nem transmitida à RFB/SEFAZ.',
          documentCount: docs.length,
          apurationId: apuration?.id ?? null,
          taxLinesCount: apuration?.lines.length ?? 0,
        },
        issuesJson: issues,
        previewText: previewLines.join('\n'),
        generatedById: ctx.userId,
      },
      include: { period: { select: { id: true, code: true } } },
    });

    await this.audit.record({
      ctx,
      action: 'fiscal.accessory_report.generate',
      resourceType: 'fiscal_obligation_report',
      resourceId: report.id,
      changes: { after: { obligationType: dto.obligationType, readiness, issuesCount: issues.length } },
      requestId,
    });
    return report;
  }
}
