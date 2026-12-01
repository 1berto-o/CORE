import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { buildPagination, CatalogItemsQueryDto, normalizePagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { d } from '../../common/commercial/money';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreateCatalogItemDto, CreateCategoryDto, CreateUnitDto, UpdateCatalogItemDto, UpdateCategoryDto, UpdateUnitDto } from './dto/catalog.dto';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly outbox: OutboxService) {}

  private async assertNoCategoryCycle(organizationId: string, id: string, parentId: string) {
    let current: string | null = parentId;
    const seen = new Set<string>([id]);
    while (current) {
      if (seen.has(current)) throw new BadRequestException('Category hierarchy cycle detected');
      seen.add(current);
      const row: { parentId: string | null } | null = await this.prisma.productCategory.findFirst({
        where: { id: current, organizationId },
        select: { parentId: true },
      });
      current = row?.parentId ?? null;
    }
  }

  async createCategory(ctx: AuthContext, dto: CreateCategoryDto, requestId?: string) {
    if (dto.parentId) await this.assertNoCategoryCycle(ctx.organizationId, 'new', dto.parentId);
    const exists = await this.prisma.productCategory.findFirst({ where: { organizationId: ctx.organizationId, code: dto.code } });
    if (exists) throw new ConflictException('Category code exists');
    const cat = await this.prisma.productCategory.create({
      data: { organizationId: ctx.organizationId, code: dto.code, name: dto.name, parentId: dto.parentId },
    });
    await this.audit.record({ ctx, action: 'category.create', resourceType: 'product_category', resourceId: cat.id, changes: { after: dto }, requestId });
    return cat;
  }

  async updateCategory(ctx: AuthContext, id: string, dto: UpdateCategoryDto, requestId?: string) {
    const cat = await this.prisma.productCategory.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!cat) throw new NotFoundException('Category not found');
    if (dto.parentId) {
      if (dto.parentId === id) throw new BadRequestException('Category cannot be its own parent');
      await this.assertNoCategoryCycle(ctx.organizationId, id, dto.parentId);
    }
    const updated = await this.prisma.productCategory.update({
      where: { id },
      data: { name: dto.name, code: dto.code, parentId: dto.parentId, status: dto.status },
    });
    await this.audit.record({ ctx, action: 'category.update', resourceType: 'product_category', resourceId: id, changes: { after: dto }, requestId });
    return updated;
  }

  async listCategories(ctx: AuthContext) {
    return this.prisma.productCategory.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { name: 'asc' },
    });
  }

  async createUnit(ctx: AuthContext, dto: CreateUnitDto, requestId?: string) {
    const exists = await this.prisma.unitOfMeasure.findFirst({ where: { organizationId: ctx.organizationId, code: dto.code } });
    if (exists) throw new ConflictException('Unit code exists');
    const unit = await this.prisma.unitOfMeasure.create({
      data: { organizationId: ctx.organizationId, code: dto.code, name: dto.name, symbol: dto.symbol, allowsDecimals: dto.allowsDecimals ?? false },
    });
    await this.audit.record({ ctx, action: 'unit.create', resourceType: 'unit_of_measure', resourceId: unit.id, changes: { after: dto }, requestId });
    return unit;
  }

  async updateUnit(ctx: AuthContext, id: string, dto: UpdateUnitDto, requestId?: string) {
    const unit = await this.prisma.unitOfMeasure.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!unit) throw new NotFoundException('Unit not found');
    const inUse = await this.prisma.catalogItem.count({ where: { unitId: id, deletedAt: null } });
    if (inUse && dto.code && dto.code !== unit.code) {
      throw new BadRequestException('Cannot change code of unit already used by catalog items');
    }
    const updated = await this.prisma.unitOfMeasure.update({
      where: { id },
      data: { name: dto.name, symbol: dto.symbol, allowsDecimals: dto.allowsDecimals, status: dto.status, ...(inUse ? {} : { code: dto.code }) },
    });
    await this.audit.record({ ctx, action: 'unit.update', resourceType: 'unit_of_measure', resourceId: id, changes: { after: dto }, requestId });
    return updated;
  }

  async listUnits(ctx: AuthContext) {
    return this.prisma.unitOfMeasure.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { code: 'asc' } });
  }

  async createItem(ctx: AuthContext, dto: CreateCatalogItemDto, requestId?: string) {
    const exists = await this.prisma.catalogItem.findFirst({ where: { organizationId: ctx.organizationId, code: dto.code, deletedAt: null } });
    if (exists) throw new ConflictException('Item code exists');
    const unit = await this.prisma.unitOfMeasure.findFirst({ where: { id: dto.unitId, organizationId: ctx.organizationId } });
    if (!unit) throw new BadRequestException('Invalid unit');
    const item = await this.prisma.$transaction(async (tx) => {
      const created = await tx.catalogItem.create({
        data: {
          organizationId: ctx.organizationId,
          type: dto.type,
          code: dto.code,
          sku: dto.sku,
          barcode: dto.barcode,
          name: dto.name,
          description: dto.description,
          categoryId: dto.categoryId,
          unitId: dto.unitId,
          referencePrice: dto.referencePrice != null ? d(dto.referencePrice) : null,
          costPrice: dto.costPrice != null ? d(dto.costPrice) : null,
          weightKg: dto.weightKg != null ? d(dto.weightKg) : null,
          notes: dto.notes,
        },
        include: { unit: true, category: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRODUCT_CREATED,
        aggregateType: 'catalog_item', aggregateId: created.id,
        payload: { code: created.code, type: created.type },
        idempotencyKey: `product.created:${created.id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'catalog_item.create', resourceType: 'catalog_item', resourceId: created.id,
        changes: { after: { code: dto.code, type: dto.type, name: dto.name } }, requestId, tx,
      });
      return created;
    });
    return item;
  }

  async listItems(ctx: AuthContext, query: PaginationQueryDto & { type?: string } | CatalogItemsQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.CatalogItemWhereInput = {
      organizationId: ctx.organizationId, deletedAt: null,
      ...(query.type ? { type: query.type as 'PRODUCT' | 'SERVICE' } : {}),
      ...(query.search ? { OR: [
        { name: { contains: query.search, mode: 'insensitive' } },
        { code: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
      ] } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.catalogItem.count({ where }),
      this.prisma.catalogItem.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt','name','code'], 'name'),
        skip: (page-1)*pageSize, take: pageSize,
        include: { unit: true, category: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getItem(ctx: AuthContext, id: string) {
    const item = await this.prisma.catalogItem.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: { unit: true, category: true },
    });
    if (!item) throw new NotFoundException('Item not found');
    return item;
  }

  async updateItem(ctx: AuthContext, id: string, dto: UpdateCatalogItemDto, requestId?: string) {
    await this.getItem(ctx, id);
    const updated = await this.prisma.catalogItem.update({
      where: { id },
      data: {
        name: dto.name, description: dto.description, sku: dto.sku, barcode: dto.barcode,
        categoryId: dto.categoryId, unitId: dto.unitId, status: dto.status, notes: dto.notes,
        referencePrice: dto.referencePrice != null ? d(dto.referencePrice) : undefined,
        costPrice: dto.costPrice != null ? d(dto.costPrice) : undefined,
        weightKg: dto.weightKg != null ? d(dto.weightKg) : undefined,
      },
      include: { unit: true, category: true },
    });
    await this.audit.record({ ctx, action: 'catalog_item.update', resourceType: 'catalog_item', resourceId: id, changes: { after: dto }, requestId });
    return updated;
  }
}
