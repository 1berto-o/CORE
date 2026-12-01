import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Section } from '../../components/module-ui';
import { HrStatus } from './hr-ui';
import { CANDIDATE_PIPELINE, EMPLOYMENT_STATUS_LABELS, type HrDashboard } from './hr-types';

function CountGrid({ entries }: { entries: Array<{ status: string; value: number }> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {entries.map((e) => (
        <div key={e.status} className="card-panel p-3 text-sm">
          <HrStatus status={e.status} />
          <div className="mt-2 font-display text-2xl font-semibold tabular-nums text-ink">{e.value}</div>
        </div>
      ))}
    </div>
  );
}

export function HrDashboardPage() {
  const { hasPermission } = useAuth();
  const q = useQuery({
    queryKey: ['hr-dashboard'],
    queryFn: () => api<HrDashboard>('/hr/dashboard'),
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Dashboard de RH"
        description="Visão geral de colaboradores, afastamentos, recrutamento e alocações do contexto ativo."
        actions={
          <>
            {hasPermission('hr.employees.read') ? (
              <Link className="btn-secondary" to="/hr/employees">
                Colaboradores
              </Link>
            ) : null}
            {hasPermission('hr.absences.read') ? (
              <Link className="btn-secondary" to="/hr/leave">
                Afastamentos
              </Link>
            ) : null}
            {hasPermission('hr.recruitment.read') ? (
              <Link className="btn-secondary" to="/hr/recruitment">
                Recrutamento
              </Link>
            ) : null}
          </>
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard indisponível" /> : null}
      {d ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Headcount ativo" value={d.employees.headcount} sub="Ativos, afastados e suspensos" />
            <KpiCard label="Admissões (30 dias)" value={d.employees.hiresLast30Days} />
            <KpiCard label="Desligamentos (30 dias)" value={d.employees.terminationsLast30Days} emphasis={d.employees.terminationsLast30Days > 0} />
            <KpiCard label="Vagas abertas" value={d.recruitment.openPositions} sub="Posições com vaga disponível" />
            <KpiCard label="Afastamentos pendentes" value={d.leave.pendingApproval} emphasis={d.leave.pendingApproval > 0} sub="Aguardando aprovação" />
            <KpiCard label="Afastados hoje" value={d.leave.onLeaveToday} />
            <KpiCard label="Afastamentos nos próximos 30 dias" value={d.leave.startingNext30Days} />
            <KpiCard
              label="Superalocados"
              value={d.allocations.overallocatedEmployees}
              emphasis={d.allocations.overallocatedEmployees > 0}
              sub={`${d.allocations.employeesAllocated} colaborador(es) alocado(s)`}
            />
          </div>

          <Section title="Colaboradores por situação">
            <CountGrid
              entries={(Object.keys(EMPLOYMENT_STATUS_LABELS) as string[]).map((s) => ({
                status: s,
                value: d.employees.byStatus[s] ?? 0,
              }))}
            />
          </Section>

          <Section
            title="Requisições em andamento"
            actions={
              hasPermission('hr.recruitment.read') ? (
                <Link className="btn-secondary py-1 text-xs" to="/hr/recruitment">
                  Ver recrutamento
                </Link>
              ) : null
            }
          >
            <CountGrid
              entries={(['PENDING_APPROVAL', 'APPROVED', 'OPEN'] as const).map((s) => ({
                status: s,
                value: d.recruitment.requisitionsInFlight[s] ?? 0,
              }))}
            />
            <p className="mt-2 text-xs text-ink-faint">
              {d.recruitment.openOpenings} divulgação(ões) de vaga em aberto.
            </p>
          </Section>

          <Section
            title="Candidatos por etapa"
            actions={
              hasPermission('hr.recruitment.read') ? (
                <Link className="btn-secondary py-1 text-xs" to="/hr/candidates">
                  Ver candidatos
                </Link>
              ) : null
            }
          >
            <CountGrid
              entries={[...CANDIDATE_PIPELINE, 'REJECTED', 'WITHDRAWN'].map((s) => ({
                status: s,
                value: d.recruitment.candidatesByStatus[s] ?? 0,
              }))}
            />
          </Section>
        </>
      ) : null}
    </div>
  );
}
