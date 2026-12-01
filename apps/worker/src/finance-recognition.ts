import { EVENT_TYPES } from '@core/contracts';
import { Prisma, PrismaClient } from '@prisma/client';

type ScheduleRow = { sequence: number; daysOffset: number; percent: string | number };

const d = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);
const roundMoney = (v: Prisma.Decimal) => v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

function splitInstallments(total: Prisma.Decimal, schedule: ScheduleRow[]): Prisma.Decimal[] {
  if (!schedule.length) return [roundMoney(total)];
  const sorted = [...schedule].sort((a, b) => a.sequence - b.sequence);
  const amounts: Prisma.Decimal[] = [];
  let allocated = d(0);
  for (let i = 0; i < sorted.length; i++) {
    if (i === sorted.length - 1) {
      amounts.push(roundMoney(total.minus(allocated)));
    } else {
      const part = roundMoney(total.mul(d(sorted[i].percent)).div(100));
      amounts.push(part);
      allocated = allocated.plus(part);
    }
  }
  return amounts;
}

function dueDatesFromSchedule(base: Date, schedule: ScheduleRow[]): Date[] {
  const sorted = [...schedule].sort((a, b) => a.sequence - b.sequence);
  if (!sorted.length) return [base];
  return sorted.map((s) => {
    const dt = new Date(base);
    dt.setUTCDate(dt.getUTCDate() + (s.daysOffset || 0));
    return dt;
  });
}

function defaultSchedule(installments = 1, intervalDays = 0, firstDueDays = 0): ScheduleRow[] {
  if (installments <= 1) return [{ sequence: 1, daysOffset: firstDueDays, percent: 100 }];
  const pct = Math.floor(10000 / installments) / 100;
  const rows: ScheduleRow[] = [];
  let sum = 0;
  for (let i = 0; i < installments; i++) {
    const percent = i === installments - 1 ? roundMoney(d(100).minus(sum)).toNumber() : pct;
    sum = roundMoney(d(sum).plus(percent)).toNumber();
    rows.push({ sequence: i + 1, daysOffset: firstDueDays + i * intervalDays, percent });
  }
  return rows;
}

function scheduleFromSnapshot(snapshot: unknown): ScheduleRow[] {
  const s = (snapshot || {}) as {
    schedule?: ScheduleRow[];
    installments?: number;
    intervalDays?: number;
    firstDueDays?: number;
  };
  if (Array.isArray(s.schedule) && s.schedule.length) {
    return s.schedule.map((r, i) => ({
      sequence: r.sequence ?? i + 1,
      daysOffset: r.daysOffset ?? 0,
      percent: r.percent,
    }));
  }
  return defaultSchedule(s.installments ?? 1, s.intervalDays ?? 0, s.firstDueDays ?? 0);
}

async function nextNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  companyId: string,
  docType: 'PAYABLE' | 'RECEIVABLE',
): Promise<string> {
  const prefix = docType === 'PAYABLE' ? 'CP' : 'CR';
  await tx.documentSequence.upsert({
    where: { organizationId_companyId_docType: { organizationId, companyId, docType } },
    create: { organizationId, companyId, docType, prefix, nextNumber: 1 },
    update: {},
  });
  const rows = await tx.$queryRaw<Array<{ next_number: number; prefix: string }>>`
    UPDATE document_sequences
    SET next_number = next_number + 1, updated_at = NOW()
    WHERE organization_id = ${organizationId}::uuid
      AND company_id = ${companyId}::uuid
      AND doc_type = ${docType}
    RETURNING next_number - 1 AS next_number, prefix
  `;
  return `${rows[0].prefix}-${String(rows[0].next_number).padStart(6, '0')}`;
}

async function markProcessed(
  tx: Prisma.TransactionClient,
  key: string,
  eventType: string,
  aggregateType: string,
  aggregateId: string,
  organizationId: string | null,
  result: Record<string, unknown>,
) {
  try {
    await tx.processedEvent.create({
      data: {
        organizationId,
        eventType,
        aggregateType,
        aggregateId,
        idempotencyKey: key,
        result: result as Prisma.InputJsonValue,
      },
    });
    return true;
  } catch (err: unknown) {
    if (typeof err === 'object' && err && 'code' in err && (err as { code: string }).code === 'P2002') {
      return false;
    }
    throw err;
  }
}

async function enqueueOutbox(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
  },
) {
  try {
    await tx.outboxEvent.create({
      data: {
        organizationId: params.organizationId,
        eventType: params.eventType,
        aggregateType: params.aggregateType,
        aggregateId: params.aggregateId,
        payload: params.payload as Prisma.InputJsonValue,
        idempotencyKey: params.idempotencyKey,
      },
    });
  } catch (err: unknown) {
    if (typeof err === 'object' && err && 'code' in err && (err as { code: string }).code === 'P2002') {
      return;
    }
    throw err;
  }
}

export async function recognizePayableFromGoodsReceipt(prisma: PrismaClient, goodsReceiptId: string) {
  return prisma.$transaction(async (tx) => {
    const processKey = `finance.payable_recognized:GOODS_RECEIPT:${goodsReceiptId}`;
    const claimed = await markProcessed(
      tx,
      processKey,
      EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
      'goods_receipt',
      goodsReceiptId,
      null,
      {},
    );
    if (!claimed) return { skipped: true };

    const receipt = await tx.goodsReceipt.findFirst({
      where: { id: goodsReceiptId, status: 'CONFIRMED' },
      include: { items: true, purchaseOrder: { include: { items: true } } },
    });
    if (!receipt) return { skipped: true, reason: 'receipt_not_found' };

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { organizationId: receipt.organizationId },
    });

    let recognized = d(0);
    for (const line of receipt.items) {
      const accepted = d(line.quantityReceived);
      if (accepted.lessThanOrEqualTo(0)) continue;
      recognized = recognized.plus(roundMoney(accepted.mul(line.unitCost)));
    }
    if (recognized.lessThanOrEqualTo(0)) return { skipped: true, reason: 'zero_amount' };

    const schedule = scheduleFromSnapshot(receipt.purchaseOrder.paymentSnapshot);
    const amounts = splitInstallments(recognized, schedule);
    const dues = dueDatesFromSchedule(receipt.confirmedAt || new Date(), schedule);
    const issue = receipt.confirmedAt || new Date();
    const createdIds: string[] = [];

    for (let i = 0; i < amounts.length; i++) {
      const recognitionKey = `AP:GR:${goodsReceiptId}:inst:${i + 1}`;
      const existing = await tx.payable.findUnique({ where: { recognitionKey } });
      if (existing) {
        createdIds.push(existing.id);
        continue;
      }
      const number = await nextNumber(tx, receipt.organizationId, receipt.companyId, 'PAYABLE');
      const payable = await tx.payable.create({
        data: {
          organizationId: receipt.organizationId,
          companyId: receipt.companyId,
          branchId: receipt.purchaseOrder.branchId,
          partnerId: receipt.purchaseOrder.partnerId,
          number: amounts.length > 1 ? `${number}-${i + 1}` : number,
          installment: i + 1,
          installmentCount: amounts.length,
          status: 'OPEN',
          issueDate: issue,
          competenceDate: issue,
          dueDate: dues[i] || issue,
          originalAmount: amounts[i],
          openAmount: amounts[i],
          sourceDocType: 'GOODS_RECEIPT',
          sourceDocId: receipt.id,
          purchaseOrderId: receipt.purchaseOrderId,
          goodsReceiptId: receipt.id,
          recognitionKey,
          notes: `Reconhecimento RM ${receipt.number} / PC ${receipt.purchaseOrder.number}`,
          history: { create: { toStatus: 'OPEN', reason: 'recognized from goods receipt' } },
        },
      });
      createdIds.push(payable.id);
    }

    await enqueueOutbox(tx, {
      organizationId: receipt.organizationId,
      eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
      aggregateType: 'goods_receipt',
      aggregateId: receipt.id,
      payload: { payableIds: createdIds, amount: recognized.toString() },
      idempotencyKey: `outbox:${processKey}`,
    });

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { result: { payableIds: createdIds, amount: recognized.toString() } },
    });

    return { skipped: false, payableIds: createdIds, amount: recognized.toString() };
  });
}

export async function recognizeReceivableFromShipment(prisma: PrismaClient, shipmentId: string) {
  return prisma.$transaction(async (tx) => {
    const processKey = `finance.receivable_recognized:SHIPMENT:${shipmentId}`;
    const claimed = await markProcessed(
      tx,
      processKey,
      EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED,
      'shipment',
      shipmentId,
      null,
      {},
    );
    if (!claimed) return { skipped: true };

    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, status: 'CONFIRMED' },
      include: { items: true, salesOrder: { include: { items: true } } },
    });
    if (!shipment) return { skipped: true, reason: 'shipment_not_found' };

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { organizationId: shipment.organizationId },
    });

    let recognized = d(0);
    for (const line of shipment.items) {
      const soi = shipment.salesOrder.items.find((i) => i.catalogItemId === line.catalogItemId);
      if (!soi) continue;
      const unitNet = d(soi.quantity).equals(0) ? d(0) : roundMoney(d(soi.lineTotal).div(soi.quantity));
      recognized = recognized.plus(roundMoney(d(line.quantity).mul(unitNet)));
    }
    if (recognized.lessThanOrEqualTo(0)) return { skipped: true, reason: 'zero_amount' };

    const schedule = scheduleFromSnapshot(shipment.salesOrder.paymentSnapshot);
    const amounts = splitInstallments(recognized, schedule);
    const dues = dueDatesFromSchedule(shipment.confirmedAt || new Date(), schedule);
    const issue = shipment.confirmedAt || new Date();
    const createdIds: string[] = [];

    for (let i = 0; i < amounts.length; i++) {
      const recognitionKey = `AR:SH:${shipmentId}:inst:${i + 1}`;
      const existing = await tx.receivable.findUnique({ where: { recognitionKey } });
      if (existing) {
        createdIds.push(existing.id);
        continue;
      }
      const number = await nextNumber(tx, shipment.organizationId, shipment.companyId, 'RECEIVABLE');
      const receivable = await tx.receivable.create({
        data: {
          organizationId: shipment.organizationId,
          companyId: shipment.companyId,
          branchId: shipment.salesOrder.branchId,
          partnerId: shipment.salesOrder.partnerId,
          number: amounts.length > 1 ? `${number}-${i + 1}` : number,
          installment: i + 1,
          installmentCount: amounts.length,
          status: 'OPEN',
          issueDate: issue,
          competenceDate: issue,
          dueDate: dues[i] || issue,
          originalAmount: amounts[i],
          openAmount: amounts[i],
          sourceDocType: 'SHIPMENT',
          sourceDocId: shipment.id,
          salesOrderId: shipment.salesOrderId,
          shipmentId: shipment.id,
          recognitionKey,
          notes: `Reconhecimento EXP ${shipment.number} / PV ${shipment.salesOrder.number}`,
          history: { create: { toStatus: 'OPEN', reason: 'recognized from shipment' } },
        },
      });
      createdIds.push(receivable.id);
    }

    await enqueueOutbox(tx, {
      organizationId: shipment.organizationId,
      eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED,
      aggregateType: 'shipment',
      aggregateId: shipment.id,
      payload: { receivableIds: createdIds, amount: recognized.toString() },
      idempotencyKey: `outbox:${processKey}`,
    });

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { result: { receivableIds: createdIds, amount: recognized.toString() } },
    });

    return { skipped: false, receivableIds: createdIds, amount: recognized.toString() };
  });
}

export async function recognizePayableFromFreightLoad(prisma: PrismaClient, loadId: string) {
  return prisma.$transaction(async (tx) => {
    const processKey = `finance.payable_recognized:LOGISTICS_LOAD:${loadId}`;
    const claimed = await markProcessed(
      tx,
      processKey,
      EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
      'logistics_load',
      loadId,
      null,
      {},
    );
    if (!claimed) return { skipped: true };

    const load = await tx.logisticsLoad.findFirst({
      where: { id: loadId, status: 'DELIVERED' },
      include: { carrier: true },
    });
    if (!load) return { skipped: true, reason: 'load_not_found' };
    if (!load.carrierId || !load.carrier) return { skipped: true, reason: 'carrier_missing' };

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { organizationId: load.organizationId },
    });

    const amount = roundMoney(d(load.freightActual).gt(0) ? d(load.freightActual) : d(load.freightContracted));
    if (amount.lessThanOrEqualTo(0)) return { skipped: true, reason: 'zero_amount' };

    const recognitionKey = `AP:LOAD:${loadId}:inst:1`;
    const existing = await tx.payable.findUnique({ where: { recognitionKey } });
    if (existing) {
      await tx.processedEvent.update({
        where: { idempotencyKey: processKey },
        data: { result: { payableIds: [existing.id], amount: String(existing.originalAmount), skipped: true } },
      });
      return { skipped: true, payableIds: [existing.id] };
    }

    const issue = load.completedAt || new Date();
    const number = await nextNumber(tx, load.organizationId, load.companyId, 'PAYABLE');
    const payable = await tx.payable.create({
      data: {
        organizationId: load.organizationId,
        companyId: load.companyId,
        branchId: load.branchId,
        partnerId: load.carrier.partnerId,
        number,
        installment: 1,
        installmentCount: 1,
        status: 'OPEN',
        issueDate: issue,
        competenceDate: issue,
        dueDate: issue,
        originalAmount: amount,
        openAmount: amount,
        sourceDocType: 'LOGISTICS_LOAD',
        sourceDocId: load.id,
        recognitionKey,
        notes: `Frete carga ${load.number}`,
        history: { create: { toStatus: 'OPEN', reason: 'recognized from logistics freight' } },
      },
    });

    await enqueueOutbox(tx, {
      organizationId: load.organizationId,
      eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
      aggregateType: 'logistics_load',
      aggregateId: load.id,
      payload: { payableIds: [payable.id], amount: amount.toString() },
      idempotencyKey: `outbox:${processKey}`,
    });

    await tx.processedEvent.update({
      where: { idempotencyKey: processKey },
      data: { result: { payableIds: [payable.id], amount: amount.toString() } },
    });

    return { skipped: false, payableIds: [payable.id], amount: amount.toString() };
  });
}
