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
  SALES_ORDER_TRANSITIONS,
  SalesOrderStatusCode,
} from '@core/contracts';
import { Prisma, SalesOrderStatus } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { applyHeaderDiscount, d, lineTotal } from '../../common/commercial/money';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { InventoryService } from '../inventory/inventory.service';
import { OutboxService } from '../outbox/outbox.service';
import { CreateSalesOrderDto } from './dto/sales-order.dto';

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbers: DocumentNumberService,
    private readonly authorization: AuthorizationService,
    private readonly inventory: InventoryService,
  ) {}

  private assertTransition(from: SalesOrderStatusCode, to: SalesOrderStatusCode) {
    const allowed = SALES_ORDER_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
      throw new BadRequestException(`Invalid sales order transition ${from} -> ${to}`);
    }
  }

  private async buildItems(ctx: AuthContext, dto: CreateSalesOrderDto, tx: Prisma.TransactionClient) {
    if (!dto.items?.length) throw new BadRequestException('At least one item is required');
    const lines = [];
    let subtotal = d(0);
    let lineNumber = 1;
    for (const input of dto.items) {
      const item = await tx.catalogItem.findFirst({
        where: {
          id: input.catalogItemId,
          organizationId: ctx.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
        },
        include: { unit: true },
      });
      if (!item) throw new BadRequestException(`Invalid catalog item ${input.catalogItemId}`);
      let unitPrice = input.unitPrice != null ? d(input.unitPrice) : item.referencePrice || d(0);
      if (dto.priceListId) {
        const price = await tx.priceListItem.findFirst({
          where: { priceListId: dto.priceListId, catalogItemId: item.id },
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

  async create(ctx: AuthContext, dto: CreateSalesOrderDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.salesOrder.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) {
        if (existing.organizationId !== ctx.organizationId) throw new ConflictException('Idempotency key conflict');
        return this.get(ctx, existing.id);
      }
    }
    const companyId = dto.companyId || ctx.companyId;
    if (!companyId) throw new BadRequestException('companyId required');
    await this.authorization.assertCompanyAccess(ctx.userId, ctx.organizationId, companyId);
    const partner = await this.prisma.businessPartner.findFirst({
      where: {
        id: dto.partnerId,
        organizationId: ctx.organizationId,
        isCustomer: true,
        deletedAt: null,
        status: 'ACTIVE',
      },
    });
    if (!partner) throw new BadRequestException('Customer not found');

    return this.prisma.$transaction(async (tx) => {
      const built = await this.buildItems(ctx, dto, tx);
      const number = await this.numbers.next(ctx.organizationId, companyId, 'SALES_ORDER', tx);
      const paymentTerm = dto.paymentTermId
        ? await tx.paymentTerm.findFirst({
            where: { id: dto.paymentTermId, organizationId: ctx.organizationId },
            include: { schedule: true },
          })
        : null;
      const order = await tx.salesOrder.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId || ctx.branchId || null,
          partnerId: partner.id,
          number,
          status: 'DRAFT',
          priceListId: dto.priceListId,
          paymentTermId: dto.paymentTermId,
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
          history: {
            create: { fromStatus: null, toStatus: 'DRAFT', actorUserId: ctx.userId, reason: 'created' },
          },
        },
        include: { items: true, history: true, partner: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.SALES_ORDER_CREATED,
        aggregateType: 'sales_order',
        aggregateId: order.id,
        payload: { number: order.number, total: order.totalAmount.toString() },
        idempotencyKey: `sales_order.created:${order.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'sales_order.create',
        resourceType: 'sales_order',
        resourceId: order.id,
        changes: { after: { number: order.number } },
        requestId,
        tx,
      });
      return order;
    });
  }

  async convertFromQuotation(ctx: AuthContext, quotationId: string, reason?: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id: quotationId, organizationId: ctx.organizationId },
        include: { items: true, paymentTerm: { include: { schedule: true } }, convertedOrder: true },
      });
      if (!quotation) throw new NotFoundException('Quotation not found');
      if (quotation.convertedOrder) {
        throw new ConflictException('Quotation already converted');
      }
      if (!['APPROVED', 'SENT', 'ACCEPTED'].includes(quotation.status)) {
        throw new BadRequestException('Quotation must be approved/sent/accepted to convert');
      }
      if (quotation.validUntil && quotation.validUntil < new Date()) {
        await tx.quotation.update({ where: { id: quotationId }, data: { status: 'EXPIRED' } });
        throw new BadRequestException('Quotation expired');
      }

      const number = await this.numbers.next(
        ctx.organizationId,
        quotation.companyId,
        'SALES_ORDER',
        tx,
      );
      const order = await tx.salesOrder.create({
        data: {
          organizationId: quotation.organizationId,
          companyId: quotation.companyId,
          branchId: quotation.branchId,
          partnerId: quotation.partnerId,
          quotationId: quotation.id,
          number,
          status: 'DRAFT',
          currency: quotation.currency,
          priceListId: quotation.priceListId,
          paymentTermId: quotation.paymentTermId,
          notes: quotation.notes,
          discountPercent: quotation.discountPercent,
          discountAmount: quotation.discountAmount,
          subtotalAmount: quotation.subtotalAmount,
          totalAmount: quotation.totalAmount,
          partnerSnapshot: quotation.partnerSnapshot as Prisma.InputJsonValue,
          paymentSnapshot: quotation.paymentSnapshot as Prisma.InputJsonValue,
          createdById: ctx.userId,
          idempotencyKey: `convert:${quotation.id}`,
          items: {
            create: quotation.items.map((i) => ({
              catalogItemId: i.catalogItemId,
              lineNumber: i.lineNumber,
              itemCode: i.itemCode,
              itemName: i.itemName,
              itemType: i.itemType,
              unitCode: i.unitCode,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              discountPercent: i.discountPercent,
              lineTotal: i.lineTotal,
              notes: i.notes,
            })),
          },
          history: {
            create: {
              fromStatus: null,
              toStatus: 'DRAFT',
              actorUserId: ctx.userId,
              reason: reason || `converted from ${quotation.number}`,
            },
          },
        },
        include: { items: true, history: true },
      });

      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: 'CONVERTED', version: { increment: 1 } },
      });
      await tx.quotationStatusHistory.create({
        data: {
          quotationId: quotation.id,
          fromStatus: quotation.status,
          toStatus: 'CONVERTED',
          reason: reason || `order ${order.number}`,
          actorUserId: ctx.userId,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.QUOTATION_CONVERTED,
        aggregateType: 'quotation',
        aggregateId: quotation.id,
        payload: { salesOrderId: order.id, salesOrderNumber: order.number },
        idempotencyKey: `quotation.converted:${quotation.id}`,
        tx,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.SALES_ORDER_CREATED,
        aggregateType: 'sales_order',
        aggregateId: order.id,
        payload: { fromQuotationId: quotation.id, number: order.number },
        idempotencyKey: `sales_order.created:${order.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'quotation.convert',
        resourceType: 'quotation',
        resourceId: quotation.id,
        changes: { after: { salesOrderId: order.id, salesOrderNumber: order.number } },
        requestId,
        tx,
      });
      return order;
    });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.SalesOrderWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.search ? { number: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.salesOrder.count({ where }),
      this.prisma.salesOrder.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'number', 'totalAmount'], 'createdAt'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          partner: { select: { id: true, legalName: true, document: true } },
          quotation: { select: { id: true, number: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        items: { orderBy: { lineNumber: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
        partner: true,
        paymentTerm: { include: { schedule: true } },
        quotation: { select: { id: true, number: true, status: true } },
      },
    });
    if (!order) throw new NotFoundException('Sales order not found');
    return order;
  }

  async transition(
    ctx: AuthContext,
    id: string,
    toStatus: SalesOrderStatusCode,
    reason?: string,
    requestId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!order) throw new NotFoundException('Sales order not found');
      this.assertTransition(order.status as SalesOrderStatusCode, toStatus);
      if (['CONFIRMED', 'APPROVED', 'IN_FULFILLMENT', 'COMPLETED'].includes(order.status) && toStatus === 'DRAFT') {
        throw new BadRequestException('Cannot reopen confirmed commercial documents');
      }
      if (toStatus === 'CONFIRMED') {
        await this.inventory.reserveForSalesOrder(ctx, id, order.fulfillWarehouseId, tx);
      }
      if (toStatus === 'CANCELLED' && ['CONFIRMED', 'IN_FULFILLMENT', 'APPROVED'].includes(order.status)) {
        await this.inventory.releaseReservationsForOrder(ctx, id, tx);
      }

      const updated = await tx.salesOrder.update({
        where: { id },
        data: {
          status: toStatus as SalesOrderStatus,
          version: { increment: 1 },
          confirmedAt: toStatus === 'CONFIRMED' ? new Date() : order.confirmedAt,
        },
        include: { items: true, history: true, stockReservations: true },
      });
      await tx.salesOrderStatusHistory.create({
        data: {
          salesOrderId: id,
          fromStatus: order.status,
          toStatus: toStatus as SalesOrderStatus,
          reason,
          actorUserId: ctx.userId,
        },
      });
      const eventMap: Partial<Record<SalesOrderStatusCode, string>> = {
        APPROVED: EVENT_TYPES.SALES_ORDER_APPROVED,
        CONFIRMED: EVENT_TYPES.SALES_ORDER_CONFIRMED,
        CANCELLED: EVENT_TYPES.SALES_ORDER_CANCELLED,
      };
      const eventType = eventMap[toStatus];
      if (eventType) {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType,
          aggregateType: 'sales_order',
          aggregateId: id,
          payload: { toStatus, reason },
          idempotencyKey: `sales_order.${toStatus.toLowerCase()}:${id}:${order.version + 1}`,
          tx,
        });
      }
      await this.audit.record({
        ctx,
        action: `sales_order.${toStatus.toLowerCase()}`,
        resourceType: 'sales_order',
        resourceId: id,
        changes: { from: order.status, to: toStatus, reason },
        requestId,
        tx,
      });
      return updated;
    });
  }
}
