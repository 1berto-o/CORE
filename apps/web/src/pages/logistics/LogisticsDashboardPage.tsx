import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type LogisticsDashboard = {
  pendingLoads?: number | string;
  deliveredLoads?: number | string;
  lateLoads?: number | string;
  deliverySuccessRate?: number | string | null;
  freightContracted?: number | string;
  freightActual?: number | string;
  costPerDelivery?: number | string;
  capacityUtilizationPct?: number | string | null;
  openOccurrences?: number | string;
  openReverse?: number | string;
  activeCarriers?: number | string;
  tripsInProgress?: number | string;
};

export function LogisticsDashboardPage() {
  const q = useQuery({
    queryKey: ['logistics-dashboard'],
    queryFn: () => api<LogisticsDashboard>('/logistics/dashboard'),
  });
  const d = q.data;
  return (
    <div>
      <PageHeader eyebrow="Logística" title="Dashboard logístico" description="Indicadores reais do contexto ativo." />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard indisponível" /> : null}
      {d ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Cargas pendentes" value={d.pendingLoads} />
          <KpiCard label="Entregues" value={d.deliveredLoads} />
          <KpiCard label="Atrasadas" value={d.lateLoads} emphasis />
          <KpiCard label="Taxa de sucesso %" value={d.deliverySuccessRate ?? '—'} />
          <KpiCard label="Frete contratado" value={d.freightContracted} />
          <KpiCard label="Frete realizado" value={d.freightActual} />
          <KpiCard label="Custo / entrega" value={d.costPerDelivery} />
          <KpiCard label="Utilização capacidade %" value={d.capacityUtilizationPct ?? '—'} />
          <KpiCard label="Ocorrências abertas" value={d.openOccurrences} />
          <KpiCard label="Reversas abertas" value={d.openReverse} />
          <KpiCard label="Transportadoras" value={d.activeCarriers} />
          <KpiCard label="Viagens em curso" value={d.tripsInProgress} />
        </div>
      ) : null}
    </div>
  );
}
