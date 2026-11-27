import { Prisma } from '@prisma/client';
import { d, roundMoney } from '../commercial/money';

export type ScheduleRow = { sequence: number; daysOffset: number; percent: string | number };

/** Split total into installment amounts; last installment absorbs rounding residue. */
export function splitInstallments(total: Prisma.Decimal, schedule: ScheduleRow[]): Prisma.Decimal[] {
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

export function dueDatesFromSchedule(base: Date, schedule: ScheduleRow[]): Date[] {
  const sorted = [...schedule].sort((a, b) => a.sequence - b.sequence);
  if (!sorted.length) return [base];
  return sorted.map((s) => {
    const dt = new Date(base);
    dt.setUTCDate(dt.getUTCDate() + (s.daysOffset || 0));
    return dt;
  });
}

/** Cash / single installment fallback when snapshot has no schedule. */
export function defaultSchedule(installments = 1, intervalDays = 0, firstDueDays = 0): ScheduleRow[] {
  if (installments <= 1) return [{ sequence: 1, daysOffset: firstDueDays, percent: 100 }];
  const pct = Math.floor((10000 / installments)) / 100;
  const rows: ScheduleRow[] = [];
  let sum = 0;
  for (let i = 0; i < installments; i++) {
    const percent = i === installments - 1 ? roundMoney(d(100).minus(sum)).toNumber() : pct;
    sum = roundMoney(d(sum).plus(percent)).toNumber();
    rows.push({ sequence: i + 1, daysOffset: firstDueDays + i * intervalDays, percent });
  }
  return rows;
}
