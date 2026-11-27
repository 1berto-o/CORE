import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma, StockMovementType } from '@prisma/client';
import { d } from '../commercial/money';
import { PrismaService } from '../../prisma/prisma.service';

export type Tx = Prisma.TransactionClient;

export type BalanceDelta = {
  onHand?: Prisma.Decimal | number | string;
  reserved?: Prisma.Decimal | number | string;
  blocked?: Prisma.Decimal | number | string;
  unitCost?: Prisma.Decimal | number | string | null;
};

@Injectable()
export class StockLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  available(onHand: Prisma.Decimal, reserved: Prisma.Decimal, blocked: Prisma.Decimal) {
    return onHand.minus(reserved).minus(blocked);
  }

  private async lockBalance(
    tx: Tx,
    keys: {
      organizationId: string;
      companyId: string;
      warehouseId: string;
      locationId: string;
      catalogItemId: string;
    },
  ) {
    await tx.$executeRaw`
      INSERT INTO stock_balances (
        id, organization_id, company_id, warehouse_id, location_id, catalog_item_id,
        on_hand, reserved, blocked, avg_unit_cost, version, updated_at
      ) VALUES (
        gen_random_uuid(), ${keys.organizationId}::uuid, ${keys.companyId}::uuid,
        ${keys.warehouseId}::uuid, ${keys.locationId}::uuid, ${keys.catalogItemId}::uuid,
        0, 0, 0, 0, 1, NOW()
      )
      ON CONFLICT (warehouse_id, location_id, catalog_item_id) DO NOTHING
    `;
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        on_hand: Prisma.Decimal;
        reserved: Prisma.Decimal;
        blocked: Prisma.Decimal;
        avg_unit_cost: Prisma.Decimal;
        version: number;
      }>
    >`
      SELECT id, on_hand, reserved, blocked, avg_unit_cost, version
      FROM stock_balances
      WHERE warehouse_id = ${keys.warehouseId}::uuid
        AND location_id = ${keys.locationId}::uuid
        AND catalog_item_id = ${keys.catalogItemId}::uuid
      FOR UPDATE
    `;
    if (!rows[0]) throw new ConflictException('Unable to lock stock balance');
    return {
      id: rows[0].id,
      onHand: d(rows[0].on_hand),
      reserved: d(rows[0].reserved),
      blocked: d(rows[0].blocked),
      avgUnitCost: d(rows[0].avg_unit_cost),
      version: rows[0].version,
    };
  }

  async applyMovement(
    tx: Tx,
    params: {
      organizationId: string;
      companyId: string;
      warehouseId: string;
      locationId: string;
      catalogItemId: string;
      type: StockMovementType;
      quantity: Prisma.Decimal | number | string;
      unitCost?: Prisma.Decimal | number | string | null;
      sourceDocType?: string;
      sourceDocId?: string;
      reason?: string;
      actorUserId?: string;
      idempotencyKey?: string;
      /** When true, receipt uses moving average. */
      applyMovingAverage?: boolean;
      delta: BalanceDelta;
    },
  ) {
    if (params.idempotencyKey) {
      const existing = await tx.stockMovement.findUnique({ where: { idempotencyKey: params.idempotencyKey } });
      if (existing) return existing;
    }

    const qty = d(params.quantity);
    if (qty.lessThanOrEqualTo(0)) throw new BadRequestException('Quantity must be positive');

    const bal = await this.lockBalance(tx, params);
    const dOn = d(params.delta.onHand ?? 0);
    const dRes = d(params.delta.reserved ?? 0);
    const dBlk = d(params.delta.blocked ?? 0);

    const nextOn = bal.onHand.plus(dOn);
    const nextRes = bal.reserved.plus(dRes);
    const nextBlk = bal.blocked.plus(dBlk);
    let nextAvg = bal.avgUnitCost;

    if (nextOn.lessThan(0) || nextRes.lessThan(0) || nextBlk.lessThan(0)) {
      throw new ConflictException('Stock quantity would become negative');
    }
    if (this.available(nextOn, nextRes, nextBlk).lessThan(0)) {
      throw new ConflictException('Insufficient available stock');
    }

    if (params.applyMovingAverage && dOn.greaterThan(0) && params.unitCost != null) {
      const cost = d(params.unitCost);
      const totalValue = bal.onHand.mul(bal.avgUnitCost).plus(dOn.mul(cost));
      nextAvg = nextOn.equals(0) ? d(0) : totalValue.div(nextOn);
      await tx.catalogItem.update({
        where: { id: params.catalogItemId },
        data: { avgUnitCost: nextAvg, costPrice: nextAvg },
      });
    }

    await tx.stockBalance.update({
      where: { id: bal.id },
      data: {
        onHand: nextOn,
        reserved: nextRes,
        blocked: nextBlk,
        avgUnitCost: nextAvg,
        version: { increment: 1 },
      },
    });

    return tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        companyId: params.companyId,
        warehouseId: params.warehouseId,
        locationId: params.locationId,
        catalogItemId: params.catalogItemId,
        type: params.type,
        quantity: qty,
        unitCost: params.unitCost != null ? d(params.unitCost) : null,
        resultingOnHand: nextOn,
        resultingReserved: nextRes,
        resultingBlocked: nextBlk,
        sourceDocType: params.sourceDocType,
        sourceDocId: params.sourceDocId,
        reason: params.reason,
        actorUserId: params.actorUserId,
        idempotencyKey: params.idempotencyKey,
      },
    });
  }

  async defaultStorageLocation(tx: Tx, warehouseId: string) {
    const loc = await tx.warehouseLocation.findFirst({
      where: { warehouseId, status: 'ACTIVE', kind: 'STORAGE' },
      orderBy: { code: 'asc' },
    });
    if (!loc) {
      throw new BadRequestException('Warehouse has no active STORAGE location');
    }
    return loc;
  }

  async resolveDefaultWarehouse(
    tx: Tx,
    organizationId: string,
    companyId: string,
    branchId?: string | null,
  ) {
    const wh =
      (branchId
        ? await tx.warehouse.findFirst({
            where: { organizationId, companyId, branchId, status: 'ACTIVE', deletedAt: null },
            orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
          })
        : null) ||
      (await tx.warehouse.findFirst({
        where: { organizationId, companyId, status: 'ACTIVE', deletedAt: null },
        orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
      }));
    if (!wh) throw new BadRequestException('No active warehouse configured for company');
    return wh;
  }
}
