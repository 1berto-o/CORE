import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthContext } from '../auth/auth.types';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(ctx: AuthContext) {
    const orgId = ctx.organizationId;
    const [companies, branches, users, auditEvents, recentAudit] = await Promise.all([
      this.prisma.company.count({ where: { organizationId: orgId, deletedAt: null } }),
      this.prisma.branch.count({ where: { organizationId: orgId, deletedAt: null } }),
      this.prisma.organizationMembership.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
      this.prisma.auditLog.count({ where: { organizationId: orgId } }),
      this.prisma.auditLog.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { actor: { select: { name: true, email: true } } },
      }),
    ]);
    return {
      counts: { companies, branches, users, auditEvents },
      recentAudit,
      context: {
        organizationId: ctx.organizationId,
        companyId: ctx.companyId,
        branchId: ctx.branchId,
      },
    };
  }
}
