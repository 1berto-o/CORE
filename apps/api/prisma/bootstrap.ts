import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '@core/contracts';

/**
 * Non-destructive production-safe bootstrap:
 * - Syncs canonical Permission rows without mutating existing rows
 * - Syncs system role permissions (ORG_ADMIN, COMPANY_ADMIN, VIEWER) without deleting custom grants
 * - Never creates demo users, demo orgs, or overwrites existing operational data
 */
export async function runBootstrap(prisma: PrismaClient, log: (msg: string) => void = console.log) {
  log('Running non-destructive CORE RBAC bootstrap...');

  for (const code of ALL_PERMISSIONS) {
    const [module, action] = code.split('.');
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, module, action, description: code },
    });
  }

  const allPerms = await prisma.permission.findMany();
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
        targetPerms = allPerms;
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

  log(`Bootstrap completed (${allPerms.length} permissions synced across ${orgs.length} active org(s)).`);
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
