import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Account = {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  institution?: string | null;
  currentBalance: string;
};

export function FinanceAccountsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'BANK' | 'CASH' | 'WALLET'>('BANK');
  const [institution, setInstitution] = useState('');
  const [opening, setOpening] = useState('0');

  const list = useQuery({
    queryKey: ['finance-accounts'],
    queryFn: () => api<Account[]>('/finance-accounts'),
  });

  const create = useMutation({
    mutationFn: () =>
      api('/finance-accounts', {
        method: 'POST',
        body: {
          code,
          name,
          type,
          institution: institution || undefined,
          openingBalance: Number(opening) || 0,
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      setCode('');
      setName('');
      await qc.invalidateQueries({ queryKey: ['finance-accounts'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const canManage = hasPermission('finance_accounts.manage');

  return (
    <div>
      <PageHeader
        title="Contas financeiras"
        description="Caixa, bancos e carteiras."
        actions={
          canManage ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova conta
            </button>
          ) : null
        }
      />
      <ErrorBanner message={error} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma conta" /> : null}
      {list.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Instituição</th>
                <th>Saldo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono text-xs">{a.code}</td>
                  <td>{a.name}</td>
                  <td className="font-mono text-xs">{a.type}</td>
                  <td>{a.institution || '—'}</td>
                  <td>{brl(a.currentBalance)}</td>
                  <td className="font-mono text-xs">{a.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova conta financeira" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Código</label>
            <input className="input" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div>
            <label className="label">Nome</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Tipo</label>
            <Select
              ariaLabel="Tipo"
              value={type}
              onChange={(v) => setType(v as typeof type)}
              options={[
                { value: 'BANK', label: 'BANCO' },
                { value: 'CASH', label: 'CAIXA' },
                { value: 'WALLET', label: 'CARTEIRA' },
              ]}
            />
          </div>
          <div>
            <label className="label">Instituição</label>
            <input className="input" value={institution} onChange={(e) => setInstitution(e.target.value)} />
          </div>
          <div>
            <label className="label">Saldo inicial</label>
            <input className="input" value={opening} onChange={(e) => setOpening(e.target.value)} />
          </div>
          <button
            className="btn-primary w-full"
            type="button"
            disabled={create.isPending}
            onClick={() => { setError(null); create.mutate(); }}
          >
            Criar conta
          </button>
        </div>
      </Modal>
    </div>
  );
}