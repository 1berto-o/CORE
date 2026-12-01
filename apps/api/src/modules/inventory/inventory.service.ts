import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES, INVENTORY_COUNT_TRANSITIONS, InventoryCountStatusCode,
  STOCK_TRANSFER_TRANSITIONS, StockTransferStatusCode,
} from '@core/contracts';
import { Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { StockLedgerService } from '../../common/inventory/stock-ledger.service';
import { buildPagination, normalizePagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  AdjustStockDto, CreateInventoryCountDto, CreateTransferDto, SubmitCountsDto,
} from './dto/inventory.dto';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async dashboard(ctx: AuthContext) {
    const org = ctx.organizationId;
    const [products, balances, reservations, recentIn, recentOut, openPOs, openReceipts, openShipments, belowMin] =
      await Promise.all([
        this.prisma.catalogItem.count({ where: { organizationId: org, type: 'PRODUCT', deletedAt: null, status: 'ACTIVE' } }),
        this.prisma.stockBalance.aggregate({
          where: { organizationId: org },
          _sum: { onHand: true, reserved: true, blocked: true },
        }),
        this.prisma.stockReservation.count({ where: { organizationId: org, status: 'ACTIVE' } }),
        this.prisma.stockMovement.findMany({
          where: { organizationId: org, type: { in: ['RECEIPT', 'TRANSFER_IN', 'ADJUST_POS', 'RETURN'] } },
          orderBy: { createdAt: 'desc' }, take: 5,
          include: { catalogItem: { select: { code: true, name: true } } },
        }),
        this.prisma.stockMovement.findMany({
          where: { organizationId: org, type: { in: ['SHIPMENT', 'TRANSFER_OUT', 'ADJUST_NEG'] } },
          orderBy: { createdAt: 'desc' }, take: 5,
          include: { catalogItem: { select: { code: true, name: true } } },
        }),
        this.prisma.purchaseOrder.count({ where: { organizationId: org, status: { in: ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED'] } } }),
        this.prisma.goodsReceipt.count({ where: { organizationId: org, status: 'DRAFT' } }),
        this.prisma.shipment.count({ where: { organizationId: org, status: 'DRAFT' } }),
        this.prisma.$queryRaw<Array<{ id: string; code: string; name: string; on_hand: string | number; min_stock_qty: string | number }>>`
          SELECT c.id, c.code, c.name, COALESCE(SUM(b.on_hand),0) as on_hand, c.min_stock_qty
          FROM catalog_items c
          LEFT JOIN stock_balances b ON b.catalog_item_id = c.id
          WHERE c.organization_id = ${org}::uuid AND c.type = 'PRODUCT' AND c.deleted_at IS NULL
            AND c.min_stock_qty IS NOT NULL
          GROUP BY c.id
          HAVING COALESCE(SUM(b.on_hand),0) < c.min_stock_qty
          LIMIT 20
        `,
      ]);
    const onHand = d(balances._sum.onHand ?? 0);
    const reserved = d(balances._sum.reserved ?? 0);
    const blocked = d(balances._sum.blocked ?? 0);
    return {
      productsControlled: products,
      onHand: onHand.toString(),
      reserved: reserved.toString(),
      blocked: blocked.toString(),
      available: onHand.minus(reserved).minus(blocked).toString(),
      activeReservations: reservations,
      pendingPurchases: openPOs,
      pendingReceipts: openReceipts,
      pendingShipments: openShipments,
      belowMinimum: belowMin,
      recentEntries: recentIn,
      recentExits: recentOut,
    };
  }

  async listBalances(ctx: AuthContext, query: PaginationQueryDto & { warehouseId?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.StockBalanceWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.search
        ? { catalogItem: { OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ] } }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.stockBalance.count({ where }),
      this.prisma.stockBalance.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { updatedAt: 'desc' },
        include: {
          catalogItem: { select: { id: true, code: true, name: true, type: true, minStockQty: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          location: { select: { id: true, code: true, name: true, kind: true } },
        },
      }),
    ]);
    const mapped = data.map((b) => ({
      ...b,
      available: d(b.onHand).minus(b.reserved).minus(b.blocked).toString(),
    }));
    return { data: mapped, meta: buildPagination(page, pageSize, total) };
  }

  async listMovements(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.StockMovementWhereInput = { organizationId: ctx.organizationId };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.stockMovement.count({ where }),
      this.prisma.stockMovement.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt'], 'createdAt'),
        include: {
          catalogItem: { select: { code: true, name: true } },
          warehouse: { select: { code: true, name: true } },
          location: { select: { code: true, name: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async listReservations(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.StockReservationWhereInput = { organizationId: ctx.organizationId };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.stockReservation.count({ where }),
      this.prisma.stockReservation.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          catalogItem: { select: { code: true, name: true } },
          warehouse: { select: { code: true, name: true } },
          salesOrder: { select: { id: true, number: true, status: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async adjust(ctx: AuthContext, dto: AdjustStockDto, requestId?: string) {
    if (!dto.reason?.trim()) throw new BadRequestException('Justification required');
    const qty = d(dto.quantity);
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.catalogItem.findFirst({
        where: { id: dto.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
      });
      if (!item) throw new BadRequestException('Only physical products can be adjusted');
      const wh = await tx.warehouse.findFirst({
        where: { id: dto.warehouseId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!wh) throw new NotFoundException('Warehouse not found');

      const deltaMap = {
        ADJUST_POS: { onHand: qty },
        ADJUST_NEG: { onHand: qty.neg() },
        BLOCK: { blocked: qty, /* available check via ledger */ },
        UNBLOCK: { blocked: qty.neg() },
      } as const;
      const type = dto.type;
      const movement = await this.ledger.applyMovement(tx, {
        organizationId: ctx.organizationId,
        companyId: wh.companyId,
        warehouseId: dto.warehouseId,
        locationId: dto.locationId,
        catalogItemId: dto.catalogItemId,
        type,
        quantity: qty,
        reason: dto.reason,
        actorUserId: ctx.userId,
        idempotencyKey: dto.idempotencyKey || `adj:${dto.warehouseId}:${dto.catalogItemId}:${dto.type}:${Date.now()}`,
        sourceDocType: 'MANUAL_ADJUSTMENT',
        delta: deltaMap[type],
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
        aggregateType: 'stock_movement',
        aggregateId: movement.id,
        payload: { type, quantity: qty.toString(), catalogItemId: dto.catalogItemId },
        idempotencyKey: `inventory.adjusted:${movement.id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'inventory.adjust', resourceType: 'stock_movement', resourceId: movement.id,
        changes: { after: dto }, requestId, tx,
      });
      return movement;
    });
  }

  async createTransfer(ctx: AuthContext, dto: CreateTransferDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.stockTransfer.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) return this.getTransfer(ctx, existing.id);
    }
    if (dto.fromWarehouseId === dto.toWarehouseId && dto.fromLocationId === dto.toLocationId) {
      throw new BadRequestException('Origin and destination must differ');
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'STOCK_TRANSFER', tx);
      const items = [];
      for (const line of dto.items) {
        const item = await tx.catalogItem.findFirst({
          where: { id: line.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
          include: { unit: true },
        });
        if (!item) throw new BadRequestException(`Invalid product ${line.catalogItemId}`);
        items.push({
          catalogItemId: item.id,
          quantity: d(line.quantity),
          itemCode: item.code,
          itemName: item.name,
          unitCode: item.unit.code,
        });
      }
      const transfer = await tx.stockTransfer.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          number,
          fromWarehouseId: dto.fromWarehouseId,
          toWarehouseId: dto.toWarehouseId,
          fromLocationId: dto.fromLocationId,
          toLocationId: dto.toLocationId,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          items: { create: items },
          history: { create: { toStatus: 'DRAFT', actorUserId: ctx.userId } },
        },
        include: { items: true, history: true },
      });
      await this.audit.record({
        ctx, action: 'stock_transfer.create', resourceType: 'stock_transfer', resourceId: transfer.id,
        changes: { after: { number } }, requestId, tx,
      });
      return transfer;
    });
  }

  async listTransfers(ctx: AuthContext) {
    return this.prisma.stockTransfer.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        fromWarehouse: { select: { code: true, name: true } },
        toWarehouse: { select: { code: true, name: true } },
        items: true,
      },
    });
  }

  async getTransfer(ctx: AuthContext, id: string) {
    const t = await this.prisma.stockTransfer.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, history: true, fromWarehouse: true, toWarehouse: true },
    });
    if (!t) throw new NotFoundException('Transfer not found');
    return t;
  }

  private assertTransfer(from: StockTransferStatusCode, to: StockTransferStatusCode) {
    if (!(STOCK_TRANSFER_TRANSITIONS[from] || []).includes(to)) {
      throw new BadRequestException(`Invalid transfer transition ${from} -> ${to}`);
    }
  }

  async transitionTransfer(ctx: AuthContext, id: string, toStatus: StockTransferStatusCode, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!transfer) throw new NotFoundException('Transfer not found');
      this.assertTransfer(transfer.status as StockTransferStatusCode, toStatus);

      const fromLoc =
        transfer.fromLocationId ||
        (await this.ledger.defaultStorageLocation(tx, transfer.fromWarehouseId)).id;
      const toLoc =
        transfer.toLocationId ||
        (await this.ledger.defaultStorageLocation(tx, transfer.toWarehouseId)).id;

      if (toStatus === 'IN_TRANSIT') {
        for (const line of transfer.items) {
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: transfer.companyId,
            warehouseId: transfer.fromWarehouseId,
            locationId: fromLoc,
            catalogItemId: line.catalogItemId,
            type: 'TRANSFER_OUT',
            quantity: line.quantity,
            sourceDocType: 'STOCK_TRANSFER',
            sourceDocId: transfer.id,
            actorUserId: ctx.userId,
            idempotencyKey: `tr-out:${transfer.id}:${line.catalogItemId}`,
            delta: { onHand: d(line.quantity).neg() },
          });
          await tx.stockTransferItem.update({
            where: { id: line.id },
            data: { quantitySent: line.quantity },
          });
        }
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED,
          aggregateType: 'stock_transfer',
          aggregateId: id,
          payload: { number: transfer.number },
          idempotencyKey: `inventory.transfer_dispatched:${id}`,
          tx,
        });
      }

      if (toStatus === 'RECEIVED') {
        if (transfer.status !== 'IN_TRANSIT') throw new BadRequestException('Must be in transit');
        for (const line of transfer.items) {
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: transfer.companyId,
            warehouseId: transfer.toWarehouseId,
            locationId: toLoc,
            catalogItemId: line.catalogItemId,
            type: 'TRANSFER_IN',
            quantity: line.quantity,
            sourceDocType: 'STOCK_TRANSFER',
            sourceDocId: transfer.id,
            actorUserId: ctx.userId,
            idempotencyKey: `tr-in:${transfer.id}:${line.catalogItemId}`,
            delta: { onHand: line.quantity },
          });
          await tx.stockTransferItem.update({
            where: { id: line.id },
            data: { quantityReceived: line.quantity },
          });
        }
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.INVENTORY_TRANSFER_RECEIVED,
          aggregateType: 'stock_transfer',
          aggregateId: id,
          payload: { number: transfer.number },
          idempotencyKey: `inventory.transfer_received:${id}`,
          tx,
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id },
        data: {
          status: toStatus,
          version: { increment: 1 },
          dispatchedAt: toStatus === 'IN_TRANSIT' ? new Date() : transfer.dispatchedAt,
          receivedAt: toStatus === 'RECEIVED' ? new Date() : transfer.receivedAt,
        },
        include: { items: true, history: true },
      });
      await tx.stockTransferHistory.create({
        data: {
          transferId: id,
          fromStatus: transfer.status,
          toStatus,
          actorUserId: ctx.userId,
        },
      });
      await this.audit.record({
        ctx, action: `stock_transfer.${toStatus.toLowerCase()}`, resourceType: 'stock_transfer',
        resourceId: id, changes: { from: transfer.status, to: toStatus }, requestId, tx,
      });
      return updated;
    });
  }

  async createCount(ctx: AuthContext, dto: CreateInventoryCountDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.inventoryCount.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) return this.getCount(ctx, existing.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'INVENTORY_COUNT', tx);
      const snapshotAt = new Date();
      const lines = [];
      for (const line of dto.items) {
        const item = await tx.catalogItem.findFirst({
          where: { id: line.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT' },
        });
        if (!item) throw new BadRequestException('Invalid product');
        const bal = await tx.stockBalance.findUnique({
          where: {
            warehouseId_locationId_catalogItemId: {
              warehouseId: dto.warehouseId,
              locationId: line.locationId,
              catalogItemId: line.catalogItemId,
            },
          },
        });
        const systemQty = bal ? d(bal.onHand) : d(0);
        lines.push({
          catalogItemId: item.id,
          locationId: line.locationId,
          systemQty,
          countedQty: line.countedQty != null ? d(line.countedQty) : null,
          varianceQty: line.countedQty != null ? d(line.countedQty).minus(systemQty) : null,
          itemCode: item.code,
          itemName: item.name,
          reason: line.reason,
        });
      }
      const allCounted = lines.every((l) => l.countedQty != null);
      const initialStatus = allCounted ? 'COUNTING' : 'DRAFT';
      const count = await tx.inventoryCount.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          warehouseId: dto.warehouseId,
          number,
          status: initialStatus,
          notes: dto.notes,
          snapshotAt,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          items: { create: lines },
          history: {
            create: allCounted
              ? [
                  { toStatus: 'DRAFT', actorUserId: ctx.userId },
                  { fromStatus: 'DRAFT', toStatus: 'COUNTING', actorUserId: ctx.userId },
                ]
              : [{ toStatus: 'DRAFT', actorUserId: ctx.userId }],
          },
        },
        include: { items: true, history: true },
      });
      await this.audit.record({
        ctx, action: 'inventory_count.create', resourceType: 'inventory_count', resourceId: count.id,
        changes: { after: { number } }, requestId, tx,
      });
      return count;
    });
  }

  async listCounts(ctx: AuthContext) {
    return this.prisma.inventoryCount.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
      include: { warehouse: { select: { code: true, name: true } }, items: true },
    });
  }

  async getCount(ctx: AuthContext, id: string) {
    const c = await this.prisma.inventoryCount.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: true, history: true, warehouse: true },
    });
    if (!c) throw new NotFoundException('Inventory count not found');
    return c;
  }

  private assertCount(from: InventoryCountStatusCode, to: InventoryCountStatusCode) {
    if (!(INVENTORY_COUNT_TRANSITIONS[from] || []).includes(to)) {
      throw new BadRequestException(`Invalid inventory count transition ${from} -> ${to}`);
    }
  }

  async submitCounts(ctx: AuthContext, id: string, dto: SubmitCountsDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryCount.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!count) throw new NotFoundException('Inventory count not found');
      if (!['DRAFT', 'COUNTING'].includes(count.status)) {
        throw new BadRequestException('Count not editable');
      }
      for (const line of dto.items) {
        const existing = count.items.find(
          (i) => i.catalogItemId === line.catalogItemId && i.locationId === line.locationId,
        );
        if (!existing || line.countedQty == null) continue;
        const counted = d(line.countedQty);
        await tx.inventoryCountItem.update({
          where: { id: existing.id },
          data: {
            countedQty: counted,
            varianceQty: counted.minus(existing.systemQty),
            reason: line.reason,
          },
        });
      }
      this.assertCount(count.status as InventoryCountStatusCode, 'COUNTING');
      const updated = await tx.inventoryCount.update({
        where: { id },
        data: { status: 'COUNTING', version: { increment: 1 } },
        include: { items: true, history: true },
      });
      await tx.inventoryCountHistory.create({
        data: { inventoryCountId: id, fromStatus: count.status, toStatus: 'COUNTING', actorUserId: ctx.userId },
      });
      await this.audit.record({
        ctx, action: 'inventory_count.count', resourceType: 'inventory_count', resourceId: id,
        changes: { after: dto }, requestId, tx,
      });
      return updated;
    });
  }

  async transitionCount(ctx: AuthContext, id: string, toStatus: InventoryCountStatusCode, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryCount.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!count) throw new NotFoundException('Inventory count not found');
      this.assertCount(count.status as InventoryCountStatusCode, toStatus);

      if (toStatus === 'APPROVED') {
        if (count.status === 'APPROVED') throw new ConflictException('Already approved');
        for (const line of count.items) {
          if (line.countedQty == null) throw new BadRequestException('All items must be counted');
          const variance = d(line.varianceQty ?? 0);
          if (variance.equals(0)) continue;
          if (!line.reason?.trim() && !variance.equals(0)) {
            // allow missing reason only if zero; require for divergence
          }
          if (!variance.equals(0) && !line.reason?.trim()) {
            throw new BadRequestException(`Justification required for variance on ${line.itemCode}`);
          }
          const type = variance.greaterThan(0) ? 'ADJUST_POS' : 'ADJUST_NEG';
          const qty = variance.abs();
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: count.companyId,
            warehouseId: count.warehouseId,
            locationId: line.locationId,
            catalogItemId: line.catalogItemId,
            type,
            quantity: qty,
            reason: line.reason || `inventory ${count.number}`,
            sourceDocType: 'INVENTORY_COUNT',
            sourceDocId: count.id,
            actorUserId: ctx.userId,
            idempotencyKey: `inv-adj:${count.id}:${line.id}`,
            delta: { onHand: variance },
          });
        }
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
          aggregateType: 'inventory_count',
          aggregateId: id,
          payload: { number: count.number },
          idempotencyKey: `inventory.count_approved:${id}`,
          tx,
        });
      }

      const updated = await tx.inventoryCount.update({
        where: { id },
        data: {
          status: toStatus,
          version: { increment: 1 },
          approvedAt: toStatus === 'APPROVED' ? new Date() : count.approvedAt,
        },
        include: { items: true, history: true },
      });
      await tx.inventoryCountHistory.create({
        data: { inventoryCountId: id, fromStatus: count.status, toStatus, actorUserId: ctx.userId },
      });
      await this.audit.record({
        ctx, action: `inventory_count.${toStatus.toLowerCase()}`, resourceType: 'inventory_count',
        resourceId: id, changes: { from: count.status, to: toStatus }, requestId, tx,
      });
      return updated;
    });
  }

  /** Reserve stock for a confirmed sales order (products only). Idempotent per order. */
  async reserveForSalesOrder(
    ctx: AuthContext,
    salesOrderId: string,
    warehouseId: string | null | undefined,
    tx: Prisma.TransactionClient,
  ) {
    const order = await tx.salesOrder.findFirst({
      where: { id: salesOrderId, organizationId: ctx.organizationId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Sales order not found');

    const existing = await tx.stockReservation.findMany({
      where: { salesOrderId, status: { in: ['ACTIVE', 'CONSUMED'] } },
    });
    if (existing.length) return existing;

    const wh = warehouseId
      ? await tx.warehouse.findFirst({ where: { id: warehouseId, organizationId: ctx.organizationId, deletedAt: null } })
      : await this.ledger.resolveDefaultWarehouse(tx, ctx.organizationId, order.companyId, order.branchId);
    if (!wh) throw new BadRequestException('Warehouse required for reservation');
    const loc = await this.ledger.defaultStorageLocation(tx, wh.id);

    const created = [];
    for (const line of order.items) {
      if (line.itemType !== 'PRODUCT' || !line.catalogItemId) continue;
      const qty = d(line.quantity);
      await this.ledger.applyMovement(tx, {
        organizationId: ctx.organizationId,
        companyId: order.companyId,
        warehouseId: wh.id,
        locationId: loc.id,
        catalogItemId: line.catalogItemId,
        type: 'RESERVE',
        quantity: qty,
        sourceDocType: 'SALES_ORDER',
        sourceDocId: order.id,
        actorUserId: ctx.userId,
        idempotencyKey: `reserve-mv:${order.id}:${line.id}`,
        reason: `Reservation ${order.number}`,
        delta: { reserved: qty },
      });
      const reservation = await tx.stockReservation.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: order.companyId,
          warehouseId: wh.id,
          locationId: loc.id,
          catalogItemId: line.catalogItemId,
          salesOrderId: order.id,
          salesOrderItemId: line.id,
          quantity: qty,
          status: 'ACTIVE',
          idempotencyKey: `reserve:${order.id}:${line.id}`,
        },
      });
      created.push(reservation);
    }
    await tx.salesOrder.update({
      where: { id: order.id },
      data: { fulfillWarehouseId: wh.id },
    });
    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.INVENTORY_STOCK_RESERVED,
      aggregateType: 'sales_order',
      aggregateId: order.id,
      payload: { warehouseId: wh.id, reservations: created.length },
      idempotencyKey: `inventory.stock_reserved:${order.id}`,
      tx,
    });
    return created;
  }

  async releaseReservationsForOrder(ctx: AuthContext, salesOrderId: string, tx: Prisma.TransactionClient) {
    const reservations = await tx.stockReservation.findMany({
      where: { salesOrderId, organizationId: ctx.organizationId, status: 'ACTIVE' },
    });
    for (const r of reservations) {
      const remaining = d(r.quantity).minus(r.quantityConsumed);
      if (remaining.greaterThan(0) && r.locationId) {
        await this.ledger.applyMovement(tx, {
          organizationId: ctx.organizationId,
          companyId: r.companyId,
          warehouseId: r.warehouseId,
          locationId: r.locationId,
          catalogItemId: r.catalogItemId,
          type: 'RELEASE',
          quantity: remaining,
          sourceDocType: 'SALES_ORDER',
          sourceDocId: salesOrderId,
          actorUserId: ctx.userId,
          idempotencyKey: `release-mv:${r.id}`,
          reason: 'Reservation released',
          delta: { reserved: remaining.neg() },
        });
      }
      await tx.stockReservation.update({
        where: { id: r.id },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
    }
    if (reservations.length) {
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.INVENTORY_STOCK_RELEASED,
        aggregateType: 'sales_order',
        aggregateId: salesOrderId,
        payload: { count: reservations.length },
        idempotencyKey: `inventory.stock_released:${salesOrderId}`,
        tx,
      });
    }
  }
}
