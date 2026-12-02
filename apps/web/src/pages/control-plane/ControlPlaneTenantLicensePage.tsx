import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { formatDateTimeBr, formatStatusBadge } from './control-plane-types';

interface TenantSummaryRes {
  organizationId: string;
  subscription: {
    id: string;
    planCode: string;
    status: string;
    deploymentMode: string;
    startsAt: string;
    endsAt: string | null;
    trialEndsAt: string | null;
  } | null;
  latestLicense: {
    id: string;
    licenseNumber: string;
    status: string;
    deploymentMode: string;
    outcome: string | null;
    inGracePeriod: boolean;
    expiresAt: string;
  } | null;
  limits: {
    maxUsers: number | null;
    maxCompanies: number | null;
    maxBranches: number | null;
    maxIntegrationApps: number | null;
  };
  usage: {
    users: number;
    companies: number;
    branches: number;
    integrationApps: number;
  };
  entitlements: Array<{
    code: string;
    name: string;
    category: string;
    isCore: boolean;
    catalogStatus: string;
    allowed: boolean;
    source: string;
    inGracePeriod: boolean;
    reason: string | null;
  }>;
  installation: {
    installationKey: string;
    name: string;
    deploymentMode: string;
    coreVersion: string;
    status: string;
    healthStatus: string;
    lastSyncAt: string | null;
  } | null;
}

export function ControlPlaneTenantLicensePage() {
  const query = useQuery({
    queryKey: ['cp-tenant-summary'],
    queryFn: () => api<TenantSummaryRes>('/control-plane/tenant/summary'),
  });

  const data = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Licenciamento da Organização"
        title="Assinatura, Módulos e Limites"
        description="Visão transparente dos módulos contratados, entitlements ativos e limites de uso da organização corrente (separados de permissões RBAC)."
      />

      {query.error ? <ErrorBanner message={queryErrorMessage(query.error)} /> : null}
      {query.isLoading ? <LoadingBlock label="Carregando direitos da organização..." /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Plano & Estado"
              value={data.subscription?.planCode ?? 'Sem assinatura'}
              sub={`Status: ${data.subscription?.status ?? 'TRANSIÇÃO'} • ${data.subscription?.deploymentMode ?? 'SAAS'}`}
              emphasis
            />
            <KpiCard
              label="Usuários Ativos"
              value={`${data.usage.users} / ${data.limits.maxUsers ?? '∞'}`}
              sub="Limite contratado na assinatura"
            />
            <KpiCard
              label="Empresas & Filiais"
              value={`${data.usage.companies}/${data.limits.maxCompanies ?? '∞'} emp.`}
              sub={`Filiais: ${data.usage.branches}/${data.limits.maxBranches ?? '∞'}`}
            />
            <KpiCard
              label="Licença Local / Instalação"
              value={data.latestLicense?.licenseNumber ?? data.installation?.installationKey ?? 'SaaS Padrão'}
              sub={
                data.latestLicense
                  ? `Outcome: ${data.latestLicense.outcome ?? 'VALID'} • Expira ${formatDateTimeBr(data.latestLicense.expiresAt)}`
                  : `Versão CORE v${data.installation?.coreVersion ?? '1.15.0'}`
              }
            />
          </div>

          <section className="card-panel p-5">
            <h2 className="mb-3 text-base font-semibold text-ink">
              Matriz de Entitlements por Módulo
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.entitlements.map((ent) => {
                const badge = formatStatusBadge(ent.allowed ? 'ACTIVE' : 'DISABLED');
                return (
                  <div key={ent.code} className="rounded-lg border border-line/70 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-ink">{ent.name}</div>
                        <div className="font-mono text-[11px] text-ink-muted">{ent.code}</div>
                      </div>
                      <span className={badge.cls}>{ent.allowed ? 'HABILITADO' : 'BLOQUEADO'}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5 text-ink-muted">
                      {ent.allowed ? (
                        <CheckCircle2 size={13} className="text-success" />
                      ) : (
                        <ShieldAlert size={13} className="text-danger" />
                      )}
                      <span>Origem: {ent.source}</span>
                    </div>
                    {ent.reason ? <p className="mt-1 text-ink-muted">{ent.reason}</p> : null}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
