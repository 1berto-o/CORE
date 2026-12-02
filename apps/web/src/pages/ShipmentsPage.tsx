import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';

type Ship = { id: string; number: string; status: string; salesOrder?: { number: string }; warehouse?: { code: string } };
type Order = { id: string; number: string; items: Array<{ catalogItemId?: string; itemCode: string; itemType: string; quantity: string }> };
type Wh = { id: string; code: string };

export function ShipmentsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const [orderId, setOrderId] = useState('');
  const [whId, setWhId] = useState('');
  const list = useQuery({ queryKey: ['shipments'], queryFn: () => api<Ship[]>('/shipments') });
  const openOrders = useQuery({ queryKey: ['open-orders'], queryFn: () => api<Order[]>('/fulfillment/open-orders'), enabled: open });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses'), enabled: open });
  const selected = (openOrders.data || []).find((o) => o.id === orderId);
  const create = useMutation({
    mutationFn: async () => {
      const items = (selected?.items || []).filter((i) => i.itemType === 'PRODUCT' && i.catalogItemId)
        .map((i) => ({ catalogItemId: i.catalogItemId!, quantity: Number(i.quantity) }));
      const ship = await api<{ id: string }>('/shipments', { method: 'POST', body: {
        salesOrderId: orderId, warehouseId: whId, items, idempotencyKey: `ui-ship-${Date.now()}`,
      }});
      await api(`/shipments/${ship.id}/confirm`, { method: 'POST', body: {} });
      return ship;
    },
    onSuccess: async () => { setOpen(false); await qc.invalidateQueries({ queryKey: ['shipments'] }); await qc.invalidateQueries({ queryKey: ['balances'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Expedições" description="Baixa física com consumo de reservas."
        actions={hasPermission('shipments.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Nova expedição</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma expedição" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Pedido</th><th>Armazém</th><th>Status</th></tr></thead>
          <tbody>{list.data.map((s) => (
            <tr key={s.id}><td>{s.number}</td><td>{s.salesOrder?.number}</td><td>{s.warehouse?.code}</td><td className="font-mono text-xs">{s.status}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Expedir pedido" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div><label className="label">Pedido</label><Select ariaLabel="Pedido" value={orderId} onChange={setOrderId} loading={openOrders.isLoading} options={[{ value: '', label: 'Selecione' }, ...(openOrders.data || []).map((o) => ({ value: o.id, label: o.number }))]} /></div>
          <div><label className="label">Armazém</label><Select ariaLabel="Armazém" value={whId} onChange={setWhId} loading={warehouses.isLoading} options={[{ value: '', label: 'Selecione' }, ...(warehouses.data || []).map((w) => ({ value: w.id, label: w.code }))]} /></div>
          <button className="btn-primary w-full" type="button" disabled={create.isPending} onClick={() => { setError(null); create.mutate(); }}>Confirmar expedição</button>
        </div>
      </Modal>
    </div>
  );
}
