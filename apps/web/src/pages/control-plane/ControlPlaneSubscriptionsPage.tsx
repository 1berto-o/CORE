import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Eye, KeyRound, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { Select } from '../../components/Select';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import {
  formatDateTimeBr,
  formatStatusBadge,
  LicenseItem,
  PlatformPlanItem,
  SubscriptionItem,
} from './control-plane-types';

interface OrgListRes {
  data: Array<{ id: string; name: string; slug: string }>;
}

interface SubscriptionDetailRes extends SubscriptionItem {
  history: Array<{
    id: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    reason: string | null;
    createdAt: string;
  }>;
  licenseTokens: LicenseItem[];
  usage: {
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
  };
}

export function ControlPlaneSubscriptionsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [openCreate, setOpenCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [orgId, setOrgId] = useState('');
  const [planCode, setPlanCode] = useState('CORE_ENTERPRISE');
  const [newStatus, setNewStatus] = useState<'ACTIVE' | 'TRIAL' | 'DRAFT'>('ACTIVE');
  const [deploymentMode, setDeploymentMode] = useState<'SAAS' | 'ENTERPRISE_DEDICATED'>('SAAS');
  const [notes, setNotes] = useState('');
  const [transitionReason, setTransitionReason] = useState('');
  const [issuedEnvelopeJson, setIssuedEnvelopeJson] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const subsQuery = useQuery({
    queryKey: ['cp-subscriptions', search, statusFilter, page],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '12' });
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      return api<{ data: SubscriptionItem[]; meta: { page: number; totalPages: number; total: number } }>(
        `/control-plane/subscriptions?${qs.toString()}`,
      );
    },
  });

  const licensesQuery = useQuery({
    queryKey: ['cp-licenses'],
    queryFn: () => api<{ data: LicenseItem[] }>('/control-plane/licenses?pageSize=20'),
  });

  const orgsQuery = useQuery({
    queryKey: ['cp-orgs'],
    queryFn: () => api<OrgListRes>('/control-plane/organizations?pageSize=100'),
  });

  const plansQuery = useQuery({
    queryKey: ['cp-plans'],
    queryFn: () => api<PlatformPlanItem[]>('/control-plane/plans'),
  });

  const detailQuery = useQuery({
    queryKey: ['cp-subscription', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => api<SubscriptionDetailRes>(`/control-plane/subscriptions/${selectedId}`),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api('/control-plane/subscriptions', {
        method: 'POST',
        body: {
          organizationId: orgId,
          planCode,
          status: newStatus,
          deploymentMode,
          notes: notes || undefined,
        },
      }),
    onSuccess: () => {
      setFeedback('Assinatura criada e entitlements atualizados com invalidação de cache.');
      setOpenCreate(false);
      setNotes('');
      qc.invalidateQueries({ queryKey: ['cp-subscriptions'] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const updateStatusMut = useMutation({
    mutationFn: (payload: { id: string; status: string; reason: string }) =>
      api(`/control-plane/subscriptions/${payload.id}`, {
        method: 'PATCH',
        body: { status: payload.status, reason: payload.reason || `Alterado para ${payload.status}` },
      }),
    onSuccess: (_, vars) => {
      setFeedback(`Estado da assinatura atualizado para ${vars.status}.`);
      setTransitionReason('');
      qc.invalidateQueries({ queryKey: ['cp-subscriptions'] });
      qc.invalidateQueries({ queryKey: ['cp-subscription', vars.id] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const issueLicMut = useMutation({
    mutationFn: (payload: { organizationId: string; subscriptionId: string }) =>
      api<{ record: LicenseItem; envelope: Record<string, unknown> }>('/control-plane/licenses/issue', {
        method: 'POST',
        body: {
          organizationId: payload.organizationId,
          subscriptionId: payload.subscriptionId,
          validityDays: 365,
          gracePeriodHours: 72,
        },
      }),
    onSuccess: (res) => {
      setIssuedEnvelopeJson(JSON.stringify(res.envelope, null, 2));
      setFeedback(`Licença assinada ${res.record.licenseNumber} emitida com sucesso.`);
      qc.invalidateQueries({ queryKey: ['cp-licenses'] });
      qc.invalidateQueries({ queryKey: ['cp-subscription', selectedId] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const revokeLicMut = useMutation({
    mutationFn: (licenseId: string) =>
      api(`/control-plane/licenses/${licenseId}/revoke`, {
        method: 'POST',
        body: { reason: 'Revogação administrativa via Control Plane' },
      }),
    onSuccess: () => {
      setFeedback('Licença revogada e cache de entitlements invalidado.');
      qc.invalidateQueries({ queryKey: ['cp-licenses'] });
      qc.invalidateQueries({ queryKey: ['cp-subscription', selectedId] });
    },
  });

  const rows = subsQuery.data?.data ?? [];
  const meta = subsQuery.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Licenciamento & Contratos"
        title="Assinaturas, Entitlements e Licenças"
        description="Gestão de contratos por organização, vigências, limites de consumo, cache de entitlements e emissão/revogação de licenças assinadas."
        actions={
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              if (!orgId && orgsQuery.data?.data[0]) setOrgId(orgsQuery.data.data[0].id);
              setOpenCreate(true);
            }}
          >
            <Plus size={15} />
            Nova assinatura
          </button>
        }
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      ) : null}
      {subsQuery.error ? <ErrorBanner message={queryErrorMessage(subsQuery.error)} /> : null}
      {createMut.error ? <ErrorBanner message={queryErrorMessage(createMut.error)} /> : null}
      {updateStatusMut.error ? <ErrorBanner message={queryErrorMessage(updateStatusMut.error)} /> : null}
      {issueLicMut.error ? <ErrorBanner message={queryErrorMessage(issueLicMut.error)} /> : null}

      <div className="card-panel flex flex-wrap items-center gap-3 p-4">
        <input
          type="search"
          className="input max-w-xs"
          placeholder="Buscar organização ou plano..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <div className="min-w-[190px]">
          <Select
            ariaLabel="Filtrar por estado da assinatura"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos os estados' },
              { value: 'ACTIVE', label: 'ACTIVE' },
              { value: 'TRIAL', label: 'TRIAL' },
              { value: 'DRAFT', label: 'DRAFT' },
              { value: 'SUSPENDED', label: 'SUSPENDED' },
              { value: 'EXPIRED', label: 'EXPIRED' },
              { value: 'CANCELLED', label: 'CANCELLED' },
            ]}
          />
        </div>
      </div>

      {subsQuery.isLoading ? (
        <LoadingBlock label="Carregando assinaturas..." />
      ) : (
        <div className="card-panel overflow-x-auto p-5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase text-ink-muted">
                <th className="py-2 pr-3">Organização</th>
                <th className="py-2 pr-3">Plano</th>
                <th className="py-2 pr-3">Modo</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Módulos</th>
                <th className="py-2 pr-3">Vigência</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((sub) => {
                const badge = formatStatusBadge(sub.status);
                return (
                  <tr key={sub.id} className="border-b border-line/60">
                    <td className="py-3 pr-3">
                      <div className="font-medium text-ink">{sub.organization.name}</div>
                      <div className="text-xs text-ink-muted">{sub.organization.slug}</div>
                    </td>
                    <td className="py-3 pr-3 font-medium text-ink">{sub.plan.code}</td>
                    <td className="py-3 pr-3 text-xs text-ink-muted">{sub.deploymentMode}</td>
                    <td className="py-3 pr-3">
                      <span className={badge.cls}>{badge.label}</span>
                    </td>
                    <td className="py-3 pr-3 text-xs text-ink-muted">{sub.modules.length} módulo(s)</td>
                    <td className="py-3 pr-3 text-xs text-ink-muted">
                      {formatDateTimeBr(sub.endsAt ?? sub.trialEndsAt)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        onClick={() => {
                          setSelectedId(sub.id);
                          setIssuedEnvelopeJson(null);
                        }}
                      >
                        <Eye size={13} />
                        Gerenciar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {meta && meta.totalPages > 1 ? (
            <div className="mt-4 flex items-center justify-between text-xs text-ink-muted">
              <span>
                Página {meta.page} de {meta.totalPages} ({meta.total} registros)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <section className="card-panel p-5">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink">
          <KeyRound size={16} className="text-accent" />
          Licenças Criptográficas Emitidas
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase text-ink-muted">
                <th className="py-2 pr-3">Número</th>
                <th className="py-2 pr-3">Organização</th>
                <th className="py-2 pr-3">Modo / Chave</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Expira em</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(licensesQuery.data?.data ?? []).map((lic) => {
                const badge = formatStatusBadge(lic.status);
                return (
                  <tr key={lic.id} className="border-b border-line/60">
                    <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-ink">
                      {lic.licenseNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-ink">{lic.organization.name}</td>
                    <td className="py-2.5 pr-3 text-xs text-ink-muted">
                      {lic.deploymentMode} • {lic.keyId}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={badge.cls}>{badge.label}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-ink-muted">
                      {formatDateTimeBr(lic.expiresAt)}
                    </td>
                    <td className="py-2.5 text-right">
                      {lic.status !== 'REVOKED' ? (
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-xs text-danger"
                          onClick={() => {
                            if (window.confirm(`Confirmar revogação da licença ${lic.licenseNumber}?`)) {
                              revokeLicMut.mutate(lic.id);
                            }
                          }}
                        >
                          <Ban size={12} />
                          Revogar
                        </button>
                      ) : (
                        <span className="text-xs text-ink-muted">Revogada</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Modal open={openCreate} title="Nova Assinatura de Organização" size="md" onClose={() => setOpenCreate(false)}>
        <div className="space-y-4">
          <div>
            <label className="label">Organização</label>
            <Select
              ariaLabel="Organização da assinatura"
              value={orgId}
              onChange={setOrgId}
              options={(orgsQuery.data?.data ?? []).map((o) => ({
                value: o.id,
                label: `${o.name} (${o.slug})`,
              }))}
            />
          </div>
          <div>
            <label className="label">Plano</label>
            <Select
              ariaLabel="Plano da assinatura"
              value={planCode}
              onChange={setPlanCode}
              options={(plansQuery.data ?? []).map((p) => ({
                value: p.code,
                label: `${p.name} (${p.code})`,
              }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Estado inicial</label>
              <Select
                ariaLabel="Estado inicial"
                value={newStatus}
                onChange={(v) => setNewStatus(v as 'ACTIVE' | 'TRIAL' | 'DRAFT')}
                options={[
                  { value: 'ACTIVE', label: 'ACTIVE' },
                  { value: 'TRIAL', label: 'TRIAL' },
                  { value: 'DRAFT', label: 'DRAFT' },
                ]}
              />
            </div>
            <div>
              <label className="label">Modo</label>
              <Select
                ariaLabel="Modo da assinatura"
                value={deploymentMode}
                onChange={(v) => setDeploymentMode(v as 'SAAS' | 'ENTERPRISE_DEDICATED')}
                options={[
                  { value: 'SAAS', label: 'SaaS' },
                  { value: 'ENTERPRISE_DEDICATED', label: 'Enterprise Dedicated' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label">Observações contratuais</label>
            <input type="text" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn-secondary" onClick={() => setOpenCreate(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={createMut.isPending || !orgId}
              onClick={() => createMut.mutate()}
            >
              Criar assinatura
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedId)}
        title="Detalhes da Assinatura & Entitlements"
        size="xl"
        onClose={() => setSelectedId(null)}
      >
        {detailQuery.isLoading ? (
          <LoadingBlock label="Carregando assinatura..." />
        ) : detailQuery.data ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line/80 bg-canvas-subtle p-4">
              <div>
                <div className="text-sm font-semibold text-ink">
                  {detailQuery.data.organization.name} — Plano {detailQuery.data.plan.code}
                </div>
                <div className="text-xs text-ink-muted">
                  Adaptador de cobrança: {detailQuery.data.billingAdapter} (contrato administrativo)
                </div>
              </div>
              <button
                type="button"
                className="btn-primary text-xs"
                disabled={issueLicMut.isPending || !['ACTIVE', 'TRIAL'].includes(detailQuery.data.status)}
                onClick={() =>
                  issueLicMut.mutate({
                    organizationId: detailQuery.data!.organizationId,
                    subscriptionId: detailQuery.data!.id,
                  })
                }
              >
                <KeyRound size={14} />
                Emitir Licença Assinada
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-line/70 p-3 text-xs">
                <div className="text-ink-muted">Usuários</div>
                <div className="mt-1 text-base font-semibold text-ink">
                  {detailQuery.data.usage.usage.users} / {detailQuery.data.usage.limits.maxUsers ?? '∞'}
                </div>
              </div>
              <div className="rounded border border-line/70 p-3 text-xs">
                <div className="text-ink-muted">Empresas</div>
                <div className="mt-1 text-base font-semibold text-ink">
                  {detailQuery.data.usage.usage.companies} / {detailQuery.data.usage.limits.maxCompanies ?? '∞'}
                </div>
              </div>
              <div className="rounded border border-line/70 p-3 text-xs">
                <div className="text-ink-muted">Filiais</div>
                <div className="mt-1 text-base font-semibold text-ink">
                  {detailQuery.data.usage.usage.branches} / {detailQuery.data.usage.limits.maxBranches ?? '∞'}
                </div>
              </div>
              <div className="rounded border border-line/70 p-3 text-xs">
                <div className="text-ink-muted">Apps M2M</div>
                <div className="mt-1 text-base font-semibold text-ink">
                  {detailQuery.data.usage.usage.integrationApps} /{' '}
                  {detailQuery.data.usage.limits.maxIntegrationApps ?? '∞'}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-line/70 p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Alterar Estado da Assinatura
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  className="input max-w-xs"
                  placeholder="Motivo da mudança..."
                  value={transitionReason}
                  onChange={(e) => setTransitionReason(e.target.value)}
                />
                {(['ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                    disabled={detailQuery.data?.status === st || updateStatusMut.isPending}
                    onClick={() => {
                      if (
                        st === 'ACTIVE' ||
                        window.confirm(`Confirmar transição de assinatura para ${st}?`)
                      ) {
                        updateStatusMut.mutate({
                          id: detailQuery.data!.id,
                          status: st,
                          reason: transitionReason,
                        });
                      }
                    }}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {issuedEnvelopeJson ? (
              <div>
                <div className="mb-1 text-xs font-semibold text-accent">
                  Envelope Criptográfico Assinado (HMAC-SHA256)
                </div>
                <pre className="max-h-48 overflow-auto rounded-lg border border-line bg-canvas-subtle p-3 font-mono text-[11px] text-ink">
                  {issuedEnvelopeJson}
                </pre>
              </div>
            ) : null}

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Histórico de Alterações
              </h4>
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {detailQuery.data.history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded border border-line/70 px-3 py-1.5 text-xs"
                  >
                    <span>
                      <strong>{h.action}</strong> ({h.fromStatus ?? '—'} → {h.toStatus ?? '—'}){' '}
                      {h.reason ? `• ${h.reason}` : ''}
                    </span>
                    <span className="text-ink-muted">{formatDateTimeBr(h.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
