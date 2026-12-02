import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';
import { CrmTimelinePanel } from './CrmTimelinePanel';
import type { CrmActivity, CrmCloseReason, CrmOpportunity, CrmPipeline, Paginated } from './crm-types';

export function OpportunityDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [winOpen, setWinOpen] = useState(false);
  const [loseOpen, setLoseOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);

  const q = useQuery({
    queryKey: ['crm-opportunity', id],
    queryFn: () => api<CrmOpportunity>(`/crm/opportunities/${id}`),
    enabled: !!id,
  });

  const activitiesQ = useQuery({
    queryKey: ['crm-activities-opp', id],
    queryFn: () => api<Paginated<CrmActivity>>(`/crm/activities?opportunityId=${id}&pageSize=20`),
    enabled: !!id,
  });

  const pipelinesQ = useQuery({
    queryKey: ['crm-pipelines'],
    queryFn: () => api<Paginated<CrmPipeline>>('/crm/pipelines?pageSize=50'),
    enabled: moveOpen,
  });

  const reasonsQ = useQuery({
    queryKey: ['crm-close-reasons'],
    queryFn: () => api<Paginated<CrmCloseReason>>('/crm/close-reasons?pageSize=100'),
    enabled: winOpen || loseOpen,
  });

  const priceListsQ = useQuery({
    queryKey: ['price-lists-quote'],
    queryFn: () => api<{ data: Array<{ id: string; name: string }> }>('/price-lists?pageSize=100'),
    enabled: quoteOpen,
  });
  const paymentTermsQ = useQuery({
    queryKey: ['payment-terms-quote'],
    queryFn: () => api<{ data: Array<{ id: string; name: string }> }>('/payment-terms?pageSize=100'),
    enabled: quoteOpen,
  });

  const moveForm = useForm<{ stageId: string; note?: string }>();
  const winForm = useForm<{ winReasonId: string }>();
  const loseForm = useForm<{ lossReasonId: string; lossNotes?: string }>();
  const quoteForm = useForm<{ priceListId?: string; paymentTermId?: string; notes?: string }>();

  const stages = useMemo(() => {
    const pid = q.data?.pipelineId || q.data?.pipeline?.id;
    if (!pid) return pipelinesQ.data?.data?.flatMap((p) => p.stages || []) || [];
    const p = pipelinesQ.data?.data?.find((x) => x.id === pid);
    return p?.stages || [];
  }, [q.data, pipelinesQ.data]);

  const winReasons = (reasonsQ.data?.data || []).filter((r) => r.type === 'WIN');
  const lossReasons = (reasonsQ.data?.data || []).filter((r) => r.type === 'LOSS');

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['crm-opportunity', id] });
    await qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
    await qc.invalidateQueries({ queryKey: ['crm-timeline', 'OPPORTUNITY', id] });
  };

  const move = useMutation({
    mutationFn: (body: { stageId: string; note?: string }) =>
      api(`/crm/opportunities/${id}/move-stage`, { method: 'POST', body }),
    onSuccess: async () => {
      setMoveOpen(false);
      moveForm.reset();
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const win = useMutation({
    mutationFn: (body: { winReasonId?: string }) => api(`/crm/opportunities/${id}/win`, { method: 'POST', body }),
    onSuccess: async () => {
      setWinOpen(false);
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const lose = useMutation({
    mutationFn: (body: { lossReasonId?: string; lossNotes?: string }) =>
      api(`/crm/opportunities/${id}/lose`, { method: 'POST', body }),
    onSuccess: async () => {
      setLoseOpen(false);
      loseForm.reset();
      await invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const convertQuote = useMutation({
    mutationFn: (body: { priceListId?: string; paymentTermId?: string; notes?: string }) =>
      api<{ quotationId?: string; id?: string }>(`/crm/opportunities/${id}/convert-to-quotation`, { method: 'POST', body }),
    onSuccess: async (res) => {
      setQuoteOpen(false);
      quoteForm.reset();
      await invalidate();
      const qid = res?.quotationId || res?.id;
      if (qid) window.location.assign(`/quotations/${qid}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  const opp = q.data;
  if (q.isLoading) return <LoadingBlock />;
  if (!opp) {
    return (
      <div>
        <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
        <EmptyState title="Oportunidade não encontrada" />
        <Link className="btn-secondary mt-4 inline-flex" to="/crm/opportunities">
          Voltar
        </Link>
      </div>
    );
  }

  const acts = activitiesQ.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title={opp.number ? `${opp.number} — ${opp.title}` : opp.title}
        description={opp.partner?.tradeName || opp.partner?.legalName || undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="btn-secondary" to="/crm/opportunities">
              Voltar
            </Link>
            <StatusBadge status={opp.status} />
            {hasPermission('crm.opportunities.update') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setMoveOpen(true); }}>
                Mover estágio
              </button>
            ) : null}
            {hasPermission('crm.opportunities.win') ? (
              <button className="btn-primary" type="button" onClick={() => { setError(null); setWinOpen(true); }}>
                Ganhar
              </button>
            ) : null}
            {hasPermission('crm.opportunities.lose') ? (
              <button className="btn-danger" type="button" onClick={() => { setError(null); setLoseOpen(true); }}>
                Perder
              </button>
            ) : null}
            {hasPermission('crm.opportunities.convert') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setQuoteOpen(true); }}>
                Gerar orçamento
              </button>
            ) : null}
          </div>
        }
      />
      <ErrorBanner message={error} />

      <div className="mb-6 grid gap-3 md:grid-cols-4">
        <Card label="Valor" value={`${opp.amount ?? '—'} ${opp.currency || ''}`} />
        <Card label="Estágio" value={opp.stage?.name || '—'} />
        <Card label="Probabilidade" value={opp.probability != null ? `${opp.probability}%` : '—'} />
        <Card
          label="Fechamento previsto"
          value={opp.expectedCloseDate ? new Date(opp.expectedCloseDate).toLocaleDateString('pt-BR') : '—'}
        />
      </div>

      {(opp.items || []).length ? (
        <SectionBlock title="Itens">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qtd</th>
                  <th>Preço</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {(opp.items || []).map((i, idx) => (
                  <tr key={i.id || idx}>
                    <td>
                      {i.itemCode || i.catalogItemId} — {i.itemName || '—'}
                    </td>
                    <td>{i.quantity}</td>
                    <td>{i.unitPrice ?? '—'}</td>
                    <td>{i.lineTotal ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionBlock>
      ) : null}

      <SectionBlock title="Atividades recentes">
        {activitiesQ.isLoading ? <LoadingBlock label="Carregando atividades..." /> : null}
        {acts.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Título</th>
                  <th>Vencimento</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {acts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.type}</td>
                    <td>{a.title}</td>
                    <td>{a.dueAt ? new Date(a.dueAt).toLocaleString('pt-BR') : '—'}</td>
                    <td>
                      <StatusBadge status={a.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-ink-muted">Nenhuma atividade vinculada.</p>
        )}
        <Link className="btn-ghost mt-2 inline-flex text-xs" to="/crm/activities">
          Ver todas as atividades
        </Link>
      </SectionBlock>

      <div className="mt-8">
        <CrmTimelinePanel entityType="OPPORTUNITY" entityId={id} />
      </div>

      <Modal open={moveOpen} title="Mover estágio" onClose={() => setMoveOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={moveForm.handleSubmit((v) => {
            setError(null);
            move.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="mv-stage">
              Estágio
            </label>
            <FormSelect
              id="mv-stage"
              control={moveForm.control}
              name="stageId"
              rules={{ required: true }}
              ariaLabel="Estágio"
              loading={pipelinesQ.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...stages.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="mv-note">
              Nota
            </label>
            <input id="mv-note" className="input" {...moveForm.register('note')} />
          </div>
          <button className="btn-primary" type="submit" disabled={move.isPending}>
            Mover
          </button>
        </form>
      </Modal>

      <Modal open={winOpen} title="Marcar como ganha" onClose={() => setWinOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={winForm.handleSubmit((v) => {
            setError(null);
            win.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="win-reason">
              Motivo de ganho
            </label>
            <FormSelect
              id="win-reason"
              control={winForm.control}
              name="winReasonId"
              ariaLabel="Motivo de ganho"
              loading={reasonsQ.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...winReasons.map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={win.isPending}>
            Confirmar ganho
          </button>
        </form>
      </Modal>

      <Modal open={loseOpen} title="Marcar como perdida" onClose={() => setLoseOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={loseForm.handleSubmit((v) => {
            setError(null);
            lose.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="loss-reason">
              Motivo de perda
            </label>
            <FormSelect
              id="loss-reason"
              control={loseForm.control}
              name="lossReasonId"
              ariaLabel="Motivo de perda"
              loading={reasonsQ.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...lossReasons.map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="loss-notes">
              Observações
            </label>
            <textarea id="loss-notes" className="input min-h-[4rem]" {...loseForm.register('lossNotes')} />
          </div>
          <button className="btn-danger" type="submit" disabled={lose.isPending}>
            Confirmar perda
          </button>
        </form>
      </Modal>

      <Modal open={quoteOpen} title="Converter em orçamento" onClose={() => setQuoteOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={quoteForm.handleSubmit((v) => {
            setError(null);
            convertQuote.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="qt-pl">
              Tabela de preço
            </label>
            <FormSelect
              id="qt-pl"
              control={quoteForm.control}
              name="priceListId"
              ariaLabel="Tabela de preço"
              loading={priceListsQ.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(priceListsQ.data?.data || []).map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="qt-pt">
              Condição de pagamento
            </label>
            <FormSelect
              id="qt-pt"
              control={quoteForm.control}
              name="paymentTermId"
              ariaLabel="Condição de pagamento"
              loading={paymentTermsQ.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(paymentTermsQ.data?.data || []).map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="qt-notes">
              Notas
            </label>
            <textarea id="qt-notes" className="input min-h-[4rem]" {...quoteForm.register('notes')} />
          </div>
          <button className="btn-primary" type="submit" disabled={convertQuote.isPending}>
            Gerar orçamento
          </button>
        </form>
      </Modal>
    </div>
  );
}

function Card({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card-panel p-4 text-sm">
      <div className="text-ink-faint">{label}</div>
      <div className="mt-1 font-medium">{value}</div>
    </div>
  );
}

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">{title}</h2>
      {children}
    </section>
  );
}
