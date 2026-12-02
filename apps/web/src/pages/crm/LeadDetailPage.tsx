import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, type Control } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';
import { CrmTimelinePanel } from './CrmTimelinePanel';
import type { CrmLead } from './crm-types';

type QualifyForm = {
  result: 'QUALIFIED' | 'UNQUALIFIED';
  interest?: string;
  need?: string;
  timeline?: string;
  budgetAmount?: number;
  score?: number;
  justification?: string;
};

type UserRow = { id: string; name?: string; email: string };
type CustomerRow = { id: string; legalName?: string; tradeName?: string };

export function LeadDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [qualifyOpen, setQualifyOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);

  const q = useQuery({
    queryKey: ['crm-lead', id],
    queryFn: () => api<CrmLead>(`/crm/leads/${id}`),
    enabled: !!id,
  });

  const usersQ = useQuery({
    queryKey: ['users-assign'],
    queryFn: () => api<{ data: UserRow[] }>('/users?pageSize=100'),
    enabled: assignOpen,
  });

  const customersQ = useQuery({
    queryKey: ['customers-convert'],
    queryFn: () => api<{ data: CustomerRow[] }>('/customers?pageSize=100'),
    enabled: convertOpen,
  });

  const qualifyForm = useForm<QualifyForm>({ defaultValues: { result: 'QUALIFIED' } });
  const assignForm = useForm<{ ownerUserId: string }>();
  const convertForm = useForm<{ partnerId?: string }>();

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['crm-lead', id] });
    await qc.invalidateQueries({ queryKey: ['crm-leads'] });
    await qc.invalidateQueries({ queryKey: ['crm-timeline', 'LEAD', id] });
  };

  const qualify = useMutation({
    mutationFn: (body: QualifyForm) =>
      api(`/crm/leads/${id}/qualify`, {
        method: 'POST',
        body: { ...body, budgetAmount: body.budgetAmount != null ? Number(body.budgetAmount) : undefined },
      }),
    onSuccess: async () => {
      setQualifyOpen(false);
      qualifyForm.reset({ result: 'QUALIFIED' });
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const assign = useMutation({
    mutationFn: (body: { ownerUserId: string }) => api(`/crm/leads/${id}/assign`, { method: 'POST', body }),
    onSuccess: async () => {
      setAssignOpen(false);
      assignForm.reset();
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const convert = useMutation({
    mutationFn: (body: { partnerId?: string }) =>
      api(`/crm/leads/${id}/convert-partner`, { method: 'POST', body: body.partnerId ? body : {} }),
    onSuccess: async () => {
      setConvertOpen(false);
      convertForm.reset();
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const archive = useMutation({
    mutationFn: () => api(`/crm/leads/${id}/archive`, { method: 'POST', body: {} }),
    onSuccess: async () => invalidate(),
    onError: (e: Error) => setError(e.message),
  });

  const lead = q.data;
  const qf = lead?.qualification || lead?.qualifications?.[0];

  if (q.isLoading) return <LoadingBlock />;
  if (!lead) {
    return (
      <FormShell error={q.isError ? queryErrorMessage(q.error) : null}>
        <EmptyState title="Lead não encontrado" />
        <Link className="btn-secondary mt-4 inline-flex" to="/crm/leads">
          Voltar
        </Link>
      </FormShell>
    );
  }

  return (
    <FormShell error={error || (q.isError ? queryErrorMessage(q.error) : null)}>
      <PageHeader
        eyebrow="CRM"
        title={lead.number ? `Lead ${lead.number}` : lead.name}
        description={lead.companyName || lead.email || undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="btn-secondary" to="/crm/leads">
              Voltar
            </Link>
            <StatusBadge status={lead.status} />
            {hasPermission('crm.leads.qualify') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setQualifyOpen(true); }}>
                Qualificar
              </button>
            ) : null}
            {hasPermission('crm.leads.assign') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setAssignOpen(true); }}>
                Atribuir
              </button>
            ) : null}
            {hasPermission('crm.leads.convert') ? (
              <button className="btn-primary" type="button" onClick={() => { setError(null); setConvertOpen(true); }}>
                Converter cliente
              </button>
            ) : null}
            {hasPermission('crm.leads.archive') ? (
              <button
                className="btn-danger"
                type="button"
                onClick={() => {
                  if (confirm('Arquivar este lead?')) archive.mutate();
                }}
              >
                Arquivar
              </button>
            ) : null}
          </div>
        }
      />

      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <InfoCard label="Nome" value={lead.name} />
        <InfoCard label="Tipo" value={lead.personType} />
        <InfoCard label="Prioridade" value={lead.priority || '—'} />
        <InfoCard label="Telefone" value={lead.phone || '—'} />
        <InfoCard label="E-mail" value={lead.email || '—'} />
        <InfoCard label="Origem" value={lead.source || '—'} />
      </div>
      {lead.notes ? (
        <div className="card-panel mb-6 p-4 text-sm">
          <div className="text-ink-faint">Observações</div>
          <p className="mt-1 whitespace-pre-wrap">{lead.notes}</p>
        </div>
      ) : null}
      {qf ? (
        <div className="card-panel mb-6 p-4 text-sm">
          <h3 className="mb-2 font-semibold">Qualificação</h3>
          <dl className="grid gap-2 sm:grid-cols-2">
            <Dt label="Resultado" value={qf.result} />
            <Dt label="Score" value={qf.score} />
            <Dt label="Interesse" value={qf.interest} />
            <Dt label="Necessidade" value={qf.need} />
            <Dt label="Prazo" value={qf.timeline} />
            <Dt label="Orçamento" value={qf.budgetAmount} />
          </dl>
          {qf.justification ? (
            <p className="mt-2 text-ink-muted">{qf.justification}</p>
          ) : null}
        </div>
      ) : null}

      <CrmTimelinePanel entityType="LEAD" entityId={id} />

      <Modal open={qualifyOpen} title="Qualificar lead" onClose={() => setQualifyOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={qualifyForm.handleSubmit((v) => {
            setError(null);
            qualify.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="qf-res">
              Resultado
            </label>
            <FormSelect
              id="qf-res"
              control={qualifyForm.control}
              name="result"
              ariaLabel="Resultado"
              options={[
                { value: 'QUALIFIED', label: 'Qualificado' },
                { value: 'UNQUALIFIED', label: 'Não qualificado' },
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="qf-int">
                Interesse
              </label>
              <input id="qf-int" className="input" {...qualifyForm.register('interest')} />
            </div>
            <div>
              <label className="label" htmlFor="qf-need">
                Necessidade
              </label>
              <input id="qf-need" className="input" {...qualifyForm.register('need')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="qf-tl">
                Prazo
              </label>
              <input id="qf-tl" className="input" {...qualifyForm.register('timeline')} />
            </div>
            <div>
              <label className="label" htmlFor="qf-budget">
                Orçamento
              </label>
              <input
                id="qf-budget"
                type="number"
                step="0.01"
                className="input"
                {...qualifyForm.register('budgetAmount', { valueAsNumber: true })}
              />
            </div>
            <div>
              <label className="label" htmlFor="qf-score">
                Score
              </label>
              <input
                id="qf-score"
                type="number"
                className="input"
                {...qualifyForm.register('score', { valueAsNumber: true })}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="qf-just">
              Justificativa
            </label>
            <textarea id="qf-just" className="input min-h-[4rem]" {...qualifyForm.register('justification')} />
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn-primary" type="submit" disabled={qualify.isPending}>
              Salvar qualificação
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={assignOpen} title="Atribuir responsável" onClose={() => setAssignOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={assignForm.handleSubmit((v) => {
            setError(null);
            assign.mutate(v);
          })}
        >
          <AssignUserSelect
            id="ld-assign-user"
            users={usersQ.data?.data || []}
            loading={usersQ.isLoading}
            control={assignForm.control}
          />
          <button className="btn-primary" type="submit" disabled={assign.isPending}>
            Atribuir
          </button>
        </form>
      </Modal>

      <Modal open={convertOpen} title="Converter em cliente" onClose={() => setConvertOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={convertForm.handleSubmit((v) => {
            setError(null);
            convert.mutate(v);
          })}
        >
          <p className="text-sm text-ink-muted">
            Deixe em branco para criar um novo parceiro a partir dos dados do lead, ou vincule um cliente existente.
          </p>
          <div>
            <label className="label" htmlFor="ld-partner">
              Cliente existente (opcional)
            </label>
            <FormSelect
              id="ld-partner"
              control={convertForm.control}
              name="partnerId"
              ariaLabel="Cliente existente (opcional)"
              loading={customersQ.isLoading}
              options={[
                { value: '', label: 'Criar novo a partir do lead' },
                ...(customersQ.data?.data || []).map((c) => ({
                  value: c.id,
                  label: c.tradeName || c.legalName || c.id,
                })),
              ]}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={convert.isPending}>
            Converter
          </button>
        </form>
      </Modal>
    </FormShell>
  );
}

function FormShell({ children, error }: { children: React.ReactNode; error?: string | null }) {
  return (
    <div>
      <ErrorBanner message={error} />
      {children}
    </div>
  );
}

function InfoCard({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card-panel p-4 text-sm">
      <div className="text-ink-faint">{label}</div>
      <div className="mt-1 font-medium">{value}</div>
    </div>
  );
}

function Dt({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-faint">{label}</dt>
      <dd>{value ?? '—'}</dd>
    </div>
  );
}

function AssignUserSelect({
  id,
  users,
  loading,
  control,
}: {
  id: string;
  users: UserRow[];
  loading?: boolean;
  control: Control<{ ownerUserId: string }>;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        Usuário
      </label>
      <FormSelect
        id={id}
        control={control}
        name="ownerUserId"
        rules={{ required: true }}
        ariaLabel="Usuário"
        loading={loading}
        options={[
          { value: '', label: 'Selecione' },
          ...users.map((u) => ({ value: u.id, label: u.name || u.email })),
        ]}
      />
    </div>
  );
}