import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CONTRACT_TRANSITIONS, ContractStatusCode, EVENT_TYPES, PERMISSIONS } from '@core/contracts';
import { ContractPartyRole, Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  AddContractPartyDto,
  ContractListQueryDto,
  ContractsReportQueryDto,
  CreateAmendmentDto,
  CreateContractDocumentDto,
  CreateContractDto,
  CreateContractMilestoneDto,
  CreateObligationDto,
  CreatePaymentScheduleDto,
  FulfillObligationDto,
  LinkProjectDto,
  ObligationListQueryDto,
  RejectAmendmentDto,
  RenewContractDto,
  TransitionContractDto,
  UpdateContractDto,
  UpdateObligationDto,
  WaiveObligationDto,
} from './dto/contracts.dto';

type Tx = Prisma.TransactionClient;

export function resolveCompany(ctx: AuthContext, companyId?: string | null): string {
  const id = companyId || ctx.companyId;
  if (!id) throw new BadRequestException('companyId is required');
  return id;
}

function assertTransition<T extends string>(map: Record<T, T[]>, from: T, to: T, label: string) {
  if (!map[from]?.includes(to)) {
    throw new BadRequestException(`Invalid ${label} transition ${from} -> ${to}`);
  }
}

const EDITABLE_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'ACTIVE', 'SUSPENDED'];
const OPEN_OBLIGATION = ['PENDING', 'IN_PROGRESS'] as const;
const DAY_MS = 86_400_000;

function toDate(value?: string | null): Date | undefined {
  return value ? new Date(value) : undefined;
}

function today(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

function optDec(value?: number | null): Prisma.Decimal | undefined {
  return value === undefined || value === null ? undefined : d(value);
}

function rethrowUnique(e: unknown, message: string): never {
  if (typeof e === 'object' && e && 'code' in e && (e as { code: string }).code === 'P2002') {
    throw new ConflictException(message);
  }
  throw e;
}

@Injectable()
export class ContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /* ───────────────────────── helpers ───────────────────────── */

  private async log(
    tx: Tx,
    ctx: AuthContext,
    action: string,
    resourceType: string,
    resourceId: string,
    changes: Record<string, unknown>,
    requestId?: string,
  ) {
    await this.audit.record({ ctx, action, resourceType, resourceId, changes, requestId, tx });
  }

  private async findContract(ctx: AuthContext, id: string, tx?: Tx) {
    const contract = await (tx ?? this.prisma).contract.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!contract) throw new NotFoundException('Contract not found');
    return contract;
  }

  /** Contract content can be maintained until it reaches a closing status (expired/terminated/cancelled/renewed). */
  private async findEditableContract(ctx: AuthContext, id: string, tx?: Tx) {
    const contract = await this.findContract(ctx, id, tx);
    if (!EDITABLE_STATUSES.includes(contract.status)) {
      throw new BadRequestException(`Contract is ${contract.status} and cannot be changed`);
    }
    return contract;
  }

  private assertDates(start?: Date | null, end?: Date | null) {
    if (start && end && end < start) throw new BadRequestException('endDate must be on or after startDate');
  }

  private async assertPartner(tx: Tx | PrismaService, ctx: AuthContext, partnerId: string) {
    const partner = await tx.businessPartner.findFirst({
      where: { id: partnerId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!partner) throw new BadRequestException('Partner not found');
  }

  /**
   * Flags open obligations whose due date has passed as OVERDUE and emits the outbox event
   * (idempotent per obligation). Called lazily from list/dashboard/report reads.
   */
  async markOverdueObligations(organizationId: string, contractId?: string) {
    const overdue = await this.prisma.contractObligation.findMany({
      where: {
        organizationId,
        ...(contractId ? { contractId } : {}),
        status: { in: [...OPEN_OBLIGATION] },
        dueDate: { lt: today() },
      },
      select: { id: true, contractId: true, dueDate: true },
      take: 500,
    });
    if (!overdue.length) return 0;
    await this.prisma.$transaction(async (tx) => {
      await tx.contractObligation.updateMany({
        where: { id: { in: overdue.map((o) => o.id) }, status: { in: [...OPEN_OBLIGATION] } },
        data: { status: 'OVERDUE' },
      });
      for (const o of overdue) {
        await this.outbox.enqueue({
          organizationId,
          eventType: EVENT_TYPES.CONTRACTS_OBLIGATION_OVERDUE,
          aggregateType: 'contract_obligation',
          aggregateId: o.id,
          payload: { contractId: o.contractId, dueDate: o.dueDate },
          idempotencyKey: `contracts.obligation_overdue:${o.id}`,
          tx,
        });
      }
    });
    return overdue.length;
  }

  /* ───────────────────────── dashboard & reports ───────────────────────── */

  async dashboard(ctx: AuthContext) {
    await this.markOverdueObligations(ctx.organizationId);
    const t0 = today();
    const base: Prisma.ContractWhereInput = { organizationId: ctx.organizationId, deletedAt: null };

    const [byStatus, activeWithEnd, overdueObligations, amendmentsInReview, valueByCurrency] = await Promise.all([
      this.prisma.contract.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      this.prisma.contract.findMany({
        where: { ...base, status: 'ACTIVE', endDate: { not: null } },
        select: { id: true, number: true, title: true, endDate: true, noticeDays: true, autoRenew: true },
        orderBy: { endDate: 'asc' },
      }),
      this.prisma.contractObligation.count({
        where: { organizationId: ctx.organizationId, status: 'OVERDUE', contract: { deletedAt: null } },
      }),
      this.prisma.contractAmendment.count({
        where: { organizationId: ctx.organizationId, status: 'IN_REVIEW', contract: { deletedAt: null } },
      }),
      this.prisma.contract.groupBy({
        by: ['currency'],
        where: { ...base, status: 'ACTIVE' },
        _sum: { totalValue: true },
      }),
    ]);

    const counts = (s: string) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
    // Expiring = ACTIVE with endDate inside the contract's own notice window.
    const expiring = activeWithEnd
      .filter((c) => {
        const end = c.endDate as Date;
        return end >= t0 && Math.floor((end.getTime() - t0.getTime()) / DAY_MS) <= c.noticeDays;
      })
      .map((c) => ({
        ...c,
        daysToEnd: Math.floor(((c.endDate as Date).getTime() - t0.getTime()) / DAY_MS),
      }));
    const activePastEnd = activeWithEnd.filter((c) => (c.endDate as Date) < t0);

    const byCurrency = valueByCurrency.map((r) => ({ currency: r.currency, total: r._sum.totalValue ?? d(0) }));
    return {
      contractsByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
      active: counts('ACTIVE'),
      expiring: { count: expiring.length, items: expiring.slice(0, 20) },
      expired: counts('EXPIRED'),
      activePastEndDate: { count: activePastEnd.length, items: activePastEnd.slice(0, 20) },
      overdueObligations,
      amendmentsInReview,
      suspended: counts('SUSPENDED'),
      totalContractedValue: byCurrency.reduce((acc, r) => acc.plus(r.total), d(0)),
      totalContractedValueByCurrency: byCurrency,
    };
  }

  async reportsSummary(ctx: AuthContext, q: ContractsReportQueryDto) {
    await this.markOverdueObligations(ctx.organizationId);
    const base: Prisma.ContractWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q.contractType ? { contractType: q.contractType } : {}),
    };
    const t0 = today();
    const endingBy = (days: number) => new Date(t0.getTime() + days * DAY_MS);

    const [byStatus, byType, valueByStatus, e30, e60, e90, obligations, amendments, schedules, renewals] =
      await Promise.all([
        this.prisma.contract.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
        this.prisma.contract.groupBy({ by: ['contractType'], where: base, _count: { _all: true } }),
        this.prisma.contract.groupBy({ by: ['status', 'currency'], where: base, _sum: { totalValue: true } }),
        this.prisma.contract.count({ where: { ...base, status: 'ACTIVE', endDate: { gte: t0, lte: endingBy(30) } } }),
        this.prisma.contract.count({ where: { ...base, status: 'ACTIVE', endDate: { gte: t0, lte: endingBy(60) } } }),
        this.prisma.contract.count({ where: { ...base, status: 'ACTIVE', endDate: { gte: t0, lte: endingBy(90) } } }),
        this.prisma.contractObligation.groupBy({
          by: ['status'],
          where: { contract: base },
          _count: { _all: true },
        }),
        this.prisma.contractAmendment.groupBy({
          by: ['status'],
          where: { contract: base },
          _count: { _all: true },
          _sum: { valueDelta: true },
        }),
        // Planned forecasts only — they never generate Payable/Receivable records.
        this.prisma.contractPaymentSchedule.groupBy({
          by: ['direction', 'status'],
          where: { contract: base },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        this.prisma.contractRenewal.count({ where: { contract: base } }),
      ]);

    return {
      byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })),
      byType: byType.map((r) => ({ contractType: r.contractType, count: r._count._all })),
      valueByStatus: valueByStatus.map((r) => ({
        status: r.status,
        currency: r.currency,
        total: r._sum.totalValue ?? d(0),
      })),
      expiring: { in30Days: e30, in60Days: e60, in90Days: e90 },
      obligationsByStatus: obligations.map((r) => ({ status: r.status, count: r._count._all })),
      amendmentsByStatus: amendments.map((r) => ({
        status: r.status,
        count: r._count._all,
        valueDelta: r._sum.valueDelta ?? d(0),
      })),
      paymentForecast: schedules.map((r) => ({
        direction: r.direction,
        status: r.status,
        count: r._count._all,
        total: r._sum.amount ?? d(0),
      })),
      renewals,
    };
  }

  /* ───────────────────────── contracts ───────────────────────── */

  async listContracts(ctx: AuthContext, q: ContractListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const text = q.q ?? q.search;
    const t0 = today();
    const where: Prisma.ContractWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.contractType ? { contractType: q.contractType } : {}),
      ...(q.ownerUserId ? { ownerUserId: q.ownerUserId } : {}),
      ...(q.partnerId
        ? { OR: [{ primaryPartnerId: q.partnerId }, { parties: { some: { partnerId: q.partnerId } } }] }
        : {}),
      ...(q.expiringInDays !== undefined
        ? {
            status: 'ACTIVE',
            endDate: { gte: t0, lte: new Date(t0.getTime() + q.expiringInDays * DAY_MS) },
          }
        : {}),
      ...(text
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: text, mode: 'insensitive' } },
                  { number: { contains: text, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.contract.count({ where }),
      this.prisma.contract.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { parties: true, obligations: true, amendments: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getContract(ctx: AuthContext, id: string) {
    await this.markOverdueObligations(ctx.organizationId, id);
    const contract = await this.prisma.contract.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        parties: {
          include: { partner: { select: { id: true, legalName: true, tradeName: true, document: true } } },
          orderBy: { createdAt: 'asc' },
        },
        obligations: { orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }] },
        documents: { orderBy: [{ docType: 'asc' }, { version: 'desc' }] },
        amendments: { orderBy: { createdAt: 'desc' } },
        milestones: { orderBy: { dueDate: 'asc' } },
        paymentSchedules: { orderBy: { sequence: 'asc' } },
        renewals: { orderBy: { createdAt: 'desc' } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
        projectLinks: {
          include: { project: { select: { id: true, number: true, name: true, status: true } } },
        },
      },
    });
    if (!contract) throw new NotFoundException('Contract not found');
    return contract;
  }

  async createContract(ctx: AuthContext, dto: CreateContractDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    this.assertDates(toDate(dto.startDate), toDate(dto.endDate));
    if (dto.primaryPartnerId) await this.assertPartner(this.prisma, ctx, dto.primaryPartnerId);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'CONTRACT', tx);
      const contract = await tx.contract.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? ctx.branchId ?? null,
          number,
          title: dto.title,
          description: dto.description,
          contractType: dto.contractType,
          ownerUserId: dto.ownerUserId ?? ctx.userId,
          primaryPartnerId: dto.primaryPartnerId,
          currency: dto.currency?.toUpperCase(),
          totalValue: optDec(dto.totalValue),
          paymentTermId: dto.paymentTermId,
          costCenterId: dto.costCenterId,
          startDate: toDate(dto.startDate),
          endDate: toDate(dto.endDate),
          noticeDays: dto.noticeDays,
          autoRenew: dto.autoRenew,
          renewalPeriodMonths: dto.renewalPeriodMonths,
          tags: dto.tags,
          conditions: dto.conditions,
          createdById: ctx.userId,
        },
      });
      if (dto.primaryPartnerId) {
        const role: ContractPartyRole =
          dto.contractType === 'CUSTOMER' ? 'CUSTOMER' : dto.contractType === 'SUPPLIER' || dto.contractType === 'SUPPLY' ? 'SUPPLIER' : 'OTHER';
        await tx.contractParty.create({
          data: {
            organizationId: ctx.organizationId,
            contractId: contract.id,
            partnerId: dto.primaryPartnerId,
            role,
            isPrimary: true,
          },
        });
      }
      await tx.contractStatusHistory.create({
        data: { contractId: contract.id, fromStatus: null, toStatus: contract.status, reason: 'Created', changedById: ctx.userId },
      });
      await this.log(tx, ctx, 'contracts.contract.create', 'contract', contract.id, { after: { number, title: dto.title } }, requestId);
      return contract;
    });
  }

  async updateContract(ctx: AuthContext, id: string, dto: UpdateContractDto, requestId?: string) {
    const contract = await this.findEditableContract(ctx, id);
    const negotiable = contract.status === 'DRAFT' || contract.status === 'IN_REVIEW';
    if (!negotiable && (dto.totalValue !== undefined || dto.startDate !== undefined || dto.endDate !== undefined)) {
      throw new BadRequestException('Value and dates of a contract past review can only change via amendments or renewal');
    }
    const start = dto.startDate ? new Date(dto.startDate) : contract.startDate;
    const end = dto.endDate ? new Date(dto.endDate) : contract.endDate;
    this.assertDates(start, end);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.contract.update({
        where: { id },
        data: {
          title: dto.title,
          contractType: dto.contractType,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          totalValue: optDec(dto.totalValue),
          paymentTermId: dto.paymentTermId,
          costCenterId: dto.costCenterId,
          startDate: toDate(dto.startDate),
          endDate: toDate(dto.endDate),
          noticeDays: dto.noticeDays,
          autoRenew: dto.autoRenew,
          renewalPeriodMonths: dto.renewalPeriodMonths,
          tags: dto.tags,
          conditions: dto.conditions,
        },
      });
      await this.log(tx, ctx, 'contracts.contract.update', 'contract', id, { after: dto as Record<string, unknown> }, requestId);
      return updated;
    });
  }

  async transitionContract(ctx: AuthContext, id: string, dto: TransitionContractDto, requestId?: string) {
    const contract = await this.findContract(ctx, id);
    const to = dto.toStatus;
    assertTransition(CONTRACT_TRANSITIONS, contract.status as ContractStatusCode, to as ContractStatusCode, 'contract');
    if (to === 'RENEWED') {
      throw new BadRequestException('Use POST contracts/:id/renew to renew a contract');
    }
    if (to === 'APPROVED' && !ctx.permissions.includes(PERMISSIONS.CONTRACTS_APPROVALS_MANAGE)) {
      throw new ForbiddenException(`Missing permissions: ${PERMISSIONS.CONTRACTS_APPROVALS_MANAGE}`);
    }
    if (to === 'ACTIVE') {
      const parties = await this.prisma.contractParty.count({ where: { contractId: id } });
      if (parties < 1) throw new BadRequestException('Contract needs at least one party before activation');
      if (!contract.startDate || !contract.endDate) {
        throw new BadRequestException('Contract needs startDate and endDate before activation');
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.contract.update({ where: { id }, data: { status: to } });
      const history = await tx.contractStatusHistory.create({
        data: { contractId: id, fromStatus: contract.status, toStatus: to, reason: dto.reason, changedById: ctx.userId },
      });
      if (to === 'APPROVED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.CONTRACTS_CONTRACT_APPROVED,
          aggregateType: 'contract',
          aggregateId: id,
          payload: { number: contract.number, title: contract.title },
          idempotencyKey: `contracts.contract_approved:${id}`,
          tx,
        });
      }
      if (to === 'ACTIVE') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.CONTRACTS_CONTRACT_ACTIVATED,
          aggregateType: 'contract',
          aggregateId: id,
          payload: { number: contract.number, title: contract.title, endDate: contract.endDate },
          idempotencyKey: `contracts.contract_activated:${history.id}`,
          tx,
        });
      }
      await this.log(
        tx,
        ctx,
        'contracts.contract.transition',
        'contract',
        id,
        { before: { status: contract.status }, after: { status: to, reason: dto.reason } },
        requestId,
      );
      return updated;
    });
  }

  /* ───────────────────────── parties ───────────────────────── */

  async addParty(ctx: AuthContext, contractId: string, dto: AddContractPartyDto, requestId?: string) {
    await this.findEditableContract(ctx, contractId);
    await this.assertPartner(this.prisma, ctx, dto.partnerId);
    return this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.contractParty.updateMany({ where: { contractId, isPrimary: true }, data: { isPrimary: false } });
      }
      try {
        const party = await tx.contractParty.create({
          data: {
            organizationId: ctx.organizationId,
            contractId,
            partnerId: dto.partnerId,
            role: dto.role,
            isPrimary: dto.isPrimary ?? false,
          },
          include: { partner: { select: { id: true, legalName: true, tradeName: true, document: true } } },
        });
        if (dto.isPrimary) {
          await tx.contract.update({ where: { id: contractId }, data: { primaryPartnerId: dto.partnerId } });
        }
        await this.log(tx, ctx, 'contracts.party.add', 'contract_party', party.id, { after: { contractId, partnerId: dto.partnerId, role: dto.role } }, requestId);
        return party;
      } catch (e) {
        rethrowUnique(e, 'Partner already registered with this role in the contract');
      }
    });
  }

  async removeParty(ctx: AuthContext, contractId: string, partyId: string, requestId?: string) {
    const contract = await this.findEditableContract(ctx, contractId);
    const party = await this.prisma.contractParty.findFirst({
      where: { id: partyId, contractId, organizationId: ctx.organizationId },
    });
    if (!party) throw new NotFoundException('Party not found');
    if (contract.status === 'ACTIVE') {
      const count = await this.prisma.contractParty.count({ where: { contractId } });
      if (count <= 1) throw new BadRequestException('An active contract must keep at least one party');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.contractParty.delete({ where: { id: partyId } });
      if (party.isPrimary && contract.primaryPartnerId === party.partnerId) {
        await tx.contract.update({ where: { id: contractId }, data: { primaryPartnerId: null } });
      }
      await this.log(tx, ctx, 'contracts.party.remove', 'contract_party', partyId, { before: { partnerId: party.partnerId, role: party.role } }, requestId);
    });
    return { deleted: true };
  }

  /* ───────────────────────── obligations ───────────────────────── */

  async listObligations(ctx: AuthContext, q: ObligationListQueryDto) {
    await this.markOverdueObligations(ctx.organizationId, q.contractId);
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.ContractObligationWhereInput = {
      organizationId: ctx.organizationId,
      contract: { deletedAt: null },
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.internalOwnerUserId ? { internalOwnerUserId: q.internalOwnerUserId } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.contractObligation.count({ where }),
      this.prisma.contractObligation.findMany({
        where,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async listContractObligations(ctx: AuthContext, contractId: string) {
    await this.findContract(ctx, contractId);
    await this.markOverdueObligations(ctx.organizationId, contractId);
    return this.prisma.contractObligation.findMany({
      where: { contractId, organizationId: ctx.organizationId },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    });
  }

  private async assertDeliverable(tx: Tx | PrismaService, ctx: AuthContext, deliverableId?: string | null) {
    if (!deliverableId) return;
    const row = await tx.projectDeliverable.findFirst({
      where: { id: deliverableId, organizationId: ctx.organizationId, project: { deletedAt: null } },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('Project deliverable not found');
  }

  async createObligation(ctx: AuthContext, contractId: string, dto: CreateObligationDto, requestId?: string) {
    await this.findEditableContract(ctx, contractId);
    await this.assertDeliverable(this.prisma, ctx, dto.projectDeliverableId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractObligation.create({
        data: {
          organizationId: ctx.organizationId,
          contractId,
          description: dto.description,
          responsiblePartyRole: dto.responsiblePartyRole,
          internalOwnerUserId: dto.internalOwnerUserId,
          dueDate: toDate(dto.dueDate),
          frequency: dto.frequency,
          acceptanceCriteria: dto.acceptanceCriteria,
          projectDeliverableId: dto.projectDeliverableId,
        },
      });
      await this.log(tx, ctx, 'contracts.obligation.create', 'contract_obligation', row.id, { after: { contractId } }, requestId);
      return row;
    });
  }

  private async findObligation(ctx: AuthContext, id: string) {
    const row = await this.prisma.contractObligation.findFirst({
      where: { id, organizationId: ctx.organizationId, contract: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Obligation not found');
    return row;
  }

  async updateObligation(ctx: AuthContext, id: string, dto: UpdateObligationDto, requestId?: string) {
    const ob = await this.findObligation(ctx, id);
    if (ob.status === 'FULFILLED' || ob.status === 'WAIVED') {
      throw new BadRequestException(`Obligation is ${ob.status} and cannot be changed`);
    }
    await this.assertDeliverable(this.prisma, ctx, dto.projectDeliverableId);
    return this.prisma.$transaction(async (tx) => {
      // Moving the due date forward of an OVERDUE obligation reopens it.
      const newDue = dto.dueDate ? new Date(dto.dueDate) : undefined;
      const reopen = ob.status === 'OVERDUE' && newDue && newDue >= today() && !dto.status;
      const row = await tx.contractObligation.update({
        where: { id },
        data: {
          description: dto.description,
          responsiblePartyRole: dto.responsiblePartyRole,
          internalOwnerUserId: dto.internalOwnerUserId,
          dueDate: newDue,
          frequency: dto.frequency,
          acceptanceCriteria: dto.acceptanceCriteria,
          evidenceNotes: dto.evidenceNotes,
          projectDeliverableId: dto.projectDeliverableId,
          status: dto.status ?? (reopen ? 'PENDING' : undefined),
        },
      });
      await this.log(tx, ctx, 'contracts.obligation.update', 'contract_obligation', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async fulfillObligation(ctx: AuthContext, id: string, dto: FulfillObligationDto, requestId?: string) {
    const ob = await this.findObligation(ctx, id);
    if (ob.status === 'FULFILLED' || ob.status === 'WAIVED') {
      throw new ConflictException(`Obligation already ${ob.status}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractObligation.update({
        where: { id },
        data: { status: 'FULFILLED', fulfilledAt: new Date(), evidenceNotes: dto.evidenceNotes ?? ob.evidenceNotes },
      });
      await this.log(tx, ctx, 'contracts.obligation.fulfill', 'contract_obligation', id, { before: { status: ob.status }, after: { status: 'FULFILLED' } }, requestId);
      return row;
    });
  }

  async waiveObligation(ctx: AuthContext, id: string, dto: WaiveObligationDto, requestId?: string) {
    const ob = await this.findObligation(ctx, id);
    if (ob.status === 'FULFILLED' || ob.status === 'WAIVED') {
      throw new ConflictException(`Obligation already ${ob.status}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractObligation.update({
        where: { id },
        data: { status: 'WAIVED', evidenceNotes: `Waived: ${dto.reason}` },
      });
      await this.log(tx, ctx, 'contracts.obligation.waive', 'contract_obligation', id, { before: { status: ob.status }, after: { status: 'WAIVED', reason: dto.reason } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── documents ───────────────────────── */

  async listDocuments(ctx: AuthContext, contractId: string) {
    await this.findContract(ctx, contractId);
    return this.prisma.contractDocument.findMany({
      where: { contractId, organizationId: ctx.organizationId },
      orderBy: [{ docType: 'asc' }, { version: 'desc' }],
    });
  }

  /** References an existing StoredFile; the file itself is uploaded through the files module. */
  async addDocument(ctx: AuthContext, contractId: string, dto: CreateContractDocumentDto, requestId?: string) {
    await this.findEditableContract(ctx, contractId);
    const file = await this.prisma.storedFile.findFirst({
      where: { id: dto.storedFileId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!file) throw new BadRequestException('Stored file not found');
    return this.prisma.$transaction(async (tx) => {
      let version = dto.version;
      if (!version) {
        const last = await tx.contractDocument.aggregate({
          where: { contractId, docType: dto.docType, title: dto.title },
          _max: { version: true },
        });
        version = (last._max.version ?? 0) + 1;
      }
      const row = await tx.contractDocument.create({
        data: {
          organizationId: ctx.organizationId,
          contractId,
          storedFileId: dto.storedFileId,
          docType: dto.docType,
          title: dto.title,
          version,
          notes: dto.notes,
          uploadedById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'contracts.document.add', 'contract_document', row.id, { after: { contractId, docType: dto.docType, version } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── amendments ───────────────────────── */

  async listAmendments(ctx: AuthContext, contractId: string) {
    await this.findContract(ctx, contractId);
    return this.prisma.contractAmendment.findMany({
      where: { contractId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createAmendment(ctx: AuthContext, contractId: string, dto: CreateAmendmentDto, requestId?: string) {
    const contract = await this.findContract(ctx, contractId);
    if (!['APPROVED', 'ACTIVE', 'SUSPENDED'].includes(contract.status)) {
      throw new BadRequestException('Amendments are only allowed on APPROVED, ACTIVE or SUSPENDED contracts');
    }
    if (dto.valueDelta === undefined && !dto.newEndDate && !dto.scopeChanges) {
      throw new BadRequestException('Amendment must change value, end date or scope');
    }
    if (dto.newEndDate && contract.startDate && new Date(dto.newEndDate) < contract.startDate) {
      throw new BadRequestException('newEndDate must be on or after the contract startDate');
    }
    if (dto.documentId) {
      const doc = await this.prisma.contractDocument.findFirst({
        where: { id: dto.documentId, contractId, organizationId: ctx.organizationId },
        select: { id: true },
      });
      if (!doc) throw new BadRequestException('Document does not belong to this contract');
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, contract.companyId, 'CONTRACT_AMENDMENT', tx);
      const row = await tx.contractAmendment.create({
        data: {
          organizationId: ctx.organizationId,
          contractId,
          number,
          title: dto.title,
          amendmentType: dto.amendmentType,
          justification: dto.justification,
          valueDelta: optDec(dto.valueDelta),
          newEndDate: toDate(dto.newEndDate),
          scopeChanges: dto.scopeChanges,
          documentId: dto.documentId,
          createdById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'contracts.amendment.create', 'contract_amendment', row.id, { after: { contractId, number } }, requestId);
      return row;
    });
  }

  private async findAmendment(ctx: AuthContext, id: string) {
    const row = await this.prisma.contractAmendment.findFirst({
      where: { id, organizationId: ctx.organizationId, contract: { deletedAt: null } },
      include: { contract: true },
    });
    if (!row) throw new NotFoundException('Amendment not found');
    return row;
  }

  async submitAmendment(ctx: AuthContext, id: string, requestId?: string) {
    const am = await this.findAmendment(ctx, id);
    if (am.status !== 'DRAFT') throw new BadRequestException('Only DRAFT amendments can be submitted');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractAmendment.update({ where: { id }, data: { status: 'IN_REVIEW' } });
      await this.log(tx, ctx, 'contracts.amendment.submit', 'contract_amendment', id, { after: { status: 'IN_REVIEW' } }, requestId);
      return row;
    });
  }

  /**
   * Approval applies the amendment immediately: contract.totalValue += valueDelta,
   * contract.endDate = newEndDate and contract.version is bumped. The amendment ends as APPLIED.
   */
  async approveAmendment(ctx: AuthContext, id: string, requestId?: string) {
    const am = await this.findAmendment(ctx, id);
    if (am.status !== 'IN_REVIEW') throw new BadRequestException('Only IN_REVIEW amendments can be approved');
    const contract = am.contract;
    if (!['APPROVED', 'ACTIVE', 'SUSPENDED'].includes(contract.status)) {
      throw new BadRequestException(`Contract is ${contract.status}; amendment cannot be applied`);
    }
    const newTotal = am.valueDelta ? (contract.totalValue ?? d(0)).plus(am.valueDelta) : contract.totalValue;
    if (newTotal && newTotal.lessThan(0)) throw new BadRequestException('Amendment would make the contract value negative');
    if (am.newEndDate && contract.startDate && am.newEndDate < contract.startDate) {
      throw new BadRequestException('Amendment newEndDate is before the contract startDate');
    }
    return this.prisma.$transaction(async (tx) => {
      const updatedContract = await tx.contract.update({
        where: { id: contract.id },
        data: {
          totalValue: newTotal ?? undefined,
          endDate: am.newEndDate ?? undefined,
          version: { increment: 1 },
        },
      });
      const row = await tx.contractAmendment.update({
        where: { id },
        data: { status: 'APPLIED', approvedById: ctx.userId, approvedAt: new Date() },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CONTRACTS_AMENDMENT_APPROVED,
        aggregateType: 'contract_amendment',
        aggregateId: id,
        payload: {
          contractId: contract.id,
          number: am.number,
          valueDelta: am.valueDelta?.toString() ?? null,
          newEndDate: am.newEndDate,
          contractVersion: updatedContract.version,
        },
        idempotencyKey: `contracts.amendment_approved:${id}`,
        tx,
      });
      await this.log(
        tx,
        ctx,
        'contracts.amendment.approve',
        'contract_amendment',
        id,
        {
          before: { totalValue: contract.totalValue?.toString() ?? null, endDate: contract.endDate, version: contract.version },
          after: { totalValue: updatedContract.totalValue?.toString() ?? null, endDate: updatedContract.endDate, version: updatedContract.version },
        },
        requestId,
      );
      return { amendment: row, contract: updatedContract };
    });
  }

  async rejectAmendment(ctx: AuthContext, id: string, dto: RejectAmendmentDto, requestId?: string) {
    const am = await this.findAmendment(ctx, id);
    if (am.status !== 'IN_REVIEW') throw new BadRequestException('Only IN_REVIEW amendments can be rejected');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractAmendment.update({ where: { id }, data: { status: 'REJECTED' } });
      await this.log(tx, ctx, 'contracts.amendment.reject', 'contract_amendment', id, { after: { status: 'REJECTED', reason: dto.reason } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── payment schedules ───────────────────────── */

  async listPaymentSchedules(ctx: AuthContext, contractId: string) {
    await this.findContract(ctx, contractId);
    return this.prisma.contractPaymentSchedule.findMany({
      where: { contractId, organizationId: ctx.organizationId },
      orderBy: { sequence: 'asc' },
    });
  }

  /**
   * FINANCE RULE: payment schedules are PLANNED forecasts only. This module must NEVER create
   * Payable/Receivable records automatically; finance generates them explicitly from its own flows.
   */
  async createPaymentSchedule(ctx: AuthContext, contractId: string, dto: CreatePaymentScheduleDto, requestId?: string) {
    await this.findEditableContract(ctx, contractId);
    return this.prisma.$transaction(async (tx) => {
      let sequence = dto.sequence;
      if (!sequence) {
        const last = await tx.contractPaymentSchedule.aggregate({ where: { contractId }, _max: { sequence: true } });
        sequence = (last._max.sequence ?? 0) + 1;
      }
      try {
        const row = await tx.contractPaymentSchedule.create({
          data: {
            organizationId: ctx.organizationId,
            contractId,
            sequence,
            description: dto.description,
            dueDate: toDate(dto.dueDate),
            amount: d(dto.amount),
            direction: dto.direction,
            status: 'PLANNED',
            notes: dto.notes,
          },
        });
        await this.log(tx, ctx, 'contracts.payment_schedule.create', 'contract_payment_schedule', row.id, { after: { contractId, sequence, amount: dto.amount } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Payment schedule sequence already exists for this contract');
      }
    });
  }

  /* ───────────────────────── milestones ───────────────────────── */

  async createMilestone(ctx: AuthContext, contractId: string, dto: CreateContractMilestoneDto, requestId?: string) {
    await this.findEditableContract(ctx, contractId);
    if (dto.projectMilestoneId) {
      const pm = await this.prisma.projectMilestone.findFirst({
        where: { id: dto.projectMilestoneId, organizationId: ctx.organizationId },
        select: { id: true },
      });
      if (!pm) throw new BadRequestException('Project milestone not found');
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contractMilestone.create({
        data: {
          organizationId: ctx.organizationId,
          contractId,
          name: dto.name,
          dueDate: toDate(dto.dueDate),
          amount: optDec(dto.amount),
          projectMilestoneId: dto.projectMilestoneId,
        },
      });
      await this.log(tx, ctx, 'contracts.milestone.create', 'contract_milestone', row.id, { after: { contractId, name: dto.name } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── renewals ───────────────────────── */

  /**
   * Renewal (from ACTIVE or EXPIRED): extends endDate, records a ContractRenewal and leaves the
   * contract ACTIVE. History keeps both steps (-> RENEWED, RENEWED -> ACTIVE).
   */
  async renewContract(ctx: AuthContext, id: string, dto: RenewContractDto, requestId?: string) {
    const contract = await this.findContract(ctx, id);
    if (contract.status !== 'ACTIVE' && contract.status !== 'EXPIRED') {
      throw new BadRequestException('Only ACTIVE or EXPIRED contracts can be renewed');
    }
    if (!contract.endDate) throw new BadRequestException('Contract has no endDate to renew from');
    const newEnd = new Date(dto.newEndDate);
    if (newEnd <= contract.endDate) throw new BadRequestException('newEndDate must be after the current endDate');
    assertTransition(CONTRACT_TRANSITIONS, contract.status as ContractStatusCode, 'RENEWED', 'contract');

    return this.prisma.$transaction(async (tx) => {
      const renewal = await tx.contractRenewal.create({
        data: {
          organizationId: ctx.organizationId,
          contractId: id,
          previousEndDate: contract.endDate as Date,
          newEndDate: newEnd,
          renewedById: ctx.userId,
          notes: dto.notes,
        },
      });
      const reason = `Renewal until ${dto.newEndDate}${dto.notes ? `: ${dto.notes}` : ''}`;
      await tx.contractStatusHistory.create({
        data: { contractId: id, fromStatus: contract.status, toStatus: 'RENEWED', reason, changedById: ctx.userId },
      });
      await tx.contractStatusHistory.create({
        data: {
          contractId: id,
          fromStatus: 'RENEWED',
          toStatus: 'ACTIVE',
          reason: 'Continuation after renewal',
          changedById: ctx.userId,
        },
      });
      const updated = await tx.contract.update({ where: { id }, data: { endDate: newEnd, status: 'ACTIVE' } });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CONTRACTS_CONTRACT_RENEWED,
        aggregateType: 'contract',
        aggregateId: id,
        payload: {
          number: contract.number,
          previousEndDate: contract.endDate,
          newEndDate: newEnd,
          renewalId: renewal.id,
        },
        idempotencyKey: `contracts.contract_renewed:${renewal.id}`,
        tx,
      });
      await this.log(
        tx,
        ctx,
        'contracts.contract.renew',
        'contract',
        id,
        { before: { endDate: contract.endDate, status: contract.status }, after: { endDate: newEnd, status: 'ACTIVE' } },
        requestId,
      );
      return { contract: updated, renewal };
    });
  }

  /* ───────────────────────── project links ───────────────────────── */

  async listProjectLinks(ctx: AuthContext, contractId: string) {
    await this.findContract(ctx, contractId);
    return this.prisma.projectContractLink.findMany({
      where: { contractId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        project: { select: { id: true, number: true, name: true, status: true, percentComplete: true } },
      },
    });
  }

  async linkProject(ctx: AuthContext, contractId: string, dto: LinkProjectDto, requestId?: string) {
    await this.findContract(ctx, contractId);
    const project = await this.prisma.project.findFirst({
      where: { id: dto.projectId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw new BadRequestException('Project not found');
    return this.prisma.$transaction(async (tx) => {
      try {
        const link = await tx.projectContractLink.create({
          data: {
            organizationId: ctx.organizationId,
            contractId,
            projectId: dto.projectId,
            linkType: dto.linkType,
            notes: dto.notes,
          },
        });
        await this.log(tx, ctx, 'contracts.project_link.create', 'project_contract_link', link.id, { after: { contractId, projectId: dto.projectId } }, requestId);
        return link;
      } catch (e) {
        rethrowUnique(e, 'Project already linked to this contract');
      }
    });
  }

  async unlinkProject(ctx: AuthContext, contractId: string, linkId: string, requestId?: string) {
    await this.findContract(ctx, contractId);
    const link = await this.prisma.projectContractLink.findFirst({
      where: { id: linkId, contractId, organizationId: ctx.organizationId },
    });
    if (!link) throw new NotFoundException('Link not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.projectContractLink.delete({ where: { id: linkId } });
      await this.log(tx, ctx, 'contracts.project_link.delete', 'project_contract_link', linkId, { before: { projectId: link.projectId } }, requestId);
    });
    return { deleted: true };
  }
}
