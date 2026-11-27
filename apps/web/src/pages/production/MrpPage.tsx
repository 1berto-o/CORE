import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Suggestion = {
  id: string;
  kind?: string;
  type?: string;
  status?: string;
  itemCode?: string;
  itemName?: string;
  quantity?: string;
  suggestedQty?: string;
  requiredDate?: string;
};

type Run = { id: string; number: string; status: string; stale?: boolean; createdAt: string; summary?: Record<string, unknown> };

export function MrpPage() {
  const { session, hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);

  const runs = useQuery({
    queryKey: ['mrp-runs'],
    queryFn: () => api<Run[] | { data: Run[] }>('/mrp/runs'),
  });
  const suggestions = useQuery({
    queryKey: ['mrp-suggestions'],
    queryFn: () => api<Suggestion[] | { data: Suggestion[] }>('/mrp'),
  });

  const runList = Array.isArray(runs.data) ? runs.data : runs.data?.data;
  const rows = Array.isArray(suggestions.data) ? suggestions.data : suggestions.data?.data;

  const runMrp = useMutation({
    mutationFn: async () => {
      const companyId = session?.context.companyId;
      if (!companyId) throw new Error('Selecione uma empresa no cabeçalho');
      const start = new Date();
      const end = new Date();
      end.setUTCDate(end.getUTCDate() + days);
      return api('/mrp/runs', {
        method: 'POST',
        body: {
          companyId,
          branchId: session.context.branchId || undefined,
          horizonStart: start.toISOString().slice(0, 10),
          horizonEnd: end.toISOString().slice(0, 10),
        },
      });
    },
    onSuccess: async () => {
      setError(null);
      await qc.invalidateQueries({ queryKey: ['mrp-runs'] });
      await qc.invalidateQueries({ queryKey: ['mrp-suggestions'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const act = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'approve' | 'reject' | 'convert' }) =>
      api(`/mrp/suggestions/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['mrp-suggestions'] });
      await qc.invalidateQueries({ queryKey: ['production-orders'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div>
      <PageHeader
        eyebrow="Produção"
        title="Planejamento MRP"
        description="Sugestões de compra e produção — sem execução automática."
        actions={
          hasPermission('mrp.run') ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-ink-muted">
                Horizonte (dias)
                <input
                  className="input ml-2 w-20 py-1.5"
                  type="number"
                  min={7}
                  max={180}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value) || 30)}
                />
              </label>
              <button
                className="btn-primary"
                type="button"
                disabled={runMrp.isPending}
                onClick={() => {
                  if (confirm('Executar MRP neste horizonte?')) runMrp.mutate();
                }}
              >
                {runMrp.isPending ? 'Calculando…' : 'Executar MRP'}
              </button>
            </div>
          ) : null
        }
      />
      <ErrorBanner message={error} />
      {runs.isLoading || suggestions.isLoading ? <LoadingBlock /> : null}
      {suggestions.isError ? <ErrorBanner message={queryErrorMessage(suggestions.error)} /> : null}

      {runList?.length ? (
        <div className="mb-6 table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Execução</th>
                <th>Status</th>
                <th>Criada em</th>
              </tr>
            </thead>
            <tbody>
              {runList.slice(0, 5).map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.number}</td>
                  <td>
                    <StatusBadge status={r.stale ? 'STALE' : r.status} />
                  </td>
                  <td>{new Date(r.createdAt).toLocaleString('pt-BR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!suggestions.isLoading && !suggestions.isError && (!rows || rows.length === 0) ? (
        <EmptyState title="Nenhuma sugestão MRP" hint="Execute o planejamento para gerar necessidades líquidas." />
      ) : null}

      {rows?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Tipo</th>
                <th>Qtd</th>
                <th>Necessário em</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="font-mono text-xs">{r.itemCode || r.id.slice(0, 8)}</div>
                    <div className="text-xs text-ink-muted">{r.itemName}</div>
                  </td>
                  <td>{r.kind || r.type || '—'}</td>
                  <td>{r.quantity ?? r.suggestedQty ?? '—'}</td>
                  <td>{r.requiredDate ? new Date(r.requiredDate).toLocaleDateString('pt-BR') : '—'}</td>
                  <td>{r.status ? <StatusBadge status={r.status} /> : '—'}</td>
                  <td className="space-x-1">
                    {r.status === 'OPEN' && hasPermission('mrp.approve') ? (
                      <>
                        <button className="btn-secondary py-1 text-xs" type="button" onClick={() => act.mutate({ id: r.id, action: 'approve' })}>
                          Aprovar
                        </button>
                        <button className="btn-ghost py-1 text-xs" type="button" onClick={() => act.mutate({ id: r.id, action: 'reject' })}>
                          Rejeitar
                        </button>
                      </>
                    ) : null}
                    {r.status === 'APPROVED' && hasPermission('mrp.approve') ? (
                      <button
                        className="btn-primary py-1 text-xs"
                        type="button"
                        onClick={() => {
                          if (confirm('Converter sugestão aprovada?')) act.mutate({ id: r.id, action: 'convert' });
                        }}
                      >
                        Converter
                      </button>
                    ) : null}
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
