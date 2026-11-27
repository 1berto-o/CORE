import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { d } from '../../common/commercial/money';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreatePriceListDto, UpdatePriceListDto } from './dto/price-list.dto';

@Injectable()
export class PriceListsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly outbox: OutboxService) {}

  private validateWindow(from: Date, to?: Date | null) {
    if (to && to < from) throw new BadRequestException('validTo must be after validFrom');
  }

  async create(ctx: AuthContext, dto: CreatePriceListDto, requestId?: string) {
    const validFrom = new Date(dto.validFrom);
    const validTo = dto.validTo ? new Date(dto.validTo) : null;
    this.validateWindow(validFrom, validTo);
    const companyId = dto.companyId || ctx.companyId || null;
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.priceList.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          name: dto.name,
          description: dto.description,
          currency: dto.currency || 'BRL',
          validFrom,
          validTo,
          items: {
            create: dto.items.map((i) => ({
              catalogItemId: i.catalogItemId,
              unitPrice: d(i.unitPrice),
              minQuantity: d(i.minQuantity ?? 1),
            })),
          },
        },
        include: { items: { include: { catalogItem: true } } },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId, eventType: EVENT_TYPES.PRICE_LIST_UPDATED,
        aggregateType: 'price_list', aggregateId: list.id,
        payload: { name: list.name }, idempotencyKey: `price_list.created:${list.id}`, tx,
      });
      await this.audit.record({
        ctx, action: 'price_list.create', resourceType: 'price_list', resourceId: list.id,
        changes: { after: { name: dto.name, items: dto.items.length } }, requestId, tx,
      });
      return list;
    });
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1; const pageSize = query.pageSize ?? 20;
    const where = {
      organizationId: ctx.organizationId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.priceList.count({ where }),
      this.prisma.priceList.findMany({
        where, orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt','name','validFrom'], 'validFrom'),
        skip: (page-1)*pageSize, take: pageSize,
        include: { _count: { select: { items: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const list = await this.prisma.priceList.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: { include: { catalogItem: true } } },
    });
    if (!list) throw new NotFoundException('Price list not found');
    return list;
  }

  async update(ctx: AuthContext, id: string, dto: UpdatePriceListDto, requestId?: string) {
    const current = await this.get(ctx, id);
    if (dto.validFrom || dto.validTo !== undefined) {
      this.validateWindow(
        new Date(dto.validFrom || current.validFrom),
        dto.validTo ? new Date(dto.validTo) : dto.validTo === null ? null : current.validTo,
      );
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.items) {
        await tx.priceListItem.deleteMany({ where: { priceListId: id } });
        await tx.priceListItem.createMany({
          data: dto.items.map((i) => ({
            priceListId: id,
            catalogItemId: i.catalogItemId,
            unitPrice: d(i.unitPrice),
            minQuantity: d(i.minQuantity ?? 1),
          })),
        });
      }
      return tx.priceList.update({
        where: { id },
        data: {
          name: dto.name, description: dto.description, status: dto.status,
          validFrom: dto.validFrom ? new Date(dto.validFrom) : undefined,
          validTo: dto.validTo === undefined ? undefined : dto.validTo ? new Date(dto.validTo) : null,
        },
        include: { items: { include: { catalogItem: true } } },
      });
    });
    await this.audit.record({
      ctx, action: 'price_list.update', resourceType: 'price_list', resourceId: id,
      changes: { after: { name: dto.name, items: dto.items?.length } }, requestId,
    });
    return updated;
  }
}
