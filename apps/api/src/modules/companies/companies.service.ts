import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { EntitlementService } from '../control-plane/entitlement.service';
import { OutboxService } from '../outbox/outbox.service';
import { CreateCompanyDto, normalizeCnpj, UpdateCompanyDto } from './dto/company.dto';

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly entitlements: EntitlementService,
  ) {}

  private tenantWhere(ctx: AuthContext) {
    return { organizationId: ctx.organizationId, deletedAt: null };
  }

  async create(ctx: AuthContext, dto: CreateCompanyDto, requestId?: string) {
    await this.entitlements.assertResourceLimit(ctx.organizationId, 'companies');
    const document = normalizeCnpj(dto.document);
    const exists = await this.prisma.company.findFirst({
      where: { organizationId: ctx.organizationId, document, deletedAt: null },
    });
    if (exists) throw new ConflictException('Company document already exists in organization');

    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          organizationId: ctx.organizationId,
          legalName: dto.legalName,
          tradeName: dto.tradeName,
          document,
          stateRegistration: dto.stateRegistration,
          municipalRegistration: dto.municipalRegistration,
          email: dto.email,
          phone: dto.phone,
          street: dto.street,
          number: dto.number,
          complement: dto.complement,
          district: dto.district,
          city: dto.city,
          state: dto.state,
          postalCode: dto.postalCode,
        },
      });
      await tx.companyMembership.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: company.id,
          userId: ctx.userId,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.COMPANY_CREATED,
        aggregateType: 'company',
        aggregateId: company.id,
        payload: { legalName: company.legalName, document: company.document },
        idempotencyKey: `company.created:${company.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'company.create',
        resourceType: 'company',
        resourceId: company.id,
        changes: { after: { legalName: company.legalName, document: company.document } },
        requestId,
        tx,
      });
      return company;
    });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.CompanyWhereInput = {
      ...this.tenantWhere(ctx),
      ...(query.search
        ? {
            OR: [
              { legalName: { contains: query.search, mode: 'insensitive' } },
              { tradeName: { contains: query.search, mode: 'insensitive' } },
              { document: { contains: query.search } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'legalName'], 'legalName'),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const company = await this.prisma.company.findFirst({ where: { id, ...this.tenantWhere(ctx) } });
    if (!company) throw new NotFoundException('Company not found');
    return company;
  }

  async update(ctx: AuthContext, id: string, dto: UpdateCompanyDto, requestId?: string) {
    await this.get(ctx, id);
    const data: Prisma.CompanyUpdateInput = {
      legalName: dto.legalName,
      tradeName: dto.tradeName,
      stateRegistration: dto.stateRegistration,
      municipalRegistration: dto.municipalRegistration,
      email: dto.email,
      phone: dto.phone,
      street: dto.street,
      number: dto.number,
      complement: dto.complement,
      district: dto.district,
      city: dto.city,
      state: dto.state,
      postalCode: dto.postalCode,
      status: dto.status,
    };
    if (dto.document) data.document = normalizeCnpj(dto.document);
    const updated = await this.prisma.company.update({ where: { id }, data });
    await this.audit.record({
      ctx,
      action: 'company.update',
      resourceType: 'company',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE', requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.company.update({ where: { id }, data: { status } });
    await this.audit.record({
      ctx,
      action: status === 'ACTIVE' ? 'company.activate' : 'company.deactivate',
      resourceType: 'company',
      resourceId: id,
      requestId,
    });
    return updated;
  }
}
