import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { InlineEmpty, Section, StatusPill, fmtDate, fmtNumber } from '../../components/module-ui';
import type { Schedule } from './project-types';

const DAY = 86_400_000;

function ts(v?: string | null): number | null {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
}

const BAR_COLOR: Record<string, string> = {
  TODO: 'bg-ink-faint',
  IN_PROGRESS: 'bg-accent',
  BLOCKED: 'bg-warn',
  DONE: 'bg-success',
  CANCELLED: 'bg-ink-faint opacity-40',
};

export function ProjectSchedulePage() {
  const { id = '' } = useParams();
  const q = useQuery({
    queryKey: ['project', id, 'schedule'],
    queryFn: () => api<Schedule>(`/projects/${id}/schedule`),
    enabled: !!id,
  });
  const s = q.data;

  if (q.isLoading) return <LoadingBlock label="Carregando cronograma..." />;
  if (!s) {
    return (
      <div>
        <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
        <EmptyState title="Cronograma indisponível" />
        <Link className="btn-secondary mt-4 inline-flex" to={`/projects/${id}`}>
          Voltar ao projeto
        </Link>
      </div>
    );
  }

  const start = ts(s.range.start);
  const end = ts(s.range.end);
  const hasRange = start !== null && end !== null;
  const t0 = hasRange ? start : 0;
  // pad one day on each side so edge bars stay visible
  const spanStart = hasRange ? t0 - DAY : 0;
  const span = hasRange ? Math.max(end - start + 2 * DAY, DAY) : 1;
  const pos = (t: number) => ((t - spanStart) / span) * 100;

  const now = Date.now();
  const todayPct = hasRange && now >= spanStart && now <= spanStart + span ? pos(now) : null;

  // month ticks
  const ticks: Array<{ left: number; label: string }> = [];
  if (hasRange) {
    const d = new Date(spanStart);
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
    while (d.getTime() <= spanStart + span) {
      if (d.getTime() >= spanStart) {
        ticks.push({
          left: pos(d.getTime()),
          label: d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
        });
      }
      d.setUTCMonth(d.getUTCMonth() + 1);
      if (ticks.length > 60) break;
    }
  }

  const projStart = ts(s.project.plannedStartDate);
  const projEnd = ts(s.project.plannedEndDate);
  const taskById = new Map(s.tasks.map((t) => [t.id, t]));

  const Track = ({ children }: { children: React.ReactNode }) => (
    <div className="relative h-6 flex-1 rounded bg-canvas-overlay">
      {ticks.map((t) => (
        <div key={t.left} className="absolute inset-y-0 w-px bg-line" style={{ left: `${t.left}%` }} />
      ))}
      {todayPct !== null ? <div className="absolute inset-y-0 w-px bg-danger" style={{ left: `${todayPct}%` }} title="Hoje" /> : null}
      {children}
    </div>
  );

  const bar = (a: number | null, b: number | null, cls: string, label: string, pct?: number) => {
    if (a === null && b === null) return <span className="absolute left-2 top-1 text-[11px] text-ink-faint">sem datas</span>;
    const from = a ?? (b as number);
    const to = b ?? (a as number);
    const left = pos(Math.min(from, to));
    const width = Math.max(pos(Math.max(from, to) + DAY) - left, 0.8);
    return (
      <div
        className={`absolute inset-y-1 overflow-hidden rounded ${cls}`}
        style={{ left: `${left}%`, width: `${width}%` }}
        title={label}
      >
        {pct !== undefined ? <div className="h-full bg-black/25" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /> : null}
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title={`Cronograma — ${s.project.number}`}
        description={`${s.project.name} · ${fmtDate(s.range.start)} → ${fmtDate(s.range.end)}`}
        actions={
          <>
            <Link className="btn-secondary" to={`/projects/${id}`}>
              Voltar ao projeto
            </Link>
            <StatusPill status={s.project.status} />
          </>
        }
      />

      {!hasRange ? (
        <EmptyState
          title="Sem datas planejadas"
          hint="Informe datas previstas no projeto, nas tarefas ou nos marcos para visualizar o cronograma."
        />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-4 text-xs text-ink-muted">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-4 rounded bg-accent" /> Em andamento
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-4 rounded bg-success" /> Concluída
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-4 rounded bg-warn" /> Bloqueada
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-4 rounded bg-ink-faint" /> A fazer
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-px bg-danger" /> Hoje
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rotate-45 bg-accent-strong" /> Marco
            </span>
          </div>

          <div className="card-panel overflow-x-auto p-4" data-testid="gantt">
            <div className="min-w-[720px]">
              <div className="mb-2 flex items-end gap-3">
                <div className="w-56 shrink-0 text-xs uppercase tracking-wide text-ink-faint">Item</div>
                <div className="relative h-4 flex-1">
                  {ticks.map((t) => (
                    <span key={t.left} className="absolute text-[10px] text-ink-faint" style={{ left: `${t.left}%` }}>
                      {t.label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="w-56 shrink-0 truncate text-sm font-medium text-ink" title={s.project.name}>
                    {s.project.number} — {s.project.name}
                  </div>
                  <Track>
                    {bar(projStart, projEnd, 'bg-accent-strong opacity-70', `Projeto: ${fmtDate(s.project.plannedStartDate)} → ${fmtDate(s.project.plannedEndDate)}`, Number(s.project.percentComplete))}
                  </Track>
                </div>

                {s.tasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-3">
                    <div className="w-56 shrink-0 truncate text-sm text-ink" title={t.title}>
                      <span className="font-mono text-[11px] text-ink-faint">{t.number}</span>{' '}
                      <span className={t.overdue ? 'text-danger' : ''}>{t.title}</span>
                    </div>
                    <Track>
                      {bar(
                        ts(t.plannedStartDate),
                        ts(t.plannedEndDate),
                        `${BAR_COLOR[t.status] || 'bg-accent'}${t.overdue ? ' ring-1 ring-danger' : ''}`,
                        `${t.title}: ${fmtDate(t.plannedStartDate)} → ${fmtDate(t.plannedEndDate)} (${fmtNumber(t.percentComplete, 0)}%)`,
                        Number(t.percentComplete),
                      )}
                    </Track>
                  </div>
                ))}

                {s.milestones.map((m) => {
                  const t = ts(m.plannedDate);
                  return (
                    <div key={m.id} className="flex items-center gap-3">
                      <div className="w-56 shrink-0 truncate text-sm text-ink" title={m.name}>
                        ◆ <span className={m.late ? 'text-danger' : ''}>{m.name}</span>
                      </div>
                      <Track>
                        {t !== null ? (
                          <div
                            className={`absolute top-1.5 h-3 w-3 -translate-x-1/2 rotate-45 ${m.reached ? 'bg-success' : m.late ? 'bg-danger' : 'bg-accent-strong'}`}
                            style={{ left: `${pos(t + DAY / 2)}%` }}
                            title={`${m.name}: ${fmtDate(m.plannedDate)}${m.reached ? ' (atingido)' : m.late ? ' (atrasado)' : ''}`}
                          />
                        ) : null}
                      </Track>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="mt-6">
        <Section title="Tarefas do cronograma">
          {s.tasks.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Número</th>
                    <th>Título</th>
                    <th>Status</th>
                    <th>Início</th>
                    <th>Término</th>
                    <th>Real</th>
                    <th>%</th>
                  </tr>
                </thead>
                <tbody>
                  {s.tasks.map((t) => (
                    <tr key={t.id}>
                      <td className="font-mono text-xs">{t.number}</td>
                      <td>{t.title}</td>
                      <td>
                        <StatusPill status={t.overdue ? 'OVERDUE' : t.status} />
                      </td>
                      <td>{fmtDate(t.plannedStartDate)}</td>
                      <td className={t.overdue ? 'font-medium text-danger' : ''}>{fmtDate(t.plannedEndDate)}</td>
                      <td>
                        {fmtDate(t.actualStartDate)} → {fmtDate(t.actualEndDate)}
                      </td>
                      <td>{fmtNumber(t.percentComplete, 0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <InlineEmpty>Nenhuma tarefa neste projeto.</InlineEmpty>
          )}
        </Section>

        {s.dependencies.length ? (
          <Section title="Dependências">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Predecessora</th>
                    <th>Tipo</th>
                    <th>Sucessora</th>
                    <th>Defasagem (dias)</th>
                  </tr>
                </thead>
                <tbody>
                  {s.dependencies.map((d) => (
                    <tr key={d.id}>
                      <td>{taskById.get(d.predecessorId)?.title || d.predecessorId.slice(0, 8)}</td>
                      <td>{d.dependencyType}</td>
                      <td>{taskById.get(d.successorId)?.title || d.successorId.slice(0, 8)}</td>
                      <td>{d.lagDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        ) : null}
      </div>
    </div>
  );
}
