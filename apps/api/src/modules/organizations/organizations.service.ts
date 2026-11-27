import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES, PERMISSIONS } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreateOrganizationDto, UpdateOrganizationDto } from './dto/organization.dto';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async create(ctx: AuthContext, dto: CreateOrganizationDto, requestId?: string) {
    const existing = await this.prisma.organization.findUnique({ where: { slug: dto.slug } });
    if (existing) throw new ConflictException('Organization slug already exists');

    const org = await this.prisma.$transaction(async (tx) => {
      const created = await tx.organization.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          legalName: dto.legalName,
          document: dto.document,
          settings: (dto.settings || {}) as Prisma.InputJsonValue,
        },
      });
      await tx.organizationMembership.create({
        data: { organizationId: created.id, userId: ctx.userId, isDefault: false },
      });
      // Assign org_admin role if present in this org or create scoped admin later via seed pattern
      await this.outbox.enqueue({
        organizationId: created.id,
        eventType: EVENT_TYPES.ORGANIZATION_CREATED,
        aggregateType: 'organization',
        aggregateId: created.id,
        payload: { name: created.name, slug: created.slug },
        idempotencyKey: `organization.created:${created.id}`,
        tx,
      });
      await this.audit.record({
        ctx: { ...ctx, organizationId: created.id },
        action: 'organization.create',
        resourceType: 'organization',
        resourceId: created.id,
        changes: { after: { name: created.name, slug: created.slug } },
        requestId,
        tx,
      });
      return created;
    });
    return org;
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const memberships = await this.prisma.organizationMembership.findMany({
      where: { userId: ctx.userId, status: 'ACTIVE' },
      select: { organizationId: true },
    });
    const ids = memberships.map((m) => m.organizationId);
    const where: Prisma.OrganizationWhereInput = {
      id: { in: ids },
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
    const [total, data] = await this.prisma.$transaction([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'name', 'slug'], 'name'),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { userId: ctx.userId, organizationId: id, status: 'ACTIVE' },
    });
    if (!membership) throw new NotFoundException('Organization not found');
    const org = await this.prisma.organization.findFirst({ where: { id, deletedAt: null } });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async update(ctx: AuthContext, id: string, dto: UpdateOrganizationDto, requestId?: string) {
    if (id !== ctx.organizationId && !ctx.permissions.includes(PERMISSIONS.ORGANIZATIONS_UPDATE)) {
      throw new NotFoundException('Organization not found');
    }
    await this.get(ctx, id);
    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        name: dto.name,
        legalName: dto.legalName,
        document: dto.document,
        status: dto.status,
        settings: dto.settings as Prisma.InputJsonValue | undefined,
      },
    });
    await this.audit.record({
      ctx,
      action: 'organization.update',
      resourceType: 'organization',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE', requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.organization.update({ where: { id }, data: { status } });
    await this.audit.record({
      ctx,
      action: status === 'ACTIVE' ? 'organization.activate' : 'organization.deactivate',
      resourceType: 'organization',
      resourceId: id,
      requestId,
    });
    return updated;
  }
}
