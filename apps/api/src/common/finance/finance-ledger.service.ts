import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { FinanceMovementType, Prisma } from '@prisma/client';
import { d } from '../commercial/money';
import { PrismaService } from '../../prisma/prisma.service';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class FinanceLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  private async lockAccount(tx: Tx, accountId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string; current_balance: Prisma.Decimal; organization_id: string; company_id: string | null }>>`
      SELECT id, current_balance, organization_id, company_id
      FROM finance_accounts
      WHERE id = ${accountId}::uuid AND deleted_at IS NULL
      FOR UPDATE
    `;
    if (!rows[0]) throw NotFoundish('Finance account not found');
    return {
      id: rows[0].id,
      balance: d(rows[0].current_balance),
      organizationId: rows[0].organization_id,
      companyId: rows[0].company_id,
    };
  }

  async post(
    tx: Tx,
    params: {
      organizationId: string;
      companyId: string;
      financeAccountId: string;
      type: FinanceMovementType;
      amount: Prisma.Decimal | number | string;
      postedAt?: Date;
      sourceDocType?: string;
      sourceDocId?: string;
      settlementId?: string;
      transferId?: string;
      description?: string;
      actorUserId?: string;
      idempotencyKey?: string;
      /** Sign: positive amount always; direction from type */
      direction: 'IN' | 'OUT';
    },
  ) {
    if (params.idempotencyKey) {
      const existing = await tx.financeMovement.findUnique({ where: { idempotencyKey: params.idempotencyKey } });
      if (existing) return existing;
    }
    const amount = d(params.amount);
    if (amount.lessThanOrEqualTo(0)) throw new BadRequestException('Amount must be positive');

    const acc = await this.lockAccount(tx, params.financeAccountId);
    if (acc.organizationId !== params.organizationId) throw new ConflictException('Account org mismatch');

    const delta = params.direction === 'IN' ? amount : amount.neg();
    const next = acc.balance.plus(delta);
    if (next.lessThan(0)) throw new ConflictException('Insufficient finance account balance');

    await tx.financeAccount.update({
      where: { id: acc.id },
      data: { currentBalance: next },
    });

    return tx.financeMovement.create({
      data: {
        organizationId: params.organizationId,
        companyId: params.companyId,
        financeAccountId: params.financeAccountId,
        type: params.type,
        amount,
        resultingBalance: next,
        postedAt: params.postedAt ?? new Date(),
        sourceDocType: params.sourceDocType,
        sourceDocId: params.sourceDocId,
        settlementId: params.settlementId,
        transferId: params.transferId,
        description: params.description,
        actorUserId: params.actorUserId,
        idempotencyKey: params.idempotencyKey,
      },
    });
  }
}

function NotFoundish(msg: string) {
  return new BadRequestException(msg);
}
