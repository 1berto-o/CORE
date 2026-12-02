import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtMoney, Pagination, Section, Tabs } from '../../components/module-ui';
import {
  AccountingAccountItem,
  AccountingChartItem,
  AccountingPeriodItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

type ReportTab =
  | 'trial-balance'
  | 'balance-sheet'
  | 'income-statement'
  | 'ledger'
  | 'general-journal'
  | 'dimensions';

interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  isAnalytical: boolean;
  level: number;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export function AccountingReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as ReportTab) || 'trial-balance';
  const [tab, setTab] = useState<ReportTab>(initialTab);
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [periodId, setPeriodId] = useState('');
  const [comparePeriodId, setComparePeriodId] = useState('');
  const [accountId, setAccountId] = useState(searchParams.get('accountId') || '');
  const [journalPage, setJournalPage] = useState(1);

  const periodsQ = useQuery({
    queryKey: ['accounting-periods-report', companyId],
    queryFn: () =>
      api<AccountingPeriodItem[]>(`/accounting/periods${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  const chartsQ = useQuery({
    queryKey: ['accounting-charts-report', companyId],
    queryFn: () =>
      api<AccountingChartItem[]>(`/accounting/charts${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  const defaultChartId =
    (chartsQ.data || []).find((c) => !c.isTemplate && c.isDefault)?.id ||
    (chartsQ.data || [])[0]?.id ||
    '';

  const accountsQ = useQuery({
    queryKey: ['accounting-accounts-report', defaultChartId],
    queryFn: () => api<AccountingAccountItem[]>(`/accounting/charts/${defaultChartId}/accounts`),
    enabled: Boolean(defaultChartId),
  });

  const analyticalAccounts = (accountsQ.data || []).filter((a) => a.isAnalytical);

  useEffect(() => {
    if (!accountId && analyticalAccounts.length > 0) {
      setAccountId(analyticalAccounts[0].id);
    }
  }, [accountId, analyticalAccounts]);

  const baseQs = new URLSearchParams();
  if (companyId) baseQs.set('companyId', companyId);
  if (periodId) baseQs.set('periodId', periodId);

  const tbQ = useQuery({
    queryKey: ['accounting-tb', companyId, periodId],
    queryFn: () =>
      api<{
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
      }>(`/accounting/reports/trial-balance?${baseQs.toString()}`),
    enabled: Boolean(companyId) && tab === 'trial-balance',
  });

  const bsQ = useQuery({
    queryKey: ['accounting-bs', companyId, periodId],
    queryFn: () =>
      api<{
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
      }>(`/accounting/reports/balance-sheet?${baseQs.toString()}`),
    enabled: Boolean(companyId) && tab === 'balance-sheet',
  });

  const dreQs = new URLSearchParams(baseQs);
  if (comparePeriodId) dreQs.set('comparePeriodId', comparePeriodId);

  const dreQ = useQuery({
    queryKey: ['accounting-dre', companyId, periodId, comparePeriodId],
    queryFn: () =>
      api<{
        current: {
          sections: Array<{
            key: string;
            label: string;
            amount: string;
            accounts: Array<{ accountId: string; code: string; name: string; amount: string }>;
          }>;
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
        };
        previous: {
          summary: { netRevenue: string; netResult: string };
        } | null;
        variance?: { netRevenue: string; netResult: string };
      }>(`/accounting/reports/period-comparison?${dreQs.toString()}`),
    enabled: Boolean(companyId) && tab === 'income-statement',
  });

  const ledgerQs = new URLSearchParams(baseQs);
  if (accountId) ledgerQs.set('accountId', accountId);

  const ledgerQ = useQuery({
    queryKey: ['accounting-ledger', companyId, periodId, accountId],
    queryFn: () =>
      api<{
        account: { id: string; code: string; name: string; nature: string };
        openingBalance: string;
        totalDebit: string;
        totalCredit: string;
        closingBalance: string;
        movements: Array<{
          lineId: string;
          entryId: string;
          entryNumber: string;
          competenceDate: string;
          journalCode: string;
          memo: string;
          sourceDocType?: string | null;
          sourceDocNumber?: string | null;
          debit: string;
          credit: string;
          runningBalance: string;
        }>;
      }>(`/accounting/reports/ledger?${ledgerQs.toString()}`),
    enabled: Boolean(companyId) && Boolean(accountId) && tab === 'ledger',
  });

  const gjQs = new URLSearchParams(baseQs);
  gjQs.set('page', String(journalPage));
  gjQs.set('pageSize', '20');

  const gjQ = useQuery({
    queryKey: ['accounting-gj', companyId, periodId, journalPage],
    queryFn: () =>
      api<{
        entries: Array<{
          id: string;
          number: string;
          competenceDate: string;
          memo: string;
          journal: { code: string };
          lines: Array<{
            id: string;
            nature: 'DEBIT' | 'CREDIT';
            amount: string;
            account: { code: string; name: string };
          }>;
        }>;
        totals: { totalDebit: string; totalCredit: string };
        pagination: { page: number; totalPages: number; total: number };
      }>(`/accounting/reports/general-journal?${gjQs.toString()}`),
    enabled: Boolean(companyId) && tab === 'general-journal',
  });

  const dimQ = useQuery({
    queryKey: ['accounting-dimensions', companyId, periodId],
    queryFn: () =>
      api<{
        costCenters: Array<{ id: string; code: string; name: string; debit: string; credit: string; net: string }>;
        projects: Array<{ id: string; code: string; name: string; debit: string; credit: string; net: string }>;
      }>(`/accounting/reports/dimensions?${baseQs.toString()}`),
    enabled: Boolean(companyId) && tab === 'dimensions',
  });

  const selectTab = (next: ReportTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Livros & Demonstrações Contábeis"
        description="Balancete de verificação, Balanço Patrimonial, DRE, Razão Analítico, Diário Geral e dimensões gerenciais."
        actions={
          <CompanySelector
            companies={companies}
            companyId={companyId}
            onChange={(id) => {
              setCompanyId(id);
              setPeriodId('');
              setAccountId('');
            }}
          />
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <div className="w-[16rem]">
          <Select
            size="sm"
            ariaLabel="Período"
            value={periodId}
            loading={periodsQ.isLoading}
            onChange={setPeriodId}
            options={[
              { value: '', label: 'Período atual automático' },
              ...(periodsQ.data || []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
            ]}
          />
        </div>

        {tab === 'income-statement' ? (
          <div className="w-[15rem]">
            <Select
              size="sm"
              ariaLabel="Período comparativo"
              value={comparePeriodId}
              onChange={setComparePeriodId}
              options={[
                { value: '', label: 'Sem comparativo' },
                ...(periodsQ.data || []).map((p) => ({ value: p.id, label: `Comparar com ${p.code}` })),
              ]}
            />
          </div>
        ) : null}

        {tab === 'ledger' ? (
          <div className="w-[22rem]">
            <Select
              size="sm"
              ariaLabel="Conta analítica"
              value={accountId}
              loading={accountsQ.isLoading}
              onChange={setAccountId}
              options={analyticalAccounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))}
            />
          </div>
        ) : null}
      </div>

      <Tabs<ReportTab>
        value={tab}
        onChange={selectTab}
        tabs={[
          { id: 'trial-balance', label: 'Balancete' },
          { id: 'balance-sheet', label: 'Balanço Patrimonial' },
          { id: 'income-statement', label: 'DRE' },
          { id: 'ledger', label: 'Razão Analítico' },
          { id: 'general-journal', label: 'Diário Geral' },
          { id: 'dimensions', label: 'Centros de Custo & Projetos' },
        ]}
      />

      {tab === 'trial-balance' ? (
        <>
          <ErrorBanner message={tbQ.isError ? queryErrorMessage(tbQ.error) : null} />
          {tbQ.isLoading ? <LoadingBlock /> : null}
          {tbQ.data ? (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">
                <span className={tbQ.data.totals.isBalanced ? 'badge-active' : 'badge-inactive'}>
                  {tbQ.data.totals.isBalanced ? 'Partidas Dobradas Equilibradas' : 'Desequilíbrio Detectado'}
                </span>
                <span>Débitos do período: {fmtMoney(tbQ.data.totals.periodDebit)}</span>
                <span>Créditos do período: {fmtMoney(tbQ.data.totals.periodCredit)}</span>
              </div>
              <div className="table-shell overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                      <th className="px-3 py-2">Código</th>
                      <th className="px-3 py-2">Conta</th>
                      <th className="px-3 py-2 text-right">Ant. Débito</th>
                      <th className="px-3 py-2 text-right">Ant. Crédito</th>
                      <th className="px-3 py-2 text-right">Mov. Débito</th>
                      <th className="px-3 py-2 text-right">Mov. Crédito</th>
                      <th className="px-3 py-2 text-right">Final Débito</th>
                      <th className="px-3 py-2 text-right">Final Crédito</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tbQ.data.rows.map((r) => (
                      <tr key={r.accountId} className={`border-b border-line/60 ${!r.isAnalytical ? 'bg-canvas-subtle/40 font-semibold' : ''}`}>
                        <td className="px-3 py-1.5 font-mono">{r.code}</td>
                        <td className="px-3 py-1.5" style={{ paddingLeft: `${Math.max(8, (r.level - 1) * 14 + 12)}px` }}>
                          {r.name}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.openingDebit)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.openingCredit)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.periodDebit)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.periodCredit)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.closingDebit)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.closingCredit)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-canvas-subtle font-semibold">
                      <td colSpan={2} className="px-3 py-2 text-right">Totais Gerais</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.openingDebit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.openingCredit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.periodDebit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.periodCredit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.closingDebit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMoney(tbQ.data.totals.closingCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'balance-sheet' ? (
        <>
          <ErrorBanner message={bsQ.isError ? queryErrorMessage(bsQ.error) : null} />
          {bsQ.isLoading ? <LoadingBlock /> : null}
          {bsQ.data ? (
            <>
              <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Ativo Total" value={fmtMoney(bsQ.data.totals.totalAssets)} emphasis />
                <KpiCard label="Passivo Exigível" value={fmtMoney(bsQ.data.totals.totalLiabilities)} />
                <KpiCard
                  label="Patrimônio Líquido (+ Res.)"
                  value={fmtMoney(bsQ.data.totals.totalEquityWithResult)}
                  sub={`Resultado não encerrado: ${fmtMoney(bsQ.data.totals.unclosedPeriodResult)}`}
                />
                <KpiCard
                  label="Equação Patrimonial"
                  value={bsQ.data.totals.isBalanced ? 'Ativo = Passivo + PL' : `Dif: ${fmtMoney(bsQ.data.totals.difference)}`}
                  emphasis={bsQ.data.totals.isBalanced}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Section title="ATIVO">
                  <div className="table-shell overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <tbody>
                        {bsQ.data.assets.map((r) => (
                          <tr key={r.accountId} className={`border-b border-line/60 ${!r.isAnalytical ? 'bg-canvas-subtle/50 font-semibold' : ''}`}>
                            <td className="px-3 py-1.5 font-mono">{r.code}</td>
                            <td className="px-3 py-1.5">{r.name}</td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {fmtMoney(Number(r.closingDebit) - Number(r.closingCredit))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Section>

                <Section title="PASSIVO & PATRIMÔNIO LÍQUIDO">
                  <div className="table-shell overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <tbody>
                        {[...bsQ.data.liabilities, ...bsQ.data.equity].map((r) => (
                          <tr key={r.accountId} className={`border-b border-line/60 ${!r.isAnalytical ? 'bg-canvas-subtle/50 font-semibold' : ''}`}>
                            <td className="px-3 py-1.5 font-mono">{r.code}</td>
                            <td className="px-3 py-1.5">{r.name}</td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {fmtMoney(Number(r.closingCredit) - Number(r.closingDebit))}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-canvas-subtle font-semibold">
                          <td className="px-3 py-2 font-mono">—</td>
                          <td className="px-3 py-2">Resultado Apurado no Período (Não Encerrado)</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {fmtMoney(bsQ.data.totals.unclosedPeriodResult)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </Section>
              </div>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'income-statement' ? (
        <>
          <ErrorBanner message={dreQ.isError ? queryErrorMessage(dreQ.error) : null} />
          {dreQ.isLoading ? <LoadingBlock /> : null}
          {dreQ.data ? (
            <>
              <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Receita Líquida" value={fmtMoney(dreQ.data.current.summary.netRevenue)} />
                <KpiCard label="Lucro Bruto" value={fmtMoney(dreQ.data.current.summary.grossProfit)} />
                <KpiCard label="Resultado Operacional" value={fmtMoney(dreQ.data.current.summary.operatingResult)} />
                <KpiCard
                  label="Resultado Líquido (DRE)"
                  value={fmtMoney(dreQ.data.current.summary.netResult)}
                  emphasis
                  sub={
                    dreQ.data.variance
                      ? `Variação vs período anterior: ${fmtMoney(dreQ.data.variance.netResult)}`
                      : undefined
                  }
                />
              </div>
              <div className="table-shell overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                      <th className="px-4 py-2.5">Grupo / Conta</th>
                      <th className="px-4 py-2.5 text-right">Valor no Período</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dreQ.data.current.sections.map((sec) => (
                      <>
                        <tr key={sec.key} className="border-b border-line bg-canvas-subtle/60 font-semibold">
                          <td className="px-4 py-2">{sec.label}</td>
                          <td className="px-4 py-2 text-right font-mono">{fmtMoney(sec.amount)}</td>
                        </tr>
                        {sec.accounts.map((acc) => (
                          <tr key={acc.accountId} className="border-b border-line/50 text-xs">
                            <td className="px-8 py-1.5 text-ink-muted">
                              <span className="font-mono">{acc.code}</span> — {acc.name}
                            </td>
                            <td className="px-4 py-1.5 text-right font-mono">{fmtMoney(acc.amount)}</td>
                          </tr>
                        ))}
                      </>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 text-xs text-ink-faint">
                Fórmulas: {Object.entries(dreQ.data.current.formulas).map(([k, v]) => `${k}: ${v}`).join(' · ')}
              </div>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'ledger' ? (
        <>
          <ErrorBanner message={ledgerQ.isError ? queryErrorMessage(ledgerQ.error) : null} />
          {ledgerQ.isLoading ? <LoadingBlock /> : null}
          {ledgerQ.data ? (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-4">
                <KpiCard label="Saldo Inicial" value={fmtMoney(ledgerQ.data.openingBalance)} />
                <KpiCard label="Total Débitos" value={fmtMoney(ledgerQ.data.totalDebit)} />
                <KpiCard label="Total Créditos" value={fmtMoney(ledgerQ.data.totalCredit)} />
                <KpiCard label="Saldo Final" value={fmtMoney(ledgerQ.data.closingBalance)} emphasis />
              </div>
              {ledgerQ.data.movements.length === 0 ? (
                <EmptyState title="Sem movimentações para esta conta no período" />
              ) : (
                <div className="table-shell overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                        <th className="px-3 py-2">Competência</th>
                        <th className="px-3 py-2">Lançamento</th>
                        <th className="px-3 py-2">Diário</th>
                        <th className="px-3 py-2">Histórico</th>
                        <th className="px-3 py-2 text-right">Débito</th>
                        <th className="px-3 py-2 text-right">Crédito</th>
                        <th className="px-3 py-2 text-right">Saldo Progressivo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerQ.data.movements.map((m) => (
                        <tr key={m.lineId} className="border-b border-line/60">
                          <td className="px-3 py-2">{fmtDate(m.competenceDate)}</td>
                          <td className="px-3 py-2 font-mono">
                            <Link to={`/accounting/entries/${m.entryId}`} className="text-accent hover:underline">
                              {m.entryNumber}
                            </Link>
                          </td>
                          <td className="px-3 py-2">{m.journalCode}</td>
                          <td className="px-3 py-2">{m.memo}</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {Number(m.debit) > 0 ? fmtMoney(m.debit) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {Number(m.credit) > 0 ? fmtMoney(m.credit) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">
                            {fmtMoney(m.runningBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'general-journal' ? (
        <>
          <ErrorBanner message={gjQ.isError ? queryErrorMessage(gjQ.error) : null} />
          {gjQ.isLoading ? <LoadingBlock /> : null}
          {gjQ.data ? (
            gjQ.data.entries.length === 0 ? (
              <EmptyState title="Sem lançamentos contabilizados no período" />
            ) : (
              <>
                <div className="mb-3 flex gap-4 text-xs text-ink-muted">
                  <span>Total Débitos (Período): {fmtMoney(gjQ.data.totals.totalDebit)}</span>
                  <span>Total Créditos (Período): {fmtMoney(gjQ.data.totals.totalCredit)}</span>
                </div>
                <div className="space-y-3">
                  {gjQ.data.entries.map((e) => (
                    <div key={e.id} className="card-panel p-4">
                      <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs">
                        <div>
                          <Link to={`/accounting/entries/${e.id}`} className="font-mono font-semibold text-accent hover:underline">
                            {e.number}
                          </Link>
                          {' · '}
                          <span>{fmtDate(e.competenceDate)}</span>
                          {' · '}
                          <span className="text-ink-muted">{e.journal.code}</span>
                        </div>
                        <span className="text-ink-muted">{e.memo}</span>
                      </div>
                      <table className="w-full text-xs">
                        <tbody>
                          {e.lines.map((l) => (
                            <tr key={l.id} className="border-t border-line/50">
                              <td className="py-1 font-mono text-ink-muted">{l.account.code}</td>
                              <td className="py-1">{l.account.name}</td>
                              <td className="py-1 text-right font-mono">
                                {l.nature === 'DEBIT' ? `D ${fmtMoney(l.amount)}` : `C ${fmtMoney(l.amount)}`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
                <Pagination meta={gjQ.data.pagination} onPage={setJournalPage} />
              </>
            )
          ) : null}
        </>
      ) : null}

      {tab === 'dimensions' ? (
        <>
          <ErrorBanner message={dimQ.isError ? queryErrorMessage(dimQ.error) : null} />
          {dimQ.isLoading ? <LoadingBlock /> : null}
          {dimQ.data ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="Por Centro de Custo">
                {dimQ.data.costCenters.length === 0 ? (
                  <EmptyState title="Sem movimentações vinculadas a centros de custo" />
                ) : (
                  <div className="table-shell overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                          <th className="px-3 py-2 text-left">Centro de Custo</th>
                          <th className="px-3 py-2 text-right">Débitos</th>
                          <th className="px-3 py-2 text-right">Créditos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dimQ.data.costCenters.map((c) => (
                          <tr key={c.id} className="border-b border-line/60">
                            <td className="px-3 py-2">{c.code} — {c.name}</td>
                            <td className="px-3 py-2 text-right font-mono">{fmtMoney(c.debit)}</td>
                            <td className="px-3 py-2 text-right font-mono">{fmtMoney(c.credit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              <Section title="Por Projeto">
                {dimQ.data.projects.length === 0 ? (
                  <EmptyState title="Sem movimentações vinculadas a projetos" />
                ) : (
                  <div className="table-shell overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                          <th className="px-3 py-2 text-left">Projeto</th>
                          <th className="px-3 py-2 text-right">Débitos</th>
                          <th className="px-3 py-2 text-right">Créditos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dimQ.data.projects.map((p) => (
                          <tr key={p.id} className="border-b border-line/60">
                            <td className="px-3 py-2">{p.code} — {p.name}</td>
                            <td className="px-3 py-2 text-right font-mono">{fmtMoney(p.debit)}</td>
                            <td className="px-3 py-2 text-right font-mono">{fmtMoney(p.credit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
