import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type Summary = {
  counts: { companies: number; branches: number; users: number; auditEvents: number };
  recentAudit: Array<{
    id: string;
    action: string;
    resourceType: string;
    createdAt: string;
    actor?: { name: string } | null;
  }>;
};

export function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Summary>('/dashboard/summary'),
  });

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Visão consolidada do contexto empresarial ativo."
      />
      {isLoading ? <LoadingBlock /> : null}
      {error ? <EmptyState title="Não foi possível carregar o dashboard" hint={String(error)} /> : null}
      {data ? (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Empresas', data.counts.companies],
              ['Filiais', data.counts.branches],
              ['Usuários', data.counts.users],
              ['Eventos de auditoria', data.counts.auditEvents],
            ].map(([label, value]) => (
              <div key={String(label)} className="card-panel p-4">
                <div className="text-xs uppercase tracking-wide text-ink-faint">{label}</div>
                <div className="mt-2 font-display text-3xl font-semibold">{value}</div>
              </div>
            ))}
          </div>
          <div className="card-panel p-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
              Atividade recente
            </h2>
            {data.recentAudit.length === 0 ? (
              <EmptyState title="Sem eventos de auditoria ainda" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ação</th>
                      <th>Recurso</th>
                      <th>Usuário</th>
                      <th>Quando</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentAudit.map((row) => (
                      <tr key={row.id}>
                        <td className="font-mono text-xs">{row.action}</td>
                        <td>{row.resourceType}</td>
                        <td>{row.actor?.name || '—'}</td>
                        <td>{new Date(row.createdAt).toLocaleString('pt-BR')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
