import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, normalizePagination, PaginationQueryDto, PartnersQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { isValidCnpj, isValidCpf, onlyDigits } from '../../common/utils/document.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreatePartnerDto, UpdatePartnerDto } from './dto/partner.dto';

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private validateDocument(personType: string, document: string) {
    const digits = onlyDigits(document);
    if (personType === 'INDIVIDUAL') {
      if (!isValidCpf(digits)) throw new BadRequestException('Invalid CPF');
    } else if (!isValidCnpj(digits)) {
      throw new BadRequestException('Invalid CNPJ');
    }
    return digits;
  }

  async create(ctx: AuthContext, dto: CreatePartnerDto, requestId?: string, role?: 'customer'|'supplier') {
    const isCustomer = role === 'customer' ? true : dto.isCustomer ?? false;
    const isSupplier = role === 'supplier' ? true : dto.isSupplier ?? false;
    if (!isCustomer && !isSupplier) throw new BadRequestException('Partner must be customer and/or supplier');
    const document = this.validateDocument(dto.personType, dto.document);
    const exists = await this.prisma.businessPartner.findFirst({
      where: { organizationId: ctx.organizationId, document, deletedAt: null },
    });
    if (exists) throw new ConflictException('Document already registered in organization');

    return this.prisma.$transaction(async (tx) => {
      const partner = await tx.businessPartner.create({
        data: {
          organizationId: ctx.organizationId,
          personType: dto.personType,
          document,
          legalName: dto.legalName,
          tradeName: dto.tradeName,
          fullName: dto.fullName || (dto.personType === 'INDIVIDUAL' ? dto.legalName : null),
          stateRegistration: dto.stateRegistration,
          municipalRegistration: dto.municipalRegistration,
          email: dto.email,
          phone: dto.phone,
          mobile: dto.mobile,
          notes: dto.notes,
          isCustomer,
          isSupplier,
          categoryId: dto.categoryId,
          addresses: dto.addresses?.length
            ? { create: dto.addresses.map((a) => ({ ...a, type: a.type || 'PRIMARY' })) }
            : undefined,
          contacts: dto.contacts?.length
            ? { create: dto.contacts.map((c) => ({ ...c, type: c.type || 'COMMERCIAL' })) }
            : undefined,
        },
        include: { addresses: true, contacts: true, category: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.PARTNER_CREATED,
        aggregateType: 'business_partner',
        aggregateId: partner.id,
        payload: { document: partner.document, isCustomer, isSupplier },
        idempotencyKey: `partner.created:${partner.id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'partner.create', resourceType: 'business_partner', resourceId: partner.id,
        changes: { after: { document, legalName: dto.legalName, isCustomer, isSupplier } },
        requestId, tx,
      });
      return partner;
    });
  }

  async list(ctx: AuthContext, query: PartnersQueryDto | (PaginationQueryDto & { role?: string })) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.BusinessPartnerWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(query.role === 'customer' ? { isCustomer: true } : {}),
      ...(query.role === 'supplier' ? { isSupplier: true } : {}),
      ...(query.search
        ? { OR: [
            { legalName: { contains: query.search, mode: 'insensitive' } },
            { tradeName: { contains: query.search, mode: 'insensitive' } },
            { document: { contains: onlyDigits(query.search) || query.search } },
          ] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.businessPartner.count({ where }),
      this.prisma.businessPartner.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt','legalName'], 'legalName'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { category: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const partner = await this.prisma.businessPartner.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: { addresses: true, contacts: true, category: true },
    });
    if (!partner) throw new NotFoundException('Partner not found');
    return partner;
  }

  async update(ctx: AuthContext, id: string, dto: UpdatePartnerDto, requestId?: string) {
    await this.get(ctx, id);
    const data: Prisma.BusinessPartnerUpdateInput = {
      legalName: dto.legalName,
      tradeName: dto.tradeName,
      fullName: dto.fullName,
      stateRegistration: dto.stateRegistration,
      municipalRegistration: dto.municipalRegistration,
      email: dto.email,
      phone: dto.phone,
      mobile: dto.mobile,
      notes: dto.notes,
      isCustomer: dto.isCustomer,
      isSupplier: dto.isSupplier,
      status: dto.status,
    };
    if (dto.document && dto.personType) {
      (data as any).document = this.validateDocument(dto.personType, dto.document);
      data.personType = dto.personType;
    }
    if (dto.categoryId !== undefined) {
      data.category = dto.categoryId ? { connect: { id: dto.categoryId } } : { disconnect: true };
    }
    const updated = await this.prisma.businessPartner.update({
      where: { id },
      data,
      include: { addresses: true, contacts: true },
    });
    await this.audit.record({
      ctx, action: 'partner.update', resourceType: 'business_partner', resourceId: id,
      changes: { after: dto }, requestId,
    });
    return updated;
  }

  async disable(ctx: AuthContext, id: string, requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.businessPartner.update({
      where: { id }, data: { status: 'INACTIVE' },
    });
    await this.audit.record({
      ctx, action: 'partner.disable', resourceType: 'business_partner', resourceId: id, requestId,
    });
    return updated;
  }
}
