import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { FormSelect } from '../components/Select';

type Count = { id: string; number: string; status: string; warehouse?: { code: string } };
type Wh = { id: string; code: string; locations?: Array<{ id: string; code: string }> };
type Item = { id: string; code: string; name: string };
type Form = { warehouseId: string; locationId: string; catalogItemId: string; countedQty: number };

export function InventoryCountsPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, control, handleSubmit, reset, watch } = useForm<Form>({ defaultValues: { countedQty: 0 } });
  const list = useQuery({ queryKey: ['counts'], queryFn: () => api<Count[]>('/inventory-counts') });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses'), enabled: open });
  const products = useQuery({ queryKey: ['products'], queryFn: () => api<{ data: Item[] }>('/products?pageSize=100'), enabled: open });
  const whId = watch('warehouseId');
  const locs = (warehouses.data || []).find((w) => w.id === whId)?.locations || [];
  const create = useMutation({
    mutationFn: (body: Form) => api('/inventory-counts', { method: 'POST', body: {
      companyId: session?.context.companyId, warehouseId: body.warehouseId,
      items: [{ catalogItemId: body.catalogItemId, locationId: body.locationId, countedQty: Number(body.countedQty), reason: 'Contagem inicial' }],
      idempotencyKey: `ui-inv-${Date.now()}`,
    }}),
    onSuccess: async () => { setOpen(false); reset({ countedQty: 0 }); await qc.invalidateQueries({ queryKey: ['counts'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Inventários" description="Contagem física com ajustes auditáveis."
        actions={hasPermission('inventory_counts.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo inventário</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhum inventário" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Armazém</th><th>Status</th></tr></thead>
          <tbody>{list.data.map((c) => (
            <tr key={c.id}><td><Link className="text-accent-strong" to={`/inventory-counts/${c.id}`}>{c.number}</Link></td>
              <td>{c.warehouse?.code}</td><td className="font-mono text-xs">{c.status}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Novo inventário" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label">Armazém</label><FormSelect control={control} name="warehouseId" rules={{ required: true }} ariaLabel="Armazém" loading={warehouses.isLoading} options={[{ value: '', label: 'Selecione' }, ...(warehouses.data || []).map((w) => ({ value: w.id, label: w.code }))]} /></div>
          <div><label className="label">Local</label><FormSelect control={control} name="locationId" rules={{ required: true }} ariaLabel="Local" disabled={!whId} options={[{ value: '', label: 'Selecione' }, ...locs.map((l) => ({ value: l.id, label: l.code }))]} /></div>
          <div><label className="label">Produto</label><FormSelect control={control} name="catalogItemId" rules={{ required: true }} ariaLabel="Produto" loading={products.isLoading} options={[{ value: '', label: 'Selecione' }, ...(products.data?.data || []).map((i) => ({ value: i.id, label: i.code }))]} /></div>
          <div><label className="label">Qtd contada</label><input className="input" type="number" step="0.0001" {...register('countedQty', { valueAsNumber: true })} /></div>
          <button className="btn-primary w-full" type="submit">Criar</button>
        </form>
      </Modal>
    </div>
  );
}
