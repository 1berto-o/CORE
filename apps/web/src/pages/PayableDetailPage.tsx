import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';
import { brl } from '../lib/money';

type Account = { id: string; code: string; name: string; type: string; status: string };

type Detail = {
  id: string;
  number: string;
  status: string;
  dueDate: string;
  issueDate: string;
  openAmount: string;
  originalAmount: string;
  paidAmount: string;
  partner?: { legalName: string; document?: string };
  category?: { name: string } | null;
  history: Array<{ fromStatus?: string; toStatus: string; reason?: string; createdAt: string }>;
  allocations: Array<{ amount: string; settlement?: { number: string; kind: string } }>;
};

export function PayableDetailPage() {
  const { id = '' } = useParams();
  const { session, hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['payable', id],
    queryFn: () => api<Detail>(`/payables/${id}`),
    enabled: !!id,
  });

  const accounts = useQuery({
    queryKey: ['finance-accounts'],
    queryFn: () => api<Account[]>('/finance-accounts'),
    enabled: payOpen,
  });

  const pay = useMutation({
    mutationFn: async () => {
      const companyId = session?.context.companyId;
      if (!companyId) throw new Error('Selecione uma empresa no contexto');
      const total = Number(amount);
      if (!accountId || total <= 0) throw new Error('Conta e valor obrigatórios');
      return api('/finance-settlements', {
        method: 'POST',
        body: {
          companyId,
          financeAccountId: accountId,
          kind: 'PAYMENT',
          totalAmount: total,
          allocations: [{ payableId: id, amount: total }],
          idempotencyKey: `ui-set-${Date.now()}`,
        },
      });
    },
    onSuccess: async () => {
      setPayOpen(false);
      await qc.invalidateQueries({ queryKey: ['payable', id] });
      await qc.invalidateQueries({ queryKey: ['payables'] });
      await qc.invalidateQueries({ queryKey: ['finance-settlements'] });
      await qc.invalidateQueries({ queryKey: ['finance-dash'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  if (isLoading) return <LoadingBlock />;
  if (!data) return <div className="text-ink-muted">Título não encontrado</div>;

  const canPay =
    hasPermission('payables.pay') &&
    !['SETTLED', 'CANCELLED'].includes(data.status) &&
    Number(data.openAmount) > 0;

  return (
    <div>
      <PageHeader
        title={`A pagar ${data.number}`}
        description={`Status: ${data.status}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn-secondary" to="/payables">
              Voltar
            </Link>
            {canPay ? (
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  setAmount(String(data.openAmount));
                  setError(null);
                  setPayOpen(true);
                }}
              >
                Registrar pagamento
              </button>
            ) : null}
          </div>
        }
      />
      <ErrorBanner message={error} />
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Fornecedor</div>
          <div className="mt-1 font-medium">{data.partner?.legalName || '—'}</div>
        </div>
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Vencimento</div>
          <div className="mt-1">{new Date(data.dueDate).toLocaleDateString('pt-BR')}</div>
        </div>
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Em aberto</div>
          <div className="mt-1 font-display text-xl">{brl(data.openAmount)}</div>
        </div>
      </div>
      <div className="mb-6 table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Original</th>
              <th>Pago</th>
              <th>Emissão</th>
              <th>Categoria</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{brl(data.originalAmount)}</td>
              <td>{brl(data.paidAmount)}</td>
              <td>{new Date(data.issueDate).toLocaleDateString('pt-BR')}</td>
              <td>{data.category?.name || '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {data.allocations?.length ? (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Liquidações</h2>
          <div className="mb-6 table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Liquidação</th>
                  <th>Tipo</th>
                  <th>Valor</th>
                </tr>
              </thead>
              <tbody>
                {data.allocations.map((a, i) => (
                  <tr key={i}>
                    <td>{a.settlement?.number || '—'}</td>
                    <td className="font-mono text-xs">{a.settlement?.kind}</td>
                    <td>{brl(a.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Histórico</h2>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Quando</th>
              <th>De</th>
              <th>Para</th>
              <th>Motivo</th>
            </tr>
          </thead>
          <tbody>
            {data.history.map((h, i) => (
              <tr key={i}>
                <td>{new Date(h.createdAt).toLocaleString('pt-BR')}</td>
                <td>{h.fromStatus || '—'}</td>
                <td>{h.toStatus}</td>
                <td>{h.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={payOpen} title="Registrar pagamento" onClose={() => setPayOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Conta financeira</label>
            <Select
              ariaLabel="Conta financeira"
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
            <label className="label">Valor</label>
            <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <button
            className="btn-primary w-full"
            type="button"
            disabled={pay.isPending}
            onClick={() => {
              if (!confirm('Confirmar pagamento deste título?')) return;
              setError(null);
              pay.mutate();
            }}
          >
            Confirmar pagamento
          </button>
        </div>
      </Modal>
    </div>
  );
}