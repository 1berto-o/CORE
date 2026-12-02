import { useRef, useState } from 'react';
import {
  CheckCircle2,
  GitFork,
  Link2,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import clsx from 'clsx';
import { Select } from '../../components/Select';
import type {
  WorkflowNodeItem,
  WorkflowNodeType,
  WorkflowServiceAction,
  WorkflowTransitionItem,
} from './workflow-types';
import { NODE_TYPE_META, NodeBadge } from './workflow-ui';

interface ValidationErrorItem {
  code: string;
  message: string;
  nodeKey?: string;
  edgeKey?: string;
}

const NODE_PALETTE: WorkflowNodeType[] = [
  'START',
  'USER_TASK',
  'APPROVAL',
  'EXCLUSIVE_GATEWAY',
  'PARALLEL_GATEWAY',
  'TIMER',
  'SERVICE_TASK',
  'NOTIFICATION',
  'END',
];

const NODE_W = 168;
const NODE_H = 62;

export function WorkflowVisualEditor({
  nodes,
  transitions,
  readOnly,
  preventSelfApproval,
  defaultSlaMinutes,
  escalationRoleCode,
  serviceActions,
  validationErrors,
  saving,
  publishing,
  onChangeNodes,
  onChangeTransitions,
  onChangePolicy,
  onValidate,
  onSaveDraft,
  onPublish,
  onCloneVersion,
}: {
  nodes: WorkflowNodeItem[];
  transitions: WorkflowTransitionItem[];
  readOnly: boolean;
  preventSelfApproval: boolean;
  defaultSlaMinutes: number;
  escalationRoleCode: string;
  serviceActions: WorkflowServiceAction[];
  validationErrors: ValidationErrorItem[];
  saving?: boolean;
  publishing?: boolean;
  onChangeNodes: (nodes: WorkflowNodeItem[]) => void;
  onChangeTransitions: (transitions: WorkflowTransitionItem[]) => void;
  onChangePolicy: (patch: {
    preventSelfApproval?: boolean;
    defaultSlaMinutes?: number;
    escalationRoleCode?: string;
  }) => void;
  onValidate: () => void;
  onSaveDraft: () => void;
  onPublish: () => void;
  onCloneVersion: () => void;
}) {
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(nodes[0]?.nodeKey ?? null);
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const dragRef = useRef<{
    nodeKey: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const selectedNode = nodes.find((n) => n.nodeKey === selectedNodeKey) || null;
  const selectedEdge = transitions.find((t) => t.edgeKey === selectedEdgeKey) || null;
  const nodeErrorKeys = new Set(validationErrors.map((e) => e.nodeKey).filter(Boolean));
  const edgeErrorKeys = new Set(validationErrors.map((e) => e.edgeKey).filter(Boolean));

  const addNode = (nodeType: WorkflowNodeType) => {
    if (readOnly) return;
    const idx = nodes.length + 1;
    const key = `${nodeType.toLowerCase()}_${idx}`;
    const maxX = nodes.reduce((m, n) => Math.max(m, n.posX), 60);
    const defaultCfg: Record<string, unknown> =
      nodeType === 'USER_TASK' || nodeType === 'APPROVAL'
        ? { assigneeRoleCode: 'org_admin', slaMinutes: defaultSlaMinutes || 1440, priority: 'MEDIUM' }
        : nodeType === 'TIMER'
          ? { delayMinutes: 5 }
          : nodeType === 'SERVICE_TASK'
            ? { actionKey: serviceActions[0]?.actionKey || 'purchasing.approve_order' }
            : nodeType === 'NOTIFICATION'
              ? { recipientType: 'INITIATOR', title: 'Aviso de processo', message: 'Etapa atingida.' }
              : {};

    const next: WorkflowNodeItem = {
      nodeKey: key,
      nodeType,
      label: NODE_TYPE_META[nodeType].label,
      posX: Math.min(1000, maxX + 180),
      posY: 160,
      configJson: defaultCfg,
    };
    onChangeNodes([...nodes, next]);
    setSelectedNodeKey(key);
    setSelectedEdgeKey(null);
  };

  const updateNode = (nodeKey: string, patch: Partial<WorkflowNodeItem>) => {
    if (readOnly) return;
    onChangeNodes(nodes.map((n) => (n.nodeKey === nodeKey ? { ...n, ...patch } : n)));
  };

  const removeNode = (nodeKey: string) => {
    if (readOnly) return;
    onChangeNodes(nodes.filter((n) => n.nodeKey !== nodeKey));
    onChangeTransitions(transitions.filter((t) => t.fromNodeKey !== nodeKey && t.toNodeKey !== nodeKey));
    if (selectedNodeKey === nodeKey) setSelectedNodeKey(null);
  };

  const createEdge = (fromKey: string, toKey: string) => {
    if (readOnly || fromKey === toKey) return;
    const edgeKey = `edge_${Date.now().toString(36)}_${transitions.length + 1}`;
    const newEdge: WorkflowTransitionItem = {
      edgeKey,
      fromNodeKey: fromKey,
      toNodeKey: toKey,
      label: 'Próximo',
      isDefault: false,
      priority: transitions.length,
    };
    onChangeTransitions([...transitions, newEdge]);
    setSelectedEdgeKey(edgeKey);
    setSelectedNodeKey(null);
    setConnectFrom(null);
  };

  const updateEdge = (edgeKey: string, patch: Partial<WorkflowTransitionItem>) => {
    if (readOnly) return;
    onChangeTransitions(transitions.map((t) => (t.edgeKey === edgeKey ? { ...t, ...patch } : t)));
  };

  const removeEdge = (edgeKey: string) => {
    if (readOnly) return;
    onChangeTransitions(transitions.filter((t) => t.edgeKey !== edgeKey));
    if (selectedEdgeKey === edgeKey) setSelectedEdgeKey(null);
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: WorkflowNodeItem) => {
    if (connectFrom) {
      if (connectFrom !== node.nodeKey) {
        createEdge(connectFrom, node.nodeKey);
      } else {
        setConnectFrom(null);
      }
      return;
    }
    setSelectedNodeKey(node.nodeKey);
    setSelectedEdgeKey(null);
    if (readOnly) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      nodeKey: node.nodeKey,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.posX,
      origY: node.posY,
    };
  };

  const handleNodePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || readOnly) return;
    const nx = Math.max(16, Math.round(d.origX + (e.clientX - d.startX)));
    const ny = Math.max(16, Math.round(d.origY + (e.clientY - d.startY)));
    onChangeNodes(nodes.map((n) => (n.nodeKey === d.nodeKey ? { ...n, posX: nx, posY: ny } : n)));
  };

  const handleNodePointerUp = () => {
    dragRef.current = null;
  };

  const canvasWidth = Math.max(1240, ...nodes.map((n) => n.posX + NODE_W + 80));
  const canvasHeight = Math.max(460, ...nodes.map((n) => n.posY + NODE_H + 80));

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="card-panel flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {NODE_PALETTE.map((nt) => (
            <button
              key={nt}
              type="button"
              disabled={readOnly}
              onClick={() => addNode(nt)}
              className="btn-secondary px-2.5 py-1.5 text-xs disabled:opacity-45"
              title={`Adicionar nó ${NODE_TYPE_META[nt].label}`}
            >
              <Plus size={13} />
              {NODE_TYPE_META[nt].label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly ? (
            <button
              type="button"
              onClick={() => setConnectFrom((prev) => (prev ? null : selectedNodeKey))}
              className={clsx('btn-secondary px-3 py-1.5 text-xs', connectFrom && 'border-accent text-accent-strong')}
              title="Selecione um nó e clique em outro para conectar"
            >
              <Link2 size={14} />
              {connectFrom ? `Conectando de ${connectFrom}... (clique destino)` : 'Conectar nós'}
            </button>
          ) : null}

          <button type="button" onClick={onValidate} className="btn-secondary px-3 py-1.5 text-xs">
            <CheckCircle2 size={14} />
            Validar Fluxo
          </button>

          {readOnly ? (
            <button type="button" onClick={onCloneVersion} className="btn-primary px-3 py-1.5 text-xs">
              <GitFork size={14} />
              Nova Versão Rascunho
            </button>
          ) : (
            <>
              <button type="button" disabled={saving} onClick={onSaveDraft} className="btn-secondary px-3 py-1.5 text-xs">
                <Save size={14} />
                {saving ? 'Salvando...' : 'Salvar Rascunho'}
              </button>
              <button type="button" disabled={publishing} onClick={onPublish} className="btn-primary px-3 py-1.5 text-xs">
                <Send size={14} />
                {publishing ? 'Publicando...' : 'Publicar Versão'}
              </button>
            </>
          )}
        </div>
      </div>

      {readOnly ? (
        <div className="rounded-lg border border-warn/35 bg-warn/10 px-4 py-2.5 text-xs text-warn">
          Versão publicada/arquivada é imutável. Para alterar o desenho do processo, crie uma nova versão em rascunho.
        </div>
      ) : null}

      {validationErrors.length > 0 ? (
        <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
          <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
            <ShieldAlert size={14} />
            Erros de validação do fluxo ({validationErrors.length})
          </div>
          <ul className="list-disc space-y-1 pl-4">
            {validationErrors.map((err, i) => (
              <li key={`${err.code}-${i}`}>
                {err.nodeKey ? `[${err.nodeKey}] ` : err.edgeKey ? `[${err.edgeKey}] ` : ''}
                {err.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Main Editor Grid */}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        {/* Interactive Canvas */}
        <div className="card-panel relative overflow-auto p-2">
          <div
            className="relative rounded border border-line/60 bg-canvas"
            style={{
              width: canvasWidth,
              height: canvasHeight,
              backgroundImage: 'radial-gradient(rgba(148,163,184,0.18) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            <svg className="pointer-events-none absolute inset-0 h-full w-full" width={canvasWidth} height={canvasHeight}>
              <defs>
                <marker id="wf-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" fill="#64748b" />
                </marker>
                <marker id="wf-arrow-active" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" fill="#38bdf8" />
                </marker>
              </defs>
              {transitions.map((edge) => {
                const from = nodes.find((n) => n.nodeKey === edge.fromNodeKey);
                const to = nodes.find((n) => n.nodeKey === edge.toNodeKey);
                if (!from || !to) return null;
                const x1 = from.posX + NODE_W;
                const y1 = from.posY + NODE_H / 2;
                const x2 = to.posX;
                const y2 = to.posY + NODE_H / 2;
                const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                const selected = edge.edgeKey === selectedEdgeKey;
                const hasErr = edgeErrorKeys.has(edge.edgeKey);
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <g key={edge.edgeKey}>
                    <path
                      d={d}
                      fill="none"
                      stroke={hasErr ? '#f43f5e' : selected ? '#38bdf8' : '#64748b'}
                      strokeWidth={selected ? 2.5 : 1.75}
                      markerEnd={selected ? 'url(#wf-arrow-active)' : 'url(#wf-arrow)'}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeKey(edge.edgeKey);
                        setSelectedNodeKey(null);
                      }}
                    />
                    <g
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeKey(edge.edgeKey);
                        setSelectedNodeKey(null);
                      }}
                    >
                      <rect
                        x={mx - 44}
                        y={my - 11}
                        width={88}
                        height={20}
                        rx={4}
                        fill="var(--color-canvas-raised)"
                        stroke={selected ? 'var(--color-accent)' : 'var(--color-line-strong)'}
                      />
                      <text x={mx} y={my + 3} textAnchor="middle" fontSize={10} fill="var(--color-ink)">
                        {(edge.label || (edge.isDefault ? 'Padrão' : edge.edgeKey)).slice(0, 14)}
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>

            {nodes.map((node) => {
              const meta = NODE_TYPE_META[node.nodeType];
              const isSelected = node.nodeKey === selectedNodeKey;
              const hasErr = nodeErrorKeys.has(node.nodeKey);
              return (
                <div
                  key={node.nodeKey}
                  data-node-key={node.nodeKey}
                  onPointerDown={(e) => handleNodePointerDown(e, node)}
                  onPointerMove={handleNodePointerMove}
                  onPointerUp={handleNodePointerUp}
                  style={{ left: node.posX, top: node.posY, width: NODE_W, height: NODE_H }}
                  className={clsx(
                    'absolute select-none rounded-lg border p-2 shadow-sm transition',
                    readOnly ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
                    meta.bg,
                    hasErr
                      ? 'border-danger ring-2 ring-danger/40'
                      : isSelected
                        ? 'border-accent ring-2 ring-accent/40'
                        : connectFrom === node.nodeKey
                          ? 'border-accent border-dashed'
                          : meta.border,
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <NodeBadge type={node.nodeType} />
                    <span className="truncate text-[10px] text-ink-faint">{node.nodeKey}</span>
                  </div>
                  <div className="mt-1 truncate text-xs font-medium text-ink">{node.label}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Properties Inspector */}
        <div className="card-panel space-y-4 p-4">
          <div className="border-b border-line pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Política da Versão</h3>
            <div className="mt-2 space-y-2 text-xs">
              <label className="flex items-center gap-2 text-ink">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={preventSelfApproval}
                  onChange={(e) => onChangePolicy({ preventSelfApproval: e.target.checked })}
                />
                Proibir autoaprovação do iniciador
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label text-[11px]">SLA padrão (min)</label>
                  <input
                    className="input py-1 text-xs"
                    type="number"
                    min={1}
                    disabled={readOnly}
                    value={defaultSlaMinutes}
                    onChange={(e) => onChangePolicy({ defaultSlaMinutes: Number(e.target.value) || 60 })}
                  />
                </div>
                <div>
                  <label className="label text-[11px]">Papel escalonamento</label>
                  <input
                    className="input py-1 text-xs"
                    disabled={readOnly}
                    value={escalationRoleCode}
                    onChange={(e) => onChangePolicy({ escalationRoleCode: e.target.value })}
                  />
                </div>
              </div>
            </div>
          </div>

          {selectedNode ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <NodeBadge type={selectedNode.nodeType} />
                  <span className="font-semibold text-ink">Nó: {selectedNode.nodeKey}</span>
                </div>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => removeNode(selectedNode.nodeKey)}
                    className="btn-ghost px-2 py-1 text-danger"
                    title="Remover nó"
                  >
                    <Trash2 size={14} />
                  </button>
                ) : null}
              </div>

              <div>
                <label className="label text-[11px]">Rótulo</label>
                <input
                  className="input py-1.5 text-xs"
                  disabled={readOnly}
                  value={selectedNode.label}
                  onChange={(e) => updateNode(selectedNode.nodeKey, { label: e.target.value })}
                />
              </div>

              {(selectedNode.nodeType === 'USER_TASK' || selectedNode.nodeType === 'APPROVAL') ? (
                <>
                  <div>
                    <label className="label text-[11px]">Atribuição</label>
                    <Select
                      size="sm"
                      ariaLabel="Atribuição"
                      disabled={readOnly}
                      value={selectedNode.configJson.assigneeType === 'INITIATOR' ? 'INITIATOR' : 'ROLE'}
                      onChange={(val) => {
                        const cfg = { ...selectedNode.configJson };
                        if (val === 'INITIATOR') {
                          cfg.assigneeType = 'INITIATOR';
                          delete cfg.assigneeRoleCode;
                        } else {
                          delete cfg.assigneeType;
                          cfg.assigneeRoleCode = cfg.assigneeRoleCode || 'org_admin';
                        }
                        updateNode(selectedNode.nodeKey, { configJson: cfg });
                      }}
                      options={[
                        { value: 'ROLE', label: 'Papel / Grupo' },
                        { value: 'INITIATOR', label: 'Iniciador do processo' },
                      ]}
                    />
                  </div>
                  {selectedNode.configJson.assigneeType !== 'INITIATOR' ? (
                    <div>
                      <label className="label text-[11px]">Código do papel responsável</label>
                      <input
                        className="input py-1.5 text-xs"
                        disabled={readOnly}
                        value={String(selectedNode.configJson.assigneeRoleCode || '')}
                        onChange={(e) =>
                          updateNode(selectedNode.nodeKey, {
                            configJson: { ...selectedNode.configJson, assigneeRoleCode: e.target.value },
                          })
                        }
                      />
                    </div>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="label text-[11px]">SLA (min)</label>
                      <input
                        className="input py-1.5 text-xs"
                        type="number"
                        min={1}
                        disabled={readOnly}
                        value={Number(selectedNode.configJson.slaMinutes ?? defaultSlaMinutes)}
                        onChange={(e) =>
                          updateNode(selectedNode.nodeKey, {
                            configJson: { ...selectedNode.configJson, slaMinutes: Number(e.target.value) || 60 },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">Prioridade</label>
                      <Select
                        size="sm"
                        ariaLabel="Prioridade"
                        disabled={readOnly}
                        value={String(selectedNode.configJson.priority || 'MEDIUM')}
                        onChange={(val) =>
                          updateNode(selectedNode.nodeKey, {
                            configJson: { ...selectedNode.configJson, priority: val },
                          })
                        }
                        options={[
                          { value: 'LOW', label: 'Baixa' },
                          { value: 'MEDIUM', label: 'Média' },
                          { value: 'HIGH', label: 'Alta' },
                          { value: 'CRITICAL', label: 'Crítica' },
                        ]}
                      />
                    </div>
                  </div>
                </>
              ) : null}

              {selectedNode.nodeType === 'TIMER' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="label text-[11px]">Atraso (min)</label>
                    <input
                      className="input py-1.5 text-xs"
                      type="number"
                      min={0}
                      disabled={readOnly}
                      value={Number(selectedNode.configJson.delayMinutes ?? 0)}
                      onChange={(e) =>
                        updateNode(selectedNode.nodeKey, {
                          configJson: { ...selectedNode.configJson, delayMinutes: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="label text-[11px]">Atraso (seg)</label>
                    <input
                      className="input py-1.5 text-xs"
                      type="number"
                      min={0}
                      disabled={readOnly}
                      value={Number(selectedNode.configJson.delaySeconds ?? 0)}
                      onChange={(e) =>
                        updateNode(selectedNode.nodeKey, {
                          configJson: { ...selectedNode.configJson, delaySeconds: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                </div>
              ) : null}

              {selectedNode.nodeType === 'SERVICE_TASK' ? (
                <div>
                  <label className="label text-[11px]">Ação de integração permitida</label>
                  <Select
                    size="sm"
                    ariaLabel="Ação de integração permitida"
                    disabled={readOnly}
                    value={String(selectedNode.configJson.actionKey || '')}
                    onChange={(val) =>
                      updateNode(selectedNode.nodeKey, {
                        configJson: { ...selectedNode.configJson, actionKey: val },
                      })
                    }
                    options={[
                      { value: '', label: 'Selecione...' },
                      ...serviceActions.map((a) => ({ value: a.actionKey, label: `[${a.module}] ${a.label}` })),
                    ]}
                  />
                </div>
              ) : null}

              {selectedNode.nodeType === 'NOTIFICATION' ? (
                <>
                  <div>
                    <label className="label text-[11px]">Destinatário</label>
                    <Select
                      size="sm"
                      ariaLabel="Destinatário"
                      disabled={readOnly}
                      value={selectedNode.configJson.recipientType === 'INITIATOR' ? 'INITIATOR' : 'ROLE'}
                      onChange={(val) => {
                        const cfg = { ...selectedNode.configJson };
                        if (val === 'INITIATOR') {
                          cfg.recipientType = 'INITIATOR';
                          delete cfg.recipientRoleCode;
                        } else {
                          delete cfg.recipientType;
                          cfg.recipientRoleCode = cfg.recipientRoleCode || 'org_admin';
                        }
                        updateNode(selectedNode.nodeKey, { configJson: cfg });
                      }}
                      options={[
                        { value: 'INITIATOR', label: 'Iniciador do processo' },
                        { value: 'ROLE', label: 'Papel / Grupo' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="label text-[11px]">Título da notificação</label>
                    <input
                      className="input py-1.5 text-xs"
                      disabled={readOnly}
                      value={String(selectedNode.configJson.title || '')}
                      onChange={(e) =>
                        updateNode(selectedNode.nodeKey, {
                          configJson: { ...selectedNode.configJson, title: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="label text-[11px]">Mensagem</label>
                    <textarea
                      className="input min-h-[3.5rem] py-1.5 text-xs"
                      disabled={readOnly}
                      value={String(selectedNode.configJson.message || '')}
                      onChange={(e) =>
                        updateNode(selectedNode.nodeKey, {
                          configJson: { ...selectedNode.configJson, message: e.target.value },
                        })
                      }
                    />
                  </div>
                </>
              ) : null}
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink">
                  Transição {selectedEdge.fromNodeKey} → {selectedEdge.toNodeKey}
                </span>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => removeEdge(selectedEdge.edgeKey)}
                    className="btn-ghost px-2 py-1 text-danger"
                    title="Remover transição"
                  >
                    <Trash2 size={14} />
                  </button>
                ) : null}
              </div>

              <div>
                <label className="label text-[11px]">Rótulo da seta</label>
                <input
                  className="input py-1.5 text-xs"
                  disabled={readOnly}
                  value={selectedEdge.label || ''}
                  onChange={(e) => updateEdge(selectedEdge.edgeKey, { label: e.target.value })}
                />
              </div>

              <div>
                <label className="label text-[11px]">Condição declarativa (opcional)</label>
                <input
                  className="input py-1.5 font-mono text-xs"
                  disabled={readOnly}
                  placeholder="ex: approved == true && amount > 1000"
                  value={
                    typeof selectedEdge.conditionExpr === 'string'
                      ? selectedEdge.conditionExpr
                      : selectedEdge.conditionExpr
                        ? JSON.stringify(selectedEdge.conditionExpr)
                        : ''
                  }
                  onChange={(e) =>
                    updateEdge(selectedEdge.edgeKey, {
                      conditionExpr: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-ink">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(selectedEdge.isDefault)}
                    onChange={(e) => updateEdge(selectedEdge.edgeKey, { isDefault: e.target.checked })}
                  />
                  Caminho padrão (else)
                </label>
                <div className="w-20">
                  <label className="label text-[11px]">Ordem</label>
                  <input
                    className="input py-1 text-xs"
                    type="number"
                    disabled={readOnly}
                    value={selectedEdge.priority ?? 0}
                    onChange={(e) => updateEdge(selectedEdge.edgeKey, { priority: Number(e.target.value) || 0 })}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">
              Clique em um nó ou transição no diagrama para editar suas propriedades, condições, responsáveis e prazos.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
