import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../components/ui';
import { queryErrorMessage } from '../lib/query-errors';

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

  const counts = data?.counts;
  const maxAudit = counts ? Math.max(counts.auditEvents, 1) : 1;

  return (
    <div>
      <PageHeader
        eyebrow="Visão geral"
        title="Dashboard"
        description="Visão consolidada do contexto empresarial ativo."
      />
      {isLoading ? <LoadingBlock /> : null}
      {error ? (
        <>
          <ErrorBanner message={queryErrorMessage(error)} />
          <EmptyState title="Não foi possível carregar o dashboard" />
        </>
      ) : null}
      {data && counts ? (
        <>
          <div className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Empresas" value={counts.companies} emphasis />
            <KpiCard label="Filiais" value={counts.branches} />
            <KpiCard label="Usuários" value={counts.users} />
            <KpiCard
              label="Eventos de auditoria"
              value={counts.auditEvents}
              sub="Registros no período recente"
            />
          </div>

          {counts.auditEvents > 0 ? (
            <div className="card-panel mb-6 p-5">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Volume de auditoria (contagem real)
              </h2>
              <div className="flex items-end gap-2">
                {[
                  ['Empresas', counts.companies],
                  ['Filiais', counts.branches],
                  ['Usuários', counts.users],
                  ['Auditoria', counts.auditEvents],
                ].map(([label, n]) => (
                  <div key={String(label)} className="flex flex-1 flex-col items-center gap-2">
                    <div
                      className="w-full max-w-[4rem] rounded-t bg-accent/80"
                      style={{ height: `${Math.max(8, (Number(n) / maxAudit) * 96)}px` }}
                      title={`${label}: ${n}`}
                    />
                    <span className="text-[10px] text-ink-faint">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="card-panel p-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
              Atividade recente
            </h2>
            {data.recentAudit.length === 0 ? (
              <EmptyState title="Sem eventos de auditoria ainda" hint="As ações dos usuários aparecerão aqui." />
            ) : (
              <div className="table-wrap border-0 bg-transparent">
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
                        <td className="text-ink-muted">{new Date(row.createdAt).toLocaleString('pt-BR')}</td>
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