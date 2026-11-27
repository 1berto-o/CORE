import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';

type Company = {
  id: string;
  legalName: string;
  tradeName?: string;
  document: string;
  city?: string;
  state?: string;
  status: string;
};

type Form = {
  legalName: string;
  tradeName?: string;
  document: string;
  email?: string;
  city?: string;
  state?: string;
};

export function CompaniesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, reset } = useForm<Form>();

  const { data, isLoading } = useQuery({
    queryKey: ['companies'],
    queryFn: () => api<{ data: Company[] }>('/companies'),
  });

  const create = useMutation({
    mutationFn: (body: Form) => api('/companies', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      reset();
      await qc.invalidateQueries({ queryKey: ['companies'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div>
      <PageHeader
        title="Empresas"
        description="Pessoas jurídicas do tenant ativo."
        actions={
          hasPermission('companies.create') ? (
            <button className="btn-primary" type="button" onClick={() => setOpen(true)}>
              Nova empresa
            </button>
          ) : null
        }
      />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhuma empresa cadastrada" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Razão social</th>
                <th>Fantasia</th>
                <th>CNPJ</th>
                <th>Cidade</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{c.legalName}</td>
                  <td>{c.tradeName || '—'}</td>
                  <td className="font-mono text-xs">{c.document}</td>
                  <td>
                    {c.city || '—'}
                    {c.state ? `/${c.state}` : ''}
                  </td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Cadastrar empresa" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form
          className="space-y-3"
          onSubmit={handleSubmit((values) => {
            setError(null);
            create.mutate(values);
          })}
        >
          <div>
            <label className="label" htmlFor="company-legalName">Razão social</label>
            <input id="company-legalName" className="input" {...register('legalName', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="company-tradeName">Nome fantasia</label>
            <input id="company-tradeName" className="input" {...register('tradeName')} />
          </div>
          <div>
            <label className="label" htmlFor="company-document">CNPJ (14 dígitos)</label>
            <input id="company-document" className="input" {...register('document', { required: true })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="company-city">Cidade</label>
              <input id="company-city" className="input" {...register('city')} />
            </div>
            <div>
              <label className="label" htmlFor="company-state">UF</label>
              <input id="company-state" className="input" maxLength={2} {...register('state')} />
            </div>
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            {create.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
