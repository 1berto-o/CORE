import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { InlineEmpty, Section, StatusPill, fmtMoney, fmtNumber } from '../../components/module-ui';
import type { Portfolio, Program, ProjectsReportSummary } from './project-types';

export function ProjectReportsPage() {
  const [portfolioId, setPortfolioId] = useState('');
  const [programId, setProgramId] = useState('');

  const portfoliosQ = useQuery({
    queryKey: ['project-portfolios'],
    queryFn: () => api<Portfolio[]>('/projects/portfolios'),
  });
  const programsQ = useQuery({
    queryKey: ['project-programs', portfolioId],
    queryFn: () => api<Program[]>(`/projects/programs${portfolioId ? `?portfolioId=${portfolioId}` : ''}`),
  });

  const q = useQuery({
    queryKey: ['projects-report-summary', portfolioId, programId],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (portfolioId) qs.set('portfolioId', portfolioId);
      if (programId) qs.set('programId', programId);
      const s = qs.toString();
      return api<ProjectsReportSummary>(`/projects/reports/summary${s ? `?${s}` : ''}`);
    },
  });
  const r = q.data;

  const Bars = ({ rows, label }: { rows: Array<{ key: string; value: number }>; label: (k: string) => React.ReactNode }) => {
    const max = Math.max(1, ...rows.map((x) => x.value));
    return (
      <div className="card-panel space-y-2 p-4">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center gap-3 text-sm">
            <div className="w-36 shrink-0">{label(row.key)}</div>
            <div className="h-2 flex-1 overflow-hidden rounded bg-canvas-overlay">
              <div className="h-full rounded bg-accent" style={{ width: `${(row.value / max) * 100}%` }} />
            </div>
            <div className="w-12 text-right tabular-nums text-ink">{row.value}</div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Relatórios de projetos"
        description="Resumo agregado por status, prioridade, horas, orçamento e marcos."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <div>
          <label className="label" htmlFor="pr-pf">
            Portfólio
          </label>
          <Select
            id="pr-pf"
            ariaLabel="Portfólio"
            value={portfolioId}
            loading={portfoliosQ.isLoading}
            onChange={(v) => {
              setPortfolioId(v);
              setProgramId('');
            }}
            options={[
              { value: '', label: 'Todos' },
              ...(portfoliosQ.data || []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="pr-pg">
            Programa
          </label>
          <Select
            id="pr-pg"
            ariaLabel="Programa"
            value={programId}
            loading={programsQ.isLoading}
            onChange={setProgramId}
            options={[
              { value: '', label: 'Todos' },
              ...(programsQ.data || []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
            ]}
          />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Relatório indisponível" /> : null}
      {r ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Progresso médio" value={`${fmtNumber(r.averagePercentComplete, 1)}%`} />
            <KpiCard label="Orçamento dos projetos" value={fmtMoney(r.budgetAmountTotal)} />
            <KpiCard label="Planejado (linhas)" value={fmtMoney(r.budget.planned)} />
            <KpiCard label="Realizado" value={fmtMoney(r.budget.actual)} sub={`Variação: ${fmtMoney(r.budget.variance)}`} />
            <KpiCard label="Tarefas" value={r.tasks.count} />
            <KpiCard label="Horas estimadas" value={fmtNumber(r.tasks.estimateHours)} />
            <KpiCard label="Horas realizadas" value={fmtNumber(r.tasks.actualHours)} />
            <KpiCard
              label="Marcos atrasados"
              value={r.milestones.late}
              emphasis={r.milestones.late > 0}
              sub={`${r.milestones.reached} atingidos · ${r.milestones.pending} pendentes`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Projetos por status">
              {r.byStatus.length ? (
                <Bars rows={r.byStatus.map((x) => ({ key: x.status, value: x.count }))} label={(k) => <StatusPill status={k} />} />
              ) : (
                <InlineEmpty>Sem projetos.</InlineEmpty>
              )}
            </Section>
            <Section title="Projetos por prioridade">
              {r.byPriority.length ? (
                <Bars rows={r.byPriority.map((x) => ({ key: x.priority, value: x.count }))} label={(k) => <StatusPill status={k} />} />
              ) : (
                <InlineEmpty>Sem projetos.</InlineEmpty>
              )}
            </Section>
            <Section title="Horas apontadas por status">
              {r.timesheetHoursByStatus.length ? (
                <Bars
                  rows={r.timesheetHoursByStatus.map((x) => ({ key: x.status, value: Number(x.hours) }))}
                  label={(k) => <StatusPill status={k} />}
                />
              ) : (
                <InlineEmpty>Sem apontamentos.</InlineEmpty>
              )}
            </Section>
            <Section title="Alocação de recursos">
              <div className="grid gap-3 sm:grid-cols-2">
                <KpiCard label="Horas planejadas" value={fmtNumber(r.allocation.plannedHours)} />
                <KpiCard label="Horas alocadas" value={fmtNumber(r.allocation.allocatedHours)} />
              </div>
            </Section>
          </div>
        </>
      ) : null}
    </div>
  );
}
