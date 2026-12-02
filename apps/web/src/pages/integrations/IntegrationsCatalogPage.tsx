import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Copy, ExternalLink } from 'lucide-react';
import { api } from '../../lib/api';
import { ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { queryErrorMessage } from '../../lib/query-errors';

type CatalogEvent = {
  eventType: string;
  version: string;
  domain: string;
  description: string;
  compatibilityPolicy: string;
  sensitiveFieldsExcluded: string[];
  payloadSchema: Record<string, string>;
  examplePayload: Record<string, unknown>;
};

type ApiLog = {
  id: string;
  correlationId: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  errorCode?: string | null;
  createdAt: string;
  app?: { name: string; slug: string } | null;
  credential?: { clientId: string; label: string } | null;
};

type InboundEvent = {
  id: string;
  sourceSystem: string;
  externalEventId: string;
  eventType: string;
  status: string;
  signatureVerified: boolean;
  createdAt: string;
};

export function IntegrationsCatalogPage() {
  const [tab, setTab] = useState<'catalog' | 'logs' | 'inbound' | 'docs'>('catalog');
  const [domainFilter, setDomainFilter] = useState('');
  const [search, setSearch] = useState('');

  const catalogQ = useQuery({
    queryKey: ['integration-catalog'],
    queryFn: () =>
      api<{ events: CatalogEvent[]; scopes: string[]; compatibility: { valid: boolean; count: number } }>(
        '/integrations/catalog',
      ),
  });

  const logsQ = useQuery({
    queryKey: ['integration-api-logs'],
    enabled: tab === 'logs',
    queryFn: () => api<{ data: ApiLog[] }>('/integrations/logs?pageSize=40'),
  });

  const inboundQ = useQuery({
    queryKey: ['integration-inbound'],
    enabled: tab === 'inbound',
    queryFn: () => api<{ data: InboundEvent[] }>('/integrations/inbound?pageSize=40'),
  });

  const domains = useMemo(() => {
    const set = new Set((catalogQ.data?.events || []).map((e) => e.domain));
    return Array.from(set).sort();
  }, [catalogQ.data]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalogQ.data?.events || []).filter((ev) => {
      if (domainFilter && ev.domain !== domainFilter) return false;
      if (!q) return true;
      return (
        ev.eventType.toLowerCase().includes(q) ||
        ev.description.toLowerCase().includes(q) ||
        ev.domain.toLowerCase().includes(q)
      );
    });
  }, [catalogQ.data, domainFilter, search]);

  const oauthSnippet = `curl -X POST http://localhost:3000/api/v1/integrations/oauth/token \\
  -H "Content-Type: application/json" \\
  -d '{
    "grant_type": "client_credentials",
    "client_id": "core_cli_SEU_CLIENT_ID",
    "client_secret": "core_sec_SEU_CLIENT_SECRET"
  }'`;

  const publicApiSnippet = `curl http://localhost:3000/api/v1/integrations/public/v1/events \\
  -H "Authorization: Bearer SEU_ACCESS_TOKEN"`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Integrações & API"
        title="Catálogo de Eventos, Logs & Documentação"
        description="Contratos versionados de eventos de domínio, auditoria de chamadas à API pública e guia de autenticação."
        actions={
          <a
            href="http://localhost:3000/api/docs"
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            <ExternalLink size={14} />
            OpenAPI / Swagger
          </a>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        <button type="button" className={tab === 'catalog' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setTab('catalog')}>
          Catálogo de eventos ({catalogQ.data?.events.length ?? 0})
        </button>
        <button type="button" className={tab === 'logs' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setTab('logs')}>
          Logs API pública
        </button>
        <button type="button" className={tab === 'inbound' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setTab('inbound')}>
          Eventos Inbound
        </button>
        <button type="button" className={tab === 'docs' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setTab('docs')}>
          <BookOpen size={13} />
          Guia de integração
        </button>
      </div>

      {tab === 'catalog' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Select
              ariaLabel="Filtrar domínio"
              className="w-52"
              value={domainFilter}
              onChange={setDomainFilter}
              options={[
                { value: '', label: 'Todos os domínios' },
                ...domains.map((d) => ({ value: d, label: d })),
              ]}
            />
            <input
              className="input w-72"
              placeholder="Buscar evento por código ou descrição..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {catalogQ.isLoading ? <LoadingBlock /> : null}
          {catalogQ.error ? <ErrorBanner message={queryErrorMessage(catalogQ.error)} /> : null}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Evento / Versão</th>
                  <th>Domínio</th>
                  <th>Descrição & Campos</th>
                  <th>Política / Redação</th>
                </tr>
              </thead>
              <tbody>
                {filteredEvents.map((ev) => (
                  <tr key={ev.eventType}>
                    <td>
                      <div className="font-mono text-xs font-semibold text-ink">{ev.eventType}</div>
                      <span className="badge-neutral mt-1 font-mono text-[10px]">{ev.version}</span>
                    </td>
                    <td>
                      <span className="badge-neutral capitalize">{ev.domain}</span>
                    </td>
                    <td>
                      <div className="text-sm text-ink">{ev.description}</div>
                      <div className="mt-1 font-mono text-[11px] text-ink-faint">
                        Campos: {Object.keys(ev.payloadSchema).join(', ')}
                      </div>
                    </td>
                    <td className="text-xs text-ink-muted">
                      <div>{ev.compatibilityPolicy}</div>
                      {ev.sensitiveFieldsExcluded.length > 0 ? (
                        <div className="mt-0.5 text-[11px] text-ink-faint">
                          Omitidos: {ev.sensitiveFieldsExcluded.join(', ')}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'logs' ? (
        logsQ.isLoading ? (
          <LoadingBlock />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Aplicação / Client ID</th>
                  <th>Requisição</th>
                  <th>Status / Latência</th>
                  <th>Correlation ID</th>
                </tr>
              </thead>
              <tbody>
                {(logsQ.data?.data || []).map((log) => (
                  <tr key={log.id}>
                    <td className="text-xs text-ink-muted">{new Date(log.createdAt).toLocaleString('pt-BR')}</td>
                    <td>
                      <div className="font-medium text-ink">{log.app?.name || '—'}</div>
                      <div className="font-mono text-[11px] text-ink-faint">{log.credential?.clientId || ''}</div>
                    </td>
                    <td className="font-mono text-xs">
                      <span className="font-semibold">{log.method}</span> {log.path}
                    </td>
                    <td>
                      <span className={log.statusCode < 400 ? 'badge-active' : 'badge-inactive'}>
                        {log.statusCode}
                      </span>{' '}
                      <span className="ml-1 font-mono text-xs text-ink-muted">{log.latencyMs}ms</span>
                    </td>
                    <td className="font-mono text-xs text-ink-faint">{log.correlationId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'inbound' ? (
        inboundQ.isLoading ? (
          <LoadingBlock />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sistema origem</th>
                  <th>ID externo (Idempotência)</th>
                  <th>Evento</th>
                  <th>Assinatura</th>
                  <th>Status</th>
                  <th>Recebido em</th>
                </tr>
              </thead>
              <tbody>
                {(inboundQ.data?.data || []).map((ev) => (
                  <tr key={ev.id}>
                    <td className="font-semibold text-ink">{ev.sourceSystem}</td>
                    <td className="font-mono text-xs">{ev.externalEventId}</td>
                    <td className="font-mono text-xs">{ev.eventType}</td>
                    <td>
                      <span className={ev.signatureVerified ? 'badge-active' : 'badge-inactive'}>
                        {ev.signatureVerified ? 'HMAC Verificado' : 'Inválida'}
                      </span>
                    </td>
                    <td>
                      <span className="badge-active">{ev.status}</span>
                    </td>
                    <td className="text-xs text-ink-muted">{new Date(ev.createdAt).toLocaleString('pt-BR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'docs' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card-panel space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">1. Obter Token OAuth2 Client Credentials</h3>
              <button
                type="button"
                className="btn-secondary px-2 py-1 text-xs"
                onClick={() => void navigator.clipboard?.writeText(oauthSnippet)}
              >
                <Copy size={12} />
                Copiar
              </button>
            </div>
            <p className="text-xs text-ink-muted">
              Credenciais humanas nunca são aceitas na API pública. Utilize <code className="font-mono">client_credentials</code> com <code className="font-mono">client_id</code> e <code className="font-mono">client_secret</code>.
            </p>
            <pre className="overflow-x-auto rounded-lg border border-line bg-canvas-subtle p-3 font-mono text-xs text-ink">
              {oauthSnippet}
            </pre>
          </div>

          <div className="card-panel space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">2. Consumir API Pública Versionada</h3>
              <button
                type="button"
                className="btn-secondary px-2 py-1 text-xs"
                onClick={() => void navigator.clipboard?.writeText(publicApiSnippet)}
              >
                <Copy size={12} />
                Copiar
              </button>
            </div>
            <p className="text-xs text-ink-muted">
              Webhooks enviados pelo CORE incluem cabeçalhos <code className="font-mono">X-Core-Timestamp</code>, <code className="font-mono">X-Core-Delivery-Id</code> e assinatura <code className="font-mono">X-Core-Signature: v1=hmac_sha256(...)</code>.
            </p>
            <pre className="overflow-x-auto rounded-lg border border-line bg-canvas-subtle p-3 font-mono text-xs text-ink">
              {publicApiSnippet}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
