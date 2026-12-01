import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';
import type { CrmDashboard } from './crm-types';

export function CrmDashboardPage() {
  const q = useQuery({
    queryKey: ['crm-dashboard'],
    queryFn: () => api<CrmDashboard>('/crm/dashboard'),
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Dashboard comercial"
        description="Leads, oportunidades e atividades do contexto ativo."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn-secondary" to="/crm/leads">
              Leads
            </Link>
            <Link className="btn-secondary" to="/crm/pipeline">
              Pipeline
            </Link>
          </div>
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard indisponível" /> : null}
      {d ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Leads abertos" value={d.leads.open} />
          <KpiCard label="Leads qualificados" value={d.leads.qualified} />
          <KpiCard label="Oportunidades abertas" value={d.opportunities.open} emphasis />
          <KpiCard label="Ganhas" value={d.opportunities.won} />
          <KpiCard label="Perdidas" value={d.opportunities.lost} />
          <KpiCard label="Valor em pipeline" value={d.opportunities.openAmount ?? '—'} />
          <KpiCard label="Atividades atrasadas" value={d.activities.overdue} emphasis />
        </div>
      ) : null}
    </div>
  );
}
