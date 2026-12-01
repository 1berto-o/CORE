import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES,
  LOAD_TRANSITIONS,
  LoadStatusCode,
  REVERSE_LOGISTICS_TRANSITIONS,
  ReverseLogisticsStatusCode,
  TRIP_TRANSITIONS,
  TripStatusCode,
} from '@core/contracts';
import { LoadStatus, Prisma, TripStatus } from '@prisma/client';
import { d } from '../../common/commercial/money';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { StockLedgerService } from '../../common/inventory/stock-ledger.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CreateLoadDto,
  CreateOccurrenceDto,
  CreatePodDto,
  CreateReverseDto,
  CreateTripDto,
  InspectReverseDto,
  LogisticsListQueryDto,
  PlanLoadDto,
  RecordEventDto,
  ResolveOccurrenceDto,
} from './dto/logistics.dto';
import { resolveCompany } from './logistics-masters.service';

type Tx = Prisma.TransactionClient;

function assertTransition<T extends string>(
  map: Record<T, T[]>,
  from: T,
  to: T,
  label: string,
) {
  if (!map[from]?.includes(to)) {
    throw new BadRequestException(`Invalid ${label} transition ${from} -> ${to}`);
  }
}

@Injectable()
export class LogisticsOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly ledger: StockLedgerService,
  ) {}

  private async assertResourceAvailable(
    tx: Tx,
    ctx: AuthContext,
    opts: { vehicleId?: string | null; driverId?: string | null; at?: Date; excludeLoadId?: string },
  ) {
    const at = opts.at ?? new Date();
    if (opts.vehicleId) {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: opts.vehicleId, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!vehicle) throw new NotFoundException('Vehicle not found');
      if (vehicle.status === 'RETIRED' || vehicle.status === 'MAINTENANCE' || vehicle.status === 'UNAVAILABLE') {
        throw new BadRequestException(`Vehicle unavailable: ${vehicle.status}`);
      }
      const blocked = await tx.vehicleUnavailability.findFirst({
        where: { vehicleId: vehicle.id, startsAt: { lte: at }, endsAt: { gte: at } },
      });
      if (blocked) throw new BadRequestException(`Vehicle unavailable: ${blocked.reason}`);
      const busy = await tx.logisticsLoad.findFirst({
        where: {
          vehicleId: vehicle.id,
          id: opts.excludeLoadId ? { not: opts.excludeLoadId } : undefined,
          status: { in: ['PLANNED', 'RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'] },
        },
      });
      if (busy) throw new ConflictException('Vehicle already allocated to another open load');
    }
    if (opts.driverId) {
      const driver = await tx.driver.findFirst({
        where: { id: opts.driverId, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!driver) throw new NotFoundException('Driver not found');
      if (driver.status === 'INACTIVE' || driver.status === 'UNAVAILABLE') {
        throw new BadRequestException(`Driver unavailable: ${driver.status}`);
      }
      if (driver.licenseExpiresAt && driver.licenseExpiresAt < at) {
        throw new BadRequestException('Driver license expired');
      }
      const blocked = await tx.driverUnavailability.findFirst({
        where: { driverId: driver.id, startsAt: { lte: at }, endsAt: { gte: at } },
      });
      if (blocked) throw new BadRequestException(`Driver unavailable: ${blocked.reason}`);
      const busy = await tx.logisticsLoad.findFirst({
        where: {
          driverId: driver.id,
          id: opts.excludeLoadId ? { not: opts.excludeLoadId } : undefined,
          status: { in: ['PLANNED', 'RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'] },
        },
      });
      if (busy) throw new ConflictException('Driver already allocated to another open load');
    }
  }

  private async assertCapacity(
    tx: Tx,
    vehicleId: string | null | undefined,
    weightKg: Prisma.Decimal,
    volumeM3: Prisma.Decimal,
  ) {
    if (!vehicleId) return;
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId } });
    if (weightKg.gt(vehicle.maxWeightKg) && vehicle.maxWeightKg.gt(0)) {
      throw new BadRequestException('Load weight exceeds vehicle capacity');
    }
    if (volumeM3.gt(vehicle.maxVolumeM3) && vehicle.maxVolumeM3.gt(0)) {
      throw new BadRequestException('Load volume exceeds vehicle capacity');
    }
  }

  private async appendEvent(
    tx: Tx,
    ctx: AuthContext,
    data: {
      loadId?: string | null;
      tripId?: string | null;
      shipmentId?: string | null;
      eventType: string;
      occurredAt?: Date;
      locationLabel?: string;
      description?: string;
      metadata?: Record<string, unknown>;
    },
  ) {
    return tx.logisticsEvent.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: resolveCompany(ctx),
        loadId: data.loadId ?? null,
        tripId: data.tripId ?? null,
        shipmentId: data.shipmentId ?? null,
        eventType: data.eventType as never,
        occurredAt: data.occurredAt ?? new Date(),
        locationLabel: data.locationLabel,
        description: data.description,
        metadata: (data.metadata ?? {}) as Prisma.InputJsonValue,
        recordedById: ctx.userId,
      },
    });
  }

  async listLoads(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.LogisticsLoadWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as LoadStatus } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.logisticsLoad.count({ where }),
      this.prisma.logisticsLoad.findMany({
        where,
        include: {
          carrier: true,
          vehicle: true,
          driver: true,
          shipments: { include: { shipment: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getLoad(ctx: AuthContext, id: string) {
    const row = await this.prisma.logisticsLoad.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: {
        carrier: true,
        vehicle: true,
        driver: true,
        shipments: { include: { shipment: { include: { items: true } } } },
        stops: { orderBy: { sequence: 'asc' } },
        events: { orderBy: { occurredAt: 'asc' } },
        trips: true,
        pods: true,
      },
    });
    if (!row) throw new NotFoundException('Load not found');
    return row;
  }

  async createLoad(ctx: AuthContext, dto: CreateLoadDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    if (dto.idempotencyKey) {
      const existing = await this.prisma.logisticsLoad.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return this.getLoad(ctx, existing.id);
    }

    return this.prisma.$transaction(async (tx) => {
      const shipmentIds = (dto.shipments ?? []).map((s) => s.shipmentId);
      if (shipmentIds.length) {
        const already = await tx.loadShipment.findMany({ where: { shipmentId: { in: shipmentIds } } });
        if (already.length) throw new ConflictException('Shipment already allocated to a load');
        const shipments = await tx.shipment.findMany({
          where: { id: { in: shipmentIds }, organizationId: ctx.organizationId, companyId },
        });
        if (shipments.length !== shipmentIds.length) throw new NotFoundException('Shipment not found');
      }

      await this.assertResourceAvailable(tx, ctx, {
        vehicleId: dto.vehicleId,
        driverId: dto.driverId,
        at: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : new Date(),
      });

      let weight = d(0);
      let volume = d(0);
      for (const s of dto.shipments ?? []) {
        weight = weight.plus(d(s.weightKg ?? 0));
        volume = volume.plus(d(s.volumeM3 ?? 0));
      }
      await this.assertCapacity(tx, dto.vehicleId, weight, volume);

      const number = await this.docs.next(ctx.organizationId, companyId, 'LOGISTICS_LOAD', tx);
      const load = await tx.logisticsLoad.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: ctx.branchId,
          number,
          carrierId: dto.carrierId,
          vehicleId: dto.vehicleId,
          driverId: dto.driverId,
          originLabel: dto.originLabel,
          destLabel: dto.destLabel,
          plannedWeightKg: weight,
          plannedVolumeM3: volume,
          freightQuoted: d(dto.freightQuoted ?? 0),
          freightContracted: d(dto.freightContracted ?? dto.freightQuoted ?? 0),
          plannedDepartAt: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : null,
          plannedArriveAt: dto.plannedArriveAt ? new Date(dto.plannedArriveAt) : null,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          shipments: {
            create: (dto.shipments ?? []).map((s, i) => ({
              shipmentId: s.shipmentId,
              sequence: s.sequence ?? i + 1,
              weightKg: d(s.weightKg ?? 0),
              volumeM3: d(s.volumeM3 ?? 0),
            })),
          },
        },
      });

      await this.appendEvent(tx, ctx, {
        loadId: load.id,
        eventType: 'LOAD_CREATED',
        description: `Load ${load.number} created`,
      });
      await this.audit.record({
        ctx,
        action: 'logistics_load.create',
        resourceType: 'logistics_load',
        resourceId: load.id,
        changes: { after: { number: load.number } },
        requestId,
        tx,
      });
      return load;
    }).then((l) => this.getLoad(ctx, l.id));
  }

  async planLoad(ctx: AuthContext, id: string, dto: PlanLoadDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const load = await tx.logisticsLoad.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
        include: { shipments: true },
      });
      if (!load) throw new NotFoundException('Load not found');
      assertTransition(LOAD_TRANSITIONS, load.status as LoadStatusCode, 'PLANNED', 'load');
      if (!load.shipments.length) throw new BadRequestException('Load has no shipments');

      const vehicleId = dto.vehicleId ?? load.vehicleId;
      const driverId = dto.driverId ?? load.driverId;
      const carrierId = dto.carrierId ?? load.carrierId;
      if (!carrierId) throw new BadRequestException('Carrier required to plan load');

      await this.assertResourceAvailable(tx, ctx, {
        vehicleId,
        driverId,
        at: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : load.plannedDepartAt ?? new Date(),
        excludeLoadId: load.id,
      });
      await this.assertCapacity(tx, vehicleId, load.plannedWeightKg, load.plannedVolumeM3);

      const updated = await tx.logisticsLoad.update({
        where: { id },
        data: {
          status: 'PLANNED',
          carrierId,
          vehicleId,
          driverId,
          freightContracted: dto.freightContracted != null ? d(dto.freightContracted) : load.freightContracted,
          plannedDepartAt: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : load.plannedDepartAt,
          plannedArriveAt: dto.plannedArriveAt ? new Date(dto.plannedArriveAt) : load.plannedArriveAt,
        },
      });
      await this.appendEvent(tx, ctx, { loadId: id, eventType: 'LOAD_PLANNED' });
      await this.audit.record({
        ctx,
        action: 'logistics_load.plan',
        resourceType: 'logistics_load',
        resourceId: id,
        requestId,
        tx,
      });
      return updated;
    }).then(() => this.getLoad(ctx, id));
  }

  async releaseLoad(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const load = await tx.logisticsLoad.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!load) throw new NotFoundException('Load not found');
      assertTransition(LOAD_TRANSITIONS, load.status as LoadStatusCode, 'RELEASED', 'load');
      if (!load.carrierId) throw new BadRequestException('Carrier required');

      await this.assertResourceAvailable(tx, ctx, {
        vehicleId: load.vehicleId,
        driverId: load.driverId,
        at: load.plannedDepartAt ?? new Date(),
        excludeLoadId: load.id,
      });

      if (load.vehicleId) {
        await tx.vehicle.update({ where: { id: load.vehicleId }, data: { status: 'IN_USE' } });
      }
      if (load.driverId) {
        await tx.driver.update({ where: { id: load.driverId }, data: { status: 'ON_TRIP' } });
      }

      const updated = await tx.logisticsLoad.update({
        where: { id },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
      await this.appendEvent(tx, ctx, { loadId: id, eventType: 'LOAD_RELEASED' });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_LOAD_RELEASED,
        aggregateType: 'logistics_load',
        aggregateId: id,
        payload: { loadId: id, number: load.number, freightContracted: String(load.freightContracted) },
        idempotencyKey: `logistics.load_released:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'logistics_load.release',
        resourceType: 'logistics_load',
        resourceId: id,
        requestId,
        tx,
      });
      return updated;
    }).then(() => this.getLoad(ctx, id));
  }

  async startTransit(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const load = await tx.logisticsLoad.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!load) throw new NotFoundException('Load not found');
      assertTransition(LOAD_TRANSITIONS, load.status as LoadStatusCode, 'IN_TRANSIT', 'load');
      await tx.logisticsLoad.update({
        where: { id },
        data: { status: 'IN_TRANSIT', actualDepartAt: new Date() },
      });
      await this.appendEvent(tx, ctx, { loadId: id, eventType: 'DEPARTED' });
      await this.audit.record({
        ctx,
        action: 'logistics_load.start_transit',
        resourceType: 'logistics_load',
        resourceId: id,
        requestId,
        tx,
      });
    }).then(() => this.getLoad(ctx, id));
  }

  async completeLoad(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const load = await tx.logisticsLoad.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
        include: { shipments: true, pods: true },
      });
      if (!load) throw new NotFoundException('Load not found');
      const from = load.status as LoadStatusCode;
      if (!['IN_TRANSIT', 'PARTIALLY_DELIVERED'].includes(from)) {
        throw new BadRequestException(`Cannot complete load from ${from}`);
      }
      const confirmed = load.pods.filter((p) => p.status === 'CONFIRMED' || p.status === 'PARTIAL');
      if (!confirmed.length) throw new BadRequestException('At least one POD required to complete load');

      const freightActual = load.freightContracted.plus(load.freightSurcharge);
      await tx.logisticsLoad.update({
        where: { id },
        data: {
          status: 'DELIVERED',
          completedAt: new Date(),
          actualArriveAt: new Date(),
          freightActual,
        },
      });
      if (load.vehicleId) {
        await tx.vehicle.update({ where: { id: load.vehicleId }, data: { status: 'AVAILABLE' } });
      }
      if (load.driverId) {
        await tx.driver.update({ where: { id: load.driverId }, data: { status: 'AVAILABLE' } });
      }
      await this.appendEvent(tx, ctx, { loadId: id, eventType: 'DELIVERED' });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_LOAD_COMPLETED,
        aggregateType: 'logistics_load',
        aggregateId: id,
        payload: { loadId: id, freightActual: String(freightActual) },
        idempotencyKey: `logistics.load_completed:${id}`,
        tx,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_FREIGHT_COST_READY,
        aggregateType: 'logistics_load',
        aggregateId: id,
        payload: {
          loadId: id,
          carrierId: load.carrierId,
          freightActual: String(freightActual),
          freightContracted: String(load.freightContracted),
          freightSurcharge: String(load.freightSurcharge),
        },
        idempotencyKey: `logistics.freight_cost_ready:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'logistics_load.complete',
        resourceType: 'logistics_load',
        resourceId: id,
        requestId,
        tx,
      });
    }).then(() => this.getLoad(ctx, id));
  }

  async cancelLoad(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const load = await tx.logisticsLoad.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!load) throw new NotFoundException('Load not found');
      assertTransition(LOAD_TRANSITIONS, load.status as LoadStatusCode, 'CANCELLED', 'load');
      await tx.logisticsLoad.update({ where: { id }, data: { status: 'CANCELLED' } });
      if (load.vehicleId && ['RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'].includes(load.status)) {
        await tx.vehicle.update({ where: { id: load.vehicleId }, data: { status: 'AVAILABLE' } });
      }
      if (load.driverId && ['RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'].includes(load.status)) {
        await tx.driver.update({ where: { id: load.driverId }, data: { status: 'AVAILABLE' } });
      }
      await this.appendEvent(tx, ctx, { loadId: id, eventType: 'CANCELLED' });
      await this.audit.record({
        ctx,
        action: 'logistics_load.cancel',
        resourceType: 'logistics_load',
        resourceId: id,
        requestId,
        tx,
      });
    }).then(() => this.getLoad(ctx, id));
  }

  // --- Trips ---
  async listTrips(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.LogisticsTripWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as TripStatus } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.logisticsTrip.count({ where }),
      this.prisma.logisticsTrip.findMany({
        where,
        include: { load: true, route: true, vehicle: true, driver: true, carrier: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createTrip(ctx: AuthContext, dto: CreateTripDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    return this.prisma.$transaction(async (tx) => {
      if (dto.loadId) {
        const load = await tx.logisticsLoad.findFirst({
          where: { id: dto.loadId, organizationId: ctx.organizationId, companyId },
        });
        if (!load) throw new NotFoundException('Load not found');
      }
      await this.assertResourceAvailable(tx, ctx, {
        vehicleId: dto.vehicleId,
        driverId: dto.driverId,
        at: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : new Date(),
      });
      const number = await this.docs.next(ctx.organizationId, companyId, 'LOGISTICS_TRIP', tx);
      const trip = await tx.logisticsTrip.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          number,
          loadId: dto.loadId,
          routeId: dto.routeId,
          carrierId: dto.carrierId,
          vehicleId: dto.vehicleId,
          driverId: dto.driverId,
          distanceKm: dto.distanceKm != null ? d(dto.distanceKm) : null,
          plannedDepartAt: dto.plannedDepartAt ? new Date(dto.plannedDepartAt) : null,
          plannedArriveAt: dto.plannedArriveAt ? new Date(dto.plannedArriveAt) : null,
          notes: dto.notes,
          status: 'PLANNED',
        },
      });
      await this.audit.record({
        ctx,
        action: 'logistics_trip.create',
        resourceType: 'logistics_trip',
        resourceId: trip.id,
        requestId,
        tx,
      });
      return trip;
    });
  }

  async startTrip(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await tx.logisticsTrip.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!trip) throw new NotFoundException('Trip not found');
      assertTransition(TRIP_TRANSITIONS, trip.status as TripStatusCode, 'IN_PROGRESS', 'trip');
      await tx.logisticsTrip.update({
        where: { id },
        data: { status: 'IN_PROGRESS', actualDepartAt: new Date() },
      });
      await this.appendEvent(tx, ctx, { tripId: id, loadId: trip.loadId, eventType: 'DEPARTED' });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_TRIP_STARTED,
        aggregateType: 'logistics_trip',
        aggregateId: id,
        payload: { tripId: id },
        idempotencyKey: `logistics.trip_started:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'logistics_trip.start',
        resourceType: 'logistics_trip',
        resourceId: id,
        requestId,
        tx,
      });
    });
  }

  async completeTrip(ctx: AuthContext, id: string, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await tx.logisticsTrip.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      });
      if (!trip) throw new NotFoundException('Trip not found');
      assertTransition(TRIP_TRANSITIONS, trip.status as TripStatusCode, 'COMPLETED', 'trip');
      await tx.logisticsTrip.update({
        where: { id },
        data: { status: 'COMPLETED', actualArriveAt: new Date() },
      });
      await this.appendEvent(tx, ctx, { tripId: id, loadId: trip.loadId, eventType: 'ARRIVED_HUB' });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_TRIP_COMPLETED,
        aggregateType: 'logistics_trip',
        aggregateId: id,
        payload: { tripId: id },
        idempotencyKey: `logistics.trip_completed:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'logistics_trip.complete',
        resourceType: 'logistics_trip',
        resourceId: id,
        requestId,
        tx,
      });
    });
  }

  // --- Events / Occurrences / POD ---
  async listEvents(ctx: AuthContext, q: LogisticsListQueryDto & { loadId?: string }) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.LogisticsEventWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.loadId ? { loadId: q.loadId } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.logisticsEvent.count({ where }),
      this.prisma.logisticsEvent.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async recordEvent(ctx: AuthContext, dto: RecordEventDto, requestId?: string) {
    const event = await this.prisma.$transaction(async (tx) => {
      const created = await this.appendEvent(tx, ctx, {
        loadId: dto.loadId,
        tripId: dto.tripId,
        shipmentId: dto.shipmentId,
        eventType: dto.eventType,
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
        locationLabel: dto.locationLabel,
        description: dto.description,
      });
      if (dto.loadId && dto.eventType === 'PARTIAL_DELIVERY') {
        const load = await tx.logisticsLoad.findFirst({
          where: { id: dto.loadId, organizationId: ctx.organizationId },
        });
        if (load && (load.status === 'IN_TRANSIT' || load.status === 'RELEASED')) {
          await tx.logisticsLoad.update({
            where: { id: dto.loadId },
            data: { status: 'PARTIALLY_DELIVERED' },
          });
        }
      }
      await this.audit.record({
        ctx,
        action: 'logistics_event.record',
        resourceType: 'logistics_event',
        resourceId: created.id,
        requestId,
        tx,
      });
      return created;
    });
    return event;
  }

  async listOccurrences(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.LogisticsOccurrenceWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.logisticsOccurrence.count({ where }),
      this.prisma.logisticsOccurrence.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createOccurrence(ctx: AuthContext, dto: CreateOccurrenceDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const number = await this.docs.next(ctx.organizationId, companyId, 'LOGISTICS_OCCURRENCE');
    const created = await this.prisma.logisticsOccurrence.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        number,
        loadId: dto.loadId,
        category: dto.category,
        title: dto.title,
        description: dto.description,
        responsibleId: dto.responsibleId,
        createdById: ctx.userId,
      },
    });
    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.LOGISTICS_OCCURRENCE_RECORDED,
      aggregateType: 'logistics_occurrence',
      aggregateId: created.id,
      payload: { occurrenceId: created.id, category: created.category },
      idempotencyKey: `logistics.occurrence:${created.id}`,
    });
    await this.audit.record({
      ctx,
      action: 'logistics_occurrence.create',
      resourceType: 'logistics_occurrence',
      resourceId: created.id,
      requestId,
    });
    return created;
  }

  async resolveOccurrence(ctx: AuthContext, id: string, dto: ResolveOccurrenceDto, requestId?: string) {
    const row = await this.prisma.logisticsOccurrence.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
    });
    if (!row) throw new NotFoundException('Occurrence not found');
    if (row.status === 'RESOLVED' || row.status === 'CANCELLED') {
      throw new BadRequestException('Occurrence already closed');
    }
    const updated = await this.prisma.logisticsOccurrence.update({
      where: { id },
      data: { status: 'RESOLVED', resolution: dto.resolution, resolvedAt: new Date() },
    });
    await this.audit.record({
      ctx,
      action: 'logistics_occurrence.resolve',
      resourceType: 'logistics_occurrence',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  async listPods(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.ProofOfDeliveryWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.proofOfDelivery.count({ where }),
      this.prisma.proofOfDelivery.findMany({
        where,
        include: { items: true, shipment: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createPod(ctx: AuthContext, dto: CreatePodDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    return this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: dto.shipmentId, organizationId: ctx.organizationId, companyId },
        include: { items: true },
      });
      if (!shipment) throw new NotFoundException('Shipment not found');

      let delivered = d(0);
      let refused = d(0);
      let shipped = d(0);
      for (const it of dto.items) {
        delivered = delivered.plus(d(it.qtyDelivered));
        refused = refused.plus(d(it.qtyRefused ?? 0));
        shipped = shipped.plus(d(it.qtyShipped));
        if (d(it.qtyDelivered).plus(d(it.qtyRefused ?? 0)).gt(d(it.qtyShipped))) {
          throw new BadRequestException('Delivered+refused exceeds shipped qty');
        }
      }
      let status: 'CONFIRMED' | 'PARTIAL' | 'REFUSED' = 'CONFIRMED';
      if (delivered.eq(0) && refused.gt(0)) status = 'REFUSED';
      else if (refused.gt(0) || delivered.lt(shipped)) status = 'PARTIAL';

      const number = await this.docs.next(ctx.organizationId, companyId, 'PROOF_OF_DELIVERY', tx);
      const pod = await tx.proofOfDelivery.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          loadId: dto.loadId,
          shipmentId: dto.shipmentId,
          number,
          status,
          receiverName: dto.receiverName,
          receiverDoc: dto.receiverDoc,
          deliveredAt: dto.deliveredAt ? new Date(dto.deliveredAt) : new Date(),
          notes: dto.notes,
          refusalReason: dto.refusalReason,
          evidenceFileId: dto.evidenceFileId,
          confirmedById: ctx.userId,
          items: {
            create: dto.items.map((it) => ({
              catalogItemId: it.catalogItemId,
              itemCode: it.itemCode,
              itemName: it.itemName,
              qtyShipped: d(it.qtyShipped),
              qtyDelivered: d(it.qtyDelivered),
              qtyRefused: d(it.qtyRefused ?? 0),
              refuseReason: it.refuseReason,
            })),
          },
        },
        include: { items: true },
      });

      if (dto.loadId) {
        const load = await tx.logisticsLoad.findFirst({ where: { id: dto.loadId } });
        if (load && load.status === 'IN_TRANSIT' && status === 'PARTIAL') {
          await tx.logisticsLoad.update({
            where: { id: dto.loadId },
            data: { status: 'PARTIALLY_DELIVERED' },
          });
        }
        await this.appendEvent(tx, ctx, {
          loadId: dto.loadId,
          shipmentId: dto.shipmentId,
          eventType: status === 'CONFIRMED' ? 'DELIVERED' : status === 'PARTIAL' ? 'PARTIAL_DELIVERY' : 'DELIVERY_FAILED',
          description: `POD ${pod.number}`,
        });
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_DELIVERY_CONFIRMED,
        aggregateType: 'proof_of_delivery',
        aggregateId: pod.id,
        payload: { podId: pod.id, shipmentId: dto.shipmentId, status },
        idempotencyKey: `logistics.delivery_confirmed:${pod.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'pod.create',
        resourceType: 'proof_of_delivery',
        resourceId: pod.id,
        requestId,
        tx,
      });
      return pod;
    });
  }

  // --- Reverse logistics ---
  async listReverse(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.ReverseLogisticsRequestWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.reverseLogisticsRequest.count({ where }),
      this.prisma.reverseLogisticsRequest.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getReverse(ctx: AuthContext, id: string) {
    const row = await this.prisma.reverseLogisticsRequest.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { items: true },
    });
    if (!row) throw new NotFoundException('Reverse request not found');
    return row;
  }

  async createReverse(ctx: AuthContext, dto: CreateReverseDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    if (dto.idempotencyKey) {
      const existing = await this.prisma.reverseLogisticsRequest.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return this.getReverse(ctx, existing.id);
    }
    if (!dto.items?.length) throw new BadRequestException('Items required');
    const number = await this.docs.next(ctx.organizationId, companyId, 'REVERSE_LOGISTICS');
    const created = await this.prisma.reverseLogisticsRequest.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        branchId: ctx.branchId,
        number,
        reason: dto.reason,
        shipmentId: dto.shipmentId,
        salesOrderId: dto.salesOrderId,
        warehouseId: dto.warehouseId,
        notes: dto.notes,
        idempotencyKey: dto.idempotencyKey,
        createdById: ctx.userId,
        items: {
          create: dto.items.map((it) => ({
            catalogItemId: it.catalogItemId,
            itemCode: it.itemCode,
            itemName: it.itemName,
            quantity: d(it.quantity),
          })),
        },
      },
      include: { items: true },
    });
    await this.audit.record({
      ctx,
      action: 'reverse_logistics.create',
      resourceType: 'reverse_logistics',
      resourceId: created.id,
      requestId,
    });
    return created;
  }

  async submitReverse(ctx: AuthContext, id: string, requestId?: string) {
    const row = await this.getReverse(ctx, id);
    assertTransition(
      REVERSE_LOGISTICS_TRANSITIONS,
      row.status as ReverseLogisticsStatusCode,
      'PENDING_APPROVAL',
      'reverse',
    );
    const updated = await this.prisma.reverseLogisticsRequest.update({
      where: { id },
      data: { status: 'PENDING_APPROVAL' },
      include: { items: true },
    });
    await this.audit.record({
      ctx,
      action: 'reverse_logistics.submit',
      resourceType: 'reverse_logistics',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  async approveReverse(ctx: AuthContext, id: string, requestId?: string) {
    const row = await this.getReverse(ctx, id);
    assertTransition(
      REVERSE_LOGISTICS_TRANSITIONS,
      row.status as ReverseLogisticsStatusCode,
      'APPROVED',
      'reverse',
    );
    const updated = await this.prisma.reverseLogisticsRequest.update({
      where: { id },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedById: ctx.userId },
      include: { items: true },
    });
    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.LOGISTICS_REVERSE_APPROVED,
      aggregateType: 'reverse_logistics',
      aggregateId: id,
      payload: { requestId: id },
      idempotencyKey: `logistics.reverse_approved:${id}`,
    });
    await this.audit.record({
      ctx,
      action: 'reverse_logistics.approve',
      resourceType: 'reverse_logistics',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  async receiveReverse(ctx: AuthContext, id: string, requestId?: string) {
    const row = await this.getReverse(ctx, id);
    const next = row.status === 'APPROVED' ? 'COLLECTING' : row.status === 'COLLECTING' ? 'RECEIVED' : null;
    if (!next) throw new BadRequestException(`Cannot receive from ${row.status}`);
    assertTransition(
      REVERSE_LOGISTICS_TRANSITIONS,
      row.status as ReverseLogisticsStatusCode,
      next as ReverseLogisticsStatusCode,
      'reverse',
    );
    const updated = await this.prisma.reverseLogisticsRequest.update({
      where: { id },
      data: {
        status: next as never,
        ...(next === 'RECEIVED' ? { receivedAt: new Date() } : {}),
      },
      include: { items: true },
    });
    if (next === 'RECEIVED') {
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.LOGISTICS_REVERSE_RECEIVED,
        aggregateType: 'reverse_logistics',
        aggregateId: id,
        payload: { requestId: id },
        idempotencyKey: `logistics.reverse_received:${id}`,
      });
    }
    await this.audit.record({
      ctx,
      action: 'reverse_logistics.receive',
      resourceType: 'reverse_logistics',
      resourceId: id,
      changes: { after: { status: next } },
      requestId,
    });
    return updated;
  }

  async inspectAndCloseReverse(ctx: AuthContext, id: string, dto: InspectReverseDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.reverseLogisticsRequest.findFirst({
        where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
        include: { items: true },
      });
      if (!row) throw new NotFoundException('Reverse request not found');
      if (row.status !== 'RECEIVED' && row.status !== 'INSPECTING') {
        throw new BadRequestException(`Cannot inspect from ${row.status}`);
      }
      if (!row.warehouseId) throw new BadRequestException('Warehouse required for stock disposition');

      await tx.reverseLogisticsRequest.update({ where: { id }, data: { status: 'INSPECTING' } });

      const location = await this.ledger.defaultStorageLocation(tx, row.warehouseId);

      for (const insp of dto.items) {
        const item = row.items.find((i) => i.id === insp.itemId);
        if (!item) throw new NotFoundException(`Item ${insp.itemId} not found`);
        const qty = d(insp.qtyReceived ?? item.quantity);
        await tx.reverseLogisticsItem.update({
          where: { id: item.id },
          data: {
            disposition: insp.disposition,
            qtyReceived: qty,
            inspectionNotes: insp.inspectionNotes,
          },
        });

        if (insp.disposition === 'REINTEGRATE') {
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: resolveCompany(ctx),
            warehouseId: row.warehouseId,
            locationId: location.id,
            catalogItemId: item.catalogItemId,
            type: 'RETURN',
            quantity: qty,
            delta: { onHand: qty },
            sourceDocType: 'REVERSE_LOGISTICS',
            sourceDocId: id,
            idempotencyKey: `reverse.reintegrate:${id}:${item.id}`,
            applyMovingAverage: false,
          });
        } else if (insp.disposition === 'QUARANTINE') {
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: resolveCompany(ctx),
            warehouseId: row.warehouseId,
            locationId: location.id,
            catalogItemId: item.catalogItemId,
            type: 'RETURN',
            quantity: qty,
            delta: { onHand: qty },
            sourceDocType: 'REVERSE_LOGISTICS',
            sourceDocId: id,
            idempotencyKey: `reverse.quarantine.in:${id}:${item.id}`,
            applyMovingAverage: false,
          });
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: resolveCompany(ctx),
            warehouseId: row.warehouseId,
            locationId: location.id,
            catalogItemId: item.catalogItemId,
            type: 'BLOCK',
            quantity: qty,
            delta: { blocked: qty },
            sourceDocType: 'REVERSE_LOGISTICS',
            sourceDocId: id,
            idempotencyKey: `reverse.quarantine.block:${id}:${item.id}`,
          });
        } else if (insp.disposition === 'SCRAP') {
          // Receive then scrap so ledger remains append-only and auditable
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: resolveCompany(ctx),
            warehouseId: row.warehouseId,
            locationId: location.id,
            catalogItemId: item.catalogItemId,
            type: 'RETURN',
            quantity: qty,
            delta: { onHand: qty },
            sourceDocType: 'REVERSE_LOGISTICS',
            sourceDocId: id,
            idempotencyKey: `reverse.scrap.in:${id}:${item.id}`,
            applyMovingAverage: false,
          });
          await this.ledger.applyMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: resolveCompany(ctx),
            warehouseId: row.warehouseId,
            locationId: location.id,
            catalogItemId: item.catalogItemId,
            type: 'SCRAP',
            quantity: qty,
            delta: { onHand: qty.neg() },
            sourceDocType: 'REVERSE_LOGISTICS',
            sourceDocId: id,
            idempotencyKey: `reverse.scrap.out:${id}:${item.id}`,
          });
        }
      }

      const pending = dto.items.some((i) => !i.disposition);
      if (pending) throw new BadRequestException('All items require disposition after inspection');

      await tx.reverseLogisticsRequest.update({
        where: { id },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      await this.audit.record({
        ctx,
        action: 'reverse_logistics.close',
        resourceType: 'reverse_logistics',
        resourceId: id,
        requestId,
        tx,
      });
    }).then(() => this.getReverse(ctx, id));
  }
}
