import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';

type Detail = {
  id: string;
  number: string;
  status: string;
  totalAmount: string;
  subtotalAmount: string;
  partnerSnapshot: Record<string, unknown>;
  quotation?: { id: string; number: string } | null;
  items: Array<{
    lineNumber: number;
    itemCode: string;
    itemName: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }>;
  history: Array<{ toStatus: string; fromStatus?: string; reason?: string; createdAt: string }>;
};

export function SalesOrderDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['sales-order', id],
    queryFn: () => api<Detail>(`/sales-orders/${id}`),
    enabled: !!id,
  });

  const act = useMutation({
    mutationFn: (action: string) => api(`/sales-orders/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sales-order', id] });
      await qc.invalidateQueries({ queryKey: ['sales-orders'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  if (isLoading) return <LoadingBlock />;
  if (!data) return <div className="text-ink-muted">Pedido não encontrado</div>;

  return (
    <div>
      <PageHeader
        title={`Pedido ${data.number}`}
        description={`Status: ${data.status}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn-secondary" to="/sales-orders">
              Voltar
            </Link>
            {hasPermission('sales_orders.update') && data.status === 'DRAFT' ? (
              <button className="btn-secondary" type="button" onClick={() => act.mutate('submit')}>
                Enviar aprovação
              </button>
            ) : null}
            {hasPermission('sales_orders.approve') && data.status === 'PENDING_APPROVAL' ? (
              <button className="btn-primary" type="button" onClick={() => act.mutate('approve')}>
                Aprovar
              </button>
            ) : null}
            {hasPermission('sales_orders.confirm') && data.status === 'APPROVED' ? (
              <button className="btn-primary" type="button" onClick={() => act.mutate('confirm')}>
                Confirmar
              </button>
            ) : null}
            {hasPermission('sales_orders.cancel') &&
            !['COMPLETED', 'CANCELLED'].includes(data.status) ? (
              <button
                className="btn-danger"
                type="button"
                onClick={() => {
                  if (confirm('Cancelar este pedido?')) act.mutate('cancel');
                }}
              >
                Cancelar
              </button>
            ) : null}
          </div>
        }
      />
      <ErrorBanner message={error} />
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Cliente</div>
          <div className="mt-1 font-medium">{String(data.partnerSnapshot.legalName || '—')}</div>
        </div>
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Orçamento origem</div>
          <div className="mt-1">
            {data.quotation ? (
              <Link className="text-accent-strong" to={`/quotations/${data.quotation.id}`}>
                {data.quotation.number}
              </Link>
            ) : (
              '—'
            )}
          </div>
        </div>
        <div className="card-panel p-4 text-sm">
          <div className="text-ink-faint">Total</div>
          <div className="mt-1 font-display text-xl">{data.totalAmount}</div>
        </div>
      </div>
      <div className="mb-6 table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>Qtd</th>
              <th>Preço</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((i) => (
              <tr key={i.lineNumber}>
                <td>{i.lineNumber}</td>
                <td>
                  {i.itemCode} — {i.itemName}
                </td>
                <td>{i.quantity}</td>
                <td>{i.unitPrice}</td>
                <td>{i.lineTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
            {data.history.map((h, idx) => (
              <tr key={idx}>
                <td>{new Date(h.createdAt).toLocaleString('pt-BR')}</td>
                <td>{h.fromStatus || '—'}</td>
                <td>{h.toStatus}</td>
                <td>{h.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
