import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';
import { allocateInstallments, d } from '../../common/commercial/money';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { CreatePaymentTermDto } from './dto/payment-term.dto';

@Injectable()
export class PaymentTermsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private validateSchedule(dto: CreatePaymentTermDto) {
    if (dto.kind === 'CASH') return [{ sequence: 1, daysOffset: 0, percent: d(100) }];
    const schedule = dto.schedule?.length
      ? dto.schedule
      : Array.from({ length: dto.installments || 1 }).map((_, i) => ({
          sequence: i + 1,
          daysOffset: (dto.firstDueDays || 0) + i * (dto.intervalDays || 30),
          percent: 100 / (dto.installments || 1),
        }));
    allocateInstallments(d(100), schedule.map((s) => d(s.percent)));
    return schedule.map((s) => ({ sequence: s.sequence, daysOffset: s.daysOffset, percent: d(s.percent) }));
  }

  async create(ctx: AuthContext, dto: CreatePaymentTermDto, requestId?: string) {
    const exists = await this.prisma.paymentTerm.findFirst({ where: { organizationId: ctx.organizationId, code: dto.code } });
    if (exists) throw new ConflictException('Payment term code exists');
    const schedule = this.validateSchedule(dto);
    const term = await this.prisma.paymentTerm.create({
      data: {
        organizationId: ctx.organizationId,
        code: dto.code, name: dto.name, kind: dto.kind,
        installments: dto.installments || schedule.length,
        intervalDays: dto.intervalDays || 0,
        firstDueDays: dto.firstDueDays || 0,
        hasDownPayment: dto.hasDownPayment || false,
        downPaymentPercent: dto.downPaymentPercent != null ? d(dto.downPaymentPercent) : null,
        description: dto.description,
        schedule: { create: schedule },
      },
      include: { schedule: { orderBy: { sequence: 'asc' } } },
    });
    await this.audit.record({
      ctx, action: 'payment_term.create', resourceType: 'payment_term', resourceId: term.id,
      changes: { after: { code: dto.code, kind: dto.kind } }, requestId,
    });
    return term;
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1; const pageSize = query.pageSize ?? 20;
    const where = { organizationId: ctx.organizationId, ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}) };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.paymentTerm.count({ where }),
      this.prisma.paymentTerm.findMany({
        where, orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt','name','code'], 'name'),
        skip: (page-1)*pageSize, take: pageSize,
        include: { schedule: { orderBy: { sequence: 'asc' } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async get(ctx: AuthContext, id: string) {
    const term = await this.prisma.paymentTerm.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { schedule: { orderBy: { sequence: 'asc' } } },
    });
    if (!term) throw new NotFoundException('Payment term not found');
    return term;
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE'|'INACTIVE', requestId?: string) {
    await this.get(ctx, id);
    const updated = await this.prisma.paymentTerm.update({ where: { id }, data: { status } });
    await this.audit.record({ ctx, action: 'payment_term.status', resourceType: 'payment_term', resourceId: id, changes: { after: { status } }, requestId });
    return updated;
  }
}
