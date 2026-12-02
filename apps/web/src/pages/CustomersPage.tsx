import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';
import { FormSelect } from '../components/Select';

type Partner = { id: string; legalName: string; document: string; personType: string; status: string; isCustomer: boolean; isSupplier: boolean };
type Form = { personType: 'INDIVIDUAL'|'ORGANIZATION'; document: string; legalName: string; email?: string };

export function CustomersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const { register, control, handleSubmit, reset } = useForm<Form>({ defaultValues: { personType: 'ORGANIZATION' } });
  const { data, isLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api<{ data: Partner[] }>('/customers?pageSize=100&sortBy=legalName&sortOrder=asc'),
  });
  const create = useMutation({
    mutationFn: (body: Form) => api('/customers', { method: 'POST', body: { ...body, isCustomer: true } }),
    onSuccess: async () => { setOpen(false); reset(); await qc.invalidateQueries({ queryKey: ['customers'] }); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Clientes" description="Cadastro compartilhado de parceiros com papel de cliente."
        actions={hasPermission('customers.create') ? <button className="btn-primary" type="button" onClick={() => setOpen(true)}>Novo cliente</button> : null} />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum cliente" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Nome</th><th>Documento</th><th>Tipo</th><th>Papéis</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((p) => (
            <tr key={p.id}><td className="font-medium">{p.legalName}</td><td className="font-mono text-xs">{p.document}</td>
            <td>{p.personType === 'INDIVIDUAL' ? 'PF' : 'PJ'}</td>
            <td>{[p.isCustomer && 'Cliente', p.isSupplier && 'Fornecedor'].filter(Boolean).join(', ')}</td>
            <td><StatusBadge status={p.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
      <Modal open={open} title="Novo cliente" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form className="space-y-3" onSubmit={handleSubmit((v) => { setError(null); create.mutate(v); })}>
          <div><label className="label" htmlFor="c-type">Tipo</label>
            <FormSelect id="c-type" control={control} name="personType" ariaLabel="Tipo" options={[{ value: 'ORGANIZATION', label: 'Pessoa jurídica' }, { value: 'INDIVIDUAL', label: 'Pessoa física' }]} /></div>
          <div><label className="label" htmlFor="c-doc">CPF/CNPJ</label><input id="c-doc" className="input" {...register('document', { required: true })} /></div>
          <div><label className="label" htmlFor="c-name">Nome / Razão social</label><input id="c-name" className="input" {...register('legalName', { required: true })} /></div>
          <div><label className="label" htmlFor="c-email">E-mail</label><input id="c-email" className="input" type="email" {...register('email')} /></div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">{create.isPending ? 'Salvando...' : 'Salvar'}</button>
        </form>
      </Modal>
    </div>
  );
}

