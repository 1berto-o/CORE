import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';

type Pick = { id: string; number: string; status: string; salesOrder?: { number: string }; warehouse?: { code: string } };
type Order = { id: string; number: string; status: string };
type Wh = { id: string; code: string };

export function PickListsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const [orderId, setOrderId] = useState('');
  const [whId, setWhId] = useState('');
  const list = useQuery({ queryKey: ['picks'], queryFn: () => api<Pick[]>('/pick-lists') });
  const openOrders = useQuery({ queryKey: ['open-orders'], queryFn: () => api<Order[]>('/fulfillment/open-orders'), enabled: open });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses'), enabled: open });
  const create = useMutation({
    mutationFn: () => api('/pick-lists', { method: 'POST', body: { salesOrderId: orderId, warehouseId: whId, idempotencyKey: `ui-pick-${Date.now()}` } }),
    onSuccess: async () => { setOpen(false); await qc.invalidateQueries({ queryKey: ['picks'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Separação" description="Pick lists para pedidos liberados."
        actions={hasPermission('picking.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Nova separação</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma separação" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Pedido</th><th>Armazém</th><th>Status</th></tr></thead>
          <tbody>{list.data.map((p) => (
            <tr key={p.id}><td><Link className="text-accent-strong" to={`/pick-lists/${p.id}`}>{p.number}</Link></td>
              <td>{p.salesOrder?.number}</td><td>{p.warehouse?.code}</td><td className="font-mono text-xs">{p.status}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Nova separação" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div><label className="label">Pedido</label><Select ariaLabel="Pedido" value={orderId} onChange={setOrderId} loading={openOrders.isLoading} options={[{ value: '', label: 'Selecione' }, ...(openOrders.data || []).map((o) => ({ value: o.id, label: `${o.number} · ${o.status}` }))]} /></div>
          <div><label className="label">Armazém</label><Select ariaLabel="Armazém" value={whId} onChange={setWhId} loading={warehouses.isLoading} options={[{ value: '', label: 'Selecione' }, ...(warehouses.data || []).map((w) => ({ value: w.id, label: w.code }))]} /></div>
          <button className="btn-primary w-full" type="button" onClick={() => { setError(null); create.mutate(); }}>Criar</button>
        </div>
      </Modal>
    </div>
  );
}
