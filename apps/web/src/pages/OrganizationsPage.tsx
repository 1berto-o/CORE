import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';

export function OrganizationsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => api<{ data: Array<Record<string, unknown>> }>('/organizations'),
  });

  return (
    <div>
      <PageHeader title="Organizações" description="Tenants aos quais você possui acesso." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && (!data?.data?.length) ? <EmptyState title="Nenhuma organização" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Slug</th>
                <th>Documento</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((org) => (
                <tr key={String(org.id)}>
                  <td className="font-medium">{String(org.name)}</td>
                  <td className="font-mono text-xs">{String(org.slug)}</td>
                  <td>{String(org.document || '—')}</td>
                  <td>
                    <StatusBadge status={String(org.status)} />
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
