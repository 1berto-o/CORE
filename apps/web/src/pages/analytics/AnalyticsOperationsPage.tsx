import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { Select } from '../../components/Select';
import { ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';
import {
  ANALYTICS_DOMAIN_OPTIONS,
  formatDateTimeBr,
  OperationsResponse,
} from './analytics-helpers';

export function AnalyticsOperationsPage() {
  const queryClient = useQueryClient();
  const [selectedDomain, setSelectedDomain] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const opsQuery = useQuery({
    queryKey: ['analytics-operations'],
    queryFn: () => api<OperationsResponse>('/analytics/operations'),
  });

  const syncMut = useMutation({
    mutationFn: (rebuild: boolean) =>
      api('/analytics/sync', {
        method: 'POST',
        body: {
          ...(selectedDomain ? { domain: selectedDomain } : {}),
          rebuild,
        },
      }),
    onSuccess: (_, rebuild) => {
      setFeedback(
        rebuild
          ? `Reprocessamento completo concluído (${selectedDomain || 'todos os domínios'}).`
          : `Sincronização incremental concluída (${selectedDomain || 'todos os domínios'}).`,
      );
      queryClient.invalidateQueries({ queryKey: ['analytics-operations'] });
      queryClient.invalidateQueries({ queryKey: ['analytics-executive'] });
      queryClient.invalidateQueries({ queryKey: ['analytics-domain'] });
    },
  });

  const reconcileMut = useMutation({
    mutationFn: (autoFix: boolean) =>
      api('/analytics/reconcile', {
        method: 'POST',
        body: {
          ...(selectedDomain ? { domain: selectedDomain } : {}),
          autoFix,
        },
      }),
    onSuccess: (res: unknown) => {
      const r = res as { checkedCount?: number; varianceCount?: number };
      setFeedback(
        `Reconciliação concluída: ${r.checkedCount ?? 0} verificações, ${r.varianceCount ?? 0} divergência(s).`,
      );
      queryClient.invalidateQueries({ queryKey: ['analytics-operations'] });
      queryClient.invalidateQueries({ queryKey: ['analytics-executive'] });
    },
  });

  const data = opsQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Observabilidade & Governança ETL"
        title="Operações Analíticas & Reconciliação"
        description="Monitoramento da fila analítica, watermarks por domínio, detecção de eventos duplicados/atrasados, reprocessamento e reconciliação transacional."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[185px]">
              <Select
                ariaLabel="Escopo de domínio operacional BI"
                value={selectedDomain}
                onChange={setSelectedDomain}
                options={[{ value: '', label: 'Todos os domínios' }, ...ANALYTICS_DOMAIN_OPTIONS]}
              />
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={syncMut.isPending}
              onClick={() => syncMut.mutate(false)}
            >
              <RefreshCw size={15} />
              Sincronizar
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={syncMut.isPending}
              onClick={() => syncMut.mutate(true)}
            >
              <RotateCcw size={15} />
              Reprocessar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={reconcileMut.isPending}
              onClick={() => reconcileMut.mutate(true)}
            >
              <ShieldCheck size={15} />
              Reconciliar & Corrigir
            </button>
          </div>
        }
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      ) : null}

      {opsQuery.error ? <ErrorBanner message={queryErrorMessage(opsQuery.error)} /> : null}
      {syncMut.error ? <ErrorBanner message={queryErrorMessage(syncMut.error)} /> : null}
      {reconcileMut.error ? <ErrorBanner message={queryErrorMessage(reconcileMut.error)} /> : null}
      {opsQuery.isLoading ? <LoadingBlock label="Carregando telemetria analítica..." /> : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Eventos processados"
              value={data.summary.processed}
              sub={`${data.summary.deduplicated} duplicados ignorados · ${data.summary.late} atrasados`}
              emphasis
            />
            <KpiCard
              label="Eventos pendentes (Outbox)"
              value={data.summary.pendingOutboxEvents}
              sub={`Atraso máximo atual: ${data.summary.maxLagSeconds}s`}
            />
            <KpiCard
              label="Falhas registradas"
              value={data.summary.failed}
              sub={`${data.summary.degradedCount} domínio(s) degradado(s)`}
            />
            <KpiCard
              label="Modelos ativos"
              value={data.modelVersions.length}
              sub="Versões rastreadas por domínio"
            />
          </div>

          <div className="card-panel overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">Watermarks e Saúde por Domínio</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface text-[11px] uppercase tracking-wider text-ink-faint">
                  <tr>
                    <th className="px-4 py-2.5">Domínio</th>
                    <th className="px-4 py-2.5">Versão</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Último Sync</th>
                    <th className="px-4 py-2.5">Duração</th>
                    <th className="px-4 py-2.5">Lag</th>
                    <th className="px-4 py-2.5">Processados / Dedup / Atrasados</th>
                    <th className="px-4 py-2.5">Reconciliação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {data.syncStates.map((st) => (
                    <tr key={st.id} className="hover:bg-surface/40">
                      <td className="px-4 py-2.5 font-semibold text-ink">{st.domain}</td>
                      <td className="px-4 py-2.5 text-ink-muted">v{st.modelVersion}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={
                            st.status === 'HEALTHY'
                              ? 'badge-active'
                              : st.status === 'DEGRADED'
                                ? 'badge-inactive'
                                : 'badge-warn'
                          }
                        >
                          {st.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-ink-muted">{formatDateTimeBr(st.lastSyncedAt)}</td>
                      <td className="px-4 py-2.5 text-ink-muted">{st.lastJobDurationMs} ms</td>
                      <td className="px-4 py-2.5 text-ink-muted">{st.dataLagSeconds}s</td>
                      <td className="px-4 py-2.5 text-ink-muted">
                        {st.eventsProcessedTotal} / {st.eventsDeduplicatedTotal} / {st.lateEventsTotal}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={
                            st.reconciliationStatus === 'VARIANCE_DETECTED'
                              ? 'badge-warn'
                              : st.reconciliationStatus
                                ? 'badge-active'
                                : 'badge-neutral'
                          }
                        >
                          {st.reconciliationStatus || 'PENDENTE'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card-panel overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold text-ink">Histórico de Jobs Analíticos</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface text-[11px] uppercase tracking-wider text-ink-faint">
                    <tr>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2">Domínio</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Lidos/Escritos</th>
                      <th className="px-3 py-2">Duração</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {data.jobRuns.map((job) => (
                      <tr key={job.id}>
                        <td className="px-3 py-2 font-medium text-ink">{job.jobType}</td>
                        <td className="px-3 py-2 text-ink-muted">{job.domain || 'ALL'}</td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              job.status === 'SUCCEEDED'
                                ? 'badge-active'
                                : job.status === 'FAILED'
                                  ? 'badge-inactive'
                                  : 'badge-warn'
                            }
                          >
                            {job.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-ink-muted">
                          {job.recordsRead} / {job.recordsWritten}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">{job.durationMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card-panel overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold text-ink">Últimas Reconciliações</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface text-[11px] uppercase tracking-wider text-ink-faint">
                    <tr>
                      <th className="px-3 py-2">Domínio / Métrica</th>
                      <th className="px-3 py-2 text-right">Transacional</th>
                      <th className="px-3 py-2 text-right">Analítico</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {data.reconciliations.map((rec) => (
                      <tr key={rec.id}>
                        <td className="px-3 py-2 text-ink">
                          <span className="font-semibold">{rec.domain}</span> · {rec.metricKey}
                        </td>
                        <td className="px-3 py-2 text-right text-ink-muted">
                          {Number(rec.transactionalValue).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-ink-muted">
                          {Number(rec.analyticalValue).toFixed(2)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              rec.status === 'VARIANCE_DETECTED' ? 'badge-warn' : 'badge-active'
                            }
                          >
                            {rec.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
