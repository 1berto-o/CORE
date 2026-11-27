import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Item = { id: string; code?: string; name?: string; status?: string };

export function RoutingsPage() {
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['routings'],
    queryFn: () => api<{ data: Item[] } | Item[]>('/routings'),
  });
  const rows = Array.isArray(data) ? data : data?.data;

  return (
    <div>
      <PageHeader eyebrow="Produção" title="Roteiros" description="Sequências operacionais e centros." />
      {isLoading ? <LoadingBlock /> : null}
      {isError ? (
        <>
          <ErrorBanner message={queryErrorMessage(error)} />
          <EmptyState title="Não foi possível listar roteiros" />
        </>
      ) : null}
      {!isLoading && !isError && (!rows || rows.length === 0) ? <EmptyState title="Nenhum roteiro" /> : null}
      {rows?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.code || r.id.slice(0, 8)}</td>
                  <td>{r.name || '—'}</td>
                  <td>{r.status ? <StatusBadge status={r.status} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}