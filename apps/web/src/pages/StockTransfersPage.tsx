import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';

type Transfer = { id: string; number: string; status: string; fromWarehouse?: { code: string }; toWarehouse?: { code: string } };
type Wh = { id: string; code: string; name: string };
type Item = { id: string; code: string; name: string };
type Form = { fromWarehouseId: string; toWarehouseId: string; catalogItemId: string; quantity: number };

export function StockTransfersPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, handleSubmit, reset } = useForm<Form>({ defaultValues: { quantity: 1 } });
  const list = useQuery({ queryKey: ['transfers'], queryFn: () => api<Transfer[]>('/stock-transfers') });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses'), enabled: open });
  const products = useQuery({ queryKey: ['products'], queryFn: () => api<{ data: Item[] }>('/products?pageSize=100'), enabled: open });
  const create = useMutation({
    mutationFn: (body: Form) => api('/stock-transfers', { method: 'POST', body: {
      companyId: session?.context.companyId, fromWarehouseId: body.fromWarehouseId, toWarehouseId: body.toWarehouseId,
      items: [{ catalogItemId: body.catalogItemId, quantity: Number(body.quantity) }],
      idempotencyKey: `ui-tr-${Date.now()}`,
    }}),
    onSuccess: async () => { setOpen(false); reset({ quantity: 1 }); await qc.invalidateQueries({ queryKey: ['transfers'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Transferências" description="Movimentação entre armazéns com trânsito."
        actions={hasPermission('stock_transfers.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Nova transferência</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma transferência" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Origem</th><th>Destino</th><th>Status</th></tr></thead>
          <tbody>{list.data.map((t) => (
            <tr key={t.id}><td><Link className="text-accent-strong" to={`/stock-transfers/${t.id}`}>{t.number}</Link></td>
              <td>{t.fromWarehouse?.code}</td><td>{t.toWarehouse?.code}</td><td className="font-mono text-xs">{t.status}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Nova transferência" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label">Origem</label><select className="input" {...register('fromWarehouseId', { required: true })}><option value="">Selecione</option>{(warehouses.data||[]).map(w => <option key={w.id} value={w.id}>{w.code}</option>)}</select></div>
          <div><label className="label">Destino</label><select className="input" {...register('toWarehouseId', { required: true })}><option value="">Selecione</option>{(warehouses.data||[]).map(w => <option key={w.id} value={w.id}>{w.code}</option>)}</select></div>
          <div><label className="label">Produto</label><select className="input" {...register('catalogItemId', { required: true })}><option value="">Selecione</option>{(products.data?.data||[]).map(i => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}</select></div>
          <div><label className="label">Quantidade</label><input className="input" type="number" step="0.0001" {...register('quantity', { required: true, valueAsNumber: true })} /></div>
          <button className="btn-primary w-full" type="submit">Criar</button>
        </form>
      </Modal>
    </div>
  );
}
