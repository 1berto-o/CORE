import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EVENT_TYPES } from '@core/contracts';
import {
  AccountingEntryOrigin,
  AccountingIntegrationStatus,
  AccountingNature,
  Prisma,
} from '@prisma/client';
import * as crypto from 'crypto';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { EntryLineInput, moneyDecimal, validateDoubleEntry } from './accounting-engine';
import { AccountingService } from './accounting.service';
import {
  CreatePostingRuleDto,
  IgnoreIntegrationDto,
  IntegrationQueryDto,
  ReprocessIntegrationDto,
  UpdatePostingRuleDto,
} from './dto/accounting.dto';

interface ResolvedAccountingIntent {
  companyId: string;
  branchId?: string | null;
  sourceDocType: string;
  sourceDocId: string;
  sourceDocNumber?: string | null;
  competenceDate: Date;
  documentDate: Date;
  amount: Prisma.Decimal;
  originModule: string;
  partnerId?: string | null;
  costCenterId?: string | null;
  projectId?: string | null;
  contractId?: string | null;
  reversalOfSourceDocId?: string;
  skipReason?: string;
  failureCode?: string;
  failureMessage?: string;
}

@Injectable()
export class AccountingIntegrationService {
  private readonly logger = new Logger(AccountingIntegrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounting: AccountingService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authz: AuthorizationService,
    private readonly config: ConfigService,
  ) {}

  /* ──────────────────────────────────────────────────────────
   * Worker HMAC Verification
   * ────────────────────────────────────────────────────────── */

  verifyWorkerSignature(ts?: string, sig?: string, subject?: string) {
    const secret =
      this.config.get<string>('auth.accessSecret') || process.env.JWT_ACCESS_SECRET;
    if (!secret) {
      throw new UnauthorizedException('JWT_ACCESS_SECRET não configurado para assinatura interna.');
    }
    if (!ts || !sig || !subject) {
      throw new UnauthorizedException('Assinatura interna de worker ausente.');
    }
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 5 * 60_000) {
      throw new UnauthorizedException('Timestamp da requisição interna expirado.');
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${ts}:${subject}`)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(sig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Assinatura HMAC interna inválida.');
    }
  }

  /* ──────────────────────────────────────────────────────────
   * Posting Rules CRUD & Version History
   * ────────────────────────────────────────────────────────── */

  async listPostingRules(
    ctx: AuthContext,
    requestedCompanyId?: string,
    eventType?: string,
    activeOnly?: string,
  ) {
    const companyId = await this.accounting.resolveCompanyId(ctx, requestedCompanyId);
    return this.prisma.accountingPostingRule.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        ...(eventType ? { eventType } : {}),
        ...(activeOnly === 'true' ? { isActive: true } : {}),
      },
      orderBy: [{ priority: 'asc' }, { code: 'asc' }],
      include: {
        journal: { select: { id: true, code: true, name: true } },
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
      },
    });
  }

  async getPostingRuleHistory(ctx: AuthContext, ruleId: string) {
    const rule = await this.prisma.accountingPostingRule.findFirst({
      where: { id: ruleId, organizationId: ctx.organizationId },
    });
    if (!rule) throw new NotFoundException('Regra de contabilização não encontrada.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rule.companyId);

    return this.prisma.accountingPostingRuleHistory.findMany({
      where: { ruleId, organizationId: ctx.organizationId },
      orderBy: { version: 'desc' },
    });
  }

  private async validateRuleAccountsAndJournal(
    organizationId: string,
    companyId: string,
    chartId: string,
    journalId: string,
    debitAccountId: string,
    creditAccountId: string,
  ) {
    const [chart, journal, accounts] = await Promise.all([
      this.prisma.accountingChart.findFirst({
        where: { id: chartId, organizationId, status: 'ACTIVE', OR: [{ companyId }, { companyId: null }] },
      }),
      this.prisma.accountingJournal.findFirst({
        where: { id: journalId, organizationId, companyId, status: 'ACTIVE' },
      }),
      this.prisma.accountingAccount.findMany({
        where: {
          id: { in: [debitAccountId, creditAccountId] },
          chartId,
          organizationId,
          status: 'ACTIVE',
          isAnalytical: true,
        },
      }),
    ]);

    if (!chart) throw new BadRequestException('Plano de contas inválido ou inativo.');
    if (!journal) throw new BadRequestException('Diário inválido ou inativo para a empresa.');
    if (accounts.length < (debitAccountId === creditAccountId ? 1 : 2)) {
      throw new BadRequestException('Contas de débito/crédito devem estar ativas, analíticas e pertencer ao plano informado.');
    }
  }

  async createPostingRule(ctx: AuthContext, dto: CreatePostingRuleDto, requestId?: string) {
    const companyId = await this.accounting.resolveCompanyId(ctx, dto.companyId);
    await this.validateRuleAccountsAndJournal(
      ctx.organizationId,
      companyId,
      dto.chartId,
      dto.journalId,
      dto.debitAccountId,
      dto.creditAccountId,
    );

    const dup = await this.prisma.accountingPostingRule.findUnique({
      where: {
        organizationId_companyId_code: {
          organizationId: ctx.organizationId,
          companyId,
          code: dto.code.trim(),
        },
      },
    });
    if (dup) throw new ConflictException(`Regra ${dto.code} já existe nesta empresa.`);

    const created = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.accountingPostingRule.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          chartId: dto.chartId,
          journalId: dto.journalId,
          code: dto.code.trim(),
          name: dto.name.trim(),
          eventType: dto.eventType.trim(),
          sourceDocType: dto.sourceDocType?.trim() || null,
          criteriaJson: (dto.criteriaJson ?? {}) as Prisma.InputJsonValue,
          debitAccountId: dto.debitAccountId,
          creditAccountId: dto.creditAccountId,
          memoTemplate: dto.memoTemplate.trim(),
          defaultCostCenterId: dto.defaultCostCenterId ?? null,
          priority: dto.priority ?? 100,
          isActive: dto.isActive ?? true,
          version: 1,
          createdById: ctx.userId,
          updatedById: ctx.userId,
        },
        include: {
          journal: { select: { id: true, code: true, name: true } },
          debitAccount: { select: { id: true, code: true, name: true } },
          creditAccount: { select: { id: true, code: true, name: true } },
        },
      });
      await tx.accountingPostingRuleHistory.create({
        data: {
          organizationId: ctx.organizationId,
          ruleId: rule.id,
          version: 1,
          snapshotJson: {
            code: rule.code,
            name: rule.name,
            eventType: rule.eventType,
            sourceDocType: rule.sourceDocType,
            debitAccountId: rule.debitAccountId,
            creditAccountId: rule.creditAccountId,
            isActive: rule.isActive,
          },
          changedById: ctx.userId,
          reason: dto.reason?.trim() || 'Criação de regra de contabilização',
        },
      });
      return rule;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.posting_rule.create',
      resourceType: 'accounting_posting_rule',
      resourceId: created.id,
      changes: { after: { code: created.code, eventType: created.eventType } },
      requestId,
    });
    return created;
  }

  async updatePostingRule(ctx: AuthContext, id: string, dto: UpdatePostingRuleDto, requestId?: string) {
    const rule = await this.prisma.accountingPostingRule.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!rule) throw new NotFoundException('Regra de contabilização não encontrada.');
    await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rule.companyId);

    const nextJournalId = dto.journalId ?? rule.journalId;
    const nextDebitId = dto.debitAccountId ?? rule.debitAccountId;
    const nextCreditId = dto.creditAccountId ?? rule.creditAccountId;
    await this.validateRuleAccountsAndJournal(
      ctx.organizationId,
      rule.companyId,
      rule.chartId,
      nextJournalId,
      nextDebitId,
      nextCreditId,
    );

    const nextVersion = rule.version + 1;
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.accountingPostingRule.update({
        where: { id },
        data: {
          journalId: nextJournalId,
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.sourceDocType !== undefined ? { sourceDocType: dto.sourceDocType?.trim() || null } : {}),
          ...(dto.criteriaJson !== undefined ? { criteriaJson: dto.criteriaJson as Prisma.InputJsonValue } : {}),
          debitAccountId: nextDebitId,
          creditAccountId: nextCreditId,
          ...(dto.memoTemplate !== undefined ? { memoTemplate: dto.memoTemplate.trim() } : {}),
          ...(dto.defaultCostCenterId !== undefined ? { defaultCostCenterId: dto.defaultCostCenterId } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: nextVersion,
          updatedById: ctx.userId,
        },
        include: {
          journal: { select: { id: true, code: true, name: true } },
          debitAccount: { select: { id: true, code: true, name: true } },
          creditAccount: { select: { id: true, code: true, name: true } },
        },
      });
      await tx.accountingPostingRuleHistory.create({
        data: {
          organizationId: ctx.organizationId,
          ruleId: id,
          version: nextVersion,
          snapshotJson: {
            code: u.code,
            name: u.name,
            eventType: u.eventType,
            sourceDocType: u.sourceDocType,
            debitAccountId: u.debitAccountId,
            creditAccountId: u.creditAccountId,
            isActive: u.isActive,
          },
          changedById: ctx.userId,
          reason: dto.reason?.trim() || 'Atualização de regra contábil',
        },
      });
      return u;
    });

    await this.audit.record({
      ctx,
      action: 'accounting.posting_rule.update',
      resourceType: 'accounting_posting_rule',
      resourceId: id,
      changes: { after: { version: nextVersion, isActive: updated.isActive } },
      requestId,
    });
    return updated;
  }

  /* ──────────────────────────────────────────────────────────
   * Integrations Monitoring, Reprocessing & Ignore
   * ────────────────────────────────────────────────────────── */

  async listIntegrations(ctx: AuthContext, query: IntegrationQueryDto) {
    const companyId = await this.accounting.resolveCompanyId(ctx, query.companyId);
    const { page, pageSize } = normalizePagination(query);

    const where: Prisma.AccountingIntegrationWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.status ? { status: query.status as AccountingIntegrationStatus } : {}),
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { eventType: { contains: query.search.trim(), mode: 'insensitive' } },
              { sourceDocType: { contains: query.search.trim(), mode: 'insensitive' } },
              { errorMessage: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.accountingIntegration.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          rule: { select: { id: true, code: true, name: true } },
          entry: { select: { id: true, number: true, status: true, totalDebit: true } },
        },
      }),
      this.prisma.accountingIntegration.count({ where }),
    ]);

    return { items, pagination: buildPagination(page, pageSize, total) };
  }

  async getIntegration(ctx: AuthContext, id: string) {
    const rec = await this.prisma.accountingIntegration.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        rule: { select: { id: true, code: true, name: true } },
        entry: { select: { id: true, number: true, status: true, competenceDate: true, totalDebit: true } },
      },
    });
    if (!rec) throw new NotFoundException('Registro de integração contábil não encontrado.');
    if (rec.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rec.companyId);
    }
    return rec;
  }

  private extractOutboxId(rec: { idempotencyKey: string; payloadJson: Prisma.JsonValue }): string | null {
    const p = (rec.payloadJson ?? {}) as Record<string, unknown>;
    if (typeof p.outboxEventId === 'string') return p.outboxEventId;
    if (rec.idempotencyKey.startsWith('acct-evt:')) {
      return rec.idempotencyKey.slice('acct-evt:'.length);
    }
    return null;
  }

  async reprocessIntegration(ctx: AuthContext, id: string, dto: ReprocessIntegrationDto, requestId?: string) {
    const rec = await this.getIntegration(ctx, id);
    if (rec.status === 'PROCESSED' && rec.entryId) {
      return rec;
    }
    const outboxEventId = this.extractOutboxId(rec);
    if (!outboxEventId) {
      throw new BadRequestException('Integração não possui OutboxEvent associado para reprocessamento.');
    }

    const updated = await this.processOutboxEvent(outboxEventId, ctx.userId);
    await this.audit.record({
      ctx,
      action: 'accounting.integration.reprocess',
      resourceType: 'accounting_integration',
      resourceId: id,
      changes: { after: { status: updated.status, entryId: updated.entryId, reason: dto.reason } },
      requestId,
    });
    return updated;
  }

  async ignoreIntegration(ctx: AuthContext, id: string, dto: IgnoreIntegrationDto, requestId?: string) {
    const rec = await this.getIntegration(ctx, id);
    if (rec.status === 'PROCESSED') {
      throw new ConflictException('Integração já processada não pode ser ignorada.');
    }
    const updated = await this.prisma.accountingIntegration.update({
      where: { id },
      data: {
        status: 'IGNORED',
        errorCode: 'MANUALLY_IGNORED',
        errorMessage: dto.reason.trim(),
      },
    });
    await this.audit.record({
      ctx,
      action: 'accounting.integration.ignore',
      resourceType: 'accounting_integration',
      resourceId: id,
      changes: { before: { status: rec.status }, after: { status: 'IGNORED', reason: dto.reason } },
      requestId,
    });
    return updated;
  }

  /* ──────────────────────────────────────────────────────────
   * Event Resolution & Idempotent Accounting Engine
   * ────────────────────────────────────────────────────────── */

  async processOutboxEvent(outboxEventId: string, actorUserId?: string | null) {
    const outboxEvent = await this.prisma.outboxEvent.findUnique({ where: { id: outboxEventId } });
    if (!outboxEvent) {
      throw new NotFoundException(`OutboxEvent ${outboxEventId} não encontrado.`);
    }

    if (outboxEvent.eventType.startsWith('accounting.')) {
      return { skipped: true, reason: 'SELF_EVENT', status: 'IGNORED' as const, entryId: null };
    }
    if (!outboxEvent.organizationId) {
      return { skipped: true, reason: 'NO_ORGANIZATION', status: 'IGNORED' as const, entryId: null };
    }

    const organizationId = outboxEvent.organizationId;
    const integrationKey = `acct-evt:${outboxEvent.id}`;
    const existing = await this.prisma.accountingIntegration.findUnique({
      where: { idempotencyKey: integrationKey },
    });
    if (existing && existing.status === 'PROCESSED' && existing.entryId) {
      return existing;
    }

    const basePayloadSnapshot: Prisma.InputJsonValue = {
      outboxEventId: outboxEvent.id,
      rawPayload: outboxEvent.payload as Prisma.InputJsonValue,
    };

    const intent = await this.resolveIntentFromDomain({
      ...outboxEvent,
      organizationId,
    });

    if (!intent) {
      return this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: null,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        idempotencyKey: integrationKey,
        status: 'IGNORED',
        errorCode: 'NON_FINANCIAL_EVENT',
        errorMessage: `Evento ${outboxEvent.eventType} não gera lançamento contábil direto.`,
        payloadJson: basePayloadSnapshot,
      });
    }

    const richSnapshot: Prisma.InputJsonValue = {
      outboxEventId: outboxEvent.id,
      sourceDocNumber: intent.sourceDocNumber ?? null,
      rawPayload: outboxEvent.payload as Prisma.InputJsonValue,
    };

    if (intent.skipReason) {
      return this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'IGNORED',
        errorCode: 'SKIPPED',
        errorMessage: intent.skipReason,
        payloadJson: richSnapshot,
      });
    }

    if (intent.failureCode) {
      const failRec = await this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'FAILED',
        errorCode: intent.failureCode,
        errorMessage: intent.failureMessage || intent.failureCode,
        payloadJson: richSnapshot,
      });
      await this.emitFailureEventSafe(organizationId, failRec.id, intent.failureCode);
      return failRec;
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_REVERSAL_POSTED && intent.reversalOfSourceDocId) {
      return this.handleSettlementReversal(
        existing?.id,
        { ...outboxEvent, organizationId },
        intent,
        integrationKey,
        richSnapshot,
        actorUserId ?? null,
      );
    }

    const rule = await this.findMatchingPostingRule(
      organizationId,
      intent.companyId,
      outboxEvent.eventType,
      intent.sourceDocType,
    );

    if (!rule) {
      const failRec = await this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'FAILED',
        errorCode: 'MISSING_POSTING_RULE',
        errorMessage: `Nenhuma regra contábil ativa para evento ${outboxEvent.eventType} / origem ${intent.sourceDocType}.`,
        payloadJson: richSnapshot,
      });
      await this.emitFailureEventSafe(organizationId, failRec.id, 'MISSING_POSTING_RULE');
      return failRec;
    }

    const docEntryKey = `acct-doc:${intent.companyId}:${outboxEvent.eventType}:${intent.sourceDocType}:${intent.sourceDocId}`;
    const existingDocEntry = await this.prisma.accountingEntry.findFirst({
      where: { organizationId, idempotencyKey: docEntryKey },
    });
    if (existingDocEntry) {
      return this.prisma.accountingIntegration.upsert({
        where: { idempotencyKey: integrationKey },
        update: {
          status: 'PROCESSED',
          ruleId: rule.id,
          entryId: existingDocEntry.id,
          errorCode: null,
          errorMessage: null,
          processedAt: new Date(),
        },
        create: {
          organizationId,
          companyId: intent.companyId,
          eventType: outboxEvent.eventType,
          aggregateType: outboxEvent.aggregateType,
          aggregateId: outboxEvent.aggregateId,
          sourceDocType: intent.sourceDocType,
          sourceDocId: intent.sourceDocId,
          idempotencyKey: integrationKey,
          status: 'PROCESSED',
          ruleId: rule.id,
          entryId: existingDocEntry.id,
          attempts: 1,
          processedAt: new Date(),
          payloadJson: richSnapshot,
        },
      });
    }

    const entryLines = await this.buildEntryLinesForIntent(
      { organizationId, eventType: outboxEvent.eventType, aggregateId: outboxEvent.aggregateId },
      intent,
      rule,
    );

    const check = validateDoubleEntry(entryLines);
    if (!check.valid) {
      const failRec = await this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        ruleId: rule.id,
        status: 'FAILED',
        errorCode: 'UNBALANCED_GENERATED_ENTRY',
        errorMessage: check.errors.join(' '),
        payloadJson: richSnapshot,
      });
      await this.emitFailureEventSafe(organizationId, failRec.id, 'UNBALANCED_GENERATED_ENTRY');
      return failRec;
    }

    try {
      const processed = await this.prisma.$transaction(async (tx) => {
        const competenceDate = new Date(
          Date.UTC(
            intent.competenceDate.getUTCFullYear(),
            intent.competenceDate.getUTCMonth(),
            intent.competenceDate.getUTCDate(),
          ),
        );
        const documentDate = new Date(
          Date.UTC(
            intent.documentDate.getUTCFullYear(),
            intent.documentDate.getUTCMonth(),
            intent.documentDate.getUTCDate(),
          ),
        );

        const period = await tx.accountingPeriod.findFirst({
          where: {
            organizationId,
            companyId: intent.companyId,
            startDate: { lte: competenceDate },
            endDate: { gte: competenceDate },
          },
          include: { fiscalYear: true },
        });
        if (!period) {
          throw new ConflictException(
            `Nenhum período contábil encontrado para competência ${competenceDate.toISOString().slice(0, 10)}.`,
          );
        }
        if (period.status !== 'OPEN' || period.fiscalYear.status !== 'OPEN') {
          throw new ConflictException(
            `Período contábil ${period.code} está fechado; lançamento automático bloqueado.`,
          );
        }

        const renderedMemo = rule.memoTemplate
          .replace(/\{\{docNumber\}\}/g, intent.sourceDocNumber || intent.sourceDocId.slice(0, 8))
          .replace(/\{\{eventType\}\}/g, outboxEvent.eventType);

        const number = await this.numbers.next(
          organizationId,
          intent.companyId,
          'ACCOUNTING_ENTRY',
          tx,
        );

        const createdEntry = await tx.accountingEntry.create({
          data: {
            organizationId,
            companyId: intent.companyId,
            branchId: intent.branchId ?? null,
            journalId: rule.journalId,
            periodId: period.id,
            fiscalYearId: period.fiscalYearId,
            number,
            entryOrigin: 'AUTOMATIC' as AccountingEntryOrigin,
            status: 'DRAFT',
            documentDate,
            competenceDate,
            postingDate: new Date(),
            memo: renderedMemo,
            currency: 'BRL',
            totalDebit: check.totalDebit,
            totalCredit: check.totalCredit,
            sourceModule: intent.originModule,
            sourceDocType: intent.sourceDocType,
            sourceDocId: intent.sourceDocId,
            sourceDocNumber: intent.sourceDocNumber,
            idempotencyKey: docEntryKey,
            createdById: actorUserId ?? null,
            lines: {
              create: entryLines.map((l, idx) => ({
                organizationId,
                companyId: intent.companyId,
                lineNumber: idx + 1,
                accountId: l.accountId,
                nature: l.nature as AccountingNature,
                amount: moneyDecimal(l.amount),
                memo: l.memo || renderedMemo,
                costCenterId: l.costCenterId ?? intent.costCenterId ?? rule.defaultCostCenterId ?? null,
                projectId: l.projectId ?? intent.projectId ?? null,
                contractId: l.contractId ?? intent.contractId ?? null,
                partnerId: l.partnerId ?? intent.partnerId ?? null,
                branchId: l.branchId ?? intent.branchId ?? null,
              })),
            },
          },
        });

        const posted = await this.accounting.postEntryTx(
          tx,
          { userId: actorUserId ?? null, organizationId },
          createdEntry.id,
        );

        const integration = await tx.accountingIntegration.upsert({
          where: { idempotencyKey: integrationKey },
          update: {
            companyId: intent.companyId,
            ruleId: rule.id,
            entryId: posted.id,
            status: 'PROCESSED',
            errorCode: null,
            errorMessage: null,
            attempts: { increment: 1 },
            processedAt: new Date(),
            lastAttemptAt: new Date(),
          },
          create: {
            organizationId,
            companyId: intent.companyId,
            eventType: outboxEvent.eventType,
            aggregateType: outboxEvent.aggregateType,
            aggregateId: outboxEvent.aggregateId,
            sourceDocType: intent.sourceDocType,
            sourceDocId: intent.sourceDocId,
            idempotencyKey: integrationKey,
            ruleId: rule.id,
            entryId: posted.id,
            status: 'PROCESSED',
            attempts: 1,
            processedAt: new Date(),
            lastAttemptAt: new Date(),
            payloadJson: richSnapshot,
          },
        });

        await this.outbox.enqueue({
          organizationId,
          eventType: EVENT_TYPES.ACCOUNTING_INTEGRATION_PROCESSED,
          aggregateType: 'accounting_integration',
          aggregateId: integration.id,
          idempotencyKey: `acct.integration.processed:${integration.id}:${posted.id}`,
          payload: {
            companyId: intent.companyId,
            integrationId: integration.id,
            entryId: posted.id,
            entryNumber: posted.number,
            sourceEventType: outboxEvent.eventType,
          },
          tx,
        });

        return integration;
      });

      return processed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code =
        msg.includes('fechado') || msg.includes('CLOSED')
          ? 'PERIOD_CLOSED'
          : 'INTEGRATION_POST_ERROR';
      this.logger.warn(`Accounting integration failed for outbox=${outboxEvent.id}: ${msg}`);
      const failRec = await this.upsertIntegrationFailure({
        existingId: existing?.id,
        organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        ruleId: rule.id,
        status: 'FAILED',
        errorCode: code,
        errorMessage: msg,
        payloadJson: richSnapshot,
      });
      await this.emitFailureEventSafe(organizationId, failRec.id, code);
      return failRec;
    }
  }

  private async handleSettlementReversal(
    existingId: string | undefined,
    outboxEvent: { id: string; organizationId: string; eventType: string; aggregateType: string; aggregateId: string; payload: Prisma.JsonValue },
    intent: ResolvedAccountingIntent,
    integrationKey: string,
    payloadJson: Prisma.InputJsonValue,
    actorUserId: string | null,
  ) {
    const origEntry = await this.prisma.accountingEntry.findFirst({
      where: {
        organizationId: outboxEvent.organizationId,
        companyId: intent.companyId,
        sourceDocId: intent.reversalOfSourceDocId,
        status: 'POSTED',
      },
    });
    if (!origEntry) {
      return this.upsertIntegrationFailure({
        existingId,
        organizationId: outboxEvent.organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'FAILED',
        errorCode: 'ORIGINAL_ENTRY_NOT_FOUND',
        errorMessage: `Lançamento contábil original da liquidação ${intent.reversalOfSourceDocId} não encontrado para estorno automático.`,
        payloadJson,
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const reversal = await this.accounting.reverseEntryTx(
          tx,
          { userId: actorUserId, organizationId: outboxEvent.organizationId },
          origEntry.id,
          `Estorno automático de liquidação financeira ${intent.sourceDocNumber || intent.sourceDocId}`,
          intent.competenceDate,
          `acct-fin-rev:${intent.sourceDocId}`,
        );
        return tx.accountingIntegration.upsert({
          where: { idempotencyKey: integrationKey },
          update: {
            entryId: reversal.id,
            status: 'PROCESSED',
            errorCode: null,
            errorMessage: null,
            attempts: { increment: 1 },
            processedAt: new Date(),
            lastAttemptAt: new Date(),
          },
          create: {
            organizationId: outboxEvent.organizationId,
            companyId: intent.companyId,
            eventType: outboxEvent.eventType,
            aggregateType: outboxEvent.aggregateType,
            aggregateId: outboxEvent.aggregateId,
            sourceDocType: intent.sourceDocType,
            sourceDocId: intent.sourceDocId,
            idempotencyKey: integrationKey,
            entryId: reversal.id,
            status: 'PROCESSED',
            attempts: 1,
            processedAt: new Date(),
            lastAttemptAt: new Date(),
            payloadJson,
          },
        });
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return this.upsertIntegrationFailure({
        existingId,
        organizationId: outboxEvent.organizationId,
        companyId: intent.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: intent.sourceDocType,
        sourceDocId: intent.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'FAILED',
        errorCode: 'REVERSAL_ERROR',
        errorMessage: msg,
        payloadJson,
      });
    }
  }

  private async buildEntryLinesForIntent(
    outboxEvent: { organizationId: string; eventType: string; aggregateId: string },
    intent: ResolvedAccountingIntent,
    rule: { chartId: string; debitAccountId: string; creditAccountId: string; memoTemplate: string },
  ): Promise<EntryLineInput[]> {
    if (
      outboxEvent.eventType === EVENT_TYPES.FINANCE_PAYMENT_POSTED ||
      outboxEvent.eventType === EVENT_TYPES.FINANCE_RECEIPT_POSTED
    ) {
      const settlement = await this.prisma.financeSettlement.findUnique({
        where: { id: outboxEvent.aggregateId },
        include: {
          financeAccount: true,
          allocations: { include: { payable: true, receivable: true } },
        },
      });
      if (settlement) {
        const isPayment =
          settlement.kind === 'PAYMENT' || settlement.kind === 'ADVANCE_PAYMENT';
        const chartAccounts = await this.prisma.accountingAccount.findMany({
          where: { chartId: rule.chartId, organizationId: outboxEvent.organizationId, isAnalytical: true, status: 'ACTIVE' },
          select: { id: true, code: true },
        });
        const byCode = new Map(chartAccounts.map((a) => [a.code, a.id]));
        const cashOrBankAccId =
          settlement.financeAccount.type === 'CASH'
            ? byCode.get('1.1.01.001') || (isPayment ? rule.creditAccountId : rule.debitAccountId)
            : byCode.get('1.1.01.002') || (isPayment ? rule.creditAccountId : rule.debitAccountId);

        const allocated = roundMoney(d(settlement.allocatedAmount));
        const interestAndFine = roundMoney(d(settlement.interestAmount).plus(d(settlement.fineAmount)));
        const discount = roundMoney(d(settlement.discountAmount));
        const fee = roundMoney(d(settlement.feeAmount));
        const rawCash = roundMoney(
          d(settlement.totalAmount)
            .plus(interestAndFine)
            .minus(discount)
            .plus(isPayment ? fee : fee.neg()),
        );
        const cashAmount = rawCash.abs().equals(0) ? roundMoney(d(settlement.totalAmount)) : rawCash.abs();

        const lines: EntryLineInput[] = [];
        const ccFromAlloc =
          settlement.allocations.find((a) => a.payable?.costCenterId)?.payable?.costCenterId ??
          settlement.allocations.find((a) => a.receivable?.costCenterId)?.receivable?.costCenterId ??
          null;

        if (isPayment) {
          const remainder = roundMoney(cashAmount.minus(fee).minus(allocated));
          const positiveRemainder = remainder.greaterThan(0) ? remainder : d(0);
          const interestPortion = interestAndFine.lessThanOrEqualTo(positiveRemainder)
            ? interestAndFine
            : positiveRemainder;
          const advancePortion = roundMoney(positiveRemainder.minus(interestPortion));

          if (allocated.greaterThan(0)) {
            lines.push({
              accountId: rule.debitAccountId,
              nature: 'DEBIT',
              amount: allocated,
              memo: `Baixa título(s) a pagar - ${settlement.number}`,
              costCenterId: ccFromAlloc,
              partnerId: settlement.partnerId,
            });
          }
          if (advancePortion.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('1.1.02.001') || rule.debitAccountId,
              nature: 'DEBIT',
              amount: advancePortion,
              memo: `Adiantamento a fornecedor - ${settlement.number}`,
              partnerId: settlement.partnerId,
            });
          }
          if (interestPortion.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('4.3.01.001') || rule.debitAccountId,
              nature: 'DEBIT',
              amount: interestPortion,
              memo: `Juros e multas pagos - ${settlement.number}`,
            });
          }
          if (fee.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('4.3.01.001') || rule.debitAccountId,
              nature: 'DEBIT',
              amount: fee,
              memo: `Tarifas bancárias - ${settlement.number}`,
            });
          }
          lines.push({
            accountId: cashOrBankAccId,
            nature: 'CREDIT',
            amount: cashAmount,
            memo: `Saída financeira ${settlement.financeAccount.name} - ${settlement.number}`,
            partnerId: settlement.partnerId,
          });
          if (remainder.lessThan(0)) {
            lines.push({
              accountId: byCode.get('3.2.01.001') || rule.creditAccountId,
              nature: 'CREDIT',
              amount: remainder.abs(),
              memo: `Desconto financeiro obtido - ${settlement.number}`,
            });
          }
        } else {
          const remainder = roundMoney(cashAmount.plus(fee).minus(allocated));
          const positiveRemainder = remainder.greaterThan(0) ? remainder : d(0);
          const interestPortion = interestAndFine.lessThanOrEqualTo(positiveRemainder)
            ? interestAndFine
            : positiveRemainder;
          const advancePortion = roundMoney(positiveRemainder.minus(interestPortion));

          lines.push({
            accountId: cashOrBankAccId,
            nature: 'DEBIT',
            amount: cashAmount,
            memo: `Entrada financeira ${settlement.financeAccount.name} - ${settlement.number}`,
            partnerId: settlement.partnerId,
          });
          if (fee.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('4.3.01.001') || rule.debitAccountId,
              nature: 'DEBIT',
              amount: fee,
              memo: `Tarifas/taxas de recebimento - ${settlement.number}`,
            });
          }
          if (remainder.lessThan(0)) {
            lines.push({
              accountId: byCode.get('4.3.01.001') || rule.debitAccountId,
              nature: 'DEBIT',
              amount: remainder.abs(),
              memo: `Desconto financeiro concedido - ${settlement.number}`,
            });
          }
          if (allocated.greaterThan(0)) {
            lines.push({
              accountId: rule.creditAccountId,
              nature: 'CREDIT',
              amount: allocated,
              memo: `Baixa título(s) a receber - ${settlement.number}`,
              costCenterId: ccFromAlloc,
              partnerId: settlement.partnerId,
            });
          }
          if (advancePortion.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('2.1.02.001') || rule.creditAccountId,
              nature: 'CREDIT',
              amount: advancePortion,
              memo: `Adiantamento de cliente - ${settlement.number}`,
              partnerId: settlement.partnerId,
            });
          }
          if (interestPortion.greaterThan(0)) {
            lines.push({
              accountId: byCode.get('3.2.01.001') || rule.creditAccountId,
              nature: 'CREDIT',
              amount: interestPortion,
              memo: `Juros e multas recebidos - ${settlement.number}`,
            });
          }
        }

        if (lines.length >= 2) return lines;
      }
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_TRANSFER_POSTED) {
      const transfer = await this.prisma.financeTransfer.findUnique({
        where: { id: outboxEvent.aggregateId },
        include: { fromAccount: true, toAccount: true },
      });
      if (transfer) {
        const chartAccounts = await this.prisma.accountingAccount.findMany({
          where: { chartId: rule.chartId, organizationId: outboxEvent.organizationId, isAnalytical: true, status: 'ACTIVE' },
          select: { id: true, code: true },
        });
        const byCode = new Map(chartAccounts.map((a) => [a.code, a.id]));
        const pickAcc = (type: string, fallback: string) =>
          type === 'CASH'
            ? byCode.get('1.1.01.001') || fallback
            : byCode.get('1.1.01.002') || fallback;
        const amt = moneyDecimal(transfer.amount);
        return [
          {
            accountId: pickAcc(transfer.toAccount.type, rule.debitAccountId),
            nature: 'DEBIT',
            amount: amt,
            memo: `Entrada transferência ${transfer.number} (${transfer.toAccount.name})`,
          },
          {
            accountId: pickAcc(transfer.fromAccount.type, rule.creditAccountId),
            nature: 'CREDIT',
            amount: amt,
            memo: `Saída transferência ${transfer.number} (${transfer.fromAccount.name})`,
          },
        ];
      }
    }

    const amt = moneyDecimal(intent.amount);
    return [
      {
        accountId: rule.debitAccountId,
        nature: 'DEBIT',
        amount: amt,
        costCenterId: intent.costCenterId ?? null,
        projectId: intent.projectId ?? null,
        contractId: intent.contractId ?? null,
        partnerId: intent.partnerId ?? null,
        branchId: intent.branchId ?? null,
      },
      {
        accountId: rule.creditAccountId,
        nature: 'CREDIT',
        amount: amt,
        costCenterId: intent.costCenterId ?? null,
        projectId: intent.projectId ?? null,
        contractId: intent.contractId ?? null,
        partnerId: intent.partnerId ?? null,
        branchId: intent.branchId ?? null,
      },
    ];
  }

  private async findMatchingPostingRule(
    organizationId: string,
    companyId: string,
    eventType: string,
    sourceDocType: string,
  ) {
    const candidates = await this.prisma.accountingPostingRule.findMany({
      where: { organizationId, companyId, eventType, isActive: true },
      orderBy: { priority: 'asc' },
    });
    return (
      candidates.find((r) => r.sourceDocType === sourceDocType) ??
      candidates.find((r) => !r.sourceDocType) ??
      null
    );
  }

  private async resolveIntentFromDomain(outboxEvent: {
    id: string;
    organizationId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Prisma.JsonValue;
    createdAt: Date;
  }): Promise<ResolvedAccountingIntent | null> {
    const payload = (outboxEvent.payload ?? {}) as Record<string, unknown>;

    if (outboxEvent.eventType === EVENT_TYPES.INVENTORY_STOCK_RECEIVED) {
      const receipt = await this.prisma.goodsReceipt.findUnique({
        where: { id: outboxEvent.aggregateId },
        include: { items: true, purchaseOrder: { select: { number: true, partnerId: true, branchId: true } } },
      });
      if (!receipt) return null;
      const total = receipt.items.reduce(
        (acc, it) => roundMoney(acc.plus(d(it.quantityReceived).mul(d(it.unitCost)))),
        d(0),
      );
      if (total.lessThanOrEqualTo(0)) {
        return {
          companyId: receipt.companyId,
          sourceDocType: 'GOODS_RECEIPT',
          sourceDocId: receipt.id,
          sourceDocNumber: receipt.number,
          competenceDate: receipt.confirmedAt || outboxEvent.createdAt,
          documentDate: receipt.confirmedAt || outboxEvent.createdAt,
          amount: d(0),
          originModule: 'INVENTORY',
          failureCode: 'ZERO_OR_MISSING_COST',
          failureMessage: `Recebimento ${receipt.number} não possui valor de custo confiável (> 0).`,
        };
      }
      return {
        companyId: receipt.companyId,
        branchId: receipt.purchaseOrder?.branchId,
        sourceDocType: 'GOODS_RECEIPT',
        sourceDocId: receipt.id,
        sourceDocNumber: receipt.number,
        competenceDate: receipt.confirmedAt || outboxEvent.createdAt,
        documentDate: receipt.confirmedAt || outboxEvent.createdAt,
        amount: total,
        originModule: 'INVENTORY',
        partnerId: receipt.purchaseOrder?.partnerId,
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED) {
      const ids = Array.isArray(payload.payableIds) ? (payload.payableIds as string[]) : [];
      const payables = await this.prisma.payable.findMany({
        where: {
          organizationId: outboxEvent.organizationId,
          ...(ids.length ? { id: { in: ids } } : { sourceDocId: outboxEvent.aggregateId }),
        },
        orderBy: { installment: 'asc' },
      });
      if (!payables.length) return null;
      const first = payables[0];
      const total = payables.reduce((acc, p) => roundMoney(acc.plus(d(p.originalAmount))), d(0));
      return {
        companyId: first.companyId,
        branchId: first.branchId,
        sourceDocType: first.sourceDocType,
        sourceDocId: first.sourceDocId,
        sourceDocNumber: first.number,
        competenceDate: first.competenceDate,
        documentDate: first.issueDate,
        amount: total,
        originModule: 'FINANCE',
        partnerId: first.partnerId,
        costCenterId: first.costCenterId,
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED) {
      const ids = Array.isArray(payload.receivableIds) ? (payload.receivableIds as string[]) : [];
      const receivables = await this.prisma.receivable.findMany({
        where: {
          organizationId: outboxEvent.organizationId,
          ...(ids.length ? { id: { in: ids } } : { sourceDocId: outboxEvent.aggregateId }),
        },
        orderBy: { installment: 'asc' },
      });
      if (!receivables.length) return null;
      const first = receivables[0];
      const total = receivables.reduce((acc, r) => roundMoney(acc.plus(d(r.originalAmount))), d(0));
      return {
        companyId: first.companyId,
        branchId: first.branchId,
        sourceDocType: first.sourceDocType,
        sourceDocId: first.sourceDocId,
        sourceDocNumber: first.number,
        competenceDate: first.competenceDate,
        documentDate: first.issueDate,
        amount: total,
        originModule: 'FINANCE',
        partnerId: first.partnerId,
        costCenterId: first.costCenterId,
      };
    }

    if (
      outboxEvent.eventType === EVENT_TYPES.FINANCE_PAYMENT_POSTED ||
      outboxEvent.eventType === EVENT_TYPES.FINANCE_RECEIPT_POSTED
    ) {
      const s = await this.prisma.financeSettlement.findUnique({ where: { id: outboxEvent.aggregateId } });
      if (!s) return null;
      return {
        companyId: s.companyId,
        sourceDocType: s.kind,
        sourceDocId: s.id,
        sourceDocNumber: s.number,
        competenceDate: s.postedAt,
        documentDate: s.postedAt,
        amount: d(s.totalAmount),
        originModule: 'FINANCE',
        partnerId: s.partnerId,
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_TRANSFER_POSTED) {
      const t = await this.prisma.financeTransfer.findUnique({ where: { id: outboxEvent.aggregateId } });
      if (!t) return null;
      return {
        companyId: t.companyId,
        sourceDocType: 'FINANCE_TRANSFER',
        sourceDocId: t.id,
        sourceDocNumber: t.number,
        competenceDate: t.postedAt,
        documentDate: t.postedAt,
        amount: d(t.amount),
        originModule: 'FINANCE',
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.FINANCE_REVERSAL_POSTED) {
      const rev = await this.prisma.financeSettlement.findUnique({ where: { id: outboxEvent.aggregateId } });
      if (!rev) return null;
      return {
        companyId: rev.companyId,
        sourceDocType: 'FINANCE_REVERSAL',
        sourceDocId: rev.id,
        sourceDocNumber: rev.number,
        competenceDate: rev.postedAt,
        documentDate: rev.postedAt,
        amount: d(rev.totalAmount),
        originModule: 'FINANCE',
        reversalOfSourceDocId: rev.reversesId || (typeof payload.reversesId === 'string' ? payload.reversesId : undefined),
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.INVENTORY_STOCK_DISPATCHED) {
      const shipment = await this.prisma.shipment.findUnique({
        where: { id: outboxEvent.aggregateId },
      });
      if (!shipment) return null;

      const salesOrder = shipment.salesOrderId
        ? await this.prisma.salesOrder.findUnique({
            where: { id: shipment.salesOrderId },
            select: { partnerId: true, branchId: true },
          })
        : null;

      const movements = await this.prisma.stockMovement.findMany({
        where: { organizationId: outboxEvent.organizationId, sourceDocType: 'SHIPMENT', sourceDocId: shipment.id },
        include: { catalogItem: { select: { avgUnitCost: true } } },
      });
      const costTotal = movements.reduce((acc, m) => {
        const qty = d(m.quantity).abs();
        const unitCost = m.unitCost ? d(m.unitCost) : m.catalogItem?.avgUnitCost ? d(m.catalogItem.avgUnitCost) : d(0);
        return roundMoney(acc.plus(qty.mul(unitCost)));
      }, d(0));

      const shipDate = shipment.confirmedAt || outboxEvent.createdAt;
      if (costTotal.lessThanOrEqualTo(0)) {
        return {
          companyId: shipment.companyId,
          branchId: salesOrder?.branchId,
          sourceDocType: 'SHIPMENT',
          sourceDocId: shipment.id,
          sourceDocNumber: shipment.number,
          competenceDate: shipDate,
          documentDate: shipDate,
          amount: d(0),
          originModule: 'FULFILLMENT',
          failureCode: 'ZERO_OR_MISSING_COST',
          failureMessage: `Expedição ${shipment.number} não possui custo unitário/médio confiável para baixa de CMV.`,
        };
      }

      return {
        companyId: shipment.companyId,
        branchId: salesOrder?.branchId,
        sourceDocType: 'SHIPMENT',
        sourceDocId: shipment.id,
        sourceDocNumber: shipment.number,
        competenceDate: shipDate,
        documentDate: shipDate,
        amount: costTotal,
        originModule: 'FULFILLMENT',
        partnerId: salesOrder?.partnerId,
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.INVENTORY_STOCK_ADJUSTED) {
      if (outboxEvent.aggregateType === 'stock_movement') {
        const mv = await this.prisma.stockMovement.findUnique({
          where: { id: outboxEvent.aggregateId },
          include: { catalogItem: { select: { avgUnitCost: true, code: true } } },
        });
        if (!mv) return null;
        const unitCost = mv.unitCost ? d(mv.unitCost) : mv.catalogItem?.avgUnitCost ? d(mv.catalogItem.avgUnitCost) : d(0);
        const total = roundMoney(d(mv.quantity).abs().mul(unitCost));
        const isPos = mv.type === 'ADJUST_POS' || mv.type === 'RECEIPT' || mv.type === 'RETURN';
        const srcType = isPos ? 'ADJUST_POS' : 'ADJUST_NEG';
        if (total.lessThanOrEqualTo(0)) {
          return {
            companyId: mv.companyId,
            sourceDocType: srcType,
            sourceDocId: mv.id,
            sourceDocNumber: mv.catalogItem?.code || mv.id.slice(0, 8),
            competenceDate: mv.createdAt,
            documentDate: mv.createdAt,
            amount: d(0),
            originModule: 'INVENTORY',
            failureCode: 'ZERO_OR_MISSING_COST',
            failureMessage: 'Ajuste de estoque sem custo unitário confiável (> 0).',
          };
        }
        return {
          companyId: mv.companyId,
          sourceDocType: srcType,
          sourceDocId: mv.id,
          sourceDocNumber: mv.catalogItem?.code || mv.id.slice(0, 8),
          competenceDate: mv.createdAt,
          documentDate: mv.createdAt,
          amount: total,
          originModule: 'INVENTORY',
        };
      }
      if (outboxEvent.aggregateType === 'inventory_count') {
        const count = await this.prisma.inventoryCount.findUnique({ where: { id: outboxEvent.aggregateId } });
        if (!count) return null;
        const mvs = await this.prisma.stockMovement.findMany({
          where: { sourceDocType: 'INVENTORY_COUNT', sourceDocId: count.id },
          include: { catalogItem: { select: { avgUnitCost: true } } },
        });
        let netPos = d(0);
        let netNeg = d(0);
        for (const m of mvs) {
          const uc = m.unitCost ? d(m.unitCost) : m.catalogItem?.avgUnitCost ? d(m.catalogItem.avgUnitCost) : d(0);
          const val = roundMoney(d(m.quantity).abs().mul(uc));
          if (m.type === 'ADJUST_POS' || m.type === 'RECEIPT' || m.type === 'RETURN') {
            netPos = roundMoney(netPos.plus(val));
          } else {
            netNeg = roundMoney(netNeg.plus(val));
          }
        }
        const net = roundMoney(netPos.minus(netNeg));
        if (net.equals(0)) {
          return {
            companyId: count.companyId,
            sourceDocType: 'ADJUST_POS',
            sourceDocId: count.id,
            sourceDocNumber: count.number,
            competenceDate: count.approvedAt || count.createdAt,
            documentDate: count.approvedAt || count.createdAt,
            amount: d(0),
            originModule: 'INVENTORY',
            skipReason: 'Inventário aprovado sem variação financeira líquida.',
          };
        }
        return {
          companyId: count.companyId,
          sourceDocType: net.greaterThan(0) ? 'ADJUST_POS' : 'ADJUST_NEG',
          sourceDocId: count.id,
          sourceDocNumber: count.number,
          competenceDate: count.approvedAt || count.createdAt,
          documentDate: count.approvedAt || count.createdAt,
          amount: net.abs(),
          originModule: 'INVENTORY',
        };
      }
      return null;
    }

    if (outboxEvent.eventType === EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED) {
      const op = await this.prisma.productionOrder.findUnique({ where: { id: outboxEvent.aggregateId } });
      if (!op) return null;
      const kind = String(payload.kind || 'ISSUE');
      const qty = payload.quantity ? d(String(payload.quantity)) : d(0);
      const unitCost = payload.unitCost ? d(String(payload.unitCost)) : d(0);
      const total = roundMoney(qty.abs().mul(unitCost));
      if (total.lessThanOrEqualTo(0)) {
        return {
          companyId: op.companyId,
          branchId: op.branchId,
          sourceDocType: kind,
          sourceDocId: outboxEvent.id,
          sourceDocNumber: op.number,
          competenceDate: outboxEvent.createdAt,
          documentDate: outboxEvent.createdAt,
          amount: d(0),
          originModule: 'PRODUCTION',
          failureCode: 'ZERO_OR_MISSING_COST',
          failureMessage: `Movimentação de produção ${op.number} (${kind}) sem custo confiável.`,
        };
      }
      return {
        companyId: op.companyId,
        branchId: op.branchId,
        sourceDocType: kind,
        sourceDocId: outboxEvent.id,
        sourceDocNumber: op.number,
        competenceDate: outboxEvent.createdAt,
        documentDate: outboxEvent.createdAt,
        amount: total,
        originModule: 'PRODUCTION',
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.PRODUCTION_FG_RECEIVED) {
      const op = await this.prisma.productionOrder.findUnique({ where: { id: outboxEvent.aggregateId } });
      if (!op) return null;
      const qty = payload.quantity ? d(String(payload.quantity)) : d(0);
      const unitCost = payload.unitCost ? d(String(payload.unitCost)) : d(0);
      const total = roundMoney(qty.abs().mul(unitCost));
      if (total.lessThanOrEqualTo(0)) {
        return {
          companyId: op.companyId,
          branchId: op.branchId,
          sourceDocType: 'FG_RECEIPT',
          sourceDocId: outboxEvent.id,
          sourceDocNumber: op.number,
          competenceDate: outboxEvent.createdAt,
          documentDate: outboxEvent.createdAt,
          amount: d(0),
          originModule: 'PRODUCTION',
          failureCode: 'ZERO_OR_MISSING_COST',
          failureMessage: `Entrada de produto acabado ${op.number} sem custo unitário confiável.`,
        };
      }
      return {
        companyId: op.companyId,
        branchId: op.branchId,
        sourceDocType: 'FG_RECEIPT',
        sourceDocId: outboxEvent.id,
        sourceDocNumber: op.number,
        competenceDate: outboxEvent.createdAt,
        documentDate: outboxEvent.createdAt,
        amount: total,
        originModule: 'PRODUCTION',
      };
    }

    if (outboxEvent.eventType === EVENT_TYPES.LOGISTICS_REVERSE_RECEIVED) {
      const req = await this.prisma.reverseLogisticsRequest.findUnique({
        where: { id: outboxEvent.aggregateId },
        include: { items: true },
      });
      if (!req) return null;
      const itemIds = req.items.map((i) => i.catalogItemId);
      const catalog = await this.prisma.catalogItem.findMany({
        where: { id: { in: itemIds } },
        select: { id: true, avgUnitCost: true },
      });
      const costMap = new Map(catalog.map((c) => [c.id, c.avgUnitCost ? d(c.avgUnitCost) : d(0)]));
      const total = req.items.reduce(
        (acc, it) => roundMoney(acc.plus(d(it.qtyReceived).mul(costMap.get(it.catalogItemId) ?? d(0)))),
        d(0),
      );
      if (total.lessThanOrEqualTo(0)) {
        return {
          companyId: req.companyId,
          branchId: req.branchId,
          sourceDocType: 'REVERSE_LOGISTICS',
          sourceDocId: req.id,
          sourceDocNumber: req.number,
          competenceDate: req.receivedAt || outboxEvent.createdAt,
          documentDate: req.receivedAt || outboxEvent.createdAt,
          amount: d(0),
          originModule: 'LOGISTICS',
          failureCode: 'ZERO_OR_MISSING_COST',
          failureMessage: `Logística reversa ${req.number} sem custo médio confiável para contabilização.`,
        };
      }
      return {
        companyId: req.companyId,
        branchId: req.branchId,
        sourceDocType: 'REVERSE_LOGISTICS',
        sourceDocId: req.id,
        sourceDocNumber: req.number,
        competenceDate: req.receivedAt || outboxEvent.createdAt,
        documentDate: req.receivedAt || outboxEvent.createdAt,
        amount: total,
        originModule: 'LOGISTICS',
      };
    }

    return null;
  }

  private async upsertIntegrationFailure(input: {
    existingId?: string;
    organizationId: string;
    companyId: string | null;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    sourceDocType?: string;
    sourceDocId?: string;
    idempotencyKey: string;
    ruleId?: string;
    status: AccountingIntegrationStatus;
    errorCode: string;
    errorMessage: string;
    payloadJson: Prisma.InputJsonValue;
  }) {
    if (input.existingId) {
      return this.prisma.accountingIntegration.update({
        where: { id: input.existingId },
        data: {
          companyId: input.companyId,
          ruleId: input.ruleId ?? null,
          status: input.status,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          attempts: { increment: 1 },
          lastAttemptAt: new Date(),
        },
      });
    }
    return this.prisma.accountingIntegration.create({
      data: {
        organizationId: input.organizationId,
        companyId: input.companyId,
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        sourceDocType: input.sourceDocType,
        sourceDocId: input.sourceDocId,
        idempotencyKey: input.idempotencyKey,
        ruleId: input.ruleId ?? null,
        status: input.status,
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        attempts: 1,
        lastAttemptAt: new Date(),
        payloadJson: input.payloadJson,
      },
    });
  }

  private async emitFailureEventSafe(organizationId: string, integrationId: string, errorCode: string) {
    try {
      await this.outbox.enqueue({
        organizationId,
        eventType: EVENT_TYPES.ACCOUNTING_INTEGRATION_FAILED,
        aggregateType: 'accounting_integration',
        aggregateId: integrationId,
        payload: { integrationId, errorCode },
        idempotencyKey: `acct-fail:${integrationId}:${errorCode}:${Date.now()}`,
      });
    } catch (e) {
      this.logger.error(`Failed emitting integration failure outbox: ${String(e)}`);
    }
  }

  async processPendingBatch(ctx: AuthContext, requestedCompanyId?: string) {
    const companyId = await this.accounting.resolveCompanyId(ctx, requestedCompanyId);
    const pending = await this.prisma.accountingIntegration.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        status: { in: ['PENDING', 'FAILED', 'RETRY'] },
      },
      take: 50,
    });
    const results = [];
    for (const item of pending) {
      const outboxId = this.extractOutboxId(item);
      if (outboxId) {
        results.push(await this.processOutboxEvent(outboxId, ctx.userId));
      }
    }
    return { processed: results.length, items: results };
  }
}
