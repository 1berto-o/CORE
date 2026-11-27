import { Injectable } from '@nestjs/common';
import { AuditResult, Prisma } from '@prisma/client';
import { EVENT_TYPES } from '@core/contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { sanitizeAuditChanges } from '../../common/utils/security.util';
import { OutboxService } from '../outbox/outbox.service';
import { AuthContext } from '../auth/auth.types';
import { buildPagination, PaginationQueryDto, safeOrderBy } from '../../common/dto/pagination.dto';

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
  ) {}

  async record(params: {
    ctx?: AuthContext | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    result?: AuditResult;
    changes?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
    requestId?: string;
    tx?: Prisma.TransactionClient;
  }) {
    const client = params.tx ?? this.prisma;
    const changes = sanitizeAuditChanges(params.changes || {});
    const log = await client.auditLog.create({
      data: {
        organizationId: params.ctx?.organizationId ?? null,
        companyId: params.ctx?.companyId ?? null,
        branchId: params.ctx?.branchId ?? null,
        actorUserId: params.ctx?.userId ?? null,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId ?? null,
        result: params.result ?? 'SUCCESS',
        ipAddress: params.ipAddress,
        requestId: params.requestId,
        changes: changes as Prisma.InputJsonValue,
        metadata: (params.metadata || {}) as Prisma.InputJsonValue,
      },
    });

    await this.outbox.enqueue({
      organizationId: params.ctx?.organizationId,
      eventType: EVENT_TYPES.AUDIT_RECORDED,
      aggregateType: 'audit_log',
      aggregateId: log.id,
      payload: {
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
      },
      idempotencyKey: `audit:${log.id}`,
      tx: params.tx,
    });

    return log;
  }

  async list(ctx: AuthContext, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.AuditLogWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.search
        ? {
            OR: [
              { action: { contains: query.search, mode: 'insensitive' } },
              { resourceType: { contains: query.search, mode: 'insensitive' } },
              { resourceId: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: safeOrderBy(query.sortBy, query.sortOrder, ['createdAt', 'action'], 'createdAt'),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { actor: { select: { id: true, name: true, email: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }
}
