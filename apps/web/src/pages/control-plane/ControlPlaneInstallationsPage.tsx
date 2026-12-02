import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { Select } from '../../components/Select';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { formatDateTimeBr, formatStatusBadge, InstallationItem } from './control-plane-types';

const TRANSITIONS_BY_STATUS: Record<string, string[]> = {
  PENDING: ['VALIDATING', 'SUSPENDED', 'DECOMMISSIONED'],
  VALIDATING: ['CONFIGURING', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  CONFIGURING: ['PROVISIONED', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  PROVISIONED: ['VALIDATING', 'CONFIGURING', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  DEGRADED: ['VALIDATING', 'CONFIGURING', 'PROVISIONED', 'SUSPENDED', 'DECOMMISSIONED'],
  SUSPENDED: ['VALIDATING', 'CONFIGURING', 'PROVISIONED', 'DECOMMISSIONED'],
  DECOMMISSIONED: [],
};

export function ControlPlaneInstallationsPage() {
  const qc = useQueryClient();
  const [modeFilter, setModeFilter] = useState('');
  const [openCreate, setOpenCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [installKey, setInstallKey] = useState('');
  const [installName, setInstallName] = useState('');
  const [deploymentMode, setDeploymentMode] = useState<'SAAS' | 'ENTERPRISE_DEDICATED'>(
    'ENTERPRISE_DEDICATED',
  );
  const [orgId, setOrgId] = useState('');
  const [licenseInput, setLicenseInput] = useState('');
  const [verificationResult, setVerificationResult] = useState<Record<string, unknown> | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['cp-installations', modeFilter],
    queryFn: () => {
      const qs = new URLSearchParams({ pageSize: '50' });
      if (modeFilter) qs.set('deploymentMode', modeFilter);
      return api<{ data: InstallationItem[] }>(`/control-plane/installations?${qs.toString()}`);
    },
  });

  const orgsQuery = useQuery({
    queryKey: ['cp-orgs'],
    queryFn: () => api<{ data: Array<{ id: string; name: string; slug: string }> }>('/control-plane/organizations?pageSize=100'),
  });

  const detailQuery = useQuery({
    queryKey: ['cp-installation', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => api<InstallationItem>(`/control-plane/installations/${selectedId}`),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api('/control-plane/installations', {
        method: 'POST',
        body: {
          installationKey: installKey.trim(),
          name: installName.trim(),
          deploymentMode,
          ...(orgId ? { organizationId: orgId } : {}),
          idempotencyKey: `ui-reg:${installKey.trim()}`,
        },
      }),
    onSuccess: () => {
      setFeedback(`Instalação ${installKey.trim()} registrada com sucesso.`);
      setOpenCreate(false);
      setInstallKey('');
      setInstallName('');
      qc.invalidateQueries({ queryKey: ['cp-installations'] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const transitionMut = useMutation({
    mutationFn: (payload: { id: string; targetStatus: string }) =>
      api(`/control-plane/installations/${payload.id}/transition`, {
        method: 'POST',
        body: {
          targetStatus: payload.targetStatus,
          idempotencyKey: `ui-tr:${payload.id}:${payload.targetStatus}:${Date.now()}`,
        },
      }),
    onSuccess: (_, vars) => {
      setFeedback(`Estado de provisionamento atualizado para ${vars.targetStatus}.`);
      qc.invalidateQueries({ queryKey: ['cp-installations'] });
      qc.invalidateQueries({ queryKey: ['cp-installation', vars.id] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const syncMut = useMutation({
    mutationFn: (id: string) =>
      api(`/control-plane/installations/${id}/sync`, {
        method: 'POST',
        body: { healthStatus: 'HEALTHY', offlineSyncRecovery: true },
      }),
    onSuccess: (_, id) => {
      setFeedback('Sincronização e reconciliação de instalação concluídas.');
      qc.invalidateQueries({ queryKey: ['cp-installations'] });
      qc.invalidateQueries({ queryKey: ['cp-installation', id] });
    },
  });

  const verifyLicMut = useMutation({
    mutationFn: (payload: { envelope: Record<string, unknown>; installationId?: string }) =>
      api<Record<string, unknown>>('/control-plane/licenses/verify', {
        method: 'POST',
        body: {
          envelope: payload.envelope,
          installationId: payload.installationId,
          offlineMode: true,
        },
      }),
    onSuccess: (res) => {
      setVerificationResult(res);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="SaaS & Enterprise Dedicated"
        title="Instalações e Provisionamento"
        description="Registro idempotente de instalações, ciclo de estados explícito, validação de capacidades e reconciliação criptográfica offline para ambientes Enterprise."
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
            Registrar instalação
          </button>
        }
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      ) : null}
      {listQuery.error ? <ErrorBanner message={queryErrorMessage(listQuery.error)} /> : null}
      {createMut.error ? <ErrorBanner message={queryErrorMessage(createMut.error)} /> : null}
      {transitionMut.error ? <ErrorBanner message={queryErrorMessage(transitionMut.error)} /> : null}

      <div className="card-panel flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-[220px]">
          <Select
            ariaLabel="Filtrar por modo de implantação"
            value={modeFilter}
            onChange={setModeFilter}
            options={[
              { value: '', label: 'Todos os modos' },
              { value: 'SAAS', label: 'SaaS Multi-tenant' },
              { value: 'ENTERPRISE_DEDICATED', label: 'Enterprise Dedicated' },
            ]}
          />
        </div>
      </div>

      {listQuery.isLoading ? (
        <LoadingBlock label="Carregando instalações..." />
      ) : (
        <div className="card-panel overflow-x-auto p-5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase text-ink-muted">
                <th className="py-2 pr-3">Instalação</th>
                <th className="py-2 pr-3">Modo</th>
                <th className="py-2 pr-3">Organização</th>
                <th className="py-2 pr-3">Versão</th>
                <th className="py-2 pr-3">Provisionamento</th>
                <th className="py-2 pr-3">Saúde</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(listQuery.data?.data ?? []).map((inst) => {
                const statusBadge = formatStatusBadge(inst.status);
                const healthBadge = formatStatusBadge(inst.healthStatus);
                return (
                  <tr key={inst.id} className="border-b border-line/60">
                    <td className="py-3 pr-3">
                      <div className="font-medium text-ink">{inst.name}</div>
                      <div className="font-mono text-xs text-ink-muted">{inst.installationKey}</div>
                    </td>
                    <td className="py-3 pr-3 text-xs text-ink-muted">{inst.deploymentMode}</td>
                    <td className="py-3 pr-3 text-xs text-ink">
                      {inst.organization?.name ?? 'Compartilhada (Multi-tenant)'}
                    </td>
                    <td className="py-3 pr-3 text-xs text-ink-muted">v{inst.coreVersion}</td>
                    <td className="py-3 pr-3">
                      <span className={statusBadge.cls}>{statusBadge.label}</span>
                    </td>
                    <td className="py-3 pr-3">
                      <span className={healthBadge.cls}>{healthBadge.label}</span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        onClick={() => {
                          setSelectedId(inst.id);
                          setVerificationResult(null);
                        }}
                      >
                        <Eye size={13} />
                        Detalhes
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={openCreate}
        title="Registrar Nova Instalação"
        size="md"
        onClose={() => setOpenCreate(false)}
      >
        <div className="space-y-4">
          <div>
            <label className="label">Chave única da instalação</label>
            <input
              type="text"
              className="input"
              placeholder="ex.: ent-cliente-sp-01"
              value={installKey}
              onChange={(e) => setInstallKey(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Nome amigável</label>
            <input
              type="text"
              className="input"
              placeholder="Ex.: Cliente Dedicado SP"
              value={installName}
              onChange={(e) => setInstallName(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Modo de implantação</label>
            <Select
              ariaLabel="Modo da nova instalação"
              value={deploymentMode}
              onChange={(v) => setDeploymentMode(v as 'SAAS' | 'ENTERPRISE_DEDICATED')}
              options={[
                { value: 'SAAS', label: 'SaaS Multi-tenant' },
                { value: 'ENTERPRISE_DEDICATED', label: 'Enterprise Dedicated' },
              ]}
            />
          </div>
          <div>
            <label className="label">Organização vinculada {deploymentMode === 'ENTERPRISE_DEDICATED' ? '(obrigatória)' : '(opcional)'}</label>
            <Select
              ariaLabel="Organização da instalação"
              value={orgId}
              onChange={setOrgId}
              options={(orgsQuery.data?.data ?? []).map((o) => ({
                value: o.id,
                label: `${o.name} (${o.slug})`,
              }))}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn-secondary" onClick={() => setOpenCreate(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={createMut.isPending || !installKey.trim() || !installName.trim()}
              onClick={() => createMut.mutate()}
            >
              Registrar
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedId)}
        title="Detalhes da Instalação & Provisionamento"
        size="xl"
        onClose={() => setSelectedId(null)}
      >
        {detailQuery.isLoading ? (
          <LoadingBlock label="Carregando detalhes da instalação..." />
        ) : detailQuery.data ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line/80 bg-canvas-subtle p-4">
              <div>
                <div className="text-sm font-semibold text-ink">
                  {detailQuery.data.name} ({detailQuery.data.installationKey})
                </div>
                <div className="text-xs text-ink-muted">
                  Modo: {detailQuery.data.deploymentMode} • Versão: v{detailQuery.data.coreVersion} •
                  Tolerância offline: {detailQuery.data.gracePeriodHours}h • Última comunicação:{' '}
                  {formatDateTimeBr(detailQuery.data.lastHeartbeatAt)}
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={syncMut.isPending}
                onClick={() => syncMut.mutate(detailQuery.data!.id)}
              >
                <RefreshCw size={14} />
                Sincronizar & Reconciliar
              </button>
            </div>

            <div className="rounded-lg border border-line/70 p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Ciclo de Provisionamento (Estado atual: {detailQuery.data.status})
              </div>
              <div className="flex flex-wrap gap-2">
                {(TRANSITIONS_BY_STATUS[detailQuery.data.status] ?? []).map((next) => (
                  <button
                    key={next}
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                    disabled={transitionMut.isPending}
                    onClick={() => {
                      if (
                        ['PROVISIONED', 'VALIDATING', 'CONFIGURING'].includes(next) ||
                        window.confirm(`Confirmar transição para ${next}?`)
                      ) {
                        transitionMut.mutate({ id: detailQuery.data!.id, targetStatus: next });
                      }
                    }}
                  >
                    Avançar para {next}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-line/70 p-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <ShieldCheck size={14} />
                Validar Envelope de Licença Local (Offline / Adulteração)
              </div>
              <textarea
                rows={4}
                className="input font-mono text-xs"
                placeholder='Cole aqui o JSON do SignedLicenseEnvelope para validar assinatura e tolerância...'
                value={licenseInput}
                onChange={(e) => setLicenseInput(e.target.value)}
              />
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  className="btn-primary text-xs"
                  disabled={!licenseInput.trim() || verifyLicMut.isPending}
                  onClick={() => {
                    try {
                      const parsed = JSON.parse(licenseInput);
                      verifyLicMut.mutate({
                        envelope: parsed,
                        installationId: detailQuery.data?.id,
                      });
                    } catch {
                      setVerificationResult({
                        validForOperation: false,
                        outcome: 'TAMPERED',
                        reason: 'JSON inválido no envelope informado.',
                      });
                    }
                  }}
                >
                  Validar criptograficamente
                </button>
              </div>
              {verificationResult ? (
                <pre className="mt-2 rounded border border-line bg-canvas-subtle p-2.5 font-mono text-[11px] text-ink">
                  {JSON.stringify(verificationResult, null, 2)}
                </pre>
              ) : null}
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Histórico de Provisionamento
              </h4>
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {(detailQuery.data.events ?? []).map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-center justify-between rounded border border-line/70 px-3 py-1.5 text-xs"
                  >
                    <span>
                      <strong>{evt.eventType}</strong> — {evt.message}
                    </span>
                    <span className="text-ink-muted">{formatDateTimeBr(evt.createdAt)}</span>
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
