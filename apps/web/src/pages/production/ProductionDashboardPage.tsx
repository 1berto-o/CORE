import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Dash = Record<string, number | string>;

function kpiEntries(data: Dash): Array<[string, string | number]> {
  const preferred = [
    'openOrders',
    'releasedOrders',
    'completedOrders',
    'activeBoms',
    'pendingMrpRuns',
    'openOrdersCount',
    'ordersInProgress',
  ];
  const keys = [...new Set([...preferred, ...Object.keys(data)])].filter(
    (k) => typeof data[k] === 'number' || typeof data[k] === 'string',
  );
  return keys.slice(0, 8).map((k) => [k, data[k] as string | number]);
}

function labelKey(key: string) {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .trim();
}

export function ProductionDashboardPage() {
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['production-dashboard'],
    queryFn: () => api<Dash>('/production/dashboard'),
    retry: (_, err) => !(err instanceof ApiError && err.status === 404),
  });

  return (
    <div>
      <PageHeader
        eyebrow="Produção"
        title="Dashboard de produção"
        description="Indicadores de ordens, engenharia e planejamento."
      />
      {isLoading ? <LoadingBlock /> : null}
      {isError ? (
        <>
          <ErrorBanner message={queryErrorMessage(error)} />
          <EmptyState
            title="Dashboard indisponível"
            hint="O endpoint será habilitado quando o módulo de produção estiver ativo no backend."
          />
        </>
      ) : null}
      {data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {kpiEntries(data).map(([key, value]) => (
            <KpiCard key={key} label={labelKey(key)} value={value} />
          ))}
        </div>
      ) : null}
    </div>
  );
}