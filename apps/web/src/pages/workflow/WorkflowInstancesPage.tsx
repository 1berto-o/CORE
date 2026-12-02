import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, Play } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDateTime, FormModal, Pagination } from '../../components/module-ui';
import { WorkflowStatusPill } from './workflow-ui';
import type { WorkflowDefinitionItem, WorkflowInstanceItem } from './workflow-types';

export function WorkflowInstancesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [startOpen, setStartOpen] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
  if (status) qs.set('status', status);
  if (search) qs.set('search', search);

  const q = useQuery({
    queryKey: ['workflow-instances', page, status, search],
    queryFn: () =>
      api<{ data: WorkflowInstanceItem[]; meta: { page: number; totalPages: number; total: number } }>(
        `/workflows/instances?${qs.toString()}`,
      ),
  });

  const defsQuery = useQuery({
    queryKey: ['workflow-definitions-published'],
    queryFn: () => api<{ data: WorkflowDefinitionItem[] }>('/workflows/definitions?pageSize=100&activeOnly=true'),
    enabled: startOpen,
  });

  const startMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: string }>('/workflows/instances', { method: 'POST', body }),
    onSuccess: (inst) => {
      setStartOpen(false);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['workflow-instances'] });
      navigate(`/workflow/instances/${inst.id}`);
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const publishedDefs = (defsQuery.data?.data || []).filter((d) => Boolean(d.publishedVersionId));

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Instâncias de Processos"
        description="Execuções em andamento, aguardando decisão humana, concluídas ou com falha."
        actions={
          hasPermission('workflow.instances.start') ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setErrMsg(null);
                setStartOpen(true);
              }}
            >
              <Play size={15} />
              Iniciar Processo
            </button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <input
          className="input max-w-xs"
          placeholder="Buscar por número ou processo..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
        <div className="w-[13rem]">
          <Select
            ariaLabel="Filtrar estado"
            value={status}
            onChange={(val) => {
              setPage(1);
              setStatus(val);
            }}
            options={[
              { value: '', label: 'Todos os estados' },
              { value: 'RUNNING', label: 'Em execução' },
              { value: 'WAITING', label: 'Aguardando' },
              { value: 'COMPLETED', label: 'Concluído' },
              { value: 'SUSPENDED', label: 'Suspenso' },
              { value: 'FAILED', label: 'Falha' },
              { value: 'CANCELLED', label: 'Cancelado' },
            ]}
          />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : errMsg} />
      {q.isLoading ? <LoadingBlock /> : null}

      {q.data && q.data.data.length === 0 ? (
        <EmptyState title="Nenhuma instância encontrada" hint="Inicie um fluxo publicado no catálogo para acompanhar sua execução." />
      ) : null}

      {q.data && q.data.data.length > 0 ? (
        <div className="card-panel overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-ink-faint">
              <tr>
                <th className="px-4 py-3">Número</th>
                <th className="px-4 py-3">Processo</th>
                <th className="px-4 py-3">Versão</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Etapas atuais</th>
                <th className="px-4 py-3">Início</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {q.data.data.map((inst) => (
                <tr key={inst.id} className="hover:bg-canvas-overlay/40">
                  <td className="px-4 py-3 font-mono text-xs text-accent-strong">{inst.number}</td>
                  <td className="px-4 py-3 font-medium text-ink">
                    {inst.definition.name}
                    <div className="text-xs text-ink-faint">{inst.definition.code}</div>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums">v{inst.version.version}</td>
                  <td className="px-4 py-3">
                    <WorkflowStatusPill status={inst.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-muted">
                    {inst.currentNodeKeys.length > 0 ? inst.currentNodeKeys.join(', ') : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-faint">{fmtDateTime(inst.startedAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <Link className="btn-secondary px-2.5 py-1 text-xs" to={`/workflow/instances/${inst.id}`}>
                      <Eye size={13} />
                      Detalhes
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Pagination meta={q.data?.meta} onPage={setPage} />

      <FormModal
        open={startOpen}
        title="Iniciar Instância de Processo"
        idPrefix="wf-inst-start"
        submitLabel="Iniciar Execução"
        pending={startMut.isPending}
        error={errMsg}
        onClose={() => setStartOpen(false)}
        fields={[
          {
            name: 'definitionId',
            label: 'Definição publicada',
            type: 'select',
            required: true,
            full: true,
            options: publishedDefs.map((d) => ({ value: d.id, label: `${d.code} — ${d.name}` })),
          },
          { name: 'businessEntityType', label: 'Tipo entidade (opcional)', placeholder: 'purchase_order' },
          { name: 'businessEntityId', label: 'ID entidade (UUID opcional)' },
          {
            name: 'contextJson',
            label: 'Contexto inicial (JSON)',
            type: 'textarea',
            full: true,
            defaultValue: '{"amount": 2500, "department": "COMPRAS"}',
          },
        ]}
        onSubmit={(v) => {
          let ctxJson: Record<string, unknown> = {};
          if (v.contextJson?.trim()) {
            try {
              ctxJson = JSON.parse(v.contextJson);
            } catch {
              setErrMsg('JSON de contexto inválido.');
              return;
            }
          }
          startMut.mutate({
            definitionId: v.definitionId,
            businessEntityType: v.businessEntityType || undefined,
            businessEntityId: v.businessEntityId?.trim() || undefined,
            context: ctxJson,
          });
        }}
      />
    </div>
  );
}
