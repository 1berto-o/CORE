import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { GitBranch, Play, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDateTime, FormModal, Pagination } from '../../components/module-ui';
import { WorkflowStatusPill } from './workflow-ui';
import type { WorkflowDefinitionItem } from './workflow-types';

export function WorkflowCatalogPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [startDef, setStartDef] = useState<WorkflowDefinitionItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['workflow-definitions', page, search],
    queryFn: () =>
      api<{ data: WorkflowDefinitionItem[]; meta: { page: number; totalPages: number; total: number } }>(
        `/workflows/definitions?page=${page}&pageSize=15&search=${encodeURIComponent(search)}`,
      ),
  });

  const createMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<WorkflowDefinitionItem>('/workflows/definitions', { method: 'POST', body }),
    onSuccess: (created) => {
      setCreateOpen(false);
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['workflow-definitions'] });
      navigate(`/workflow/definitions/${created.id}`);
    },
    onError: (e) => setActionError(queryErrorMessage(e)),
  });

  const startMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: string }>('/workflows/instances', { method: 'POST', body }),
    onSuccess: (inst) => {
      setStartDef(null);
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['workflow-instances'] });
      navigate(`/workflow/instances/${inst.id}`);
    },
    onError: (e) => setActionError(queryErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Catálogo de Processos"
        description="Definições versionadas, modelagem visual e disparo de instâncias corporativas."
        actions={
          hasPermission('workflow.definitions.create') ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setActionError(null);
                setCreateOpen(true);
              }}
            >
              <Plus size={16} />
              Novo Processo
            </button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <input
          className="input max-w-xs"
          placeholder="Buscar por código ou nome..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : actionError} />
      {q.isLoading ? <LoadingBlock /> : null}

      {q.data && q.data.data.length === 0 ? (
        <EmptyState title="Nenhum processo cadastrado" hint="Crie seu primeiro fluxo BPM para modelar aprovações e automações." />
      ) : null}

      {q.data && q.data.data.length > 0 ? (
        <div className="card-panel overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-ink-faint">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Nome</th>
                <th className="px-4 py-3">Categoria / Módulo</th>
                <th className="px-4 py-3">Versão</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Instâncias</th>
                <th className="px-4 py-3">Atualizado</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {q.data.data.map((def) => {
                const pubVer = def.versions.find((v) => v.id === def.publishedVersionId) || def.versions[0];
                return (
                  <tr key={def.id} className="hover:bg-canvas-overlay/40">
                    <td className="px-4 py-3 font-mono text-xs text-accent-strong">{def.code}</td>
                    <td className="px-4 py-3 font-medium text-ink">{def.name}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      {def.category || 'GERAL'} {def.businessModule ? `· ${def.businessModule}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">v{pubVer?.version ?? def.latestVersion}</td>
                    <td className="px-4 py-3">
                      <WorkflowStatusPill status={pubVer?.status || 'DRAFT'} />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">{def._count?.instances ?? 0}</td>
                    <td className="px-4 py-3 text-xs text-ink-faint">{fmtDateTime(def.updatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Link className="btn-secondary px-2.5 py-1 text-xs" to={`/workflow/definitions/${def.id}`}>
                          <GitBranch size={13} />
                          Editor Visual
                        </Link>
                        {def.publishedVersionId && hasPermission('workflow.instances.start') ? (
                          <button
                            type="button"
                            className="btn-primary px-2.5 py-1 text-xs"
                            onClick={() => {
                              setActionError(null);
                              setStartDef(def);
                            }}
                          >
                            <Play size={13} />
                            Iniciar
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <Pagination meta={q.data?.meta} onPage={setPage} />

      <FormModal
        open={createOpen}
        title="Novo Processo BPM"
        idPrefix="wf-def"
        submitLabel="Criar e Abrir Editor"
        pending={createMut.isPending}
        error={actionError}
        onClose={() => setCreateOpen(false)}
        fields={[
          { name: 'code', label: 'Código', required: true, placeholder: 'PROC-APROV-NOVO' },
          { name: 'name', label: 'Nome do processo', required: true },
          { name: 'category', label: 'Categoria', placeholder: 'COMPRAS / RH / FINANCEIRO' },
          {
            name: 'businessModule',
            label: 'Módulo proprietário',
            type: 'select',
            options: [
              { value: 'PURCHASING', label: 'Compras' },
              { value: 'FINANCE', label: 'Financeiro' },
              { value: 'HR', label: 'Recursos Humanos' },
              { value: 'CONTRACTS', label: 'Contratos' },
              { value: 'PROJECTS', label: 'Projetos' },
            ],
          },
          { name: 'defaultSlaMinutes', label: 'SLA Padrão (minutos)', type: 'number', defaultValue: '1440', min: 1 },
          { name: 'escalationRoleCode', label: 'Papel para escalonamento', defaultValue: 'org_admin' },
          { name: 'description', label: 'Descrição', type: 'textarea', full: true },
        ]}
        onSubmit={(v) => {
          createMut.mutate({
            code: v.code,
            name: v.name,
            category: v.category || undefined,
            businessModule: v.businessModule || undefined,
            defaultSlaMinutes: v.defaultSlaMinutes ? Number(v.defaultSlaMinutes) : 1440,
            escalationRoleCode: v.escalationRoleCode || 'org_admin',
            description: v.description || undefined,
          });
        }}
      />

      <FormModal
        open={Boolean(startDef)}
        title={startDef ? `Iniciar Instância: ${startDef.name}` : 'Iniciar Instância'}
        idPrefix="wf-start"
        submitLabel="Iniciar Execução"
        pending={startMut.isPending}
        error={actionError}
        onClose={() => setStartDef(null)}
        fields={[
          { name: 'businessModule', label: 'Módulo de negócio', defaultValue: startDef?.businessModule || '' },
          { name: 'businessEntityType', label: 'Tipo de entidade (opcional)', placeholder: 'purchase_order' },
          { name: 'businessEntityId', label: 'ID da entidade (UUID opcional)', full: true },
          {
            name: 'contextJson',
            label: 'Contexto inicial (JSON)',
            type: 'textarea',
            full: true,
            defaultValue: '{"amount": 1500, "priority": "HIGH"}',
          },
        ]}
        onSubmit={(v) => {
          if (!startDef) return;
          let parsedContext: Record<string, unknown> = {};
          if (v.contextJson?.trim()) {
            try {
              parsedContext = JSON.parse(v.contextJson);
            } catch {
              setActionError('JSON de contexto inválido.');
              return;
            }
          }
          startMut.mutate({
            definitionId: startDef.id,
            businessModule: v.businessModule || undefined,
            businessEntityType: v.businessEntityType || undefined,
            businessEntityId: v.businessEntityId?.trim() || undefined,
            context: parsedContext,
          });
        }}
      />
    </div>
  );
}
