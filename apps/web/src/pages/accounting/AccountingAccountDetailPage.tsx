import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDate, fmtMoney, InfoCard, Section, StatusPill } from '../../components/module-ui';
import { ACCOUNT_TYPE_LABELS, AccountingAccountItem } from './accounting-types';

interface AccountDetailsResponse {
  account: AccountingAccountItem & {
    chart: { id: string; code: string; name: string };
    parent?: { id: string; code: string; name: string } | null;
    children: Array<{ id: string; code: string; name: string; isAnalytical: boolean; status: string }>;
  };
  recentLines: Array<{
    id: string;
    nature: 'DEBIT' | 'CREDIT';
    amount: string;
    memo?: string | null;
    entry: {
      id: string;
      number: string;
      competenceDate: string;
      memo: string;
      status: string;
      sourceDocType?: string | null;
      sourceDocNumber?: string | null;
      journal: { code: string; name: string };
    };
  }>;
  balances: Array<{
    id: string;
    openingDebit: string;
    openingCredit: string;
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
    period: { id: string; code: string; name: string; status: string };
  }>;
}

export function AccountingAccountDetailPage() {
  const { id } = useParams<{ id: string }>();

  const q = useQuery({
    queryKey: ['accounting-account-detail', id],
    queryFn: () => api<AccountDetailsResponse>(`/accounting/accounts/${id}`),
    enabled: Boolean(id),
  });

  if (q.isLoading) return <LoadingBlock />;
  if (q.isError) return <ErrorBanner message={queryErrorMessage(q.error)} />;
  if (!q.data) return <EmptyState title="Conta contábil não encontrada" />;

  const { account, recentLines, balances } = q.data;

  return (
    <div>
      <PageHeader
        eyebrow={`Plano ${account.chart.code} · Nível ${account.level}`}
        title={`${account.code} — ${account.name}`}
        description={account.description || 'Detalhamento cadastral, saldos por período e histórico analítico de movimentações.'}
        actions={
          <div className="flex gap-2">
            <Link className="btn-secondary" to="/accounting/charts">
              Voltar ao Plano
            </Link>
            {account.isAnalytical ? (
              <Link className="btn-primary" to={`/accounting/reports?tab=ledger&accountId=${account.id}`}>
                Abrir no Razão
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <InfoCard label="Tipo" value={ACCOUNT_TYPE_LABELS[account.accountType] || account.accountType} />
        <InfoCard label="Natureza" value={account.nature === 'DEBIT' ? 'Devedora (D)' : 'Credora (C)'} />
        <InfoCard label="Classe" value={account.isAnalytical ? 'Analítica (aceita lançamentos)' : 'Sintética (totalizadora)'} />
        <InfoCard label="Status" value={<StatusPill status={account.status} />} />
      </div>

      {account.parent ? (
        <div className="mb-5 text-xs text-ink-muted">
          Conta pai:{' '}
          <Link to={`/accounting/accounts/${account.parent.id}`} className="text-accent hover:underline">
            {account.parent.code} — {account.parent.name}
          </Link>
        </div>
      ) : null}

      {account.children.length > 0 ? (
        <Section title="Subcontas Diretas">
          <div className="table-shell overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                  <th className="px-4 py-2">Código</th>
                  <th className="px-4 py-2">Nome</th>
                  <th className="px-4 py-2">Classe</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {account.children.map((ch) => (
                  <tr key={ch.id} className="border-b border-line/60">
                    <td className="px-4 py-2 font-mono text-xs">{ch.code}</td>
                    <td className="px-4 py-2">
                      <Link className="text-accent hover:underline" to={`/accounting/accounts/${ch.id}`}>
                        {ch.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-xs">{ch.isAnalytical ? 'Analítica' : 'Sintética'}</td>
                    <td className="px-4 py-2">
                      <StatusPill status={ch.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      <Section title="Saldos Materializados por Período">
        {balances.length === 0 ? (
          <EmptyState title="Sem movimentações materializadas" hint="Esta conta ainda não recebeu lançamentos contabilizados." />
        ) : (
          <div className="table-shell overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                  <th className="px-4 py-2">Período</th>
                  <th className="px-4 py-2 text-right">Saldo Inicial D</th>
                  <th className="px-4 py-2 text-right">Saldo Inicial C</th>
                  <th className="px-4 py-2 text-right">Débitos</th>
                  <th className="px-4 py-2 text-right">Créditos</th>
                  <th className="px-4 py-2 text-right">Saldo Final D</th>
                  <th className="px-4 py-2 text-right">Saldo Final C</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b) => (
                  <tr key={b.id} className="border-b border-line/60">
                    <td className="px-4 py-2 text-xs font-medium">{b.period.code}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.openingDebit)}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.openingCredit)}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.periodDebit)}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.periodCredit)}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.closingDebit)}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtMoney(b.closingCredit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Últimos Lançamentos Contabilizados">
        {recentLines.length === 0 ? (
          <EmptyState title="Nenhuma movimentação registrada" />
        ) : (
          <div className="table-shell overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                  <th className="px-4 py-2">Competência</th>
                  <th className="px-4 py-2">Lançamento</th>
                  <th className="px-4 py-2">Diário</th>
                  <th className="px-4 py-2">Histórico</th>
                  <th className="px-4 py-2 text-right">Débito</th>
                  <th className="px-4 py-2 text-right">Crédito</th>
                </tr>
              </thead>
              <tbody>
                {recentLines.map((l) => (
                  <tr key={l.id} className="border-b border-line/60">
                    <td className="px-4 py-2 text-xs">{fmtDate(l.entry.competenceDate)}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      <Link className="text-accent hover:underline" to={`/accounting/entries/${l.entry.id}`}>
                        {l.entry.number}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-xs">{l.entry.journal.code}</td>
                    <td className="px-4 py-2 text-xs text-ink-muted">{l.memo || l.entry.memo}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {l.nature === 'DEBIT' ? fmtMoney(l.amount) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {l.nature === 'CREDIT' ? fmtMoney(l.amount) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
