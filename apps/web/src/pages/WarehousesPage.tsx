import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';

type Wh = { id: string; code: string; name: string; status: string; city?: string; locations?: Array<{ id: string; code: string; name: string; kind: string }> };
type Form = { companyId: string; code: string; name: string; isDefault?: boolean };

export function WarehousesPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, handleSubmit, reset } = useForm<Form>({ defaultValues: { companyId: session?.context.companyId || '' } });
  const list = useQuery({ queryKey: ['warehouses'], queryFn: () => api<Wh[]>('/warehouses') });
  const create = useMutation({
    mutationFn: (body: Form) => api('/warehouses', { method: 'POST', body: { ...body, companyId: body.companyId || session?.context.companyId } }),
    onSuccess: async () => { setOpen(false); reset(); await qc.invalidateQueries({ queryKey: ['warehouses'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Armazéns" description="Estrutura física de armazenagem por empresa."
        actions={hasPermission('warehouses.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo armazém</button> : null} />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.length ? <EmptyState title="Nenhum armazém" /> : null}
      {list.data?.length ? (
        <div className="space-y-4">
          {list.data.map((w) => (
            <div key={w.id} className="card-panel p-4">
              <div className="flex items-center justify-between">
                <div><div className="font-medium">{w.code} — {w.name}</div><div className="text-sm text-ink-muted">{w.city || '—'}</div></div>
                <StatusBadge status={w.status} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {(w.locations || []).map((l) => <span key={l.id} className="rounded bg-canvas-overlay px-2 py-1">{l.code} · {l.kind}</span>)}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <Modal open={open} title="Novo armazém" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label">Código</label><input className="input" {...register('code', { required: true })} /></div>
          <div><label className="label">Nome</label><input className="input" {...register('name', { required: true })} /></div>
          <input type="hidden" {...register('companyId')} />
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>Salvar</button>
        </form>
      </Modal>
    </div>
  );
}
