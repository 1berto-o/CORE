import { Injectable, Logger } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import { Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, roundMoney } from '../../common/commercial/money';
import { defaultSchedule, dueDatesFromSchedule, splitInstallments, ScheduleRow } from '../../common/finance/installments';
import { PrismaService } from '../../prisma/prisma.service';
import { OutboxService } from '../outbox/outbox.service';

/**
 * Recognition policies (ADR 011/012):
 * - AP: on purchasing.purchase_order_received / goods receipt confirmed amount
 * - AR: on fulfillment.shipment_confirmed (operational recognition; fiscal later)
 */
@Injectable()
export class FinanceRecognitionService {
  private readonly logger = new Logger(FinanceRecognitionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly outbox: OutboxService,
  ) {}

  private async markProcessed(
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

  private scheduleFromSnapshot(snapshot: unknown): ScheduleRow[] {
    const s = (snapshot || {}) as { schedule?: ScheduleRow[]; installments?: number; intervalDays?: number; firstDueDays?: number };
    if (Array.isArray(s.schedule) && s.schedule.length) {
      return s.schedule.map((r, i) => ({
        sequence: r.sequence ?? i + 1,
        daysOffset: r.daysOffset ?? 0,
        percent: r.percent,
      }));
    }
    return defaultSchedule(s.installments ?? 1, s.intervalDays ?? 0, s.firstDueDays ?? 0);
  }

  /** Recognize AP proportional to confirmed goods receipt (products only). */
  async recognizePayableFromGoodsReceipt(goodsReceiptId: string) {
    return this.prisma.$transaction(async (tx) => {
      const processKey = `finance.payable_recognized:GOODS_RECEIPT:${goodsReceiptId}`;
      const claimed = await this.markProcessed(
        tx, processKey, EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, 'goods_receipt', goodsReceiptId, null, {},
      );
      if (!claimed) {
        this.logger.debug(`Skip duplicate AP recognition ${goodsReceiptId}`);
        return { skipped: true };
      }

      const receipt = await tx.goodsReceipt.findFirst({
        where: { id: goodsReceiptId, status: 'CONFIRMED' },
        include: {
          items: true,
          purchaseOrder: { include: { items: true, partner: true } },
        },
      });
      if (!receipt) return { skipped: true, reason: 'receipt_not_found' };

      // Update processed event org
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

      const schedule = this.scheduleFromSnapshot(receipt.purchaseOrder.paymentSnapshot);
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
        const number = await this.numbers.next(receipt.organizationId, receipt.companyId, 'PAYABLE', tx);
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

      await this.outbox.enqueue({
        organizationId: receipt.organizationId,
        eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
        aggregateType: 'goods_receipt',
        aggregateId: receipt.id,
        payload: { payableIds: createdIds, amount: recognized.toString() },
        idempotencyKey: `outbox:${processKey}`,
        tx,
      });

      await tx.processedEvent.update({
        where: { idempotencyKey: processKey },
        data: { result: { payableIds: createdIds, amount: recognized.toString() } },
      });

      return { skipped: false, payableIds: createdIds, amount: recognized.toString() };
    });
  }

  /** Recognize AR from confirmed shipment (product lines only), using SO payment snapshot. */
  async recognizeReceivableFromShipment(shipmentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const processKey = `finance.receivable_recognized:SHIPMENT:${shipmentId}`;
      const claimed = await this.markProcessed(
        tx, processKey, EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED, 'shipment', shipmentId, null, {},
      );
      if (!claimed) {
        this.logger.debug(`Skip duplicate AR recognition ${shipmentId}`);
        return { skipped: true };
      }

      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, status: 'CONFIRMED' },
        include: {
          items: true,
          salesOrder: { include: { items: true, partner: true } },
        },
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
        // Proportional to order line net unit price
        const unitNet = d(soi.quantity).equals(0)
          ? d(0)
          : roundMoney(d(soi.lineTotal).div(soi.quantity));
        recognized = recognized.plus(roundMoney(d(line.quantity).mul(unitNet)));
      }
      if (recognized.lessThanOrEqualTo(0)) return { skipped: true, reason: 'zero_amount' };

      const schedule = this.scheduleFromSnapshot(shipment.salesOrder.paymentSnapshot);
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
        const number = await this.numbers.next(shipment.organizationId, shipment.companyId, 'RECEIVABLE', tx);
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

      await this.outbox.enqueue({
        organizationId: shipment.organizationId,
        eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED,
        aggregateType: 'shipment',
        aggregateId: shipment.id,
        payload: { receivableIds: createdIds, amount: recognized.toString() },
        idempotencyKey: `outbox:${processKey}`,
        tx,
      });

      await tx.processedEvent.update({
        where: { idempotencyKey: processKey },
        data: { result: { receivableIds: createdIds, amount: recognized.toString() } },
      });

      return { skipped: false, receivableIds: createdIds, amount: recognized.toString() };
    });
  }
}
