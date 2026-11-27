import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { MrpSuggestionKind, MrpSuggestionStatus, Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  applyLotRounding, BomDef, BomExplosionError, BomMap, detectAnyCycle, explodeSingleLevel, MAX_BOM_DEPTH,
} from '../../common/production/bom-explosion';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { ConvertSuggestionDto, MrpSuggestionListQueryDto, RunMrpDto } from './dto/production.dto';
import { EngineeringService, resolveCompany } from './engineering.service';
import {
  parseBomSnapshot, ProductionOrdersService, snapshotRequirements,
} from './production-orders.service';

type Dec = Prisma.Decimal;
const DAY = 86_400_000;

interface Demand {
  qty: Dec;
  requiredDate: Date;
  sources: Set<string>;
}

@Injectable()
export class MrpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly engineering: EngineeringService,
    private readonly orders: ProductionOrdersService,
  ) {}

  // ------------------------------------------------------------------ helpers
  /** Low level code: longest distance from any top-level product (0 = never a component). */
  private lowLevelCodes(boms: BomMap): Map<string, number> {
    const children = new Map<string, string[]>();
    const indeg = new Map<string, number>();
    const touch = (id: string) => { if (!indeg.has(id)) indeg.set(id, 0); };
    for (const [id, bom] of boms) {
      touch(id);
      for (const l of bom.items) {
        touch(l.componentId);
        children.set(id, [...(children.get(id) ?? []), l.componentId]);
        indeg.set(l.componentId, (indeg.get(l.componentId) ?? 0) + 1);
      }
    }
    const level = new Map<string, number>([...indeg.keys()].map((k) => [k, 0]));
    const queue = [...indeg.entries()].filter(([, n]) => n === 0).map(([k]) => k);
    while (queue.length) {
      const id = queue.shift()!;
      for (const c of children.get(id) ?? []) {
        level.set(c, Math.max(level.get(c) ?? 0, (level.get(id) ?? 0) + 1));
        indeg.set(c, (indeg.get(c) ?? 0) - 1);
        if (indeg.get(c) === 0) queue.push(c);
      }
    }
    return level;
  }

  /** One level explosion, expanding phantoms recursively (they have no stock/netting of their own). */
  private dependentDemand(boms: BomMap, bom: BomDef, qty: Dec, depth = 0): Map<string, Dec> {
    if (depth > MAX_BOM_DEPTH) throw new BomExplosionError('MAX_DEPTH', 'BOM depth exceeded');
    const out = new Map<string, Dec>();
    for (const l of explodeSingleLevel(bom, qty)) {
      const child = boms.get(l.componentId);
      if (l.isPhantom && child && child.items.length) {
        for (const [k, v] of this.dependentDemand(boms, child, l.quantity, depth + 1)) {
          out.set(k, (out.get(k) ?? d(0)).plus(v));
        }
      } else {
        out.set(l.componentId, (out.get(l.componentId) ?? d(0)).plus(l.quantity));
      }
    }
    return out;
  }

  private addDemand(map: Map<string, Demand>, itemId: string, qty: Dec, date: Date, source: string) {
    if (qty.lessThanOrEqualTo(0)) return;
    const cur = map.get(itemId);
    if (cur) {
      cur.qty = cur.qty.plus(qty);
      if (date < cur.requiredDate) cur.requiredDate = date;
      cur.sources.add(source);
    } else {
      map.set(itemId, { qty, requiredDate: date, sources: new Set([source]) });
    }
  }

  // ---------------------------------------------------------------------- run
  async run(ctx: AuthContext, dto: RunMrpDto, requestId?: string) {
    const org = ctx.organizationId;
    const companyId = resolveCompany(ctx, dto.companyId);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const horizonStart = dto.horizonStart ? new Date(dto.horizonStart) : today;
    horizonStart.setUTCHours(0, 0, 0, 0);
    const horizonEnd = dto.horizonEnd
      ? new Date(dto.horizonEnd)
      : new Date(horizonStart.getTime() + (dto.horizonDays ?? 30) * DAY);
    if (horizonEnd < horizonStart) throw new BadRequestException('horizonEnd must be after horizonStart');
    const includeSafety = dto.includeSafetyStock ?? true;
    const defMinLot = d(dto.defaultMinLot ?? 1);
    const defMultiple = d(dto.defaultLotMultiple ?? 1);
    const defPurchaseLead = dto.defaultPurchaseLeadDays ?? 0;
    const lotRules = new Map((dto.lotRules ?? []).map((r) => [r.catalogItemId, r]));

    if (dto.warehouseId) {
      const wh = await this.prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, organizationId: org, deletedAt: null },
      });
      if (!wh) throw new BadRequestException('Invalid warehouse');
    }

    // ---- master data
    const boms = await this.engineering.loadApprovedBomMap(this.prisma, org, { companyId });
    let cycle: string[] | null;
    try {
      cycle = detectAnyCycle(boms);
    } catch (e) {
      if (e instanceof BomExplosionError) throw new BadRequestException(`BOM structure invalid: ${e.message}`);
      throw e;
    }
    if (cycle) throw new BadRequestException('BOM cycle detected in approved BOMs');
    const levels = this.lowLevelCodes(boms);

    const catalog = await this.prisma.catalogItem.findMany({
      where: { organizationId: org, type: 'PRODUCT', deletedAt: null },
      select: { id: true, code: true, name: true, minStockQty: true },
    });
    const cat = new Map(catalog.map((c) => [c.id, c]));

    const routings = await this.prisma.routingHeader.findMany({
      where: { organizationId: org, companyId, status: 'ACTIVE' },
      orderBy: { version: 'desc' },
      include: { operations: true },
    });
    const routingByItem = new Map<string, (typeof routings)[number]>();
    for (const r of routings) if (!routingByItem.has(r.catalogItemId)) routingByItem.set(r.catalogItemId, r);

    // ---- supply side
    const balances = await this.prisma.stockBalance.groupBy({
      by: ['catalogItemId'],
      where: { organizationId: org, ...(dto.warehouseId ? { warehouseId: dto.warehouseId } : {}) },
      _sum: { onHand: true, reserved: true, blocked: true },
    });
    const stock = new Map(balances.map((b) => [b.catalogItemId, {
      onHand: d(b._sum.onHand ?? 0), reserved: d(b._sum.reserved ?? 0).plus(b._sum.blocked ?? 0),
    }]));

    const onOrder = new Map<string, Dec>();
    const inProd = new Map<string, Dec>();
    const bump = (m: Map<string, Dec>, k: string, v: Dec) => m.set(k, (m.get(k) ?? d(0)).plus(v));

    const poItems = await this.prisma.purchaseOrderItem.findMany({
      where: {
        catalogItemId: { not: null },
        purchaseOrder: {
          organizationId: org, companyId, status: { in: ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED'] },
        },
      },
      select: { catalogItemId: true, quantity: true, quantityReceived: true },
    });
    for (const i of poItems) {
      const open = d(i.quantity).minus(i.quantityReceived);
      if (open.greaterThan(0) && i.catalogItemId) bump(onOrder, i.catalogItemId, open);
    }
    const prItems = await this.prisma.purchaseRequestItem.findMany({
      where: { purchaseRequest: { organizationId: org, companyId, status: { in: ['DRAFT', 'SUBMITTED', 'APPROVED'] } } },
      select: { catalogItemId: true, quantity: true },
    });
    for (const i of prItems) bump(onOrder, i.catalogItemId, d(i.quantity));

    const openOrders = await this.prisma.productionOrder.findMany({
      where: {
        organizationId: org, companyId,
        status: { in: ['DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'PAUSED'] },
      },
      select: {
        id: true, number: true, status: true, catalogItemId: true, qtyPlanned: true, qtyProduced: true,
        bomSnapshot: true,
      },
    });
    const gross = new Map<string, Demand>();
    for (const o of openOrders) {
      const remaining = d(o.qtyPlanned).minus(o.qtyProduced);
      if (remaining.lessThanOrEqualTo(0)) continue;
      bump(inProd, o.catalogItemId, remaining);
      // components of not-yet-released orders are not reserved: they are dependent demand
      if (o.status === 'DRAFT' || o.status === 'PLANNED') {
        for (const r of snapshotRequirements(parseBomSnapshot(o.bomSnapshot), remaining)) {
          this.addDemand(gross, r.componentItemId, r.quantity, horizonStart, `OP ${o.number}`);
        }
      }
    }
    // approved suggestions not converted yet count as planned supply
    const approved = await this.prisma.mrpSuggestion.findMany({
      where: { status: 'APPROVED', mrpRun: { organizationId: org, companyId } },
      select: { kind: true, catalogItemId: true, quantity: true },
    });
    for (const s of approved) bump(s.kind === 'PRODUCE' ? inProd : onOrder, s.catalogItemId, d(s.quantity));

    // ---- demand side: open sales orders (net of already reserved/consumed quantity)
    const salesOrders = await this.prisma.salesOrder.findMany({
      where: { organizationId: org, companyId, status: { in: ['CONFIRMED', 'IN_FULFILLMENT'] } },
      include: { items: true },
    });
    const reservations = await this.prisma.stockReservation.findMany({
      where: {
        organizationId: org, status: { in: ['ACTIVE', 'CONSUMED'] },
        salesOrderId: { in: salesOrders.map((s) => s.id) },
      },
      select: { salesOrderItemId: true, salesOrderId: true, catalogItemId: true, quantity: true },
    });
    const coveredByItem = new Map<string, Dec>();
    for (const r of reservations) {
      const key = r.salesOrderItemId ?? `${r.salesOrderId}:${r.catalogItemId}`;
      coveredByItem.set(key, (coveredByItem.get(key) ?? d(0)).plus(r.quantity));
    }
    let salesDemandLines = 0;
    for (const so of salesOrders) {
      for (const it of so.items) {
        if (it.itemType !== 'PRODUCT' || !it.catalogItemId) continue;
        const covered = coveredByItem.get(it.id) ?? coveredByItem.get(`${so.id}:${it.catalogItemId}`) ?? d(0);
        const need = d(it.quantity).minus(covered);
        if (need.lessThanOrEqualTo(0)) continue;
        salesDemandLines++;
        this.addDemand(gross, it.catalogItemId, need, horizonStart, `PV ${so.number}`);
      }
    }
    // optional forecast (empty by default)
    for (const f of dto.forecast ?? []) {
      const date = f.date ? new Date(f.date) : horizonStart;
      if (date > horizonEnd) continue;
      this.addDemand(gross, f.catalogItemId, d(f.quantity), date < horizonStart ? horizonStart : date, 'FORECAST');
    }

    // ---- explode & net by low level code
    type Req = Prisma.MrpRequirementCreateManyInput;
    type Sug = Prisma.MrpSuggestionCreateManyInput;
    const requirements: Omit<Req, 'mrpRunId'>[] = [];
    const suggestions: Omit<Sug, 'mrpRunId'>[] = [];
    const processed = new Set<string>();

    const nextItem = () => {
      let best: string | null = null;
      for (const id of gross.keys()) {
        if (processed.has(id)) continue;
        if (best === null) { best = id; continue; }
        const lb = levels.get(best) ?? 0;
        const li = levels.get(id) ?? 0;
        if (li < lb || (li === lb && id < best)) best = id;
      }
      return best;
    };

    for (let guard = 0; guard < 100_000; guard++) {
      const itemId = nextItem();
      if (!itemId) break;
      processed.add(itemId);
      const g = gross.get(itemId)!;
      const item = cat.get(itemId);
      if (!item) continue; // services / deleted items are not planned

      const st = stock.get(itemId) ?? { onHand: d(0), reserved: d(0) };
      const oo = onOrder.get(itemId) ?? d(0);
      const ip = inProd.get(itemId) ?? d(0);
      const safety = includeSafety ? d(item.minStockQty ?? 0) : d(0);
      const available = st.onHand.minus(st.reserved);
      const net = Prisma.Decimal.max(d(0), g.qty.plus(safety).minus(available).minus(oo).minus(ip));

      const rule = lotRules.get(itemId);
      const bom = boms.get(itemId);
      const hasBom = !!bom && bom.items.length > 0;
      const suggested = net.greaterThan(0)
        ? applyLotRounding(net, rule?.minLot ?? defMinLot, rule?.multiple ?? defMultiple)
        : d(0);

      let leadTimeDays = 0;
      if (hasBom) {
        const routing = routingByItem.get(itemId);
        if (routing) {
          const minutes = routing.operations.reduce(
            (a, o) => a.plus(d(o.setupMinutes)).plus(d(o.runMinutesPerUnit).mul(suggested.greaterThan(0) ? suggested : 1)).plus(o.waitMinutes),
            d(0),
          );
          leadTimeDays = Math.ceil(Number(minutes.div(60 * 8)));
        }
        if (rule?.leadTimeDays !== undefined) leadTimeDays = rule.leadTimeDays;
      } else {
        leadTimeDays = rule?.leadTimeDays ?? defPurchaseLead;
      }

      requirements.push({
        catalogItemId: itemId, itemCode: item.code, itemName: item.name,
        level: levels.get(itemId) ?? 0,
        qtyGross: roundMoney(g.qty), qtyOnHand: roundMoney(st.onHand), qtyReserved: roundMoney(st.reserved),
        qtyOnOrder: roundMoney(oo), qtyInProduction: roundMoney(ip),
        qtyNet: roundMoney(net), qtySuggested: roundMoney(suggested),
        requiredDate: g.requiredDate,
        demandSource: [...g.sources].slice(0, 5).join(', ').slice(0, 255),
      });

      if (suggested.lessThanOrEqualTo(0)) continue;
      suggestions.push({
        kind: hasBom ? 'PRODUCE' : 'PURCHASE',
        catalogItemId: itemId, itemCode: item.code, itemName: item.name,
        quantity: roundMoney(suggested),
        requiredDate: g.requiredDate, leadTimeDays,
        notes: `Net ${roundMoney(net).toString()} for demand ${roundMoney(g.qty).toString()} (${[...g.sources].slice(0, 3).join(', ')})`,
      });

      if (hasBom && bom) {
        const childDate = new Date(Math.max(horizonStart.getTime(), g.requiredDate.getTime() - leadTimeDays * DAY));
        for (const [cid, cq] of this.dependentDemand(boms, bom, suggested)) {
          this.addDemand(gross, cid, cq, childDate, `MRP ${item.code}`);
        }
      }
    }

    // ---- persist
    const run = await this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(org, companyId, 'MRP_RUN', tx);
      const created = await tx.mrpRun.create({
        data: {
          organizationId: org, companyId, branchId: dto.branchId ?? ctx.branchId ?? null,
          warehouseId: dto.warehouseId, number, horizonStart, horizonEnd, status: 'COMPLETED',
          parameters: {
            includeSafetyStock: includeSafety, defaultMinLot: defMinLot.toString(),
            defaultLotMultiple: defMultiple.toString(), defaultPurchaseLeadDays: defPurchaseLead,
            forecastLines: dto.forecast?.length ?? 0, lotRules: dto.lotRules?.length ?? 0,
          } as Prisma.InputJsonValue,
          summary: {
            salesDemandLines, requirements: requirements.length, suggestions: suggestions.length,
            produce: suggestions.filter((s) => s.kind === 'PRODUCE').length,
            purchase: suggestions.filter((s) => s.kind === 'PURCHASE').length,
          } as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });
      if (requirements.length) {
        await tx.mrpRequirement.createMany({ data: requirements.map((r) => ({ ...r, mrpRunId: created.id })) });
      }
      if (suggestions.length) {
        await tx.mrpSuggestion.createMany({ data: suggestions.map((s) => ({ ...s, mrpRunId: created.id })) });
      }
      // previous runs become stale; their still-open suggestions expire
      const prev = await tx.mrpRun.findMany({
        where: { organizationId: org, companyId, id: { not: created.id }, stale: false },
        select: { id: true },
      });
      if (prev.length) {
        const ids = prev.map((p) => p.id);
        await tx.mrpRun.updateMany({ where: { id: { in: ids } }, data: { stale: true } });
        await tx.mrpSuggestion.updateMany({
          where: { mrpRunId: { in: ids }, status: 'OPEN' }, data: { status: 'EXPIRED' },
        });
      }
      await this.outbox.enqueue({
        organizationId: org, eventType: EVENT_TYPES.MRP_RUN_COMPLETED, aggregateType: 'mrp_run',
        aggregateId: created.id,
        payload: { number, suggestions: suggestions.length }, idempotencyKey: `mrp.run_completed:${created.id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'mrp.run', resourceType: 'mrp_run', resourceId: created.id,
        changes: { after: { number, suggestions: suggestions.length } }, requestId, tx,
      });
      return created;
    });
    return this.getRun(ctx, run.id);
  }

  // -------------------------------------------------------------------- query
  async listRuns(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.MrpRunWhereInput = { organizationId: ctx.organizationId };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.mrpRun.count({ where }),
      this.prisma.mrpRun.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' },
        include: { _count: { select: { suggestions: true, requirements: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getRun(ctx: AuthContext, id: string) {
    const run = await this.prisma.mrpRun.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        requirements: { orderBy: [{ level: 'asc' }, { itemCode: 'asc' }] },
        suggestions: { orderBy: [{ kind: 'asc' }, { itemCode: 'asc' }] },
      },
    });
    if (!run) throw new NotFoundException('MRP run not found');
    return {
      ...run,
      suggestions: run.suggestions.map((s) => ({ ...s, type: s.kind, suggestedQty: s.quantity })),
    };
  }

  async listSuggestions(ctx: AuthContext, query: MrpSuggestionListQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.MrpSuggestionWhereInput = {
      mrpRun: { organizationId: ctx.organizationId },
      ...(query.status ? { status: query.status as MrpSuggestionStatus } : {}),
      ...(query.kind ? { kind: query.kind as MrpSuggestionKind } : {}),
      ...(query.mrpRunId ? { mrpRunId: query.mrpRunId } : {}),
      ...(query.search
        ? { OR: [
            { itemCode: { contains: query.search, mode: 'insensitive' } },
            { itemName: { contains: query.search, mode: 'insensitive' } },
          ] }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.mrpSuggestion.count({ where }),
      this.prisma.mrpSuggestion.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' },
        include: { mrpRun: { select: { number: true, stale: true } } },
      }),
    ]);
    const data = rows.map((s) => ({ ...s, type: s.kind, suggestedQty: s.quantity }));
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  // ------------------------------------------------------------- suggestions
  private async loadSuggestion(tx: Prisma.TransactionClient | PrismaService, ctx: AuthContext, id: string) {
    const s = await tx.mrpSuggestion.findFirst({
      where: { id, mrpRun: { organizationId: ctx.organizationId } },
      include: { mrpRun: true },
    });
    if (!s) throw new NotFoundException('MRP suggestion not found');
    return s;
  }

  async approveSuggestion(ctx: AuthContext, id: string, requestId?: string) {
    return this.moveSuggestion(ctx, id, ['OPEN'], 'APPROVED', 'mrp.suggestion_approve', requestId);
  }

  async rejectSuggestion(ctx: AuthContext, id: string, requestId?: string) {
    return this.moveSuggestion(ctx, id, ['OPEN', 'APPROVED'], 'REJECTED', 'mrp.suggestion_reject', requestId);
  }

  private async moveSuggestion(
    ctx: AuthContext, id: string, from: MrpSuggestionStatus[], to: MrpSuggestionStatus, action: string,
    requestId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const s = await this.loadSuggestion(tx, ctx, id);
      if (!from.includes(s.status)) {
        throw new BadRequestException(`Suggestion must be ${from.join('/')} (current: ${s.status})`);
      }
      const res = await tx.mrpSuggestion.updateMany({ where: { id, status: s.status }, data: { status: to } });
      if (res.count !== 1) throw new ConflictException('Suggestion was modified concurrently');
      await this.audit.record({
        ctx, action, resourceType: 'mrp_suggestion', resourceId: id,
        changes: { before: { status: s.status }, after: { status: to } }, requestId, tx,
      });
      return tx.mrpSuggestion.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Converts an APPROVED suggestion into a production order (PRODUCE) or purchase request (PURCHASE). */
  async convertSuggestion(ctx: AuthContext, id: string, dto: ConvertSuggestionDto = {}, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const s = await this.loadSuggestion(tx, ctx, id);
      if (s.status !== 'APPROVED') {
        throw new BadRequestException(`Suggestion must be APPROVED before conversion (current: ${s.status})`);
      }
      // claim first: prevents double conversion under concurrency
      const claim = await tx.mrpSuggestion.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'CONVERTED' } });
      if (claim.count !== 1) throw new ConflictException('Suggestion was modified concurrently');
      const run = s.mrpRun;

      let docType: string;
      let doc: { id: string; number: string };
      if (s.kind === 'PRODUCE') {
        const order = await this.orders.createInTx(
          ctx, tx,
          {
            companyId: run.companyId, branchId: dto.branchId ?? run.branchId ?? undefined,
            catalogItemId: s.catalogItemId, qtyPlanned: Number(s.quantity.toString()),
            warehouseId: dto.warehouseId ?? run.warehouseId ?? undefined,
            plannedEnd: s.requiredDate.toISOString(),
            demandSourceType: 'MRP_SUGGESTION', demandSourceId: s.id,
            notes: `MRP ${run.number}: ${s.notes ?? ''}`.slice(0, 500),
            idempotencyKey: dto.idempotencyKey ?? `mrp-conv:${s.id}`,
            plan: dto.plan,
          },
          requestId,
        );
        docType = 'PRODUCTION_ORDER';
        doc = order;
      } else {
        const item = await tx.catalogItem.findFirst({
          where: { id: s.catalogItemId, organizationId: ctx.organizationId, deletedAt: null },
          include: { unit: true },
        });
        if (!item) throw new BadRequestException('Item no longer available');
        const number = await this.numbers.next(ctx.organizationId, run.companyId, 'PURCHASE_REQUEST', tx);
        const pr = await tx.purchaseRequest.create({
          data: {
            organizationId: ctx.organizationId, companyId: run.companyId,
            branchId: dto.branchId ?? run.branchId, number, priority: 'NORMAL',
            justification: `MRP ${run.number}`,
            neededBy: s.requiredDate, requestedById: ctx.userId,
            idempotencyKey: dto.idempotencyKey ?? `mrp-conv:${s.id}`,
            items: {
              create: [{
                catalogItemId: item.id, quantity: s.quantity, itemCode: item.code, itemName: item.name,
                unitCode: item.unit.code, notes: `MRP suggestion ${s.id}`.slice(0, 255),
              }],
            },
          },
        });
        docType = 'PURCHASE_REQUEST';
        doc = pr;
      }
      const updated = await tx.mrpSuggestion.update({
        where: { id }, data: { convertedDocType: docType, convertedDocId: doc.id },
      });
      await this.audit.record({
        ctx, action: 'mrp.suggestion_convert', resourceType: 'mrp_suggestion', resourceId: id,
        changes: { after: { docType, docId: doc.id, number: doc.number } }, requestId, tx,
      });
      return { suggestion: updated, document: { type: docType, id: doc.id, number: doc.number } };
    });
  }
}
