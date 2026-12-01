import { Decimal } from '@prisma/client/runtime/library';

export type FreightLineInput = {
  fixedAmount: string | number;
  perKgAmount: string | number;
  perM3Amount: string | number;
  adValoremPct: string | number;
  minAmount: string | number;
  leadTimeDays: number;
  weightFromKg: string | number;
  weightToKg: string | number;
  volumeFromM3: string | number;
  volumeToM3: string | number;
  originRegion: string;
  destRegion: string;
};

const d = (v: string | number) => new Decimal(v);

export function matchFreightLine(
  lines: FreightLineInput[],
  origin: string,
  dest: string,
  weightKg: string | number,
  volumeM3: string | number,
): FreightLineInput | null {
  const w = d(weightKg);
  const v = d(volumeM3);
  const candidates = lines.filter(
    (l) =>
      l.originRegion === origin &&
      l.destRegion === dest &&
      w.gte(d(l.weightFromKg)) &&
      w.lte(d(l.weightToKg)) &&
      v.gte(d(l.volumeFromM3)) &&
      v.lte(d(l.volumeToM3)),
  );
  if (!candidates.length) return null;
  return candidates.sort((a, b) => d(a.weightToKg).cmp(d(b.weightToKg)))[0];
}

export function calculateFreightAmount(
  line: FreightLineInput,
  weightKg: string | number,
  volumeM3: string | number,
  goodsValue: string | number = 0,
): { amount: string; breakdown: Record<string, string>; leadTimeDays: number } {
  const fixed = d(line.fixedAmount);
  const perKg = d(line.perKgAmount).mul(d(weightKg));
  const perM3 = d(line.perM3Amount).mul(d(volumeM3));
  const adValorem = d(goodsValue).mul(d(line.adValoremPct)).div(100);
  let total = fixed.plus(perKg).plus(perM3).plus(adValorem);
  const min = d(line.minAmount);
  if (total.lt(min)) total = min;
  const amount = total.toDecimalPlaces(4).toFixed(4);
  return {
    amount,
    leadTimeDays: line.leadTimeDays || 0,
    breakdown: {
      fixed: fixed.toDecimalPlaces(4).toFixed(4),
      perKg: perKg.toDecimalPlaces(4).toFixed(4),
      perM3: perM3.toDecimalPlaces(4).toFixed(4),
      adValorem: adValorem.toDecimalPlaces(4).toFixed(4),
      minApplied: total.eq(min) ? '1' : '0',
      total: amount,
    },
  };
}
