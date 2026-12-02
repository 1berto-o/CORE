import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EVENT_TYPES,
  InstallationStatusCode,
  PlanLimitsConfig,
  SignedLicenseEnvelope,
  SignedLicensePayload,
  SubscriptionStatusCode,
} from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  BillingProviderAdapter,
  ManualContractBillingAdapter,
} from './billing-provider.interface';
import {
  CANONICAL_CORE_MODULES,
  CANONICAL_PLATFORM_PLANS,
} from './control-plane-catalog.definition';
import {
  CreatePlatformPlanDto,
  CreateSubscriptionDto,
  IssueLicenseDto,
  RegisterInstallationDto,
  RevokeLicenseDto,
  SyncInstallationHeartbeatDto,
  TransitionInstallationDto,
  UpdatePlatformModuleDto,
  UpdatePlatformPlanDto,
  UpdateSubscriptionDto,
  VerifyLicenseEnvelopeDto,
} from './dto/control-plane.dto';
import { EntitlementService } from './entitlement.service';
import { signLicensePayload, verifyLicenseEnvelope } from './license-crypto.util';
import {
  ALLOWED_INSTALLATION_TRANSITIONS,
  InfrastructureProvisionerAdapter,
  LocalPlatformProvisionerAdapter,
} from './provisioning-adapter.interface';

@Injectable()
export class ControlPlaneService {
  private readonly billingAdapter: BillingProviderAdapter = new ManualContractBillingAdapter();
  private readonly provisionerAdapter: InfrastructureProvisionerAdapter =
    new LocalPlatformProvisionerAdapter();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly entitlements: EntitlementService,
  ) {}

  async getOverview() {
    const [
      modules,
      plans,
      subscriptionsByStatus,
      licensesByStatus,
      installations,
      recentValidations,
      recentInstallationEvents,
      recentAudits,
      organizationsCount,
    ] = await Promise.all([
      this.prisma.platformModule.findMany({ select: { status: true } }),
      this.prisma.platformPlan.findMany({ select: { status: true } }),
      this.prisma.tenantSubscription.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.platformLicenseToken.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.platformInstallation.findMany({
        select: {
          id: true,
          installationKey: true,
          name: true,
          deploymentMode: true,
          status: true,
          healthStatus: true,
          lastSyncAt: true,
          lastHeartbeatAt: true,
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.platformLicenseValidationLog.findMany({
        take: 10,
        orderBy: { validatedAt: 'desc' },
        include: { organization: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.platformInstallationEvent.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { installation: { select: { id: true, installationKey: true, name: true } } },
      }),
      this.prisma.auditLog.findMany({
        where: { action: { startsWith: 'control_plane.' } },
        take: 15,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.organization.count({ where: { status: 'ACTIVE', deletedAt: null } }),
    ]);

    const subStats: Record<string, number> = {};
    for (const row of subscriptionsByStatus) subStats[row.status] = row._count._all;

    const licStats: Record<string, number> = {};
    for (const row of licensesByStatus) licStats[row.status] = row._count._all;

    const signingConfig = this.entitlements.getSigningConfig();

    return {
      runtime: {
        deploymentMode: this.config.get<string>('controlPlane.deploymentMode') || 'SAAS',
        installationKey:
          this.config.get<string>('controlPlane.installationKey') || 'core-saas-primary',
        coreVersion: this.config.get<string>('controlPlane.coreVersion') || '1.15.0',
        activeSigningKeyId: signingConfig.keyId,
        keyRotationReady: Boolean(signingConfig.previousSecret),
        gracePeriodHoursDefault:
          this.config.get<number>('controlPlane.licenseGracePeriodHours') ?? 72,
      },
      totals: {
        organizations: organizationsCount,
        modulesTotal: modules.length,
        modulesActive: modules.filter((m) => m.status === 'ACTIVE').length,
        modulesDisabled: modules.filter((m) => m.status === 'DISABLED').length,
        plansTotal: plans.length,
        plansActive: plans.filter((p) => p.status === 'ACTIVE').length,
        subscriptionsByStatus: subStats,
        licensesByStatus: licStats,
        installationsTotal: installations.length,
        installationsProvisioned: installations.filter((i) => i.status === 'PROVISIONED').length,
        installationsDegradedOrOffline: installations.filter(
          (i) => i.status === 'DEGRADED' || i.healthStatus === 'OFFLINE' || i.healthStatus === 'DEGRADED',
        ).length,
      },
      installations,
      recentValidations,
      recentInstallationEvents,
      recentAudits,
    };
  }

  async listOrganizationsForControlPlane(query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.OrganizationWhereInput = {
      deletedAt: null,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, orgs] = await this.prisma.$transaction([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          tenantSubscriptions: {
            take: 1,
            orderBy: { updatedAt: 'desc' },
            include: { plan: { select: { code: true, name: true } } },
          },
          _count: {
            select: {
              memberships: true,
              companies: true,
              licenseTokens: true,
              platformInstallations: true,
            },
          },
        },
      }),
    ]);

    return {
      data: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        status: o.status,
        currentSubscription: o.tenantSubscriptions[0] ?? null,
        counts: o._count,
      })),
      meta: buildPagination(page, pageSize, total),
    };
  }

  // =========================================================================
  // Catalog & Module Dependencies
  // =========================================================================

  async listModules() {
    const modules = await this.prisma.platformModule.findMany({
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      include: {
        dependencies: { include: { dependsOnModule: { select: { id: true, code: true, name: true } } } },
        dependents: { include: { module: { select: { id: true, code: true, name: true } } } },
        _count: { select: { planModules: true, subscriptionModules: true, installationModules: true } },
      },
    });
    return modules.map((m) => ({
      ...m,
      features: Array.isArray(m.featuresJson) ? m.featuresJson : [],
      dependencies: m.dependencies.map((d) => ({
        id: d.dependsOnModule.id,
        code: d.dependsOnModule.code,
        name: d.dependsOnModule.name,
        isRequired: d.isRequired,
      })),
      dependents: m.dependents.map((d) => ({
        id: d.module.id,
        code: d.module.code,
        name: d.module.name,
        isRequired: d.isRequired,
      })),
    }));
  }

  async getModule(code: string) {
    const mod = await this.prisma.platformModule.findUnique({
      where: { code },
      include: {
        dependencies: { include: { dependsOnModule: { select: { id: true, code: true, name: true } } } },
        dependents: { include: { module: { select: { id: true, code: true, name: true } } } },
        planModules: {
          where: { included: true },
          include: { plan: { select: { id: true, code: true, name: true, status: true } } },
        },
        history: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: { changedBy: { select: { id: true, email: true, name: true } } },
        },
      },
    });
    if (!mod) throw new NotFoundException(`Platform module ${code} not found`);
    return mod;
  }

  private assertAcyclicDependencies(
    edges: Map<string, string[]>,
    targetCode: string,
    newDeps: string[],
  ) {
    if (newDeps.includes(targetCode)) {
      throw new BadRequestException(`Dependency cycle detected: ${targetCode} cannot depend on itself`);
    }
    const simulated = new Map(edges);
    simulated.set(targetCode, [...new Set(newDeps)]);

    const visiting = new Set<string>();
    const visited = new Set<string>();

    const dfs = (node: string, stack: string[]) => {
      if (visiting.has(node)) {
        const cycleStart = stack.indexOf(node);
        const cyclePath = [...stack.slice(cycleStart), node].join(' -> ');
        throw new BadRequestException(`Dependency cycle detected: ${cyclePath}`);
      }
      if (visited.has(node)) return;
      visiting.add(node);
      for (const dep of simulated.get(node) ?? []) {
        dfs(dep, [...stack, node]);
      }
      visiting.delete(node);
      visited.add(node);
    };

    for (const node of simulated.keys()) {
      dfs(node, []);
    }
  }

  async updateModule(
    ctx: AuthContext,
    code: string,
    dto: UpdatePlatformModuleDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.platformModule.findUnique({
      where: { code },
      include: {
        dependencies: { include: { dependsOnModule: { select: { code: true } } } },
      },
    });
    if (!existing) throw new NotFoundException(`Platform module ${code} not found`);

    if (existing.isCore && dto.status === 'DISABLED') {
      throw new BadRequestException(`Core module ${code} cannot be disabled`);
    }

    const allModules = await this.prisma.platformModule.findMany({
      include: { dependencies: { include: { dependsOnModule: { select: { code: true } } } } },
    });

    if (dto.dependencyCodes !== undefined) {
      const codeToModule = new Map(allModules.map((m) => [m.code, m]));
      for (const depCode of dto.dependencyCodes) {
        if (!codeToModule.has(depCode)) {
          throw new BadRequestException(`Unknown dependency module code: ${depCode}`);
        }
      }
      const edges = new Map<string, string[]>();
      for (const m of allModules) {
        edges.set(
          m.code,
          m.dependencies.map((d) => d.dependsOnModule.code),
        );
      }
      this.assertAcyclicDependencies(edges, code, dto.dependencyCodes);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.platformModule.update({
        where: { id: existing.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.minCoreVersion !== undefined ? { minCoreVersion: dto.minCoreVersion } : {}),
          ...(dto.defaultEnabled !== undefined ? { defaultEnabled: dto.defaultEnabled } : {}),
          ...(dto.features !== undefined ? { featuresJson: dto.features } : {}),
        },
      });

      if (dto.dependencyCodes !== undefined) {
        await tx.platformModuleDependency.deleteMany({ where: { moduleId: existing.id } });
        const depTargets = await tx.platformModule.findMany({
          where: { code: { in: dto.dependencyCodes } },
          select: { id: true },
        });
        if (depTargets.length) {
          await tx.platformModuleDependency.createMany({
            data: depTargets.map((t) => ({
              moduleId: existing.id,
              dependsOnModuleId: t.id,
              isRequired: true,
            })),
          });
        }
      }

      await tx.platformModuleHistory.create({
        data: {
          moduleId: existing.id,
          action: dto.status && dto.status !== existing.status ? `STATUS_${dto.status}` : 'UPDATED',
          previousJson: {
            name: existing.name,
            status: existing.status,
            minCoreVersion: existing.minCoreVersion,
            dependencies: existing.dependencies.map((d) => d.dependsOnModule.code),
          },
          nextJson: {
            name: next.name,
            status: next.status,
            minCoreVersion: next.minCoreVersion,
            dependencies:
              dto.dependencyCodes ?? existing.dependencies.map((d) => d.dependsOnModule.code),
          },
          reason: dto.reason ?? null,
          changedById: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.module.update',
        resourceType: 'platform_module',
        resourceId: existing.id,
        changes: {
          before: { status: existing.status },
          after: { status: next.status, dependencyCodes: dto.dependencyCodes },
        },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CONTROL_PLANE_MODULE_UPDATED,
        aggregateType: 'platform_module',
        aggregateId: existing.id,
        idempotencyKey: `cp.module.updated:${existing.id}:${Date.now()}`,
        payload: { code: existing.code, status: next.status },
        tx,
      });

      return next;
    });

    this.entitlements.invalidateAll();
    return this.getModule(updated.code);
  }

  // =========================================================================
  // Plans & Packages (with Dependency Integrity Verification)
  // =========================================================================

  private async validatePlanModuleIntegrity(moduleCodes: string[]) {
    const requestedSet = new Set(moduleCodes);
    const modules = await this.prisma.platformModule.findMany({
      include: { dependencies: { include: { dependsOnModule: { select: { code: true } } } } },
    });
    const moduleMap = new Map(modules.map((m) => [m.code, m]));

    if (!requestedSet.has('CORE_ADMIN')) {
      throw new BadRequestException('Every platform plan must include CORE_ADMIN');
    }

    for (const code of requestedSet) {
      const mod = moduleMap.get(code);
      if (!mod) throw new BadRequestException(`Unknown module code: ${code}`);
      for (const dep of mod.dependencies) {
        if (dep.isRequired && !requestedSet.has(dep.dependsOnModule.code)) {
          throw new BadRequestException(
            `Package integrity violation: module ${code} requires ${dep.dependsOnModule.code}`,
          );
        }
      }
    }
    return modules.filter((m) => requestedSet.has(m.code));
  }

  async listPlans() {
    const plans = await this.prisma.platformPlan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      include: {
        modules: {
          where: { included: true },
          include: { module: { select: { id: true, code: true, name: true, category: true } } },
        },
        _count: { select: { subscriptions: true } },
      },
    });
    return plans.map((p) => ({
      ...p,
      moduleCodes: p.modules.map((pm) => pm.module.code),
    }));
  }

  async createPlan(ctx: AuthContext, dto: CreatePlatformPlanDto, requestId?: string) {
    const existing = await this.prisma.platformPlan.findUnique({ where: { code: dto.code } });
    if (existing) throw new ConflictException(`Plan ${dto.code} already exists`);

    const includedModules = await this.validatePlanModuleIntegrity(dto.moduleCodes);

    const created = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.platformPlan.create({
        data: {
          code: dto.code.toUpperCase(),
          name: dto.name,
          description: dto.description,
          deploymentMode: dto.deploymentMode,
          trialDays: dto.trialDays ?? 14,
          limitsJson: (dto.limits ?? {}) as Prisma.InputJsonValue,
          modules: {
            create: includedModules.map((m) => ({
              moduleId: m.id,
              included: true,
            })),
          },
        },
        include: { modules: { include: { module: true } } },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.plan.create',
        resourceType: 'platform_plan',
        resourceId: plan.id,
        changes: { after: { code: plan.code, moduleCodes: dto.moduleCodes } },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CONTROL_PLANE_PLAN_UPDATED,
        aggregateType: 'platform_plan',
        aggregateId: plan.id,
        idempotencyKey: `cp.plan.created:${plan.id}`,
        payload: { code: plan.code, action: 'CREATED' },
        tx,
      });

      return plan;
    });

    this.entitlements.invalidateAll();
    return created;
  }

  async updatePlan(
    ctx: AuthContext,
    code: string,
    dto: UpdatePlatformPlanDto,
    requestId?: string,
  ) {
    const plan = await this.prisma.platformPlan.findUnique({ where: { code } });
    if (!plan) throw new NotFoundException(`Plan ${code} not found`);

    const includedModules = dto.moduleCodes
      ? await this.validatePlanModuleIntegrity(dto.moduleCodes)
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.platformPlan.update({
        where: { id: plan.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.deploymentMode !== undefined ? { deploymentMode: dto.deploymentMode } : {}),
          ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
          ...(dto.limits !== undefined ? { limitsJson: dto.limits as Prisma.InputJsonValue } : {}),
        },
      });

      if (includedModules) {
        await tx.platformPlanModule.deleteMany({ where: { planId: plan.id } });
        await tx.platformPlanModule.createMany({
          data: includedModules.map((m) => ({
            planId: plan.id,
            moduleId: m.id,
            included: true,
          })),
        });
      }

      await this.audit.record({
        ctx,
        action: 'control_plane.plan.update',
        resourceType: 'platform_plan',
        resourceId: plan.id,
        changes: { before: { status: plan.status }, after: { status: next.status } },
        requestId,
        tx,
      });

      return next;
    });

    this.entitlements.invalidateAll();
    return updated;
  }

  // =========================================================================
  // Subscriptions & Entitlements
  // =========================================================================

  async listSubscriptions(query: PaginationQueryDto & { organizationId?: string; status?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.TenantSubscriptionWhereInput = {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.status ? { status: query.status as SubscriptionStatusCode } : {}),
      ...(query.search
        ? {
            OR: [
              { organization: { name: { contains: query.search, mode: 'insensitive' } } },
              { organization: { slug: { contains: query.search, mode: 'insensitive' } } },
              { plan: { code: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.tenantSubscription.count({ where }),
      this.prisma.tenantSubscription.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          organization: { select: { id: true, name: true, slug: true, status: true } },
          plan: { select: { id: true, code: true, name: true, limitsJson: true } },
          modules: {
            where: { enabled: true },
            include: { module: { select: { code: true, name: true } } },
          },
          _count: { select: { licenseTokens: true } },
        },
      }),
    ]);

    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getSubscription(id: string) {
    const sub = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: {
        organization: { select: { id: true, name: true, slug: true, status: true } },
        plan: { include: { modules: { include: { module: true } } } },
        modules: { include: { module: true } },
        history: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { actor: { select: { id: true, email: true, name: true } } },
        },
        licenseTokens: {
          orderBy: { issuedAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    const usage = await this.entitlements.getOrganizationUsageAndLimits(sub.organizationId);
    return { ...sub, usage };
  }

  async createSubscription(ctx: AuthContext, dto: CreateSubscriptionDto, requestId?: string) {
    const [org, plan, allModules] = await Promise.all([
      this.prisma.organization.findFirst({ where: { id: dto.organizationId, deletedAt: null } }),
      this.prisma.platformPlan.findUnique({
        where: { code: dto.planCode },
        include: { modules: { where: { included: true }, include: { module: true } } },
      }),
      this.prisma.platformModule.findMany({
        include: { dependencies: { include: { dependsOnModule: { select: { code: true } } } } },
      }),
    ]);
    if (!org) throw new NotFoundException('Organization not found');
    if (!plan) throw new NotFoundException(`Plan ${dto.planCode} not found`);

    const enabledSet = new Set<string>(plan.modules.map((pm) => pm.module.code));
    for (const addCode of dto.additionalModuleCodes ?? []) enabledSet.add(addCode);
    for (const disCode of dto.disabledModuleCodes ?? []) {
      if (disCode !== 'CORE_ADMIN') enabledSet.delete(disCode);
    }
    enabledSet.add('CORE_ADMIN');

    await this.validatePlanModuleIntegrity([...enabledSet]);

    const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
    const status = dto.status ?? 'ACTIVE';
    const trialEndsAt =
      dto.trialEndsAt
        ? new Date(dto.trialEndsAt)
        : status === 'TRIAL'
          ? new Date(startsAt.getTime() + plan.trialDays * 86_400_000)
          : null;
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;

    const moduleByCode = new Map(allModules.map((m) => [m.code, m]));
    const planModuleSet = new Set(plan.modules.map((pm) => pm.module.code));

    const created = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.tenantSubscription.create({
        data: {
          organizationId: org.id,
          planId: plan.id,
          status,
          deploymentMode: dto.deploymentMode ?? plan.deploymentMode,
          startsAt,
          endsAt,
          trialEndsAt,
          autoRenew: dto.autoRenew ?? true,
          billingAdapter: this.billingAdapter.providerCode,
          billingExternalRef: dto.billingExternalRef ?? null,
          limitsOverrideJson: (dto.limitsOverride ?? {}) as Prisma.InputJsonValue,
          notes: dto.notes ?? null,
          createdById: ctx.userId,
          modules: {
            create: [...enabledSet].map((code) => ({
              moduleId: moduleByCode.get(code)!.id,
              enabled: true,
              source: planModuleSet.has(code) ? 'PLAN' : 'ADDON',
            })),
          },
        },
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          plan: true,
          modules: { include: { module: true } },
        },
      });

      await tx.tenantSubscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          organizationId: org.id,
          action: 'CREATED',
          toStatus: sub.status,
          reason: dto.notes ?? 'Assinatura criada pelo Control Plane',
          snapshotJson: {
            planCode: plan.code,
            enabledModules: [...enabledSet],
            limitsOverride: dto.limitsOverride ?? {},
          },
          actorId: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.subscription.create',
        resourceType: 'tenant_subscription',
        resourceId: sub.id,
        changes: { after: { organizationId: org.id, planCode: plan.code, status: sub.status } },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: org.id,
        eventType: EVENT_TYPES.CONTROL_PLANE_SUBSCRIPTION_UPDATED,
        aggregateType: 'tenant_subscription',
        aggregateId: sub.id,
        idempotencyKey: `cp.sub.created:${sub.id}`,
        payload: { organizationId: org.id, planCode: plan.code, status: sub.status },
        tx,
      });

      return sub;
    });

    await this.billingAdapter.syncSubscription({
      subscriptionId: created.id,
      organizationId: org.id,
      planCode: plan.code,
      status: created.status,
      billingExternalRef: created.billingExternalRef,
    });

    this.entitlements.invalidateOrganization(org.id);
    return created;
  }

  async updateSubscription(
    ctx: AuthContext,
    id: string,
    dto: UpdateSubscriptionDto,
    requestId?: string,
  ) {
    const existing = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: {
        plan: true,
        modules: { include: { module: true } },
      },
    });
    if (!existing) throw new NotFoundException('Subscription not found');

    let targetPlan = existing.plan;
    if (dto.planCode && dto.planCode !== existing.plan.code) {
      const nextPlan = await this.prisma.platformPlan.findUnique({
        where: { code: dto.planCode },
      });
      if (!nextPlan) throw new NotFoundException(`Plan ${dto.planCode} not found`);
      targetPlan = nextPlan;
    }

    let resolvedModules: Array<{ id: string; code: string }> | null = null;
    if (dto.enabledModuleCodes) {
      const requested = new Set(dto.enabledModuleCodes);
      requested.add('CORE_ADMIN');
      resolvedModules = await this.validatePlanModuleIntegrity([...requested]);
    } else if (targetPlan.id !== existing.planId) {
      const planMods = await this.prisma.platformPlanModule.findMany({
        where: { planId: targetPlan.id, included: true },
        include: { module: true },
      });
      resolvedModules = planMods.map((pm) => pm.module);
    }

    const nextStatus = dto.status ?? existing.status;

    const updated = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.tenantSubscription.update({
        where: { id: existing.id },
        data: {
          planId: targetPlan.id,
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.deploymentMode !== undefined ? { deploymentMode: dto.deploymentMode } : {}),
          ...(dto.endsAt !== undefined
            ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null }
            : {}),
          ...(dto.trialEndsAt !== undefined
            ? { trialEndsAt: dto.trialEndsAt ? new Date(dto.trialEndsAt) : null }
            : {}),
          ...(dto.autoRenew !== undefined ? { autoRenew: dto.autoRenew } : {}),
          ...(dto.billingExternalRef !== undefined
            ? { billingExternalRef: dto.billingExternalRef }
            : {}),
          ...(dto.limitsOverride !== undefined
            ? { limitsOverrideJson: dto.limitsOverride as Prisma.InputJsonValue }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(nextStatus === 'SUSPENDED' && existing.status !== 'SUSPENDED'
            ? { suspendedAt: new Date() }
            : {}),
          ...(nextStatus === 'CANCELLED' && existing.status !== 'CANCELLED'
            ? { cancelledAt: new Date() }
            : {}),
        },
      });

      if (resolvedModules) {
        await tx.tenantSubscriptionModule.deleteMany({ where: { subscriptionId: sub.id } });
        await tx.tenantSubscriptionModule.createMany({
          data: resolvedModules.map((m) => ({
            subscriptionId: sub.id,
            moduleId: m.id,
            enabled: true,
            source: dto.enabledModuleCodes ? 'MANUAL_OVERRIDE' : 'PLAN',
          })),
        });
      }

      await tx.tenantSubscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          organizationId: existing.organizationId,
          action:
            nextStatus !== existing.status
              ? `STATUS_${nextStatus}`
              : targetPlan.id !== existing.planId
                ? 'PLAN_CHANGED'
                : 'UPDATED',
          fromStatus: existing.status,
          toStatus: nextStatus,
          reason: dto.reason ?? dto.notes ?? null,
          snapshotJson: {
            planCode: targetPlan.code,
            enabledModules:
              resolvedModules?.map((m) => m.code) ??
              existing.modules.filter((m) => m.enabled).map((m) => m.module.code),
          },
          actorId: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.subscription.update',
        resourceType: 'tenant_subscription',
        resourceId: sub.id,
        changes: {
          before: { status: existing.status, planCode: existing.plan.code },
          after: { status: nextStatus, planCode: targetPlan.code },
        },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: existing.organizationId,
        eventType: EVENT_TYPES.CONTROL_PLANE_SUBSCRIPTION_UPDATED,
        aggregateType: 'tenant_subscription',
        aggregateId: sub.id,
        idempotencyKey: `cp.sub.updated:${sub.id}:${Date.now()}`,
        payload: {
          organizationId: existing.organizationId,
          status: nextStatus,
          planCode: targetPlan.code,
        },
        tx,
      });

      return sub;
    });

    await this.billingAdapter.syncSubscription({
      subscriptionId: updated.id,
      organizationId: existing.organizationId,
      planCode: targetPlan.code,
      status: updated.status,
      billingExternalRef: updated.billingExternalRef,
    });

    this.entitlements.invalidateOrganization(existing.organizationId);
    return this.getSubscription(updated.id);
  }

  // =========================================================================
  // Signed Licensing (SaaS & Enterprise Dedicated Offline-Resilient Tokens)
  // =========================================================================

  async listLicenses(query: PaginationQueryDto & { organizationId?: string; status?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.PlatformLicenseTokenWhereInput = {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.status ? { status: query.status as 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'REVOKED' } : {}),
      ...(query.search
        ? {
            OR: [
              { licenseNumber: { contains: query.search, mode: 'insensitive' } },
              { organization: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.platformLicenseToken.count({ where }),
      this.prisma.platformLicenseToken.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          installation: { select: { id: true, installationKey: true, name: true } },
          subscription: { select: { id: true, status: true } },
        },
      }),
    ]);

    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async issueLicense(ctx: AuthContext, dto: IssueLicenseDto, requestId?: string) {
    const org = await this.prisma.organization.findFirst({
      where: { id: dto.organizationId, deletedAt: null },
    });
    if (!org) throw new NotFoundException('Organization not found');

    const subscription = dto.subscriptionId
      ? await this.prisma.tenantSubscription.findFirst({
          where: { id: dto.subscriptionId, organizationId: org.id },
          include: {
            plan: true,
            modules: { where: { enabled: true }, include: { module: true } },
          },
        })
      : await this.prisma.tenantSubscription.findFirst({
          where: { organizationId: org.id, status: { in: ['ACTIVE', 'TRIAL'] } },
          orderBy: { updatedAt: 'desc' },
          include: {
            plan: true,
            modules: { where: { enabled: true }, include: { module: true } },
          },
        });

    if (!subscription) {
      throw new BadRequestException(
        'Organization must have an ACTIVE or TRIAL subscription before issuing a signed license',
      );
    }

    const installation = dto.installationId
      ? await this.prisma.platformInstallation.findUnique({ where: { id: dto.installationId } })
      : null;
    if (dto.installationId && !installation) {
      throw new NotFoundException('Installation not found');
    }

    const issuedAt = new Date();
    const validityDays = dto.validityDays ?? 365;
    const expiresAt =
      subscription.endsAt && !dto.validityDays
        ? subscription.endsAt
        : new Date(issuedAt.getTime() + validityDays * 86_400_000);
    const gracePeriodHours =
      dto.gracePeriodHours ??
      installation?.gracePeriodHours ??
      this.config.get<number>('controlPlane.licenseGracePeriodHours') ??
      72;

    const licenseNumber = `LIC-${issuedAt.getUTCFullYear()}-${Math.random()
      .toString(36)
      .slice(2, 8)
      .toUpperCase()}`;

    const limits = {
      ...((subscription.plan.limitsJson as PlanLimitsConfig) || {}),
      ...((subscription.limitsOverrideJson as PlanLimitsConfig) || {}),
    };

    const payload: SignedLicensePayload = {
      schemaVersion: 1,
      licenseNumber,
      organizationId: org.id,
      organizationSlug: org.slug,
      installationId: installation?.id ?? null,
      installationKey: installation?.installationKey ?? null,
      subscriptionId: subscription.id,
      planCode: subscription.plan.code,
      deploymentMode: dto.deploymentMode ?? installation?.deploymentMode ?? subscription.deploymentMode,
      coreVersion:
        installation?.coreVersion ??
        this.config.get<string>('controlPlane.coreVersion') ??
        '1.15.0',
      modules: subscription.modules.map((m) => m.module.code).sort(),
      limits,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      gracePeriodHours,
    };

    const signing = this.entitlements.getSigningConfig();
    const envelope = signLicensePayload(payload, signing.keyId, signing.currentSecret);

    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.platformLicenseToken.create({
        data: {
          licenseNumber,
          organizationId: org.id,
          installationId: installation?.id ?? null,
          subscriptionId: subscription.id,
          deploymentMode: payload.deploymentMode,
          status: 'ACTIVE',
          keyId: envelope.keyId,
          issuedAt,
          expiresAt,
          gracePeriodHours,
          payloadJson: envelope.payload as unknown as Prisma.InputJsonValue,
          payloadHash: envelope.payloadHash,
          signature: envelope.signature,
          issuedById: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.license.issue',
        resourceType: 'platform_license_token',
        resourceId: created.id,
        changes: {
          after: {
            licenseNumber,
            organizationId: org.id,
            deploymentMode: payload.deploymentMode,
            expiresAt: payload.expiresAt,
          },
        },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: org.id,
        eventType: EVENT_TYPES.CONTROL_PLANE_LICENSE_ISSUED,
        aggregateType: 'platform_license_token',
        aggregateId: created.id,
        idempotencyKey: `cp.license.issued:${created.id}`,
        payload: { licenseNumber, organizationId: org.id, expiresAt: payload.expiresAt },
        tx,
      });

      return created;
    });

    this.entitlements.invalidateOrganization(org.id);
    return { record, envelope };
  }

  async verifyLicense(
    dto: VerifyLicenseEnvelopeDto,
    options?: { expectedOrganizationId?: string; actorCtx?: AuthContext },
  ) {
    const envelope = dto.envelope as unknown as SignedLicenseEnvelope;
    const licenseNumber = envelope?.payload?.licenseNumber;
    const stored = licenseNumber
      ? await this.prisma.platformLicenseToken.findUnique({ where: { licenseNumber } })
      : null;

    const orgId = options?.expectedOrganizationId ?? stored?.organizationId ?? envelope?.payload?.organizationId;
    if (!orgId) {
      return {
        validForOperation: false,
        outcome: 'TAMPERED' as const,
        inGracePeriod: false,
        graceUntil: null,
        reason: 'Missing organization identifier in license envelope',
      };
    }

    const evaluationDate = dto.evaluationDate ? new Date(dto.evaluationDate) : new Date();
    const verification = verifyLicenseEnvelope(envelope, this.entitlements.getSigningConfig(), {
      now: evaluationDate,
      revoked: stored ? stored.status === 'REVOKED' || Boolean(stored.revokedAt) : false,
      expectedOrganizationId: options?.expectedOrganizationId,
      expectedInstallationId: dto.installationId ?? undefined,
    });

    const orgExists = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true },
    });

    if (orgExists) {
      await this.prisma.platformLicenseValidationLog.create({
        data: {
          licenseTokenId: stored?.id ?? null,
          organizationId: orgId,
          installationId: dto.installationId ?? stored?.installationId ?? null,
          outcome: verification.outcome,
          offlineMode: Boolean(dto.offlineMode),
          detailsJson: {
            licenseNumber: licenseNumber ?? null,
            reason: verification.reason ?? null,
            inGracePeriod: verification.inGracePeriod,
            matchedKeySecret: verification.matchedKeySecret ?? null,
          },
        },
      });
    }

    if (stored && verification.outcome !== 'TAMPERED') {
      const nextStatus =
        verification.outcome === 'REVOKED'
          ? 'REVOKED'
          : verification.outcome === 'GRACE_PERIOD'
            ? 'GRACE_PERIOD'
            : verification.outcome === 'EXPIRED'
              ? 'EXPIRED'
              : 'ACTIVE';
      await this.prisma.platformLicenseToken.update({
        where: { id: stored.id },
        data: {
          status: nextStatus,
          lastValidatedAt: new Date(),
          lastOutcome: verification.outcome,
        },
      });
    }

    return {
      ...verification,
      licenseNumber: licenseNumber ?? null,
      organizationId: orgId,
      modules: verification.validForOperation ? envelope.payload.modules : [],
      deploymentMode: envelope.payload?.deploymentMode ?? null,
      expiresAt: envelope.payload?.expiresAt ?? null,
    };
  }

  async revokeLicense(
    ctx: AuthContext,
    licenseId: string,
    dto: RevokeLicenseDto,
    requestId?: string,
  ) {
    const token = await this.prisma.platformLicenseToken.findUnique({ where: { id: licenseId } });
    if (!token) throw new NotFoundException('License not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.platformLicenseToken.update({
        where: { id: token.id },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
          revokedReason: dto.reason,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.license.revoke',
        resourceType: 'platform_license_token',
        resourceId: token.id,
        changes: { before: { status: token.status }, after: { status: 'REVOKED', reason: dto.reason } },
        requestId,
        tx,
      });

      await this.outbox.enqueue({
        organizationId: token.organizationId,
        eventType: EVENT_TYPES.CONTROL_PLANE_LICENSE_REVOKED,
        aggregateType: 'platform_license_token',
        aggregateId: token.id,
        idempotencyKey: `cp.license.revoked:${token.id}`,
        payload: { licenseNumber: token.licenseNumber, reason: dto.reason },
        tx,
      });

      return revoked;
    });

    this.entitlements.invalidateOrganization(token.organizationId);
    return updated;
  }

  // =========================================================================
  // Installations & Provisioning Lifecycle
  // =========================================================================

  async listInstallations(
    query: PaginationQueryDto & { deploymentMode?: string; status?: string },
  ) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.PlatformInstallationWhereInput = {
      ...(query.deploymentMode
        ? { deploymentMode: query.deploymentMode as 'SAAS' | 'ENTERPRISE_DEDICATED' }
        : {}),
      ...(query.status ? { status: query.status as InstallationStatusCode } : {}),
      ...(query.search
        ? {
            OR: [
              { installationKey: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.platformInstallation.count({ where }),
      this.prisma.platformInstallation.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          modules: {
            where: { enabled: true },
            include: { module: { select: { code: true, name: true } } },
          },
          _count: { select: { events: true, licenseTokens: true } },
        },
      }),
    ]);

    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getInstallation(id: string) {
    const inst = await this.prisma.platformInstallation.findUnique({
      where: { id },
      include: {
        organization: { select: { id: true, name: true, slug: true, status: true } },
        modules: {
          include: { module: { select: { id: true, code: true, name: true, category: true, isCore: true } } },
          orderBy: { module: { sortOrder: 'asc' } },
        },
        events: {
          orderBy: { createdAt: 'desc' },
          take: 40,
          include: { actor: { select: { id: true, email: true, name: true } } },
        },
        licenseTokens: {
          orderBy: { issuedAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!inst) throw new NotFoundException('Installation not found');
    return inst;
  }

  async registerInstallation(
    ctx: AuthContext,
    dto: RegisterInstallationDto,
    requestId?: string,
  ) {
    if (dto.idempotencyKey) {
      const priorEvent = await this.prisma.platformInstallationEvent.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (priorEvent) {
        return this.getInstallation(priorEvent.installationId);
      }
    }

    if (dto.deploymentMode === 'ENTERPRISE_DEDICATED' && !dto.organizationId) {
      throw new BadRequestException('ENTERPRISE_DEDICATED installations require an organizationId');
    }

    if (dto.organizationId) {
      const org = await this.prisma.organization.findFirst({
        where: { id: dto.organizationId, deletedAt: null },
      });
      if (!org) throw new NotFoundException('Organization not found');
    }

    const exists = await this.prisma.platformInstallation.findUnique({
      where: { installationKey: dto.installationKey },
    });
    if (exists) throw new ConflictException(`Installation key ${dto.installationKey} already exists`);

    const moduleCodes = dto.enabledModules?.length
      ? [...new Set(['CORE_ADMIN', ...dto.enabledModules])]
      : ['CORE_ADMIN', 'COMMERCIAL', 'INVENTORY', 'FINANCE', 'ANALYTICS'];
    const validatedModules = await this.validatePlanModuleIntegrity(moduleCodes);

    const coreVersion =
      dto.coreVersion ?? this.config.get<string>('controlPlane.coreVersion') ?? '1.15.0';

    const provisionResult = await this.provisionerAdapter.validateAndConfigure({
      installationKey: dto.installationKey,
      deploymentMode: dto.deploymentMode,
      coreVersion,
      requestedModules: moduleCodes,
      declaredCapabilities: dto.capabilities ?? {},
    });

    const installation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.platformInstallation.create({
        data: {
          installationKey: dto.installationKey,
          name: dto.name,
          deploymentMode: dto.deploymentMode,
          organizationId: dto.organizationId ?? null,
          coreVersion,
          status: 'PENDING',
          healthStatus: 'UNKNOWN',
          environmentLabel: dto.environmentLabel ?? 'production',
          gracePeriodHours: dto.gracePeriodHours ?? 72,
          capabilitiesJson: provisionResult.verifiedCapabilities as Prisma.InputJsonValue,
          configJson: (dto.config ?? {}) as Prisma.InputJsonValue,
          modules: {
            create: validatedModules.map((m) => ({
              moduleId: m.id,
              installed: true,
              enabled: true,
              configuredVersion: coreVersion,
            })),
          },
        },
      });

      await tx.platformInstallationEvent.create({
        data: {
          installationId: created.id,
          idempotencyKey: dto.idempotencyKey ?? null,
          eventType: 'INSTALLATION_REGISTERED',
          toStatus: 'PENDING',
          message: `Instalação ${created.installationKey} registrada em modo ${created.deploymentMode}.`,
          payloadJson: {
            adapter: provisionResult.adapterCode,
            externalInfraAutomated: provisionResult.externalInfraAutomated,
            warnings: provisionResult.warnings,
            enabledModules: moduleCodes,
          },
          actorId: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.installation.register',
        resourceType: 'platform_installation',
        resourceId: created.id,
        changes: {
          after: {
            installationKey: created.installationKey,
            deploymentMode: created.deploymentMode,
            status: created.status,
          },
        },
        requestId,
        tx,
      });

      return created;
    });

    return this.getInstallation(installation.id);
  }

  async transitionInstallation(
    ctx: AuthContext,
    id: string,
    dto: TransitionInstallationDto,
    requestId?: string,
  ) {
    if (dto.idempotencyKey) {
      const priorEvent = await this.prisma.platformInstallationEvent.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (priorEvent && priorEvent.installationId === id) {
        return this.getInstallation(id);
      }
    }

    const existing = await this.prisma.platformInstallation.findUnique({
      where: { id },
      include: { modules: { include: { module: true } } },
    });
    if (!existing) throw new NotFoundException('Installation not found');

    if (existing.status !== dto.targetStatus) {
      const allowedNext = ALLOWED_INSTALLATION_TRANSITIONS[existing.status];
      if (!allowedNext.includes(dto.targetStatus)) {
        throw new BadRequestException(
          `Invalid installation state transition: ${existing.status} -> ${dto.targetStatus}`,
        );
      }
    }

    let enabledSet: Set<string> | null = null;
    if (dto.enabledModules) {
      enabledSet = new Set(['CORE_ADMIN', ...dto.enabledModules]);
      await this.validatePlanModuleIntegrity([...enabledSet]);
    }

    const activeModuleCodes =
      enabledSet !== null
        ? [...enabledSet]
        : existing.modules.filter((m) => m.enabled).map((m) => m.module.code);

    const execResult = await this.provisionerAdapter.validateAndConfigure({
      installationKey: existing.installationKey,
      deploymentMode: existing.deploymentMode,
      coreVersion: existing.coreVersion,
      requestedModules: activeModuleCodes,
      declaredCapabilities: (existing.capabilitiesJson as Record<string, unknown>) || {},
    });

    const allCatalogModules = enabledSet
      ? await this.prisma.platformModule.findMany({ select: { id: true, code: true } })
      : [];

    await this.prisma.$transaction(async (tx) => {
      const nextHealth =
        dto.healthStatus ??
        (dto.targetStatus === 'PROVISIONED'
          ? 'HEALTHY'
          : dto.targetStatus === 'DEGRADED'
            ? 'DEGRADED'
            : dto.targetStatus === 'SUSPENDED' || dto.targetStatus === 'DECOMMISSIONED'
              ? 'OFFLINE'
              : existing.healthStatus);

      await tx.platformInstallation.update({
        where: { id: existing.id },
        data: {
          status: dto.targetStatus,
          healthStatus: nextHealth,
          capabilitiesJson: execResult.verifiedCapabilities as Prisma.InputJsonValue,
          ...(dto.targetStatus === 'PROVISIONED' ? { lastSyncAt: new Date() } : {}),
        },
      });

      // Preserve existing module rows & tenant operational data: disable instead of deleting!
      if (enabledSet) {
        const modByCode = new Map(allCatalogModules.map((m) => [m.code, m]));
        for (const existingMod of existing.modules) {
          const shouldEnable = enabledSet.has(existingMod.module.code);
          if (existingMod.enabled !== shouldEnable) {
            await tx.platformInstallationModule.update({
              where: { id: existingMod.id },
              data: { enabled: shouldEnable },
            });
          }
        }
        for (const code of enabledSet) {
          const alreadyHas = existing.modules.some((em) => em.module.code === code);
          const targetMod = modByCode.get(code);
          if (!alreadyHas && targetMod) {
            await tx.platformInstallationModule.create({
              data: {
                installationId: existing.id,
                moduleId: targetMod.id,
                installed: true,
                enabled: true,
                configuredVersion: existing.coreVersion,
              },
            });
          }
        }
      }

      await tx.platformInstallationEvent.create({
        data: {
          installationId: existing.id,
          idempotencyKey: dto.idempotencyKey ?? null,
          eventType: `PROVISIONING_${dto.targetStatus}`,
          fromStatus: existing.status,
          toStatus: dto.targetStatus,
          message:
            dto.message ??
            `Estado de provisionamento atualizado de ${existing.status} para ${dto.targetStatus}.`,
          payloadJson: {
            enabledModules: activeModuleCodes,
            adapter: execResult.adapterCode,
            warnings: execResult.warnings,
          },
          actorId: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.installation.transition',
        resourceType: 'platform_installation',
        resourceId: existing.id,
        changes: {
          before: { status: existing.status },
          after: { status: dto.targetStatus, enabledModules: activeModuleCodes },
        },
        requestId,
        tx,
      });

      if (existing.organizationId) {
        await this.outbox.enqueue({
          organizationId: existing.organizationId,
          eventType: EVENT_TYPES.CONTROL_PLANE_INSTALLATION_PROVISIONED,
          aggregateType: 'platform_installation',
          aggregateId: existing.id,
          idempotencyKey: dto.idempotencyKey
            ? `cp.inst.transition:${existing.id}:${dto.idempotencyKey}`
            : `cp.inst.transition:${existing.id}:${dto.targetStatus}:${Date.now()}`,
          payload: {
            installationKey: existing.installationKey,
            status: dto.targetStatus,
            enabledModules: activeModuleCodes,
          },
          tx,
        });
      }
    });

    if (existing.organizationId) {
      this.entitlements.invalidateOrganization(existing.organizationId);
    }
    return this.getInstallation(id);
  }

  async syncInstallation(
    ctx: AuthContext,
    id: string,
    dto: SyncInstallationHeartbeatDto,
    requestId?: string,
  ) {
    const inst = await this.prisma.platformInstallation.findUnique({ where: { id } });
    if (!inst) throw new NotFoundException('Installation not found');

    let licenseReconciliation: Record<string, unknown> | null = null;
    if (dto.licenseEnvelope) {
      const check = await this.verifyLicense(
        {
          envelope: dto.licenseEnvelope,
          offlineMode: Boolean(dto.offlineSyncRecovery),
          installationId: inst.id,
        },
        { expectedOrganizationId: inst.organizationId ?? undefined, actorCtx: ctx },
      );
      licenseReconciliation = check as unknown as Record<string, unknown>;
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.platformInstallation.update({
        where: { id: inst.id },
        data: {
          lastHeartbeatAt: now,
          lastSyncAt: now,
          healthStatus: dto.healthStatus ?? 'HEALTHY',
          ...(dto.coreVersion ? { coreVersion: dto.coreVersion } : {}),
          ...(dto.capabilities
            ? {
                capabilitiesJson: {
                  ...((inst.capabilitiesJson as Record<string, unknown>) || {}),
                  ...dto.capabilities,
                } as Prisma.InputJsonValue,
              }
            : {}),
        },
      });

      await tx.platformInstallationEvent.create({
        data: {
          installationId: inst.id,
          eventType: dto.offlineSyncRecovery ? 'OFFLINE_SYNC_RECOVERED' : 'HEARTBEAT_SYNC',
          fromStatus: inst.status,
          toStatus: inst.status,
          message: dto.offlineSyncRecovery
            ? 'Instalação Enterprise reconciliada com o Control Plane após operação offline.'
            : 'Heartbeat e sincronização de estado recebidos.',
          payloadJson: (licenseReconciliation ?? {}) as Prisma.InputJsonValue,
          actorId: ctx.userId,
        },
      });

      await this.audit.record({
        ctx,
        action: 'control_plane.installation.sync',
        resourceType: 'platform_installation',
        resourceId: inst.id,
        changes: {
          after: {
            healthStatus: dto.healthStatus ?? 'HEALTHY',
            offlineSyncRecovery: Boolean(dto.offlineSyncRecovery),
            licenseReconciliation,
          },
        },
        requestId,
        tx,
      });
    });

    if (inst.organizationId) {
      this.entitlements.invalidateOrganization(inst.organizationId);
    }

    return {
      installation: await this.getInstallation(inst.id),
      licenseReconciliation,
    };
  }

  // =========================================================================
  // Tenant-Scoped View (strictly isolated to ctx.organizationId)
  // =========================================================================

  async getTenantOverview(ctx: AuthContext) {
    const summary = await this.entitlements.getOrganizationEntitlementSummary(ctx.organizationId);
    const installation = await this.prisma.platformInstallation.findFirst({
      where: {
        OR: [
          { organizationId: ctx.organizationId },
          {
            installationKey:
              this.config.get<string>('controlPlane.installationKey') || 'core-saas-primary',
          },
        ],
      },
      orderBy: [{ organizationId: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        installationKey: true,
        name: true,
        deploymentMode: true,
        coreVersion: true,
        status: true,
        healthStatus: true,
        lastSyncAt: true,
        gracePeriodHours: true,
      },
    });
    return {
      ...summary,
      installation,
    };
  }

  async verifyTenantLicense(ctx: AuthContext, dto: VerifyLicenseEnvelopeDto) {
    const envelope = dto.envelope as unknown as SignedLicenseEnvelope;
    if (
      envelope?.payload?.organizationId &&
      envelope.payload.organizationId !== ctx.organizationId
    ) {
      throw new ForbiddenException('License belongs to another organization');
    }
    return this.verifyLicense(dto, {
      expectedOrganizationId: ctx.organizationId,
      actorCtx: ctx,
    });
  }

  // =========================================================================
  // Canonical Seed / Bootstrap Helper
  // =========================================================================

  static async ensureCanonicalCatalog(prisma: PrismaService) {
    const codeToId = new Map<string, string>();
    for (const mod of CANONICAL_CORE_MODULES) {
      const row = await prisma.platformModule.upsert({
        where: { code: mod.code },
        update: {},
        create: {
          code: mod.code,
          name: mod.name,
          description: mod.description,
          category: mod.category,
          status: 'ACTIVE',
          isCore: mod.isCore,
          minCoreVersion: mod.minCoreVersion,
          defaultEnabled: mod.defaultEnabled,
          sortOrder: mod.sortOrder,
          featuresJson: mod.features,
        },
      });
      codeToId.set(mod.code, row.id);
    }

    for (const mod of CANONICAL_CORE_MODULES) {
      const modId = codeToId.get(mod.code)!;
      for (const depCode of mod.dependencies) {
        const depId = codeToId.get(depCode);
        if (!depId) continue;
        await prisma.platformModuleDependency.upsert({
          where: {
            moduleId_dependsOnModuleId: { moduleId: modId, dependsOnModuleId: depId },
          },
          update: {},
          create: {
            moduleId: modId,
            dependsOnModuleId: depId,
            isRequired: true,
          },
        });
      }
    }

    for (const plan of CANONICAL_PLATFORM_PLANS) {
      const existingPlan = await prisma.platformPlan.findUnique({ where: { code: plan.code } });
      if (!existingPlan) {
        await prisma.platformPlan.create({
          data: {
            code: plan.code,
            name: plan.name,
            description: plan.description,
            deploymentMode: plan.deploymentMode,
            trialDays: plan.trialDays,
            limitsJson: plan.limits as Prisma.InputJsonValue,
            sortOrder: plan.sortOrder,
            modules: {
              create: plan.moduleCodes
                .filter((code) => codeToId.has(code))
                .map((code) => ({
                  moduleId: codeToId.get(code)!,
                  included: true,
                })),
            },
          },
        });
      }
    }
  }
}
