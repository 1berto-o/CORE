import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';

type Req = { id: string; number: string; status: string; priority: string; justification?: string };
type Item = { id: string; code: string; name: string };
type Form = { catalogItemId: string; quantity: number; justification?: string };

export function PurchaseRequestsPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, handleSubmit, reset } = useForm<Form>({ defaultValues: { quantity: 1 } });
  const list = useQuery({ queryKey: ['pr'], queryFn: () => api<Req[]>('/purchase-requests') });
  const products = useQuery({ queryKey: ['products'], queryFn: () => api<{ data: Item[] }>('/products?pageSize=100'), enabled: open });
  const create = useMutation({
    mutationFn: (body: Form) => api('/purchase-requests', { method: 'POST', body: {
      companyId: session?.context.companyId, justification: body.justification,
      items: [{ catalogItemId: body.catalogItemId, quantity: Number(body.quantity) }],
      idempotencyKey: `ui-pr-${Date.now()}`,
    }}),
    onSuccess: async () => { setOpen(false); reset({ quantity: 1 }); await qc.invalidateQueries({ queryKey: ['pr'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Solicitações de compra" description="Necessidades internas de aquisição."
        actions={hasPermission('purchase_requests.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Nova solicitação</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhuma solicitação" /> : null}
      {list.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Número</th><th>Prioridade</th><th>Status</th><th>Justificativa</th></tr></thead>
          <tbody>{list.data.map((r) => (
            <tr key={r.id}><td>{r.number}</td><td>{r.priority}</td><td className="font-mono text-xs">{r.status}</td><td>{r.justification || '—'}</td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Nova solicitação" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label">Produto</label><select className="input" {...register('catalogItemId', { required: true })}><option value="">Selecione</option>{(products.data?.data||[]).map(i => <option key={i.id} value={i.id}>{i.code}</option>)}</select></div>
          <div><label className="label">Quantidade</label><input className="input" type="number" step="0.0001" {...register('quantity', { valueAsNumber: true })} /></div>
          <div><label className="label">Justificativa</label><input className="input" {...register('justification')} /></div>
          <button className="btn-primary w-full" type="submit">Criar</button>
        </form>
      </Modal>
    </div>
  );
}
