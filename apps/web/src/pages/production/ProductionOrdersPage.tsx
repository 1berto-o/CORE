import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Item = { id: string; number?: string; status?: string; productName?: string };

export function ProductionOrdersPage() {
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['production-orders'],
    queryFn: () => api<{ data: Item[] } | Item[]>('/production-orders'),
  });
  const rows = Array.isArray(data) ? data : data?.data;

  return (
    <div>
      <PageHeader eyebrow="Produção" title="Ordens de produção" description="Planejamento e execução fabril." />
      {isLoading ? <LoadingBlock /> : null}
      {isError ? (
        <>
          <ErrorBanner message={queryErrorMessage(error)} />
          <EmptyState title="Não foi possível listar ordens de produção" />
        </>
      ) : null}
      {!isLoading && !isError && (!rows || rows.length === 0) ? <EmptyState title="Nenhuma ordem de produção" /> : null}
      {rows?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Produto</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.number || r.id.slice(0, 8)}</td>
                  <td>{r.productName || '—'}</td>
                  <td>{r.status ? <StatusBadge status={r.status} /> : '—'}</td>
                  <td>
                    <Link className="btn-ghost py-1 text-xs" to={`/production-orders/${r.id}`}>
                      Detalhe
                    </Link>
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