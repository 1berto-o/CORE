import { ForbiddenException, Injectable } from '@nestjs/common';
import { PLATFORM_ONLY_PERMISSIONS, PermissionCode } from '@core/contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthContext } from './auth.types';

@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveAccess(
    userId: string,
    organizationId: string,
    companyId?: string | null,
    branchId?: string | null,
  ): Promise<{ permissions: PermissionCode[]; isPlatformAdmin: boolean }> {
    const [user, roles] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { isPlatformAdmin: true, status: true, deletedAt: true },
      }),
      this.prisma.userRole.findMany({
        where: {
          userId,
          organizationId,
          OR: [
            { companyId: null, branchId: null },
            ...(companyId
              ? [{ companyId, branchId: null as string | null }, ...(branchId ? [{ companyId, branchId }] : [])]
              : []),
          ],
        },
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: true } },
            },
          },
        },
      }),
    ]);

    const platformOnlySet = new Set<string>(PLATFORM_ONLY_PERMISSIONS);
    const set = new Set<PermissionCode>();
    for (const ur of roles) {
      if (ur.role.status !== 'ACTIVE') continue;
      for (const rp of ur.role.rolePermissions) {
        if (platformOnlySet.has(rp.permission.code)) continue;
        set.add(rp.permission.code as PermissionCode);
      }
    }

    const isPlatformAdmin = Boolean(user?.isPlatformAdmin && user.status === 'ACTIVE' && !user.deletedAt);
    if (isPlatformAdmin) {
      for (const perm of PLATFORM_ONLY_PERMISSIONS) {
        set.add(perm);
      }
    }

    return { permissions: [...set], isPlatformAdmin };
  }

  async resolvePermissions(
    userId: string,
    organizationId: string,
    companyId?: string | null,
    branchId?: string | null,
  ): Promise<PermissionCode[]> {
    const access = await this.resolveAccess(userId, organizationId, companyId, branchId);
    return access.permissions;
  }

  assertPermissions(ctx: AuthContext, required: PermissionCode[]) {
    if (!required.length) return;
    const missing = required.filter((p) => !ctx.permissions.includes(p));
    if (missing.length) {
      throw new ForbiddenException(`Missing permissions: ${missing.join(', ')}`);
    }
  }

  async assertOrganizationAccess(userId: string, organizationId: string) {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { userId, organizationId, status: 'ACTIVE' },
    });
    if (!membership) {
      throw new ForbiddenException('No access to organization');
    }
    return membership;
  }

  async assertCompanyAccess(userId: string, organizationId: string, companyId: string) {
    await this.assertOrganizationAccess(userId, organizationId);
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, organizationId, deletedAt: null },
    });
    if (!company) {
      throw new ForbiddenException('Company not found in organization');
    }
    const membership = await this.prisma.companyMembership.findFirst({
      where: { userId, companyId, status: 'ACTIVE' },
    });
    // Org-wide admins may have org membership without explicit company membership
    // if they hold org-scoped roles; check org roles with companies.manage-like access later.
    // For strict isolation: require company membership OR org-level role.
    if (!membership) {
      const orgRole = await this.prisma.userRole.findFirst({
        where: { userId, organizationId, companyId: null, branchId: null },
      });
      if (!orgRole) {
        throw new ForbiddenException('No access to company');
      }
    }
    return company;
  }

  async assertBranchAccess(
    userId: string,
    organizationId: string,
    companyId: string,
    branchId: string,
  ) {
    await this.assertCompanyAccess(userId, organizationId, companyId);
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, companyId, organizationId, deletedAt: null },
    });
    if (!branch) {
      throw new ForbiddenException('Branch not found in company');
    }
    const membership = await this.prisma.branchMembership.findFirst({
      where: { userId, branchId, status: 'ACTIVE' },
    });
    if (!membership) {
      const broader = await this.prisma.userRole.findFirst({
        where: {
          userId,
          organizationId,
          OR: [{ companyId: null, branchId: null }, { companyId, branchId: null }],
        },
      });
      if (!broader) {
        throw new ForbiddenException('No access to branch');
      }
    }
    return branch;
  }
}
