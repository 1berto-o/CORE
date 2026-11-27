import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { LoadingBlock, PageHeader } from '../components/ui';
import { brl } from '../lib/money';

type Dash = {
  totalReceivable: string;
  totalPayable: string;
  cashBalance: string;
  overdueReceivable: string;
  overdueReceivableCount: number;
  overduePayable: string;
  overduePayableCount: number;
  receiptsPosted: string;
  paymentsPosted: string;
  projectedCash: string;
};

type AgingRow = { bucket: string; count: number; amount: string };

const LINKS = [
  { to: '/payables', label: 'Contas a pagar', perm: 'payables.read' },
  { to: '/receivables', label: 'Contas a receber', perm: 'receivables.read' },
  { to: '/finance-settlements', label: 'Liquidações', perm: 'payables.read' },
  { to: '/finance-accounts', label: 'Contas financeiras', perm: 'finance_accounts.read' },
  { to: '/finance-transfers', label: 'Transferências', perm: 'finance_transfers.manage' },
  { to: '/finance-movements', label: 'Razão / movimentos', perm: 'finance_ledger.read' },
  { to: '/finance-reconciliation', label: 'Conciliação', perm: 'finance.reconcile' },
  { to: '/finance-reports', label: 'Relatórios', perm: 'finance.reports.read' },
] as const;

export function FinanceDashboardPage() {
  const { hasPermission } = useAuth();
  const dash = useQuery({
    queryKey: ['finance-dash'],
    queryFn: () => api<Dash>('/finance/dashboard'),
  });
  const agingRecv = useQuery({
    queryKey: ['aging-recv'],
    queryFn: () => api<AgingRow[]>('/finance/aging/receivables'),
    enabled: hasPermission('finance.reports.read'),
  });
  const agingPay = useQuery({
    queryKey: ['aging-pay'],
    queryFn: () => api<AgingRow[]>('/finance/aging/payables'),
    enabled: hasPermission('finance.reports.read'),
  });

  if (dash.isLoading) return <LoadingBlock />;
  if (!dash.data) return null;
  const d = dash.data;

  const cards: Array<[string, string]> = [
    ['Saldo em caixa', brl(d.cashBalance)],
    ['A receber', brl(d.totalReceivable)],
    ['A pagar', brl(d.totalPayable)],
    ['Caixa projetado', brl(d.projectedCash)],
    ['Vencido (receber)', `${brl(d.overdueReceivable)} · ${d.overdueReceivableCount} títulos`],
    ['Vencido (pagar)', `${brl(d.overduePayable)} · ${d.overduePayableCount} títulos`],
    ['Recebimentos lançados', brl(d.receiptsPosted)],
    ['Pagamentos lançados', brl(d.paymentsPosted)],
  ];

  const visibleLinks = LINKS.filter((l) => hasPermission(l.perm));

  return (
    <div>
      <PageHeader title="Financeiro" description="Visão consolidada de caixa, títulos e liquidações." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="card-panel p-4">
            <div className="text-xs uppercase tracking-wide text-ink-faint">{label}</div>
            <div className="mt-2 font-display text-xl">{value}</div>
          </div>
        ))}
      </div>

      {visibleLinks.length ? (
        <div className="mb-6 flex flex-wrap gap-2">
          {visibleLinks.map((l) => (
            <Link key={l.to} to={l.to} className="btn-secondary text-sm">
              {l.label}
            </Link>
          ))}
        </div>
      ) : null}

      {hasPermission('finance.reports.read') ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <AgingTable title="Aging — a receber" loading={agingRecv.isLoading} rows={agingRecv.data} />
          <AgingTable title="Aging — a pagar" loading={agingPay.isLoading} rows={agingPay.data} />
        </div>
      ) : null}
    </div>
  );
}

function AgingTable({
  title,
  loading,
  rows,
}: {
  title: string;
  loading: boolean;
  rows?: AgingRow[];
}) {
  if (loading) return <LoadingBlock />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th colSpan={3}>{title}</th>
          </tr>
          <tr>
            <th>Faixa (dias)</th>
            <th>Títulos</th>
            <th>Valor em aberto</th>
          </tr>
        </thead>
        <tbody>
          {(rows || []).map((r) => (
            <tr key={r.bucket}>
              <td>{r.bucket}</td>
              <td>{r.count}</td>
              <td>{brl(r.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}