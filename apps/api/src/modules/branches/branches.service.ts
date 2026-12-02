import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { BranchesQueryDto, buildPagination, normalizePagination, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { EntitlementService } from '../control-plane/entitlement.service';
import { OutboxService } from '../outbox/outbox.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly entitlements: EntitlementService,
  ) {}

  async create(ctx: AuthContext, dto: CreateBranchDto, requestId?: string) {
    await this.entitlements.assertResourceLimit(ctx.organizationId, 'branches');
    const company = await this.prisma.company.findFirst({
      where: { id: dto.companyId, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!company) throw new NotFoundException('Company not found in tenant');

    const exists = await this.prisma.branch.findFirst({
      where: { companyId: dto.companyId, code: dto.code, deletedAt: null },
    });
    if (exists) throw new ConflictException('Branch code already exists for company');

    return this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          code: dto.code,
          name: dto.name,
          email: dto.email,
          phone: dto.phone,
          street: dto.street,
          number: dto.number,
          complement: dto.complement,
          district: dto.district,
          city: dto.city,
          state: dto.state,
          postalCode: dto.postalCode,
          isHeadquarters: dto.isHeadquarters ?? false,
        },
      });
      await tx.branchMembership.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          branchId: branch.id,
          userId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.BRANCH_CREATED,
        aggregateType: 'branch',
        aggregateId: branch.id,
        payload: { name: branch.name, code: branch.code, companyId: branch.companyId },
        idempotencyKey: `branch.created:${branch.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'branch.create',
        resourceType: 'branch',
        resourceId: branch.id,
        changes: { after: { name: branch.name, code: branch.code } },
        requestId,
        tx,
      });
      return branch;
    });
  }

  async list(ctx: AuthContext, query: BranchesQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.BranchWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.branch.count({ where }),
      this.prisma.branch.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'name', 'code'], 'name'),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  async update(ctx: AuthContext, id: string, dto: UpdateBranchDto, requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.branch.update({
      where: { id },
      data: {
        code: dto.code,
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        street: dto.street,
        number: dto.number,
        complement: dto.complement,
        district: dto.district,
        city: dto.city,
        state: dto.state,
        postalCode: dto.postalCode,
        isHeadquarters: dto.isHeadquarters,
        status: dto.status,
      },
    });
    await this.audit.record({
      ctx,
      action: 'branch.update',
      resourceType: 'branch',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE', requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.branch.update({ where: { id }, data: { status } });
    await this.audit.record({
      ctx,
      action: status === 'ACTIVE' ? 'branch.activate' : 'branch.deactivate',
      resourceType: 'branch',
      resourceId: id,
      requestId,
    });
    return updated;
  }
}
