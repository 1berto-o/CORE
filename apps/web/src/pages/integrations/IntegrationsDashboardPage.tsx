import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Blocks, CheckCircle2, Compass, KeyRound, Webhook } from 'lucide-react';
import { api } from '../../lib/api';
import { ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type DashboardResponse = {
  kpis: {
    totalApps: number;
    activeApps: number;
    activeCredentials: number;
    activeWebhooks: number;
    suspendedWebhooks: number;
    deliveries24h: number;
    deliveriesSucceeded24h: number;
    deliveriesFailed24h: number;
    dlqCount: number;
    apiRequests24h: number;
    connectorsCount: number;
    inboundProcessed24h: number;
    successRatePct: number;
  };
  catalogStats: { valid: boolean; count: number; issues: string[] };
  recentDeliveries: Array<{
    id: string;
    eventType: string;
    status: string;
    attemptCount: number;
    lastHttpStatus?: number | null;
    lastLatencyMs?: number | null;
    createdAt: string;
    endpoint: { id: string; name: string; url: string; status: string };
  }>;
};

export function statusDeliveryBadge(status: string) {
  if (status === 'SUCCEEDED') return 'badge-active';
  if (status === 'DEAD_LETTER') return 'badge-inactive';
  if (status === 'RETRY_SCHEDULED' || status === 'PENDING' || status === 'DELIVERING') return 'badge-warn';
  return 'badge-neutral';
}

export function IntegrationsDashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['integrations-dashboard'],
    queryFn: () => api<DashboardResponse>('/integrations/dashboard'),
  });

  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ecossistema & API Pública"
        title="Dashboard de Integrações"
        description="Governança de aplicações externas, OAuth2 Client Credentials, webhooks assíncronos, DLQ e conectores."
        actions={
          <>
            <Link className="btn-secondary" to="/integrations/catalog">
              <Compass size={15} />
              Catálogo & Docs
            </Link>
            <Link className="btn-primary" to="/integrations/apps">
              <KeyRound size={15} />
              Gerenciar Apps
            </Link>
          </>
        }
      />

      {isLoading ? <LoadingBlock /> : null}
      {error ? <ErrorBanner message={queryErrorMessage(error)} /> : null}

      {kpis ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Aplicações ativas"
              value={`${kpis.activeApps} / ${kpis.totalApps}`}
              sub={`${kpis.activeCredentials} credencial(is) ativa(s)`}
              emphasis
            />
            <KpiCard
              label="Webhooks ativos"
              value={kpis.activeWebhooks}
              sub={
                kpis.suspendedWebhooks > 0
                  ? `${kpis.suspendedWebhooks} suspenso(s) por falhas`
                  : 'Nenhum endpoint suspenso'
              }
            />
            <KpiCard
              label="Entregas 24h / Taxa"
              value={`${kpis.deliveries24h} (${kpis.successRatePct}%)`}
              sub={`${kpis.deliveriesSucceeded24h} OK · ${kpis.dlqCount} na DLQ`}
            />
            <KpiCard
              label="Requisições API 24h"
              value={kpis.apiRequests24h}
              sub={`${kpis.inboundProcessed24h} inbound · ${data?.catalogStats.count ?? 0} eventos`}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-4">
            <Link to="/integrations/apps" className="card-panel flex items-start gap-3 p-4 transition-colors hover:border-accent/50">
              <KeyRound size={18} className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Aplicações & Credenciais</div>
                <p className="mt-0.5 text-xs text-ink-muted">Client IDs, rotação, revogação e escopos granulares.</p>
              </div>
            </Link>
            <Link to="/integrations/webhooks" className="card-panel flex items-start gap-3 p-4 transition-colors hover:border-accent/50">
              <Webhook size={18} className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Webhooks & Fila DLQ</div>
                <p className="mt-0.5 text-xs text-ink-muted">Assinatura HMAC-SHA256, backoff e reprocessamento manual.</p>
              </div>
            </Link>
            <Link to="/integrations/catalog" className="card-panel flex items-start gap-3 p-4 transition-colors hover:border-accent/50">
              <Activity size={18} className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Catálogo, Logs & OpenAPI</div>
                <p className="mt-0.5 text-xs text-ink-muted">Contratos versionados v1 e trilha de chamadas externas.</p>
              </div>
            </Link>
            <Link to="/integrations/connectors" className="card-panel flex items-start gap-3 p-4 transition-colors hover:border-accent/50">
              <Blocks size={18} className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Conectores ({kpis.connectorsCount})</div>
                <p className="mt-0.5 text-xs text-ink-muted">Fundação multi-domínio e conector loopback demonstrável.</p>
              </div>
            </Link>
          </div>

          <div className="card-panel p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">
                Entregas recentes de webhook
              </h2>
              <Link to="/integrations/webhooks" className="text-xs font-medium text-accent hover:underline">
                Ver histórico completo
              </Link>
            </div>
            {data.recentDeliveries.length === 0 ? (
              <div className="flex items-center gap-2 py-6 text-sm text-ink-muted">
                <CheckCircle2 size={16} className="text-success" />
                Nenhuma entrega registrada ainda nesta organização.
              </div>
            ) : (
              <div className="table-wrap border-0 shadow-none">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Evento</th>
                      <th>Endpoint</th>
                      <th>Status</th>
                      <th>Tentativas</th>
                      <th>HTTP / Latência</th>
                      <th>Quando</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentDeliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="font-mono text-xs">{d.eventType}</td>
                        <td>
                          <div className="font-medium text-ink">{d.endpoint.name}</div>
                          <div className="max-w-[16rem] truncate text-xs text-ink-faint">{d.endpoint.url}</div>
                        </td>
                        <td>
                          <span className={statusDeliveryBadge(d.status)}>{d.status}</span>
                        </td>
                        <td className="tabular-nums">{d.attemptCount}</td>
                        <td className="font-mono text-xs text-ink-muted">
                          {d.lastHttpStatus ?? '—'} {d.lastLatencyMs != null ? `· ${d.lastLatencyMs}ms` : ''}
                        </td>
                        <td className="text-xs text-ink-muted">
                          {new Date(d.createdAt).toLocaleString('pt-BR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {kpis.dlqCount > 0 ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-danger/35 bg-canvas-raised px-4 py-3 text-sm">
              <div className="flex items-center gap-2 text-danger">
                <AlertTriangle size={16} />
                <span>
                  Existem <strong>{kpis.dlqCount}</strong> entrega(s) na fila de falhas definitivas (DLQ).
                </span>
              </div>
              <Link className="btn-secondary text-xs" to="/integrations/webhooks">
                Inspecionar DLQ
              </Link>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
