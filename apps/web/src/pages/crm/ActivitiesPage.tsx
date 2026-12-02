import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect, Select } from '../../components/Select';
import type { CrmActivity, Paginated } from './crm-types';

type ActivityForm = {
  type: 'TASK' | 'CALL' | 'MEETING' | 'EMAIL' | 'VISIT' | 'FOLLOW_UP';
  title: string;
  description?: string;
  dueAt?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  leadId?: string;
  opportunityId?: string;
  ownerUserId?: string;
};

export function ActivitiesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const q = useQuery({
    queryKey: ['crm-activities', statusFilter, overdueOnly],
    queryFn: () => {
      const params = new URLSearchParams({ pageSize: '100' });
      if (statusFilter) params.set('status', statusFilter);
      if (overdueOnly) params.set('overdue', 'true');
      return api<Paginated<CrmActivity>>(`/crm/activities?${params}`);
    },
  });

  const { register, control, handleSubmit, reset } = useForm<ActivityForm>({
    defaultValues: { type: 'TASK', priority: 'MEDIUM' },
  });

  const usersQ = useQuery({
    queryKey: ['users-activities'],
    queryFn: () => api<{ data: Array<{ id: string; name?: string; email: string }> }>('/users?pageSize=100'),
    enabled: open,
  });

  const create = useMutation({
    mutationFn: (body: ActivityForm) => api('/crm/activities', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      reset({ type: 'TASK', priority: 'MEDIUM' });
      await qc.invalidateQueries({ queryKey: ['crm-activities'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const complete = useMutation({
    mutationFn: (id: string) => api(`/crm/activities/${id}/complete`, { method: 'POST', body: {} }),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ['crm-activities'] }),
    onError: (e: Error) => setError(e.message),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api(`/crm/activities/${id}/cancel`, { method: 'POST', body: {} }),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ['crm-activities'] }),
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Atividades"
        description="Tarefas, ligações, reuniões e follow-ups do time."
        actions={
          hasPermission('crm.activities.create') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova atividade
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-[12rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: '', label: 'Todos os status' },
              { value: 'OPEN', label: 'Abertas' },
              { value: 'DONE', label: 'Concluídas' },
              { value: 'CANCELLED', label: 'Canceladas' },
            ]}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
          Somente atrasadas
        </label>
      </div>
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? <EmptyState title="Nenhuma atividade" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Título</th>
                <th>Vencimento</th>
                <th>Prioridade</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.type}</td>
                  <td>{r.title}</td>
                  <td>{r.dueAt ? new Date(r.dueAt).toLocaleString('pt-BR') : '—'}</td>
                  <td>{r.priority || '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="text-right space-x-1">
                    {hasPermission('crm.activities.update') && r.status === 'OPEN' ? (
                      <>
                        <button className="btn-ghost text-xs" type="button" onClick={() => complete.mutate(r.id)}>
                          Concluir
                        </button>
                        <button className="btn-ghost text-xs" type="button" onClick={() => cancel.mutate(r.id)}>
                          Cancelar
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova atividade" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={handleSubmit((v) => {
            setError(null);
            create.mutate({
              ...v,
              leadId: v.leadId || undefined,
              opportunityId: v.opportunityId || undefined,
              ownerUserId: v.ownerUserId || undefined,
            });
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="act-type">
                Tipo
              </label>
              <FormSelect
                id="act-type"
                control={control}
                name="type"
                ariaLabel="Tipo"
                options={[
                  { value: 'TASK', label: 'Tarefa' },
                  { value: 'CALL', label: 'Ligação' },
                  { value: 'MEETING', label: 'Reunião' },
                  { value: 'EMAIL', label: 'E-mail' },
                  { value: 'VISIT', label: 'Visita' },
                  { value: 'FOLLOW_UP', label: 'Follow-up' },
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="act-pri">
                Prioridade
              </label>
              <FormSelect
                id="act-pri"
                control={control}
                name="priority"
                ariaLabel="Prioridade"
                options={[
                  { value: 'LOW', label: 'Baixa' },
                  { value: 'MEDIUM', label: 'Média' },
                  { value: 'HIGH', label: 'Alta' },
                  { value: 'URGENT', label: 'Urgente' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="act-title">
              Título
            </label>
            <input id="act-title" className="input" {...register('title', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="act-desc">
              Descrição
            </label>
            <textarea id="act-desc" className="input min-h-[4rem]" {...register('description')} />
          </div>
          <div>
            <label className="label" htmlFor="act-due">
              Vencimento
            </label>
            <input id="act-due" type="datetime-local" className="input" {...register('dueAt')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="act-lead">
                Lead ID (opcional)
              </label>
              <input id="act-lead" className="input font-mono text-xs" {...register('leadId')} />
            </div>
            <div>
              <label className="label" htmlFor="act-opp">
                Oportunidade ID (opcional)
              </label>
              <input id="act-opp" className="input font-mono text-xs" {...register('opportunityId')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="act-owner">
              Responsável
            </label>
            <FormSelect
              id="act-owner"
              control={control}
              name="ownerUserId"
              ariaLabel="Responsável"
              loading={usersQ.isLoading}
              options={[
                { value: '', label: 'Eu' },
                ...(usersQ.data?.data || []).map((u) => ({ value: u.id, label: u.name || u.email })),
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