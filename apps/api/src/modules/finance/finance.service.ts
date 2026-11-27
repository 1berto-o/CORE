import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { PayableStatus, Prisma, ReceivableStatus, SettlementKind } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { FinanceLedgerService } from '../../common/finance/finance-ledger.service';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CreateBankStatementDto,
  CreateCostCenterDto,
  CreateFinanceAccountDto,
  CreateFinanceCategoryDto,
  CreateSettlementDto,
  CreateTransferDto,
  MatchStatementDto,
  ReverseSettlementDto,
  UpdateFinanceAccountDto,
} from './dto/finance.dto';

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: FinanceLedgerService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ---- Cadastros ----
  async createAccount(ctx: AuthContext, dto: CreateFinanceAccountDto, requestId?: string) {
    const opening = d(dto.openingBalance ?? 0);
    const acc = await this.prisma.$transaction(async (tx) => {
      const created = await tx.financeAccount.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId || ctx.companyId,
          branchId: dto.branchId || ctx.branchId,
          code: dto.code,
          name: dto.name,
          type: dto.type,
          institution: dto.institution,
          openingBalance: opening,
          currentBalance: opening,
        },
      });
      if (opening.greaterThan(0)) {
        const companyId = created.companyId || ctx.companyId;
        if (!companyId) throw new BadRequestException('companyId required for opening balance movement');
        await this.ledger.post(tx, {
          organizationId: ctx.organizationId,
          companyId,
          financeAccountId: created.id,
          type: 'IN',
          amount: opening,
          direction: 'IN',
          description: 'Saldo inicial',
          actorUserId: ctx.userId,
          idempotencyKey: `fin-open:${created.id}`,
          sourceDocType: 'OPENING_BALANCE',
          sourceDocId: created.id,
        });
      }
      return created;
    });
    await this.audit.record({
      ctx, action: 'finance_account.create', resourceType: 'finance_account', resourceId: acc.id,
      changes: { after: { code: dto.code } }, requestId,
    });
    return acc;
  }

  listAccounts(ctx: AuthContext) {
    return this.prisma.financeAccount.findMany({
      where: { organizationId: ctx.organizationId, deletedAt: null },
      orderBy: { code: 'asc' },
    });
  }

  async updateAccount(ctx: AuthContext, id: string, dto: UpdateFinanceAccountDto, requestId?: string) {
    const acc = await this.prisma.financeAccount.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!acc) throw new NotFoundException('Account not found');
    if (dto.openingBalance != null && !d(dto.openingBalance).equals(acc.openingBalance)) {
      throw new BadRequestException('Opening balance cannot be changed; post an adjustment movement');
    }
    const updated = await this.prisma.financeAccount.update({
      where: { id },
      data: { name: dto.name, institution: dto.institution, status: dto.status, branchId: dto.branchId },
    });
    await this.audit.record({
      ctx, action: 'finance_account.update', resourceType: 'finance_account', resourceId: id,
      changes: { after: dto }, requestId,
    });
    return updated;
  }

  async createCategory(ctx: AuthContext, dto: CreateFinanceCategoryDto, requestId?: string) {
    const cat = await this.prisma.financeCategory.create({
      data: { organizationId: ctx.organizationId, code: dto.code, name: dto.name, kind: dto.kind },
    });
    await this.audit.record({
      ctx, action: 'finance_category.create', resourceType: 'finance_category', resourceId: cat.id,
      changes: { after: dto }, requestId,
    });
    return cat;
  }

  listCategories(ctx: AuthContext) {
    return this.prisma.financeCategory.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { code: 'asc' },
    });
  }

  async createCostCenter(ctx: AuthContext, dto: CreateCostCenterDto, requestId?: string) {
    const cc = await this.prisma.costCenter.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: dto.companyId || ctx.companyId,
        code: dto.code,
        name: dto.name,
      },
    });
    await this.audit.record({
      ctx, action: 'cost_center.create', resourceType: 'cost_center', resourceId: cc.id,
      changes: { after: dto }, requestId,
    });
    return cc;
  }

  listCostCenters(ctx: AuthContext) {
    return this.prisma.costCenter.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { code: 'asc' },
    });
  }

  // ---- Títulos ----
  async listPayables(ctx: AuthContext, query: PaginationQueryDto & { status?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.PayableWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status as PayableStatus } : {}),
      ...(query.search
        ? { OR: [{ number: { contains: query.search, mode: 'insensitive' } }, { partner: { legalName: { contains: query.search, mode: 'insensitive' } } }] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.payable.count({ where }),
      this.prisma.payable.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { dueDate: 'asc' },
        include: { partner: { select: { legalName: true, document: true } }, category: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getPayable(ctx: AuthContext, id: string) {
    const row = await this.prisma.payable.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { partner: true, history: true, allocations: { include: { settlement: true } } },
    });
    if (!row) throw new NotFoundException('Payable not found');
    return row;
  }

  async listReceivables(ctx: AuthContext, query: PaginationQueryDto & { status?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.ReceivableWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status as ReceivableStatus } : {}),
      ...(query.search
        ? { OR: [{ number: { contains: query.search, mode: 'insensitive' } }, { partner: { legalName: { contains: query.search, mode: 'insensitive' } } }] }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.receivable.count({ where }),
      this.prisma.receivable.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { dueDate: 'asc' },
        include: { partner: { select: { legalName: true, document: true } }, category: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getReceivable(ctx: AuthContext, id: string) {
    const row = await this.prisma.receivable.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { partner: true, history: true, allocations: { include: { settlement: true } } },
    });
    if (!row) throw new NotFoundException('Receivable not found');
    return row;
  }

  private isPastDue(dueDate: Date): boolean {
    const today = new Date();
    const due = new Date(dueDate);
    // Compare calendar days in UTC to avoid treating "due today" as overdue
    const dueDay = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
    const todayDay = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    return dueDay < todayDay;
  }

  private refreshPayableStatus(open: Prisma.Decimal, original: Prisma.Decimal, dueDate: Date): PayableStatus {
    if (open.lessThanOrEqualTo(0)) return 'SETTLED';
    if (open.lessThan(original)) {
      return this.isPastDue(dueDate) ? 'OVERDUE' : 'PARTIAL';
    }
    return this.isPastDue(dueDate) ? 'OVERDUE' : 'OPEN';
  }

  private refreshReceivableStatus(open: Prisma.Decimal, original: Prisma.Decimal, dueDate: Date): ReceivableStatus {
    if (open.lessThanOrEqualTo(0)) return 'SETTLED';
    if (open.lessThan(original)) {
      return this.isPastDue(dueDate) ? 'OVERDUE' : 'PARTIAL';
    }
    return this.isPastDue(dueDate) ? 'OVERDUE' : 'OPEN';
  }

  // ---- Liquidações ----
  async createSettlement(ctx: AuthContext, dto: CreateSettlementDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.financeSettlement.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) return this.getSettlement(ctx, existing.id);
    }
    const isPayment = dto.kind === 'PAYMENT' || dto.kind === 'ADVANCE_PAYMENT';
    const total = d(dto.totalAmount);
    const interest = d(dto.interestAmount ?? 0);
    const fine = d(dto.fineAmount ?? 0);
    const discount = d(dto.discountAmount ?? 0);
    const fee = d(dto.feeAmount ?? 0);

    return this.prisma.$transaction(async (tx) => {
      const acc = await tx.financeAccount.findFirst({
        where: { id: dto.financeAccountId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!acc) throw new NotFoundException('Finance account not found');

      let allocated = d(0);
      const allocRows: Array<{ payableId?: string; receivableId?: string; amount: Prisma.Decimal }> = [];
      for (const a of dto.allocations || []) {
        const amt = d(a.amount);
        if (amt.lessThanOrEqualTo(0)) throw new BadRequestException('Allocation amount invalid');
        if (isPayment) {
          if (!a.payableId) {
            if (dto.kind !== 'ADVANCE_PAYMENT') throw new BadRequestException('payableId required');
            continue;
          }
          const title = await tx.payable.findFirst({
            where: { id: a.payableId, organizationId: ctx.organizationId },
          });
          if (!title) throw new NotFoundException(`Payable ${a.payableId} not found`);
          if (['SETTLED', 'CANCELLED'].includes(title.status)) throw new ConflictException('Payable not open');
          if (amt.greaterThan(title.openAmount)) throw new ConflictException(`Allocation exceeds open amount of ${title.number}`);
          allocRows.push({ payableId: title.id, amount: amt });
        } else {
          if (!a.receivableId) {
            if (dto.kind !== 'ADVANCE_RECEIPT') throw new BadRequestException('receivableId required');
            continue;
          }
          const title = await tx.receivable.findFirst({
            where: { id: a.receivableId, organizationId: ctx.organizationId },
          });
          if (!title) throw new NotFoundException(`Receivable ${a.receivableId} not found`);
          if (['SETTLED', 'CANCELLED'].includes(title.status)) throw new ConflictException('Receivable not open');
          if (amt.greaterThan(title.openAmount)) throw new ConflictException(`Allocation exceeds open amount of ${title.number}`);
          allocRows.push({ receivableId: title.id, amount: amt });
        }
        allocated = allocated.plus(amt);
      }

      if (allocated.greaterThan(total.plus(interest).plus(fine))) {
        throw new ConflictException('Allocated amount exceeds settlement total');
      }
      const unallocated = roundMoney(total.plus(interest).plus(fine).minus(discount).minus(allocated));
      if (unallocated.lessThan(0) && dto.kind !== 'ADVANCE_PAYMENT' && dto.kind !== 'ADVANCE_RECEIPT') {
        // allow tiny negative from rounding only
        if (unallocated.abs().greaterThan(d('0.01'))) {
          throw new ConflictException('Invalid allocation vs total');
        }
      }

      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'FINANCE_SETTLEMENT', tx);
      const settlement = await tx.financeSettlement.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          number,
          kind: dto.kind as SettlementKind,
          financeAccountId: dto.financeAccountId,
          partnerId: dto.partnerId,
          postedAt: new Date(),
          totalAmount: total,
          allocatedAmount: allocated,
          unallocatedAmount: unallocated.lessThan(0) ? d(0) : unallocated,
          interestAmount: interest,
          fineAmount: fine,
          discountAmount: discount,
          feeAmount: fee,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
          allocations: {
            create: allocRows.map((r) => ({
              payableId: r.payableId,
              receivableId: r.receivableId,
              amount: r.amount,
            })),
          },
        },
        include: { allocations: true },
      });

      // Apply to titles
      for (const r of allocRows) {
        if (r.payableId) {
          const title = await tx.payable.findUnique({ where: { id: r.payableId } });
          if (!title) continue;
          const open = d(title.openAmount).minus(r.amount);
          const paid = d(title.paidAmount).plus(r.amount);
          const status = this.refreshPayableStatus(open, d(title.originalAmount), title.dueDate);
          await tx.payable.update({
            where: { id: title.id },
            data: { openAmount: open.lessThan(0) ? d(0) : open, paidAmount: paid, status },
          });
          await tx.payableHistory.create({
            data: {
              payableId: title.id,
              fromStatus: title.status,
              toStatus: status,
              reason: `settlement ${settlement.number}`,
              actorUserId: ctx.userId,
            },
          });
        }
        if (r.receivableId) {
          const title = await tx.receivable.findUnique({ where: { id: r.receivableId } });
          if (!title) continue;
          const open = d(title.openAmount).minus(r.amount);
          const received = d(title.receivedAmount).plus(r.amount);
          const status = this.refreshReceivableStatus(open, d(title.originalAmount), title.dueDate);
          await tx.receivable.update({
            where: { id: title.id },
            data: { openAmount: open.lessThan(0) ? d(0) : open, receivedAmount: received, status },
          });
          await tx.receivableHistory.create({
            data: {
              receivableId: title.id,
              fromStatus: title.status,
              toStatus: status,
              reason: `settlement ${settlement.number}`,
              actorUserId: ctx.userId,
            },
          });
        }
      }

      // Cash movement: payment OUT, receipt IN (net of fee)
      const cashAmount = roundMoney(total.plus(interest).plus(fine).minus(discount).plus(isPayment ? fee : fee.neg()));
      const moveAmount = cashAmount.abs().equals(0) ? total : cashAmount;
      await this.ledger.post(tx, {
        organizationId: ctx.organizationId,
        companyId: dto.companyId,
        financeAccountId: dto.financeAccountId,
        type: isPayment ? 'OUT' : 'IN',
        amount: moveAmount.lessThan(0) ? moveAmount.abs() : moveAmount,
        direction: isPayment ? 'OUT' : 'IN',
        settlementId: settlement.id,
        description: `${dto.kind} ${settlement.number}`,
        actorUserId: ctx.userId,
        idempotencyKey: `fin-set:${settlement.id}`,
        sourceDocType: 'FINANCE_SETTLEMENT',
        sourceDocId: settlement.id,
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: isPayment ? EVENT_TYPES.FINANCE_PAYMENT_POSTED : EVENT_TYPES.FINANCE_RECEIPT_POSTED,
        aggregateType: 'finance_settlement',
        aggregateId: settlement.id,
        payload: { number: settlement.number, kind: dto.kind, total: total.toString() },
        idempotencyKey: `finance.settlement:${settlement.id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: `finance.${dto.kind.toLowerCase()}`, resourceType: 'finance_settlement',
        resourceId: settlement.id, changes: { after: { number, allocated: allocated.toString() } }, requestId, tx,
      });
      return settlement;
    });
  }

  async getSettlement(ctx: AuthContext, id: string) {
    const s = await this.prisma.financeSettlement.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { allocations: true, movements: true, financeAccount: true },
    });
    if (!s) throw new NotFoundException('Settlement not found');
    return s;
  }

  listSettlements(ctx: AuthContext) {
    return this.prisma.financeSettlement.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { postedAt: 'desc' },
      include: { financeAccount: { select: { code: true, name: true } } },
      take: 100,
    });
  }

  async reverseSettlement(ctx: AuthContext, id: string, dto: ReverseSettlementDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const original = await tx.financeSettlement.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: { allocations: true },
      });
      if (!original) throw new NotFoundException('Settlement not found');
      if (original.kind === 'REVERSAL') throw new BadRequestException('Cannot reverse a reversal');
      const already = await tx.financeSettlement.findFirst({ where: { reversesId: id } });
      if (already) throw new ConflictException('Settlement already reversed');

      const isPayment = original.kind === 'PAYMENT' || original.kind === 'ADVANCE_PAYMENT';
      const number = await this.numbers.next(ctx.organizationId, original.companyId, 'FINANCE_SETTLEMENT', tx);
      const reversal = await tx.financeSettlement.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: original.companyId,
          number,
          kind: 'REVERSAL',
          financeAccountId: original.financeAccountId,
          partnerId: original.partnerId,
          postedAt: new Date(),
          totalAmount: original.totalAmount,
          allocatedAmount: original.allocatedAmount,
          unallocatedAmount: original.unallocatedAmount,
          notes: dto.reason,
          reversesId: original.id,
          idempotencyKey: dto.idempotencyKey || `rev:${original.id}`,
          createdById: ctx.userId,
          allocations: {
            create: original.allocations.map((a) => ({
              payableId: a.payableId,
              receivableId: a.receivableId,
              amount: a.amount,
            })),
          },
        },
      });

      for (const a of original.allocations) {
        if (a.payableId) {
          const title = await tx.payable.findUnique({ where: { id: a.payableId } });
          if (!title) continue;
          const open = d(title.openAmount).plus(a.amount);
          const paid = d(title.paidAmount).minus(a.amount);
          const status = this.refreshPayableStatus(open, d(title.originalAmount), title.dueDate);
          await tx.payable.update({
            where: { id: title.id },
            data: { openAmount: open, paidAmount: paid.lessThan(0) ? d(0) : paid, status },
          });
        }
        if (a.receivableId) {
          const title = await tx.receivable.findUnique({ where: { id: a.receivableId } });
          if (!title) continue;
          const open = d(title.openAmount).plus(a.amount);
          const received = d(title.receivedAmount).minus(a.amount);
          const status = this.refreshReceivableStatus(open, d(title.originalAmount), title.dueDate);
          await tx.receivable.update({
            where: { id: title.id },
            data: { openAmount: open, receivedAmount: received.lessThan(0) ? d(0) : received, status },
          });
        }
      }

      await this.ledger.post(tx, {
        organizationId: ctx.organizationId,
        companyId: original.companyId,
        financeAccountId: original.financeAccountId,
        type: 'REVERSAL',
        amount: original.totalAmount,
        direction: isPayment ? 'IN' : 'OUT',
        settlementId: reversal.id,
        description: `Estorno ${original.number}: ${dto.reason}`,
        actorUserId: ctx.userId,
        idempotencyKey: `fin-rev:${original.id}`,
        sourceDocType: 'FINANCE_SETTLEMENT',
        sourceDocId: reversal.id,
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FINANCE_REVERSAL_POSTED,
        aggregateType: 'finance_settlement',
        aggregateId: reversal.id,
        payload: { reversesId: original.id, reason: dto.reason },
        idempotencyKey: `finance.reversal:${original.id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'finance.reversal', resourceType: 'finance_settlement', resourceId: reversal.id,
        changes: { after: { reversesId: original.id, reason: dto.reason } }, requestId, tx,
      });
      return reversal;
    });
  }

  // ---- Transferências ----
  async transfer(ctx: AuthContext, dto: CreateTransferDto, requestId?: string) {
    if (dto.fromAccountId === dto.toAccountId) throw new BadRequestException('Accounts must differ');
    if (dto.idempotencyKey) {
      const existing = await this.prisma.financeTransfer.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) return existing;
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.numbers.next(ctx.organizationId, dto.companyId, 'FINANCE_TRANSFER', tx);
      const transfer = await tx.financeTransfer.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId,
          number,
          fromAccountId: dto.fromAccountId,
          toAccountId: dto.toAccountId,
          amount: d(dto.amount),
          postedAt: new Date(),
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          createdById: ctx.userId,
        },
      });
      await this.ledger.post(tx, {
        organizationId: ctx.organizationId,
        companyId: dto.companyId,
        financeAccountId: dto.fromAccountId,
        type: 'TRANSFER_OUT',
        amount: dto.amount,
        direction: 'OUT',
        transferId: transfer.id,
        description: `Transferência ${number}`,
        actorUserId: ctx.userId,
        idempotencyKey: `fin-tr-out:${transfer.id}`,
      });
      await this.ledger.post(tx, {
        organizationId: ctx.organizationId,
        companyId: dto.companyId,
        financeAccountId: dto.toAccountId,
        type: 'TRANSFER_IN',
        amount: dto.amount,
        direction: 'IN',
        transferId: transfer.id,
        description: `Transferência ${number}`,
        actorUserId: ctx.userId,
        idempotencyKey: `fin-tr-in:${transfer.id}`,
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.FINANCE_TRANSFER_POSTED,
        aggregateType: 'finance_transfer',
        aggregateId: transfer.id,
        payload: { number, amount: String(dto.amount) },
        idempotencyKey: `finance.transfer:${transfer.id}`,
        tx,
      });
      await this.audit.record({
        ctx, action: 'finance.transfer', resourceType: 'finance_transfer', resourceId: transfer.id,
        changes: { after: { number } }, requestId, tx,
      });
      return transfer;
    });
  }

  listTransfers(ctx: AuthContext) {
    return this.prisma.financeTransfer.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { postedAt: 'desc' },
      include: {
        fromAccount: { select: { code: true, name: true } },
        toAccount: { select: { code: true, name: true } },
      },
      take: 100,
    });
  }

  listMovements(ctx: AuthContext, query: PaginationQueryDto & { accountId?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.FinanceMovementWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.accountId ? { financeAccountId: query.accountId } : {}),
    };
    return this.prisma.$transaction([
      this.prisma.financeMovement.count({ where }),
      this.prisma.financeMovement.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { postedAt: 'desc' },
        include: { financeAccount: { select: { code: true, name: true } } },
      }),
    ]).then(([total, data]) => ({ data, meta: buildPagination(page, pageSize, total) }));
  }

  // ---- Conciliação ----
  async createStatementLine(ctx: AuthContext, dto: CreateBankStatementDto, requestId?: string) {
    const line = await this.prisma.bankStatementLine.create({
      data: {
        organizationId: ctx.organizationId,
        financeAccountId: dto.financeAccountId,
        postedAt: new Date(dto.postedAt),
        amount: d(dto.amount),
        description: dto.description,
        externalRef: dto.externalRef,
      },
    });
    await this.audit.record({
      ctx, action: 'bank_statement.create', resourceType: 'bank_statement_line', resourceId: line.id,
      changes: { after: dto }, requestId,
    });
    return line;
  }

  listStatementLines(ctx: AuthContext) {
    return this.prisma.bankStatementLine.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { postedAt: 'desc' },
      include: { matches: true },
      take: 100,
    });
  }

  async matchStatement(ctx: AuthContext, lineId: string, dto: MatchStatementDto, requestId?: string) {
    const line = await this.prisma.bankStatementLine.findFirst({
      where: { id: lineId, organizationId: ctx.organizationId },
    });
    if (!line) throw new NotFoundException('Statement line not found');
    const movement = await this.prisma.financeMovement.findFirst({
      where: { id: dto.financeMovementId, organizationId: ctx.organizationId },
    });
    if (!movement) throw new NotFoundException('Movement not found');
    const match = await this.prisma.$transaction(async (tx) => {
      const m = await tx.bankStatementMatch.create({
        data: {
          bankStatementLineId: lineId,
          financeMovementId: dto.financeMovementId,
          amount: d(dto.amount),
        },
      });
      await tx.bankStatementLine.update({
        where: { id: lineId },
        data: { status: 'MATCHED' },
      });
      return m;
    });
    await this.audit.record({
      ctx, action: 'finance.reconcile', resourceType: 'bank_statement_line', resourceId: lineId,
      changes: { after: dto }, requestId,
    });
    return match;
  }

  // ---- Dashboard / reports ----
  async dashboard(ctx: AuthContext) {
    const org = ctx.organizationId;
    const now = new Date();
    const [recvOpen, payOpen, accounts, overdueRecv, overduePay, settlementsIn, settlementsOut] =
      await Promise.all([
        this.prisma.receivable.aggregate({
          where: { organizationId: org, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } },
          _sum: { openAmount: true },
        }),
        this.prisma.payable.aggregate({
          where: { organizationId: org, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } },
          _sum: { openAmount: true },
        }),
        this.prisma.financeAccount.aggregate({
          where: { organizationId: org, deletedAt: null, status: 'ACTIVE' },
          _sum: { currentBalance: true },
        }),
        this.prisma.receivable.aggregate({
          where: { organizationId: org, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: now } },
          _sum: { openAmount: true },
          _count: true,
        }),
        this.prisma.payable.aggregate({
          where: { organizationId: org, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: now } },
          _sum: { openAmount: true },
          _count: true,
        }),
        this.prisma.financeSettlement.aggregate({
          where: { organizationId: org, kind: { in: ['RECEIPT', 'ADVANCE_RECEIPT'] } },
          _sum: { totalAmount: true },
        }),
        this.prisma.financeSettlement.aggregate({
          where: { organizationId: org, kind: { in: ['PAYMENT', 'ADVANCE_PAYMENT'] } },
          _sum: { totalAmount: true },
        }),
      ]);

    const toReceive = d(recvOpen._sum.openAmount ?? 0);
    const toPay = d(payOpen._sum.openAmount ?? 0);
    const balance = d(accounts._sum.currentBalance ?? 0);

    return {
      totalReceivable: toReceive.toString(),
      totalPayable: toPay.toString(),
      cashBalance: balance.toString(),
      overdueReceivable: d(overdueRecv._sum.openAmount ?? 0).toString(),
      overdueReceivableCount: overdueRecv._count,
      overduePayable: d(overduePay._sum.openAmount ?? 0).toString(),
      overduePayableCount: overduePay._count,
      receiptsPosted: d(settlementsIn._sum.totalAmount ?? 0).toString(),
      paymentsPosted: d(settlementsOut._sum.totalAmount ?? 0).toString(),
      projectedCash: balance.plus(toReceive).minus(toPay).toString(),
    };
  }

  async aging(ctx: AuthContext, kind: 'receivable' | 'payable') {
    const now = new Date();
    const buckets = [
      { label: '0-30', min: 0, max: 30 },
      { label: '31-60', min: 31, max: 60 },
      { label: '61-90', min: 61, max: 90 },
      { label: '90+', min: 91, max: 99999 },
    ];
    const result = [];
    for (const b of buckets) {
      const from = new Date(now);
      from.setUTCDate(from.getUTCDate() - b.max);
      const to = new Date(now);
      to.setUTCDate(to.getUTCDate() - b.min);
      if (kind === 'receivable') {
        const agg = await this.prisma.receivable.aggregate({
          where: {
            organizationId: ctx.organizationId,
            status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] },
            dueDate: { gte: from, lte: to },
          },
          _sum: { openAmount: true },
          _count: true,
        });
        result.push({ bucket: b.label, count: agg._count, amount: d(agg._sum.openAmount ?? 0).toString() });
      } else {
        const agg = await this.prisma.payable.aggregate({
          where: {
            organizationId: ctx.organizationId,
            status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] },
            dueDate: { gte: from, lte: to },
          },
          _sum: { openAmount: true },
          _count: true,
        });
        result.push({ bucket: b.label, count: agg._count, amount: d(agg._sum.openAmount ?? 0).toString() });
      }
    }
    return result;
  }
}
