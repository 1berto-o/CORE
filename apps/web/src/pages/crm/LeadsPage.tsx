import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';
import type { CrmLead, Paginated } from './crm-types';

type LeadForm = {
  personType: 'INDIVIDUAL' | 'ORGANIZATION';
  name: string;
  companyName?: string;
  document?: string;
  email?: string;
  phone?: string;
  source?: string;
  campaign?: string;
  segment?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  notes?: string;
};

export function LeadsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, control, handleSubmit, reset, watch } = useForm<LeadForm>({
    defaultValues: { personType: 'INDIVIDUAL', priority: 'MEDIUM' },
  });
  const personType = watch('personType');

  const q = useQuery({
    queryKey: ['crm-leads'],
    queryFn: () => api<Paginated<CrmLead>>('/crm/leads?pageSize=100'),
  });

  const create = useMutation({
    mutationFn: (body: LeadForm) => {
      const payload: Record<string, unknown> = {
        personType: body.personType,
        name: body.name,
        priority: body.priority,
      };
      for (const key of ['companyName', 'document', 'email', 'phone', 'source', 'campaign', 'segment', 'notes'] as const) {
        const value = body[key]?.trim();
        if (value) payload[key] = value;
      }
      return api('/crm/leads', { method: 'POST', body: payload });
    },
    onSuccess: async () => {
      setOpen(false);
      reset({ personType: 'INDIVIDUAL', priority: 'MEDIUM' });
      await qc.invalidateQueries({ queryKey: ['crm-leads'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Leads"
        description="Prospecção, qualificação e conversão em clientes."
        actions={
          hasPermission('crm.leads.create') ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Novo lead
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? (
        <EmptyState title="Nenhum lead" hint="Cadastre o primeiro lead de prospecção." />
      ) : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Prioridade</th>
                <th>Origem</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">
                    <Link className="text-accent hover:underline" to={`/crm/leads/${r.id}`}>
                      {r.number || r.id.slice(0, 8)}
                    </Link>
                  </td>
                  <td>{r.companyName && r.personType === 'ORGANIZATION' ? r.companyName : r.name}</td>
                  <td>{r.personType}</td>
                  <td>{r.priority || '—'}</td>
                  <td>{r.source || '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Novo lead" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={handleSubmit((v) => {
            setError(null);
            create.mutate(v);
          })}
        >
          <ErrorBanner message={error} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ld-pt">
                Tipo de pessoa
              </label>
              <FormSelect
                id="ld-pt"
                control={control}
                name="personType"
                ariaLabel="Tipo de pessoa"
                options={[
                  { value: 'INDIVIDUAL', label: 'Pessoa física' },
                  { value: 'ORGANIZATION', label: 'Empresa' },
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="ld-pri">
                Prioridade
              </label>
              <FormSelect
                id="ld-pri"
                control={control}
                name="priority"
                ariaLabel="Prioridade"
                options={[
                  { value: 'LOW', label: 'Baixa' },
                  { value: 'MEDIUM', label: 'Média' },
                  { value: 'HIGH', label: 'Alta' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ld-name">
              Nome
            </label>
            <input id="ld-name" className="input" {...register('name', { required: true })} />
          </div>
          {personType === 'ORGANIZATION' ? (
            <div>
              <label className="label" htmlFor="ld-co">
                Razão social
              </label>
              <input id="ld-co" className="input" {...register('companyName')} />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ld-doc">
                Documento
              </label>
              <input id="ld-doc" className="input" {...register('document')} />
            </div>
            <div>
              <label className="label" htmlFor="ld-phone">
                Telefone
              </label>
              <input id="ld-phone" className="input" {...register('phone')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ld-email">
              E-mail
            </label>
            <input id="ld-email" type="email" className="input" {...register('email')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="ld-src">
                Origem
              </label>
              <input id="ld-src" className="input" {...register('source')} />
            </div>
            <div>
              <label className="label" htmlFor="ld-camp">
                Campanha
              </label>
              <input id="ld-camp" className="input" {...register('campaign')} />
            </div>
            <div>
              <label className="label" htmlFor="ld-seg">
                Segmento
              </label>
              <input id="ld-seg" className="input" {...register('segment')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ld-notes">
              Observações
            </label>
            <textarea id="ld-notes" className="input min-h-[4rem]" {...register('notes')} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-secondary" type="button" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button className="btn-primary" type="submit" disabled={create.isPending}>
              Criar lead
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}