import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { BOM_TRANSITIONS, BomStatusCode, EVENT_TYPES } from '@core/contracts';
import { BomStatus, Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  BomDef, BomExplosionError, BomMap, detectCycle, MAX_BOM_DEPTH,
} from '../../common/production/bom-explosion';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  BomItemDto, BomListQueryDto, CopyBomDto, CreateBomDto, CreateDowntimeDto, CreateProductionResourceDto,
  CreateRoutingDto, CreateWorkCenterDto, RoutingOperationDto, UpdateBomDto, UpdateRoutingDto,
  UpdateWorkCenterDto,
} from './dto/production.dto';

type Tx = Prisma.TransactionClient;

export function resolveCompany(ctx: AuthContext, companyId?: string | null): string {
  const id = companyId || ctx.companyId;
  if (!id) throw new BadRequestException('companyId is required');
  return id;
}

@Injectable()
export class EngineeringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ work centers
  async listWorkCenters(ctx: AuthContext, query: PaginationQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.WorkCenterWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.search
        ? { OR: [
            { code: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.workCenter.count({ where }),
      this.prisma.workCenter.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { code: 'asc' },
        include: { resources: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getWorkCenter(ctx: AuthContext, id: string) {
    const wc = await this.prisma.workCenter.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { resources: true, downtimes: { orderBy: { startsAt: 'desc' }, take: 50 } },
    });
    if (!wc) throw new NotFoundException('Work center not found');
    return wc;
  }

  async createWorkCenter(ctx: AuthContext, dto: CreateWorkCenterDto, requestId?: string) {
    const exists = await this.prisma.workCenter.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code: dto.code } },
    });
    if (exists) throw new ConflictException('Work center code already exists');
    return this.prisma.$transaction(async (tx) => {
      const wc = await tx.workCenter.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId ?? ctx.companyId ?? null,
          code: dto.code,
          name: dto.name,
          description: dto.description,
          capacityPerHour: d(dto.capacityPerHour ?? 1),
          costPerHour: d(dto.costPerHour ?? 0),
          calendarJson: (dto.calendarJson ?? {}) as Prisma.InputJsonValue,
        },
      });
      await this.audit.record({
        ctx, action: 'work_center.create', resourceType: 'work_center', resourceId: wc.id,
        changes: { after: { code: wc.code } }, requestId, tx,
      });
      return wc;
    });
  }

  async updateWorkCenter(ctx: AuthContext, id: string, dto: UpdateWorkCenterDto, requestId?: string) {
    await this.getWorkCenter(ctx, id);
    if (dto.code) {
      const dup = await this.prisma.workCenter.findFirst({
        where: { organizationId: ctx.organizationId, code: dto.code, NOT: { id } },
      });
      if (dup) throw new ConflictException('Work center code already exists');
    }
    return this.prisma.$transaction(async (tx) => {
      const wc = await tx.workCenter.update({
        where: { id },
        data: {
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.capacityPerHour !== undefined ? { capacityPerHour: d(dto.capacityPerHour) } : {}),
          ...(dto.costPerHour !== undefined ? { costPerHour: d(dto.costPerHour) } : {}),
          ...(dto.calendarJson !== undefined ? { calendarJson: dto.calendarJson as Prisma.InputJsonValue } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
      await this.audit.record({
        ctx, action: 'work_center.update', resourceType: 'work_center', resourceId: id,
        changes: { after: dto as unknown as Record<string, unknown> }, requestId, tx,
      });
      return wc;
    });
  }

  async listResources(ctx: AuthContext) {
    return this.prisma.productionResource.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { code: 'asc' },
      include: { workCenter: { select: { id: true, code: true, name: true } } },
    });
  }

  async createResource(ctx: AuthContext, dto: CreateProductionResourceDto, requestId?: string) {
    if (dto.workCenterId) await this.getWorkCenter(ctx, dto.workCenterId);
    const dup = await this.prisma.productionResource.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code: dto.code } },
    });
    if (dup) throw new ConflictException('Resource code already exists');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.productionResource.create({
        data: {
          organizationId: ctx.organizationId,
          workCenterId: dto.workCenterId,
          code: dto.code,
          name: dto.name,
          kind: dto.kind ?? 'MACHINE',
          costPerHour: d(dto.costPerHour ?? 0),
        },
      });
      await this.audit.record({
        ctx, action: 'production_resource.create', resourceType: 'production_resource', resourceId: r.id,
        changes: { after: { code: r.code } }, requestId, tx,
      });
      return r;
    });
  }

  async createDowntime(ctx: AuthContext, workCenterId: string, dto: CreateDowntimeDto, requestId?: string) {
    await this.getWorkCenter(ctx, workCenterId);
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    return this.prisma.$transaction(async (tx) => {
      const dt = await tx.workCenterDowntime.create({
        data: { workCenterId, startsAt, endsAt, reason: dto.reason, kind: dto.kind ?? 'MAINTENANCE' },
      });
      await this.audit.record({
        ctx, action: 'work_center.downtime', resourceType: 'work_center', resourceId: workCenterId,
        changes: { after: dto as unknown as Record<string, unknown> }, requestId, tx,
      });
      return dt;
    });
  }

  async listDowntimes(ctx: AuthContext, workCenterId: string) {
    await this.getWorkCenter(ctx, workCenterId);
    return this.prisma.workCenterDowntime.findMany({ where: { workCenterId }, orderBy: { startsAt: 'desc' } });
  }

  async deleteDowntime(ctx: AuthContext, workCenterId: string, downtimeId: string, requestId?: string) {
    await this.getWorkCenter(ctx, workCenterId);
    const dt = await this.prisma.workCenterDowntime.findFirst({ where: { id: downtimeId, workCenterId } });
    if (!dt) throw new NotFoundException('Downtime not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.workCenterDowntime.delete({ where: { id: downtimeId } });
      await this.audit.record({
        ctx, action: 'work_center.downtime_delete', resourceType: 'work_center', resourceId: workCenterId,
        changes: { before: { downtimeId } }, requestId, tx,
      });
    });
    return { ok: true };
  }

  // -------------------------------------------------------------------- BOMs
  /** Effective approved BOMs per produced item. Optional candidate overrides its product entry. */
  async loadApprovedBomMap(
    client: Tx | PrismaService,
    organizationId: string,
    opts: { companyId?: string; candidate?: BomDef; onDate?: Date } = {},
  ): Promise<BomMap> {
    const onDate = opts.onDate ?? new Date();
    const headers = await client.bomHeader.findMany({
      where: {
        organizationId,
        status: 'APPROVED',
        ...(opts.companyId ? { companyId: opts.companyId } : {}),
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: onDate } }] },
          { OR: [{ validTo: null }, { validTo: { gte: onDate } }] },
        ],
      },
      include: { items: true },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });
    const map: BomMap = new Map();
    for (const h of headers) {
      if (map.has(h.catalogItemId)) continue; // highest version first
      map.set(h.catalogItemId, this.toBomDef(h));
    }
    if (opts.candidate) map.set(opts.candidate.productId, opts.candidate);
    return map;
  }

  toBomDef(h: {
    catalogItemId: string;
    scrapPercent: Prisma.Decimal;
    items: Array<{ componentItemId: string; quantity: Prisma.Decimal; scrapPercent: Prisma.Decimal; isPhantom: boolean }>;
  }): BomDef {
    return {
      productId: h.catalogItemId,
      scrapPercent: h.scrapPercent,
      items: h.items.map((i) => ({
        componentId: i.componentItemId,
        quantity: i.quantity,
        scrapPercent: i.scrapPercent,
        isPhantom: i.isPhantom,
      })),
    };
  }

  /** Throws BadRequest when candidate creates a cycle or exceeds max depth. */
  async assertNoCycle(
    client: Tx | PrismaService,
    organizationId: string,
    candidate: BomDef,
    companyId?: string,
  ) {
    for (const line of candidate.items) {
      if (line.componentId === candidate.productId) {
        throw new BadRequestException('BOM cycle detected: component references its own parent product');
      }
    }
    const map = await this.loadApprovedBomMap(client, organizationId, { companyId, candidate });
    try {
      const cycle = detectCycle(candidate.productId, map, MAX_BOM_DEPTH);
      if (cycle) {
        const items = await client.catalogItem.findMany({
          where: { organizationId, id: { in: [...new Set(cycle)] } },
          select: { id: true, code: true },
        });
        const code = new Map(items.map((i) => [i.id, i.code]));
        throw new BadRequestException(
          `BOM cycle detected: ${cycle.map((id) => code.get(id) ?? id).join(' -> ')}`,
        );
      }
    } catch (e) {
      if (e instanceof BomExplosionError) {
        throw new BadRequestException(`BOM structure invalid: ${e.message}`);
      }
      throw e;
    }
  }

  private async validateItems(tx: Tx | PrismaService, ctx: AuthContext, parentId: string, items: BomItemDto[]) {
    const seen = new Set<string>();
    const rows: Array<{
      lineNumber: number; componentItemId: string; quantity: Prisma.Decimal; unitCode: string;
      scrapPercent: Prisma.Decimal; isPhantom: boolean; notes?: string;
    }> = [];
    let n = 1;
    for (const line of items) {
      if (line.componentItemId === parentId) {
        throw new BadRequestException('BOM cycle detected: component equals parent product');
      }
      if (seen.has(line.componentItemId)) {
        throw new BadRequestException('Duplicate component in BOM; merge quantities');
      }
      seen.add(line.componentItemId);
      const comp = await tx.catalogItem.findFirst({
        where: { id: line.componentItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
        include: { unit: true },
      });
      if (!comp) throw new BadRequestException(`Invalid component ${line.componentItemId}`);
      rows.push({
        lineNumber: n++,
        componentItemId: comp.id,
        quantity: d(line.quantity),
        unitCode: line.unitCode ?? comp.unit.code,
        scrapPercent: d(line.scrapPercent ?? 0),
        isPhantom: !!line.isPhantom,
        notes: line.notes,
      });
    }
    return rows;
  }

  async listBoms(ctx: AuthContext, query: BomListQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.BomHeaderWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status as BomStatus } : {}),
      ...(query.catalogItemId ? { catalogItemId: query.catalogItemId } : {}),
      ...(query.search
        ? { OR: [
            { code: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ] }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.bomHeader.count({ where }),
      this.prisma.bomHeader.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: { _count: { select: { items: true } } },
      }),
    ]);
    const itemIds = [...new Set(rows.map((r) => r.catalogItemId))];
    const items = await this.prisma.catalogItem.findMany({
      where: { organizationId: ctx.organizationId, id: { in: itemIds } },
      select: { id: true, code: true, name: true },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    const data = rows.map((r) => ({
      ...r,
      itemCount: r._count.items,
      productCode: byId.get(r.catalogItemId)?.code,
      productName: byId.get(r.catalogItemId)?.name,
    }));
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getBom(ctx: AuthContext, id: string) {
    const bom = await this.prisma.bomHeader.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: { orderBy: { lineNumber: 'asc' } }, history: { orderBy: { createdAt: 'asc' } } },
    });
    if (!bom) throw new NotFoundException('BOM not found');
    const ids = [bom.catalogItemId, ...bom.items.map((i) => i.componentItemId)];
    const cat = await this.prisma.catalogItem.findMany({
      where: { organizationId: ctx.organizationId, id: { in: ids } },
      select: { id: true, code: true, name: true, avgUnitCost: true, costPrice: true },
    });
    const byId = new Map(cat.map((c) => [c.id, c]));
    return {
      ...bom,
      productCode: byId.get(bom.catalogItemId)?.code,
      productName: byId.get(bom.catalogItemId)?.name,
      items: bom.items.map((i) => ({
        ...i,
        componentCode: byId.get(i.componentItemId)?.code,
        componentName: byId.get(i.componentItemId)?.name,
        componentUnitCost: byId.get(i.componentItemId)?.avgUnitCost ?? byId.get(i.componentItemId)?.costPrice ?? null,
      })),
    };
  }

  async createBom(ctx: AuthContext, dto: CreateBomDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.catalogItem.findFirst({
        where: { id: dto.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
      });
      if (!product) throw new BadRequestException('Invalid product for BOM');
      const rows = await this.validateItems(tx, ctx, product.id, dto.items);
      await this.assertNoCycle(
        tx, ctx.organizationId,
        {
          productId: product.id,
          scrapPercent: d(dto.scrapPercent ?? 0),
          items: rows.map((r) => ({
            componentId: r.componentItemId, quantity: r.quantity, scrapPercent: r.scrapPercent, isPhantom: r.isPhantom,
          })),
        },
        companyId,
      );
      const code = dto.code ?? (await this.numbers.next(ctx.organizationId, companyId, 'BOM', tx));
      let version = 1;
      if (dto.code) {
        const last = await tx.bomHeader.findFirst({
          where: { organizationId: ctx.organizationId, companyId, code },
          orderBy: { version: 'desc' },
        });
        if (last) {
          if (last.catalogItemId !== product.id) throw new ConflictException('BOM code belongs to another product');
          version = last.version + 1;
        }
      }
      const bom = await tx.bomHeader.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          catalogItemId: product.id,
          code,
          name: dto.name,
          version,
          revision: dto.revision ?? 'A',
          validFrom: dto.validFrom ? new Date(dto.validFrom) : null,
          validTo: dto.validTo ? new Date(dto.validTo) : null,
          scrapPercent: d(dto.scrapPercent ?? 0),
          notes: dto.notes,
          createdById: ctx.userId,
          items: { create: rows },
          history: { create: { toStatus: 'DRAFT', actorUserId: ctx.userId } },
        },
        include: { items: true },
      });
      await this.audit.record({
        ctx, action: 'bom.create', resourceType: 'bom', resourceId: bom.id,
        changes: { after: { code, version, catalogItemId: product.id } }, requestId, tx,
      });
      return bom;
    });
  }

  async updateBom(ctx: AuthContext, id: string, dto: UpdateBomDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const bom = await tx.bomHeader.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!bom) throw new NotFoundException('BOM not found');
      if (bom.status !== 'DRAFT') throw new BadRequestException('Only DRAFT BOMs can be edited; copy a new version');
      let rows: Awaited<ReturnType<EngineeringService['validateItems']>> | undefined;
      if (dto.items) {
        rows = await this.validateItems(tx, ctx, bom.catalogItemId, dto.items);
        await this.assertNoCycle(
          tx, ctx.organizationId,
          {
            productId: bom.catalogItemId,
            scrapPercent: d(dto.scrapPercent ?? bom.scrapPercent),
            items: rows.map((r) => ({
              componentId: r.componentItemId, quantity: r.quantity, scrapPercent: r.scrapPercent, isPhantom: r.isPhantom,
            })),
          },
          bom.companyId,
        );
        await tx.bomItem.deleteMany({ where: { bomHeaderId: id } });
        await tx.bomItem.createMany({ data: rows.map((r) => ({ ...r, bomHeaderId: id })) });
      }
      await tx.bomHeader.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.revision !== undefined ? { revision: dto.revision } : {}),
          ...(dto.validFrom !== undefined ? { validFrom: new Date(dto.validFrom) } : {}),
          ...(dto.validTo !== undefined ? { validTo: new Date(dto.validTo) } : {}),
          ...(dto.scrapPercent !== undefined ? { scrapPercent: d(dto.scrapPercent) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      });
      await this.audit.record({
        ctx, action: 'bom.update', resourceType: 'bom', resourceId: id,
        changes: { after: { ...dto, items: dto.items?.length } }, requestId, tx,
      });
      return tx.bomHeader.findUniqueOrThrow({ where: { id }, include: { items: true } });
    });
  }

  private assertTransition(from: BomStatus, to: BomStatus) {
    const allowed = BOM_TRANSITIONS[from as BomStatusCode] ?? [];
    if (!allowed.includes(to as BomStatusCode)) {
      throw new BadRequestException(`Invalid BOM transition ${from} -> ${to}`);
    }
  }

  private async transitionBom(
    ctx: AuthContext, id: string, to: BomStatus, requestId?: string, reason?: string,
    expectedFrom?: BomStatus,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const bom = await tx.bomHeader.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!bom) throw new NotFoundException('BOM not found');
      if (expectedFrom && bom.status !== expectedFrom) {
        throw new BadRequestException(`BOM must be ${expectedFrom} (current: ${bom.status})`);
      }
      this.assertTransition(bom.status, to);

      if (to === 'PENDING_APPROVAL' || to === 'APPROVED') {
        if (!bom.items.length) throw new BadRequestException('BOM has no items');
        await this.assertNoCycle(tx, ctx.organizationId, this.toBomDef(bom), bom.companyId);
      }

      const res = await tx.bomHeader.updateMany({
        where: { id, organizationId: ctx.organizationId, status: bom.status },
        data: {
          status: to,
          ...(to === 'APPROVED' ? { approvedAt: new Date(), approvedById: ctx.userId } : {}),
        },
      });
      if (res.count !== 1) throw new ConflictException('BOM was modified concurrently');

      if (to === 'APPROVED') {
        // previous approved versions of the same code are superseded
        await tx.bomHeader.updateMany({
          where: {
            organizationId: ctx.organizationId, companyId: bom.companyId, code: bom.code,
            status: 'APPROVED', NOT: { id },
          },
          data: { status: 'OBSOLETE' },
        });
      }
      await tx.bomHistory.create({
        data: { bomHeaderId: id, fromStatus: bom.status, toStatus: to, reason, actorUserId: ctx.userId },
      });
      if (to === 'APPROVED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.BOM_APPROVED,
          aggregateType: 'bom',
          aggregateId: id,
          payload: { code: bom.code, version: bom.version, catalogItemId: bom.catalogItemId },
          idempotencyKey: `bom.approved:${id}`,
          tx,
        });
      }
      await this.audit.record({
        ctx, action: `bom.${to.toLowerCase()}`, resourceType: 'bom', resourceId: id,
        changes: { before: { status: bom.status }, after: { status: to } }, requestId, tx,
      });
      return tx.bomHeader.findUniqueOrThrow({ where: { id }, include: { items: true, history: true } });
    });
  }

  submitBom(ctx: AuthContext, id: string, requestId?: string) {
    return this.transitionBom(ctx, id, 'PENDING_APPROVAL', requestId, undefined, 'DRAFT');
  }

  /** Approve is only valid from PENDING_APPROVAL. */
  approveBom(ctx: AuthContext, id: string, requestId?: string) {
    return this.transitionBom(ctx, id, 'APPROVED', requestId, undefined, 'PENDING_APPROVAL');
  }

  rejectBom(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    return this.transitionBom(ctx, id, 'DRAFT', requestId, reason, 'PENDING_APPROVAL');
  }

  cancelBom(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    return this.transitionBom(ctx, id, 'CANCELLED', requestId, reason);
  }

  obsoleteBom(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    return this.transitionBom(ctx, id, 'OBSOLETE', requestId, reason);
  }

  async copyBom(ctx: AuthContext, id: string, dto: CopyBomDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const src = await tx.bomHeader.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { items: true },
      });
      if (!src) throw new NotFoundException('BOM not found');
      const last = await tx.bomHeader.findFirst({
        where: { organizationId: ctx.organizationId, companyId: src.companyId, code: src.code },
        orderBy: { version: 'desc' },
      });
      const version = (last?.version ?? src.version) + 1;
      const copy = await tx.bomHeader.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: src.companyId,
          catalogItemId: src.catalogItemId,
          code: src.code,
          name: dto.name ?? src.name,
          version,
          revision: dto.revision ?? nextRevision(src.revision),
          validFrom: src.validFrom,
          validTo: src.validTo,
          scrapPercent: src.scrapPercent,
          notes: src.notes,
          createdById: ctx.userId,
          items: {
            create: src.items.map((i) => ({
              lineNumber: i.lineNumber,
              componentItemId: i.componentItemId,
              quantity: i.quantity,
              unitCode: i.unitCode,
              scrapPercent: i.scrapPercent,
              isPhantom: i.isPhantom,
              notes: i.notes,
            })),
          },
          history: { create: { toStatus: 'DRAFT', reason: `copy of v${src.version}`, actorUserId: ctx.userId } },
        },
        include: { items: true },
      });
      await this.audit.record({
        ctx, action: 'bom.copy', resourceType: 'bom', resourceId: copy.id,
        changes: { after: { from: src.id, version } }, requestId, tx,
      });
      return copy;
    });
  }

  // ---------------------------------------------------------------- routings
  private async validateOperations(tx: Tx | PrismaService, ctx: AuthContext, ops: RoutingOperationDto[]) {
    const seq = new Set<number>();
    const rows: Array<{
      sequence: number; code: string; name: string; workCenterId: string | null;
      setupMinutes: Prisma.Decimal; runMinutesPerUnit: Prisma.Decimal; waitMinutes: Prisma.Decimal;
      instructions?: string;
    }> = [];
    for (const op of ops) {
      if (seq.has(op.sequence)) throw new BadRequestException(`Duplicate operation sequence ${op.sequence}`);
      seq.add(op.sequence);
      if (op.workCenterId) {
        const wc = await tx.workCenter.findFirst({
          where: { id: op.workCenterId, organizationId: ctx.organizationId, status: 'ACTIVE' },
        });
        if (!wc) throw new BadRequestException(`Invalid work center ${op.workCenterId}`);
      }
      rows.push({
        sequence: op.sequence,
        code: op.code ?? `OP${String(op.sequence).padStart(3, '0')}`,
        name: op.name,
        workCenterId: op.workCenterId ?? null,
        setupMinutes: d(op.setupMinutes ?? 0),
        runMinutesPerUnit: d(op.runMinutesPerUnit ?? 0),
        waitMinutes: d(op.waitMinutes ?? 0),
        instructions: op.instructions,
      });
    }
    return rows.sort((a, b) => a.sequence - b.sequence);
  }

  async listRoutings(ctx: AuthContext, query: PaginationQueryDto & { catalogItemId?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.RoutingHeaderWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.catalogItemId ? { catalogItemId: query.catalogItemId } : {}),
      ...(query.search
        ? { OR: [
            { code: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.routingHeader.count({ where }),
      this.prisma.routingHeader.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' },
        include: { operations: { orderBy: { sequence: 'asc' } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getRouting(ctx: AuthContext, id: string) {
    const r = await this.prisma.routingHeader.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { operations: { orderBy: { sequence: 'asc' }, include: { workCenter: true } } },
    });
    if (!r) throw new NotFoundException('Routing not found');
    return r;
  }

  async createRouting(ctx: AuthContext, dto: CreateRoutingDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.catalogItem.findFirst({
        where: { id: dto.catalogItemId, organizationId: ctx.organizationId, type: 'PRODUCT', deletedAt: null },
      });
      if (!product) throw new BadRequestException('Invalid product for routing');
      const ops = await this.validateOperations(tx, ctx, dto.operations);
      const code = dto.code ?? (await this.numbers.next(ctx.organizationId, companyId, 'ROUTING', tx));
      let version = 1;
      if (dto.code) {
        const last = await tx.routingHeader.findFirst({
          where: { organizationId: ctx.organizationId, companyId, code },
          orderBy: { version: 'desc' },
        });
        if (last) version = last.version + 1;
      }
      const routing = await tx.routingHeader.create({
        data: {
          organizationId: ctx.organizationId, companyId, catalogItemId: product.id,
          code, name: dto.name, version, notes: dto.notes,
          operations: { create: ops },
        },
        include: { operations: true },
      });
      await this.audit.record({
        ctx, action: 'routing.create', resourceType: 'routing', resourceId: routing.id,
        changes: { after: { code, version } }, requestId, tx,
      });
      return routing;
    });
  }

  async updateRouting(ctx: AuthContext, id: string, dto: UpdateRoutingDto, requestId?: string) {
    await this.getRouting(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      if (dto.operations) {
        const ops = await this.validateOperations(tx, ctx, dto.operations);
        await tx.routingOperation.deleteMany({ where: { routingHeaderId: id } });
        await tx.routingOperation.createMany({ data: ops.map((o) => ({ ...o, routingHeaderId: id })) });
      }
      await tx.routingHeader.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
      await this.audit.record({
        ctx, action: 'routing.update', resourceType: 'routing', resourceId: id,
        changes: { after: { ...dto, operations: dto.operations?.length } }, requestId, tx,
      });
      return tx.routingHeader.findUniqueOrThrow({
        where: { id }, include: { operations: { orderBy: { sequence: 'asc' } } },
      });
    });
  }
}

function nextRevision(rev: string): string {
  if (/^[A-Y]$/i.test(rev)) return String.fromCharCode(rev.charCodeAt(0) + 1);
  return `${rev}-2`;
}
