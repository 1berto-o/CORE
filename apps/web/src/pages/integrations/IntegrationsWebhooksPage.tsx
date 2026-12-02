import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Play, Plus, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { statusDeliveryBadge } from './IntegrationsDashboardPage';

type WebhookEndpoint = {
  id: string;
  name: string;
  url: string;
  secretPrefix: string;
  subscribedEvents: string[];
  timeoutMs: number;
  maxRetries: number;
  failureThreshold: number;
  consecutiveFailures: number;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'DISABLED';
  lastSuccessAt?: string | null;
  lastFailureMessage?: string | null;
};

type Delivery = {
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  status: string;
  attemptCount: number;
  maxRetries: number;
  lastHttpStatus?: number | null;
  lastLatencyMs?: number | null;
  lastErrorMessage?: string | null;
  createdAt: string;
  endpoint: { id: string; name: string; url: string; status: string };
  attempts?: Array<{
    id: string;
    attemptNumber: number;
    httpStatus?: number | null;
    latencyMs: number;
    errorCode?: string | null;
    errorMessage?: string | null;
    responseBodySnippet?: string | null;
    succeeded: boolean;
    attemptedAt: string;
  }>;
};

export function IntegrationsWebhooksPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('integrations.webhooks.manage');
  const qc = useQueryClient();

  const [tab, setTab] = useState<'endpoints' | 'deliveries'>('endpoints');
  const [statusFilter, setStatusFilter] = useState('');
  const [endpointFilter, setEndpointFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [secretNotice, setSecretNotice] = useState<{ title: string; secret: string } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whEventsText, setWhEventsText] = useState('sales_order.confirmed,fiscal.document.prepared');
  const [whTimeout, setWhTimeout] = useState(5000);
  const [whRetries, setWhRetries] = useState(5);

  const [detailDeliveryId, setDetailDeliveryId] = useState<string | null>(null);

  const webhooksQ = useQuery({
    queryKey: ['integration-webhooks'],
    queryFn: () => api<WebhookEndpoint[]>('/integrations/webhooks'),
  });

  const deliveriesQ = useQuery({
    queryKey: ['integration-deliveries', statusFilter, endpointFilter],
    queryFn: () =>
      api<{ data: Delivery[] }>(
        `/integrations/deliveries?pageSize=40${statusFilter ? `&status=${statusFilter}` : ''}${endpointFilter ? `&endpointId=${endpointFilter}` : ''}`,
      ),
  });

  const detailQ = useQuery({
    queryKey: ['integration-delivery-detail', detailDeliveryId],
    enabled: Boolean(detailDeliveryId),
    queryFn: () => api<Delivery>(`/integrations/deliveries/${detailDeliveryId}`),
  });

  const createWhMut = useMutation({
    mutationFn: () =>
      api<{ endpoint: WebhookEndpoint; signingSecret: string }>('/integrations/webhooks', {
        method: 'POST',
        body: {
          name: whName,
          url: whUrl,
          subscribedEvents: whEventsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          timeoutMs: Number(whTimeout) || 5000,
          maxRetries: Number(whRetries) || 5,
        },
      }),
    onSuccess: (res) => {
      setCreateOpen(false);
      setWhName('');
      setWhUrl('');
      setSecretNotice({
        title: `Segredo HMAC do webhook "${res.endpoint.name}" (exibido uma única vez)`,
        secret: res.signingSecret,
      });
      void qc.invalidateQueries({ queryKey: ['integration-webhooks'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'PAUSED' | 'DISABLED' }) =>
      api(`/integrations/webhooks/${id}/status`, { method: 'POST', body: { status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-webhooks'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const rotateSecretMut = useMutation({
    mutationFn: (id: string) =>
      api<{ endpoint: WebhookEndpoint; signingSecret: string }>(
        `/integrations/webhooks/${id}/rotate-secret`,
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setSecretNotice({
        title: `Novo segredo HMAC rotacionado para "${res.endpoint.name}"`,
        secret: res.signingSecret,
      });
      void qc.invalidateQueries({ queryKey: ['integration-webhooks'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const pingMut = useMutation({
    mutationFn: (id: string) => api(`/integrations/webhooks/${id}/test`, { method: 'POST' }),
    onSuccess: () => {
      setTab('deliveries');
      void qc.invalidateQueries({ queryKey: ['integration-deliveries'] });
      void qc.invalidateQueries({ queryKey: ['integration-webhooks'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const reprocessMut = useMutation({
    mutationFn: ({ id, reactivate }: { id: string; reactivate?: boolean }) =>
      api(`/integrations/deliveries/${id}/reprocess`, {
        method: 'POST',
        body: { reactivateEndpoint: reactivate },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-deliveries'] });
      void qc.invalidateQueries({ queryKey: ['integration-delivery-detail'] });
      void qc.invalidateQueries({ queryKey: ['integration-webhooks'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Integrações & API"
        title="Webhooks & Entregas"
        description="Assinatura HMAC-SHA256, proteção SSRF, retentativas exponenciais, fila DLQ e reprocessamento autorizado."
        actions={
          canManage ? (
            <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={15} />
              Novo webhook
            </button>
          ) : null
        }
      />

      <ErrorBanner message={error} />

      {secretNotice ? (
        <div className="card-panel border-warn/40 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-warn">
              <ShieldAlert size={16} />
              <span>{secretNotice.title}</span>
            </div>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setSecretNotice(null)}>
              Fechar
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-canvas-subtle px-3 py-2">
            <span className="break-all font-mono text-xs text-ink">{secretNotice.secret}</span>
            <button
              type="button"
              className="btn-secondary px-2.5 py-1 text-xs"
              onClick={() => void navigator.clipboard?.writeText(secretNotice.secret)}
            >
              <Copy size={12} />
              Copiar
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex gap-2 border-b border-line pb-2">
        <button
          type="button"
          className={tab === 'endpoints' ? 'btn-primary text-xs' : 'btn-ghost text-xs'}
          onClick={() => setTab('endpoints')}
        >
          Endpoints ({webhooksQ.data?.length ?? 0})
        </button>
        <button
          type="button"
          className={tab === 'deliveries' ? 'btn-primary text-xs' : 'btn-ghost text-xs'}
          onClick={() => setTab('deliveries')}
        >
          Entregas & DLQ ({deliveriesQ.data?.data?.length ?? 0})
        </button>
      </div>

      {tab === 'endpoints' ? (
        webhooksQ.isLoading ? (
          <LoadingBlock />
        ) : !(webhooksQ.data || []).length ? (
          <EmptyState title="Nenhum endpoint de webhook" hint="Cadastre um endpoint HTTPS para receber eventos do CORE." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Eventos assinados</th>
                  <th>Segredo / Limites</th>
                  <th>Status</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {(webhooksQ.data || []).map((ep) => (
                  <tr key={ep.id}>
                    <td>
                      <div className="font-semibold text-ink">{ep.name}</div>
                      <div className="max-w-xs truncate font-mono text-xs text-ink-faint">{ep.url}</div>
                      {ep.lastFailureMessage ? (
                        <div className="mt-0.5 max-w-xs truncate text-[11px] text-danger">
                          {ep.lastFailureMessage}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {ep.subscribedEvents.map((ev) => (
                          <span key={ev} className="badge-neutral font-mono text-[11px]">
                            {ev}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="text-xs text-ink-muted">
                      <div className="font-mono">{ep.secretPrefix}•••</div>
                      <div>
                        {ep.timeoutMs}ms · {ep.maxRetries} retries · falhas: {ep.consecutiveFailures}/{ep.failureThreshold}
                      </div>
                    </td>
                    <td>
                      <span
                        className={
                          ep.status === 'ACTIVE'
                            ? 'badge-active'
                            : ep.status === 'SUSPENDED'
                              ? 'badge-inactive'
                              : 'badge-warn'
                        }
                      >
                        {ep.status}
                      </span>
                    </td>
                    <td className="text-right">
                      {canManage ? (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => pingMut.mutate(ep.id)}
                          >
                            <Play size={12} />
                            Testar ping
                          </button>
                          <button
                            type="button"
                            className="btn-ghost px-2 py-1 text-xs"
                            onClick={() => rotateSecretMut.mutate(ep.id)}
                          >
                            <RefreshCw size={12} />
                            Segredo
                          </button>
                          {ep.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              className="btn-ghost px-2 py-1 text-xs"
                              onClick={() => statusMut.mutate({ id: ep.id, status: 'PAUSED' })}
                            >
                              Pausar
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-ghost px-2 py-1 text-xs"
                              onClick={() => statusMut.mutate({ id: ep.id, status: 'ACTIVE' })}
                            >
                              Ativar
                            </button>
                          )}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Select
              ariaLabel="Filtrar status de entrega"
              className="w-52"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'Todos os status' },
                { value: 'PENDING', label: 'PENDING' },
                { value: 'SUCCEEDED', label: 'SUCCEEDED' },
                { value: 'RETRY_SCHEDULED', label: 'RETRY_SCHEDULED' },
                { value: 'DEAD_LETTER', label: 'DEAD_LETTER (DLQ)' },
              ]}
            />
            <Select
              ariaLabel="Filtrar por endpoint"
              className="w-64"
              searchable={(webhooksQ.data?.length || 0) > 5}
              value={endpointFilter}
              onChange={setEndpointFilter}
              options={[
                { value: '', label: 'Todos os endpoints' },
                ...(webhooksQ.data || []).map((ep) => ({ value: ep.id, label: ep.name })),
              ]}
            />
          </div>

          {deliveriesQ.isLoading ? (
            <LoadingBlock />
          ) : !(deliveriesQ.data?.data || []).length ? (
            <EmptyState title="Nenhuma entrega encontrada" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Evento</th>
                    <th>Endpoint</th>
                    <th>Status</th>
                    <th>Tentativas</th>
                    <th>HTTP / Erro</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {(deliveriesQ.data?.data || []).map((d) => (
                    <tr key={d.id}>
                      <td className="font-mono text-xs">{d.eventType}</td>
                      <td>
                        <div className="font-medium">{d.endpoint.name}</div>
                        <div className="text-xs text-ink-faint">{new Date(d.createdAt).toLocaleString('pt-BR')}</div>
                      </td>
                      <td>
                        <span className={statusDeliveryBadge(d.status)}>{d.status}</span>
                      </td>
                      <td className="tabular-nums">
                        {d.attemptCount}/{d.maxRetries}
                      </td>
                      <td className="max-w-xs truncate text-xs text-ink-muted">
                        {d.lastHttpStatus ? `HTTP ${d.lastHttpStatus}` : '—'}{' '}
                        {d.lastErrorMessage ? `· ${d.lastErrorMessage}` : ''}
                      </td>
                      <td className="text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => setDetailDeliveryId(d.id)}
                          >
                            Detalhes
                          </button>
                          {canManage && d.status !== 'SUCCEEDED' ? (
                            <button
                              type="button"
                              className="btn-primary px-2 py-1 text-xs"
                              onClick={() =>
                                reprocessMut.mutate({
                                  id: d.id,
                                  reactivate: d.endpoint.status === 'SUSPENDED',
                                })
                              }
                            >
                              <RotateCcw size={12} />
                              Reprocessar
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
        </div>
      )}

      {/* Create Webhook Modal */}
      <Modal open={createOpen} title="Cadastrar endpoint de webhook" onClose={() => setCreateOpen(false)} size="lg">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            createWhMut.mutate();
          }}
        >
          <div>
            <label className="label" htmlFor="wh-name">Nome *</label>
            <input
              id="wh-name"
              className="input"
              required
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              placeholder="Ex: Webhook ERP Parceiro"
            />
          </div>
          <div>
            <label className="label" htmlFor="wh-url">URL de destino (HTTPS em produção) *</label>
            <input
              id="wh-url"
              type="url"
              className="input font-mono"
              required
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder="https://parceiro.empresa.com/webhooks/core"
            />
          </div>
          <div>
            <label className="label" htmlFor="wh-evts">Eventos assinados (separados por vírgula ou *) *</label>
            <input
              id="wh-evts"
              className="input font-mono"
              required
              value={whEventsText}
              onChange={(e) => setWhEventsText(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="wh-timeout">Timeout (ms)</label>
              <input
                id="wh-timeout"
                type="number"
                min={1000}
                max={15000}
                className="input"
                value={whTimeout}
                onChange={(e) => setWhTimeout(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="label" htmlFor="wh-retries">Máximo de tentativas</label>
              <input
                id="wh-retries"
                type="number"
                min={1}
                max={10}
                className="input"
                value={whRetries}
                onChange={(e) => setWhRetries(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={createWhMut.isPending}>
              {createWhMut.isPending ? 'Salvando...' : 'Criar webhook'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delivery Detail Modal */}
      <Modal
        open={Boolean(detailDeliveryId)}
        title="Rastreabilidade da entrega"
        onClose={() => setDetailDeliveryId(null)}
        size="xl"
      >
        {detailQ.isLoading ? (
          <LoadingBlock />
        ) : detailQ.data ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-lg border border-line bg-canvas-subtle p-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-ink-faint">Evento</div>
                <div className="font-mono font-semibold text-ink">{detailQ.data.eventType}</div>
              </div>
              <div>
                <div className="text-ink-faint">Status atual</div>
                <div>
                  <span className={statusDeliveryBadge(detailQ.data.status)}>{detailQ.data.status}</span>
                </div>
              </div>
              <div>
                <div className="text-ink-faint">Tentativas</div>
                <div className="tabular-nums text-ink">
                  {detailQ.data.attemptCount} / {detailQ.data.maxRetries}
                </div>
              </div>
            </div>

            <div>
              <div className="label">Histórico de tentativas</div>
              {!(detailQ.data.attempts || []).length ? (
                <p className="text-xs text-ink-muted">Nenhuma tentativa HTTP executada ainda.</p>
              ) : (
                <div className="space-y-2">
                  {(detailQ.data.attempts || []).map((a) => (
                    <div key={a.id} className="rounded-lg border border-line bg-canvas-subtle p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          Tentativa #{a.attemptNumber} · {a.succeeded ? 'Sucesso' : a.errorCode || 'Falha'}
                        </span>
                        <span className="font-mono text-ink-muted">
                          HTTP {a.httpStatus ?? '—'} · {a.latencyMs}ms · {new Date(a.attemptedAt).toLocaleString('pt-BR')}
                        </span>
                      </div>
                      {a.errorMessage ? <div className="mt-1 text-danger">{a.errorMessage}</div> : null}
                      {a.responseBodySnippet ? (
                        <pre className="mt-2 max-h-24 overflow-auto rounded bg-canvas p-2 font-mono text-[11px] text-ink-muted">
                          {a.responseBodySnippet}
                        </pre>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
