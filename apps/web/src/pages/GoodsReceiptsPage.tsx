import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';

type Receipt = { id: string; number: string; status: string; purchaseOrder?: { number: string }; warehouse?: { code: string } };
type PO = { id: string; number: string; items: Array<{ id: string; itemCode: string; quantity: string; quantityReceived: string; catalogItemId?: string }> };
type Wh = { id: string; code: string; locations?: Array<{ id: string; code: string; kind: string }> };

export function GoodsReceiptsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const [poId, setPoId] = useState(params.get('po') || '');
  const [whId, setWhId] = useState('');
  const [locId, setLocId] = useState('');
  const [qty, setQty] = useState('1');
  const list = useQuery({ queryKey: ['receipts'], queryFn: () => api<Receipt[]>('/goods-receipts') });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses'), enabled: open });
  const po = useQuery({ queryKey: ['po', poId], queryFn: () => api<PO>(`/purchase-orders/${poId}`), enabled: open && !!poId });
  useEffect(() => { if (params.get('po')) { setPoId(params.get('po')!); setOpen(true); } }, [params]);
  const locs = (warehouses.data || []).find((w) => w.id === whId)?.locations || [];
  const create = useMutation({
    mutationFn: async (): Promise<{ id: string }> => {
      const item = po.data?.items?.[0];
      if (!item) throw new Error('PO sem itens');
      return api<{ id: string }>('/goods-receipts', {
        method: 'POST',
        body: {
          purchaseOrderId: poId,
          warehouseId: whId,
          items: [{ purchaseOrderItemId: item.id, locationId: locId, quantityReceived: Number(qty) }],
          idempotencyKey: `ui-gr-${Date.now()}`,
        },
      });
    },
    onSuccess: async (r) => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['receipts'] });
      await api(`/goods-receipts/${r.id}/confirm`, { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['balances'] });
      await qc.invalidateQueries({ queryKey: ['pos'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Recebimentos" description="Entrada física após conferência."
        actions={hasPermission('goods_receipts.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo recebimento</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhum recebimento" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Pedido</th><th>Armazém</th><th>Status</th></tr></thead>
          <tbody>{list.data.map((r) => (
            <tr key={r.id}><td>{r.number}</td><td>{r.purchaseOrder?.number}</td><td>{r.warehouse?.code}</td><td className="font-mono text-xs">{r.status}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Receber mercadoria" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div><label className="label">Pedido de compra (ID)</label><input className="input" value={poId} onChange={(e) => setPoId(e.target.value)} /></div>
          <div><label className="label">Armazém</label><Select ariaLabel="Armazém" value={whId} onChange={(v) => { setWhId(v); setLocId(''); }} loading={warehouses.isLoading} options={[{ value: '', label: 'Selecione' }, ...(warehouses.data || []).map((w) => ({ value: w.id, label: w.code }))]} /></div>
          <div><label className="label">Local</label><Select ariaLabel="Local" value={locId} onChange={setLocId} disabled={!whId} options={[{ value: '', label: 'Selecione' }, ...locs.map((l) => ({ value: l.id, label: `${l.code} · ${l.kind}` }))]} /></div>
          <div><label className="label">Quantidade</label><input className="input" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          {po.data ? <p className="text-sm text-ink-muted">Item: {po.data.items[0]?.itemCode} · pendente {po.data.items[0]?.quantity}</p> : null}
          <button className="btn-primary w-full" type="button" disabled={create.isPending} onClick={() => { setError(null); create.mutate(); }}>Confirmar recebimento</button>
        </div>
      </Modal>
    </div>
  );
}
