import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { FormModal } from '../../components/module-ui';
import { WorkflowVisualEditor } from './WorkflowVisualEditor';
import { WorkflowStatusPill } from './workflow-ui';
import type {
  WorkflowDefinitionItem,
  WorkflowNodeItem,
  WorkflowServiceAction,
  WorkflowTransitionItem,
} from './workflow-types';

export function WorkflowDefinitionEditorPage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [loadedVersionId, setLoadedVersionId] = useState<string>('');
  const [nodes, setNodes] = useState<WorkflowNodeItem[]>([]);
  const [transitions, setTransitions] = useState<WorkflowTransitionItem[]>([]);
  const [preventSelfApproval, setPreventSelfApproval] = useState(true);
  const [defaultSlaMinutes, setDefaultSlaMinutes] = useState(1440);
  const [escalationRoleCode, setEscalationRoleCode] = useState('org_admin');
  const [validationErrors, setValidationErrors] = useState<
    Array<{ code: string; message: string; nodeKey?: string; edgeKey?: string }>
  >([]);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);

  const defQuery = useQuery({
    queryKey: ['workflow-definition', id],
    queryFn: () => api<WorkflowDefinitionItem>(`/workflows/definitions/${id}`),
    enabled: Boolean(id),
  });

  const catalogQuery = useQuery({
    queryKey: ['workflow-service-catalog'],
    queryFn: () => api<WorkflowServiceAction[]>('/workflows/integrations/catalog'),
  });

  const def = defQuery.data;
  const activeVersion =
    def?.versions.find((v) => v.id === selectedVersionId) ||
    def?.versions.find((v) => v.status === 'DRAFT') ||
    def?.versions[0];

  useEffect(() => {
    if (!activeVersion || activeVersion.id === loadedVersionId) return;
    setLoadedVersionId(activeVersion.id);
    setSelectedVersionId(activeVersion.id);
    setNodes(
      (activeVersion.nodes || []).map((n) => ({
        id: n.id,
        nodeKey: n.nodeKey,
        nodeType: n.nodeType,
        label: n.label,
        posX: n.posX,
        posY: n.posY,
        configJson: n.configJson || {},
      })),
    );
    setTransitions(
      (activeVersion.transitions || []).map((t) => ({
        id: t.id,
        edgeKey: t.edgeKey,
        fromNodeKey: t.fromNode.nodeKey,
        toNodeKey: t.toNode.nodeKey,
        label: t.label,
        conditionExpr: t.conditionExpr,
        isDefault: t.isDefault,
        priority: t.priority,
      })),
    );
    setPreventSelfApproval(activeVersion.preventSelfApproval);
    setDefaultSlaMinutes(activeVersion.defaultSlaMinutes ?? 1440);
    setEscalationRoleCode(activeVersion.escalationRoleCode || 'org_admin');
    setValidationErrors([]);
  }, [activeVersion, loadedVersionId]);

  const saveDraftMut = useMutation({
    mutationFn: async () => {
      if (!activeVersion) throw new Error('Versão não selecionada');
      return api(`/workflows/definitions/${id}/versions/${activeVersion.id}`, {
        method: 'PUT',
        body: {
          preventSelfApproval,
          defaultSlaMinutes,
          escalationRoleCode,
          nodes: nodes.map((n) => ({
            nodeKey: n.nodeKey,
            nodeType: n.nodeType,
            label: n.label,
            posX: n.posX,
            posY: n.posY,
            configJson: n.configJson,
          })),
          transitions: transitions.map((t) => ({
            edgeKey: t.edgeKey,
            fromNodeKey: t.fromNodeKey,
            toNodeKey: t.toNodeKey,
            label: t.label || undefined,
            conditionExpr: t.conditionExpr ?? undefined,
            isDefault: Boolean(t.isDefault),
            priority: t.priority ?? 0,
          })),
        },
      });
    },
    onSuccess: () => {
      setBannerMsg(null);
      setSuccessMsg('Rascunho salvo com sucesso.');
      void qc.invalidateQueries({ queryKey: ['workflow-definition', id] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setBannerMsg(queryErrorMessage(e));
    },
  });

  const validateMut = useMutation({
    mutationFn: async () => {
      if (!activeVersion) throw new Error('Versão não selecionada');
      if (activeVersion.status === 'DRAFT') {
        await saveDraftMut.mutateAsync();
      }
      return api<{ valid: boolean; errors: Array<{ code: string; message: string; nodeKey?: string; edgeKey?: string }> }>(
        `/workflows/definitions/${id}/versions/${activeVersion.id}/validate`,
        { method: 'POST' },
      );
    },
    onSuccess: (res) => {
      setValidationErrors(res.errors || []);
      setBannerMsg(null);
      setSuccessMsg(res.valid ? 'Fluxo validado com sucesso! Pronto para publicar.' : null);
    },
    onError: (e) => setBannerMsg(queryErrorMessage(e)),
  });

  const publishMut = useMutation({
    mutationFn: async () => {
      if (!activeVersion) throw new Error('Versão não selecionada');
      if (activeVersion.status === 'DRAFT') {
        await saveDraftMut.mutateAsync();
      }
      return api(`/workflows/definitions/${id}/versions/${activeVersion.id}/publish`, { method: 'POST' });
    },
    onSuccess: () => {
      setValidationErrors([]);
      setBannerMsg(null);
      setSuccessMsg('Versão publicada e ativada!');
      void qc.invalidateQueries({ queryKey: ['workflow-definition', id] });
      void qc.invalidateQueries({ queryKey: ['workflow-definitions'] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      if (e instanceof ApiError && e.body && typeof e.body === 'object' && 'validationErrors' in e.body) {
        const errs = (e.body as { validationErrors?: typeof validationErrors }).validationErrors;
        if (Array.isArray(errs)) setValidationErrors(errs);
      }
      setBannerMsg(queryErrorMessage(e));
    },
  });

  const cloneMut = useMutation({
    mutationFn: () =>
      api<{ id: string }>(`/workflows/definitions/${id}/versions`, {
        method: 'POST',
        body: { sourceVersionId: activeVersion?.id },
      }),
    onSuccess: (ver) => {
      setBannerMsg(null);
      setSuccessMsg('Nova versão em rascunho criada.');
      setSelectedVersionId(ver.id);
      void qc.invalidateQueries({ queryKey: ['workflow-definition', id] });
    },
    onError: (e) => setBannerMsg(queryErrorMessage(e)),
  });

  const startMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: string }>('/workflows/instances', { method: 'POST', body }),
    onSuccess: (inst) => {
      setStartOpen(false);
      navigate(`/workflow/instances/${inst.id}`);
    },
    onError: (e) => setBannerMsg(queryErrorMessage(e)),
  });

  if (defQuery.isLoading) return <LoadingBlock />;
  if (defQuery.isError || !def) {
    return <EmptyState title="Processo não encontrado" hint={defQuery.isError ? queryErrorMessage(defQuery.error) : undefined} />;
  }

  const readOnly = activeVersion?.status !== 'DRAFT';

  return (
    <div>
      <PageHeader
        eyebrow={`${def.code} · ${def.category || 'GERAL'}`}
        title={def.name}
        description={def.description || 'Editor visual e gerenciamento de versões imutáveis do processo.'}
        actions={
          <>
            <Link className="btn-secondary" to="/workflow/catalog">
              <ArrowLeft size={15} />
              Catálogo
            </Link>
            <div className="w-[13rem]">
              <Select
                size="sm"
                ariaLabel="Versão"
                value={activeVersion?.id || ''}
                onChange={setSelectedVersionId}
                options={def.versions.map((v) => ({
                  value: v.id,
                  label: `v${v.version} (${v.status})`,
                }))}
              />
            </div>
            {activeVersion ? <WorkflowStatusPill status={activeVersion.status} /> : null}
            {def.publishedVersionId && hasPermission('workflow.instances.start') ? (
              <button type="button" className="btn-primary" onClick={() => setStartOpen(true)}>
                <Play size={15} />
                Iniciar Instância
              </button>
            ) : null}
          </>
        }
      />

      <ErrorBanner message={bannerMsg} />
      {successMsg ? (
        <div className="mb-4 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          {successMsg}
        </div>
      ) : null}

      <WorkflowVisualEditor
        nodes={nodes}
        transitions={transitions}
        readOnly={readOnly}
        preventSelfApproval={preventSelfApproval}
        defaultSlaMinutes={defaultSlaMinutes}
        escalationRoleCode={escalationRoleCode}
        serviceActions={catalogQuery.data || []}
        validationErrors={validationErrors}
        saving={saveDraftMut.isPending}
        publishing={publishMut.isPending}
        onChangeNodes={setNodes}
        onChangeTransitions={setTransitions}
        onChangePolicy={(patch) => {
          if (patch.preventSelfApproval !== undefined) setPreventSelfApproval(patch.preventSelfApproval);
          if (patch.defaultSlaMinutes !== undefined) setDefaultSlaMinutes(patch.defaultSlaMinutes);
          if (patch.escalationRoleCode !== undefined) setEscalationRoleCode(patch.escalationRoleCode);
        }}
        onValidate={() => validateMut.mutate()}
        onSaveDraft={() => saveDraftMut.mutate()}
        onPublish={() => publishMut.mutate()}
        onCloneVersion={() => cloneMut.mutate()}
      />

      <FormModal
        open={startOpen}
        title={`Iniciar Instância: ${def.name}`}
        idPrefix="wf-ed-start"
        submitLabel="Iniciar Execução"
        pending={startMut.isPending}
        error={bannerMsg}
        onClose={() => setStartOpen(false)}
        fields={[
          { name: 'businessModule', label: 'Módulo', defaultValue: def.businessModule || '' },
          { name: 'businessEntityType', label: 'Tipo da entidade' },
          { name: 'businessEntityId', label: 'ID da entidade (UUID opcional)', full: true },
          { name: 'contextJson', label: 'Contexto inicial (JSON)', type: 'textarea', full: true, defaultValue: '{"amount": 1200}' },
        ]}
        onSubmit={(v) => {
          let ctxJson: Record<string, unknown> = {};
          if (v.contextJson?.trim()) {
            try {
              ctxJson = JSON.parse(v.contextJson);
            } catch {
              setBannerMsg('JSON de contexto inválido.');
              return;
            }
          }
          startMut.mutate({
            definitionId: def.id,
            businessModule: v.businessModule || undefined,
            businessEntityType: v.businessEntityType || undefined,
            businessEntityId: v.businessEntityId?.trim() || undefined,
            context: ctxJson,
          });
        }}
      />
    </div>
  );
}
