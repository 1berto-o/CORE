import { Prisma } from '@prisma/client';

export type Money = Prisma.Decimal;

export function d(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export function lineTotal(
  quantity: Prisma.Decimal,
  unitPrice: Prisma.Decimal,
  discountPercent: Prisma.Decimal,
): Prisma.Decimal {
  const gross = quantity.mul(unitPrice);
  const discount = gross.mul(discountPercent).div(100);
  return roundMoney(gross.minus(discount));
}

export function applyHeaderDiscount(
  subtotal: Prisma.Decimal,
  discountPercent: Prisma.Decimal,
  discountAmount: Prisma.Decimal,
): { discountTotal: Prisma.Decimal; total: Prisma.Decimal } {
  const fromPercent = roundMoney(subtotal.mul(discountPercent).div(100));
  const discountTotal = roundMoney(fromPercent.plus(discountAmount));
  const total = roundMoney(subtotal.minus(discountTotal));
  if (total.lessThan(0)) {
    throw new Error('Total cannot be negative');
  }
  return { discountTotal, total };
}

export function allocateInstallments(
  total: Prisma.Decimal,
  percents: Prisma.Decimal[],
): Prisma.Decimal[] {
  if (!percents.length) return [total];
  const sumPct = percents.reduce((a, b) => a.plus(b), d(0));
  if (!sumPct.equals(100)) {
    throw new Error(`Installment percents must sum to 100, got ${sumPct.toString()}`);
  }
  const amounts: Prisma.Decimal[] = [];
  let allocated = d(0);
  for (let i = 0; i < percents.length; i++) {
    if (i === percents.length - 1) {
      amounts.push(roundMoney(total.minus(allocated)));
    } else {
      const part = roundMoney(total.mul(percents[i]).div(100));
      amounts.push(part);
      allocated = allocated.plus(part);
    }
  }
  return amounts;
}
