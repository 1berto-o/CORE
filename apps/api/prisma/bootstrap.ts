import { PrismaClient } from '@prisma/client';
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  PLATFORM_ONLY_PERMISSIONS,
  SYSTEM_ROLES,
  TENANT_ALL_PERMISSIONS,
} from '@core/contracts';
import {
  CANONICAL_CORE_MODULES,
  CANONICAL_PLATFORM_PLANS,
} from '../src/modules/control-plane/control-plane-catalog.definition';

/**
 * Non-destructive production-safe bootstrap:
 * - Syncs canonical Permission rows without mutating existing rows
 * - Syncs system role permissions (ORG_ADMIN, COMPANY_ADMIN, VIEWER) without deleting custom grants
 *   and strictly strips PLATFORM_ONLY_PERMISSIONS from tenant-scoped ORG_ADMIN roles
 * - Syncs canonical Control Plane catalog (modules, dependencies, base plans) and primary installation
 * - Never creates demo users, demo orgs, or overwrites existing operational data
 */
export async function runBootstrap(prisma: PrismaClient, log: (msg: string) => void = console.log) {
  log('Running non-destructive CORE RBAC & Control Plane bootstrap...');

  for (const code of ALL_PERMISSIONS) {
    const [module, action] = code.split('.');
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, module, action, description: code },
    });
  }

  const allPerms = await prisma.permission.findMany();
  const tenantAllowedSet = new Set<string>(TENANT_ALL_PERMISSIONS);
  const platformOnlyIds = allPerms
    .filter((p) => (PLATFORM_ONLY_PERMISSIONS as readonly string[]).includes(p.code))
    .map((p) => p.id);

  const fiscalReadCodes = new Set<string>([
    PERMISSIONS.FISCAL_DASHBOARD_READ,
    PERMISSIONS.FISCAL_PROFILES_READ,
    PERMISSIONS.FISCAL_TABLES_READ,
    PERMISSIONS.FISCAL_RULES_READ,
    PERMISSIONS.FISCAL_DOCUMENTS_READ,
    PERMISSIONS.FISCAL_PERIODS_READ,
    PERMISSIONS.FISCAL_APURATION_READ,
    PERMISSIONS.FISCAL_INTEGRATIONS_READ,
    PERMISSIONS.FISCAL_REPORTS_READ,
    PERMISSIONS.FISCAL_OBLIGATIONS_READ,
  ]);
  const fiscalCompanyAdminCodes = new Set<string>([
    ...fiscalReadCodes,
    PERMISSIONS.FISCAL_PROFILES_MANAGE,
    PERMISSIONS.FISCAL_CATALOG_MANAGE,
    PERMISSIONS.FISCAL_CALCULATE,
    PERMISSIONS.FISCAL_DOCUMENTS_CREATE,
    PERMISSIONS.FISCAL_DOCUMENTS_PREPARE,
    PERMISSIONS.FISCAL_DOCUMENTS_CANCEL,
    PERMISSIONS.FISCAL_PERIODS_MANAGE,
    PERMISSIONS.FISCAL_APURATION_RUN,
    PERMISSIONS.FISCAL_APURATION_ADJUST,
    PERMISSIONS.FISCAL_OBLIGATIONS_MANAGE,
    PERMISSIONS.INTEGRATIONS_DASHBOARD_READ,
    PERMISSIONS.INTEGRATIONS_CATALOG_READ,
    PERMISSIONS.ANALYTICS_DASHBOARD_READ,
    PERMISSIONS.ANALYTICS_COMMERCIAL_READ,
    PERMISSIONS.ANALYTICS_FINANCE_READ,
    PERMISSIONS.ANALYTICS_INVENTORY_READ,
    PERMISSIONS.ANALYTICS_PRODUCTION_READ,
    PERMISSIONS.ANALYTICS_LOGISTICS_READ,
    PERMISSIONS.ANALYTICS_PROJECTS_READ,
    PERMISSIONS.ANALYTICS_HR_READ,
    PERMISSIONS.ANALYTICS_FISCAL_READ,
    PERMISSIONS.ANALYTICS_REPORTS_READ,
    PERMISSIONS.ANALYTICS_EXPORTS_RUN,
  ]);
  const integrationsViewerCodes = new Set<string>([
    PERMISSIONS.INTEGRATIONS_CATALOG_READ,
    PERMISSIONS.ANALYTICS_DASHBOARD_READ,
    PERMISSIONS.ANALYTICS_COMMERCIAL_READ,
    PERMISSIONS.ANALYTICS_INVENTORY_READ,
    PERMISSIONS.ANALYTICS_PRODUCTION_READ,
    PERMISSIONS.ANALYTICS_LOGISTICS_READ,
    PERMISSIONS.ANALYTICS_PROJECTS_READ,
    PERMISSIONS.ANALYTICS_FISCAL_READ,
    PERMISSIONS.ANALYTICS_REPORTS_READ,
  ]);

  const orgs = await prisma.organization.findMany({ where: { status: 'ACTIVE' } });
  for (const org of orgs) {
    const roles = await prisma.role.findMany({ where: { organizationId: org.id } });
    for (const role of roles) {
      let targetPerms: typeof allPerms = [];
      if (role.code === SYSTEM_ROLES.ORG_ADMIN) {
        if (platformOnlyIds.length) {
          await prisma.rolePermission.deleteMany({
            where: { roleId: role.id, permissionId: { in: platformOnlyIds } },
          });
        }
        targetPerms = allPerms.filter((p) => tenantAllowedSet.has(p.code));
      } else if (role.code === SYSTEM_ROLES.COMPANY_ADMIN) {
        targetPerms = allPerms.filter(
          (p) => fiscalCompanyAdminCodes.has(p.code) || p.code === PERMISSIONS.DASHBOARD_READ,
        );
      } else if (role.code === SYSTEM_ROLES.VIEWER) {
        targetPerms = allPerms.filter(
          (p) =>
            fiscalReadCodes.has(p.code) ||
            integrationsViewerCodes.has(p.code) ||
            p.code === PERMISSIONS.DASHBOARD_READ,
        );
      }
      for (const perm of targetPerms) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
          update: {},
          create: { roleId: role.id, permissionId: perm.id },
        });
      }
    }
  }

  // Sync canonical Control Plane module catalog & plans without overwriting customizations
  const moduleIdByCode = new Map<string, string>();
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
    moduleIdByCode.set(mod.code, row.id);
  }

  for (const mod of CANONICAL_CORE_MODULES) {
    const moduleId = moduleIdByCode.get(mod.code)!;
    for (const depCode of mod.dependencies) {
      const dependsOnModuleId = moduleIdByCode.get(depCode);
      if (!dependsOnModuleId) continue;
      await prisma.platformModuleDependency.upsert({
        where: { moduleId_dependsOnModuleId: { moduleId, dependsOnModuleId } },
        update: {},
        create: { moduleId, dependsOnModuleId, isRequired: true },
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
          limitsJson: plan.limits as Record<string, number | null>,
          sortOrder: plan.sortOrder,
          modules: {
            create: plan.moduleCodes
              .filter((code) => moduleIdByCode.has(code))
              .map((code) => ({
                moduleId: moduleIdByCode.get(code)!,
                included: true,
              })),
          },
        },
      });
    }
  }

  // Register primary runtime installation record if absent
  const installationKey = process.env.CORE_INSTALLATION_KEY?.trim() || 'core-saas-primary';
  const deploymentMode =
    process.env.CORE_DEPLOYMENT_MODE === 'ENTERPRISE_DEDICATED' ? 'ENTERPRISE_DEDICATED' : 'SAAS';
  const coreVersion = process.env.CORE_VERSION?.trim() || '1.15.0';
  const existingInstallation = await prisma.platformInstallation.findUnique({
    where: { installationKey },
  });
  if (!existingInstallation) {
    const inst = await prisma.platformInstallation.create({
      data: {
        installationKey,
        name:
          deploymentMode === 'ENTERPRISE_DEDICATED'
            ? 'Instalação Enterprise Dedicada'
            : 'CORE SaaS Cluster Principal',
        deploymentMode,
        coreVersion,
        status: 'PROVISIONED',
        healthStatus: 'HEALTHY',
        environmentLabel: process.env.NODE_ENV || 'development',
        lastHeartbeatAt: new Date(),
        lastSyncAt: new Date(),
        capabilitiesJson: {
          coreVersion,
          deploymentMode,
          multiTenant: deploymentMode === 'SAAS',
        },
        modules: {
          create: CANONICAL_CORE_MODULES.map((m) => ({
            moduleId: moduleIdByCode.get(m.code)!,
            installed: true,
            enabled: true,
            configuredVersion: coreVersion,
          })),
        },
      },
    });
    await prisma.platformInstallationEvent.create({
      data: {
        installationId: inst.id,
        eventType: 'INSTALLATION_BOOTSTRAPPED',
        toStatus: 'PROVISIONED',
        message: `Instalação primária ${installationKey} inicializada em modo ${deploymentMode}.`,
      },
    });
  }

  log(
    `Bootstrap completed (${allPerms.length} permissions, ${CANONICAL_CORE_MODULES.length} catalog modules across ${orgs.length} active org(s)).`,
  );
}

if (require.main === module) {
  const prisma = new PrismaClient();
  runBootstrap(prisma)
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
