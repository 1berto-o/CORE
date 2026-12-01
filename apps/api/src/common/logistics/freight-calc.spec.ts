import { calculateFreightAmount, matchFreightLine } from './freight-calc';

describe('freight-calc', () => {
  const line = {
    originRegion: 'SP',
    destRegion: 'RJ',
    weightFromKg: 0,
    weightToKg: 100,
    volumeFromM3: 0,
    volumeToM3: 10,
    fixedAmount: 50,
    perKgAmount: 2,
    perM3Amount: 10,
    adValoremPct: 1,
    minAmount: 80,
    leadTimeDays: 2,
  };

  it('matches region and weight band', () => {
    expect(matchFreightLine([line], 'SP', 'RJ', 20, 1)).toEqual(line);
    expect(matchFreightLine([line], 'SP', 'MG', 20, 1)).toBeNull();
  });

  it('calculates deterministic freight with minimum', () => {
    const r = calculateFreightAmount(line, 10, 1, 1000);
    // 50 + 20 + 10 + 10 = 90
    expect(r.amount).toBe('90.0000');
    expect(r.leadTimeDays).toBe(2);
  });

  it('applies minimum amount', () => {
    const cheap = { ...line, fixedAmount: 10, perKgAmount: 0, perM3Amount: 0, adValoremPct: 0, minAmount: 75 };
    const r = calculateFreightAmount(cheap, 1, 0, 0);
    expect(r.amount).toBe('75.0000');
  });
});
