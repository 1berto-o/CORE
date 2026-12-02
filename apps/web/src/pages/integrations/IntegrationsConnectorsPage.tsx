import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INTEGRATION_CONNECTOR_TYPES } from '@core/contracts';
import { Play, Plus, Sparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';

type Connector = {
  id: string;
  name: string;
  code: string;
  connectorType: string;
  providerCode: string;
  direction: string;
  status: string;
  isDemonstrable: boolean;
  capabilitiesJson: string[];
  lastSyncedAt?: string | null;
  lastRunStatus?: string | null;
};

export function IntegrationsConnectorsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('integrations.connectors.manage');
  const qc = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [connectorType, setConnectorType] = useState<string>('ECOMMERCE');
  const [providerCode, setProviderCode] = useState('ADAPTER_FOUNDATION');
  const [direction, setDirection] = useState('BIDIRECTIONAL');

  const connectorsQ = useQuery({
    queryKey: ['integration-connectors'],
    queryFn: () => api<Connector[]>('/integrations/connectors'),
  });

  const provisionDemoMut = useMutation({
    mutationFn: () => api('/integrations/connectors/provision-demo', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-connectors'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const runMut = useMutation({
    mutationFn: (id: string) => api(`/integrations/connectors/${id}/run`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integration-connectors'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api('/integrations/connectors', {
        method: 'POST',
        body: { name, code, connectorType, providerCode, direction },
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setName('');
      setCode('');
      void qc.invalidateQueries({ queryKey: ['integration-connectors'] });
      void qc.invalidateQueries({ queryKey: ['integrations-dashboard'] });
    },
    onError: (e) => setError(queryErrorMessage(e)),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Integrações & API"
        title="Conectores & Fundação de Ecossistema"
        description="Abstrações de conectores para ERPs, CRMs, E-commerce, Pagamentos, Logística, Fiscal, RH e BI."
        actions={
          canManage ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={provisionDemoMut.isPending}
                onClick={() => {
                  setError(null);
                  provisionDemoMut.mutate();
                }}
              >
                <Sparkles size={14} />
                Provisionar Loopback Demo
              </button>
              <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} />
                Novo conector
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} />

      <div className="rounded-xl border border-line bg-canvas-subtle px-4 py-3 text-xs text-ink-muted">
        Conectores externos sem provedor homologado permanecem no estado <strong>CONFIGURED</strong> (fundação de contrato). Apenas o conector <strong>INTERNAL_LOOPBACK_ECHO</strong> executa fluxo demonstrável real ponta a ponta via Outbox e Workers internos.
      </div>

      {connectorsQ.isLoading ? (
        <LoadingBlock />
      ) : !(connectorsQ.data || []).length ? (
        <EmptyState
          title="Nenhum conector registrado"
          hint="Provisione o conector demonstrativo Loopback ou registre uma fundação de conector para seu domínio."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Conector</th>
                <th>Categoria / Provedor</th>
                <th>Direção</th>
                <th>Status</th>
                <th>Última execução</th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(connectorsQ.data || []).map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="font-semibold text-ink">{c.name}</div>
                    <div className="font-mono text-xs text-ink-faint">{c.code}</div>
                  </td>
                  <td className="text-xs">
                    <span className="badge-neutral">{c.connectorType}</span>
                    <div className="mt-1 font-mono text-[11px] text-ink-faint">{c.providerCode}</div>
                  </td>
                  <td className="text-xs text-ink-muted">{c.direction}</td>
                  <td>
                    <span className={c.status === 'ACTIVE' ? 'badge-active' : 'badge-neutral'}>
                      {c.status}
                    </span>
                  </td>
                  <td className="text-xs text-ink-muted">
                    {c.lastSyncedAt
                      ? `${c.lastRunStatus || 'OK'} · ${new Date(c.lastSyncedAt).toLocaleString('pt-BR')}`
                      : 'Ainda não executado'}
                  </td>
                  <td className="text-right">
                    {canManage && c.isDemonstrable ? (
                      <button
                        type="button"
                        className="btn-primary px-2.5 py-1 text-xs"
                        disabled={runMut.isPending}
                        onClick={() => runMut.mutate(c.id)}
                      >
                        <Play size={12} />
                        Executar loopback
                      </button>
                    ) : (
                      <span className="text-xs text-ink-faint">Fundação de contrato</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} title="Registrar conector" onClose={() => setCreateOpen(false)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            createMut.mutate();
          }}
        >
          <div>
            <label className="label" htmlFor="cn-name">Nome *</label>
            <input id="cn-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="cn-code">Código único (MAIÚSCULAS) *</label>
            <input
              id="cn-code"
              className="input font-mono"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '_'))}
              placeholder="EXT_ECOM_B2B"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="cn-type">Categoria</label>
              <Select
                id="cn-type"
                ariaLabel="Categoria de conector"
                value={connectorType}
                onChange={setConnectorType}
                options={INTEGRATION_CONNECTOR_TYPES.map((t) => ({ value: t, label: t }))}
              />
            </div>
            <div>
              <label className="label" htmlFor="cn-dir">Direção</label>
              <Select
                id="cn-dir"
                ariaLabel="Direção"
                value={direction}
                onChange={setDirection}
                options={[
                  { value: 'BIDIRECTIONAL', label: 'BIDIRECTIONAL' },
                  { value: 'INBOUND', label: 'INBOUND' },
                  { value: 'OUTBOUND', label: 'OUTBOUND' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="cn-prov">Código do adaptador</label>
            <input
              id="cn-prov"
              className="input font-mono"
              value={providerCode}
              onChange={(e) => setProviderCode(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={createMut.isPending}>
              {createMut.isPending ? 'Registrando...' : 'Registrar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
