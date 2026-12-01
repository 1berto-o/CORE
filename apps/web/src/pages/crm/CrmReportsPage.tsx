import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import type { CrmReportsSummary } from './crm-types';

export function CrmReportsPage() {
  const q = useQuery({
    queryKey: ['crm-reports-summary'],
    queryFn: () => api<CrmReportsSummary>('/crm/reports/summary'),
  });
  const r = q.data;

  return (
    <div>
      <PageHeader eyebrow="CRM" title="Relatórios" description="Resumo agregado do funil e atividades." />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Relatório indisponível" /> : null}
      {r ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard label="Oportunidades abertas" value={r.open.count} />
            <KpiCard label="Valor em aberto" value={r.open.amount ?? '—'} />
            <KpiCard label="Valor ponderado" value={String(r.open.weightedAmount)} />
            <KpiCard label="Ganhas (qtd)" value={r.won} />
            <KpiCard label="Perdidas (qtd)" value={r.lost} />
            <KpiCard label="Atividades atrasadas" value={r.activities.overdue} emphasis />
          </div>
          {(r.byStage || []).length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Estágio</th>
                    <th>Qtd</th>
                    <th>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {r.byStage.map((row) => (
                    <tr key={row.stageId}>
                      <td>{row.stage?.name || row.stageId}</td>
                      <td>{row.count}</td>
                      <td>{row.amount ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Sem oportunidades abertas por estágio" />
          )}
        </>
      ) : null}
    </div>
  );
}
