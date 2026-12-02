import { useQuery } from '@tanstack/react-query';
import { Activity, KeyRound, Layers, Server, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import {
  ControlPlaneOverview,
  formatDateTimeBr,
  formatStatusBadge,
} from './control-plane-types';

export function ControlPlaneOverviewPage() {
  const query = useQuery({
    queryKey: ['cp-overview'],
    queryFn: () => api<ControlPlaneOverview>('/control-plane/overview'),
  });

  const data = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CORE Control Plane"
        title="Visão Geral da Plataforma"
        description="Governança centralizada de catálogo, assinaturas, entitlements multi-tenant, licenças assinadas e provisionamento SaaS / Enterprise Dedicated."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/control-plane/subscriptions" className="btn-secondary">
              <KeyRound size={15} />
              Assinaturas & Licenças
            </Link>
            <Link to="/control-plane/installations" className="btn-primary">
              <Server size={15} />
              Instalações & Provisionamento
            </Link>
          </div>
        }
      />

      {query.error ? <ErrorBanner message={queryErrorMessage(query.error)} /> : null}
      {query.isLoading ? <LoadingBlock label="Carregando telemetria do Control Plane..." /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Modo de Operação"
              value={data.runtime.deploymentMode}
              sub={`Instalação: ${data.runtime.installationKey} (v${data.runtime.coreVersion})`}
              emphasis
            />
            <KpiCard
              label="Módulos no Catálogo"
              value={`${data.totals.modulesActive}/${data.totals.modulesTotal}`}
              sub={`${data.totals.plansActive} plano(s) ativo(s) • ${data.totals.organizations} org(s)`}
            />
            <KpiCard
              label="Assinaturas Ativas"
              value={(data.totals.subscriptionsByStatus.ACTIVE ?? 0) + (data.totals.subscriptionsByStatus.TRIAL ?? 0)}
              sub={`Suspensas: ${data.totals.subscriptionsByStatus.SUSPENDED ?? 0} • Expiradas: ${data.totals.subscriptionsByStatus.EXPIRED ?? 0}`}
            />
            <KpiCard
              label="Instalações Provisionadas"
              value={`${data.totals.installationsProvisioned}/${data.totals.installationsTotal}`}
              sub={`Degradadas/Offline: ${data.totals.installationsDegradedOrOffline} • Chave ${data.runtime.activeSigningKeyId}`}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="card-panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                  <Server size={16} className="text-accent" />
                  Instalações Registradas
                </h2>
                <Link to="/control-plane/installations" className="text-xs font-medium text-accent hover:underline">
                  Gerenciar todas
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase text-ink-muted">
                      <th className="py-2 pr-3">Chave</th>
                      <th className="py-2 pr-3">Modo</th>
                      <th className="py-2 pr-3">Estado</th>
                      <th className="py-2">Último Sync</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.installations.map((inst) => {
                      const badge = formatStatusBadge(inst.status);
                      return (
                        <tr key={inst.id} className="border-b border-line/60">
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-ink">{inst.name}</div>
                            <div className="text-xs text-ink-muted">{inst.installationKey}</div>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-ink-muted">{inst.deploymentMode}</td>
                          <td className="py-2.5 pr-3">
                            <span className={badge.cls}>{badge.label}</span>
                          </td>
                          <td className="py-2.5 text-xs text-ink-muted">{formatDateTimeBr(inst.lastSyncAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card-panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                  <ShieldCheck size={16} className="text-accent" />
                  Validações de Licença Recentes
                </h2>
                <span className="text-xs text-ink-muted">
                  Tolerância padrão: {data.runtime.gracePeriodHoursDefault}h
                </span>
              </div>
              {data.recentValidations.length === 0 ? (
                <p className="py-6 text-sm text-ink-muted">Nenhuma validação criptográfica registrada ainda.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.recentValidations.map((v) => {
                    const badge = formatStatusBadge(v.outcome);
                    return (
                      <div key={v.id} className="flex items-center justify-between rounded-md border border-line/70 px-3 py-2 text-xs">
                        <div>
                          <span className="font-medium text-ink">{v.organization?.name ?? 'Plataforma'}</span>
                          <span className="ml-2 text-ink-muted">
                            {v.offlineMode ? 'Modo offline' : 'Online'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={badge.cls}>{badge.label}</span>
                          <span className="text-ink-muted">{formatDateTimeBr(v.validatedAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="card-panel p-5">
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink">
                <Layers size={16} className="text-accent" />
                Eventos de Provisionamento
              </h2>
              {data.recentInstallationEvents.length === 0 ? (
                <p className="text-sm text-ink-muted">Sem eventos recentes.</p>
              ) : (
                <div className="space-y-2">
                  {data.recentInstallationEvents.slice(0, 6).map((evt) => (
                    <div key={evt.id} className="rounded-md border border-line/70 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between font-medium text-ink">
                        <span>{evt.installation?.installationKey} — {evt.eventType}</span>
                        <span className="text-ink-muted">{formatDateTimeBr(evt.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-ink-muted">{evt.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card-panel p-5">
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink">
                <Activity size={16} className="text-accent" />
                Auditoria Crítica do Control Plane
              </h2>
              {data.recentAudits.length === 0 ? (
                <p className="text-sm text-ink-muted">Sem registros de auditoria recentes.</p>
              ) : (
                <div className="space-y-2">
                  {data.recentAudits.slice(0, 6).map((a) => (
                    <div key={a.id} className="flex items-center justify-between rounded-md border border-line/70 px-3 py-2 text-xs">
                      <div>
                        <span className="font-medium text-ink">{a.action}</span>
                        <span className="ml-2 text-ink-muted">{a.resourceType}</span>
                      </div>
                      <span className="text-ink-muted">{formatDateTimeBr(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
