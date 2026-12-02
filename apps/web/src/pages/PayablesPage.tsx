import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Payable = {
  id: string;
  number: string;
  status: string;
  dueDate: string;
  openAmount: string;
  originalAmount: string;
  partner?: { legalName: string };
  category?: { name: string } | null;
};

const STATUSES = ['', 'OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED'];

export function PayablesPage() {
  const [status, setStatus] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['payables', status],
    queryFn: () => {
      const q = status ? `?status=${encodeURIComponent(status)}` : '';
      return api<{ data: Payable[] }>(`/payables${q}`);
    },
  });

  return (
    <div>
      <PageHeader title="Contas a pagar" description="Títulos de fornecedores e obrigações." />
      <div className="mb-4 max-w-xs">
        <label className="label">Status</label>
        <Select
          ariaLabel="Filtrar status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Todos' },
            ...STATUSES.filter(Boolean).map((s) => ({ value: s, label: s })),
          ]}
        />
      </div>
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum título a pagar" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Fornecedor</th>
                <th>Vencimento</th>
                <th>Status</th>
                <th>Em aberto</th>
                <th>Original</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link className="text-accent-strong hover:underline" to={`/payables/${p.id}`}>
                      {p.number}
                    </Link>
                  </td>
                  <td>{p.partner?.legalName || '—'}</td>
                  <td>{new Date(p.dueDate).toLocaleDateString('pt-BR')}</td>
                  <td className="font-mono text-xs">{p.status}</td>
                  <td>{brl(p.openAmount)}</td>
                  <td>{brl(p.originalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}