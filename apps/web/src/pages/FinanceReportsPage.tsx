import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { LoadingBlock, PageHeader } from '../components/ui';
import { brl } from '../lib/money';

type AgingRow = { bucket: string; count: number; amount: string };

type Dash = {
  totalReceivable: string;
  totalPayable: string;
  cashBalance: string;
  receiptsPosted: string;
  paymentsPosted: string;
  projectedCash: string;
};

export function FinanceReportsPage() {
  const dash = useQuery({
    queryKey: ['finance-dash'],
    queryFn: () => api<Dash>('/finance/dashboard'),
  });
  const agingRecv = useQuery({
    queryKey: ['aging-recv'],
    queryFn: () => api<AgingRow[]>('/finance/aging/receivables'),
  });
  const agingPay = useQuery({
    queryKey: ['aging-pay'],
    queryFn: () => api<AgingRow[]>('/finance/aging/payables'),
  });

  const loading = dash.isLoading || agingRecv.isLoading || agingPay.isLoading;
  if (loading) return <LoadingBlock />;

  const d = dash.data;

  return (
    <div>
      <PageHeader title="Relatórios financeiros" description="Aging e resumo do período (dashboard)." />
      {d ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Saldo', brl(d.cashBalance)],
            ['Recebimentos lançados', brl(d.receiptsPosted)],
            ['Pagamentos lançados', brl(d.paymentsPosted)],
            ['A receber', brl(d.totalReceivable)],
            ['A pagar', brl(d.totalPayable)],
            ['Caixa projetado', brl(d.projectedCash)],
          ].map(([label, value]) => (
            <div key={String(label)} className="card-panel p-4">
              <div className="text-xs uppercase tracking-wide text-ink-faint">{label}</div>
              <div className="mt-2 font-display text-xl">{value}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <AgingTable title="Aging — contas a receber" rows={agingRecv.data || []} />
        <AgingTable title="Aging — contas a pagar" rows={agingPay.data || []} />
      </div>
    </div>
  );
}

function AgingTable({ title, rows }: { title: string; rows: AgingRow[] }) {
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
          {rows.map((r) => (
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