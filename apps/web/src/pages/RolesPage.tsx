import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type Role = {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
  permissions?: string[];
};

export function RolesPage() {
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: () => api<{ data: Role[] }>('/roles'),
  });
  const permissions = useQuery({
    queryKey: ['permissions'],
    queryFn: () => api<Array<{ code: string; module: string; action: string }>>('/roles/permissions'),
  });

  return (
    <div>
      <PageHeader title="Papéis e permissões" description="RBAC granular por módulo e ação." />
      {roles.isLoading ? <LoadingBlock /> : null}
      {!roles.isLoading && !roles.data?.data?.length ? <EmptyState title="Nenhum papel" /> : null}
      {roles.data?.data?.length ? (
        <div className="mb-8 table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Papel</th>
                <th>Código</th>
                <th>Sistema</th>
                <th>Permissões</th>
              </tr>
            </thead>
            <tbody>
              {roles.data.data.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.name}</td>
                  <td className="font-mono text-xs">{r.code}</td>
                  <td>{r.isSystem ? 'Sim' : 'Não'}</td>
                  <td className="max-w-md text-xs text-ink-muted">
                    {(r.permissions || []).slice(0, 8).join(', ')}
                    {(r.permissions || []).length > 8 ? '…' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
        Catálogo de permissões
      </h2>
      {permissions.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Módulo</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {permissions.data.map((p) => (
                <tr key={p.code}>
                  <td className="font-mono text-xs">{p.code}</td>
                  <td>{p.module}</td>
                  <td>{p.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
