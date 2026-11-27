import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { EVENT_TYPES, PURCHASE_ORDER_TRANSITIONS, PurchaseOrderStatusCode } from '@core/contracts';
import { Prisma, PurchaseOrderStatus } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { applyHeaderDiscount, d, lineTotal } from '../../common/commercial/money';
import { StockLedgerService } from '../../common/inventory/stock-ledger.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CreateGoodsReceiptDto, CreatePurchaseOrderDto, CreatePurchaseRequestDto,
} from './dto/purchasing.dto';

@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly ledger: StockLedgerService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private assertPo(from: PurchaseOrderStatusCode, to: PurchaseOrderStatusCode) {
    if (!(PURCHASE_ORDER_TRANSITIONS[from] || []).includes(to)) {
      throw new BadRequestException(`Invalid PO transition ${from} -> ${to}`);
    }
  }

  async createRequest(ctx: AuthContext, dto: CreatePurchaseRequestDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.purchaseRequest.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) return this.getRequest(ctx, ex.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'PURCHASE_REQUEST', tx);
      const items = [];
      for (const line of dto.items) {
        const item = await tx.catalogItem.findFirst({
          where: { id: line.catalogItemId, organizationId: ctx.organizationId, deletedAt: null },
          include: { unit: true },
        });
        if (!item) throw new BadRequestException('Invalid item');
        items.push({
          catalogItemId: item.id, quantity: d(line.quantity),
          itemCode: item.code, itemName: item.name, unitCode: item.unit.code, notes: line.notes,
        });
      }
      const req = await tx.purchaseRequest.create({
        data: {
          organizationId: ctx.organizationId, companyId: dto.companyId, branchId: dto.branchId,
          number, priority: dto.priority || 'NORMAL', justification: dto.justification,
          neededBy: dto.neededBy ? new Date(dto.neededBy) : null,
          requestedById: ctx.userId, idempotencyKey: dto.idempotencyKey,
          items: { create: items },
        },
        include: { items: true },
      });
      await this.audit.record({ ctx, action: 'purchase_request.create', resourceType: 'purchase_request', resourceId: req.id, changes: { after: { number } }, requestId, tx });
      return req;
    });
  }

  async listRequests(ctx: AuthContext) {
    return this.prisma.purchaseRequest.findMany({
      where: { organizationId: ctx.organizationId }, orderBy: { createdAt: 'desc' }, include: { items: true },
    });
  }

  async getRequest(ctx: AuthContext, id: string) {
    const r = await this.prisma.purchaseRequest.findFirst({
      where: { id, organizationId: ctx.organizationId }, include: { items: true },
    });
    if (!r) throw new NotFoundException('Purchase request not found');
    return r;
  }

  async createOrder(ctx: AuthContext, dto: CreatePurchaseOrderDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.purchaseOrder.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) return this.getOrder(ctx, ex.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const partner = await tx.businessPartner.findFirst({
        where: { id: dto.partnerId, organizationId: ctx.organizationId, isSupplier: true, deletedAt: null },
      });
      if (!partner) throw new BadRequestException('Invalid supplier');
      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'PURCHASE_ORDER', tx);
      let subtotal = d(0);
      const items = [];
      let lineNumber = 1;
      for (const line of dto.items) {
        const item = await tx.catalogItem.findFirst({
          where: { id: line.catalogItemId, organizationId: ctx.organizationId, deletedAt: null },
          include: { unit: true },
        });
        if (!item) throw new BadRequestException('Invalid item');
        const unitPrice = line.unitPrice != null ? d(line.unitPrice) : item.referencePrice || d(0);
        const discountPercent = d(line.discountPercent ?? 0);
        const total = lineTotal(d(line.quantity), unitPrice, discountPercent);
        subtotal = subtotal.plus(total);
        items.push({
          catalogItemId: item.id, lineNumber: lineNumber++, itemCode: item.code, itemName: item.name,
          itemType: item.type, unitCode: item.unit.code, quantity: d(line.quantity),
          unitPrice, discountPercent, lineTotal: total, notes: line.notes,
        });
      }
      const { discountTotal, total } = applyHeaderDiscount(subtotal, d(0), d(0));
      const payment = dto.paymentTermId
        ? await tx.paymentTerm.findFirst({ where: { id: dto.paymentTermId, organizationId: ctx.organizationId }, include: { schedule: true } })
        : null;
      const order = await tx.purchaseOrder.create({
        data: {
          organizationId: ctx.organizationId, companyId: dto.companyId, branchId: dto.branchId,
          partnerId: partner.id, number, paymentTermId: payment?.id,
          expectedAt: dto.expectedAt ? new Date(dto.expectedAt) : null, notes: dto.notes,
          subtotalAmount: subtotal, discountAmount: discountTotal, totalAmount: total,
          partnerSnapshot: { legalName: partner.legalName, document: partner.document },
          paymentSnapshot: payment ? { code: payment.code, name: payment.name, schedule: payment.schedule } : {},
          purchaseRequestId: dto.purchaseRequestId, idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          items: { create: items },
          history: { create: { toStatus: 'DRAFT', actorUserId: ctx.userId } },
        },
        include: { items: true, history: true, partner: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PURCHASING_PO_CREATED,
        aggregateType: 'purchase_order', aggregateId: order.id,
        payload: { number: order.number }, idempotencyKey: `purchasing.po_created:${order.id}`, tx,
      });
      await this.audit.record({ ctx, action: 'purchase_order.create', resourceType: 'purchase_order', resourceId: order.id, changes: { after: { number } }, requestId, tx });
      return order;
    });
  }

  async listOrders(ctx: AuthContext) {
    return this.prisma.purchaseOrder.findMany({
      where: { organizationId: ctx.organizationId }, orderBy: { createdAt: 'desc' },
      include: { partner: { select: { legalName: true, document: true } }, items: true },
    });
  }

  async getOrder(ctx: AuthContext, id: string) {
    const o = await this.prisma.purchaseOrder.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, history: true, partner: true, receipts: { include: { items: true } } },
    });
    if (!o) throw new NotFoundException('Purchase order not found');
    return o;
  }

  async transitionOrder(ctx: AuthContext, id: string, toStatus: PurchaseOrderStatusCode, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!order) throw new NotFoundException('Purchase order not found');
      this.assertPo(order.status as PurchaseOrderStatusCode, toStatus);
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: toStatus as PurchaseOrderStatus, version: { increment: 1 } },
        include: { items: true, history: true },
      });
      await tx.purchaseOrderHistory.create({
        data: { purchaseOrderId: id, fromStatus: order.status, toStatus: toStatus as PurchaseOrderStatus, actorUserId: ctx.userId },
      });
      if (toStatus === 'APPROVED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId, eventType: EVENT_TYPES.PURCHASING_PO_APPROVED,
          aggregateType: 'purchase_order', aggregateId: id,
          payload: { number: order.number }, idempotencyKey: `purchasing.po_approved:${id}`, tx,
        });
      }
      await this.audit.record({
        ctx, action: `purchase_order.${toStatus.toLowerCase()}`, resourceType: 'purchase_order',
        resourceId: id, changes: { from: order.status, to: toStatus }, requestId, tx,
      });
      return updated;
    });
  }

  async createReceipt(ctx: AuthContext, dto: CreateGoodsReceiptDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.goodsReceipt.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) return this.getReceipt(ctx, ex.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: dto.purchaseOrderId, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!po) throw new NotFoundException('Purchase order not found');
      if (!['SENT', 'PARTIALLY_RECEIVED'].includes(po.status)) {
        throw new BadRequestException('PO not receivable in current status');
      }
      const wh = await tx.warehouse.findFirst({
        where: { id: dto.warehouseId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!wh) throw new NotFoundException('Warehouse not found');
      const number = await this.numbers.next(ctx.organizationId, po.companyId, 'GOODS_RECEIPT', tx);
      const lines = [];
      for (const line of dto.items) {
        const poi = po.items.find((i) => i.id === line.purchaseOrderItemId);
        if (!poi || !poi.catalogItemId) throw new BadRequestException('Invalid PO item');
        if (poi.itemType !== 'PRODUCT') continue;
        const pending = d(poi.quantity).minus(poi.quantityReceived);
        const received = d(line.quantityReceived);
        const rejected = d(line.quantityRejected ?? 0);
        const quarantine = d(line.quantityQuarantine ?? 0);
        if (received.plus(rejected).plus(quarantine).greaterThan(pending)) {
          throw new BadRequestException(`Receipt exceeds pending qty for ${poi.itemCode}`);
        }
        lines.push({
          purchaseOrderItemId: poi.id, catalogItemId: poi.catalogItemId, locationId: line.locationId,
          quantityOrdered: poi.quantity, quantityReceived: received, quantityRejected: rejected,
          quantityQuarantine: quarantine, unitCost: poi.unitPrice,
          itemCode: poi.itemCode, itemName: poi.itemName, damageNotes: line.damageNotes,
        });
      }
      if (!lines.length) throw new BadRequestException('No receivable product lines');
      const receipt = await tx.goodsReceipt.create({
        data: {
          organizationId: ctx.organizationId, companyId: po.companyId, purchaseOrderId: po.id,
          warehouseId: wh.id, number, notes: dto.notes, idempotencyKey: dto.idempotencyKey,
          receivedById: ctx.userId, items: { create: lines },
        },
        include: { items: true },
      });
      await this.audit.record({
        ctx, action: 'goods_receipt.create', resourceType: 'goods_receipt', resourceId: receipt.id,
        changes: { after: { number } }, requestId, tx,
      });
      return receipt;
    });
  }

  async listReceipts(ctx: AuthContext) {
    return this.prisma.goodsReceipt.findMany({
      where: { organizationId: ctx.organizationId }, orderBy: { createdAt: 'desc' },
      include: { purchaseOrder: { select: { number: true } }, warehouse: { select: { code: true, name: true } }, items: true },
    });
  }

  async getReceipt(ctx: AuthContext, id: string) {
    const r = await this.prisma.goodsReceipt.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, purchaseOrder: true, warehouse: true },
    });
    if (!r) throw new NotFoundException('Goods receipt not found');
    return r;
  }

  async confirmReceipt(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.goodsReceipt.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true, purchaseOrder: { include: { items: true } } },
      });
      if (!receipt) throw new NotFoundException('Goods receipt not found');
      if (receipt.status === 'CONFIRMED') throw new ConflictException('Receipt already confirmed');
      if (receipt.status !== 'DRAFT') throw new BadRequestException('Invalid receipt status');

      for (const line of receipt.items) {
        const accepted = d(line.quantityReceived);
        if (accepted.greaterThan(0)) {
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId, companyId: receipt.companyId,
            warehouseId: receipt.warehouseId, locationId: line.locationId,
            catalogItemId: line.catalogItemId, type: 'RECEIPT', quantity: accepted,
            unitCost: line.unitCost, applyMovingAverage: true,
            sourceDocType: 'GOODS_RECEIPT', sourceDocId: receipt.id,
            actorUserId: ctx.userId, idempotencyKey: `gr-in:${receipt.id}:${line.id}`,
            reason: `Receipt ${receipt.number}`, delta: { onHand: accepted },
          });
        }
        const quarantine = d(line.quantityQuarantine);
        if (quarantine.greaterThan(0)) {
          const qLoc = await tx.warehouseLocation.findFirst({
            where: { warehouseId: receipt.warehouseId, kind: 'QUARANTINE', status: 'ACTIVE' },
          });
          if (!qLoc) throw new BadRequestException('Quarantine location missing');
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId, companyId: receipt.companyId,
            warehouseId: receipt.warehouseId, locationId: qLoc.id,
            catalogItemId: line.catalogItemId, type: 'BLOCK', quantity: quarantine,
            unitCost: line.unitCost, sourceDocType: 'GOODS_RECEIPT', sourceDocId: receipt.id,
            actorUserId: ctx.userId, idempotencyKey: `gr-qua:${receipt.id}:${line.id}`,
            reason: line.damageNotes || 'Quarantine', delta: { onHand: quarantine, blocked: quarantine },
          });
        }
        if (line.purchaseOrderItemId) {
          const poi = await tx.purchaseOrderItem.findUnique({ where: { id: line.purchaseOrderItemId } });
          if (poi) {
            await tx.purchaseOrderItem.update({
              where: { id: line.purchaseOrderItemId },
              data: { quantityReceived: d(poi.quantityReceived).plus(accepted) },
            });
          }
        }
      }

      const poItems = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: receipt.purchaseOrderId } });
      const allReceived = poItems.every((i) => d(i.quantityReceived).greaterThanOrEqualTo(i.quantity) || i.itemType === 'SERVICE');
      const anyReceived = poItems.some((i) => d(i.quantityReceived).greaterThan(0));
      let nextStatus: PurchaseOrderStatus = receipt.purchaseOrder.status;
      if (allReceived) nextStatus = 'RECEIVED';
      else if (anyReceived) nextStatus = 'PARTIALLY_RECEIVED';
      else nextStatus = receipt.purchaseOrder.status;

      if (nextStatus !== receipt.purchaseOrder.status) {
        this.assertPo(receipt.purchaseOrder.status as PurchaseOrderStatusCode, nextStatus as PurchaseOrderStatusCode);
        await tx.purchaseOrder.update({ where: { id: receipt.purchaseOrderId }, data: { status: nextStatus, version: { increment: 1 } } });
        await tx.purchaseOrderHistory.create({
          data: {
            purchaseOrderId: receipt.purchaseOrderId,
            fromStatus: receipt.purchaseOrder.status, toStatus: nextStatus, actorUserId: ctx.userId,
            reason: `receipt ${receipt.number}`,
          },
        });
      }

      const updated = await tx.goodsReceipt.update({
        where: { id }, data: { status: 'CONFIRMED', confirmedAt: new Date() }, include: { items: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.INVENTORY_STOCK_RECEIVED,
        aggregateType: 'goods_receipt', aggregateId: id,
        payload: { number: receipt.number, purchaseOrderId: receipt.purchaseOrderId },
        idempotencyKey: `inventory.stock_received:${id}`, tx,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PURCHASING_PO_RECEIVED,
        aggregateType: 'purchase_order', aggregateId: receipt.purchaseOrderId,
        payload: { receiptId: id, status: nextStatus },
        idempotencyKey: `purchasing.po_received:${id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'goods_receipt.confirm', resourceType: 'goods_receipt', resourceId: id,
        changes: { after: { status: 'CONFIRMED', poStatus: nextStatus } }, requestId, tx,
      });
      return updated;
    });
  }
}
