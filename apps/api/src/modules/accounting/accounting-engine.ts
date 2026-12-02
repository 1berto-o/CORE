import { Prisma } from '@prisma/client';
import { d, roundMoney } from '../../common/commercial/money';

export type AccountingNatureType = 'DEBIT' | 'CREDIT';
export type AccountingAccountKind =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'REVENUE'
  | 'DEDUCTION'
  | 'COST'
  | 'EXPENSE'
  | 'RESULT';

export interface EntryLineInput {
  accountId: string;
  nature: AccountingNatureType;
  amount: string | number | Prisma.Decimal;
  memo?: string | null;
  costCenterId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  contractId?: string | null;
  partnerId?: string | null;
  branchId?: string | null;
}

export interface DoubleEntryCheckResult {
  valid: boolean;
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  difference: Prisma.Decimal;
  errors: string[];
}

export function moneyDecimal(val: string | number | Prisma.Decimal): Prisma.Decimal {
  return roundMoney(d(val));
}

export function validateDoubleEntry(lines: EntryLineInput[]): DoubleEntryCheckResult {
  const errors: string[] = [];
  if (!Array.isArray(lines) || lines.length < 2) {
    errors.push('Lançamento contabilizado exige pelo menos duas linhas (débito e crédito).');
  }

  let totalDebit = d(0);
  let totalCredit = d(0);
  let hasDebit = false;
  let hasCredit = false;

  for (let i = 0; i < (lines?.length ?? 0); i++) {
    const line = lines[i];
    if (!line.accountId) {
      errors.push(`Linha ${i + 1}: conta contábil obrigatória.`);
    }
    let amt: Prisma.Decimal;
    try {
      amt = moneyDecimal(line.amount);
    } catch {
      errors.push(`Linha ${i + 1}: valor numérico inválido.`);
      continue;
    }
    if (!amt.isFinite() || amt.lessThanOrEqualTo(0)) {
      errors.push(`Linha ${i + 1}: valor deve ser estritamente maior que zero.`);
      continue;
    }
    if (line.nature === 'DEBIT') {
      totalDebit = roundMoney(totalDebit.plus(amt));
      hasDebit = true;
    } else if (line.nature === 'CREDIT') {
      totalCredit = roundMoney(totalCredit.plus(amt));
      hasCredit = true;
    } else {
      errors.push(`Linha ${i + 1}: natureza inválida (${String(line.nature)}).`);
    }
  }

  if (!hasDebit || !hasCredit) {
    errors.push('Lançamento deve possuir ao menos uma linha a débito e uma linha a crédito.');
  }

  const difference = roundMoney(totalDebit.minus(totalCredit));
  if (!difference.equals(0)) {
    errors.push(
      `Partidas dobradas desequilibradas: Débitos (${totalDebit.toFixed(2)}) ≠ Créditos (${totalCredit.toFixed(2)}). Diferença: ${difference.toFixed(2)}.`,
    );
  }

  return {
    valid: errors.length === 0,
    totalDebit,
    totalCredit,
    difference,
    errors,
  };
}

export function assertNoHierarchyCycle(
  accountId: string,
  newParentId: string | null | undefined,
  parentMap: Map<string, string | null>,
): void {
  if (!newParentId) return;
  if (newParentId === accountId) {
    throw new Error('Uma conta contábil não pode ser pai de si mesma.');
  }
  const visited = new Set<string>([accountId]);
  let cursor: string | null | undefined = newParentId;
  while (cursor) {
    if (visited.has(cursor)) {
      throw new Error('Ciclo hierárquico detectado na estrutura do plano de contas.');
    }
    visited.add(cursor);
    cursor = parentMap.get(cursor) ?? null;
  }
}

export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  const aS = aStart.getTime();
  const aE = aEnd.getTime();
  const bS = bStart.getTime();
  const bE = bEnd.getTime();
  return aS <= bE && bS <= aE;
}

export function validateDateRangeNoOverlap(
  startDate: Date,
  endDate: Date,
  existing: Array<{ id: string; code?: string; startDate: Date; endDate: Date }>,
  ignoreId?: string,
): void {
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new Error('Datas de início e fim inválidas.');
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new Error('Data inicial não pode ser posterior à data final.');
  }
  for (const item of existing) {
    if (ignoreId && item.id === ignoreId) continue;
    if (rangesOverlap(startDate, endDate, item.startDate, item.endDate)) {
      throw new Error(
        `Sobreposição de datas detectada com ${item.code ? `registro ${item.code}` : 'período existente'}.`,
      );
    }
  }
}

export function signedNetByNature(
  nature: AccountingNatureType,
  debit: Prisma.Decimal,
  credit: Prisma.Decimal,
): Prisma.Decimal {
  return nature === 'DEBIT'
    ? roundMoney(debit.minus(credit))
    : roundMoney(credit.minus(debit));
}

export function expectedNatureForType(accountType: AccountingAccountKind): AccountingNatureType {
  if (accountType === 'ASSET' || accountType === 'DEDUCTION' || accountType === 'COST' || accountType === 'EXPENSE') {
    return 'DEBIT';
  }
  return 'CREDIT';
}

export interface AccountNodeInput {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  accountType: AccountingAccountKind;
  nature: AccountingNatureType;
  isAnalytical: boolean;
  level: number;
  dreGroup?: string | null;
  balanceGroup?: string | null;
}

export interface RawAccountActivity {
  openingSigned: Prisma.Decimal;
  periodDebit: Prisma.Decimal;
  periodCredit: Prisma.Decimal;
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  parentId: string | null;
  accountType: AccountingAccountKind;
  nature: AccountingNatureType;
  isAnalytical: boolean;
  level: number;
  openingBalance: string;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingBalance: string;
  closingDebit: string;
  closingCredit: string;
  dreGroup?: string | null;
  balanceGroup?: string | null;
}

export interface TrialBalanceResult {
  rows: TrialBalanceRow[];
  totals: {
    openingDebit: string;
    openingCredit: string;
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
    isBalanced: boolean;
  };
}

function splitSignedToDebitCredit(
  nature: AccountingNatureType,
  signed: Prisma.Decimal,
): { debit: Prisma.Decimal; credit: Prisma.Decimal } {
  if (signed.equals(0)) return { debit: d(0), credit: d(0) };
  if (nature === 'DEBIT') {
    return signed.greaterThan(0)
      ? { debit: signed, credit: d(0) }
      : { debit: d(0), credit: signed.abs() };
  }
  return signed.greaterThan(0)
    ? { debit: d(0), credit: signed }
    : { debit: signed.abs(), credit: d(0) };
}

export function buildTrialBalance(
  accounts: AccountNodeInput[],
  activityByAccountId: Map<string, RawAccountActivity>,
): TrialBalanceResult {
  const sorted = [...accounts].sort((a, b) => a.code.localeCompare(b.code));
  const childrenMap = new Map<string, AccountNodeInput[]>();
  for (const acc of sorted) {
    if (acc.parentId) {
      const list = childrenMap.get(acc.parentId) ?? [];
      list.push(acc);
      childrenMap.set(acc.parentId, list);
    }
  }

  // Compute net debit/credit sums recursively from analytical leaves up to synthetics
  interface Agg {
    openDebit: Prisma.Decimal;
    openCredit: Prisma.Decimal;
    periodDebit: Prisma.Decimal;
    periodCredit: Prisma.Decimal;
  }
  const aggCache = new Map<string, Agg>();

  const computeAgg = (acc: AccountNodeInput): Agg => {
    const cached = aggCache.get(acc.id);
    if (cached) return cached;

    if (acc.isAnalytical) {
      const act = activityByAccountId.get(acc.id) ?? {
        openingSigned: d(0),
        periodDebit: d(0),
        periodCredit: d(0),
      };
      const openDC = splitSignedToDebitCredit(acc.nature, roundMoney(act.openingSigned));
      const agg: Agg = {
        openDebit: openDC.debit,
        openCredit: openDC.credit,
        periodDebit: roundMoney(act.periodDebit),
        periodCredit: roundMoney(act.periodCredit),
      };
      aggCache.set(acc.id, agg);
      return agg;
    }

    const kids = childrenMap.get(acc.id) ?? [];
    let openDebit = d(0);
    let openCredit = d(0);
    let periodDebit = d(0);
    let periodCredit = d(0);
    for (const k of kids) {
      const childAgg = computeAgg(k);
      openDebit = roundMoney(openDebit.plus(childAgg.openDebit));
      openCredit = roundMoney(openCredit.plus(childAgg.openCredit));
      periodDebit = roundMoney(periodDebit.plus(childAgg.periodDebit));
      periodCredit = roundMoney(periodCredit.plus(childAgg.periodCredit));
    }
    const agg: Agg = { openDebit, openCredit, periodDebit, periodCredit };
    aggCache.set(acc.id, agg);
    return agg;
  };

  let totOpenD = d(0);
  let totOpenC = d(0);
  let totPerD = d(0);
  let totPerC = d(0);
  let totCloseD = d(0);
  let totCloseC = d(0);

  const rows: TrialBalanceRow[] = sorted.map((acc) => {
    const agg = computeAgg(acc);
    const openSigned = signedNetByNature(acc.nature, agg.openDebit, agg.openCredit);
    const openDC = splitSignedToDebitCredit(acc.nature, openSigned);

    const netTotalDebit = roundMoney(agg.openDebit.plus(agg.periodDebit));
    const netTotalCredit = roundMoney(agg.openCredit.plus(agg.periodCredit));
    const closeSigned = signedNetByNature(acc.nature, netTotalDebit, netTotalCredit);
    const closeDC = splitSignedToDebitCredit(acc.nature, closeSigned);

    if (acc.isAnalytical) {
      totOpenD = roundMoney(totOpenD.plus(openDC.debit));
      totOpenC = roundMoney(totOpenC.plus(openDC.credit));
      totPerD = roundMoney(totPerD.plus(agg.periodDebit));
      totPerC = roundMoney(totPerC.plus(agg.periodCredit));
      totCloseD = roundMoney(totCloseD.plus(closeDC.debit));
      totCloseC = roundMoney(totCloseC.plus(closeDC.credit));
    }

    return {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      parentId: acc.parentId,
      accountType: acc.accountType,
      nature: acc.nature,
      isAnalytical: acc.isAnalytical,
      level: acc.level,
      openingBalance: openSigned.toFixed(4),
      openingDebit: openDC.debit.toFixed(4),
      openingCredit: openDC.credit.toFixed(4),
      periodDebit: agg.periodDebit.toFixed(4),
      periodCredit: agg.periodCredit.toFixed(4),
      closingBalance: closeSigned.toFixed(4),
      closingDebit: closeDC.debit.toFixed(4),
      closingCredit: closeDC.credit.toFixed(4),
      dreGroup: acc.dreGroup,
      balanceGroup: acc.balanceGroup,
    };
  });

  const isBalanced =
    totOpenD.equals(totOpenC) &&
    totPerD.equals(totPerC) &&
    totCloseD.equals(totCloseC);

  return {
    rows,
    totals: {
      openingDebit: totOpenD.toFixed(4),
      openingCredit: totOpenC.toFixed(4),
      periodDebit: totPerD.toFixed(4),
      periodCredit: totPerC.toFixed(4),
      closingDebit: totCloseD.toFixed(4),
      closingCredit: totCloseC.toFixed(4),
      isBalanced,
    },
  };
}

export interface IncomeStatementSection {
  key: string;
  label: string;
  amount: string;
  accounts: Array<{ accountId: string; code: string; name: string; dreGroup: string | null; amount: string }>;
}

export interface IncomeStatementResult {
  sections: IncomeStatementSection[];
  summary: {
    grossRevenue: string;
    deductions: string;
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    operatingExpenses: string;
    operatingResult: string;
    financialRevenue: string;
    financialExpenses: string;
    otherRevenue: string;
    netResult: string;
  };
  formulas: Record<string, string>;
}

export function buildIncomeStatement(
  accounts: AccountNodeInput[],
  activityByAccountId: Map<string, RawAccountActivity>,
): IncomeStatementResult {
  const analytical = accounts
    .filter(
      (a) =>
        a.isAnalytical &&
        (a.accountType === 'REVENUE' ||
          a.accountType === 'DEDUCTION' ||
          a.accountType === 'COST' ||
          a.accountType === 'EXPENSE'),
    )
    .sort((a, b) => a.code.localeCompare(b.code));

  const buckets: Record<string, Array<{ accountId: string; code: string; name: string; dreGroup: string | null; val: Prisma.Decimal }>> = {
    GROSS_REVENUE: [],
    DEDUCTIONS: [],
    COGS: [],
    OPERATING_EXPENSE: [],
    FINANCIAL_REVENUE: [],
    FINANCIAL_EXPENSE: [],
    OTHER_REVENUE: [],
  };

  for (const acc of analytical) {
    const act = activityByAccountId.get(acc.id) ?? {
      openingSigned: d(0),
      periodDebit: d(0),
      periodCredit: d(0),
    };
    // Period result uses period movement (credits - debits for revenue, debits - credits for expense/cost/deduction)
    const val = signedNetByNature(acc.nature, act.periodDebit, act.periodCredit);
    if (val.equals(0)) continue;

    let group = acc.dreGroup || '';
    if (!group || !buckets[group]) {
      if (acc.accountType === 'REVENUE') group = 'GROSS_REVENUE';
      else if (acc.accountType === 'DEDUCTION') group = 'DEDUCTIONS';
      else if (acc.accountType === 'COST') group = 'COGS';
      else group = 'OPERATING_EXPENSE';
    }
    buckets[group].push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      dreGroup: acc.dreGroup ?? null,
      val,
    });
  }

  const sumBucket = (key: string) =>
    buckets[key].reduce((acc, item) => roundMoney(acc.plus(item.val)), d(0));

  const grossRevenue = sumBucket('GROSS_REVENUE');
  const deductions = sumBucket('DEDUCTIONS');
  const netRevenue = roundMoney(grossRevenue.minus(deductions));
  const cogs = sumBucket('COGS');
  const grossProfit = roundMoney(netRevenue.minus(cogs));
  const operatingExpenses = sumBucket('OPERATING_EXPENSE');
  const operatingResult = roundMoney(grossProfit.minus(operatingExpenses));
  const financialRevenue = sumBucket('FINANCIAL_REVENUE');
  const financialExpenses = sumBucket('FINANCIAL_EXPENSE');
  const otherRevenue = sumBucket('OTHER_REVENUE');
  const netResult = roundMoney(
    operatingResult.plus(financialRevenue).plus(otherRevenue).minus(financialExpenses),
  );

  const sectionLabels: Array<[string, string]> = [
    ['GROSS_REVENUE', '1. Receita Operacional Bruta'],
    ['DEDUCTIONS', '2. (-) Deduções e Devoluções de Vendas'],
    ['COGS', '3. (-) Custos das Mercadorias/Serviços Vendidos'],
    ['OPERATING_EXPENSE', '4. (-) Despesas Operacionais e Pessoal'],
    ['FINANCIAL_REVENUE', '5. (+) Receitas Financeiras'],
    ['OTHER_REVENUE', '6. (+) Outras Receitas'],
    ['FINANCIAL_EXPENSE', '7. (-) Despesas Financeiras'],
  ];

  const sections: IncomeStatementSection[] = sectionLabels.map(([key, label]) => ({
    key,
    label,
    amount: sumBucket(key).toFixed(4),
    accounts: buckets[key].map((b) => ({
      accountId: b.accountId,
      code: b.code,
      name: b.name,
      dreGroup: b.dreGroup,
      amount: b.val.toFixed(4),
    })),
  }));

  return {
    sections,
    summary: {
      grossRevenue: grossRevenue.toFixed(4),
      deductions: deductions.toFixed(4),
      netRevenue: netRevenue.toFixed(4),
      cogs: cogs.toFixed(4),
      grossProfit: grossProfit.toFixed(4),
      operatingExpenses: operatingExpenses.toFixed(4),
      operatingResult: operatingResult.toFixed(4),
      financialRevenue: financialRevenue.toFixed(4),
      financialExpenses: financialExpenses.toFixed(4),
      otherRevenue: otherRevenue.toFixed(4),
      netResult: netResult.toFixed(4),
    },
    formulas: {
      netRevenue: 'Receita Bruta - Deduções',
      grossProfit: 'Receita Líquida - Custos (CMV)',
      operatingResult: 'Lucro Bruto - Despesas Operacionais',
      netResult: 'Resultado Operacional + Receitas Financeiras + Outras Receitas - Despesas Financeiras',
    },
  };
}

export interface BalanceSheetResult {
  assets: TrialBalanceRow[];
  liabilities: TrialBalanceRow[];
  equity: TrialBalanceRow[];
  totals: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquityRecorded: string;
    unclosedPeriodResult: string;
    totalEquityWithResult: string;
    totalLiabilitiesAndEquity: string;
    difference: string;
    isBalanced: boolean;
  };
}

export function buildBalanceSheet(
  trialBalance: TrialBalanceResult,
): BalanceSheetResult {
  const assets = trialBalance.rows.filter((r) => r.accountType === 'ASSET');
  const liabilities = trialBalance.rows.filter((r) => r.accountType === 'LIABILITY');
  const equity = trialBalance.rows.filter((r) => r.accountType === 'EQUITY');

  // Sum analytical balances using signed debit/credit balance convention:
  // Asset net = closingDebit - closingCredit; Liability/Equity net = closingCredit - closingDebit
  const sumAsset = trialBalance.rows
    .filter((r) => r.isAnalytical && r.accountType === 'ASSET')
    .reduce((acc, r) => roundMoney(acc.plus(d(r.closingDebit)).minus(d(r.closingCredit))), d(0));

  const sumLiability = trialBalance.rows
    .filter((r) => r.isAnalytical && r.accountType === 'LIABILITY')
    .reduce((acc, r) => roundMoney(acc.plus(d(r.closingCredit)).minus(d(r.closingDebit))), d(0));

  const sumEquity = trialBalance.rows
    .filter((r) => r.isAnalytical && r.accountType === 'EQUITY')
    .reduce((acc, r) => roundMoney(acc.plus(d(r.closingCredit)).minus(d(r.closingDebit))), d(0));

  // Any unclosed P&L/Result accounts (REVENUE, DEDUCTION, COST, EXPENSE, RESULT) form the unclosed net result
  const unclosedResult = trialBalance.rows
    .filter(
      (r) =>
        r.isAnalytical &&
        (r.accountType === 'REVENUE' ||
          r.accountType === 'DEDUCTION' ||
          r.accountType === 'COST' ||
          r.accountType === 'EXPENSE' ||
          r.accountType === 'RESULT'),
    )
    .reduce((acc, r) => roundMoney(acc.plus(d(r.closingCredit)).minus(d(r.closingDebit))), d(0));

  const totalEquityWithResult = roundMoney(sumEquity.plus(unclosedResult));
  const totalLiabilitiesAndEquity = roundMoney(sumLiability.plus(totalEquityWithResult));
  const difference = roundMoney(sumAsset.minus(totalLiabilitiesAndEquity));

  return {
    assets,
    liabilities,
    equity,
    totals: {
      totalAssets: sumAsset.toFixed(4),
      totalLiabilities: sumLiability.toFixed(4),
      totalEquityRecorded: sumEquity.toFixed(4),
      unclosedPeriodResult: unclosedResult.toFixed(4),
      totalEquityWithResult: totalEquityWithResult.toFixed(4),
      totalLiabilitiesAndEquity: totalLiabilitiesAndEquity.toFixed(4),
      difference: difference.toFixed(4),
      isBalanced: difference.equals(0),
    },
  };
}

export interface ClosingLinePlan {
  lines: EntryLineInput[];
  netResult: Prisma.Decimal;
  profitOrLoss: 'PROFIT' | 'LOSS' | 'ZERO';
}

export function computeClosingReclassificationLines(
  analyticalPnLAccounts: Array<{
    id: string;
    code: string;
    name: string;
    accountType: AccountingAccountKind;
    nature: AccountingNatureType;
    debitTotal: Prisma.Decimal;
    creditTotal: Prisma.Decimal;
  }>,
  resultAccountId: string,
  equityAccountId: string,
): ClosingLinePlan {
  const lines: EntryLineInput[] = [];
  let totalCreditsToAre = d(0);
  let totalDebitsToAre = d(0);

  for (const acc of analyticalPnLAccounts) {
    if (
      acc.accountType !== 'REVENUE' &&
      acc.accountType !== 'DEDUCTION' &&
      acc.accountType !== 'COST' &&
      acc.accountType !== 'EXPENSE'
    ) {
      continue;
    }
    const netCredit = roundMoney(acc.creditTotal.minus(acc.debitTotal));
    if (netCredit.equals(0)) continue;

    if (netCredit.greaterThan(0)) {
      // Account has net credit balance -> debit account to zero it, credit ARE
      lines.push({
        accountId: acc.id,
        nature: 'DEBIT',
        amount: netCredit,
        memo: `Encerramento resultado: ${acc.code} ${acc.name}`,
      });
      lines.push({
        accountId: resultAccountId,
        nature: 'CREDIT',
        amount: netCredit,
        memo: `Transferência p/ ARE: ${acc.code} ${acc.name}`,
      });
      totalCreditsToAre = roundMoney(totalCreditsToAre.plus(netCredit));
    } else {
      // Account has net debit balance -> credit account to zero it, debit ARE
      const absAmt = netCredit.abs();
      lines.push({
        accountId: acc.id,
        nature: 'CREDIT',
        amount: absAmt,
        memo: `Encerramento resultado: ${acc.code} ${acc.name}`,
      });
      lines.push({
        accountId: resultAccountId,
        nature: 'DEBIT',
        amount: absAmt,
        memo: `Transferência p/ ARE: ${acc.code} ${acc.name}`,
      });
      totalDebitsToAre = roundMoney(totalDebitsToAre.plus(absAmt));
    }
  }

  const netResult = roundMoney(totalCreditsToAre.minus(totalDebitsToAre));
  if (netResult.greaterThan(0)) {
    // Profit: debit ARE, credit Retained Earnings (Lucros Acumulados)
    lines.push({
      accountId: resultAccountId,
      nature: 'DEBIT',
      amount: netResult,
      memo: 'Transferência de lucro líquido do exercício para Patrimônio Líquido',
    });
    lines.push({
      accountId: equityAccountId,
      nature: 'CREDIT',
      amount: netResult,
      memo: 'Incorporação de lucro líquido do exercício',
    });
  } else if (netResult.lessThan(0)) {
    // Loss: credit ARE, debit Retained Earnings (Prejuízos Acumulados)
    const lossAbs = netResult.abs();
    lines.push({
      accountId: resultAccountId,
      nature: 'CREDIT',
      amount: lossAbs,
      memo: 'Transferência de prejuízo do exercício para Patrimônio Líquido',
    });
    lines.push({
      accountId: equityAccountId,
      nature: 'DEBIT',
      amount: lossAbs,
      memo: 'Incorporação de prejuízo do exercício',
    });
  }

  return {
    lines,
    netResult,
    profitOrLoss: netResult.greaterThan(0) ? 'PROFIT' : netResult.lessThan(0) ? 'LOSS' : 'ZERO',
  };
}
