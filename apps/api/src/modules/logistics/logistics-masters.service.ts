import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { d } from '../../common/commercial/money';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import {
  calculateFreightAmount,
  matchFreightLine,
} from '../../common/logistics/freight-calc';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import {
  CarrierRegionDto,
  CarrierServiceDto,
  CreateCarrierDto,
  CreateDriverDto,
  CreateFreightQuoteDto,
  CreateFreightTableDto,
  CreateRouteDto,
  CreateVehicleDto,
  LogisticsListQueryDto,
  UnavailabilityDto,
} from './dto/logistics.dto';

export function resolveCompany(ctx: AuthContext): string {
  if (!ctx.companyId) throw new BadRequestException('Company context required');
  return ctx.companyId;
}

@Injectable()
export class LogisticsMastersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
  ) {}

  async dashboard(ctx: AuthContext) {
    const companyId = resolveCompany(ctx);
    const org = ctx.organizationId;
    const now = new Date();
    const [
      pendingLoads,
      deliveredLoads,
      lateLoads,
      openOccurrences,
      openReverse,
      carriers,
      vehiclesAvailable,
      tripsInProgress,
      freightAgg,
      pods,
    ] = await Promise.all([
      this.prisma.logisticsLoad.count({
        where: { organizationId: org, companyId, status: { in: ['DRAFT', 'PLANNED', 'RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'] } },
      }),
      this.prisma.logisticsLoad.count({
        where: { organizationId: org, companyId, status: 'DELIVERED' },
      }),
      this.prisma.logisticsLoad.count({
        where: {
          organizationId: org,
          companyId,
          status: { in: ['RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED'] },
          plannedArriveAt: { lt: now },
        },
      }),
      this.prisma.logisticsOccurrence.count({
        where: { organizationId: org, companyId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      }),
      this.prisma.reverseLogisticsRequest.count({
        where: { organizationId: org, companyId, status: { notIn: ['CLOSED', 'CANCELLED', 'REJECTED'] } },
      }),
      this.prisma.carrier.count({ where: { organizationId: org, companyId, status: 'ACTIVE' } }),
      this.prisma.vehicle.count({ where: { organizationId: org, companyId, status: 'AVAILABLE' } }),
      this.prisma.logisticsTrip.count({ where: { organizationId: org, companyId, status: 'IN_PROGRESS' } }),
      this.prisma.logisticsLoad.aggregate({
        where: { organizationId: org, companyId, status: { not: 'CANCELLED' } },
        _sum: { freightActual: true, freightContracted: true },
        _count: true,
      }),
      this.prisma.proofOfDelivery.groupBy({
        by: ['status'],
        where: { organizationId: org, companyId },
        _count: true,
      }),
    ]);

    const deliveredPods = pods.find((p) => p.status === 'CONFIRMED')?._count ?? 0;
    const refusedPods = pods.find((p) => p.status === 'REFUSED')?._count ?? 0;
    const partialPods = pods.find((p) => p.status === 'PARTIAL')?._count ?? 0;
    const podTotal = deliveredPods + refusedPods + partialPods;
    const successRate = podTotal ? ((deliveredPods + partialPods * 0.5) / podTotal) * 100 : null;

    const capacity = await this.prisma.vehicle.aggregate({
      where: { organizationId: org, companyId, status: { in: ['AVAILABLE', 'IN_USE'] } },
      _sum: { maxWeightKg: true },
    });
    const used = await this.prisma.logisticsLoad.aggregate({
      where: { organizationId: org, companyId, status: { in: ['PLANNED', 'RELEASED', 'IN_TRANSIT'] } },
      _sum: { plannedWeightKg: true },
    });
    const maxW = Number(capacity._sum.maxWeightKg ?? 0);
    const usedW = Number(used._sum.plannedWeightKg ?? 0);

    return {
      pendingLoads,
      deliveredLoads,
      lateLoads,
      openOccurrences,
      openReverse,
      activeCarriers: carriers,
      vehiclesAvailable,
      tripsInProgress,
      freightContracted: String(freightAgg._sum.freightContracted ?? 0),
      freightActual: String(freightAgg._sum.freightActual ?? 0),
      costPerDelivery:
        freightAgg._count && deliveredLoads
          ? d(freightAgg._sum.freightActual ?? 0).div(deliveredLoads).toDecimalPlaces(4).toFixed()
          : '0',
      deliverySuccessRate: successRate == null ? null : Number(successRate.toFixed(2)),
      capacityUtilizationPct: maxW > 0 ? Number(((usedW / maxW) * 100).toFixed(2)) : null,
    };
  }

  // --- Carriers ---
  async listCarriers(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.CarrierWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.search
        ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.carrier.count({ where }),
      this.prisma.carrier.findMany({
        where,
        include: { partner: true, services: true, regions: true, _count: { select: { loads: true } } },
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createCarrier(ctx: AuthContext, dto: CreateCarrierDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const partner = await this.prisma.businessPartner.findFirst({
      where: { id: dto.partnerId, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!partner) throw new NotFoundException('Partner not found');
    const created = await this.prisma.carrier.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        partnerId: dto.partnerId,
        code: dto.code,
        name: dto.name,
        ownership: dto.ownership ?? 'THIRD_PARTY',
        contactName: dto.contactName,
        contactPhone: dto.contactPhone,
        contactEmail: dto.contactEmail,
        leadTimeDays: dto.leadTimeDays ?? 0,
        notes: dto.notes,
      },
    });
    await this.audit.record({
      ctx,
      action: 'carrier.create',
      resourceType: 'carrier',
      resourceId: created.id,
      changes: { after: { code: created.code, partnerId: created.partnerId } },
      requestId,
    });
    return created;
  }

  async addCarrierService(ctx: AuthContext, carrierId: string, dto: CarrierServiceDto) {
    await this.getCarrier(ctx, carrierId);
    return this.prisma.carrierService.create({
      data: { carrierId, code: dto.code, name: dto.name, description: dto.description },
    });
  }

  async addCarrierRegion(ctx: AuthContext, carrierId: string, dto: CarrierRegionDto) {
    await this.getCarrier(ctx, carrierId);
    return this.prisma.carrierRegion.create({
      data: {
        carrierId,
        code: dto.code,
        name: dto.name,
        stateCodes: dto.stateCodes ?? [],
        postalFrom: dto.postalFrom,
        postalTo: dto.postalTo,
      },
    });
  }

  async getCarrier(ctx: AuthContext, id: string) {
    const row = await this.prisma.carrier.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { partner: true, services: true, regions: true },
    });
    if (!row) throw new NotFoundException('Carrier not found');
    return row;
  }

  async updateCarrier(
    ctx: AuthContext,
    id: string,
    dto: {
      name?: string;
      ownership?: 'OWN' | 'THIRD_PARTY';
      contactName?: string;
      contactPhone?: string;
      contactEmail?: string;
      leadTimeDays?: number;
      notes?: string;
      status?: 'ACTIVE' | 'INACTIVE';
    },
    requestId?: string,
  ) {
    await this.getCarrier(ctx, id);
    const updated = await this.prisma.carrier.update({
      where: { id },
      data: {
        name: dto.name,
        ownership: dto.ownership,
        contactName: dto.contactName,
        contactPhone: dto.contactPhone,
        contactEmail: dto.contactEmail,
        leadTimeDays: dto.leadTimeDays,
        notes: dto.notes,
        status: dto.status,
      },
      include: { partner: true, services: true, regions: true },
    });
    await this.audit.record({
      ctx,
      action: 'carrier.update',
      resourceType: 'carrier',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async updateVehicle(
    ctx: AuthContext,
    id: string,
    dto: {
      category?: string;
      brand?: string;
      model?: string;
      year?: number;
      maxWeightKg?: number;
      maxVolumeM3?: number;
      notes?: string;
      status?: 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE' | 'UNAVAILABLE' | 'RETIRED';
    },
    requestId?: string,
  ) {
    await this.getVehicle(ctx, id);
    const updated = await this.prisma.vehicle.update({
      where: { id },
      data: {
        category: dto.category,
        brand: dto.brand,
        model: dto.model,
        year: dto.year,
        maxWeightKg: dto.maxWeightKg != null ? d(dto.maxWeightKg) : undefined,
        maxVolumeM3: dto.maxVolumeM3 != null ? d(dto.maxVolumeM3) : undefined,
        notes: dto.notes,
        status: dto.status,
      },
      include: { unavailabilities: true },
    });
    await this.audit.record({
      ctx,
      action: 'vehicle.update',
      resourceType: 'vehicle',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  async updateDriver(
    ctx: AuthContext,
    id: string,
    dto: {
      name?: string;
      document?: string;
      licenseNumber?: string;
      licenseCategory?: string;
      licenseExpiresAt?: string;
      phone?: string;
      notes?: string;
      status?: 'AVAILABLE' | 'ON_TRIP' | 'UNAVAILABLE' | 'INACTIVE';
    },
    requestId?: string,
  ) {
    await this.getDriver(ctx, id);
    const updated = await this.prisma.driver.update({
      where: { id },
      data: {
        name: dto.name,
        document: dto.document,
        licenseNumber: dto.licenseNumber,
        licenseCategory: dto.licenseCategory,
        licenseExpiresAt: dto.licenseExpiresAt ? new Date(dto.licenseExpiresAt) : undefined,
        phone: dto.phone,
        notes: dto.notes,
        status: dto.status,
      },
      include: { unavailabilities: true },
    });
    await this.audit.record({
      ctx,
      action: 'driver.update',
      resourceType: 'driver',
      resourceId: id,
      changes: { after: dto },
      requestId,
    });
    return updated;
  }

  // --- Fleet ---
  async listVehicles(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.VehicleWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.search
        ? { OR: [{ plate: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.findMany({
        where,
        include: { unavailabilities: { orderBy: { startsAt: 'desc' }, take: 5 } },
        orderBy: { plate: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createVehicle(ctx: AuthContext, dto: CreateVehicleDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const created = await this.prisma.vehicle.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        code: dto.code,
        plate: dto.plate.toUpperCase(),
        category: dto.category,
        brand: dto.brand,
        model: dto.model,
        year: dto.year,
        maxWeightKg: d(dto.maxWeightKg ?? 0),
        maxVolumeM3: d(dto.maxVolumeM3 ?? 0),
        notes: dto.notes,
      },
    });
    await this.audit.record({
      ctx,
      action: 'vehicle.create',
      resourceType: 'vehicle',
      resourceId: created.id,
      changes: { after: { plate: created.plate } },
      requestId,
    });
    return created;
  }

  async addVehicleUnavailability(ctx: AuthContext, vehicleId: string, dto: UnavailabilityDto) {
    await this.getVehicle(ctx, vehicleId);
    if (new Date(dto.endsAt) <= new Date(dto.startsAt)) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
    return this.prisma.vehicleUnavailability.create({
      data: {
        vehicleId,
        reason: dto.reason,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        notes: dto.notes,
      },
    });
  }

  async getVehicle(ctx: AuthContext, id: string) {
    const row = await this.prisma.vehicle.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { unavailabilities: true },
    });
    if (!row) throw new NotFoundException('Vehicle not found');
    return row;
  }

  async listDrivers(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.DriverWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.driver.count({ where }),
      this.prisma.driver.findMany({
        where,
        include: { unavailabilities: { take: 5, orderBy: { startsAt: 'desc' } } },
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createDriver(ctx: AuthContext, dto: CreateDriverDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const created = await this.prisma.driver.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        code: dto.code,
        name: dto.name,
        document: dto.document,
        licenseNumber: dto.licenseNumber,
        licenseCategory: dto.licenseCategory,
        licenseExpiresAt: dto.licenseExpiresAt ? new Date(dto.licenseExpiresAt) : null,
        phone: dto.phone,
        notes: dto.notes,
      },
    });
    await this.audit.record({
      ctx,
      action: 'driver.create',
      resourceType: 'driver',
      resourceId: created.id,
      changes: { after: { code: created.code } },
      requestId,
    });
    return created;
  }

  async addDriverUnavailability(ctx: AuthContext, driverId: string, dto: UnavailabilityDto) {
    await this.getDriver(ctx, driverId);
    if (new Date(dto.endsAt) <= new Date(dto.startsAt)) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
    return this.prisma.driverUnavailability.create({
      data: {
        driverId,
        reason: dto.reason,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        notes: dto.notes,
      },
    });
  }

  async getDriver(ctx: AuthContext, id: string) {
    const row = await this.prisma.driver.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { unavailabilities: true },
    });
    if (!row) throw new NotFoundException('Driver not found');
    return row;
  }

  // --- Freight ---
  async listFreightTables(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.FreightTableWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.freightTable.count({ where }),
      this.prisma.freightTable.findMany({
        where,
        include: { carrier: true, lines: true },
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createFreightTable(ctx: AuthContext, dto: CreateFreightTableDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    await this.getCarrier(ctx, dto.carrierId);
    const created = await this.prisma.freightTable.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        carrierId: dto.carrierId,
        code: dto.code,
        name: dto.name,
        serviceCode: dto.serviceCode,
        validFrom: new Date(dto.validFrom),
        validTo: dto.validTo ? new Date(dto.validTo) : null,
        lines: {
          create: (dto.lines ?? []).map((l) => ({
            originRegion: l.originRegion,
            destRegion: l.destRegion,
            weightFromKg: d(l.weightFromKg ?? 0),
            weightToKg: d(l.weightToKg),
            volumeFromM3: d(l.volumeFromM3 ?? 0),
            volumeToM3: d(l.volumeToM3 ?? 999999),
            fixedAmount: d(l.fixedAmount ?? 0),
            perKgAmount: d(l.perKgAmount ?? 0),
            perM3Amount: d(l.perM3Amount ?? 0),
            adValoremPct: d(l.adValoremPct ?? 0),
            minAmount: d(l.minAmount ?? 0),
            leadTimeDays: l.leadTimeDays ?? 0,
          })),
        },
      },
      include: { lines: true, carrier: true },
    });
    await this.audit.record({
      ctx,
      action: 'freight_table.create',
      resourceType: 'freight_table',
      resourceId: created.id,
      changes: { after: { code: created.code } },
      requestId,
    });
    return created;
  }

  async activateFreightTable(ctx: AuthContext, id: string, requestId?: string) {
    const table = await this.prisma.freightTable.findFirst({
      where: { id, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { lines: true },
    });
    if (!table) throw new NotFoundException('Freight table not found');
    if (!table.lines.length) throw new BadRequestException('Freight table has no lines');
    const updated = await this.prisma.freightTable.update({
      where: { id },
      data: { status: 'ACTIVE' },
      include: { lines: true, carrier: true },
    });
    await this.audit.record({
      ctx,
      action: 'freight_table.activate',
      resourceType: 'freight_table',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  async createFreightQuote(ctx: AuthContext, dto: CreateFreightQuoteDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const number = await this.docs.next(ctx.organizationId, companyId, 'FREIGHT_QUOTE');
    const tables = await this.prisma.freightTable.findMany({
      where: {
        organizationId: ctx.organizationId,
        companyId,
        status: 'ACTIVE',
        ...(dto.carrierId ? { carrierId: dto.carrierId } : {}),
        validFrom: { lte: new Date() },
        OR: [{ validTo: null }, { validTo: { gte: new Date() } }],
      },
      include: { lines: true, carrier: true },
    });

    const options: Array<{
      carrierId: string;
      carrierName: string;
      freightTableId: string;
      serviceCode: string | null;
      amount: string;
      leadTimeDays: number;
      breakdown: Record<string, string>;
      rank: number;
    }> = [];

    for (const table of tables) {
      const line = matchFreightLine(
        table.lines.map((l) => ({
          originRegion: l.originRegion,
          destRegion: l.destRegion,
          weightFromKg: String(l.weightFromKg),
          weightToKg: String(l.weightToKg),
          volumeFromM3: String(l.volumeFromM3),
          volumeToM3: String(l.volumeToM3),
          fixedAmount: String(l.fixedAmount),
          perKgAmount: String(l.perKgAmount),
          perM3Amount: String(l.perM3Amount),
          adValoremPct: String(l.adValoremPct),
          minAmount: String(l.minAmount),
          leadTimeDays: l.leadTimeDays,
        })),
        dto.originRegion,
        dto.destRegion,
        dto.weightKg,
        dto.volumeM3 ?? 0,
      );
      if (!line) continue;
      const calc = calculateFreightAmount(line, dto.weightKg, dto.volumeM3 ?? 0, dto.goodsValue ?? 0);
      options.push({
        carrierId: table.carrierId,
        carrierName: table.carrier.name,
        freightTableId: table.id,
        serviceCode: table.serviceCode,
        amount: calc.amount,
        leadTimeDays: calc.leadTimeDays + (table.carrier.leadTimeDays || 0),
        breakdown: calc.breakdown,
        rank: 0,
      });
    }

    options.sort((a, b) => d(a.amount).cmp(d(b.amount)));
    options.forEach((o, i) => {
      o.rank = i + 1;
    });

    const quote = await this.prisma.freightQuote.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        number,
        carrierId: dto.carrierId,
        originRegion: dto.originRegion,
        destRegion: dto.destRegion,
        weightKg: d(dto.weightKg),
        volumeM3: d(dto.volumeM3 ?? 0),
        goodsValue: d(dto.goodsValue ?? 0),
        status: options.length ? 'COMPARISON' : 'DRAFT',
        notes: dto.notes,
        createdById: ctx.userId,
        options: {
          create: options.map((o) => ({
            carrierId: o.carrierId,
            carrierName: o.carrierName,
            freightTableId: o.freightTableId,
            serviceCode: o.serviceCode,
            amount: d(o.amount),
            leadTimeDays: o.leadTimeDays,
            breakdown: o.breakdown,
            rank: o.rank,
          })),
        },
      },
      include: { options: { orderBy: { rank: 'asc' } } },
    });
    await this.audit.record({
      ctx,
      action: 'freight_quote.create',
      resourceType: 'freight_quote',
      resourceId: quote.id,
      changes: { after: { number: quote.number, options: options.length } },
      requestId,
    });
    return quote;
  }

  async listFreightQuotes(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.FreightQuoteWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.freightQuote.count({ where }),
      this.prisma.freightQuote.findMany({
        where,
        include: { options: { orderBy: { rank: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async selectFreightQuoteOption(ctx: AuthContext, quoteId: string, optionId: string, requestId?: string) {
    const quote = await this.prisma.freightQuote.findFirst({
      where: { id: quoteId, organizationId: ctx.organizationId, companyId: resolveCompany(ctx) },
      include: { options: true },
    });
    if (!quote) throw new NotFoundException('Quote not found');
    const opt = quote.options.find((o) => o.id === optionId);
    if (!opt) throw new NotFoundException('Option not found');
    const updated = await this.prisma.freightQuote.update({
      where: { id: quoteId },
      data: { status: 'SELECTED', selectedOptionId: optionId, carrierId: opt.carrierId },
      include: { options: true },
    });
    await this.audit.record({
      ctx,
      action: 'freight_quote.select',
      resourceType: 'freight_quote',
      resourceId: quoteId,
      changes: { after: { optionId, amount: String(opt.amount) } },
      requestId,
    });
    return updated;
  }

  // --- Routes ---
  async listRoutes(ctx: AuthContext, q: LogisticsListQueryDto) {
    const companyId = resolveCompany(ctx);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.LogisticsRouteWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.logisticsRoute.count({ where }),
      this.prisma.logisticsRoute.findMany({
        where,
        include: { stops: { orderBy: { sequence: 'asc' } } },
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createRoute(ctx: AuthContext, dto: CreateRouteDto, requestId?: string) {
    const companyId = resolveCompany(ctx);
    const created = await this.prisma.logisticsRoute.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        code: dto.code,
        name: dto.name,
        originLabel: dto.originLabel,
        destLabel: dto.destLabel,
        estimatedKm: dto.estimatedKm != null ? d(dto.estimatedKm) : null,
        notes: dto.notes,
        stops: {
          create: (dto.stops ?? []).map((s) => ({
            sequence: s.sequence,
            label: s.label,
            city: s.city,
            state: s.state,
          })),
        },
      },
      include: { stops: { orderBy: { sequence: 'asc' } } },
    });
    await this.audit.record({
      ctx,
      action: 'logistics_route.create',
      resourceType: 'logistics_route',
      resourceId: created.id,
      requestId,
    });
    return created;
  }
}
