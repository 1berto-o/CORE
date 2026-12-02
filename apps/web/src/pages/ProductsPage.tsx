import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';
import { FormSelect } from '../components/Select';

type Item = { id: string; code: string; name: string; sku?: string; referencePrice?: string; status: string; unit?: { code: string } };
type Unit = { id: string; code: string; name: string };
type Form = { code: string; name: string; unitId: string; referencePrice?: number; sku?: string };

export function ProductsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, control, handleSubmit, reset } = useForm<Form>();
  const { data, isLoading } = useQuery({
    queryKey: ['products'],
    queryFn: () => api<{ data: Item[] }>('/products?pageSize=100&sortBy=createdAt&sortOrder=desc'),
  });
  const units = useQuery({
    queryKey: ['units'],
    queryFn: async () => {
      const res = await api<Unit[] | { data: Unit[] }>('/units');
      return Array.isArray(res) ? res : res.data;
    },
    enabled: hasPermission('units.manage') || hasPermission('products.create'),
  });
  const create = useMutation({
    mutationFn: (body: Form) =>
      api('/catalog-items', {
        method: 'POST',
        body: {
          ...body,
          type: 'PRODUCT',
          referencePrice: body.referencePrice ? Number(body.referencePrice) : undefined,
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      reset();
      await qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Produtos" description="Itens físicos do catálogo empresarial."
        actions={hasPermission('products.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo produto</button> : null} />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum produto" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Código</th><th>Nome</th><th>SKU</th><th>Unidade</th><th>Preço ref.</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((i) => (
            <tr key={i.id}><td className="font-mono text-xs">{i.code}</td><td className="font-medium">{i.name}</td><td>{i.sku || '—'}</td>
            <td>{i.unit?.code || '—'}</td><td>{i.referencePrice ?? '—'}</td><td><StatusBadge status={i.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Novo produto" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label" htmlFor="p-code">Código</label><input id="p-code" className="input" {...register('code', { required: true })} /></div>
          <div><label className="label" htmlFor="p-name">Nome</label><input id="p-name" className="input" {...register('name', { required: true })} /></div>
          <div><label className="label" htmlFor="p-sku">SKU</label><input id="p-sku" className="input" {...register('sku')} /></div>
          <div><label className="label" htmlFor="p-unit">Unidade</label>
            <FormSelect
              id="p-unit"
              control={control}
              name="unitId"
              rules={{ required: true }}
              ariaLabel="Unidade"
              loading={units.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(units.data || []).map((u) => ({ value: u.id, label: `${u.code} — ${u.name}` })),
              ]}
            /></div>
          <div><label className="label" htmlFor="p-price">Preço referência</label><input id="p-price" className="input" type="number" step="0.0001" {...register('referencePrice', { valueAsNumber: true })} /></div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">Salvar</button>
        </form>
      </Modal>
    </div>
  );
}

