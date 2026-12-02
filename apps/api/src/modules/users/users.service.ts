import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EVENT_TYPES, PERMISSIONS } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { EntitlementService } from '../control-plane/entitlement.service';
import { OutboxService } from '../outbox/outbox.service';
import { AssignRoleDto, CreateUserDto, UpdateUserDto } from './dto/user.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly authorization: AuthorizationService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly entitlements: EntitlementService,
  ) {}

  async create(ctx: AuthContext, dto: CreateUserDto, requestId?: string) {
    await this.entitlements.assertResourceLimit(ctx.organizationId, 'users');
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const hashedPassword = await this.authService.hashPassword(dto.password);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: dto.name,
          passwordHash: hashedPassword,
        },
      });

      await tx.organizationMembership.create({
        data: { organizationId: ctx.organizationId, userId: user.id, isDefault: true },
      });

      for (const companyId of dto.companyIds || []) {
        const company = await tx.company.findFirst({
          where: { id: companyId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!company) throw new BadRequestException(`Invalid company ${companyId}`);
        await tx.companyMembership.create({
          data: { organizationId: ctx.organizationId, companyId, userId: user.id },
        });
      }

      for (const branchId of dto.branchIds || []) {
        const branch = await tx.branch.findFirst({
          where: { id: branchId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!branch) throw new BadRequestException(`Invalid branch ${branchId}`);
        await tx.branchMembership.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: branch.companyId,
            branchId,
            userId: user.id,
          },
        });
      }

      for (const roleAssign of dto.roles || []) {
        await this.assignRoleInternal(tx, ctx, user.id, roleAssign);
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.USER_CREATED,
        aggregateType: 'user',
        aggregateId: user.id,
        payload: { email: user.email, name: user.name },
        idempotencyKey: `user.created:${user.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'user.create',
        resourceType: 'user',
        resourceId: user.id,
        changes: { after: { email: user.email, name: user.name } },
        requestId,
        tx,
      });

      const safe = { ...user } as Omit<typeof user, 'passwordHash'> & { passwordHash?: string };
      delete safe.passwordHash;
      return safe;
    });
  }

  private async assignRoleInternal(
    tx: Prisma.TransactionClient,
    ctx: AuthContext,
    userId: string,
    roleAssign: AssignRoleDto,
  ) {
    const role = await tx.role.findFirst({
      where: {
        id: roleAssign.roleId,
        OR: [{ organizationId: ctx.organizationId }, { organizationId: null, isSystem: true }],
      },
      include: { rolePermissions: { include: { permission: true } } },
    });
    if (!role) throw new BadRequestException('Role not found');

    // Privilege escalation protection: cannot assign permissions you don't have
    const rolePerms = role.rolePermissions.map((rp) => rp.permission.code);
    const missing = rolePerms.filter((p) => !ctx.permissions.includes(p as never));
    if (missing.length && !ctx.permissions.includes(PERMISSIONS.ROLES_MANAGE)) {
      throw new ForbiddenException('Cannot assign role with permissions you do not hold');
    }
    // Even with roles.manage, block assigning permissions beyond actor unless platform-level
    const escalations = rolePerms.filter((p) => !ctx.permissions.includes(p as never));
    if (escalations.length) {
      throw new ForbiddenException(`Privilege escalation blocked: ${escalations.join(', ')}`);
    }

    await tx.userRole.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: roleAssign.companyId ?? null,
        branchId: roleAssign.branchId ?? null,
        userId,
        roleId: role.id,
      },
    });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const memberUserIds = await this.prisma.organizationMembership.findMany({
      where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      select: { userId: true },
    });
    const ids = memberUserIds.map((m) => m.userId);
    const where: Prisma.UserWhereInput = {
      id: { in: ids },
      deletedAt: null,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'name', 'email'], 'name'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          name: true,
          status: true,
          lastLoginAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { organizationId: ctx.organizationId, userId: id, status: 'ACTIVE' },
    });
    if (!membership) throw new NotFoundException('User not found');
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        companyMemberships: {
          where: { organizationId: ctx.organizationId },
          select: { companyId: true, status: true },
        },
        branchMemberships: {
          where: { organizationId: ctx.organizationId },
          select: { branchId: true, companyId: true, status: true },
        },
        userRoles: {
          where: { organizationId: ctx.organizationId },
          include: { role: true },
        },
        accessLogs: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    const permissions = await this.authorization.resolvePermissions(
      id,
      ctx.organizationId,
      ctx.companyId,
      ctx.branchId,
    );
    return { ...user, effectivePermissions: permissions };
  }

  async update(ctx: AuthContext, id: string, dto: UpdateUserDto, requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { name: dto.name, status: dto.status },
      select: { id: true, email: true, name: true, status: true, updatedAt: true },
    });
    await this.audit.record({
      ctx,
      action: 'user.update',
      resourceType: 'user',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async disable(ctx: AuthContext, id: string, requestId?: string) {
    if (id === ctx.userId) throw new BadRequestException('Cannot disable yourself');
    await this.get(ctx, id);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { status: 'INACTIVE' },
      select: { id: true, email: true, name: true, status: true },
    });
    await this.prisma.session.updateMany({
      where: { userId: id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    await this.audit.record({
      ctx,
      action: 'user.disable',
      resourceType: 'user',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  async assignRole(ctx: AuthContext, userId: string, dto: AssignRoleDto, requestId?: string) {
    await this.get(ctx, userId);
    await this.prisma.$transaction(async (tx) => {
      await this.assignRoleInternal(tx, ctx, userId, dto);
    });
    await this.audit.record({
      ctx,
      action: 'user.assign_role',
      resourceType: 'user',
      resourceId: userId,
      changes: { after: dto },
      requestId,
    });
    return this.get(ctx, userId);
  }
}
