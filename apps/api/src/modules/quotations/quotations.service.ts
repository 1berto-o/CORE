import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES,
  PERMISSIONS,
  QUOTATION_TRANSITIONS,
  QuotationStatusCode,
} from '@core/contracts';
import { Prisma, QuotationStatus } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { applyHeaderDiscount, d, lineTotal } from '../../common/commercial/money';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreateQuotationDto } from './dto/quotation.dto';

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbers: DocumentNumberService,
    private readonly authorization: AuthorizationService,
  ) {}

  private assertTransition(from: QuotationStatusCode, to: QuotationStatusCode) {
    const allowed = QUOTATION_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
      throw new BadRequestException(`Invalid quotation transition ${from} -> ${to}`);
    }
  }

  private assertEditable(status: QuotationStatus) {
    if (!['DRAFT', 'REJECTED'].includes(status)) {
      throw new BadRequestException('Quotation cannot be edited in current status');
    }
  }

  private async buildItems(ctx: AuthContext, dto: CreateQuotationDto, tx: Prisma.TransactionClient) {
    if (!dto.items?.length) throw new BadRequestException('At least one item is required');
    const lines = [];
    let subtotal = d(0);
    let lineNumber = 1;
    for (const input of dto.items) {
      const item = await tx.catalogItem.findFirst({
        where: { id: input.catalogItemId, organizationId: ctx.organizationId, deletedAt: null, status: 'ACTIVE' },
        include: { unit: true },
      });
      if (!item) throw new BadRequestException(`Invalid catalog item ${input.catalogItemId}`);
      let unitPrice = input.unitPrice != null ? d(input.unitPrice) : item.referencePrice || d(0);
      if (dto.priceListId) {
        const price = await tx.priceListItem.findFirst({
          where: { priceListId: dto.priceListId, catalogItemId: item.id },
          orderBy: { minQuantity: 'desc' },
        });
        if (price && input.unitPrice == null) unitPrice = price.unitPrice;
      }
      const discountPercent = d(input.discountPercent ?? 0);
      if (discountPercent.greaterThan(0) && !ctx.permissions.includes(PERMISSIONS.COMMERCIAL_DISCOUNT)) {
        throw new ForbiddenException('Missing commercial.discount permission');
      }
      const quantity = d(input.quantity);
      const total = lineTotal(quantity, unitPrice, discountPercent);
      subtotal = subtotal.plus(total);
      lines.push({
        catalogItemId: item.id,
        lineNumber: lineNumber++,
        itemCode: item.code,
        itemName: item.name,
        itemType: item.type,
        unitCode: item.unit.code,
        quantity,
        unitPrice,
        discountPercent,
        lineTotal: total,
        notes: input.notes,
      });
    }
    const headerDiscountPercent = d(dto.discountPercent ?? 0);
    const headerDiscountAmount = d(dto.discountAmount ?? 0);
    if (
      (headerDiscountPercent.greaterThan(0) || headerDiscountAmount.greaterThan(0)) &&
      !ctx.permissions.includes(PERMISSIONS.COMMERCIAL_DISCOUNT)
    ) {
      throw new ForbiddenException('Missing commercial.discount permission');
    }
    const { total } = applyHeaderDiscount(subtotal, headerDiscountPercent, headerDiscountAmount);
    return { lines, subtotal, total, headerDiscountPercent, headerDiscountAmount };
  }

  async create(ctx: AuthContext, dto: CreateQuotationDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.quotation.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) {
        if (existing.organizationId !== ctx.organizationId) throw new ConflictException('Idempotency key conflict');
        return this.get(ctx, existing.id);
      }
    }
    const companyId = dto.companyId || ctx.companyId;
    if (!companyId) throw new BadRequestException('companyId required');
    await this.authorization.assertCompanyAccess(ctx.userId, ctx.organizationId, companyId);
    if (dto.branchId) {
      await this.authorization.assertBranchAccess(ctx.userId, ctx.organizationId, companyId, dto.branchId);
    }
    const partner = await this.prisma.businessPartner.findFirst({
      where: { id: dto.partnerId, organizationId: ctx.organizationId, isCustomer: true, deletedAt: null, status: 'ACTIVE' },
    });
    if (!partner) throw new BadRequestException('Customer not found');

    return this.prisma.$transaction(async (tx) => {
      const built = await this.buildItems(ctx, dto, tx);
      const number = await this.numbers.next(ctx.organizationId, companyId, 'QUOTATION', tx);
      const paymentTerm = dto.paymentTermId
        ? await tx.paymentTerm.findFirst({
            where: { id: dto.paymentTermId, organizationId: ctx.organizationId },
            include: { schedule: true },
          })
        : null;
      const quotation = await tx.quotation.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId || ctx.branchId || null,
          partnerId: partner.id,
          number,
          status: 'DRAFT',
          priceListId: dto.priceListId,
          paymentTermId: dto.paymentTermId,
          validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
          notes: dto.notes,
          discountPercent: built.headerDiscountPercent,
          discountAmount: built.headerDiscountAmount,
          subtotalAmount: built.subtotal,
          totalAmount: built.total,
          partnerSnapshot: {
            id: partner.id,
            document: partner.document,
            legalName: partner.legalName,
            tradeName: partner.tradeName,
          },
          paymentSnapshot: paymentTerm
            ? { id: paymentTerm.id, code: paymentTerm.code, name: paymentTerm.name, schedule: paymentTerm.schedule }
            : {},
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          items: { create: built.lines },
          history: { create: { fromStatus: null, toStatus: 'DRAFT', actorUserId: ctx.userId, reason: 'created' } },
        },
        include: { items: true, history: true, partner: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.QUOTATION_CREATED,
        aggregateType: 'quotation',
        aggregateId: quotation.id,
        payload: { number: quotation.number, total: quotation.totalAmount.toString() },
        idempotencyKey: `quotation.created:${quotation.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'quotation.create',
        resourceType: 'quotation',
        resourceId: quotation.id,
        changes: { after: { number: quotation.number, total: quotation.totalAmount.toString() } },
        requestId,
        tx,
      });
      return quotation;
    });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.QuotationWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.search
        ? { OR: [{ number: { contains: query.search, mode: 'insensitive' } }, { notes: { contains: query.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.quotation.count({ where }),
      this.prisma.quotation.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'number', 'totalAmount'], 'createdAt'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { partner: { select: { id: true, legalName: true, document: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        items: { orderBy: { lineNumber: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
        partner: true,
        paymentTerm: { include: { schedule: true } },
        convertedOrder: { select: { id: true, number: true, status: true } },
      },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');
    return quotation;
  }

  async transition(
    ctx: AuthContext,
    id: string,
    toStatus: QuotationStatusCode,
    reason?: string,
    requestId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!quotation) throw new NotFoundException('Quotation not found');
      this.assertTransition(quotation.status as QuotationStatusCode, toStatus);
      if (toStatus === 'ACCEPTED' || toStatus === 'CONVERTED') {
        if (quotation.validUntil && quotation.validUntil < new Date()) {
          await tx.quotation.update({ where: { id }, data: { status: 'EXPIRED' } });
          throw new BadRequestException('Quotation expired');
        }
      }
      const updated = await tx.quotation.update({
        where: { id },
        data: { status: toStatus as QuotationStatus, version: { increment: 1 } },
        include: { items: true, history: true },
      });
      await tx.quotationStatusHistory.create({
        data: {
          quotationId: id,
          fromStatus: quotation.status,
          toStatus: toStatus as QuotationStatus,
          reason,
          actorUserId: ctx.userId,
        },
      });
      const eventMap: Partial<Record<QuotationStatusCode, string>> = {
        APPROVED: EVENT_TYPES.QUOTATION_APPROVED,
        REJECTED: EVENT_TYPES.QUOTATION_REJECTED,
        CANCELLED: EVENT_TYPES.QUOTATION_CANCELLED,
      };
      const eventType = eventMap[toStatus];
      if (eventType) {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType,
          aggregateType: 'quotation',
          aggregateId: id,
          payload: { toStatus, reason },
          idempotencyKey: `quotation.${toStatus.toLowerCase()}:${id}:${quotation.version + 1}`,
          tx,
        });
      }
      await this.audit.record({
        ctx,
        action: `quotation.${toStatus.toLowerCase()}`,
        resourceType: 'quotation',
        resourceId: id,
        changes: { from: quotation.status, to: toStatus, reason },
        requestId,
        tx,
      });
      return updated;
    });
  }
}
