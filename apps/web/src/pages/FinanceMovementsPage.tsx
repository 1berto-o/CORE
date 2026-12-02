import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Account = { id: string; code: string; name: string };
type Movement = {
  id: string;
  type: string;
  amount: string;
  resultingBalance: string;
  postedAt: string;
  description?: string | null;
  financeAccount?: { code: string; name: string };
};

export function FinanceMovementsPage() {
  const [accountId, setAccountId] = useState('');
  const accounts = useQuery({
    queryKey: ['finance-accounts'],
    queryFn: () => api<Account[]>('/finance-accounts'),
  });

  const movements = useQuery({
    queryKey: ['finance-movements', accountId],
    queryFn: () => {
      const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
      return api<{ data: Movement[] }>(`/finance-movements${q}`);
    },
  });

  return (
    <div>
      <PageHeader title="Razão financeira" description="Movimentos de caixa por conta." />
      <div className="mb-4 max-w-md">
        <label className="label">Filtrar conta</label>
        <Select
          ariaLabel="Filtrar conta"
          value={accountId}
          onChange={setAccountId}
          loading={accounts.isLoading}
          options={[
            { value: '', label: 'Todas' },
            ...(accounts.data || []).map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
          ]}
        />
      </div>
      {movements.isLoading ? <LoadingBlock /> : null}
      {!movements.isLoading && !movements.data?.data?.length ? (
        <EmptyState title="Nenhum movimento" />
      ) : null}
      {movements.data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Conta</th>
                <th>Tipo</th>
                <th>Valor</th>
                <th>Saldo após</th>
                <th>Descrição</th>
              </tr>
            </thead>
            <tbody>
              {movements.data.data.map((m) => (
                <tr key={m.id}>
                  <td>{new Date(m.postedAt).toLocaleString('pt-BR')}</td>
                  <td>
                    {m.financeAccount ? `${m.financeAccount.code} — ${m.financeAccount.name}` : '—'}
                  </td>
                  <td className="font-mono text-xs">{m.type}</td>
                  <td>{brl(m.amount)}</td>
                  <td>{brl(m.resultingBalance)}</td>
                  <td>{m.description || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}