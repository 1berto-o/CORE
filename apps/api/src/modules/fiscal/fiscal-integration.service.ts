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
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { FiscalIntegrationQueryDto } from './dto/fiscal.dto';
import { FiscalService } from './fiscal.service';

export const FISCAL_SOURCE_EVENTS = new Set<string>([
  EVENT_TYPES.SALES_ORDER_CONFIRMED,
  EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED,
  EVENT_TYPES.PURCHASING_PO_RECEIVED,
  EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED,
]);

@Injectable()
export class FiscalIntegrationService {
  private readonly logger = new Logger(FiscalIntegrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fiscal: FiscalService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authz: AuthorizationService,
    private readonly config: ConfigService,
  ) {}

  verifyWorkerSignature(ts?: string, sig?: string, subject?: string) {
    const dedicatedSecret = (
      this.config.get<string>('worker.internalSecret') ||
      process.env.WORKER_INTERNAL_SECRET ||
      ''
    ).trim();
    const allowLegacyFallback =
      this.config.get<boolean>('worker.allowLegacyJwtHmacFallback') ||
      process.env.WORKER_HMAC_LEGACY_FALLBACK === 'true';
    const nodeEnv = this.config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';

    let secret = dedicatedSecret;
    if (!secret) {
      // Fail-closed in production unless explicit rolling-upgrade transition flag is enabled
      if (nodeEnv === 'production' && !allowLegacyFallback) {
        throw new UnauthorizedException(
          'WORKER_INTERNAL_SECRET não configurado para autenticação interna do worker.',
        );
      }
      const legacySecret =
        this.config.get<string>('auth.accessSecret') || process.env.JWT_ACCESS_SECRET || '';
      if (!legacySecret) {
        throw new UnauthorizedException('Segredo HMAC interno do worker não configurado.');
      }
      secret = legacySecret;
      this.logger.warn(
        'WORKER_INTERNAL_SECRET ausente; usando fallback transitório de JWT_ACCESS_SECRET. Defina WORKER_INTERNAL_SECRET dedicado.',
      );
    }
    if (secret.length < 32) {
      throw new UnauthorizedException('Segredo HMAC interno do worker inválido (< 32 caracteres).');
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

  async listIntegrations(ctx: AuthContext, query: FiscalIntegrationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    if (query.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, query.companyId);
    }

    const where: Prisma.FiscalIntegrationWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.fiscalIntegration.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          document: { select: { id: true, number: true, model: true, status: true } },
        },
      }),
      this.prisma.fiscalIntegration.count({ where }),
    ]);

    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  async reprocessIntegration(ctx: AuthContext, id: string, reason: string, requestId?: string) {
    const rec = await this.prisma.fiscalIntegration.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!rec) throw new NotFoundException('Registro de integração fiscal não encontrado.');
    if (rec.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rec.companyId);
    }
    if (rec.status === 'PROCESSED' && rec.documentId) {
      return rec;
    }

    const payload = (rec.payloadJson ?? {}) as Record<string, unknown>;
    const outboxEventId = typeof payload.outboxEventId === 'string' ? payload.outboxEventId : null;
    if (!outboxEventId) {
      throw new BadRequestException('Integração não possui OutboxEvent associado para reprocessamento.');
    }

    const updated = await this.processOutboxEvent(outboxEventId, ctx.userId);
    await this.audit.record({
      ctx,
      action: 'fiscal.integration.reprocess',
      resourceType: 'fiscal_integration',
      resourceId: id,
      changes: { after: { status: updated.status, documentId: updated.documentId, reason } },
      requestId,
    });
    return updated;
  }

  async ignoreIntegration(ctx: AuthContext, id: string, reason: string, requestId?: string) {
    const rec = await this.prisma.fiscalIntegration.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!rec) throw new NotFoundException('Registro de integração fiscal não encontrado.');
    if (rec.companyId) {
      await this.authz.assertCompanyAccess(ctx.userId, ctx.organizationId, rec.companyId);
    }
    if (rec.status === 'PROCESSED') {
      throw new ConflictException('Integração já processada não pode ser ignorada.');
    }

    const updated = await this.prisma.fiscalIntegration.update({
      where: { id },
      data: {
        status: 'IGNORED',
        errorCode: 'MANUALLY_IGNORED',
        errorMessage: reason.trim(),
      },
    });
    await this.audit.record({
      ctx,
      action: 'fiscal.integration.ignore',
      resourceType: 'fiscal_integration',
      resourceId: id,
      changes: { before: { status: rec.status }, after: { status: 'IGNORED', reason } },
      requestId,
    });
    return updated;
  }

  async processOutboxEvent(outboxEventId: string, actorUserId?: string | null) {
    const outboxEvent = await this.prisma.outboxEvent.findUnique({ where: { id: outboxEventId } });
    if (!outboxEvent) {
      throw new NotFoundException(`OutboxEvent ${outboxEventId} não encontrado.`);
    }
    if (outboxEvent.eventType.startsWith('fiscal.')) {
      return { skipped: true, reason: 'SELF_EVENT', status: 'IGNORED' as const, documentId: null };
    }
    if (!outboxEvent.organizationId) {
      return { skipped: true, reason: 'NO_ORGANIZATION', status: 'IGNORED' as const, documentId: null };
    }

    const organizationId = outboxEvent.organizationId;
    const integrationKey = `fiscal-evt:${outboxEvent.id}`;
    const existing = await this.prisma.fiscalIntegration.findUnique({
      where: { idempotencyKey: integrationKey },
    });
    if (existing && existing.status === 'PROCESSED' && existing.documentId) {
      return existing;
    }

    const payload = (outboxEvent.payload ?? {}) as Record<string, unknown>;
    const payloadSnapshot: Prisma.InputJsonValue = {
      outboxEventId: outboxEvent.id,
      rawPayload: payload as Prisma.InputJsonValue,
    };

    const resolved = this.resolveSourceTarget(outboxEvent.eventType, outboxEvent.aggregateId, payload);
    if (!resolved) {
      return this.upsertRecord({
        existingId: existing?.id,
        organizationId,
        companyId: typeof payload.companyId === 'string' ? payload.companyId : null,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: outboxEvent.aggregateType,
        sourceDocId: outboxEvent.aggregateId,
        idempotencyKey: integrationKey,
        status: 'IGNORED',
        errorCode: 'NON_FISCAL_EVENT',
        errorMessage: `Evento ${outboxEvent.eventType} não gera preparação fiscal automática.`,
        payloadJson: payloadSnapshot,
      });
    }

    if (resolved.sourceDocType === 'SHIPMENT') {
      const shipment = await this.prisma.shipment.findUnique({
        where: { id: resolved.sourceDocId },
        select: { salesOrderId: true, companyId: true },
      });
      if (shipment) {
        const linkedToOrder = await this.prisma.fiscalDocument.findFirst({
          where: {
            organizationId,
            sourceDocType: 'SALES_ORDER',
            sourceDocId: shipment.salesOrderId,
            status: { notIn: ['CANCELLED', 'VOIDED_INUTILIZED'] },
          },
          select: { id: true, companyId: true },
        });
        if (linkedToOrder) {
          return this.upsertRecord({
            existingId: existing?.id,
            organizationId,
            companyId: linkedToOrder.companyId,
            eventType: outboxEvent.eventType,
            aggregateType: outboxEvent.aggregateType,
            aggregateId: outboxEvent.aggregateId,
            sourceDocType: resolved.sourceDocType,
            sourceDocId: resolved.sourceDocId,
            documentId: linkedToOrder.id,
            idempotencyKey: integrationKey,
            status: 'PROCESSED',
            attempts: (existing?.attempts ?? 0) + 1,
            payloadJson: payloadSnapshot,
          });
        }
      }
    }

    try {
      const doc = await this.fiscal.prepareSystemDocumentFromSource(
        organizationId,
        resolved.sourceDocType,
        resolved.sourceDocId,
        actorUserId,
      );

      const processed = await this.upsertRecord({
        existingId: existing?.id,
        organizationId,
        companyId: doc.companyId,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: resolved.sourceDocType,
        sourceDocId: resolved.sourceDocId,
        documentId: doc.id,
        idempotencyKey: integrationKey,
        status: 'PROCESSED',
        attempts: (existing?.attempts ?? 0) + 1,
        payloadJson: payloadSnapshot,
      });

      this.logger.log({
        event: 'fiscal.outbox.processed',
        outboxEventId,
        eventType: outboxEvent.eventType,
        documentId: doc.id,
        companyId: doc.companyId,
      });
      return processed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code = err instanceof ConflictException ? 'TAX_RULE_CONFLICT' : 'FISCAL_PREP_FAILED';

      const failed = await this.upsertRecord({
        existingId: existing?.id,
        organizationId,
        companyId: typeof payload.companyId === 'string' ? payload.companyId : null,
        eventType: outboxEvent.eventType,
        aggregateType: outboxEvent.aggregateType,
        aggregateId: outboxEvent.aggregateId,
        sourceDocType: resolved.sourceDocType,
        sourceDocId: resolved.sourceDocId,
        idempotencyKey: integrationKey,
        status: 'FAILED',
        errorCode: code,
        errorMessage: message.slice(0, 500),
        attempts: (existing?.attempts ?? 0) + 1,
        payloadJson: payloadSnapshot,
      });

      await this.outbox.enqueue({
        organizationId,
        eventType: EVENT_TYPES.FISCAL_INTEGRATION_FAILED,
        aggregateType: 'fiscal_integration',
        aggregateId: failed.id,
        payload: {
          outboxEventId,
          sourceEventType: outboxEvent.eventType,
          errorCode: code,
          errorMessage: message.slice(0, 240),
        },
        idempotencyKey: `fiscal-int-fail:${failed.id}:${failed.attempts}`,
      });

      this.logger.warn({
        event: 'fiscal.outbox.failed',
        outboxEventId,
        eventType: outboxEvent.eventType,
        errorCode: code,
        errorMessage: message,
      });
      return failed;
    }
  }

  private resolveSourceTarget(
    eventType: string,
    aggregateId: string,
    payload: Record<string, unknown>,
  ): { sourceDocType: 'SALES_ORDER' | 'SHIPMENT' | 'GOODS_RECEIPT' | 'STOCK_TRANSFER'; sourceDocId: string } | null {
    if (eventType === EVENT_TYPES.SALES_ORDER_CONFIRMED) {
      return { sourceDocType: 'SALES_ORDER', sourceDocId: aggregateId };
    }
    if (eventType === EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED) {
      const id = typeof payload.shipmentId === 'string' ? payload.shipmentId : aggregateId;
      return { sourceDocType: 'SHIPMENT', sourceDocId: id };
    }
    if (eventType === EVENT_TYPES.PURCHASING_PO_RECEIVED) {
      const id =
        typeof payload.receiptId === 'string'
          ? payload.receiptId
          : typeof payload.goodsReceiptId === 'string'
            ? payload.goodsReceiptId
            : aggregateId;
      return { sourceDocType: 'GOODS_RECEIPT', sourceDocId: id };
    }
    if (eventType === EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED) {
      const id = typeof payload.transferId === 'string' ? payload.transferId : aggregateId;
      return { sourceDocType: 'STOCK_TRANSFER', sourceDocId: id };
    }
    return null;
  }

  private async upsertRecord(input: {
    existingId?: string;
    organizationId: string;
    companyId: string | null;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    sourceDocType: string;
    sourceDocId: string;
    documentId?: string | null;
    idempotencyKey: string;
    status: 'PENDING' | 'RETRY' | 'PROCESSED' | 'FAILED' | 'IGNORED';
    errorCode?: string | null;
    errorMessage?: string | null;
    attempts?: number;
    payloadJson: Prisma.InputJsonValue;
  }) {
    if (input.existingId) {
      return this.prisma.fiscalIntegration.update({
        where: { id: input.existingId },
        data: {
          companyId: input.companyId,
          documentId: input.documentId ?? null,
          status: input.status,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          attempts: input.attempts ?? undefined,
          lastAttemptAt: new Date(),
          processedAt: input.status === 'PROCESSED' ? new Date() : null,
          payloadJson: input.payloadJson,
        },
      });
    }
    return this.prisma.fiscalIntegration.create({
      data: {
        organizationId: input.organizationId,
        companyId: input.companyId,
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        sourceDocType: input.sourceDocType,
        sourceDocId: input.sourceDocId,
        documentId: input.documentId ?? null,
        idempotencyKey: input.idempotencyKey,
        status: input.status,
        errorCode: input.errorCode ?? null,
        errorMessage: input.errorMessage ?? null,
        attempts: input.attempts ?? 0,
        lastAttemptAt: new Date(),
        processedAt: input.status === 'PROCESSED' ? new Date() : null,
        payloadJson: input.payloadJson,
      },
    });
  }
}
