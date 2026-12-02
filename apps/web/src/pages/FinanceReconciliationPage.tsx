import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Account = { id: string; code: string; name: string };
type Movement = { id: string; type: string; amount: string; postedAt: string; description?: string | null };

type StmtLine = {
  id: string;
  postedAt: string;
  amount: string;
  description?: string | null;
  status: string;
  financeAccountId: string;
  matches: Array<{ id: string; amount: string; financeMovementId: string }>;
};

export function FinanceReconciliationPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [matchLine, setMatchLine] = useState<StmtLine | null>(null);
  const [accountId, setAccountId] = useState('');
  const [postedAt, setPostedAt] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [movementId, setMovementId] = useState('');
  const [matchAmount, setMatchAmount] = useState('');

  const lines = useQuery({
    queryKey: ['bank-statements'],
    queryFn: () => api<StmtLine[]>('/bank-statements'),
  });

  const accounts = useQuery({
    queryKey: ['finance-accounts'],
    queryFn: () => api<Account[]>('/finance-accounts'),
    enabled: createOpen || !!matchLine,
  });

  const movements = useQuery({
    queryKey: ['finance-movements', matchLine?.financeAccountId],
    queryFn: () =>
      api<{ data: Movement[] }>(
        `/finance-movements?accountId=${encodeURIComponent(matchLine!.financeAccountId)}`,
      ),
    enabled: !!matchLine,
  });

  const createLine = useMutation({
    mutationFn: () =>
      api('/bank-statements', {
        method: 'POST',
        body: {
          financeAccountId: accountId,
          postedAt,
          amount: Number(amount),
          description: description || undefined,
        },
      }),
    onSuccess: async () => {
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ['bank-statements'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const match = useMutation({
    mutationFn: () =>
      api(`/bank-statements/${matchLine!.id}/match`, {
        method: 'POST',
        body: { financeMovementId: movementId, amount: Number(matchAmount) },
      }),
    onSuccess: async () => {
      setMatchLine(null);
      await qc.invalidateQueries({ queryKey: ['bank-statements'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const canReconcile = hasPermission('finance.reconcile');

  return (
    <div>
      <PageHeader
        title="Conciliação bancária"
        description="Linhas de extrato e vínculo com movimentos."
        actions={
          canReconcile ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setCreateOpen(true); }}>
              Nova linha de extrato
            </button>
          ) : null
        }
      />
      <ErrorBanner message={error} />
      {lines.isLoading ? <LoadingBlock /> : null}
      {!lines.isLoading && !lines.data?.length ? <EmptyState title="Nenhuma linha de extrato" /> : null}
      {lines.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Valor</th>
                <th>Descrição</th>
                <th>Status</th>
                <th>Matches</th>
                {canReconcile ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {lines.data.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.postedAt).toLocaleString('pt-BR')}</td>
                  <td>{brl(l.amount)}</td>
                  <td>{l.description || '—'}</td>
                  <td className="font-mono text-xs">{l.status}</td>
                  <td>{l.matches?.length || 0}</td>
                  {canReconcile ? (
                    <td>
                      {l.status !== 'MATCHED' ? (
                        <button
                          className="btn-secondary text-xs"
                          type="button"
                          onClick={() => {
                            setError(null);
                            setMovementId('');
                            setMatchAmount(String(l.amount));
                            setMatchLine(l);
                          }}
                        >
                          Conciliar
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={createOpen} title="Linha de extrato" onClose={() => setCreateOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Conta</label>
            <Select
              ariaLabel="Conta"
              value={accountId}
              onChange={setAccountId}
              loading={accounts.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(accounts.data || []).map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
              ]}
            />
          </div>
          <div>
            <label className="label">Data (ISO)</label>
            <input className="input" value={postedAt} onChange={(e) => setPostedAt(e.target.value)} placeholder="2025-01-15T12:00:00.000Z" />
          </div>
          <div>
            <label className="label">Valor</label>
            <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="label">Descrição</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <button
            className="btn-primary w-full"
            type="button"
            disabled={createLine.isPending}
            onClick={() => { setError(null); createLine.mutate(); }}
          >
            Salvar linha
          </button>
        </div>
      </Modal>

      <Modal open={!!matchLine} title="Conciliar linha" onClose={() => setMatchLine(null)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            Linha: {matchLine ? brl(matchLine.amount) : ''} ·{' '}
            {matchLine ? new Date(matchLine.postedAt).toLocaleDateString('pt-BR') : ''}
          </p>
          <div>
            <label className="label">Movimento financeiro</label>
            <Select
              ariaLabel="Movimento financeiro"
              value={movementId}
              onChange={setMovementId}
              loading={movements.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(movements.data?.data || []).map((m) => ({
                  value: m.id,
                  label: `${new Date(m.postedAt).toLocaleDateString('pt-BR')} · ${m.type} · ${brl(m.amount)} · ${m.description || m.id.slice(0, 8)}`,
                })),
              ]}
            />
          </div>
          <div>
            <label className="label">Valor conciliado</label>
            <input className="input" value={matchAmount} onChange={(e) => setMatchAmount(e.target.value)} />
          </div>
          <button
            className="btn-primary w-full"
            type="button"
            disabled={match.isPending}
            onClick={() => {
              if (!confirm('Confirmar conciliação?')) return;
              setError(null);
              match.mutate();
            }}
          >
            Vincular
          </button>
        </div>
      </Modal>
    </div>
  );
}