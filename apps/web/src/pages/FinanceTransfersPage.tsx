import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Account = { id: string; code: string; name: string };
type Transfer = {
  id: string;
  number: string;
  amount: string;
  postedAt: string;
  notes?: string | null;
  fromAccount?: { code: string; name: string };
  toAccount?: { code: string; name: string };
};

export function FinanceTransfersPage() {
  const { session, hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');

  const list = useQuery({
    queryKey: ['finance-transfers'],
    queryFn: () => api<Transfer[]>('/finance-transfers'),
  });

  const accounts = useQuery({
    queryKey: ['finance-accounts'],
    queryFn: () => api<Account[]>('/finance-accounts'),
    enabled: open,
  });

  const create = useMutation({
    mutationFn: () => {
      const companyId = session?.context.companyId;
      if (!companyId) throw new Error('Selecione uma empresa no contexto');
      return api('/finance-transfers', {
        method: 'POST',
        body: {
          companyId,
          fromAccountId: fromId,
          toAccountId: toId,
          amount: Number(amount),
          notes: notes || undefined,
          idempotencyKey: `ui-xfer-${Date.now()}`,
        },
      });
    },
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['finance-transfers'] });
      await qc.invalidateQueries({ queryKey: ['finance-accounts'] });
      await qc.invalidateQueries({ queryKey: ['finance-movements'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const canManage = hasPermission('finance_transfers.manage');

  return (
    <div>
      <PageHeader
        title="Transferências"
        description="Movimentação entre contas financeiras."
        actions={
          canManage ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova transferência
            </button>
          ) : null
        }
      />
      <ErrorBanner message={error} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma transferência" /> : null}
      {list.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>De</th>
                <th>Para</th>
                <th>Valor</th>
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((t) => (
                <tr key={t.id}>
                  <td>{t.number}</td>
                  <td>{t.fromAccount ? `${t.fromAccount.code} — ${t.fromAccount.name}` : '—'}</td>
                  <td>{t.toAccount ? `${t.toAccount.code} — ${t.toAccount.name}` : '—'}</td>
                  <td>{brl(t.amount)}</td>
                  <td>{new Date(t.postedAt).toLocaleString('pt-BR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova transferência" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Conta origem</label>
            <Select
              ariaLabel="Conta origem"
              value={fromId}
              onChange={setFromId}
              loading={accounts.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(accounts.data || []).map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
              ]}
            />
          </div>
          <div>
            <label className="label">Conta destino</label>
            <Select
              ariaLabel="Conta destino"
              value={toId}
              onChange={setToId}
              loading={accounts.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(accounts.data || []).map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
              ]}
            />
          </div>
          <div>
            <label className="label">Valor</label>
            <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="label">Observações</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <button
            className="btn-primary w-full"
            type="button"
            disabled={create.isPending}
            onClick={() => { setError(null); create.mutate(); }}
          >
            Confirmar transferência
          </button>
        </div>
      </Modal>
    </div>
  );
}