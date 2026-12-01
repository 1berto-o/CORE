import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Section } from '../../components/module-ui';
import type { WorkflowDashboardData, WorkflowServiceAction } from './workflow-types';

export function WorkflowReportsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [opMsg, setOpMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);

  const q = useQuery({
    queryKey: ['workflow-reports', from, to],
    queryFn: () => api<WorkflowDashboardData>(`/workflows/reports/summary?${qs.toString()}`),
  });

  const catalogQuery = useQuery({
    queryKey: ['workflow-service-catalog'],
    queryFn: () => api<WorkflowServiceAction[]>('/workflows/integrations/catalog'),
  });

  const runTimersMut = useMutation({
    mutationFn: () => api<{ processed: number }>('/workflows/timers/process-due', { method: 'POST' }),
    onSuccess: (r) => {
      setErrMsg(null);
      setOpMsg(`Timers vencidos processados: ${r.processed}`);
      void qc.invalidateQueries({ queryKey: ['workflow-reports'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const runEscMut = useMutation({
    mutationFn: () => api<{ escalatedCount: number }>('/workflows/escalations/process-due', { method: 'POST' }),
    onSuccess: (r) => {
      setErrMsg(null);
      setOpMsg(`Tarefas escalonadas por SLA: ${r.escalatedCount}`);
      void qc.invalidateQueries({ queryKey: ['workflow-reports'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Relatórios, SLA e Integrações"
        description="Indicadores operacionais de cumprimento de SLA, gargalos e catálogo de integrações permitidas."
        actions={
          hasPermission('workflow.admin') ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => runTimersMut.mutate()}>
                <Clock size={14} />
                Processar Timers Vencidos
              </button>
              <button type="button" className="btn-secondary" onClick={() => runEscMut.mutate()}>
                <RefreshCw size={14} />
                Verificar Escalonamentos SLA
              </button>
            </>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <div>
          <label className="label text-xs">Início</label>
          <input className="input py-1.5 text-xs" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label text-xs">Fim</label>
          <input className="input py-1.5 text-xs" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : errMsg} />
      {opMsg ? (
        <div className="mb-4 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {opMsg}
        </div>
      ) : null}
      {q.isLoading ? <LoadingBlock /> : null}

      {q.data ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Total de instâncias" value={q.data.kpis.totalInstances} />
            <KpiCard label="SLA Cumprido" value={q.data.kpis.slaMet} />
            <KpiCard label="SLA Violado" value={q.data.kpis.slaBreached} emphasis={q.data.kpis.slaBreached > 0} />
            <KpiCard label="Duração média" value={`${q.data.kpis.avgDurationMinutes} min`} />
          </div>

          <Section title="Gargalos e Atrasos por Etapa">
            <div className="card-panel overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-xs text-ink-faint">
                  <tr>
                    <th className="px-4 py-2.5">Nó / Etapa</th>
                    <th className="px-4 py-2.5">Tarefas abertas</th>
                    <th className="px-4 py-2.5">Em atraso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {q.data.bottlenecks.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-xs text-ink-muted">
                        Sem etapas abertas no período selecionado.
                      </td>
                    </tr>
                  ) : (
                    q.data.bottlenecks.map((b) => (
                      <tr key={b.nodeKey}>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink">{b.nodeKey}</td>
                        <td className="px-4 py-2.5 tabular-nums">{b.openCount}</td>
                        <td className="px-4 py-2.5 tabular-nums text-danger">{b.overdueCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      ) : null}

      <Section title="Registro de Integrações CORE Permitidas (Service Tasks)">
        <div className="card-panel overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-ink-faint">
              <tr>
                <th className="px-4 py-2.5">Identificador</th>
                <th className="px-4 py-2.5">Módulo</th>
                <th className="px-4 py-2.5">Ação</th>
                <th className="px-4 py-2.5">Permissão exigida</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {(catalogQuery.data || []).map((a) => (
                <tr key={a.actionKey}>
                  <td className="px-4 py-2.5 font-mono text-xs text-accent-strong">{a.actionKey}</td>
                  <td className="px-4 py-2.5 text-xs">{a.module}</td>
                  <td className="px-4 py-2.5 text-xs">
                    <div className="font-medium text-ink">{a.label}</div>
                    <div className="text-ink-faint">{a.description}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-ink-muted">{a.requiredPermission}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
