import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect, Select } from '../../components/Select';
import type { CrmCloseReason, Paginated } from './crm-types';

type ReasonForm = { code: string; name: string; type: 'WIN' | 'LOSS' };

export function CloseReasonsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('');

  const q = useQuery({
    queryKey: ['crm-close-reasons', typeFilter],
    queryFn: () => api<CrmCloseReason[] | Paginated<CrmCloseReason>>('/crm/close-reasons'),
  });

  const { register, control, handleSubmit, reset } = useForm<ReasonForm>({ defaultValues: { type: 'WIN' } });

  const create = useMutation({
    mutationFn: (body: ReasonForm) => api('/crm/close-reasons', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      reset({ type: 'WIN' });
      await qc.invalidateQueries({ queryKey: ['crm-close-reasons'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = (Array.isArray(q.data) ? q.data : q.data?.data || []).filter((r) => !typeFilter || r.type === typeFilter);

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Motivos de fechamento"
        description="Catálogo de motivos WIN e LOSS para oportunidades."
        actions={
          hasPermission('crm.reasons.manage') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Novo motivo
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      <div className="mb-4 max-w-[11rem]">
        <Select
          size="sm"
          ariaLabel="Filtrar tipo de motivo"
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: '', label: 'Todos' },
            { value: 'WIN', label: 'Ganho' },
            { value: 'LOSS', label: 'Perda' },
          ]}
        />
      </div>
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? <EmptyState title="Nenhum motivo" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{r.type}</td>
                  <td>{r.status ? <StatusBadge status={r.status} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Novo motivo" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={handleSubmit((v) => {
            setError(null);
            create.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="rs-name">
              Nome
            </label>
            <input id="rs-name" className="input" {...register('name', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="rs-type">
              Tipo
            </label>
            <FormSelect
              id="rs-type"
              control={control}
              name="type"
              ariaLabel="Tipo"
              options={[
                { value: 'WIN', label: 'Ganho (WIN)' },
                { value: 'LOSS', label: 'Perda (LOSS)' },
              ]}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={create.isPending}>
            Criar
          </button>
        </form>
      </Modal>
    </div>
  );
}