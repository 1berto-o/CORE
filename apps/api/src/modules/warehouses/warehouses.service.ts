import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { CreateLocationDto, CreateWarehouseDto, UpdateLocationDto, UpdateWarehouseDto } from './dto/warehouse.dto';

@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async assertNoLocCycle(warehouseId: string, id: string, parentId: string) {
    let current: string | null = parentId;
    const seen = new Set<string>([id]);
    while (current) {
      if (seen.has(current)) throw new BadRequestException('Location hierarchy cycle detected');
      seen.add(current);
      const row: { parentId: string | null } | null = await this.prisma.warehouseLocation.findFirst({
        where: { id: current, warehouseId },
        select: { parentId: true },
      });
      current = row?.parentId ?? null;
    }
  }

  async create(ctx: AuthContext, dto: CreateWarehouseDto, requestId?: string) {
    const exists = await this.prisma.warehouse.findFirst({
      where: { organizationId: ctx.organizationId, code: dto.code, deletedAt: null },
    });
    if (exists) throw new ConflictException('Warehouse code exists');
    const wh = await this.prisma.$transaction(async (tx) => {
      const created = await tx.warehouse.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          branchId: dto.branchId,
          code: dto.code,
          name: dto.name,
          description: dto.description,
          city: dto.city,
          state: dto.state,
          isDefault: dto.isDefault ?? false,
        },
      });
      await tx.warehouseLocation.createMany({
        data: [
          { organizationId: ctx.organizationId, warehouseId: created.id, code: 'REC', name: 'Recebimento', kind: 'RECEIVING' },
          { organizationId: ctx.organizationId, warehouseId: created.id, code: 'STG', name: 'Armazenagem', kind: 'STORAGE' },
          { organizationId: ctx.organizationId, warehouseId: created.id, code: 'SHP', name: 'Expedição', kind: 'SHIPPING' },
          { organizationId: ctx.organizationId, warehouseId: created.id, code: 'QUA', name: 'Quarentena', kind: 'QUARANTINE' },
        ],
      });
      return created;
    });
    await this.audit.record({ ctx, action: 'warehouse.create', resourceType: 'warehouse', resourceId: wh.id, changes: { after: dto }, requestId });
    return this.get(ctx, wh.id);
  }

  async list(ctx: AuthContext) {
    return this.prisma.warehouse.findMany({
      where: { organizationId: ctx.organizationId, deletedAt: null },
      include: { locations: { orderBy: { code: 'asc' } } },
      orderBy: { code: 'asc' },
    });
  }

  async get(ctx: AuthContext, id: string) {
    const wh = await this.prisma.warehouse.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: { locations: { orderBy: { code: 'asc' } } },
    });
    if (!wh) throw new NotFoundException('Warehouse not found');
    return wh;
  }

  async update(ctx: AuthContext, id: string, dto: UpdateWarehouseDto, requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.warehouse.update({
      where: { id },
      data: {
        name: dto.name, description: dto.description, city: dto.city, state: dto.state,
        branchId: dto.branchId, isDefault: dto.isDefault, status: dto.status,
      },
      include: { locations: true },
    });
    await this.audit.record({ ctx, action: 'warehouse.update', resourceType: 'warehouse', resourceId: id, changes: { after: dto }, requestId });
    return updated;
  }

  async createLocation(ctx: AuthContext, warehouseId: string, dto: CreateLocationDto, requestId?: string) {
    await this.get(ctx, warehouseId);
    if (dto.parentId) await this.assertNoLocCycle(warehouseId, 'new', dto.parentId);
    const exists = await this.prisma.warehouseLocation.findFirst({ where: { warehouseId, code: dto.code } });
    if (exists) throw new ConflictException('Location code exists');
    const loc = await this.prisma.warehouseLocation.create({
      data: {
        organizationId: ctx.organizationId,
        warehouseId,
        code: dto.code,
        name: dto.name,
        kind: dto.kind ?? 'STORAGE',
        parentId: dto.parentId,
      },
    });
    await this.audit.record({ ctx, action: 'warehouse_location.create', resourceType: 'warehouse_location', resourceId: loc.id, changes: { after: dto }, requestId });
    return loc;
  }

  async updateLocation(ctx: AuthContext, warehouseId: string, locationId: string, dto: UpdateLocationDto, requestId?: string) {
    await this.get(ctx, warehouseId);
    const loc = await this.prisma.warehouseLocation.findFirst({ where: { id: locationId, warehouseId } });
    if (!loc) throw new NotFoundException('Location not found');
    if (dto.parentId) {
      if (dto.parentId === locationId) throw new BadRequestException('Location cannot be its own parent');
      await this.assertNoLocCycle(warehouseId, locationId, dto.parentId);
    }
    const hasBalance = await this.prisma.stockBalance.count({ where: { locationId } });
    const hasMove = await this.prisma.stockMovement.count({ where: { locationId } });
    if ((hasBalance || hasMove) && dto.code && dto.code !== loc.code) {
      throw new BadRequestException('Cannot change code of location with stock history');
    }
    const updated = await this.prisma.warehouseLocation.update({
      where: { id: locationId },
      data: { name: dto.name, kind: dto.kind, parentId: dto.parentId, status: dto.status, ...(hasBalance || hasMove ? {} : { code: dto.code }) },
    });
    await this.audit.record({ ctx, action: 'warehouse_location.update', resourceType: 'warehouse_location', resourceId: locationId, changes: { after: dto }, requestId });
    return updated;
  }
}
