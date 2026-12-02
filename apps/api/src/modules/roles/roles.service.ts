import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ALL_PERMISSIONS, PLATFORM_ONLY_PERMISSIONS } from '@core/contracts';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertAssignable(ctx: AuthContext, permissions: string[]) {
    const unknown = permissions.filter((p) => !ALL_PERMISSIONS.includes(p as never));
    if (unknown.length) throw new BadRequestException(`Unknown permissions: ${unknown.join(', ')}`);
    const platformRestricted = permissions.filter((p) =>
      PLATFORM_ONLY_PERMISSIONS.includes(p as never),
    );
    if (platformRestricted.length) {
      throw new ForbiddenException(
        `Platform-only permissions cannot be assigned to organization roles: ${platformRestricted.join(', ')}`,
      );
    }
    const missing = permissions.filter((p) => !ctx.permissions.includes(p as never));
    if (missing.length) {
      throw new ForbiddenException(`Cannot grant permissions you lack: ${missing.join(', ')}`);
    }
  }

  async listPermissions() {
    return this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { action: 'asc' }] });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = {
      OR: [{ organizationId: ctx.organizationId }, { organizationId: null, isSystem: true }],
      ...(query.search
        ? {
            AND: [
              {
                OR: [
                  { name: { contains: query.search, mode: 'insensitive' as const } },
                  { code: { contains: query.search, mode: 'insensitive' as const } },
                ],
              },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.role.count({ where }),
      this.prisma.role.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'name', 'code'], 'name'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          rolePermissions: { include: { permission: true } },
        },
      }),
    ]);
    return {
      data: data.map((r) => ({
        ...r,
        permissions: r.rolePermissions.map((rp) => rp.permission.code),
        rolePermissions: undefined,
      })),
      meta: buildPagination(page, pageSize, total),
    };
  }

  async create(ctx: AuthContext, dto: CreateRoleDto, requestId?: string) {
    this.assertAssignable(ctx, dto.permissions);
    const exists = await this.prisma.role.findFirst({
      where: { organizationId: ctx.organizationId, code: dto.code },
    });
    if (exists) throw new ConflictException('Role code already exists');

    const perms = await this.prisma.permission.findMany({ where: { code: { in: dto.permissions } } });
    const role = await this.prisma.role.create({
      data: {
        organizationId: ctx.organizationId,
        code: dto.code,
        name: dto.name,
        description: dto.description,
        isSystem: false,
        rolePermissions: {
          create: perms.map((p) => ({ permissionId: p.id })),
        },
      },
      include: { rolePermissions: { include: { permission: true } } },
    });
    await this.audit.record({
      ctx,
      action: 'role.create',
      resourceType: 'role',
      resourceId: role.id,
      changes: { after: { code: role.code, permissions: dto.permissions } },
      requestId,
    });
    return {
      ...role,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
    };
  }

  async update(ctx: AuthContext, id: string, dto: UpdateRoleDto, requestId?: string) {
    const role = await this.prisma.role.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new ForbiddenException('System roles cannot be modified');
    if (dto.permissions) this.assertAssignable(ctx, dto.permissions);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.permissions) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        const perms = await tx.permission.findMany({ where: { code: { in: dto.permissions } } });
        await tx.rolePermission.createMany({
          data: perms.map((p) => ({ roleId: id, permissionId: p.id })),
        });
      }
      return tx.role.update({
        where: { id },
        data: { name: dto.name, description: dto.description },
        include: { rolePermissions: { include: { permission: true } } },
      });
    });
    await this.audit.record({
      ctx,
      action: 'role.update',
      resourceType: 'role',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return {
      ...updated,
      permissions: updated.rolePermissions.map((rp) => rp.permission.code),
    };
  }
}
