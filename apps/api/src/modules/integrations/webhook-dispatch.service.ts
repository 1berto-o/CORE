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
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CreateWebhookEndpointDto,
  ListDeliveriesQueryDto,
  ReceiveInboundEventDto,
  ReprocessDeliveryDto,
  UpdateWebhookEndpointDto,
  UpdateWebhookStatusDto,
} from './dto/integrations.dto';
import {
  buildExternalEventEnvelope,
  NON_WEBHOOK_TRIGGER_EVENTS,
  redactSensitiveKeys,
} from './event-catalog';
import { IntegrationAuthContext } from './integration-auth.guard';
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  extractPrefix,
  generateWebhookSecret,
  signWebhookPayload,
  verifyHmacSignature,
} from './integration-crypto.util';
import {
  classifyWebhookTransportError,
  dispatchPinnedWebhookRequest,
  resolveAndValidateWebhookTarget,
  SsrfValidationError,
  validateWebhookTargetUrl,
} from './ssrf-guard';

@Injectable()
export class WebhookDispatchService {
  private readonly logger = new Logger(WebhookDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  private resolveEncryptionMasterKey(): string {
    const dedicated =
      this.config.get<string>('integrations.encryptionKey') ||
      process.env.INTEGRATION_ENCRYPTION_KEY?.trim() ||
      '';
    if (dedicated && dedicated.length >= 32) {
      return dedicated;
    }
    const nodeEnv = this.config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';
    if (nodeEnv === 'production') {
      throw new BadRequestException('INTEGRATION_ENCRYPTION_KEY obrigatório em produção.');
    }
    return (
      this.config.get<string>('auth.csrfSecret') ||
      process.env.CSRF_SECRET ||
      'core-dev-integration-encryption-key'
    );
  }

  private getSsrfOptions(requireDnsResolution = false) {
    const nodeEnv = this.config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';
    const allowPrivate =
      this.config.get<boolean>('integrations.allowPrivateWebhooks') ||
      process.env.INTEGRATION_ALLOW_PRIVATE_WEBHOOKS === 'true';
    return {
      allowPrivate,
      isProduction: nodeEnv === 'production',
      requireDnsResolution,
    };
  }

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
      if (nodeEnv === 'production' && !allowLegacyFallback) {
        throw new UnauthorizedException('WORKER_INTERNAL_SECRET não configurado.');
      }
      secret =
        this.config.get<string>('auth.accessSecret') || process.env.JWT_ACCESS_SECRET || '';
    }
    if (!secret || secret.length < 32 || !ts || !sig || !subject) {
      throw new UnauthorizedException('Assinatura interna de worker ausente ou inválida.');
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

  async listWebhooks(ctx: AuthContext) {
    return this.prisma.integrationWebhookEndpoint.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        organizationId: true,
        appId: true,
        name: true,
        url: true,
        secretPrefix: true,
        subscribedEvents: true,
        timeoutMs: true,
        maxRetries: true,
        failureThreshold: true,
        consecutiveFailures: true,
        status: true,
        lastSuccessAt: true,
        lastFailureAt: true,
        lastFailureMessage: true,
        suspendedAt: true,
        createdAt: true,
        app: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async createWebhook(ctx: AuthContext, dto: CreateWebhookEndpointDto, requestId?: string) {
    if (dto.appId) {
      const app = await this.prisma.integrationApp.findFirst({
        where: { id: dto.appId, organizationId: ctx.organizationId },
      });
      if (!app) throw new NotFoundException('Aplicação não encontrada nesta organização.');
    }

    try {
      await validateWebhookTargetUrl(dto.url.trim(), this.getSsrfOptions(false));
    } catch (err) {
      if (err instanceof SsrfValidationError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const rawSecret = generateWebhookSecret();
    const ciphertext = encryptIntegrationSecret(rawSecret, this.resolveEncryptionMasterKey());

    const endpoint = await this.prisma.$transaction(async (tx) => {
      const created = await tx.integrationWebhookEndpoint.create({
        data: {
          organizationId: ctx.organizationId,
          appId: dto.appId || null,
          name: dto.name.trim(),
          url: dto.url.trim(),
          secretCiphertext: ciphertext,
          secretPrefix: extractPrefix(rawSecret),
          subscribedEvents: Array.from(new Set(dto.subscribedEvents)),
          timeoutMs: dto.timeoutMs ?? 5000,
          maxRetries: dto.maxRetries ?? 5,
          failureThreshold: dto.failureThreshold ?? 5,
          createdById: ctx.userId,
        },
        select: {
          id: true,
          organizationId: true,
          appId: true,
          name: true,
          url: true,
          secretPrefix: true,
          subscribedEvents: true,
          timeoutMs: true,
          maxRetries: true,
          failureThreshold: true,
          status: true,
          createdAt: true,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INTEGRATION_WEBHOOK_CREATED,
        aggregateType: 'IntegrationWebhookEndpoint',
        aggregateId: created.id,
        payload: { endpointId: created.id, name: created.name, subscribedEvents: created.subscribedEvents },
        idempotencyKey: `integration-webhook-created:${created.id}`,
        tx,
      });

      return created;
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_CREATE',
      resourceType: 'integration_webhook_endpoints',
      resourceId: endpoint.id,
      requestId,
      changes: {
        after: {
          name: endpoint.name,
          url: endpoint.url,
          subscribedEvents: endpoint.subscribedEvents,
        },
      },
    });

    return {
      endpoint,
      signingSecret: rawSecret,
      notice: 'Armazene o segredo de assinatura HMAC agora. Ele não será exibido novamente.',
    };
  }

  async updateWebhook(
    ctx: AuthContext,
    id: string,
    dto: UpdateWebhookEndpointDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.integrationWebhookEndpoint.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Endpoint de webhook não encontrado.');

    if (dto.url) {
      try {
        await validateWebhookTargetUrl(dto.url.trim(), this.getSsrfOptions(false));
      } catch (err) {
        if (err instanceof SsrfValidationError) throw new BadRequestException(err.message);
        throw err;
      }
    }

    const updated = await this.prisma.integrationWebhookEndpoint.update({
      where: { id: existing.id },
      data: {
        name: dto.name?.trim() ?? existing.name,
        url: dto.url?.trim() ?? existing.url,
        subscribedEvents: dto.subscribedEvents
          ? Array.from(new Set(dto.subscribedEvents))
          : existing.subscribedEvents,
        timeoutMs: dto.timeoutMs ?? existing.timeoutMs,
        maxRetries: dto.maxRetries ?? existing.maxRetries,
      },
      select: {
        id: true,
        name: true,
        url: true,
        subscribedEvents: true,
        timeoutMs: true,
        maxRetries: true,
        status: true,
      },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_UPDATE',
      resourceType: 'integration_webhook_endpoints',
      resourceId: updated.id,
      requestId,
      changes: { after: updated },
    });

    return updated;
  }

  async updateWebhookStatus(
    ctx: AuthContext,
    id: string,
    dto: UpdateWebhookStatusDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.integrationWebhookEndpoint.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Endpoint de webhook não encontrado.');

    const updated = await this.prisma.integrationWebhookEndpoint.update({
      where: { id: existing.id },
      data: {
        status: dto.status,
        consecutiveFailures: dto.status === 'ACTIVE' ? 0 : existing.consecutiveFailures,
        suspendedAt: dto.status === 'ACTIVE' ? null : existing.suspendedAt,
      },
      select: { id: true, name: true, status: true, consecutiveFailures: true },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_STATUS',
      resourceType: 'integration_webhook_endpoints',
      resourceId: existing.id,
      requestId,
      changes: { before: { status: existing.status }, after: { status: updated.status } },
    });

    return updated;
  }

  async rotateWebhookSecret(ctx: AuthContext, id: string, requestId?: string) {
    const existing = await this.prisma.integrationWebhookEndpoint.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Endpoint de webhook não encontrado.');

    const rawSecret = generateWebhookSecret();
    const ciphertext = encryptIntegrationSecret(rawSecret, this.resolveEncryptionMasterKey());

    const updated = await this.prisma.integrationWebhookEndpoint.update({
      where: { id: existing.id },
      data: {
        secretCiphertext: ciphertext,
        secretPrefix: extractPrefix(rawSecret),
      },
      select: { id: true, name: true, secretPrefix: true, updatedAt: true },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_SECRET_ROTATE',
      resourceType: 'integration_webhook_endpoints',
      resourceId: existing.id,
      requestId,
      changes: { after: { secretPrefix: updated.secretPrefix } },
    });

    return { endpoint: updated, signingSecret: rawSecret };
  }

  async sendTestPing(ctx: AuthContext, endpointId: string, requestId?: string) {
    const endpoint = await this.prisma.integrationWebhookEndpoint.findFirst({
      where: { id: endpointId, organizationId: ctx.organizationId },
    });
    if (!endpoint) throw new NotFoundException('Endpoint de webhook não encontrado.');

    const eventId = `ping_${crypto.randomUUID()}`;
    const envelope = buildExternalEventEnvelope({
      eventId,
      eventType: 'integration.webhook.ping',
      occurredAt: new Date(),
      organizationId: ctx.organizationId,
      correlationId: requestId || eventId,
      aggregateType: 'IntegrationWebhookEndpoint',
      aggregateId: endpoint.id,
      payload: {
        message: 'Teste de conectividade e assinatura HMAC CORE',
        endpointId: endpoint.id,
        endpointName: endpoint.name,
      },
    });

    const delivery = await this.prisma.integrationWebhookDelivery.create({
      data: {
        organizationId: ctx.organizationId,
        endpointId: endpoint.id,
        eventId,
        eventType: 'integration.webhook.ping',
        eventVersion: 'v1',
        correlationId: envelope.correlationId,
        payloadJson: envelope as Prisma.InputJsonValue,
        status: 'PENDING',
        maxRetries: 1,
        nextAttemptAt: new Date(),
      },
    });

    const result = await this.deliverById(delivery.id);
    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_PING',
      resourceType: 'integration_webhook_endpoints',
      resourceId: endpoint.id,
      requestId,
      changes: { after: { deliveryId: delivery.id, status: result?.status } },
    });
    return result;
  }

  async fanoutOutboxEvent(outboxEventId: string) {
    const outboxEvent = await this.prisma.outboxEvent.findUnique({
      where: { id: outboxEventId },
    });
    if (!outboxEvent || !outboxEvent.organizationId) {
      return { enqueued: 0, deliveryIds: [] as string[] };
    }
    if (NON_WEBHOOK_TRIGGER_EVENTS.has(outboxEvent.eventType)) {
      return { enqueued: 0, deliveryIds: [] as string[] };
    }

    const endpoints = await this.prisma.integrationWebhookEndpoint.findMany({
      where: {
        organizationId: outboxEvent.organizationId,
        status: 'ACTIVE',
      },
    });

    const matching = endpoints.filter(
      (ep) =>
        ep.subscribedEvents.includes('*') ||
        ep.subscribedEvents.includes(outboxEvent.eventType),
    );
    if (matching.length === 0) {
      return { enqueued: 0, deliveryIds: [] as string[] };
    }

    const payloadObj =
      outboxEvent.payload && typeof outboxEvent.payload === 'object'
        ? (outboxEvent.payload as Record<string, unknown>)
        : {};
    const correlationId =
      typeof payloadObj.correlationId === 'string'
        ? payloadObj.correlationId
        : outboxEvent.idempotencyKey || outboxEvent.id;

    const envelope = buildExternalEventEnvelope({
      eventId: outboxEvent.id,
      eventType: outboxEvent.eventType,
      occurredAt: outboxEvent.createdAt,
      organizationId: outboxEvent.organizationId,
      correlationId,
      aggregateType: outboxEvent.aggregateType,
      aggregateId: outboxEvent.aggregateId,
      payload: payloadObj,
    });

    const deliveryIds: string[] = [];
    for (const ep of matching) {
      try {
        const delivery = await this.prisma.integrationWebhookDelivery.create({
          data: {
            organizationId: outboxEvent.organizationId,
            endpointId: ep.id,
            outboxEventId: outboxEvent.id,
            eventId: outboxEvent.id,
            eventType: outboxEvent.eventType,
            eventVersion: envelope.eventVersion,
            correlationId,
            payloadJson: envelope as Prisma.InputJsonValue,
            status: 'PENDING',
            maxRetries: ep.maxRetries,
            nextAttemptAt: new Date(),
          },
        });
        deliveryIds.push(delivery.id);
      } catch (err: unknown) {
        if (typeof err === 'object' && err && 'code' in err && (err as { code: string }).code === 'P2002') {
          // Idempotent: already queued for (endpointId, eventId)
          continue;
        }
        throw err;
      }
    }

    return { enqueued: deliveryIds.length, deliveryIds };
  }

  async listPendingDeliveryIds(limit = 50) {
    const rows = await this.prisma.integrationWebhookDelivery.findMany({
      where: {
        status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
        nextAttemptAt: { lte: new Date() },
        endpoint: { status: 'ACTIVE' },
      },
      orderBy: [{ nextAttemptAt: 'asc' }],
      take: limit,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async deliverById(deliveryId: string) {
    const delivery = await this.prisma.integrationWebhookDelivery.findUnique({
      where: { id: deliveryId },
      include: { endpoint: true },
    });
    if (!delivery) throw new NotFoundException('Entrega de webhook não encontrada.');

    // Idempotent consumer check
    if (delivery.status === 'SUCCEEDED' || delivery.status === 'DEAD_LETTER') {
      return delivery;
    }
    if (delivery.endpoint.status !== 'ACTIVE' && delivery.eventType !== 'integration.webhook.ping') {
      return delivery;
    }

    // Optimistic claim so duplicate workers cannot send twice simultaneously
    const claim = await this.prisma.integrationWebhookDelivery.updateMany({
      where: {
        id: delivery.id,
        status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
      },
      data: { status: 'DELIVERING' },
    });
    if (claim.count === 0) {
      return this.prisma.integrationWebhookDelivery.findUnique({ where: { id: delivery.id } });
    }

    const attemptNumber = delivery.attemptCount + 1;
    const rawBody = JSON.stringify(delivery.payloadJson);
    const timestampSec = String(Math.floor(Date.now() / 1000));
    const secret = decryptIntegrationSecret(
      delivery.endpoint.secretCiphertext,
      this.resolveEncryptionMasterKey(),
    );
    const signature = signWebhookPayload(secret, timestampSec, delivery.id, rawBody);

    const safeRequestHeadersForLog = {
      'Content-Type': 'application/json',
      'X-Core-Event': delivery.eventType,
      'X-Core-Event-Version': delivery.eventVersion,
      'X-Core-Delivery-Id': delivery.id,
      'X-Core-Timestamp': timestampSec,
      'X-Correlation-Id': delivery.correlationId || delivery.id,
      'X-Core-Signature': 'v1=***redacted***',
    };

    const startMs = Date.now();
    let httpStatus: number | null = null;
    let responseSnippet: string | null = null;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let succeeded = false;

    const ssrfOpts = this.getSsrfOptions(true);
    const maxTimeoutMs = this.config.get<number>('integrations.webhookTimeoutMaxMs') || 15000;
    const effectiveTimeoutMs = Math.max(500, Math.min(delivery.endpoint.timeoutMs, maxTimeoutMs));

    try {
      const target = await resolveAndValidateWebhookTarget(delivery.endpoint.url, ssrfOpts);
      const res = await dispatchPinnedWebhookRequest({
        target,
        timeoutMs: effectiveTimeoutMs,
        allowPrivate: ssrfOpts.allowPrivate,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'CORE-Webhooks/1.0',
          'X-Core-Event': delivery.eventType,
          'X-Core-Event-Version': delivery.eventVersion,
          'X-Core-Delivery-Id': delivery.id,
          'X-Core-Timestamp': timestampSec,
          'X-Correlation-Id': delivery.correlationId || delivery.id,
          'X-Core-Signature': signature,
        },
        body: rawBody,
      });

      httpStatus = res.statusCode;
      if (res.statusCode >= 300 && res.statusCode < 400) {
        errorCode = 'REDIRECT_BLOCKED';
        errorMessage = `Redirecionamento HTTP ${res.statusCode} bloqueado por segurança SSRF.`;
      } else {
        responseSnippet = res.body.slice(0, 900);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          succeeded = true;
        } else {
          errorCode = `HTTP_${res.statusCode}`;
          errorMessage = `Destino respondeu com HTTP ${res.statusCode}`;
        }
      }
    } catch (err: unknown) {
      const classified = classifyWebhookTransportError(err);
      errorCode = classified.code;
      errorMessage = classified.message;
    }

    const latencyMs = Math.max(0, Date.now() - startMs);
    const now = new Date();

    const updatedDelivery = await this.prisma.$transaction(async (tx) => {
      await tx.integrationWebhookAttempt.create({
        data: {
          organizationId: delivery.organizationId,
          deliveryId: delivery.id,
          endpointId: delivery.endpointId,
          attemptNumber,
          requestHeadersJson: safeRequestHeadersForLog as Prisma.InputJsonValue,
          httpStatus,
          latencyMs,
          responseBodySnippet: responseSnippet,
          errorCode,
          errorMessage,
          succeeded,
          attemptedAt: now,
        },
      });

      if (succeeded) {
        await tx.integrationWebhookEndpoint.update({
          where: { id: delivery.endpointId },
          data: {
            consecutiveFailures: 0,
            lastSuccessAt: now,
            lastFailureMessage: null,
          },
        });
        return tx.integrationWebhookDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'SUCCEEDED',
            attemptCount: attemptNumber,
            deliveredAt: now,
            nextAttemptAt: null,
            lastHttpStatus: httpStatus,
            lastLatencyMs: latencyMs,
            lastErrorMessage: null,
          },
          include: {
            endpoint: { select: { id: true, name: true, status: true } },
            attempts: { orderBy: [{ attemptNumber: 'desc' }], take: 5 },
          },
        });
      }

      const exhausted = attemptNumber >= delivery.maxRetries;
      const backoffSec = Math.min(3600, Math.pow(2, Math.max(0, attemptNumber - 1)) * 5);
      const nextAttemptAt = exhausted ? null : new Date(now.getTime() + backoffSec * 1000);
      const nextStatus = exhausted ? 'DEAD_LETTER' : 'RETRY_SCHEDULED';

      const newConsecutive = delivery.endpoint.consecutiveFailures + 1;
      const shouldSuspend =
        delivery.eventType !== 'integration.webhook.ping' &&
        newConsecutive >= delivery.endpoint.failureThreshold;

      await tx.integrationWebhookEndpoint.update({
        where: { id: delivery.endpointId },
        data: {
          consecutiveFailures: newConsecutive,
          lastFailureAt: now,
          lastFailureMessage: errorMessage,
          ...(shouldSuspend ? { status: 'SUSPENDED', suspendedAt: now } : {}),
        },
      });

      if (exhausted) {
        await this.outbox.enqueue({
          organizationId: delivery.organizationId,
          eventType: EVENT_TYPES.INTEGRATION_WEBHOOK_DLQ_MOVED,
          aggregateType: 'IntegrationWebhookDelivery',
          aggregateId: delivery.id,
          payload: {
            deliveryId: delivery.id,
            endpointId: delivery.endpointId,
            eventType: delivery.eventType,
            attemptCount: attemptNumber,
          },
          idempotencyKey: `webhook-dlq:${delivery.id}`,
          tx,
        });
      }
      if (shouldSuspend) {
        await this.outbox.enqueue({
          organizationId: delivery.organizationId,
          eventType: EVENT_TYPES.INTEGRATION_WEBHOOK_DISABLED,
          aggregateType: 'IntegrationWebhookEndpoint',
          aggregateId: delivery.endpointId,
          payload: {
            endpointId: delivery.endpointId,
            consecutiveFailures: newConsecutive,
            reason: 'AUTO_SUSPENDED_FAILURE_THRESHOLD',
          },
          idempotencyKey: `webhook-suspended:${delivery.endpointId}:${now.getTime()}`,
          tx,
        });
      }

      return tx.integrationWebhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: nextStatus,
          attemptCount: attemptNumber,
          nextAttemptAt,
          dlqMovedAt: exhausted ? now : null,
          lastHttpStatus: httpStatus,
          lastLatencyMs: latencyMs,
          lastErrorMessage: errorMessage,
        },
        include: {
          endpoint: { select: { id: true, name: true, status: true } },
          attempts: { orderBy: [{ attemptNumber: 'desc' }], take: 5 },
        },
      });
    });

    this.logger.log(
      JSON.stringify({
        event: 'webhook_delivery_attempt',
        organizationId: delivery.organizationId,
        endpointId: delivery.endpointId,
        deliveryId: delivery.id,
        eventType: delivery.eventType,
        correlationId: delivery.correlationId,
        attempt: attemptNumber,
        httpStatus,
        latencyMs,
        result: updatedDelivery.status,
      }),
    );

    return updatedDelivery;
  }

  async listDeliveries(ctx: AuthContext, query: ListDeliveriesQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.IntegrationWebhookDeliveryWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.endpointId ? { endpointId: query.endpointId } : {}),
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.eventType ? { eventType: { contains: query.eventType, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.integrationWebhookDelivery.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          endpoint: { select: { id: true, name: true, url: true, status: true } },
          attempts: { orderBy: [{ attemptNumber: 'desc' }], take: 3 },
        },
      }),
      this.prisma.integrationWebhookDelivery.count({ where }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  async getDeliveryDetail(ctx: AuthContext, id: string) {
    const item = await this.prisma.integrationWebhookDelivery.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        endpoint: { select: { id: true, name: true, url: true, status: true } },
        attempts: { orderBy: [{ attemptNumber: 'asc' }] },
      },
    });
    if (!item) throw new NotFoundException('Entrega de webhook não encontrada.');
    return item;
  }

  async reprocessDelivery(
    ctx: AuthContext,
    id: string,
    dto: ReprocessDeliveryDto,
    requestId?: string,
  ) {
    const delivery = await this.prisma.integrationWebhookDelivery.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { endpoint: true },
    });
    if (!delivery) throw new NotFoundException('Entrega de webhook não encontrada.');
    if (delivery.status === 'SUCCEEDED') {
      throw new ConflictException('Entrega já concluída com sucesso (idempotência preservada).');
    }

    if (dto.reactivateEndpoint && delivery.endpoint.status === 'SUSPENDED') {
      await this.prisma.integrationWebhookEndpoint.update({
        where: { id: delivery.endpointId },
        data: { status: 'ACTIVE', consecutiveFailures: 0, suspendedAt: null },
      });
    }

    await this.prisma.integrationWebhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'PENDING',
        maxRetries: Math.max(delivery.maxRetries, delivery.attemptCount + 1),
        nextAttemptAt: new Date(),
        dlqMovedAt: null,
      },
    });

    const result = await this.deliverById(delivery.id);

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_WEBHOOK_REPROCESS',
      resourceType: 'integration_webhook_deliveries',
      resourceId: delivery.id,
      requestId,
      changes: { after: { status: result?.status, attemptCount: result?.attemptCount } },
    });

    return result;
  }

  async receiveInboundEvent(
    auth: IntegrationAuthContext,
    headers: { timestamp?: string; signature?: string; endpointId?: string },
    dto: ReceiveInboundEventDto,
    rawPayloadString?: string,
  ) {
    // 1. Replay timestamp check (±300s)
    const tsNum = Number(headers.timestamp);
    if (!headers.timestamp || !Number.isFinite(tsNum)) {
      throw new UnauthorizedException('Cabeçalho X-Core-Timestamp ausente ou inválido.');
    }
    const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
    if (Math.abs(Date.now() - tsMs) > 5 * 60_000) {
      throw new UnauthorizedException('Evento rejeitado por expiração da janela anti-replay (±300s).');
    }

    // 2. Verify HMAC signature if webhook endpoint specified or using app signing key
    const providedSig = headers.signature || '';
    if (!providedSig) {
      throw new UnauthorizedException('Assinatura HMAC X-Core-Signature obrigatória.');
    }

    let hmacSecret = '';
    if (headers.endpointId) {
      const ep = await this.prisma.integrationWebhookEndpoint.findFirst({
        where: { id: headers.endpointId, organizationId: auth.organizationId },
      });
      if (!ep) throw new NotFoundException('Endpoint de assinatura não encontrado na organização.');
      hmacSecret = decryptIntegrationSecret(ep.secretCiphertext, this.resolveEncryptionMasterKey());
    } else {
      const app = await this.prisma.integrationApp.findFirst({
        where: { id: auth.appId, organizationId: auth.organizationId },
      });
      const meta =
        app?.metadataJson && typeof app.metadataJson === 'object'
          ? (app.metadataJson as Record<string, unknown>)
          : {};
      const ciphertext =
        typeof meta.inboundSecretCiphertext === 'string' ? meta.inboundSecretCiphertext : '';
      if (!ciphertext) {
        throw new UnauthorizedException(
          'Segredo de assinatura de entrada não configurado para a aplicação.',
        );
      }
      hmacSecret = decryptIntegrationSecret(ciphertext, this.resolveEncryptionMasterKey());
    }

    const canonicalize = (val: unknown): unknown => {
      if (Array.isArray(val)) return val.map(canonicalize);
      if (val && typeof val === 'object') {
        const sorted: Record<string, unknown> = {};
        for (const k of Object.keys(val as Record<string, unknown>).sort()) {
          const v = (val as Record<string, unknown>)[k];
          if (v !== undefined) sorted[k] = canonicalize(v);
        }
        return sorted;
      }
      return val;
    };

    const rawCandidate = rawPayloadString || JSON.stringify(dto);
    const canonicalCandidate = JSON.stringify(canonicalize(dto));
    const sigOk =
      verifyHmacSignature(hmacSecret, `${headers.timestamp}.${rawCandidate}`, providedSig) ||
      verifyHmacSignature(hmacSecret, `${headers.timestamp}.${canonicalCandidate}`, providedSig);
    if (!sigOk) {
      throw new UnauthorizedException('Assinatura HMAC de entrada inválida.');
    }

    // 3. Idempotency check by (organizationId, sourceSystem, externalEventId)
    const existing = await this.prisma.integrationInboundEvent.findUnique({
      where: {
        organizationId_sourceSystem_externalEventId: {
          organizationId: auth.organizationId,
          sourceSystem: dto.sourceSystem.trim(),
          externalEventId: dto.externalEventId.trim(),
        },
      },
    });
    if (existing) {
      return {
        id: existing.id,
        idempotentDuplicate: true,
        status: 'DUPLICATE',
        originalStatus: existing.status,
      };
    }

    const sanitizedPayload = redactSensitiveKeys(dto.payload) as Prisma.InputJsonValue;
    const saved = await this.prisma.$transaction(async (tx) => {
      const inbound = await tx.integrationInboundEvent.create({
        data: {
          organizationId: auth.organizationId,
          appId: auth.appId,
          sourceSystem: dto.sourceSystem.trim(),
          externalEventId: dto.externalEventId.trim(),
          eventType: dto.eventType.trim(),
          correlationId: dto.correlationId || auth.correlationId,
          signatureVerified: true,
          timestampHeader: new Date(tsMs),
          payloadJson: sanitizedPayload,
          status: 'PROCESSED',
          resultJson: { accepted: true, organizationId: auth.organizationId } as Prisma.InputJsonValue,
          processedAt: new Date(),
        },
      });

      await this.outbox.enqueue({
        organizationId: auth.organizationId,
        eventType: EVENT_TYPES.INTEGRATION_INBOUND_RECEIVED,
        aggregateType: 'IntegrationInboundEvent',
        aggregateId: inbound.id,
        payload: {
          inboundEventId: inbound.id,
          sourceSystem: inbound.sourceSystem,
          externalEventId: inbound.externalEventId,
          eventType: inbound.eventType,
        },
        idempotencyKey: `inbound-received:${inbound.id}`,
        tx,
      });

      return inbound;
    });

    return {
      id: saved.id,
      idempotentDuplicate: false,
      status: saved.status,
      processedAt: saved.processedAt,
    };
  }

  async listInboundEvents(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.IntegrationInboundEventWhereInput = {
      organizationId: ctx.organizationId,
    };
    const [items, total] = await Promise.all([
      this.prisma.integrationInboundEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { app: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.integrationInboundEvent.count({ where }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }
}
