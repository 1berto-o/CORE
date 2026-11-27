
import { Prisma } from '@prisma/client';
import { allocateInstallments, applyHeaderDiscount, d, lineTotal } from './money';

describe('money', () => {
  it('computes line totals with discount', () => {
    expect(lineTotal(d(2), d(10), d(10)).toString()).toBe('18');
  });
  it('applies header discount', () => {
    const r = applyHeaderDiscount(d(100), d(10), d(5));
    expect(r.total.toString()).toBe('85');
  });
  it('allocates installments closing exactly', () => {
    const parts = allocateInstallments(d('100.0000'), [d(33.3333), d(33.3333), d(33.3334)]);
    const sum = parts.reduce((a, b) => a.plus(b), new Prisma.Decimal(0));
    expect(sum.toString()).toBe('100');
  });
});
