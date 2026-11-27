import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';

type Partner = { id: string; legalName: string; document: string; status: string; isCustomer: boolean; isSupplier: boolean };
type Form = { document: string; legalName: string; tradeName?: string };

export function SuppliersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, handleSubmit, reset } = useForm<Form>();
  const { data, isLoading } = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ data: Partner[] }>('/suppliers') });
  const create = useMutation({
    mutationFn: (body: Form) => api('/suppliers', { method: 'POST', body: { ...body, personType: 'ORGANIZATION', isSupplier: true } }),
    onSuccess: async () => { setOpen(false); reset(); await qc.invalidateQueries({ queryKey: ['suppliers'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Fornecedores" description="Parceiros com papel de fornecedor (podem também ser clientes)."
        actions={hasPermission('suppliers.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo fornecedor</button> : null} />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum fornecedor" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Razão social</th><th>CNPJ</th><th>Também cliente</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((p) => (
            <tr key={p.id}><td className="font-medium">{p.legalName}</td><td className="font-mono text-xs">{p.document}</td>
            <td>{p.isCustomer ? 'Sim' : 'Não'}</td><td><StatusBadge status={p.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Novo fornecedor" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label" htmlFor="s-name">Razão social</label><input id="s-name" className="input" {...register('legalName', { required: true })} /></div>
          <div><label className="label" htmlFor="s-trade">Fantasia</label><input id="s-trade" className="input" {...register('tradeName')} /></div>
          <div><label className="label" htmlFor="s-doc">CNPJ</label><input id="s-doc" className="input" {...register('document', { required: true })} /></div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">Salvar</button>
        </form>
      </Modal>
    </div>
  );
}

