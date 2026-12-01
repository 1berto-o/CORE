import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import type { CrmOpportunity, Paginated } from './crm-types';

export function OpportunitiesPage() {
  const q = useQuery({
    queryKey: ['crm-opportunities'],
    queryFn: () => api<Paginated<CrmOpportunity>>('/crm/opportunities?pageSize=100'),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Oportunidades"
        description="Funil de vendas e negociações em andamento."
        actions={
          <Link className="btn-secondary" to="/crm/pipeline">
            Ver pipeline
          </Link>
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? <EmptyState title="Nenhuma oportunidade" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Título</th>
                <th>Estágio</th>
                <th>Valor</th>
                <th>Probabilidade</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">
                    <Link className="text-accent hover:underline" to={`/crm/opportunities/${r.id}`}>
                      {r.number || r.id.slice(0, 8)}
                    </Link>
                  </td>
                  <td>{r.title}</td>
                  <td>{r.stage?.name || '—'}</td>
                  <td>
                    {r.amount ?? '—'}
                    {r.currency ? ` ${r.currency}` : ''}
                  </td>
                  <td>{r.probability != null ? `${r.probability}%` : '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}