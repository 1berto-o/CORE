import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';
import { FormSelect } from '../components/Select';

type Branch = {
  id: string;
  code: string;
  name: string;
  companyId: string;
  city?: string;
  status: string;
};

type Company = { id: string; legalName: string; tradeName?: string };

type Form = { companyId: string; code: string; name: string; city?: string };

type BranchesResponse = {
  data: Branch[];
  meta?: { total: number; page: number; pageSize: number; totalPages: number };
};

export function BranchesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { register, control, handleSubmit, reset } = useForm<Form>();

  const branches = useQuery({
    queryKey: ['branches', search, page],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) qs.set('search', search.trim());
      return api<BranchesResponse>(`/branches?${qs.toString()}`);
    },
  });
  const companies = useQuery({
    queryKey: ['companies-options'],
    queryFn: () => api<{ data: Company[] }>('/companies?pageSize=100'),
  });

  const create = useMutation({
    mutationFn: (body: Form) => api('/branches', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      reset();
      await qc.invalidateQueries({ queryKey: ['branches'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const totalPages = branches.data?.meta?.totalPages ?? 1;

  return (
    <div>
      <PageHeader
        title="Filiais"
        description="Unidades operacionais vinculadas às empresas."
        actions={
          hasPermission('branches.create') ? (
            <button className="btn-primary" type="button" onClick={() => setOpen(true)}>
              Nova filial
            </button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          className="input w-full max-w-xs"
          placeholder="Buscar por código ou nome da filial..."
          aria-label="Buscar filiais"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {branches.data?.meta ? (
          <span className="text-xs text-ink-muted tabular-nums">
            {branches.data.meta.total} registro(s) • Página {page} de {Math.max(1, totalPages)}
          </span>
        ) : null}
      </div>
      {branches.isLoading ? <LoadingBlock /> : null}
      {!branches.isLoading && !branches.data?.data?.length ? (
        <EmptyState title="Nenhuma filial cadastrada" />
      ) : null}
      {branches.data?.data?.length ? (
        <div className="space-y-3">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nome</th>
                  <th>Empresa</th>
                  <th>Cidade</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {branches.data.data.map((b) => (
                  <tr key={b.id}>
                    <td className="font-mono text-xs">{b.code}</td>
                    <td className="font-medium">{b.name}</td>
                    <td className="font-mono text-xs">{b.companyId.slice(0, 8)}…</td>
                    <td>{b.city || '—'}</td>
                    <td>
                      <StatusBadge status={b.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 ? (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </button>
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Próxima
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Modal open={open} title="Cadastrar filial" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form
          className="space-y-3"
          onSubmit={handleSubmit((values) => {
            setError(null);
            create.mutate(values);
          })}
        >
          <div>
            <label className="label" htmlFor="branch-companyId">Empresa</label>
            <FormSelect
              id="branch-companyId"
              control={control}
              name="companyId"
              rules={{ required: true }}
              ariaLabel="Empresa"
              loading={companies.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(companies.data?.data || []).map((c) => ({
                  value: c.id,
                  label: c.tradeName || c.legalName,
                })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="branch-code">Código</label>
            <input id="branch-code" className="input" {...register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="branch-name">Nome</label>
            <input id="branch-name" className="input" {...register('name', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="branch-city">Cidade</label>
            <input id="branch-city" className="input" {...register('city')} />
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            {create.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
