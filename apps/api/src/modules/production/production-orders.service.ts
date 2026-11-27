import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES, PERMISSIONS, PRODUCTION_ORDER_TRANSITIONS, ProductionOrderStatusCode,
} from '@core/contracts';
import { Prisma, ProductionOrderStatus } from '@prisma/client';
import { d, roundMoney } from '../../common/commercial/money';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { StockLedgerService } from '../../common/inventory/stock-ledger.service';
import { BomExplosionError, explodeMultilevel, scrapFactor } from '../../common/production/bom-explosion';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CapacityQueryDto, CompleteProductionOrderDto, CreateProductionOrderDto, MaterialIssueDto,
  ProductionOrderListQueryDto, ProductionReportDto, ReceiveFinishedGoodsDto, ReleaseProductionOrderDto,
  UpdateProductionOrderDto,
} from './dto/production.dto';
import { EngineeringService, resolveCompany } from './engineering.service';

type Tx = Prisma.TransactionClient;

const OPEN_STATUSES: ProductionOrderStatus[] = ['DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'PAUSED'];
const LIVE_STATUSES: ProductionOrderStatus[] = ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PAUSED'];
const OVERPRODUCTION_TOLERANCE = 1.1;
const SRC_DOC = 'PRODUCTION_ORDER';

export interface SnapshotItem {
  lineNumber: number;
  componentItemId: string;
  componentCode: string;
  componentName: string;
  unitCode: string;
  /** per 1 unit of finished good, before scrap factors */
  quantity: string;
  scrapPercent: string;
  isPhantom: boolean;
  viaPhantom?: string;
}

export interface BomSnapshot {
  bomId?: string;
  code?: string;
  version?: number;
  revision?: string;
  catalogItemId?: string;
  scrapPercent?: string;
  snapshotAt?: string;
  items: SnapshotItem[];
}

export interface RoutingSnapshot {
  routingId?: string;
  code?: string;
  version?: number;
  snapshotAt?: string;
  operations: Array<{
    sequence: number;
    code: string;
    name: string;
    workCenterId: string | null;
    workCenterCode?: string | null;
    costPerHour: string;
    setupMinutes: string;
    runMinutesPerUnit: string;
    waitMinutes: string;
  }>;
}

export function parseBomSnapshot(raw: unknown): BomSnapshot {
  const s = (raw ?? {}) as Partial<BomSnapshot>;
  return { ...s, items: Array.isArray(s.items) ? s.items : [] };
}

export function parseRoutingSnapshot(raw: unknown): RoutingSnapshot {
  const s = (raw ?? {}) as Partial<RoutingSnapshot>;
  return { ...s, operations: Array.isArray(s.operations) ? s.operations : [] };
}

/** Component requirements for `qty` units: item.qty * qty * (1+itemScrap) * (1+headerScrap). */
export function snapshotRequirements(snapshot: BomSnapshot, qty: Prisma.Decimal | number | string) {
  const header = scrapFactor(snapshot.scrapPercent ?? 0);
  const acc = new Map<string, { componentItemId: string; code: string; name: string; unitCode: string; quantity: Prisma.Decimal }>();
  for (const it of snapshot.items) {
    const need = d(it.quantity).mul(d(qty)).mul(scrapFactor(it.scrapPercent)).mul(header);
    const cur = acc.get(it.componentItemId);
    if (cur) cur.quantity = cur.quantity.plus(need);
    else {
      acc.set(it.componentItemId, {
        componentItemId: it.componentItemId, code: it.componentCode, name: it.componentName,
        unitCode: it.unitCode, quantity: need,
      });
    }
  }
  return [...acc.values()]
    .map((r) => ({ ...r, quantity: roundMoney(r.quantity) }))
    .sort((a, b) => a.componentItemId.localeCompare(b.componentItemId));
}

@Injectable()
export class ProductionOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly engineering: EngineeringService,
  ) {}

  // ----------------------------------------------------------------- helpers
  private canSeeCosts(ctx: AuthContext) {
    return ctx.permissions?.includes(PERMISSIONS.PRODUCTION_COSTS_READ);
  }

  private maskCosts<T extends Record<string, unknown>>(ctx: AuthContext, row: T): T {
    if (this.canSeeCosts(ctx)) return row;
    const copy: Record<string, unknown> = { ...row };
    delete copy.plannedCost;
    delete copy.actualCost;
    return copy as T;
  }

  private async lockOrder(tx: Tx, ctx: AuthContext, id: string) {
    await tx.$queryRaw`
      SELECT id FROM production_orders
      WHERE id = ${id}::uuid AND organization_id = ${ctx.organizationId}::uuid
      FOR UPDATE`;
    const order = await tx.productionOrder.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!order) throw new NotFoundException('Production order not found');
    return order;
  }

  private assertTransition(from: ProductionOrderStatus, to: ProductionOrderStatus) {
    const allowed = PRODUCTION_ORDER_TRANSITIONS[from as ProductionOrderStatusCode] ?? [];
    if (!allowed.includes(to as ProductionOrderStatusCode)) {
      throw new BadRequestException(`Invalid production order transition ${from} -> ${to}`);
    }
  }

  private async setStatus(
    tx: Tx, ctx: AuthContext, order: { id: string; status: ProductionOrderStatus },
    to: ProductionOrderStatus, data: Prisma.ProductionOrderUpdateInput = {}, reason?: string,
  ) {
    this.assertTransition(order.status, to);
    const res = await tx.productionOrder.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: to },
    });
    if (res.count !== 1) throw new ConflictException('Production order was modified concurrently');
    const updated = await tx.productionOrder.update({ where: { id: order.id }, data });
    await tx.productionOrderHistory.create({
      data: { productionOrderId: order.id, fromStatus: order.status, toStatus: to, reason, actorUserId: ctx.userId },
    });
    return updated;
  }

  private async unitCostOf(tx: Tx, organizationId: string, catalogItemId: string) {
    const it = await tx.catalogItem.findFirst({
      where: { id: catalogItemId, organizationId },
      select: { avgUnitCost: true, costPrice: true },
    });
    return d(it?.avgUnitCost ?? it?.costPrice ?? 0);
  }

  // -------------------------------------------------------------- snapshots
  private async buildSnapshots(
    tx: Tx, ctx: AuthContext, companyId: string, catalogItemId: string,
    bomHeaderId?: string | null, routingHeaderId?: string | null,
  ) {
    const now = new Date();
    const bom = bomHeaderId
      ? await tx.bomHeader.findFirst({
          where: { id: bomHeaderId, organizationId: ctx.organizationId, catalogItemId },
          include: { items: { orderBy: { lineNumber: 'asc' } } },
        })
      : await tx.bomHeader.findFirst({
          where: {
            organizationId: ctx.organizationId, companyId, catalogItemId, status: 'APPROVED',
            AND: [
              { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
              { OR: [{ validTo: null }, { validTo: { gte: now } }] },
            ],
          },
          orderBy: [{ version: 'desc' }],
          include: { items: { orderBy: { lineNumber: 'asc' } } },
        });
    if (!bom) throw new BadRequestException('No approved BOM found for product');
    if (bom.status !== 'APPROVED') throw new BadRequestException('BOM must be APPROVED to be used in production');

    // phantom expansion
    const map = await this.engineering.loadApprovedBomMap(tx, ctx.organizationId, { companyId });
    const lines: Array<{
      componentItemId: string; quantity: Prisma.Decimal; scrapPercent: Prisma.Decimal; isPhantom: boolean;
      viaPhantom?: string; lineNumber: number;
    }> = [];
    const phantomIds = new Set<string>();
    for (const it of bom.items) {
      if (it.isPhantom && map.has(it.componentItemId) && it.componentItemId !== catalogItemId) {
        try {
          const perUnit = d(it.quantity).mul(scrapFactor(it.scrapPercent));
          const leaves = explodeMultilevel(it.componentItemId, map, perUnit);
          phantomIds.add(it.componentItemId);
          for (const l of leaves) {
            lines.push({
              componentItemId: l.componentId, quantity: l.quantity, scrapPercent: d(0), isPhantom: false,
              viaPhantom: it.componentItemId, lineNumber: it.lineNumber,
            });
          }
        } catch (e) {
          if (e instanceof BomExplosionError) throw new BadRequestException(`BOM structure invalid: ${e.message}`);
          throw e;
        }
      } else {
        lines.push({
          componentItemId: it.componentItemId, quantity: d(it.quantity), scrapPercent: d(it.scrapPercent),
          isPhantom: it.isPhantom, lineNumber: it.lineNumber,
        });
      }
    }
    const catIds = [...new Set([...lines.map((l) => l.componentItemId), ...phantomIds])];
    const cats = await tx.catalogItem.findMany({
      where: { organizationId: ctx.organizationId, id: { in: catIds } },
      include: { unit: true },
    });
    const byId = new Map(cats.map((c) => [c.id, c]));
    const bomSnapshot: BomSnapshot = {
      bomId: bom.id, code: bom.code, version: bom.version, revision: bom.revision,
      catalogItemId: bom.catalogItemId, scrapPercent: bom.scrapPercent.toString(),
      snapshotAt: now.toISOString(),
      items: lines.map((l, idx) => {
        const c = byId.get(l.componentItemId);
        return {
          lineNumber: idx + 1,
          componentItemId: l.componentItemId,
          componentCode: c?.code ?? l.componentItemId,
          componentName: c?.name ?? '',
          unitCode: c?.unit.code ?? 'UN',
          quantity: l.quantity.toString(),
          scrapPercent: l.scrapPercent.toString(),
          isPhantom: l.isPhantom,
          ...(l.viaPhantom ? { viaPhantom: byId.get(l.viaPhantom)?.code ?? l.viaPhantom } : {}),
        };
      }),
    };

    const routing = routingHeaderId
      ? await tx.routingHeader.findFirst({
          where: { id: routingHeaderId, organizationId: ctx.organizationId, catalogItemId, status: 'ACTIVE' },
          include: { operations: { orderBy: { sequence: 'asc' }, include: { workCenter: true } } },
        })
      : await tx.routingHeader.findFirst({
          where: { organizationId: ctx.organizationId, companyId, catalogItemId, status: 'ACTIVE' },
          orderBy: { version: 'desc' },
          include: { operations: { orderBy: { sequence: 'asc' }, include: { workCenter: true } } },
        });
    if (routingHeaderId && !routing) throw new BadRequestException('Routing not found or inactive for product');
    const routingSnapshot: RoutingSnapshot = routing
      ? {
          routingId: routing.id, code: routing.code, version: routing.version, snapshotAt: now.toISOString(),
          operations: routing.operations.map((o) => ({
            sequence: o.sequence, code: o.code, name: o.name, workCenterId: o.workCenterId,
            workCenterCode: o.workCenter?.code ?? null,
            costPerHour: (o.workCenter?.costPerHour ?? d(0)).toString(),
            setupMinutes: o.setupMinutes.toString(),
            runMinutesPerUnit: o.runMinutesPerUnit.toString(),
            waitMinutes: o.waitMinutes.toString(),
          })),
        }
      : { operations: [] };
    return { bom, routing, bomSnapshot, routingSnapshot };
  }

  private async plannedCosts(
    tx: Tx, organizationId: string, bomSnapshot: BomSnapshot, routingSnapshot: RoutingSnapshot,
    qty: Prisma.Decimal,
  ) {
    let material = d(0);
    for (const r of snapshotRequirements(bomSnapshot, qty)) {
      material = material.plus(r.quantity.mul(await this.unitCostOf(tx, organizationId, r.componentItemId)));
    }
    let labor = d(0);
    for (const op of routingSnapshot.operations) {
      const minutes = d(op.setupMinutes).plus(d(op.runMinutesPerUnit).mul(qty));
      labor = labor.plus(minutes.div(60).mul(d(op.costPerHour)));
    }
    return { material: roundMoney(material), labor: roundMoney(labor), total: roundMoney(material.plus(labor)) };
  }

  private operationRows(routingSnapshot: RoutingSnapshot) {
    return routingSnapshot.operations.map((o) => ({
      sequence: o.sequence, code: o.code, name: o.name, workCenterId: o.workCenterId,
      setupMinutes: d(o.setupMinutes), runMinutesPerUnit: d(o.runMinutesPerUnit),
    }));
  }

  // ------------------------------------------------------------------ query
  async list(ctx: AuthContext, query: ProductionOrderListQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.ProductionOrderWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status as ProductionOrderStatus } : {}),
      ...(query.catalogItemId ? { catalogItemId: query.catalogItemId } : {}),
      ...(query.search ? { number: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.productionOrder.count({ where }),
      this.prisma.productionOrder.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' },
      }),
    ]);
    const items = await this.prisma.catalogItem.findMany({
      where: { organizationId: ctx.organizationId, id: { in: [...new Set(rows.map((r) => r.catalogItemId))] } },
      select: { id: true, code: true, name: true },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    const data = rows.map((r) =>
      this.maskCosts(ctx, {
        ...r,
        quantity: r.qtyPlanned,
        productCode: byId.get(r.catalogItemId)?.code,
        productName: byId.get(r.catalogItemId)?.name,
      }),
    );
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  private async reservationState(client: Tx | PrismaService, orderId: string) {
    const rows = await client.productionMaterialIssue.findMany({
      where: { productionOrderId: orderId, kind: { in: ['RESERVE', 'RELEASE', 'ISSUE', 'SCRAP'] } },
    });
    const map = new Map<string, {
      catalogItemId: string; warehouseId: string; locationId: string; reserved: Prisma.Decimal;
      released: Prisma.Decimal; consumed: Prisma.Decimal;
    }>();
    for (const r of rows) {
      const key = `${r.catalogItemId}|${r.locationId}`;
      const cur = map.get(key) ?? {
        catalogItemId: r.catalogItemId, warehouseId: r.warehouseId, locationId: r.locationId,
        reserved: d(0), released: d(0), consumed: d(0),
      };
      if (r.kind === 'RESERVE') cur.reserved = cur.reserved.plus(r.quantity);
      else if (r.kind === 'RELEASE') cur.released = cur.released.plus(r.quantity);
      else cur.consumed = cur.consumed.plus(r.quantity);
      map.set(key, cur);
    }
    // outstanding = max(0, reserved - consumed - released)
    return [...map.values()]
      .map((v) => ({
        ...v,
        outstanding: Prisma.Decimal.max(d(0), v.reserved.minus(v.consumed).minus(v.released)),
      }));
  }

  async get(ctx: AuthContext, id: string) {
    const order = await this.prisma.productionOrder.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        operations: { orderBy: { sequence: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
        reports: { orderBy: { reportedAt: 'asc' } },
        materialIssues: { orderBy: { createdAt: 'asc' } },
        bomHeader: { select: { id: true, code: true, version: true, status: true } },
        routingHeader: { select: { id: true, code: true, version: true } },
      },
    });
    if (!order) throw new NotFoundException('Production order not found');
    const product = await this.prisma.catalogItem.findFirst({
      where: { id: order.catalogItemId, organizationId: ctx.organizationId },
      select: { code: true, name: true },
    });
    const snapshot = parseBomSnapshot(order.bomSnapshot);
    const reservations = await this.reservationState(this.prisma, id);
    const requirements = snapshotRequirements(snapshot, order.qtyPlanned).map((r) => {
      const mine = order.materialIssues.filter((m) => m.catalogItemId === r.componentItemId);
      const sum = (k: string) => mine.filter((m) => m.kind === k).reduce((a, m) => a.plus(m.quantity), d(0));
      return {
        componentItemId: r.componentItemId, componentCode: r.code, componentName: r.name, unitCode: r.unitCode,
        required: r.quantity,
        reservedOutstanding: reservations
          .filter((x) => x.catalogItemId === r.componentItemId)
          .reduce((a, x) => a.plus(x.outstanding), d(0)),
        issued: sum('ISSUE'), returned: sum('RETURN'), scrapped: sum('SCRAP'),
      };
    });
    const qtyReceived = order.materialIssues
      .filter((m) => m.kind === 'FG_RECEIPT')
      .reduce((a, m) => a.plus(m.quantity), d(0));
    return this.maskCosts(ctx, {
      ...order,
      quantity: order.qtyPlanned,
      productCode: product?.code,
      productName: product?.name,
      qtyReceived,
      requirements,
    });
  }

  // --------------------------------------------------------------- create
  async create(ctx: AuthContext, dto: CreateProductionOrderDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const ex = await this.prisma.productionOrder.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (ex) {
        if (ex.organizationId !== ctx.organizationId) throw new ConflictException('Idempotency key already used');
        return this.get(ctx, ex.id);
      }
    }
    const created = await this.prisma.$transaction((tx) => this.createInTx(ctx, tx, dto, requestId));
    return this.get(ctx, created.id);
  }

  /** Reusable by MRP conversion. */
  async createInTx(ctx: AuthContext, tx: Tx, dto: CreateProductionOrderDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    const item = await tx.catalogItem.findFirst({
      where: { id: dto.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
      include: { unit: true },
    });
    if (!item) throw new BadRequestException('Invalid product');
    const qty = d(dto.qtyPlanned);
    if (qty.lessThanOrEqualTo(0)) throw new BadRequestException('qtyPlanned must be positive');
    if (dto.warehouseId) {
      const wh = await tx.warehouse.findFirst({
        where: { id: dto.warehouseId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!wh) throw new BadRequestException('Invalid warehouse');
    }
    if (dto.salesOrderId) {
      const so = await tx.salesOrder.findFirst({ where: { id: dto.salesOrderId, organizationId: ctx.organizationId } });
      if (!so) throw new BadRequestException('Invalid sales order');
    }
    const snap = await this.buildSnapshots(tx, ctx, companyId, item.id, dto.bomHeaderId, dto.routingHeaderId);
    const costs = await this.plannedCosts(tx, ctx.organizationId, snap.bomSnapshot, snap.routingSnapshot, qty);
    const number = await this.numbers.next(ctx.organizationId, companyId, 'PRODUCTION_ORDER', tx);
    const status: ProductionOrderStatus = dto.plan ? 'PLANNED' : 'DRAFT';
    const order = await tx.productionOrder.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        branchId: dto.branchId ?? ctx.branchId ?? null,
        number,
        catalogItemId: item.id,
        warehouseId: dto.warehouseId,
        locationId: dto.locationId,
        bomHeaderId: snap.bom.id,
        routingHeaderId: snap.routing?.id,
        status,
        priority: dto.priority ?? 'NORMAL',
        qtyPlanned: qty,
        unitCode: item.unit.code,
        plannedStart: dto.plannedStart ? new Date(dto.plannedStart) : null,
        plannedEnd: dto.plannedEnd ? new Date(dto.plannedEnd) : null,
        demandSourceType: dto.demandSourceType,
        demandSourceId: dto.demandSourceId,
        salesOrderId: dto.salesOrderId,
        bomSnapshot: snap.bomSnapshot as unknown as Prisma.InputJsonValue,
        routingSnapshot: snap.routingSnapshot as unknown as Prisma.InputJsonValue,
        plannedCost: costs.total,
        notes: dto.notes,
        idempotencyKey: dto.idempotencyKey,
        createdById: ctx.userId,
        operations: { create: this.operationRows(snap.routingSnapshot) },
        history: {
          create: dto.plan
            ? [{ toStatus: 'DRAFT', actorUserId: ctx.userId }, { fromStatus: 'DRAFT', toStatus: 'PLANNED', actorUserId: ctx.userId }]
            : [{ toStatus: 'DRAFT', actorUserId: ctx.userId }],
        },
      },
    });
    await this.audit.record({
      ctx, action: 'production_order.create', resourceType: 'production_order', resourceId: order.id,
      changes: { after: { number, qtyPlanned: qty.toString(), bom: snap.bom.code, status } }, requestId, tx,
    });
    return order;
  }

  async update(ctx: AuthContext, id: string, dto: UpdateProductionOrderDto, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
        throw new BadRequestException(`Order is ${order.status}`);
      }
      const frozen = !['DRAFT', 'PLANNED'].includes(order.status);
      if (frozen && (dto.bomHeaderId || dto.routingHeaderId || dto.qtyPlanned !== undefined || dto.warehouseId)) {
        throw new BadRequestException('BOM, routing, quantity and warehouse are frozen after release');
      }
      let snapData: Prisma.ProductionOrderUpdateInput = {};
      const qty = dto.qtyPlanned !== undefined ? d(dto.qtyPlanned) : d(order.qtyPlanned);
      if (!frozen && (dto.bomHeaderId || dto.routingHeaderId || dto.qtyPlanned !== undefined)) {
        const snap = await this.buildSnapshots(
          tx, ctx, order.companyId, order.catalogItemId,
          dto.bomHeaderId ?? order.bomHeaderId, dto.routingHeaderId ?? order.routingHeaderId,
        );
        const costs = await this.plannedCosts(tx, ctx.organizationId, snap.bomSnapshot, snap.routingSnapshot, qty);
        await tx.productionOrderOperation.deleteMany({ where: { productionOrderId: id } });
        await tx.productionOrderOperation.createMany({
          data: this.operationRows(snap.routingSnapshot).map((o) => ({ ...o, productionOrderId: id })),
        });
        snapData = {
          qtyPlanned: qty,
          bomHeader: { connect: { id: snap.bom.id } },
          ...(snap.routing ? { routingHeader: { connect: { id: snap.routing.id } } } : { routingHeader: { disconnect: true } }),
          bomSnapshot: snap.bomSnapshot as unknown as Prisma.InputJsonValue,
          routingSnapshot: snap.routingSnapshot as unknown as Prisma.InputJsonValue,
          plannedCost: costs.total,
        };
      }
      if (dto.warehouseId) {
        const wh = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!wh) throw new BadRequestException('Invalid warehouse');
      }
      await tx.productionOrder.update({
        where: { id },
        data: {
          ...snapData,
          ...(dto.warehouseId !== undefined ? { warehouseId: dto.warehouseId } : {}),
          ...(dto.locationId !== undefined ? { locationId: dto.locationId } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.plannedStart !== undefined ? { plannedStart: new Date(dto.plannedStart) } : {}),
          ...(dto.plannedEnd !== undefined ? { plannedEnd: new Date(dto.plannedEnd) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      });
      await this.audit.record({
        ctx, action: 'production_order.update', resourceType: 'production_order', resourceId: id,
        changes: { after: dto as unknown as Record<string, unknown> }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  // ---------------------------------------------------------------- lifecycle
  async plan(ctx: AuthContext, id: string, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      this.assertTransition(order.status, 'PLANNED');
      // re-snapshot: pick up latest approved BOM/routing while not yet released
      const snap = await this.buildSnapshots(
        tx, ctx, order.companyId, order.catalogItemId, order.bomHeaderId, order.routingHeaderId,
      );
      const costs = await this.plannedCosts(tx, ctx.organizationId, snap.bomSnapshot, snap.routingSnapshot, d(order.qtyPlanned));
      await tx.productionOrderOperation.deleteMany({ where: { productionOrderId: id } });
      await tx.productionOrderOperation.createMany({
        data: this.operationRows(snap.routingSnapshot).map((o) => ({ ...o, productionOrderId: id })),
      });
      await this.setStatus(tx, ctx, order, 'PLANNED', {
        bomSnapshot: snap.bomSnapshot as unknown as Prisma.InputJsonValue,
        routingSnapshot: snap.routingSnapshot as unknown as Prisma.InputJsonValue,
        plannedCost: costs.total,
      });
      await this.audit.record({
        ctx, action: 'production_order.plan', resourceType: 'production_order', resourceId: id,
        changes: { after: { plannedCost: costs.total.toString() } }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  async release(ctx: AuthContext, id: string, dto: ReleaseProductionOrderDto = {}, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      this.assertTransition(order.status, 'RELEASED');

      const wh = dto.warehouseId || order.warehouseId
        ? await tx.warehouse.findFirst({
            where: { id: (dto.warehouseId ?? order.warehouseId)!, organizationId: ctx.organizationId, deletedAt: null },
          })
        : await this.ledger.resolveDefaultWarehouse(tx, ctx.organizationId, order.companyId, order.branchId);
      if (!wh) throw new BadRequestException('Invalid warehouse');
      const defaultLoc = await this.ledger.defaultStorageLocation(tx, wh.id);

      const snapshot = parseBomSnapshot(order.bomSnapshot);
      if (!snapshot.items.length) throw new BadRequestException('Order has no BOM snapshot');
      const reqs = snapshotRequirements(snapshot, order.qtyPlanned);

      // allocation plan (check first to fail fast on shortage)
      type Alloc = { componentItemId: string; locationId: string; qty: Prisma.Decimal };
      const allocs: Alloc[] = [];
      const shortages: string[] = [];
      for (const r of reqs) {
        const balances = await tx.stockBalance.findMany({
          where: { warehouseId: wh.id, catalogItemId: r.componentItemId, organizationId: ctx.organizationId },
        });
        const sorted = balances
          .map((b) => ({ b, avail: d(b.onHand).minus(b.reserved).minus(b.blocked) }))
          .filter((x) => x.avail.greaterThan(0))
          .sort((a, b2) => b2.avail.comparedTo(a.avail));
        let remaining = r.quantity;
        for (const s of sorted) {
          if (remaining.lessThanOrEqualTo(0)) break;
          const take = Prisma.Decimal.min(remaining, s.avail);
          allocs.push({ componentItemId: r.componentItemId, locationId: s.b.locationId, qty: take });
          remaining = remaining.minus(take);
        }
        if (remaining.greaterThan(0)) {
          shortages.push(`${r.code}: missing ${remaining.toString()} ${r.unitCode}`);
        }
      }
      if (shortages.length && !dto.allowShortage) {
        throw new ConflictException(`Insufficient available stock to reserve components: ${shortages.join('; ')}`);
      }
      void defaultLoc;

      for (const a of allocs) {
        const key = `${id}:${a.componentItemId}:${a.locationId}`;
        const mv = await this.ledger.applyMovement(tx, {
          organizationId: ctx.organizationId, companyId: wh.companyId, warehouseId: wh.id,
          locationId: a.locationId, catalogItemId: a.componentItemId, type: 'RESERVE', quantity: a.qty,
          sourceDocType: SRC_DOC, sourceDocId: id, actorUserId: ctx.userId,
          reason: `Reserve for ${order.number}`,
          idempotencyKey: `prod-reserve-mv:${key}`,
          delta: { reserved: a.qty },
        });
        await tx.productionMaterialIssue.create({
          data: {
            productionOrderId: id, catalogItemId: a.componentItemId, warehouseId: wh.id, locationId: a.locationId,
            quantity: a.qty, unitCost: d(0), kind: 'RESERVE', stockMovementId: mv.id,
            actorUserId: ctx.userId, idempotencyKey: `prod-reserve:${key}`,
          },
        });
      }

      await this.setStatus(tx, ctx, order, 'RELEASED', {
        warehouseId: wh.id,
        locationId: order.locationId ?? undefined,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCTION_ORDER_RELEASED,
        aggregateType: 'production_order', aggregateId: id,
        payload: { number: order.number, catalogItemId: order.catalogItemId, qtyPlanned: order.qtyPlanned.toString(), shortages },
        idempotencyKey: `production.order_released:${id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'production_order.release', resourceType: 'production_order', resourceId: id,
        changes: { after: { reservations: allocs.length, shortages } }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  async start(ctx: AuthContext, id: string, requestId?: string) {
    return this.simpleTransition(ctx, id, 'IN_PROGRESS', 'start', requestId);
  }

  async pause(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    return this.simpleTransition(ctx, id, 'PAUSED', 'pause', requestId, reason);
  }

  async resume(ctx: AuthContext, id: string, requestId?: string) {
    return this.simpleTransition(ctx, id, 'IN_PROGRESS', 'resume', requestId);
  }

  private async simpleTransition(
    ctx: AuthContext, id: string, to: ProductionOrderStatus, action: string, requestId?: string, reason?: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      await this.setStatus(
        tx, ctx, order, to,
        to === 'IN_PROGRESS' && !order.actualStart ? { actualStart: new Date() } : {},
        reason,
      );
      await this.audit.record({
        ctx, action: `production_order.${action}`, resourceType: 'production_order', resourceId: id,
        changes: { before: { status: order.status }, after: { status: to } }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  /** Releases all outstanding reservations of the order. */
  private async releaseReservations(tx: Tx, ctx: AuthContext, order: { id: string; companyId: string; number: string }, tag: string) {
    const state = await this.reservationState(tx, order.id);
    const whs = await tx.warehouse.findMany({
      where: { id: { in: [...new Set(state.map((x) => x.warehouseId))] }, organizationId: ctx.organizationId },
      select: { id: true, companyId: true },
    });
    const whCompany = new Map(whs.map((w) => [w.id, w.companyId]));
    let released = 0;
    for (const s of state) {
      if (s.outstanding.lessThanOrEqualTo(0)) continue;
      const key = `${order.id}:${s.catalogItemId}:${s.locationId}:${tag}`;
      const mv = await this.ledger.applyMovement(tx, {
        organizationId: ctx.organizationId, companyId: whCompany.get(s.warehouseId) ?? order.companyId,
        warehouseId: s.warehouseId,
        locationId: s.locationId, catalogItemId: s.catalogItemId, type: 'RELEASE', quantity: s.outstanding,
        sourceDocType: SRC_DOC, sourceDocId: order.id, actorUserId: ctx.userId,
        reason: `Release reservation ${order.number}`,
        idempotencyKey: `prod-release-mv:${key}`,
        delta: { reserved: s.outstanding.neg() },
      });
      await tx.productionMaterialIssue.create({
        data: {
          productionOrderId: order.id, catalogItemId: s.catalogItemId, warehouseId: s.warehouseId,
          locationId: s.locationId, quantity: s.outstanding, unitCost: d(0), kind: 'RELEASE',
          stockMovementId: mv.id, actorUserId: ctx.userId, idempotencyKey: `prod-release:${key}`,
        },
      });
      released++;
    }
    return released;
  }

  async complete(ctx: AuthContext, id: string, dto: CompleteProductionOrderDto = {}, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      this.assertTransition(order.status, 'COMPLETED');
      if (d(order.qtyProduced).lessThanOrEqualTo(0) && !dto.allowZeroProduction) {
        throw new BadRequestException('qtyProduced must be > 0 to complete (or set allowZeroProduction)');
      }
      const released = await this.releaseReservations(tx, ctx, order, 'complete');
      await this.recomputeActualCost(tx, ctx, id);
      await this.setStatus(tx, ctx, order, 'COMPLETED', { actualEnd: new Date() }, dto.reason);
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCTION_ORDER_COMPLETED,
        aggregateType: 'production_order', aggregateId: id,
        payload: { number: order.number, qtyProduced: order.qtyProduced.toString(), qtyRejected: order.qtyRejected.toString() },
        idempotencyKey: `production.order_completed:${id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'production_order.complete', resourceType: 'production_order', resourceId: id,
        changes: { after: { releasedReservations: released } }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  async cancel(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      this.assertTransition(order.status, 'CANCELLED');
      if (d(order.qtyProduced).greaterThan(0)) {
        throw new BadRequestException('Order has reported production; complete it instead of cancelling');
      }
      const released = ['RELEASED', 'IN_PROGRESS', 'PAUSED'].includes(order.status)
        ? await this.releaseReservations(tx, ctx, order, 'cancel')
        : 0;
      await this.setStatus(tx, ctx, order, 'CANCELLED', { actualEnd: new Date() }, reason);
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCTION_ORDER_CANCELLED,
        aggregateType: 'production_order', aggregateId: id,
        payload: { number: order.number, previousStatus: order.status, reason },
        idempotencyKey: `production.order_cancelled:${id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'production_order.cancel', resourceType: 'production_order', resourceId: id,
        changes: { before: { status: order.status }, after: { releasedReservations: released, reason } }, requestId, tx,
      });
    });
    return this.get(ctx, id);
  }

  // ------------------------------------------------------------------ costs
  private async recomputeActualCost(tx: Tx, ctx: AuthContext, orderId: string) {
    const moves = await tx.productionMaterialIssue.findMany({
      where: { productionOrderId: orderId, kind: { in: ['ISSUE', 'SCRAP', 'RETURN'] } },
    });
    let material = d(0);
    for (const m of moves) {
      const v = d(m.quantity).mul(m.unitCost);
      material = m.kind === 'RETURN' ? material.minus(v) : material.plus(v);
    }
    const reports = await tx.productionReport.findMany({
      where: { productionOrderId: orderId, reversedAt: null },
      include: { operation: true },
    });
    const wcIds = [...new Set(reports.map((r) => r.operation?.workCenterId).filter((x): x is string => !!x))];
    const wcs = await tx.workCenter.findMany({ where: { id: { in: wcIds }, organizationId: ctx.organizationId } });
    const rate = new Map(wcs.map((w) => [w.id, d(w.costPerHour)]));
    let labor = d(0);
    for (const r of reports) {
      const wc = r.operation?.workCenterId;
      if (!wc) continue;
      labor = labor.plus(d(r.setupMinutes).plus(r.runMinutes).div(60).mul(rate.get(wc) ?? d(0)));
    }
    const total = roundMoney(material.plus(labor));
    await tx.productionOrder.update({ where: { id: orderId }, data: { actualCost: total } });
    return total;
  }

  // ----------------------------------------------------------------- report
  async report(ctx: AuthContext, id: string, dto: ProductionReportDto, requestId?: string) {
    const good = d(dto.qtyGood);
    const rej = d(dto.qtyRejected ?? 0);
    if (good.lessThanOrEqualTo(0) && rej.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Report must have qtyGood or qtyRejected greater than zero');
    }
    const report = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      if (order.status !== 'IN_PROGRESS') {
        throw new BadRequestException(`Reports require IN_PROGRESS order (current: ${order.status})`);
      }
      const ops = await tx.productionOrderOperation.findMany({
        where: { productionOrderId: id }, orderBy: { sequence: 'asc' },
      });
      let op = null as (typeof ops)[number] | null;
      if (dto.operationId) {
        op = ops.find((o) => o.id === dto.operationId) ?? null;
        if (!op) throw new BadRequestException('Operation does not belong to this order');
      }
      const lastOp = ops.length ? ops[ops.length - 1] : null;
      const affectsOutput = !op || (lastOp && op.id === lastOp.id);
      const limit = d(order.qtyPlanned).mul(OVERPRODUCTION_TOLERANCE);

      if (affectsOutput && d(order.qtyProduced).plus(good).greaterThan(limit)) {
        throw new BadRequestException('Reported quantity exceeds planned quantity tolerance (110%)');
      }
      if (op && d(op.qtyCompleted).plus(good).greaterThan(limit)) {
        throw new BadRequestException('Operation quantity exceeds planned quantity tolerance (110%)');
      }

      const created = await tx.productionReport.create({
        data: {
          productionOrderId: id, operationId: op?.id, qtyGood: good, qtyRejected: rej,
          setupMinutes: d(dto.setupMinutes ?? 0), runMinutes: d(dto.runMinutes ?? 0),
          operatorName: dto.operatorName, resourceCode: dto.resourceCode, scrapReason: dto.scrapReason,
          notes: dto.notes, reportedAt: dto.reportedAt ? new Date(dto.reportedAt) : new Date(),
          actorUserId: ctx.userId,
        },
      });

      if (op) {
        const done = d(op.qtyCompleted).plus(good);
        await tx.productionOrderOperation.update({
          where: { id: op.id },
          data: {
            qtyCompleted: done,
            status: done.greaterThanOrEqualTo(order.qtyPlanned) ? 'COMPLETED' : 'IN_PROGRESS',
          },
        });
      }
      await tx.productionOrder.update({
        where: { id },
        data: {
          ...(affectsOutput ? { qtyProduced: { increment: good } } : {}),
          qtyRejected: { increment: rej },
        },
      });
      await this.recomputeActualCost(tx, ctx, id);
      await this.audit.record({
        ctx, action: 'production_order.report', resourceType: 'production_order', resourceId: id,
        changes: { after: { qtyGood: good.toString(), qtyRejected: rej.toString(), operationId: op?.id } }, requestId, tx,
      });
      return created;
    });
    return { report, order: await this.get(ctx, id) };
  }

  async listReports(ctx: AuthContext, id: string) {
    await this.assertOrder(ctx, id);
    return this.prisma.productionReport.findMany({
      where: { productionOrderId: id }, orderBy: { reportedAt: 'desc' },
      include: { operation: { select: { id: true, sequence: true, name: true } } },
    });
  }

  async listIssues(ctx: AuthContext, id: string) {
    await this.assertOrder(ctx, id);
    return this.prisma.productionMaterialIssue.findMany({
      where: { productionOrderId: id }, orderBy: { createdAt: 'desc' },
    });
  }

  private async assertOrder(ctx: AuthContext, id: string) {
    const o = await this.prisma.productionOrder.findFirst({
      where: { id, organizationId: ctx.organizationId }, select: { id: true },
    });
    if (!o) throw new NotFoundException('Production order not found');
  }

  // --------------------------------------------------------------- materials
  async issueMaterial(ctx: AuthContext, id: string, dto: MaterialIssueDto, requestId?: string) {
    const kind = dto.kind ?? 'ISSUE';
    const qty = d(dto.quantity);
    const recordKey = dto.idempotencyKey ? `prod-issue:${id}:${dto.idempotencyKey}` : undefined;
    if (recordKey) {
      const ex = await this.prisma.productionMaterialIssue.findUnique({ where: { idempotencyKey: recordKey } });
      if (ex) {
        if (ex.productionOrderId !== id) throw new ConflictException('Idempotency key already used');
        return ex;
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      if (!['RELEASED', 'IN_PROGRESS', 'PAUSED'].includes(order.status)) {
        throw new BadRequestException(`Materials can only be moved while order is RELEASED/IN_PROGRESS/PAUSED (current: ${order.status})`);
      }
      const snapshot = parseBomSnapshot(order.bomSnapshot);
      if (!snapshot.items.some((i) => i.componentItemId === dto.catalogItemId)) {
        throw new BadRequestException('Item is not a component of this order BOM snapshot');
      }
      const warehouseId = dto.warehouseId ?? order.warehouseId;
      if (!warehouseId) throw new BadRequestException('Order has no warehouse');
      const wh = await tx.warehouse.findFirst({
        where: { id: warehouseId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!wh) throw new BadRequestException('Invalid warehouse');

      const state = await this.reservationState(tx, id);
      let locationId = dto.locationId;
      if (locationId) {
        const loc = await tx.warehouseLocation.findFirst({ where: { id: locationId, warehouseId: wh.id } });
        if (!loc) throw new BadRequestException('Invalid location');
      } else {
        const best = state
          .filter((s) => s.catalogItemId === dto.catalogItemId && s.warehouseId === wh.id && s.outstanding.greaterThan(0))
          .sort((a, b) => b.outstanding.comparedTo(a.outstanding))[0];
        locationId = best?.locationId ?? (await this.ledger.defaultStorageLocation(tx, wh.id)).id;
      }

      const balance = await tx.stockBalance.findUnique({
        where: {
          warehouseId_locationId_catalogItemId: { warehouseId: wh.id, locationId, catalogItemId: dto.catalogItemId },
        },
      });
      const prior = await tx.productionMaterialIssue.findMany({
        where: { productionOrderId: id, catalogItemId: dto.catalogItemId, kind: { in: ['ISSUE', 'RETURN'] } },
      });
      let unitCost: Prisma.Decimal;
      if (kind === 'RETURN') {
        const issued = prior.filter((p) => p.kind === 'ISSUE');
        const issuedQty = issued.reduce((a, p) => a.plus(p.quantity), d(0));
        const returnedQty = prior.filter((p) => p.kind === 'RETURN').reduce((a, p) => a.plus(p.quantity), d(0));
        if (qty.greaterThan(issuedQty.minus(returnedQty))) {
          throw new BadRequestException('Return exceeds net issued quantity');
        }
        const issuedValue = issued.reduce((a, p) => a.plus(d(p.quantity).mul(p.unitCost)), d(0));
        unitCost = issuedQty.greaterThan(0) ? issuedValue.div(issuedQty) : d(0);
      } else {
        unitCost = balance && d(balance.avgUnitCost).greaterThan(0)
          ? d(balance.avgUnitCost)
          : await this.unitCostOf(tx, ctx.organizationId, dto.catalogItemId);
      }
      unitCost = unitCost.toDecimalPlaces(6);

      let movement;
      if (kind === 'RETURN') {
        movement = await this.ledger.applyMovement(tx, {
          organizationId: ctx.organizationId, companyId: wh.companyId, warehouseId: wh.id,
          locationId, catalogItemId: dto.catalogItemId, type: 'RETURN', quantity: qty, unitCost,
          sourceDocType: SRC_DOC, sourceDocId: id, actorUserId: ctx.userId,
          reason: dto.notes ?? `Return from ${order.number}`,
          idempotencyKey: recordKey ? `${recordKey}:mv` : undefined,
          delta: { onHand: qty },
        });
      } else {
        const out = state.find((s) => s.catalogItemId === dto.catalogItemId && s.locationId === locationId);
        const resDelta = Prisma.Decimal.min(qty, out?.outstanding ?? d(0));
        movement = await this.ledger.applyMovement(tx, {
          organizationId: ctx.organizationId, companyId: wh.companyId, warehouseId: wh.id,
          locationId, catalogItemId: dto.catalogItemId, type: kind === 'SCRAP' ? 'SCRAP' : 'ISSUE',
          quantity: qty, unitCost,
          sourceDocType: SRC_DOC, sourceDocId: id, actorUserId: ctx.userId,
          reason: dto.notes ?? `${kind} to ${order.number}`,
          idempotencyKey: recordKey ? `${recordKey}:mv` : undefined,
          delta: { onHand: qty.neg(), reserved: resDelta.neg() },
        });
      }
      const rec = await tx.productionMaterialIssue.create({
        data: {
          productionOrderId: id, catalogItemId: dto.catalogItemId, warehouseId: wh.id, locationId,
          quantity: qty, unitCost, kind, stockMovementId: movement.id, notes: dto.notes,
          actorUserId: ctx.userId, idempotencyKey: recordKey,
        },
      });
      await this.recomputeActualCost(tx, ctx, id);
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED,
        aggregateType: 'production_order', aggregateId: id,
        payload: { kind, catalogItemId: dto.catalogItemId, quantity: qty.toString(), unitCost: unitCost.toString() },
        idempotencyKey: `production.material_issued:${rec.id}`, tx,
      });
      await this.audit.record({
        ctx, action: `production_order.material_${kind.toLowerCase()}`, resourceType: 'production_order', resourceId: id,
        changes: { after: { catalogItemId: dto.catalogItemId, quantity: qty.toString(), locationId } }, requestId, tx,
      });
      return rec;
    });
  }

  // -------------------------------------------------------- finished goods
  async receiveFinishedGoods(ctx: AuthContext, id: string, dto: ReceiveFinishedGoodsDto, requestId?: string) {
    const qty = d(dto.quantity);
    const recordKey = dto.idempotencyKey ? `prod-fg:${id}:${dto.idempotencyKey}` : undefined;
    if (recordKey) {
      const ex = await this.prisma.productionMaterialIssue.findUnique({ where: { idempotencyKey: recordKey } });
      if (ex) {
        if (ex.productionOrderId !== id) throw new ConflictException('Idempotency key already used');
        return ex;
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, ctx, id);
      if (!['IN_PROGRESS', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException(`Finished goods can be received when IN_PROGRESS or COMPLETED (current: ${order.status})`);
      }
      const receipts = await tx.productionMaterialIssue.findMany({
        where: { productionOrderId: id, kind: 'FG_RECEIPT' },
      });
      const received = receipts.reduce((a, r) => a.plus(r.quantity), d(0));
      const available = d(order.qtyProduced).minus(received);
      if (qty.greaterThan(available)) {
        throw new BadRequestException(`Receipt exceeds produced quantity not yet received (${available.toString()})`);
      }
      const warehouseId = dto.warehouseId ?? order.warehouseId;
      const wh = warehouseId
        ? await tx.warehouse.findFirst({ where: { id: warehouseId, organizationId: ctx.organizationId, deletedAt: null } })
        : await this.ledger.resolveDefaultWarehouse(tx, ctx.organizationId, order.companyId, order.branchId);
      if (!wh) throw new BadRequestException('Invalid warehouse');
      let locationId = dto.locationId ?? order.locationId ?? undefined;
      if (locationId) {
        const loc = await tx.warehouseLocation.findFirst({ where: { id: locationId, warehouseId: wh.id } });
        if (!loc) throw new BadRequestException('Invalid location');
      } else {
        locationId = (await this.ledger.defaultStorageLocation(tx, wh.id)).id;
      }

      const actual = await this.recomputeActualCost(tx, ctx, id);
      let unitCost: Prisma.Decimal;
      if (actual.greaterThan(0) && d(order.qtyProduced).greaterThan(0)) {
        unitCost = actual.div(order.qtyProduced);
      } else {
        // fallback: planned material cost per unit from snapshot
        const costs = await this.plannedCosts(
          tx, ctx.organizationId, parseBomSnapshot(order.bomSnapshot), { operations: [] }, d(order.qtyPlanned),
        );
        unitCost = costs.material.div(order.qtyPlanned);
      }
      unitCost = unitCost.toDecimalPlaces(6);

      const mv = await this.ledger.applyMovement(tx, {
        organizationId: ctx.organizationId, companyId: wh.companyId, warehouseId: wh.id, locationId,
        catalogItemId: order.catalogItemId, type: 'PRODUCTION', quantity: qty, unitCost,
        sourceDocType: SRC_DOC, sourceDocId: id, actorUserId: ctx.userId,
        reason: dto.notes ?? `Finished goods ${order.number}`,
        idempotencyKey: recordKey ? `${recordKey}:mv` : undefined,
        applyMovingAverage: true,
        delta: { onHand: qty },
      });
      const rec = await tx.productionMaterialIssue.create({
        data: {
          productionOrderId: id, catalogItemId: order.catalogItemId, warehouseId: wh.id, locationId,
          quantity: qty, unitCost, kind: 'FG_RECEIPT', stockMovementId: mv.id, notes: dto.notes,
          actorUserId: ctx.userId, idempotencyKey: recordKey,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCTION_FG_RECEIVED,
        aggregateType: 'production_order', aggregateId: id,
        payload: { catalogItemId: order.catalogItemId, quantity: qty.toString(), unitCost: unitCost.toString() },
        idempotencyKey: `production.finished_goods_received:${rec.id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'production_order.receive_fg', resourceType: 'production_order', resourceId: id,
        changes: { after: { quantity: qty.toString(), unitCost: unitCost.toString(), locationId } }, requestId, tx,
      });
      return rec;
    });
  }

  // -------------------------------------------------------------- dashboard
  async dashboard(ctx: AuthContext) {
    const org = ctx.organizationId;
    const now = new Date();
    const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    const [
      openOrders, releasedOrders, ordersInProgress, completedOrders, draftOrders, lateOrders,
      activeBoms, pendingBomApprovals, workCenters, openMrpSuggestions, mrpRunsWithOpen, produced30d, plannedCostOpen,
    ] = await Promise.all([
      this.prisma.productionOrder.count({ where: { organizationId: org, status: { in: OPEN_STATUSES } } }),
      this.prisma.productionOrder.count({ where: { organizationId: org, status: 'RELEASED' } }),
      this.prisma.productionOrder.count({ where: { organizationId: org, status: 'IN_PROGRESS' } }),
      this.prisma.productionOrder.count({ where: { organizationId: org, status: 'COMPLETED' } }),
      this.prisma.productionOrder.count({ where: { organizationId: org, status: 'DRAFT' } }),
      this.prisma.productionOrder.count({
        where: { organizationId: org, status: { in: LIVE_STATUSES }, plannedEnd: { lt: now } },
      }),
      this.prisma.bomHeader.count({ where: { organizationId: org, status: 'APPROVED' } }),
      this.prisma.bomHeader.count({ where: { organizationId: org, status: 'PENDING_APPROVAL' } }),
      this.prisma.workCenter.count({ where: { organizationId: org, status: 'ACTIVE' } }),
      this.prisma.mrpSuggestion.count({ where: { status: 'OPEN', mrpRun: { organizationId: org } } }),
      this.prisma.mrpRun.count({ where: { organizationId: org, suggestions: { some: { status: 'OPEN' } } } }),
      this.prisma.productionReport.aggregate({
        where: { productionOrder: { organizationId: org }, reportedAt: { gte: since }, reversedAt: null },
        _sum: { qtyGood: true, qtyRejected: true },
      }),
      this.prisma.productionOrder.aggregate({
        where: { organizationId: org, status: { in: LIVE_STATUSES } }, _sum: { plannedCost: true, actualCost: true },
      }),
    ]);
    return {
      openOrders,
      openOrdersCount: openOrders,
      releasedOrders,
      ordersInProgress,
      completedOrders,
      draftOrders,
      lateOrders,
      activeBoms,
      pendingBomApprovals,
      workCenters,
      openMrpSuggestions,
      pendingMrpRuns: mrpRunsWithOpen,
      qtyProducedLast30d: d(produced30d._sum.qtyGood ?? 0).toString(),
      qtyRejectedLast30d: d(produced30d._sum.qtyRejected ?? 0).toString(),
      ...(this.canSeeCosts(ctx)
        ? {
            plannedCostOpen: d(plannedCostOpen._sum.plannedCost ?? 0).toString(),
            actualCostOpen: d(plannedCostOpen._sum.actualCost ?? 0).toString(),
          }
        : {}),
    };
  }

  // --------------------------------------------------------------- capacity
  async capacity(ctx: AuthContext, q: CapacityQueryDto) {
    const from = q.from ? new Date(q.from) : new Date();
    from.setUTCHours(0, 0, 0, 0);
    const to = q.to ? new Date(q.to) : new Date(from.getTime() + 14 * 24 * 3600 * 1000);
    if (to < from) throw new BadRequestException('"to" must be after "from"');
    const days = Math.min(366, Math.ceil((to.getTime() - from.getTime()) / 86_400_000) + 1);

    const centers = await this.prisma.workCenter.findMany({
      where: { organizationId: ctx.organizationId, status: 'ACTIVE', ...(q.workCenterId ? { id: q.workCenterId } : {}) },
      include: { downtimes: { where: { startsAt: { lte: to }, endsAt: { gte: from } } } },
      orderBy: { code: 'asc' },
    });
    const ops = await this.prisma.productionOrderOperation.findMany({
      where: {
        workCenterId: { in: centers.map((c) => c.id) },
        status: { not: 'COMPLETED' },
        productionOrder: {
          organizationId: ctx.organizationId,
          status: { in: LIVE_STATUSES },
          AND: [
            { OR: [{ plannedStart: null }, { plannedStart: { lte: to } }] },
            { OR: [{ plannedEnd: null }, { plannedEnd: { gte: from } }] },
          ],
        },
      },
      include: { productionOrder: { select: { qtyPlanned: true } } },
    });

    const rows = centers.map((wc) => {
      const cal = (wc.calendarJson ?? {}) as { hoursPerDay?: number; workDays?: number[] };
      const hoursPerDay = Number(cal.hoursPerDay ?? 8);
      const workDays = Array.isArray(cal.workDays) ? cal.workDays : [1, 2, 3, 4, 5];
      let available = 0;
      let downtimeHours = 0;
      for (let i = 0; i < days; i++) {
        const day = new Date(from.getTime() + i * 86_400_000);
        if (!workDays.includes(day.getUTCDay())) continue;
        const dayEnd = new Date(day.getTime() + 86_400_000);
        let down = 0;
        for (const dt of wc.downtimes) {
          const s = Math.max(day.getTime(), dt.startsAt.getTime());
          const e = Math.min(dayEnd.getTime(), dt.endsAt.getTime());
          if (e > s) down += (e - s) / 3_600_000;
        }
        down = Math.min(down, hoursPerDay);
        downtimeHours += down;
        available += hoursPerDay - down;
      }
      const wcOps = ops.filter((o) => o.workCenterId === wc.id);
      let load = d(0);
      for (const o of wcOps) {
        const remaining = Prisma.Decimal.max(d(0), d(o.productionOrder.qtyPlanned).minus(o.qtyCompleted));
        load = load.plus(d(o.setupMinutes).plus(d(o.runMinutesPerUnit).mul(remaining)).div(60));
      }
      const loadHours = Number(load.toDecimalPlaces(2));
      const availableHours = Number(available.toFixed(2));
      return {
        workCenterId: wc.id, code: wc.code, name: wc.name,
        capacityPerHour: wc.capacityPerHour,
        availableHours, downtimeHours: Number(downtimeHours.toFixed(2)), loadHours,
        freeHours: Number((availableHours - loadHours).toFixed(2)),
        utilizationPercent: availableHours > 0 ? Number(((loadHours / availableHours) * 100).toFixed(1)) : loadHours > 0 ? 100 : 0,
        overloaded: loadHours > availableHours,
        openOperations: wcOps.length,
      };
    });
    return {
      from: from.toISOString(), to: to.toISOString(), workCenters: rows,
      totals: {
        availableHours: Number(rows.reduce((a, r) => a + r.availableHours, 0).toFixed(2)),
        loadHours: Number(rows.reduce((a, r) => a + r.loadHours, 0).toFixed(2)),
      },
    };
  }
}
