import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';

type Detail = {
  id: string; number: string; status: string; totalAmount: string;
  items: Array<{ id: string; itemCode: string; itemName: string; quantity: string; quantityReceived: string; unitPrice: string }>;
  history: Array<{ toStatus: string; createdAt: string }>;
  partner?: { legalName: string };
};

export function PurchaseOrderDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string|null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['po', id], queryFn: () => api<Detail>(`/purchase-orders/${id}`), enabled: !!id });
  const act = useMutation({
    mutationFn: (action: string) => api(`/purchase-orders/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['po', id] }); },
    onError: (e: Error) => setError(e.message),
  });
  if (isLoading) return <LoadingBlock />;
  if (!data) return null;
  return (
    <div>
      <PageHeader title={`Pedido ${data.number}`} description={`${data.partner?.legalName || ''} · ${data.status}`}
        actions={<div className="flex flex-wrap gap-2">
          <Link className="btn-secondary" to="/purchase-orders">Voltar</Link>
          {hasPermission('purchase_orders.update') && data.status === 'DRAFT' ? <button className="btn-secondary" type="button" onClick={() => act.mutate('submit')}>Enviar aprovação</button> : null}
          {hasPermission('purchase_orders.approve') && data.status === 'PENDING_APPROVAL' ? <button className="btn-primary" type="button" onClick={() => act.mutate('approve')}>Aprovar</button> : null}
          {hasPermission('purchase_orders.send') && data.status === 'APPROVED' ? <button className="btn-primary" type="button" onClick={() => act.mutate('send')}>Enviar fornecedor</button> : null}
          {hasPermission('goods_receipts.create') && ['SENT','PARTIALLY_RECEIVED'].includes(data.status) ? <Link className="btn-primary" to={`/goods-receipts?po=${data.id}`}>Receber</Link> : null}
        </div>} />
      <ErrorBanner message={error} />
      <div className="mb-4 font-display text-xl">Total {data.totalAmount}</div>
      <div className="table-wrap mb-4"><table className="data-table">
        <thead><tr><th>Item</th><th>Qtd</th><th>Recebido</th><th>Preço</th></tr></thead>
        <tbody>{data.items.map((i) => <tr key={i.id}><td>{i.itemCode} — {i.itemName}</td><td>{i.quantity}</td><td>{i.quantityReceived}</td><td>{i.unitPrice}</td></tr>)}</tbody>
      </table></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Histórico</th><th>Quando</th></tr></thead>
        <tbody>{data.history.map((h, idx) => <tr key={idx}><td>{h.toStatus}</td><td>{new Date(h.createdAt).toLocaleString('pt-BR')}</td></tr>)}</tbody></table></div>
    </div>
  );
}
