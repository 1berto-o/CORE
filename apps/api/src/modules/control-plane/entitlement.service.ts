import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LicenseValidationOutcomeCode,
  PlanLimitsConfig,
  SignedLicenseEnvelope,
  SubscriptionStatusCode,
  TenantEntitlementEvaluation,
} from '@core/contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { verifyLicenseEnvelope } from './license-crypto.util';

export type LimitResourceKey = 'users' | 'companies' | 'branches' | 'integrationApps';

interface CachedEntitlementSnapshot {
  expiresAtMs: number;
  globalModuleStatuses: Record<string, 'ACTIVE' | 'DEPRECATED' | 'DISABLED'>;
  subscription: {
    id: string;
    status: SubscriptionStatusCode;
    deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
    planCode: string;
    startsAt: Date;
    endsAt: Date | null;
    trialEndsAt: Date | null;
    limits: PlanLimitsConfig;
    enabledModules: Set<string>;
  } | null;
  latestLicense: {
    id: string;
    licenseNumber: string;
    status: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'REVOKED';
    deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
    envelope: SignedLicenseEnvelope;
    revoked: boolean;
  } | null;
}

@Injectable()
export class EntitlementService {
  private readonly logger = new Logger(EntitlementService.name);
  private readonly cache = new Map<string, CachedEntitlementSnapshot>();
  private globalCatalogCache: {
    expiresAtMs: number;
    statuses: Record<string, 'ACTIVE' | 'DEPRECATED' | 'DISABLED'>;
  } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  getSigningConfig(): { currentSecret: string; previousSecret?: string; keyId: string } {
    const configured = this.config.get<string>('controlPlane.licenseSecret') || '';
    const previous = this.config.get<string>('controlPlane.licensePreviousSecret') || undefined;
    const keyId = this.config.get<string>('controlPlane.licenseKeyId') || 'cp-key-v1';
    const nodeEnv = this.config.get<string>('app.nodeEnv') || 'development';

    if (configured.length >= 16) {
      return { currentSecret: configured, previousSecret: previous, keyId };
    }
    if (nodeEnv === 'production') {
      throw new Error('CONTROL_PLANE_LICENSE_SECRET must be configured in production');
    }
    // Non-production deterministic fallback derived from local JWT secret so dev/test runs smoothly without hardcoded production keys
    const fallbackSeed =
      this.config.get<string>('auth.accessSecret') || 'local-dev-ephemeral-control-plane-key-material';
    return {
      currentSecret: `dev-cp-${fallbackSeed}`.slice(0, 64),
      previousSecret: previous,
      keyId,
    };
  }

  invalidateOrganization(organizationId: string) {
    this.cache.delete(organizationId);
  }

  invalidateAll() {
    this.cache.clear();
    this.globalCatalogCache = null;
  }

  private getTtlMs(): number {
    const seconds = this.config.get<number>('controlPlane.entitlementCacheTtlSeconds') ?? 60;
    return Math.max(5, seconds) * 1000;
  }

  private async getGlobalModuleStatuses(): Promise<
    Record<string, 'ACTIVE' | 'DEPRECATED' | 'DISABLED'>
  > {
    const now = Date.now();
    if (this.globalCatalogCache && this.globalCatalogCache.expiresAtMs > now) {
      return this.globalCatalogCache.statuses;
    }
    const rows = await this.prisma.platformModule.findMany({
      select: { code: true, status: true },
    });
    const statuses: Record<string, 'ACTIVE' | 'DEPRECATED' | 'DISABLED'> = {};
    for (const r of rows) {
      statuses[r.code] = r.status;
    }
    this.globalCatalogCache = { expiresAtMs: now + this.getTtlMs(), statuses };
    return statuses;
  }

  async getOrganizationSnapshot(organizationId: string): Promise<CachedEntitlementSnapshot> {
    const now = Date.now();
    const existing = this.cache.get(organizationId);
    if (existing && existing.expiresAtMs > now) {
      return existing;
    }

    const [globalModuleStatuses, subscription, license] = await Promise.all([
      this.getGlobalModuleStatuses(),
      this.prisma.tenantSubscription.findFirst({
        where: { organizationId },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        include: {
          plan: true,
          modules: { include: { module: { select: { code: true } } } },
        },
      }),
      this.prisma.platformLicenseToken.findFirst({
        where: { organizationId },
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    const parsedLimits = (raw: unknown): PlanLimitsConfig => {
      if (!raw || typeof raw !== 'object') return {};
      return raw as PlanLimitsConfig;
    };

    const enabledModules = new Set<string>();
    if (subscription) {
      for (const sm of subscription.modules) {
        if (sm.enabled) {
          enabledModules.add(sm.module.code);
        }
      }
    }

    const snapshot: CachedEntitlementSnapshot = {
      expiresAtMs: now + this.getTtlMs(),
      globalModuleStatuses,
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            deploymentMode: subscription.deploymentMode,
            planCode: subscription.plan.code,
            startsAt: subscription.startsAt,
            endsAt: subscription.endsAt,
            trialEndsAt: subscription.trialEndsAt,
            limits: {
              ...parsedLimits(subscription.plan.limitsJson),
              ...parsedLimits(subscription.limitsOverrideJson),
            },
            enabledModules,
          }
        : null,
      latestLicense: license
        ? {
            id: license.id,
            licenseNumber: license.licenseNumber,
            status: license.status,
            deploymentMode: license.deploymentMode,
            envelope: {
              keyId: license.keyId,
              algorithm: 'HMAC-SHA256',
              payload: license.payloadJson as unknown as SignedLicenseEnvelope['payload'],
              payloadHash: license.payloadHash,
              signature: license.signature,
            },
            revoked: license.status === 'REVOKED' || Boolean(license.revokedAt),
          }
        : null,
    };

    this.cache.set(organizationId, snapshot);
    return snapshot;
  }

  async evaluateModuleAccess(
    organizationId: string,
    moduleCode: string,
    options?: { httpMethod?: string; now?: Date },
  ): Promise<TenantEntitlementEvaluation> {
    if (moduleCode === 'CORE_ADMIN') {
      return {
        organizationId,
        moduleCode,
        allowed: true,
        source: 'CORE_MODULE',
        subscriptionStatus: 'ACTIVE',
        inGracePeriod: false,
      };
    }

    const now = options?.now ?? new Date();
    const snapshot = await this.getOrganizationSnapshot(organizationId);
    const globalStatus = snapshot.globalModuleStatuses[moduleCode];

    if (globalStatus === 'DISABLED') {
      return {
        organizationId,
        moduleCode,
        allowed: false,
        source: 'DENIED',
        subscriptionStatus: snapshot.subscription?.status ?? 'NONE',
        inGracePeriod: false,
        reason: `Módulo ${moduleCode} está desativado globalmente no catálogo da plataforma.`,
      };
    }

    const deploymentMode =
      this.config.get<'SAAS' | 'ENTERPRISE_DEDICATED'>('controlPlane.deploymentMode') || 'SAAS';

    // Enterprise Dedicated mode or organization with issued Enterprise local license when central subscription isn't active
    if (
      snapshot.latestLicense &&
      (deploymentMode === 'ENTERPRISE_DEDICATED' ||
        snapshot.latestLicense.deploymentMode === 'ENTERPRISE_DEDICATED' ||
        !snapshot.subscription)
    ) {
      const secrets = this.getSigningConfig();
      const verification = verifyLicenseEnvelope(snapshot.latestLicense.envelope, secrets, {
        now,
        revoked: snapshot.latestLicense.revoked,
        expectedOrganizationId: organizationId,
      });

      const licenseModules = new Set(snapshot.latestLicense.envelope.payload?.modules ?? []);

      if (verification.outcome === 'TAMPERED' || verification.outcome === 'REVOKED') {
        return {
          organizationId,
          moduleCode,
          allowed: false,
          source: 'DENIED',
          subscriptionStatus: snapshot.subscription?.status ?? 'NONE',
          licenseOutcome: verification.outcome,
          inGracePeriod: false,
          reason: verification.reason,
        };
      }

      if (verification.outcome === 'VALID') {
        const included = licenseModules.has(moduleCode);
        return {
          organizationId,
          moduleCode,
          allowed: included,
          source: included ? 'ENTERPRISE_LOCAL_LICENSE' : 'DENIED',
          subscriptionStatus: snapshot.subscription?.status ?? 'ACTIVE',
          licenseOutcome: 'VALID',
          inGracePeriod: false,
          reason: included
            ? undefined
            : `Módulo ${moduleCode} não está contemplado na licença Enterprise vigente.`,
        };
      }

      if (verification.outcome === 'GRACE_PERIOD') {
        const included = licenseModules.has(moduleCode);
        if (!included) {
          return {
            organizationId,
            moduleCode,
            allowed: false,
            source: 'DENIED',
            subscriptionStatus: snapshot.subscription?.status ?? 'EXPIRED',
            licenseOutcome: 'GRACE_PERIOD',
            inGracePeriod: true,
            reason: `Módulo ${moduleCode} não habilitado na licença local.`,
          };
        }
        // Grace period policy: avoid abrupt disruption of essential operations during temporary offline/renewal window
        return {
          organizationId,
          moduleCode,
          allowed: true,
          source: 'ENTERPRISE_LOCAL_LICENSE',
          subscriptionStatus: snapshot.subscription?.status ?? 'ACTIVE',
          licenseOutcome: 'GRACE_PERIOD',
          inGracePeriod: true,
          reason: verification.reason,
        };
      }

      if (verification.outcome === 'EXPIRED') {
        const isReadOnly = !options?.httpMethod || options.httpMethod === 'GET' || options.httpMethod === 'HEAD';
        if (isReadOnly && licenseModules.has(moduleCode)) {
          // Never abruptly lock read access to customer's own historical data even when license expires
          return {
            organizationId,
            moduleCode,
            allowed: true,
            source: 'ENTERPRISE_LOCAL_LICENSE',
            subscriptionStatus: snapshot.subscription?.status ?? 'EXPIRED',
            licenseOutcome: 'EXPIRED',
            inGracePeriod: false,
            reason: 'Licença expirada: apenas consulta preservada para proteção aos dados do cliente.',
          };
        }
        return {
          organizationId,
          moduleCode,
          allowed: false,
          source: 'DENIED',
          subscriptionStatus: snapshot.subscription?.status ?? 'EXPIRED',
          licenseOutcome: 'EXPIRED',
          inGracePeriod: false,
          reason: verification.reason,
        };
      }
    }

    const sub = snapshot.subscription;
    if (!sub) {
      const legacyFallback =
        this.config.get<boolean>('controlPlane.entitlementLegacyFallback') ?? true;
      if (legacyFallback && deploymentMode !== 'ENTERPRISE_DEDICATED') {
        return {
          organizationId,
          moduleCode,
          allowed: true,
          source: 'TRANSITIONAL_FALLBACK',
          subscriptionStatus: 'NONE',
          inGracePeriod: false,
          reason: 'Modo de transição: organização anterior sem assinatura explícita.',
        };
      }
      return {
        organizationId,
        moduleCode,
        allowed: false,
        source: 'DENIED',
        subscriptionStatus: 'NONE',
        inGracePeriod: false,
        reason: 'Organização sem assinatura ou licença ativa para este módulo.',
      };
    }

    if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED' || sub.status === 'DRAFT') {
      return {
        organizationId,
        moduleCode,
        allowed: false,
        source: 'DENIED',
        subscriptionStatus: sub.status,
        inGracePeriod: false,
        reason: `Assinatura da organização está no estado ${sub.status}.`,
      };
    }

    const effectiveEnd = sub.status === 'TRIAL' ? sub.trialEndsAt ?? sub.endsAt : sub.endsAt;
    if (sub.status === 'EXPIRED' || (effectiveEnd && effectiveEnd.getTime() < now.getTime())) {
      return {
        organizationId,
        moduleCode,
        allowed: false,
        source: 'DENIED',
        subscriptionStatus: 'EXPIRED',
        inGracePeriod: false,
        reason: 'Assinatura expirada para a organização.',
      };
    }

    const allowed = sub.enabledModules.has(moduleCode);
    return {
      organizationId,
      moduleCode,
      allowed,
      source: allowed ? 'SUBSCRIPTION' : 'DENIED',
      subscriptionStatus: sub.status,
      inGracePeriod: false,
      reason: allowed
        ? undefined
        : `Módulo ${moduleCode} não está contratado no plano ${sub.planCode}.`,
    };
  }

  async assertModuleAccess(
    organizationId: string,
    moduleCode: string,
    options?: { httpMethod?: string; now?: Date },
  ): Promise<TenantEntitlementEvaluation> {
    const decision = await this.evaluateModuleAccess(organizationId, moduleCode, options);
    if (!decision.allowed) {
      this.logger.warn(
        `Entitlement denied org=${organizationId} module=${moduleCode} status=${decision.subscriptionStatus} reason=${decision.reason}`,
      );
      throw new ForbiddenException(
        decision.reason || `Entitlement negado para o módulo ${moduleCode}.`,
      );
    }
    return decision;
  }

  async getOrganizationUsageAndLimits(organizationId: string) {
    const [snapshot, usersCount, companiesCount, branchesCount, appsCount] = await Promise.all([
      this.getOrganizationSnapshot(organizationId),
      this.prisma.organizationMembership.count({
        where: { organizationId, status: 'ACTIVE' },
      }),
      this.prisma.company.count({
        where: { organizationId, status: 'ACTIVE', deletedAt: null },
      }),
      this.prisma.branch.count({
        where: { organizationId, status: 'ACTIVE', deletedAt: null },
      }),
      this.prisma.integrationApp.count({
        where: { organizationId, status: 'ACTIVE' },
      }),
    ]);

    const limits =
      snapshot.subscription?.limits ??
      snapshot.latestLicense?.envelope.payload?.limits ??
      ({} as PlanLimitsConfig);

    return {
      limits: {
        maxUsers: limits.maxUsers ?? null,
        maxCompanies: limits.maxCompanies ?? null,
        maxBranches: limits.maxBranches ?? null,
        maxIntegrationApps: limits.maxIntegrationApps ?? null,
      },
      usage: {
        users: usersCount,
        companies: companiesCount,
        branches: branchesCount,
        integrationApps: appsCount,
      },
      subscriptionStatus: snapshot.subscription?.status ?? 'NONE',
      planCode: snapshot.subscription?.planCode ?? null,
    };
  }

  async assertResourceLimit(organizationId: string, resource: LimitResourceKey) {
    const report = await this.getOrganizationUsageAndLimits(organizationId);
    const limitMap: Record<LimitResourceKey, { current: number; max: number | null; label: string }> = {
      users: {
        current: report.usage.users,
        max: report.limits.maxUsers,
        label: 'usuários ativos',
      },
      companies: {
        current: report.usage.companies,
        max: report.limits.maxCompanies,
        label: 'empresas ativas',
      },
      branches: {
        current: report.usage.branches,
        max: report.limits.maxBranches,
        label: 'filiais ativas',
      },
      integrationApps: {
        current: report.usage.integrationApps,
        max: report.limits.maxIntegrationApps,
        label: 'apps de integração ativos',
      },
    };

    const target = limitMap[resource];
    if (typeof target.max === 'number' && target.max >= 0 && target.current >= target.max) {
      throw new ForbiddenException(
        `Limite contratado excedido para ${target.label}: ${target.current}/${target.max}.`,
      );
    }
  }

  async getOrganizationEntitlementSummary(organizationId: string) {
    const snapshot = await this.getOrganizationSnapshot(organizationId);
    const modules = await this.prisma.platformModule.findMany({
      orderBy: [{ sortOrder: 'asc' }],
      select: { code: true, name: true, category: true, isCore: true, status: true },
    });

    const evaluations = await Promise.all(
      modules.map(async (m) => ({
        ...m,
        evaluation: await this.evaluateModuleAccess(organizationId, m.code),
      })),
    );

    const usageAndLimits = await this.getOrganizationUsageAndLimits(organizationId);

    let licenseValidationOutcome: LicenseValidationOutcomeCode | null = null;
    let inGracePeriod = false;
    if (snapshot.latestLicense) {
      const check = verifyLicenseEnvelope(
        snapshot.latestLicense.envelope,
        this.getSigningConfig(),
        {
          revoked: snapshot.latestLicense.revoked,
          expectedOrganizationId: organizationId,
        },
      );
      licenseValidationOutcome = check.outcome;
      inGracePeriod = check.inGracePeriod;
    }

    return {
      organizationId,
      subscription: snapshot.subscription
        ? {
            id: snapshot.subscription.id,
            planCode: snapshot.subscription.planCode,
            status: snapshot.subscription.status,
            deploymentMode: snapshot.subscription.deploymentMode,
            startsAt: snapshot.subscription.startsAt,
            endsAt: snapshot.subscription.endsAt,
            trialEndsAt: snapshot.subscription.trialEndsAt,
          }
        : null,
      latestLicense: snapshot.latestLicense
        ? {
            id: snapshot.latestLicense.id,
            licenseNumber: snapshot.latestLicense.licenseNumber,
            status: snapshot.latestLicense.status,
            deploymentMode: snapshot.latestLicense.deploymentMode,
            outcome: licenseValidationOutcome,
            inGracePeriod,
            expiresAt: snapshot.latestLicense.envelope.payload.expiresAt,
          }
        : null,
      limits: usageAndLimits.limits,
      usage: usageAndLimits.usage,
      entitlements: evaluations.map((e) => ({
        code: e.code,
        name: e.name,
        category: e.category,
        isCore: e.isCore,
        catalogStatus: e.status,
        allowed: e.evaluation.allowed,
        source: e.evaluation.source,
        inGracePeriod: e.evaluation.inGracePeriod,
        reason: e.evaluation.reason ?? null,
      })),
    };
  }
}
