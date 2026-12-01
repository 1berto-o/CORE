import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { LoadingBlock } from '../../components/ui';
import type { CrmTimelineEvent, Paginated } from './crm-types';

export function CrmTimelinePanel({
  entityType,
  entityId,
}: {
  entityType: 'LEAD' | 'OPPORTUNITY' | 'PARTNER';
  entityId: string;
}) {
  const q = useQuery({
    queryKey: ['crm-timeline', entityType, entityId],
    queryFn: () =>
      api<Paginated<CrmTimelineEvent> | CrmTimelineEvent[]>(
        `/crm/timeline?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`,
      ),
    enabled: !!entityId,
  });

  const rows = Array.isArray(q.data) ? q.data : q.data?.data || [];

  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Linha do tempo</h2>
      {q.isLoading ? <LoadingBlock label="Carregando timeline..." /> : null}
      {!q.isLoading && !rows.length ? (
        <p className="text-sm text-ink-muted">Nenhum evento registrado.</p>
      ) : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Tipo</th>
                <th>Resumo</th>
                <th>Autor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="text-xs whitespace-nowrap">
                    {new Date(e.createdAt).toLocaleString('pt-BR')}
                  </td>
                  <td className="font-mono text-xs">{e.eventType}</td>
                  <td>{e.title || '—'}</td>
                  <td>{e.createdById || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}