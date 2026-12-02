import { d } from '../../common/commercial/money';
import {
  assertNoHierarchyCycle,
  buildBalanceSheet,
  buildIncomeStatement,
  buildTrialBalance,
  computeClosingReclassificationLines,
  expectedNatureForType,
  signedNetByNature,
  validateDateRangeNoOverlap,
  validateDoubleEntry,
  type AccountNodeInput,
  type RawAccountActivity,
} from './accounting-engine';

describe('AccountingEngine unit tests', () => {
  it('validates balanced double-entry with exact Decimal arithmetic (no float drift)', () => {
    const res = validateDoubleEntry([
      { accountId: 'a1', nature: 'DEBIT', amount: '0.10' },
      { accountId: 'a2', nature: 'DEBIT', amount: '0.20' },
      { accountId: 'a3', nature: 'CREDIT', amount: '0.30' },
    ]);
    expect(res.valid).toBe(true);
    expect(res.totalDebit.toFixed(2)).toBe('0.30');
    expect(res.totalCredit.toFixed(2)).toBe('0.30');
    expect(res.difference.toFixed(2)).toBe('0.00');
  });

  it('rejects unbalanced, single-line, zero, or negative entries', () => {
    const unbalanced = validateDoubleEntry([
      { accountId: 'a1', nature: 'DEBIT', amount: '100.00' },
      { accountId: 'a2', nature: 'CREDIT', amount: '99.99' },
    ]);
    expect(unbalanced.valid).toBe(false);
    expect(unbalanced.difference.toFixed(2)).toBe('0.01');

    const single = validateDoubleEntry([
      { accountId: 'a1', nature: 'DEBIT', amount: '50.00' },
    ]);
    expect(single.valid).toBe(false);

    const negative = validateDoubleEntry([
      { accountId: 'a1', nature: 'DEBIT', amount: '-10.00' },
      { accountId: 'a2', nature: 'CREDIT', amount: '10.00' },
    ]);
    expect(negative.valid).toBe(false);
  });

  it('detects direct and indirect hierarchy cycles in chart of accounts', () => {
    const parents = new Map<string, string | null>([
      ['root', null],
      ['child1', 'root'],
      ['leaf', 'child1'],
    ]);

    expect(() => assertNoHierarchyCycle('root', 'root', parents)).toThrow();
    expect(() => assertNoHierarchyCycle('root', 'leaf', parents)).toThrow(/Ciclo/);
    expect(() => assertNoHierarchyCycle('leaf', 'root', parents)).not.toThrow();
  });

  it('prevents overlapping periods and fiscal year date ranges', () => {
    const existing = [
      {
        id: 'p1',
        code: '2026-01',
        startDate: new Date('2026-01-01T00:00:00Z'),
        endDate: new Date('2026-01-31T00:00:00Z'),
      },
    ];

    expect(() =>
      validateDateRangeNoOverlap(
        new Date('2026-01-15T00:00:00Z'),
        new Date('2026-02-15T00:00:00Z'),
        existing,
      ),
    ).toThrow(/Sobreposição/);

    expect(() =>
      validateDateRangeNoOverlap(
        new Date('2026-02-01T00:00:00Z'),
        new Date('2026-02-28T00:00:00Z'),
        existing,
      ),
    ).not.toThrow();

    expect(() =>
      validateDateRangeNoOverlap(
        new Date('2026-02-10T00:00:00Z'),
        new Date('2026-02-01T00:00:00Z'),
        existing,
      ),
    ).toThrow();
  });

  it('computes signed net balances by nature and maps expected account natures', () => {
    expect(expectedNatureForType('ASSET')).toBe('DEBIT');
    expect(expectedNatureForType('EXPENSE')).toBe('DEBIT');
    expect(expectedNatureForType('LIABILITY')).toBe('CREDIT');
    expect(expectedNatureForType('EQUITY')).toBe('CREDIT');
    expect(expectedNatureForType('REVENUE')).toBe('CREDIT');

    expect(signedNetByNature('DEBIT', d(500), d(150)).toFixed(2)).toBe('350.00');
    expect(signedNetByNature('CREDIT', d(150), d(500)).toFixed(2)).toBe('350.00');
  });

  it('builds balanced Trial Balance, DRE, Balance Sheet, and Year-End Closing lines', () => {
    const accounts: AccountNodeInput[] = [
      { id: '1', code: '1', name: 'ATIVO', parentId: null, accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 1 },
      { id: '1.1', code: '1.1.01.001', name: 'Bancos', parentId: '1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 2, balanceGroup: 'CURRENT_ASSET' },
      { id: '1.2', code: '1.1.02.001', name: 'Clientes', parentId: '1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 2, balanceGroup: 'CURRENT_ASSET' },
      { id: '2', code: '2', name: 'PASSIVO E PL', parentId: null, accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 1 },
      { id: '2.1', code: '2.1.01.001', name: 'Fornecedores', parentId: '2', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 2, balanceGroup: 'CURRENT_LIABILITY' },
      { id: '2.3', code: '2.3.02.001', name: 'Lucros Acumulados', parentId: '2', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: true, level: 2, balanceGroup: 'EQUITY' },
      { id: '3.1', code: '3.1.01.001', name: 'Receita de Vendas', parentId: null, accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: true, level: 1, dreGroup: 'GROSS_REVENUE' },
      { id: '3.2', code: '3.2.01.001', name: 'Deduções s/ Vendas', parentId: null, accountType: 'DEDUCTION', nature: 'DEBIT', isAnalytical: true, level: 1, dreGroup: 'DEDUCTIONS' },
      { id: '4.1', code: '4.1.01.001', name: 'CMV', parentId: null, accountType: 'COST', nature: 'DEBIT', isAnalytical: true, level: 1, dreGroup: 'COGS' },
      { id: '4.2', code: '4.2.01.001', name: 'Despesas Adm', parentId: null, accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: true, level: 1, dreGroup: 'OPERATING_EXPENSE' },
      { id: '5.1', code: '5.1.01.001', name: 'ARE', parentId: null, accountType: 'RESULT', nature: 'CREDIT', isAnalytical: true, level: 1 },
    ];

    // Scenario:
    // Revenue = 1000.00 (DR Clientes 1000 / CR Receita 1000)
    // Deduction = 100.00 (DR Deducoes 100 / CR Clientes 100) -> Net Clients = 900
    // Receipt = 500.00 (DR Bancos 500 / CR Clientes 500) -> Bancos = 500, Clientes = 400
    // CMV = 350.00 (DR CMV 350 / CR Fornecedores 350)
    // OpExp = 150.00 (DR Despesas Adm 150 / CR Fornecedores 150) -> Fornecedores = 500
    const activity = new Map<string, RawAccountActivity>([
      ['1.1', { openingSigned: d(0), periodDebit: d(500), periodCredit: d(0) }],
      ['1.2', { openingSigned: d(0), periodDebit: d(1000), periodCredit: d(600) }],
      ['2.1', { openingSigned: d(0), periodDebit: d(0), periodCredit: d(500) }],
      ['3.1', { openingSigned: d(0), periodDebit: d(0), periodCredit: d(1000) }],
      ['3.2', { openingSigned: d(0), periodDebit: d(100), periodCredit: d(0) }],
      ['4.1', { openingSigned: d(0), periodDebit: d(350), periodCredit: d(0) }],
      ['4.2', { openingSigned: d(0), periodDebit: d(150), periodCredit: d(0) }],
    ]);

    const tb = buildTrialBalance(accounts, activity);
    expect(tb.totals.isBalanced).toBe(true);
    expect(tb.totals.periodDebit).toBe('2100.0000');
    expect(tb.totals.periodCredit).toBe('2100.0000');

    // Synthetic rollup check: Asset (1) = 500 + 400 = 900
    const assetSynth = tb.rows.find((r) => r.accountId === '1')!;
    expect(assetSynth.closingBalance).toBe('900.0000');

    const dre = buildIncomeStatement(accounts, activity);
    expect(dre.summary.grossRevenue).toBe('1000.0000');
    expect(dre.summary.deductions).toBe('100.0000');
    expect(dre.summary.netRevenue).toBe('900.0000');
    expect(dre.summary.cogs).toBe('350.0000');
    expect(dre.summary.grossProfit).toBe('550.0000');
    expect(dre.summary.operatingExpenses).toBe('150.0000');
    expect(dre.summary.netResult).toBe('400.0000');

    const bs = buildBalanceSheet(tb);
    expect(bs.totals.isBalanced).toBe(true);
    expect(bs.totals.totalAssets).toBe('900.0000');
    expect(bs.totals.totalLiabilities).toBe('500.0000');
    expect(bs.totals.unclosedPeriodResult).toBe('400.0000');
    expect(bs.totals.totalLiabilitiesAndEquity).toBe('900.0000');

    // Year-end closing lines
    const plan = computeClosingReclassificationLines(
      accounts
        .filter((a) => a.isAnalytical)
        .map((a) => {
          const act = activity.get(a.id) ?? { openingSigned: d(0), periodDebit: d(0), periodCredit: d(0) };
          return {
            ...a,
            debitTotal: act.periodDebit,
            creditTotal: act.periodCredit,
          };
        }),
      '5.1',
      '2.3',
    );
    expect(plan.profitOrLoss).toBe('PROFIT');
    expect(plan.netResult.toFixed(2)).toBe('400.00');
    const closingCheck = validateDoubleEntry(plan.lines);
    expect(closingCheck.valid).toBe(true);
    // Equity credit of 400.00
    expect(plan.lines.some((l) => l.accountId === '2.3' && l.nature === 'CREDIT' && d(l.amount).equals(400))).toBe(true);
  });
});
