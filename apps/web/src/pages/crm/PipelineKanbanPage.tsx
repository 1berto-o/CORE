import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect, Select } from '../../components/Select';
import type { CrmOpportunity, CrmPipeline, CrmPipelineStage, Paginated } from './crm-types';

type OppForm = {
  title: string;
  pipelineId: string;
  stageId?: string;
  leadId?: string;
  partnerId?: string;
  amount: number;
  currency?: string;
  probability?: number;
  expectedCloseDate?: string;
};

export function PipelineKanbanPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [pipelineId, setPipelineId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingMove, setPendingMove] = useState<{ oppId: string; stageId: string; stageName: string } | null>(null);
  const [moveNote, setMoveNote] = useState('');

  const pipelinesQ = useQuery({
    queryKey: ['crm-pipelines'],
    queryFn: () => api<CrmPipeline[] | Paginated<CrmPipeline>>('/crm/pipelines'),
  });

  const pipelines = useMemo(() => {
    const raw = pipelinesQ.data;
    if (!raw) return [] as CrmPipeline[];
    return Array.isArray(raw) ? raw : raw.data || [];
  }, [pipelinesQ.data]);
  const activePipelineId = pipelineId || pipelines.find((p) => p.isDefault)?.id || pipelines[0]?.id || '';

  const stages: CrmPipelineStage[] = useMemo(() => {
    const fromList = pipelines.find((p) => p.id === activePipelineId)?.stages;
    return fromList ? [...fromList].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)) : [];
  }, [pipelines, activePipelineId]);

  const oppsQ = useQuery({
    queryKey: ['crm-opportunities-kanban', activePipelineId],
    queryFn: () =>
      api<Paginated<CrmOpportunity>>(
        `/crm/opportunities?pageSize=200${activePipelineId ? `&pipelineId=${activePipelineId}` : ''}`,
      ),
    enabled: !!activePipelineId,
  });

  const leadsQ = useQuery({
    queryKey: ['crm-leads-pick'],
    queryFn: () => api<Paginated<{ id: string; name: string; number?: string }>>('/crm/leads?pageSize=100'),
    enabled: createOpen,
  });
  const customersQ = useQuery({
    queryKey: ['crm-customers-pick'],
    queryFn: () => api<{ data: Array<{ id: string; legalName?: string; tradeName?: string }> }>('/customers?pageSize=100'),
    enabled: createOpen,
  });

  const form = useForm<OppForm>({
    defaultValues: { currency: 'BRL', amount: 0, pipelineId: activePipelineId },
  });

  const byStage = useMemo(() => {
    const map = new Map<string, CrmOpportunity[]>();
    for (const s of stages) map.set(s.id, []);
    for (const o of oppsQ.data?.data || []) {
      const sid = o.stageId || o.stage?.id;
      if (sid && map.has(sid)) map.get(sid)!.push(o);
      else if (stages[0]) map.get(stages[0].id)!.push(o);
    }
    return map;
  }, [stages, oppsQ.data]);

  const create = useMutation({
    mutationFn: (body: OppForm) =>
      api('/crm/opportunities', {
        method: 'POST',
        body: {
          ...body,
          amount: Number(body.amount),
          probability: body.probability != null ? Number(body.probability) : undefined,
          leadId: body.leadId || undefined,
          partnerId: body.partnerId || undefined,
          stageId: body.stageId || stages[0]?.id,
        },
      }),
    onSuccess: async () => {
      setCreateOpen(false);
      form.reset({ currency: 'BRL', amount: 0, pipelineId: activePipelineId });
      await qc.invalidateQueries({ queryKey: ['crm-opportunities-kanban'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const move = useMutation({
    mutationFn: ({ oppId, stageId, note }: { oppId: string; stageId: string; note?: string }) =>
      api(`/crm/opportunities/${oppId}/move-stage`, { method: 'POST', body: { stageId, note: note || undefined } }),
    onSuccess: async () => {
      setPendingMove(null);
      setMoveNote('');
      await qc.invalidateQueries({ queryKey: ['crm-opportunities-kanban'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Pipeline"
        description="Quadro kanban por estágio do funil de vendas."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pipelines.length > 1 ? (
              <div className="min-w-[12rem]">
                <Select
                  size="sm"
                  ariaLabel="Pipeline"
                  value={activePipelineId}
                  onChange={setPipelineId}
                  options={pipelines.map((p) => ({ value: p.id, label: p.name }))}
                />
              </div>
            ) : null}
            {hasPermission('crm.opportunities.create') ? (
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  setError(null);
                  form.setValue('pipelineId', activePipelineId);
                  setCreateOpen(true);
                }}
              >
                Nova oportunidade
              </button>
            ) : null}
          </div>
        }
      />
      <ErrorBanner
        message={
          pipelinesQ.isError
            ? queryErrorMessage(pipelinesQ.error)
            : oppsQ.isError
              ? queryErrorMessage(oppsQ.error)
              : error
        }
      />
      {pipelinesQ.isLoading || oppsQ.isLoading ? <LoadingBlock /> : null}
      {!pipelinesQ.isLoading && !pipelines.length ? (
        <EmptyState title="Nenhum pipeline" hint="Configure um pipeline padrão no backend." />
      ) : null}
      {stages.length ? (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {stages.map((stage) => (
            <KanbanColumn
              key={stage.id}
              stage={stage}
              rows={byStage.get(stage.id) || []}
              otherStages={stages.filter((s) => s.id !== stage.id)}
              canMove={hasPermission('crm.opportunities.update')}
              onRequestMove={(oppId, targetStageId, targetName) =>
                setPendingMove({ oppId, stageId: targetStageId, stageName: targetName })
              }
            />
          ))}
        </div>
      ) : null}

      <Modal open={!!pendingMove} title="Mover oportunidade" onClose={() => setPendingMove(null)}>
        {pendingMove ? (
          <div className="space-y-3">
            <p className="text-sm">
              Confirmar mudança para o estágio <strong>{pendingMove.stageName}</strong>?
            </p>
            <MoveNoteField id="mv-note" value={moveNote} onChange={setMoveNote} />
            <MoveConfirmActions
              onCancel={() => setPendingMove(null)}
              onConfirm={() =>
                move.mutate({ oppId: pendingMove.oppId, stageId: pendingMove.stageId, note: moveNote })
              }
              pending={move.isPending}
            />
          </div>
        ) : null}
      </Modal>

      <Modal open={createOpen} title="Nova oportunidade" onClose={() => setCreateOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({ ...v, pipelineId: activePipelineId });
          })}
        >
          <div>
            <label className="label" htmlFor="opp-title">
              Título
            </label>
            <input id="opp-title" className="input" {...form.register('title', { required: true })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="opp-stage">
                Estágio inicial
              </label>
              <FormSelect
                id="opp-stage"
                control={form.control}
                name="stageId"
                ariaLabel="Estágio inicial"
                options={[
                  { value: '', label: 'Primeiro estágio' },
                  ...stages.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="opp-amt">
                Valor
              </label>
              <input
                id="opp-amt"
                type="number"
                step="0.01"
                className="input"
                {...form.register('amount', { required: true, valueAsNumber: true })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="opp-cur">
                Moeda
              </label>
              <input id="opp-cur" className="input" {...form.register('currency')} />
            </div>
            <div>
              <label className="label" htmlFor="opp-prob">
                Probabilidade %
              </label>
              <input
                id="opp-prob"
                type="number"
                className="input"
                {...form.register('probability', { valueAsNumber: true })}
              />
            </div>
            <div>
              <label className="label" htmlFor="opp-close">
                Previsão fechamento
              </label>
              <input id="opp-close" type="date" className="input" {...form.register('expectedCloseDate')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="opp-lead">
                Lead (opcional)
              </label>
              <FormSelect
                id="opp-lead"
                control={form.control}
                name="leadId"
                ariaLabel="Lead (opcional)"
                loading={leadsQ.isLoading}
                options={[
                  { value: '', label: '—' },
                  ...(leadsQ.data?.data || []).map((l) => ({ value: l.id, label: l.number || l.name })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="opp-partner">
                Cliente (opcional)
              </label>
              <FormSelect
                id="opp-partner"
                control={form.control}
                name="partnerId"
                ariaLabel="Cliente (opcional)"
                loading={customersQ.isLoading}
                options={[
                  { value: '', label: '—' },
                  ...(customersQ.data?.data || []).map((c) => ({
                    value: c.id,
                    label: c.tradeName || c.legalName || c.id,
                  })),
                ]}
              />
            </div>
          </div>
          <button className="btn-primary" type="submit" disabled={create.isPending}>
            Criar
          </button>
        </form>
      </Modal>
    </div>
  );
}

function KanbanColumn({
  stage,
  rows,
  otherStages,
  canMove,
  onRequestMove,
}: {
  stage: CrmPipelineStage;
  rows: CrmOpportunity[];
  otherStages: CrmPipelineStage[];
  canMove: boolean;
  onRequestMove: (oppId: string, stageId: string, stageName: string) => void;
}) {
  return (
    <div className="min-w-[16rem] max-w-[18rem] shrink-0 rounded-lg border border-line bg-canvas-overlay/40 p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{stage.name}</h3>
        <span className="text-xs text-ink-muted">{rows.length}</span>
      </div>
      <div className="space-y-2">
        {rows.map((o) => (
          <KanbanCard
            key={o.id}
            opp={o}
            otherStages={otherStages}
            canMove={canMove}
            onRequestMove={onRequestMove}
          />
        ))}
        {!rows.length ? <p className="text-xs text-ink-faint">Vazio</p> : null}
      </div>
    </div>
  );
}

function KanbanCard({
  opp,
  otherStages,
  canMove,
  onRequestMove,
}: {
  opp: CrmOpportunity;
  otherStages: CrmPipelineStage[];
  canMove: boolean;
  onRequestMove: (oppId: string, stageId: string, stageName: string) => void;
}) {
  return (
    <div className="card-panel space-y-2 p-3 text-sm">
      <Link className="font-medium text-accent hover:underline" to={`/crm/opportunities/${opp.id}`}>
        {opp.title}
      </Link>
      <OppAmountRow amount={opp.amount} status={opp.status} />
      {canMove && otherStages.length ? (
        <div className="flex flex-wrap gap-1">
          {otherStages.map((s) => (
            <button
              key={s.id}
              type="button"
              className="btn-ghost px-1.5 py-0.5 text-[10px]"
              onClick={() => onRequestMove(opp.id, s.id, s.name)}
            >
              → {s.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function OppAmountRow({ amount, status }: { amount?: string | number; status: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
      <span>{amount ?? '—'}</span>
      <StatusBadge status={status} />
    </div>
  );
}

function MoveNoteField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        Nota (opcional)
      </label>
      <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function MoveConfirmActions({
  onCancel,
  onConfirm,
  pending,
}: {
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button className="btn-secondary" type="button" onClick={onCancel}>
        Cancelar
      </button>
      <button className="btn-primary" type="button" onClick={onConfirm} disabled={pending}>
        Confirmar
      </button>
    </div>
  );
}