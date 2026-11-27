import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { StockLedgerService } from '../../common/inventory/stock-ledger.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CompletePickDto, CreatePickListDto, CreateShipmentDto } from './dto/fulfillment.dto';

@Injectable()
export class FulfillmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly ledger: StockLedgerService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async listOpenOrders(ctx: AuthContext) {
    return this.prisma.salesOrder.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: { in: ['CONFIRMED', 'IN_FULFILLMENT'] },
      },
      orderBy: { confirmedAt: 'asc' },
      include: {
        partner: { select: { legalName: true } },
        items: true,
        stockReservations: { where: { status: 'ACTIVE' } },
      },
    });
  }

  async createPickList(ctx: AuthContext, dto: CreatePickListDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.pickList.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) return this.getPick(ctx, ex.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: dto.salesOrderId, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Sales order not found');
      if (!['CONFIRMED', 'IN_FULFILLMENT'].includes(order.status)) {
        throw new BadRequestException('Order not ready for picking');
      }
      const number = await this.numbers.next(ctx.organizationId, order.companyId, 'PICK_LIST', tx);
      const items = order.items
        .filter((i) => i.itemType === 'PRODUCT' && i.catalogItemId)
        .map((i) => ({
          catalogItemId: i.catalogItemId!,
          quantity: i.quantity,
          itemCode: i.itemCode,
          itemName: i.itemName,
        }));
      if (!items.length) throw new BadRequestException('No physical items to pick');
      const pick = await tx.pickList.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: order.companyId,
          salesOrderId: order.id,
          warehouseId: dto.warehouseId,
          number,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          status: 'IN_PROGRESS',
          items: { create: items },
        },
        include: { items: true },
      });
      if (order.status === 'CONFIRMED') {
        await tx.salesOrder.update({ where: { id: order.id }, data: { status: 'IN_FULFILLMENT', version: { increment: 1 } } });
        await tx.salesOrderStatusHistory.create({
          data: { salesOrderId: order.id, fromStatus: 'CONFIRMED', toStatus: 'IN_FULFILLMENT', actorUserId: ctx.userId },
        });
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.SALES_ORDER_FULFILLMENT,
          aggregateType: 'sales_order',
          aggregateId: order.id,
          payload: { pickListId: pick.id },
          idempotencyKey: `sales_order.in_fulfillment:${order.id}`,
          tx,
        });
      }
      await this.audit.record({
        ctx, action: 'picking.create', resourceType: 'pick_list', resourceId: pick.id,
        changes: { after: { number } }, requestId, tx,
      });
      return pick;
    });
  }

  async listPicks(ctx: AuthContext) {
    return this.prisma.pickList.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
      include: { salesOrder: { select: { number: true } }, warehouse: { select: { code: true, name: true } }, items: true },
    });
  }

  async getPick(ctx: AuthContext, id: string) {
    const p = await this.prisma.pickList.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, salesOrder: true, warehouse: true },
    });
    if (!p) throw new NotFoundException('Pick list not found');
    return p;
  }

  async completePick(ctx: AuthContext, id: string, dto: CompletePickDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const pick = await tx.pickList.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!pick) throw new NotFoundException('Pick list not found');
      if (pick.status === 'COMPLETED') throw new ConflictException('Already completed');
      for (const line of dto.items) {
        const item = pick.items.find((i) => i.catalogItemId === line.catalogItemId);
        if (!item) continue;
        if (d(line.quantityPicked).greaterThan(item.quantity)) {
          throw new BadRequestException('Picked qty exceeds requested');
        }
        await tx.pickListItem.update({
          where: { id: item.id },
          data: { quantityPicked: d(line.quantityPicked), notes: line.notes },
        });
      }
      const updated = await tx.pickList.update({
        where: { id },
        data: { status: 'COMPLETED', completedAt: new Date() },
        include: { items: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FULFILLMENT_PICKING_COMPLETED,
        aggregateType: 'pick_list',
        aggregateId: id,
        payload: { number: pick.number, salesOrderId: pick.salesOrderId },
        idempotencyKey: `fulfillment.picking_completed:${id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'picking.complete', resourceType: 'pick_list', resourceId: id,
        changes: { after: dto }, requestId, tx,
      });
      return updated;
    });
  }

  async createShipment(ctx: AuthContext, dto: CreateShipmentDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.shipment.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) return this.getShipment(ctx, ex.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: dto.salesOrderId, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Sales order not found');
      if (!['CONFIRMED', 'IN_FULFILLMENT'].includes(order.status)) {
        throw new BadRequestException('Order not shippable');
      }
      const number = await this.numbers.next(ctx.organizationId, order.companyId, 'SHIPMENT', tx);
      const items = [];
      for (const line of dto.items) {
        const soi = order.items.find((i) => i.catalogItemId === line.catalogItemId && i.itemType === 'PRODUCT');
        if (!soi) throw new BadRequestException(`Item ${line.catalogItemId} not on order`);
        items.push({
          catalogItemId: line.catalogItemId,
          quantity: d(line.quantity),
          itemCode: soi.itemCode,
          itemName: soi.itemName,
        });
      }
      const shipment = await tx.shipment.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: order.companyId,
          salesOrderId: order.id,
          warehouseId: dto.warehouseId,
          pickListId: dto.pickListId,
          number,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          shippedById: ctx.userId,
          items: { create: items },
        },
        include: { items: true },
      });
      if (order.status === 'CONFIRMED') {
        await tx.salesOrder.update({ where: { id: order.id }, data: { status: 'IN_FULFILLMENT', version: { increment: 1 } } });
        await tx.salesOrderStatusHistory.create({
          data: { salesOrderId: order.id, fromStatus: 'CONFIRMED', toStatus: 'IN_FULFILLMENT', actorUserId: ctx.userId },
        });
      }
      await this.audit.record({
        ctx, action: 'shipment.create', resourceType: 'shipment', resourceId: shipment.id,
        changes: { after: { number } }, requestId, tx,
      });
      return shipment;
    });
  }

  async listShipments(ctx: AuthContext) {
    return this.prisma.shipment.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
      include: { salesOrder: { select: { number: true } }, warehouse: { select: { code: true, name: true } }, items: true },
    });
  }

  async getShipment(ctx: AuthContext, id: string) {
    const s = await this.prisma.shipment.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, salesOrder: true, warehouse: true },
    });
    if (!s) throw new NotFoundException('Shipment not found');
    return s;
  }

  async confirmShipment(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!shipment) throw new NotFoundException('Shipment not found');
      if (shipment.status === 'CONFIRMED') throw new ConflictException('Already confirmed');
      if (shipment.status !== 'DRAFT') throw new BadRequestException('Invalid shipment status');

      const loc = await this.ledger.defaultStorageLocation(tx, shipment.warehouseId);

      for (const line of shipment.items) {
        const qty = d(line.quantity);
        // Consume reservation then ship physical
        const reservations = await tx.stockReservation.findMany({
          where: {
            salesOrderId: shipment.salesOrderId,
            catalogItemId: line.catalogItemId,
            status: 'ACTIVE',
          },
          orderBy: { createdAt: 'asc' },
        });
        let remaining = qty;
        for (const r of reservations) {
          if (remaining.lessThanOrEqualTo(0)) break;
          const open = d(r.quantity).minus(r.quantityConsumed);
          if (open.lessThanOrEqualTo(0)) continue;
          const take = open.lessThan(remaining) ? open : remaining;
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: shipment.companyId,
            warehouseId: r.warehouseId,
            locationId: r.locationId || loc.id,
            catalogItemId: line.catalogItemId,
            type: 'SHIPMENT',
            quantity: take,
            sourceDocType: 'SHIPMENT',
            sourceDocId: shipment.id,
            actorUserId: ctx.userId,
            idempotencyKey: `ship:${shipment.id}:${r.id}`,
            reason: `Shipment ${shipment.number}`,
            delta: { onHand: take.neg(), reserved: take.neg() },
          });
          const newConsumed = d(r.quantityConsumed).plus(take);
          const done = newConsumed.greaterThanOrEqualTo(r.quantity);
          await tx.stockReservation.update({
            where: { id: r.id },
            data: {
              quantityConsumed: newConsumed,
              status: done ? 'CONSUMED' : 'ACTIVE',
              releasedAt: done ? new Date() : null,
            },
          });
          remaining = remaining.minus(take);
        }
        if (remaining.greaterThan(0)) {
          throw new ConflictException(`Insufficient reservation for ${line.itemCode}`);
        }
      }

      const updated = await tx.shipment.update({
        where: { id },
        data: { status: 'CONFIRMED', confirmedAt: new Date() },
        include: { items: true },
      });

      // Complete order if all product qty shipped
      const order = await tx.salesOrder.findFirst({
        where: { id: shipment.salesOrderId },
        include: { items: true },
      });
      if (order) {
        const productLines = order.items.filter((i) => i.itemType === 'PRODUCT' && i.catalogItemId);
        const shipped = await tx.shipmentItem.groupBy({
          by: ['catalogItemId'],
          where: { shipment: { salesOrderId: order.id, status: 'CONFIRMED' } },
          _sum: { quantity: true },
        });
        const shippedMap = new Map(shipped.map((s) => [s.catalogItemId, d(s._sum.quantity ?? 0)]));
        const complete = productLines.every((l) =>
          (shippedMap.get(l.catalogItemId!) || d(0)).greaterThanOrEqualTo(l.quantity),
        );
        if (complete && order.status !== 'COMPLETED') {
          await tx.salesOrder.update({ where: { id: order.id }, data: { status: 'COMPLETED', version: { increment: 1 } } });
          await tx.salesOrderStatusHistory.create({
            data: {
              salesOrderId: order.id,
              fromStatus: order.status,
              toStatus: 'COMPLETED',
              actorUserId: ctx.userId,
              reason: `shipment ${shipment.number}`,
            },
          });
          await this.outbox.enqueue({
            organizationId: ctx.organizationId,
            eventType: EVENT_TYPES.SALES_ORDER_COMPLETED,
            aggregateType: 'sales_order',
            aggregateId: order.id,
            payload: { shipmentId: id },
            idempotencyKey: `sales_order.completed:${order.id}`,
            tx,
          });
        }
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INVENTORY_STOCK_DISPATCHED,
        aggregateType: 'shipment',
        aggregateId: id,
        payload: { number: shipment.number, salesOrderId: shipment.salesOrderId },
        idempotencyKey: `inventory.stock_dispatched:${id}`,
        tx,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED,
        aggregateType: 'shipment',
        aggregateId: id,
        payload: { number: shipment.number },
        idempotencyKey: `fulfillment.shipment_confirmed:${id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'shipment.confirm', resourceType: 'shipment', resourceId: id,
        changes: { after: { status: 'CONFIRMED' } }, requestId, tx,
      });
      return updated;
    });
  }
}
