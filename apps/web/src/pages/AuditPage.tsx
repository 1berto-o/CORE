import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type AuditRow = {
  id: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  result: string;
  createdAt: string;
  actor?: { name: string; email: string } | null;
};

export function AuditPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['audit'],
    queryFn: () => api<{ data: AuditRow[] }>('/audit'),
  });

  return (
    <div>
      <PageHeader
        title="Auditoria"
        description="Registros imutáveis de operações críticas (somente leitura)."
      />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Sem registros" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Ação</th>
                <th>Recurso</th>
                <th>Resultado</th>
                <th>Usuário</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.createdAt).toLocaleString('pt-BR')}</td>
                  <td className="font-mono text-xs">{row.action}</td>
                  <td>
                    {row.resourceType}
                    {row.resourceId ? (
                      <span className="ml-1 font-mono text-[11px] text-ink-faint">
                        {row.resourceId.slice(0, 8)}
                      </span>
                    ) : null}
                  </td>
                  <td>{row.result}</td>
                  <td>{row.actor?.name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
