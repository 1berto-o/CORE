import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INTEGRATION_CLIENT_TYPES, INTEGRATION_SCOPES } from '@core/contracts';
import { Copy, KeyRound, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';

type IntegrationApp = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  clientType: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  rateLimitPerMinute: number;
  allowedScopes: string[];
  lastUsedAt?: string | null;
  createdAt: string;
  _count: { credentials: number; webhooks: number };
};

type Credential = {
  id: string;
  label: string;
  clientId: string;
  secretPrefix: string;
  scopes: string[];
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' | 'EXPIRED';
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  createdAt: string;
};

export function IntegrationsAppsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('integrations.apps.manage');
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [secretBanner, setSecretBanner] = useState<{ title: string; items: Array<{ label: string; value: string }> } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [appName, setAppName] = useState('');
  const [appSlug, setAppSlug] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [clientType, setClientType] = useState<string>('SERVER_TO_SERVER');
  const [rateLimit, setRateLimit] = useState(120);
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['events:read', 'catalog:read']);

  const [selectedApp, setSelectedApp] = useState<IntegrationApp | null>(null);
  const [credLabel, setCredLabel] = useState('Chave Produção');
  const [credDays, setCredDays] = useState('');

  const appsQ = useQuery({
    queryKey: ['integration-apps', search],
    queryFn: () =>
      api<{ data: IntegrationApp[] }>(
        `/integrations/apps?pageSize=50${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      ),
  });

  const credsQ = useQuery({
    queryKey: ['integration-creds', selectedApp?.id],
    enabled: Boolean(selectedApp?.id),
    queryFn: () => api<Credential[]>(`/integrations/apps/${selectedApp!.id}/credentials`),
  });

  const createAppMut = useMutation({
    mutationFn: () =>
      api<IntegrationApp & { inboundSigningSecret?: string }>('/integrations/apps', {
        method: 'POST',
        body: {
          name: appName,
          slug: appSlug,
          description: appDesc || undefined,
          clientType,
          rateLimitPerMinute: Number(rateLimit) || 120,
          allowedScopes: selectedScopes,
        },
      }),
    onSuccess: (created) => {
      setCreateOpen(false);
      setAppName('');
      setAppSlug('');
      setAppDesc('');
      if (created.inboundSigningSecret) {
        setSecretBanner({
          title: `Segredo de assinatura de entrada da aplicação "${created.name}" (exibido uma única vez)`,
          items: [{ label: 'Inbound HMAC Secret', value: created.inboundSigningSecret }],
        });
      }
      void qc.invalidateQueries({ queryKey: ['integration-apps'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const toggleAppStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' }) =>
      api(`/integrations/apps/${id}/status`, { method: 'POST', body: { status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-apps'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const createCredMut = useMutation({
    mutationFn: () =>
      api<{ credential: Credential; clientSecret: string }>(
        `/integrations/apps/${selectedApp!.id}/credentials`,
        {
          method: 'POST',
          body: {
            label: credLabel,
            expiresInDays: credDays ? Number(credDays) : undefined,
          },
        },
      ),
    onSuccess: (res) => {
      setSecretBanner({
        title: `Credencial gerada para "${selectedApp?.name}" — copie agora, não será exibida novamente`,
        items: [
          { label: 'client_id', value: res.credential.clientId },
          { label: 'client_secret', value: res.clientSecret },
        ],
      });
      void qc.invalidateQueries({ queryKey: ['integration-creds', selectedApp?.id] });
      void qc.invalidateQueries({ queryKey: ['integration-apps'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const rotateCredMut = useMutation({
    mutationFn: (credId: string) =>
      api<{ credential: Credential; clientSecret: string }>(
        `/integrations/credentials/${credId}/rotate`,
        { method: 'POST', body: { revokePrevious: true } },
      ),
    onSuccess: (res) => {
      setSecretBanner({
        title: 'Nova credencial gerada por rotação (credencial anterior revogada)',
        items: [
          { label: 'client_id', value: res.credential.clientId },
          { label: 'client_secret', value: res.clientSecret },
        ],
      });
      void qc.invalidateQueries({ queryKey: ['integration-creds', selectedApp?.id] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const credStatusMut = useMutation({
    mutationFn: ({ credId, status }: { credId: string; status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' }) =>
      api(`/integrations/credentials/${credId}/status`, { method: 'POST', body: { status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-creds', selectedApp?.id] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Integrações & API"
        title="Aplicações & Credenciais"
        description="Cadastre clientes OAuth2/API Key com escopos isolados, limite por minuto e rotação segura de segredos."
        actions={
          canManage ? (
            <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={15} />
              Nova aplicação
            </button>
          ) : null
        }
      />

      <ErrorBanner message={error} />

      {secretBanner ? (
        <div className="card-panel border-warn/40 p-4">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-warn">
              <ShieldAlert size={16} />
              <span>{secretBanner.title}</span>
            </div>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setSecretBanner(null)}>
              Fechar
            </button>
          </div>
          <div className="space-y-2">
            {secretBanner.items.map((item) => (
              <div key={item.label} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-canvas-subtle px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-faint">{item.label}</div>
                  <div className="break-all font-mono text-xs text-ink">{item.value}</div>
                </div>
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => void navigator.clipboard?.writeText(item.value)}
                >
                  <Copy size={12} />
                  Copiar
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input w-72"
          placeholder="Buscar aplicação por nome ou slug..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {appsQ.isLoading ? (
        <LoadingBlock />
      ) : !(appsQ.data?.data || []).length ? (
        <EmptyState
          title="Nenhuma aplicação cadastrada"
          hint="Crie uma aplicação para emitir credenciais OAuth2 Client Credentials ou API Keys."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Aplicação</th>
                <th>Tipo / Limite</th>
                <th>Escopos</th>
                <th>Status</th>
                <th>Credenciais</th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(appsQ.data?.data || []).map((app) => (
                <tr key={app.id}>
                  <td>
                    <div className="font-semibold text-ink">{app.name}</div>
                    <div className="font-mono text-xs text-ink-faint">{app.slug}</div>
                  </td>
                  <td className="text-xs text-ink-muted">
                    <div>{app.clientType}</div>
                    <div className="tabular-nums">{app.rateLimitPerMinute} req/min</div>
                  </td>
                  <td>
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {app.allowedScopes.map((sc) => (
                        <span key={sc} className="badge-neutral font-mono text-[11px]">
                          {sc}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <span
                      className={
                        app.status === 'ACTIVE'
                          ? 'badge-active'
                          : app.status === 'SUSPENDED'
                            ? 'badge-warn'
                            : 'badge-inactive'
                      }
                    >
                      {app.status}
                    </span>
                  </td>
                  <td className="tabular-nums">{app._count.credentials}</td>
                  <td className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        onClick={() => setSelectedApp(app)}
                      >
                        <KeyRound size={13} />
                        Credenciais
                      </button>
                      {canManage && app.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => toggleAppStatusMut.mutate({ id: app.id, status: 'SUSPENDED' })}
                        >
                          Suspender
                        </button>
                      ) : canManage && app.status === 'SUSPENDED' ? (
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => toggleAppStatusMut.mutate({ id: app.id, status: 'ACTIVE' })}
                        >
                          Reativar
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create App Modal */}
      <Modal open={createOpen} title="Nova aplicação integrada" onClose={() => setCreateOpen(false)} size="lg">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            createAppMut.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="app-name">Nome *</label>
              <input
                id="app-name"
                className="input"
                required
                value={appName}
                onChange={(e) => {
                  setAppName(e.target.value);
                  if (!appSlug) {
                    setAppSlug(
                      e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                    );
                  }
                }}
                placeholder="Ex: Conector E-commerce B2B"
              />
            </div>
            <div>
              <label className="label" htmlFor="app-slug">Slug único *</label>
              <input
                id="app-slug"
                className="input font-mono"
                required
                value={appSlug}
                onChange={(e) => setAppSlug(e.target.value)}
                placeholder="ecommerce-b2b"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="app-type">Tipo de cliente</label>
              <Select
                id="app-type"
                ariaLabel="Tipo de cliente"
                value={clientType}
                onChange={setClientType}
                options={INTEGRATION_CLIENT_TYPES.map((t) => ({ value: t, label: t }))}
              />
            </div>
            <div>
              <label className="label" htmlFor="app-rl">Rate limit (req / minuto)</label>
              <input
                id="app-rl"
                type="number"
                min={10}
                max={5000}
                className="input"
                value={rateLimit}
                onChange={(e) => setRateLimit(Number(e.target.value))}
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="app-desc">Descrição</label>
            <input
              id="app-desc"
              className="input"
              value={appDesc}
              onChange={(e) => setAppDesc(e.target.value)}
              placeholder="Finalidade e sistema integrado"
            />
          </div>

          <div>
            <div className="label">Escopos permitidos *</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {INTEGRATION_SCOPES.map((sc) => (
                <label
                  key={sc}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-canvas-subtle px-2.5 py-2 text-xs font-mono text-ink"
                >
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(sc)}
                    onChange={() => toggleScope(sc)}
                  />
                  <span>{sc}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={createAppMut.isPending || selectedScopes.length === 0}>
              {createAppMut.isPending ? 'Criando...' : 'Criar aplicação'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Credentials Modal */}
      <Modal
        open={Boolean(selectedApp)}
        title={`Credenciais — ${selectedApp?.name || ''}`}
        onClose={() => setSelectedApp(null)}
        size="xl"
      >
        {selectedApp ? (
          <div className="space-y-4">
            {canManage && selectedApp.status === 'ACTIVE' ? (
              <form
                className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-canvas-subtle p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  createCredMut.mutate();
                }}
              >
                <div className="min-w-[12rem] flex-1">
                  <label className="label" htmlFor="cred-label">Rótulo da credencial</label>
                  <input
                    id="cred-label"
                    className="input"
                    required
                    value={credLabel}
                    onChange={(e) => setCredLabel(e.target.value)}
                  />
                </div>
                <div className="w-36">
                  <label className="label" htmlFor="cred-days">Validade (dias)</label>
                  <input
                    id="cred-days"
                    type="number"
                    min={1}
                    max={3650}
                    placeholder="Opcional"
                    className="input"
                    value={credDays}
                    onChange={(e) => setCredDays(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={createCredMut.isPending}>
                  <Plus size={14} />
                  Emitir credencial
                </button>
              </form>
            ) : null}

            {credsQ.isLoading ? (
              <LoadingBlock />
            ) : !(credsQ.data || []).length ? (
              <EmptyState title="Nenhuma credencial emitida" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rótulo / Client ID</th>
                      <th>Prefixo</th>
                      <th>Status</th>
                      <th>Último uso</th>
                      <th className="text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(credsQ.data || []).map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div className="font-medium text-ink">{c.label}</div>
                          <div className="font-mono text-xs text-ink-faint">{c.clientId}</div>
                        </td>
                        <td className="font-mono text-xs">{c.secretPrefix}•••</td>
                        <td>
                          <span
                            className={
                              c.status === 'ACTIVE'
                                ? 'badge-active'
                                : c.status === 'SUSPENDED'
                                  ? 'badge-warn'
                                  : 'badge-inactive'
                            }
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="text-xs text-ink-muted">
                          {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString('pt-BR') : 'Nunca'}
                        </td>
                        <td className="text-right">
                          {canManage && c.status !== 'REVOKED' ? (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs"
                                onClick={() => rotateCredMut.mutate(c.id)}
                              >
                                <RefreshCw size={12} />
                                Rotacionar
                              </button>
                              {c.status === 'ACTIVE' ? (
                                <button
                                  type="button"
                                  className="btn-ghost px-2 py-1 text-xs"
                                  onClick={() => credStatusMut.mutate({ credId: c.id, status: 'SUSPENDED' })}
                                >
                                  Suspender
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-ghost px-2 py-1 text-xs"
                                  onClick={() => credStatusMut.mutate({ credId: c.id, status: 'ACTIVE' })}
                                >
                                  Reativar
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn-danger px-2 py-1 text-xs"
                                onClick={() => credStatusMut.mutate({ credId: c.id, status: 'REVOKED' })}
                              >
                                Revogar
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-faint">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
