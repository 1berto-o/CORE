import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { FormSelect } from '../components/Select';

type PO = { id: string; number: string; status: string; totalAmount: string; partner?: { legalName: string } };
type Partner = { id: string; legalName: string };
type Item = { id: string; code: string; name: string };
type Form = { partnerId: string; catalogItemId: string; quantity: number; unitPrice: number };

export function PurchaseOrdersPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, control, handleSubmit, reset } = useForm<Form>({ defaultValues: { quantity: 1, unitPrice: 0 } });
  const list = useQuery({ queryKey: ['pos'], queryFn: () => api<PO[]>('/purchase-orders') });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ data: Partner[] }>('/suppliers'), enabled: open });
  const products = useQuery({ queryKey: ['products'], queryFn: () => api<{ data: Item[] }>('/products?pageSize=100'), enabled: open });
  const create = useMutation({
    mutationFn: (body: Form) => api('/purchase-orders', { method: 'POST', body: {
      companyId: session?.context.companyId, branchId: session?.context.branchId || undefined,
      partnerId: body.partnerId, items: [{ catalogItemId: body.catalogItemId, quantity: Number(body.quantity), unitPrice: Number(body.unitPrice) }],
      idempotencyKey: `ui-po-${Date.now()}`,
    }}),
    onSuccess: async () => { setOpen(false); reset({ quantity: 1, unitPrice: 0 }); await qc.invalidateQueries({ queryKey: ['pos'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Pedidos de compra" description="Aquisições com snapshots e recebimento parcial."
        actions={hasPermission('purchase_orders.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo pedido</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhum pedido de compra" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Fornecedor</th><th>Status</th><th>Total</th></tr></thead>
          <tbody>{list.data.map((p) => (
            <tr key={p.id}><td><Link className="text-accent-strong" to={`/purchase-orders/${p.id}`}>{p.number}</Link></td>
              <td>{p.partner?.legalName}</td><td className="font-mono text-xs">{p.status}</td><td>{p.totalAmount}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Novo pedido de compra" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label">Fornecedor</label><FormSelect control={control} name="partnerId" rules={{ required: true }} ariaLabel="Fornecedor" loading={suppliers.isLoading} options={[{ value: '', label: 'Selecione' }, ...(suppliers.data?.data || []).map((s) => ({ value: s.id, label: s.legalName }))]} /></div>
          <div><label className="label">Produto</label><FormSelect control={control} name="catalogItemId" rules={{ required: true }} ariaLabel="Produto" loading={products.isLoading} options={[{ value: '', label: 'Selecione' }, ...(products.data?.data || []).map((i) => ({ value: i.id, label: `${i.code} — ${i.name}` }))]} /></div>
          <div><label className="label">Quantidade</label><input className="input" type="number" step="0.0001" {...register('quantity', { valueAsNumber: true })} /></div>
          <div><label className="label">Preço unitário</label><input className="input" type="number" step="0.0001" {...register('unitPrice', { valueAsNumber: true })} /></div>
          <button className="btn-primary w-full" type="submit">Criar</button>
        </form>
      </Modal>
    </div>
  );
}
