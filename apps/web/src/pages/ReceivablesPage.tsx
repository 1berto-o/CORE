import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';
import { brl } from '../lib/money';

type Receivable = {
  id: string;
  number: string;
  status: string;
  dueDate: string;
  openAmount: string;
  originalAmount: string;
  partner?: { legalName: string };
};

const STATUSES = ['', 'OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED'];

export function ReceivablesPage() {
  const [status, setStatus] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['receivables', status],
    queryFn: () => {
      const q = status ? `?status=${encodeURIComponent(status)}` : '';
      return api<{ data: Receivable[] }>(`/receivables${q}`);
    },
  });

  return (
    <div>
      <PageHeader title="Contas a receber" description="Títulos de clientes e recebíveis." />
      <div className="mb-4">
        <label className="label">Status</label>
        <select className="input max-w-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todos</option>
          {STATUSES.filter(Boolean).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum título a receber" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Cliente</th>
                <th>Vencimento</th>
                <th>Status</th>
                <th>Em aberto</th>
                <th>Original</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="text-accent-strong hover:underline" to={`/receivables/${r.id}`}>
                      {r.number}
                    </Link>
                  </td>
                  <td>{r.partner?.legalName || '—'}</td>
                  <td>{new Date(r.dueDate).toLocaleDateString('pt-BR')}</td>
                  <td className="font-mono text-xs">{r.status}</td>
                  <td>{brl(r.openAmount)}</td>
                  <td>{brl(r.originalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}