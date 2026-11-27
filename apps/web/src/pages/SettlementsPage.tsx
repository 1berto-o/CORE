import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { brl } from '../lib/money';

type Settlement = {
  id: string;
  number: string;
  kind: string;
  postedAt: string;
  totalAmount: string;
  reversesId?: string | null;
  financeAccount?: { code: string; name: string };
};

export function SettlementsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [reverseId, setReverseId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const list = useQuery({
    queryKey: ['finance-settlements'],
    queryFn: () => api<Settlement[]>('/finance-settlements'),
  });

  const reverse = useMutation({
    mutationFn: (id: string) =>
      api(`/finance-settlements/${id}/reverse`, {
        method: 'POST',
        body: { reason, idempotencyKey: `ui-rev-${Date.now()}` },
      }),
    onSuccess: async () => {
      setReverseId(null);
      setReason('');
      await qc.invalidateQueries({ queryKey: ['finance-settlements'] });
      await qc.invalidateQueries({ queryKey: ['finance-dash'] });
      await qc.invalidateQueries({ queryKey: ['payables'] });
      await qc.invalidateQueries({ queryKey: ['receivables'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const canReverse = hasPermission('finance.reversal');

  return (
    <div>
      <PageHeader title="Liquidações" description="Pagamentos e recebimentos lançados." />
      <ErrorBanner message={error} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma liquidação" /> : null}
      {list.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Tipo</th>
                <th>Conta</th>
                <th>Valor</th>
                <th>Lançado em</th>
                {canReverse ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.map((s) => (
                <tr key={s.id}>
                  <td>{s.number}</td>
                  <td className="font-mono text-xs">{s.kind}</td>
                  <td>
                    {s.financeAccount ? `${s.financeAccount.code} — ${s.financeAccount.name}` : '—'}
                  </td>
                  <td>{brl(s.totalAmount)}</td>
                  <td>{new Date(s.postedAt).toLocaleString('pt-BR')}</td>
                  {canReverse ? (
                    <td>
                      {s.kind !== 'REVERSAL' && !s.reversesId ? (
                        <button
                          className="btn-danger text-xs"
                          type="button"
                          onClick={() => {
                            setError(null);
                            setReason('');
                            setReverseId(s.id);
                          }}
                        >
                          Estornar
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

      <Modal open={!!reverseId} title="Estornar liquidação" onClose={() => setReverseId(null)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Motivo</label>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button
            className="btn-danger w-full"
            type="button"
            disabled={reverse.isPending || !reason.trim()}
            onClick={() => {
              if (!reverseId) return;
              if (!confirm('Confirmar estorno desta liquidação?')) return;
              setError(null);
              reverse.mutate(reverseId);
            }}
          >
            Confirmar estorno
          </button>
        </div>
      </Modal>
    </div>
  );
}