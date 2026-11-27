import { StockLedgerService } from './stock-ledger.service';
import { d } from '../commercial/money';

describe('StockLedgerService availability', () => {
  const svc = new StockLedgerService(null as never);

  it('computes available = onHand - reserved - blocked', () => {
    expect(svc.available(d(10), d(3), d(2)).toString()).toBe('5');
  });

  it('handles zero components', () => {
    expect(svc.available(d(7), d(0), d(0)).toString()).toBe('7');
  });
});
