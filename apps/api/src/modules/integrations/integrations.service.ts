import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EVENT_TYPES, INTEGRATION_SCOPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CreateConnectorDto,
  CreateCredentialDto,
  CreateIntegrationAppDto,
  ListApiLogsQueryDto,
  OAuthTokenRequestDto,
  RotateCredentialDto,
  UpdateAppStatusDto,
  UpdateCredentialStatusDto,
  UpdateIntegrationAppDto,
} from './dto/integrations.dto';
import {
  INTEGRATION_EVENT_CATALOG,
  validateCatalogCompatibility,
} from './event-catalog';
import {
  IntegrationJwtPayload,
  resolveIntegrationTokenSecret,
} from './integration-auth.guard';
import { IntegrationRateLimitService } from './integration-rate-limit.service';
import { EntitlementService } from '../control-plane/entitlement.service';
import {
  encryptIntegrationSecret,
  extractPrefix,
  generateClientId,
  generateClientSecret,
  generateWebhookSecret,
  hashClientSecret,
  verifyClientSecret,
} from './integration-crypto.util';

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly rateLimit: IntegrationRateLimitService,
    private readonly entitlements: EntitlementService,
  ) {}

  async getDashboard(ctx: AuthContext) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      totalApps,
      activeApps,
      activeCredentials,
      activeWebhooks,
      suspendedWebhooks,
      deliveries24h,
      deliveriesSucceeded24h,
      deliveriesFailed24h,
      dlqCount,
      apiRequests24h,
      connectorsCount,
      inboundProcessed24h,
      recentDeliveries,
    ] = await Promise.all([
      this.prisma.integrationApp.count({ where: { organizationId: ctx.organizationId } }),
      this.prisma.integrationApp.count({
        where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      }),
      this.prisma.integrationCredential.count({
        where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      }),
      this.prisma.integrationWebhookEndpoint.count({
        where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      }),
      this.prisma.integrationWebhookEndpoint.count({
        where: { organizationId: ctx.organizationId, status: 'SUSPENDED' },
      }),
      this.prisma.integrationWebhookDelivery.count({
        where: { organizationId: ctx.organizationId, createdAt: { gte: since24h } },
      }),
      this.prisma.integrationWebhookDelivery.count({
        where: {
          organizationId: ctx.organizationId,
          status: 'SUCCEEDED',
          createdAt: { gte: since24h },
        },
      }),
      this.prisma.integrationWebhookDelivery.count({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['RETRY_SCHEDULED', 'DEAD_LETTER'] },
          createdAt: { gte: since24h },
        },
      }),
      this.prisma.integrationWebhookDelivery.count({
        where: { organizationId: ctx.organizationId, status: 'DEAD_LETTER' },
      }),
      this.prisma.integrationApiRequestLog.count({
        where: { organizationId: ctx.organizationId, createdAt: { gte: since24h } },
      }),
      this.prisma.integrationConnector.count({ where: { organizationId: ctx.organizationId } }),
      this.prisma.integrationInboundEvent.count({
        where: { organizationId: ctx.organizationId, createdAt: { gte: since24h } },
      }),
      this.prisma.integrationWebhookDelivery.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: [{ createdAt: 'desc' }],
        take: 8,
        include: {
          endpoint: { select: { id: true, name: true, url: true, status: true } },
        },
      }),
    ]);

    const settledBase = deliveriesSucceeded24h + deliveriesFailed24h;
    const successRatePct =
      settledBase > 0 ? Math.round((deliveriesSucceeded24h / settledBase) * 1000) / 10 : 100;

    return {
      kpis: {
        totalApps,
        activeApps,
        activeCredentials,
        activeWebhooks,
        suspendedWebhooks,
        deliveries24h,
        deliveriesSucceeded24h,
        deliveriesFailed24h,
        dlqCount,
        apiRequests24h,
        connectorsCount,
        inboundProcessed24h,
        successRatePct,
      },
      catalogStats: validateCatalogCompatibility(),
      recentDeliveries,
    };
  }

  getCatalog() {
    return {
      events: INTEGRATION_EVENT_CATALOG,
      scopes: [...INTEGRATION_SCOPES],
      compatibility: validateCatalogCompatibility(),
    };
  }

  async listApps(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.IntegrationAppWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.integrationApp.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          _count: { select: { credentials: true, webhooks: true } },
        },
      }),
      this.prisma.integrationApp.count({ where }),
    ]);
    return {
      data: items.map((item) => ({
        ...item,
        metadataJson: {
          inboundSecretPrefix:
            typeof item.metadataJson === 'object' &&
            item.metadataJson &&
            'inboundSecretPrefix' in item.metadataJson
              ? (item.metadataJson as Record<string, unknown>).inboundSecretPrefix
              : null,
        },
      })),
      meta: buildPagination(page, pageSize, total),
    };
  }

  private resolveMasterKey(): string {
    const dedicated =
      this.config.get<string>('integrations.encryptionKey') ||
      process.env.INTEGRATION_ENCRYPTION_KEY?.trim() ||
      '';
    if (dedicated && dedicated.length >= 32) return dedicated;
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

  async createApp(ctx: AuthContext, dto: CreateIntegrationAppDto, requestId?: string) {
    await this.entitlements.assertResourceLimit(ctx.organizationId, 'integrationApps');
    const existing = await this.prisma.integrationApp.findUnique({
      where: { organizationId_slug: { organizationId: ctx.organizationId, slug: dto.slug } },
    });
    if (existing) {
      throw new ConflictException(`Aplicação com slug "${dto.slug}" já existe nesta organização.`);
    }

    const inboundSigningSecret = generateWebhookSecret();
    const inboundCiphertext = encryptIntegrationSecret(
      inboundSigningSecret,
      this.resolveMasterKey(),
    );

    const app = await this.prisma.$transaction(async (tx) => {
      const created = await tx.integrationApp.create({
        data: {
          organizationId: ctx.organizationId,
          name: dto.name.trim(),
          slug: dto.slug.trim(),
          description: dto.description?.trim() || null,
          clientType: dto.clientType ?? 'SERVER_TO_SERVER',
          rateLimitPerMinute: dto.rateLimitPerMinute ?? 120,
          allowedScopes: Array.from(new Set(dto.allowedScopes)),
          metadataJson: {
            inboundSecretCiphertext: inboundCiphertext,
            inboundSecretPrefix: extractPrefix(inboundSigningSecret),
          } as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INTEGRATION_APP_CREATED,
        aggregateType: 'IntegrationApp',
        aggregateId: created.id,
        payload: { appId: created.id, name: created.name, slug: created.slug },
        idempotencyKey: `integration-app-created:${created.id}`,
        tx,
      });

      return created;
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_APP_CREATE',
      resourceType: 'integration_apps',
      resourceId: app.id,
      requestId,
      changes: { after: { id: app.id, slug: app.slug, allowedScopes: app.allowedScopes } },
    });

    return {
      ...app,
      metadataJson: { inboundSecretPrefix: extractPrefix(inboundSigningSecret) },
      inboundSigningSecret,
    };
  }

  async updateApp(ctx: AuthContext, id: string, dto: UpdateIntegrationAppDto, requestId?: string) {
    const app = await this.prisma.integrationApp.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!app) throw new NotFoundException('Aplicação de integração não encontrada.');

    const updated = await this.prisma.integrationApp.update({
      where: { id: app.id },
      data: {
        name: dto.name?.trim() ?? app.name,
        description: dto.description !== undefined ? dto.description?.trim() || null : app.description,
        rateLimitPerMinute: dto.rateLimitPerMinute ?? app.rateLimitPerMinute,
        allowedScopes: dto.allowedScopes ? Array.from(new Set(dto.allowedScopes)) : app.allowedScopes,
      },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_APP_UPDATE',
      resourceType: 'integration_apps',
      resourceId: app.id,
      requestId,
      changes: {
        before: { rateLimitPerMinute: app.rateLimitPerMinute, allowedScopes: app.allowedScopes },
        after: { rateLimitPerMinute: updated.rateLimitPerMinute, allowedScopes: updated.allowedScopes },
      },
    });

    return updated;
  }

  async updateAppStatus(ctx: AuthContext, id: string, dto: UpdateAppStatusDto, requestId?: string) {
    const app = await this.prisma.integrationApp.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!app) throw new NotFoundException('Aplicação de integração não encontrada.');

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.integrationApp.update({
        where: { id: app.id },
        data: { status: dto.status },
      });
      if (dto.status === 'REVOKED') {
        await tx.integrationCredential.updateMany({
          where: { appId: app.id, status: { in: ['ACTIVE', 'SUSPENDED'] } },
          data: {
            status: 'REVOKED',
            revokedAt: new Date(),
            revokedReason: dto.reason || 'Aplicação revogada',
          },
        });
      }
      return saved;
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_APP_STATUS',
      resourceType: 'integration_apps',
      resourceId: app.id,
      requestId,
      changes: { before: { status: app.status }, after: { status: updated.status, reason: dto.reason } },
    });

    return updated;
  }

  async listCredentials(ctx: AuthContext, appId: string) {
    const app = await this.prisma.integrationApp.findFirst({
      where: { id: appId, organizationId: ctx.organizationId },
    });
    if (!app) throw new NotFoundException('Aplicação de integração não encontrada.');

    return this.prisma.integrationCredential.findMany({
      where: { organizationId: ctx.organizationId, appId: app.id },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        organizationId: true,
        appId: true,
        label: true,
        clientId: true,
        secretPrefix: true,
        scopes: true,
        status: true,
        expiresAt: true,
        lastUsedAt: true,
        rotatedFromId: true,
        revokedAt: true,
        revokedReason: true,
        createdAt: true,
      },
    });
  }

  async createCredential(
    ctx: AuthContext,
    appId: string,
    dto: CreateCredentialDto,
    requestId?: string,
  ) {
    const app = await this.prisma.integrationApp.findFirst({
      where: { id: appId, organizationId: ctx.organizationId },
    });
    if (!app) throw new NotFoundException('Aplicação de integração não encontrada.');
    if (app.status !== 'ACTIVE') {
      throw new BadRequestException('Não é possível emitir credencial para aplicação inativa.');
    }

    const requestedScopes = dto.scopes?.length ? dto.scopes : app.allowedScopes;
    const invalidScopes = requestedScopes.filter((s) => !app.allowedScopes.includes(s));
    if (invalidScopes.length > 0) {
      throw new BadRequestException(
        `Escopos não autorizados para a aplicação: ${invalidScopes.join(', ')}`,
      );
    }

    const clientId = generateClientId();
    const rawSecret = generateClientSecret();
    const expiresAt = dto.expiresInDays
      ? new Date(Date.now() + dto.expiresInDays * 86_400_000)
      : null;

    const credential = await this.prisma.integrationCredential.create({
      data: {
        organizationId: ctx.organizationId,
        appId: app.id,
        label: dto.label.trim(),
        clientId,
        secretHash: hashClientSecret(rawSecret),
        secretPrefix: extractPrefix(rawSecret),
        scopes: Array.from(new Set(requestedScopes)),
        expiresAt,
        createdById: ctx.userId,
      },
      select: {
        id: true,
        appId: true,
        label: true,
        clientId: true,
        secretPrefix: true,
        scopes: true,
        status: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_CREDENTIAL_CREATE',
      resourceType: 'integration_credentials',
      resourceId: credential.id,
      requestId,
      changes: { after: { appId: app.id, clientId, scopes: credential.scopes } },
    });

    // Secret is displayed ONCE and never persisted in plaintext
    return {
      credential,
      clientSecret: rawSecret,
      notice: 'Armazene o clientSecret agora. Por segurança, ele não poderá ser exibido novamente.',
    };
  }

  async rotateCredential(
    ctx: AuthContext,
    credentialId: string,
    dto: RotateCredentialDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.integrationCredential.findFirst({
      where: { id: credentialId, organizationId: ctx.organizationId },
      include: { app: true },
    });
    if (!existing) throw new NotFoundException('Credencial não encontrada.');
    if (existing.status === 'REVOKED') {
      throw new BadRequestException('Credencial já revogada não pode ser rotacionada.');
    }

    const clientId = generateClientId();
    const rawSecret = generateClientSecret();
    const revokePrevious = dto.revokePrevious ?? true;

    const created = await this.prisma.$transaction(async (tx) => {
      const next = await tx.integrationCredential.create({
        data: {
          organizationId: ctx.organizationId,
          appId: existing.appId,
          label: dto.label?.trim() || `${existing.label} (Rotacionada)`,
          clientId,
          secretHash: hashClientSecret(rawSecret),
          secretPrefix: extractPrefix(rawSecret),
          scopes: existing.scopes,
          expiresAt: existing.expiresAt,
          rotatedFromId: existing.id,
          createdById: ctx.userId,
        },
        select: {
          id: true,
          appId: true,
          label: true,
          clientId: true,
          secretPrefix: true,
          scopes: true,
          status: true,
          expiresAt: true,
          rotatedFromId: true,
          createdAt: true,
        },
      });

      if (revokePrevious) {
        await tx.integrationCredential.update({
          where: { id: existing.id },
          data: {
            status: 'REVOKED',
            revokedAt: new Date(),
            revokedReason: 'Rotacionada para nova credencial',
          },
        });
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INTEGRATION_CREDENTIAL_ROTATED,
        aggregateType: 'IntegrationCredential',
        aggregateId: next.id,
        payload: {
          appId: existing.appId,
          previousCredentialId: existing.id,
          newCredentialId: next.id,
        },
        idempotencyKey: `integration-cred-rotated:${next.id}`,
        tx,
      });

      return next;
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_CREDENTIAL_ROTATE',
      resourceType: 'integration_credentials',
      resourceId: created.id,
      requestId,
      changes: {
        before: { previousId: existing.id, revokePrevious },
        after: { newId: created.id, clientId: created.clientId },
      },
    });

    return {
      credential: created,
      clientSecret: rawSecret,
      previousRevoked: revokePrevious,
    };
  }

  async updateCredentialStatus(
    ctx: AuthContext,
    credentialId: string,
    dto: UpdateCredentialStatusDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.integrationCredential.findFirst({
      where: { id: credentialId, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Credencial não encontrada.');
    if (existing.status === 'REVOKED' && dto.status !== 'REVOKED') {
      throw new BadRequestException('Credencial revogada não pode ser reativada; gere uma nova.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.integrationCredential.update({
        where: { id: existing.id },
        data: {
          status: dto.status,
          revokedAt: dto.status === 'REVOKED' ? new Date() : existing.revokedAt,
          revokedReason:
            dto.status === 'REVOKED' ? dto.reason || 'Revogação administrativa' : existing.revokedReason,
        },
        select: {
          id: true,
          appId: true,
          label: true,
          clientId: true,
          secretPrefix: true,
          status: true,
          revokedAt: true,
        },
      });

      if (dto.status === 'REVOKED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.INTEGRATION_CREDENTIAL_REVOKED,
          aggregateType: 'IntegrationCredential',
          aggregateId: saved.id,
          payload: { credentialId: saved.id, appId: saved.appId },
          idempotencyKey: `integration-cred-revoked:${saved.id}`,
          tx,
        });
      }

      return saved;
    });

    await this.audit.record({
      ctx,
      action: `INTEGRATION_CREDENTIAL_${dto.status}`,
      resourceType: 'integration_credentials',
      resourceId: updated.id,
      requestId,
      changes: {
        before: { status: existing.status },
        after: { status: updated.status, reason: dto.reason },
      },
    });

    return updated;
  }

  async issueOAuthToken(dto: OAuthTokenRequestDto) {
    if (dto.grant_type !== 'client_credentials') {
      throw new BadRequestException('grant_type não suportado. Utilize client_credentials.');
    }

    const cleanClientId = dto.client_id.trim();
    const tokenLimit = await this.rateLimit.consumeTokenEndpoint(cleanClientId, 60);
    if (!tokenLimit.allowed) {
      throw new HttpException(
        'Muitas solicitações de token para este client_id. Aguarde a janela deslizante.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const credential = await this.prisma.integrationCredential.findUnique({
      where: { clientId: cleanClientId },
      include: { app: true },
    });

    if (
      !credential ||
      !verifyClientSecret(dto.client_secret, credential.secretHash) ||
      credential.status !== 'ACTIVE' ||
      (credential.expiresAt && credential.expiresAt < new Date()) ||
      credential.app.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Credenciais de cliente OAuth inválidas, expiradas ou revogadas.');
    }

    const permittedScopes = credential.scopes.filter((s) =>
      credential.app.allowedScopes.includes(s),
    );
    const requestedScopes = dto.scope
      ? dto.scope
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : permittedScopes;

    const unauthorizedScopes = requestedScopes.filter((s) => !permittedScopes.includes(s));
    if (unauthorizedScopes.length > 0) {
      throw new BadRequestException(
        `Escopos solicitados fora das permissões da credencial: ${unauthorizedScopes.join(', ')}`,
      );
    }

    const ttlSeconds = this.config.get<number>('integrations.tokenTtlSeconds') || 900;
    const payload: IntegrationJwtPayload = {
      sub: credential.appId,
      org: credential.organizationId,
      app: credential.app.slug,
      cred: credential.id,
      scopes: requestedScopes,
      typ: 'integration_access',
      aud: 'core-integrations-api',
    };

    const accessToken = await this.jwt.signAsync(payload, {
      secret: resolveIntegrationTokenSecret(this.config),
      expiresIn: ttlSeconds,
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ttlSeconds,
      scope: requestedScopes.join(' '),
      organization_id: credential.organizationId,
    };
  }

  async listApiLogs(ctx: AuthContext, query: ListApiLogsQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.IntegrationApiRequestLogWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.appId ? { appId: query.appId } : {}),
      ...(query.statusCode ? { statusCode: query.statusCode } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.integrationApiRequestLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          app: { select: { id: true, name: true, slug: true } },
          credential: { select: { id: true, clientId: true, label: true } },
        },
      }),
      this.prisma.integrationApiRequestLog.count({ where }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  async listConnectors(ctx: AuthContext) {
    return this.prisma.integrationConnector.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ createdAt: 'desc' }],
      include: { app: { select: { id: true, name: true, slug: true } } },
    });
  }

  async createConnector(ctx: AuthContext, dto: CreateConnectorDto, requestId?: string) {
    if (dto.appId) {
      const app = await this.prisma.integrationApp.findFirst({
        where: { id: dto.appId, organizationId: ctx.organizationId },
      });
      if (!app) throw new NotFoundException('Aplicação vinculada não encontrada nesta organização.');
    }

    const existing = await this.prisma.integrationConnector.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code: dto.code } },
    });
    if (existing) {
      throw new ConflictException(`Conector "${dto.code}" já existe nesta organização.`);
    }

    const isDemonstrable = dto.providerCode === 'INTERNAL_LOOPBACK_ECHO';
    const connector = await this.prisma.integrationConnector.create({
      data: {
        organizationId: ctx.organizationId,
        appId: dto.appId || null,
        name: dto.name.trim(),
        code: dto.code.trim(),
        connectorType: dto.connectorType,
        providerCode: dto.providerCode.trim(),
        direction: dto.direction || 'BIDIRECTIONAL',
        status: isDemonstrable ? 'ACTIVE' : 'CONFIGURED',
        isDemonstrable,
        capabilitiesJson: isDemonstrable
          ? ['outbox.loopback', 'webhook.echo', 'inbound.idempotency']
          : ['adapter.foundation.only'],
        configJson: (dto.configJson ?? {}) as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_CONNECTOR_CREATE',
      resourceType: 'integration_connectors',
      resourceId: connector.id,
      requestId,
      changes: { after: { code: connector.code, type: connector.connectorType, isDemonstrable } },
    });

    return connector;
  }

  async provisionDemoLoopbackConnector(ctx: AuthContext, requestId?: string) {
    const code = 'CORE_LOOPBACK_DEMO';
    const existing = await this.prisma.integrationConnector.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code } },
    });
    if (existing) return existing;

    return this.createConnector(
      ctx,
      {
        name: 'Conector Loopback Demonstrativo (CORE Internal)',
        code,
        connectorType: 'ERP',
        providerCode: 'INTERNAL_LOOPBACK_ECHO',
        direction: 'BIDIRECTIONAL',
        configJson: {
          mode: 'INTERNAL_SANDBOX_ECHO',
          note: 'Conector demonstrativo interno sem dependência de SaaS externo.',
        },
      },
      requestId,
    );
  }

  async runConnector(ctx: AuthContext, id: string, requestId?: string) {
    const connector = await this.prisma.integrationConnector.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!connector) throw new NotFoundException('Conector não encontrado.');

    if (!connector.isDemonstrable) {
      throw new BadRequestException(
        `Conector "${connector.code}" (${connector.providerCode}) é uma fundação de contrato pronta para adaptador externo; ainda não possui credenciais de provedor real configuradas.`,
      );
    }

    const executedAt = new Date();
    const summary = {
      executedAt: executedAt.toISOString(),
      providerCode: connector.providerCode,
      mode: 'INTERNAL_LOOPBACK',
      outboxEmitted: true,
      result: 'OK',
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.integrationConnector.update({
        where: { id: connector.id },
        data: {
          status: 'ACTIVE',
          lastSyncedAt: executedAt,
          lastRunStatus: 'SUCCEEDED',
          lastRunSummaryJson: summary as Prisma.InputJsonValue,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INTEGRATION_CONNECTOR_RUN_COMPLETED,
        aggregateType: 'IntegrationConnector',
        aggregateId: connector.id,
        payload: {
          connectorId: connector.id,
          code: connector.code,
          connectorType: connector.connectorType,
          status: 'SUCCEEDED',
        },
        idempotencyKey: `connector-run:${connector.id}:${executedAt.getTime()}`,
        tx,
      });

      return saved;
    });

    await this.audit.record({
      ctx,
      action: 'INTEGRATION_CONNECTOR_RUN',
      resourceType: 'integration_connectors',
      resourceId: connector.id,
      requestId,
      changes: { after: summary },
    });

    return updated;
  }
}
