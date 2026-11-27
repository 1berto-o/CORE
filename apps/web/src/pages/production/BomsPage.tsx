import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Item = { id: string; code?: string; name?: string; version?: string; status?: string };

export function BomsPage() {
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['boms'],
    queryFn: () => api<{ data: Item[] } | Item[]>('/boms'),
  });

  const rows = Array.isArray(data) ? data : data?.data;

  return (
    <div>
      <PageHeader eyebrow="Produção" title="Estruturas BOM" description="Listas de materiais e revisões." />
      {isLoading ? <LoadingBlock /> : null}
      {isError ? (
        <>
          <ErrorBanner message={queryErrorMessage(error)} />
          <EmptyState title="Não foi possível listar BOMs" />
        </>
      ) : null}
      {!isLoading && !isError && (!rows || rows.length === 0) ? (
        <EmptyState title="Nenhuma estrutura BOM" hint="Cadastros aparecerão aqui quando disponíveis." />
      ) : null}
      {rows?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Versão</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono text-xs">{row.code || row.id.slice(0, 8)}</td>
                  <td>{row.name || '—'}</td>
                  <td>{row.version || '—'}</td>
                  <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                  <td>
                    <Link className="btn-ghost py-1 text-xs" to={`/boms/${row.id}`}>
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