import { WorkflowNodeType } from '@prisma/client';
import { ConditionInput, validateConditionExpression } from './workflow-expression';

export interface GraphNodeInput {
  nodeKey: string;
  nodeType: WorkflowNodeType;
  label: string;
  posX?: number;
  posY?: number;
  configJson?: Record<string, unknown>;
}

export interface GraphTransitionInput {
  edgeKey: string;
  fromNodeKey: string;
  toNodeKey: string;
  label?: string | null;
  conditionExpr?: ConditionInput;
  isDefault?: boolean;
  priority?: number;
}

export interface WorkflowValidationError {
  code: string;
  message: string;
  nodeKey?: string;
  edgeKey?: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: WorkflowValidationError[];
}

export const ALLOWED_WORKFLOW_SERVICE_ACTIONS = new Set([
  'purchasing.approve_order',
  'purchasing.cancel_order',
  'hr.approve_leave',
  'hr.reject_leave',
  'contracts.approve_contract',
  'contracts.activate_contract',
  'contracts.approve_amendment',
  'contracts.reject_amendment',
  'projects.approve_change_request',
  'projects.reject_change_request',
  'projects.approve_project',
  'finance.reverse_settlement',
  'finance.recognize_payable_receipt',
  'finance.recognize_receivable_shipment',
]);

export function validateWorkflowGraph(
  nodes: GraphNodeInput[],
  transitions: GraphTransitionInput[],
): WorkflowValidationResult {
  const errors: WorkflowValidationError[] = [];

  if (!nodes || nodes.length === 0) {
    errors.push({ code: 'EMPTY_GRAPH', message: 'O fluxo deve conter ao menos os nós START e END' });
    return { valid: false, errors };
  }

  const nodeMap = new Map<string, GraphNodeInput>();
  for (const n of nodes) {
    if (!n.nodeKey || !n.nodeKey.trim()) {
      errors.push({ code: 'INVALID_NODE_KEY', message: 'Todos os nós devem possuir um nodeKey válido' });
      continue;
    }
    if (nodeMap.has(n.nodeKey)) {
      errors.push({
        code: 'DUPLICATE_NODE_KEY',
        message: `Chave de nó duplicada: ${n.nodeKey}`,
        nodeKey: n.nodeKey,
      });
      continue;
    }
    nodeMap.set(n.nodeKey, n);
  }

  const edgeKeys = new Set<string>();
  const outgoing = new Map<string, GraphTransitionInput[]>();
  const incoming = new Map<string, GraphTransitionInput[]>();
  for (const k of nodeMap.keys()) {
    outgoing.set(k, []);
    incoming.set(k, []);
  }

  for (const e of transitions || []) {
    if (!e.edgeKey || !e.edgeKey.trim()) {
      errors.push({ code: 'INVALID_EDGE_KEY', message: 'Todas as transições devem possuir edgeKey válido' });
      continue;
    }
    if (edgeKeys.has(e.edgeKey)) {
      errors.push({
        code: 'DUPLICATE_EDGE_KEY',
        message: `Chave de transição duplicada: ${e.edgeKey}`,
        edgeKey: e.edgeKey,
      });
      continue;
    }
    edgeKeys.add(e.edgeKey);

    if (!nodeMap.has(e.fromNodeKey)) {
      errors.push({
        code: 'MISSING_SOURCE_NODE',
        message: `Transição ${e.edgeKey} referencia nó de origem inexistente (${e.fromNodeKey})`,
        edgeKey: e.edgeKey,
      });
      continue;
    }
    if (!nodeMap.has(e.toNodeKey)) {
      errors.push({
        code: 'MISSING_TARGET_NODE',
        message: `Transição ${e.edgeKey} referencia nó de destino inexistente (${e.toNodeKey})`,
        edgeKey: e.edgeKey,
      });
      continue;
    }
    if (e.fromNodeKey === e.toNodeKey) {
      errors.push({
        code: 'SELF_LOOP',
        message: `Auto-conexão não permitida no nó ${e.fromNodeKey}`,
        nodeKey: e.fromNodeKey,
        edgeKey: e.edgeKey,
      });
    }

    if (e.conditionExpr !== undefined && e.conditionExpr !== null && e.conditionExpr !== '') {
      const exprRes = validateConditionExpression(e.conditionExpr);
      if (!exprRes.valid) {
        errors.push({
          code: 'INVALID_CONDITION_EXPRESSION',
          message: `Expressão inválida na transição ${e.edgeKey}: ${exprRes.error}`,
          edgeKey: e.edgeKey,
        });
      }
    }

    outgoing.get(e.fromNodeKey)!.push(e);
    incoming.get(e.toNodeKey)!.push(e);
  }

  const starts = nodes.filter((n) => n.nodeType === 'START');
  const ends = nodes.filter((n) => n.nodeType === 'END');

  if (starts.length !== 1) {
    errors.push({
      code: 'INVALID_START_COUNT',
      message: `O fluxo deve possuir exatamente 1 nó START (encontrados: ${starts.length})`,
    });
  }
  if (ends.length < 1) {
    errors.push({
      code: 'MISSING_END_NODE',
      message: 'O fluxo deve possuir pelo menos 1 nó END',
    });
  }

  for (const n of nodes) {
    const out = outgoing.get(n.nodeKey) ?? [];
    const inc = incoming.get(n.nodeKey) ?? [];
    const cfg = n.configJson ?? {};

    if (n.nodeType === 'START') {
      if (inc.length > 0) {
        errors.push({
          code: 'START_HAS_INCOMING',
          message: `O nó START (${n.nodeKey}) não pode receber transições de entrada`,
          nodeKey: n.nodeKey,
        });
      }
      if (out.length === 0) {
        errors.push({
          code: 'START_WITHOUT_OUTGOING',
          message: `O nó START (${n.nodeKey}) deve possuir pelo menos 1 saída`,
          nodeKey: n.nodeKey,
        });
      }
    } else if (n.nodeType === 'END') {
      if (inc.length === 0) {
        errors.push({
          code: 'END_WITHOUT_INCOMING',
          message: `O nó END (${n.nodeKey}) deve possuir pelo menos 1 entrada`,
          nodeKey: n.nodeKey,
        });
      }
      if (out.length > 0) {
        errors.push({
          code: 'END_HAS_OUTGOING',
          message: `O nó END (${n.nodeKey}) não pode possuir saídas`,
          nodeKey: n.nodeKey,
        });
      }
    } else {
      if (inc.length === 0 || out.length === 0) {
        errors.push({
          code: 'DISCONNECTED_NODE',
          message: `O nó ${n.label || n.nodeKey} precisa ter entrada e saída conectadas`,
          nodeKey: n.nodeKey,
        });
      }
    }

    if (n.nodeType === 'USER_TASK' || n.nodeType === 'APPROVAL') {
      const hasAssignee =
        Boolean(cfg.assigneeUserId) ||
        Boolean(cfg.assigneeRoleCode) ||
        cfg.assigneeType === 'INITIATOR';
      if (!hasAssignee) {
        errors.push({
          code: 'MISSING_TASK_ASSIGNEE',
          message: `Tarefa/Aprovação ${n.label || n.nodeKey} requer responsável (usuário, papel ou iniciador)`,
          nodeKey: n.nodeKey,
        });
      }
    }

    if (n.nodeType === 'EXCLUSIVE_GATEWAY') {
      if (out.length < 2) {
        errors.push({
          code: 'EXCLUSIVE_GATEWAY_OUTGOING',
          message: `Gateway exclusivo ${n.label || n.nodeKey} exige pelo menos 2 saídas`,
          nodeKey: n.nodeKey,
        });
      }
      const defaults = out.filter((e) => e.isDefault);
      if (defaults.length > 1) {
        errors.push({
          code: 'MULTIPLE_DEFAULT_EDGES',
          message: `Gateway exclusivo ${n.label || n.nodeKey} pode ter no máximo 1 saída padrão`,
          nodeKey: n.nodeKey,
        });
      }
      for (const e of out) {
        const hasCond =
          e.conditionExpr !== undefined &&
          e.conditionExpr !== null &&
          (typeof e.conditionExpr !== 'string' || e.conditionExpr.trim().length > 0);
        if (!e.isDefault && !hasCond) {
          errors.push({
            code: 'GATEWAY_EDGE_MISSING_CONDITION',
            message: `Saída ${e.edgeKey} do gateway exclusivo ${n.nodeKey} precisa de condição ou ser marcada como padrão`,
            nodeKey: n.nodeKey,
            edgeKey: e.edgeKey,
          });
        }
      }
    }

    if (n.nodeType === 'PARALLEL_GATEWAY') {
      if (inc.length < 2 && out.length < 2) {
        errors.push({
          code: 'PARALLEL_GATEWAY_CARDINALITY',
          message: `Gateway paralelo ${n.label || n.nodeKey} exige >=2 saídas (fork) ou >=2 entradas (join)`,
          nodeKey: n.nodeKey,
        });
      }
    }

    if (n.nodeType === 'TIMER') {
      const delayMinutes = Number(cfg.delayMinutes ?? 0);
      const delaySeconds = Number(cfg.delaySeconds ?? 0);
      const fireAt = typeof cfg.fireAt === 'string' && cfg.fireAt.trim().length > 0;
      if (!fireAt && delayMinutes <= 0 && delaySeconds <= 0) {
        errors.push({
          code: 'INVALID_TIMER_CONFIG',
          message: `Timer ${n.label || n.nodeKey} requer atraso (>0) ou data absoluta fireAt`,
          nodeKey: n.nodeKey,
        });
      }
    }

    if (n.nodeType === 'SERVICE_TASK') {
      const actionKey = typeof cfg.actionKey === 'string' ? cfg.actionKey : '';
      if (!ALLOWED_WORKFLOW_SERVICE_ACTIONS.has(actionKey)) {
        errors.push({
          code: 'INVALID_SERVICE_ACTION',
          message: `Service Task ${n.label || n.nodeKey} referencia ação não registrada: "${actionKey}"`,
          nodeKey: n.nodeKey,
        });
      }
    }

    if (n.nodeType === 'NOTIFICATION') {
      const hasRecipient =
        Boolean(cfg.recipientUserId) ||
        Boolean(cfg.recipientRoleCode) ||
        cfg.recipientType === 'INITIATOR';
      if (!hasRecipient) {
        errors.push({
          code: 'MISSING_NOTIFICATION_RECIPIENT',
          message: `Notificação ${n.label || n.nodeKey} exige destinatário configurado`,
          nodeKey: n.nodeKey,
        });
      }
    }
  }

  // Reachability from START
  if (starts.length === 1) {
    const startKey = starts[0].nodeKey;
    const reachableFromStart = new Set<string>();
    const queue = [startKey];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (reachableFromStart.has(cur)) continue;
      reachableFromStart.add(cur);
      for (const e of outgoing.get(cur) ?? []) {
        if (!reachableFromStart.has(e.toNodeKey)) queue.push(e.toNodeKey);
      }
    }
    for (const n of nodes) {
      if (!reachableFromStart.has(n.nodeKey)) {
        errors.push({
          code: 'UNREACHABLE_NODE',
          message: `Nó ${n.label || n.nodeKey} não é alcançável a partir do início`,
          nodeKey: n.nodeKey,
        });
      }
    }

    // Reverse reachability to END (detect impossible-to-finish dead ends/traps)
    const canReachEnd = new Set<string>();
    const revQueue = ends.map((e) => e.nodeKey);
    while (revQueue.length > 0) {
      const cur = revQueue.shift()!;
      if (canReachEnd.has(cur)) continue;
      canReachEnd.add(cur);
      for (const e of incoming.get(cur) ?? []) {
        if (!canReachEnd.has(e.fromNodeKey)) revQueue.push(e.fromNodeKey);
      }
    }
    for (const n of nodes) {
      if (reachableFromStart.has(n.nodeKey) && !canReachEnd.has(n.nodeKey)) {
        errors.push({
          code: 'CANNOT_REACH_END',
          message: `Nó ${n.label || n.nodeKey} não possui caminho até nenhum nó END`,
          nodeKey: n.nodeKey,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
