export type WorkflowNodeType =
  | 'START'
  | 'END'
  | 'USER_TASK'
  | 'APPROVAL'
  | 'EXCLUSIVE_GATEWAY'
  | 'PARALLEL_GATEWAY'
  | 'TIMER'
  | 'SERVICE_TASK'
  | 'NOTIFICATION';

export interface WorkflowNodeItem {
  id?: string;
  nodeKey: string;
  nodeType: WorkflowNodeType;
  label: string;
  posX: number;
  posY: number;
  configJson: Record<string, unknown>;
}

export interface WorkflowTransitionItem {
  id?: string;
  edgeKey: string;
  fromNodeKey: string;
  toNodeKey: string;
  label?: string | null;
  conditionExpr?: unknown;
  isDefault?: boolean;
  priority?: number;
}

export interface WorkflowVersionItem {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  preventSelfApproval: boolean;
  defaultSlaMinutes?: number | null;
  escalationRoleCode?: string | null;
  publishedAt?: string | null;
  createdAt: string;
  nodes?: Array<{
    id: string;
    nodeKey: string;
    nodeType: WorkflowNodeType;
    label: string;
    posX: number;
    posY: number;
    configJson: Record<string, unknown>;
  }>;
  transitions?: Array<{
    id: string;
    edgeKey: string;
    label?: string | null;
    conditionExpr?: unknown;
    isDefault: boolean;
    priority: number;
    fromNode: { nodeKey: string };
    toNode: { nodeKey: string };
  }>;
}

export interface WorkflowDefinitionItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category?: string | null;
  businessModule?: string | null;
  latestVersion: number;
  publishedVersionId?: string | null;
  isActive: boolean;
  updatedAt: string;
  versions: WorkflowVersionItem[];
  _count?: { instances: number };
}

export interface WorkflowTaskItem {
  id: string;
  number: string;
  instanceId: string;
  nodeKey: string;
  taskType: WorkflowNodeType;
  title: string;
  description?: string | null;
  assigneeUserId?: string | null;
  assigneeRoleCode?: string | null;
  claimedByUserId?: string | null;
  priority: string;
  status: 'PENDING' | 'CLAIMED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';
  dueAt?: string | null;
  slaMinutes?: number | null;
  escalationAt?: string | null;
  escalatedAt?: string | null;
  outcome?: string | null;
  version: number;
  createdAt: string;
  completedAt?: string | null;
  instance: {
    id: string;
    number: string;
    status: string;
    initiatorUserId?: string | null;
    businessModule?: string | null;
    businessEntityType?: string | null;
    businessEntityId?: string | null;
    definition: { code: string; name: string };
    version?: { preventSelfApproval: boolean; version: number };
  };
  approval?: {
    id: string;
    decision: string;
    justification?: string | null;
    decidedAt: string;
    decidedByUserId: string;
  } | null;
  comments?: Array<{ id: string; authorUserId: string; body: string; createdAt: string }>;
  _count?: { comments: number };
}

export interface WorkflowInstanceItem {
  id: string;
  number: string;
  status: 'RUNNING' | 'WAITING' | 'COMPLETED' | 'CANCELLED' | 'FAILED' | 'SUSPENDED';
  businessModule?: string | null;
  businessEntityType?: string | null;
  businessEntityId?: string | null;
  initiatorUserId?: string | null;
  currentNodeKeys: string[];
  contextJson: Record<string, unknown>;
  startedAt: string;
  completedAt?: string | null;
  definition: { id?: string; code: string; name: string; category?: string | null; businessModule?: string | null };
  version: {
    version: number;
    nodes?: WorkflowVersionItem['nodes'];
    transitions?: WorkflowVersionItem['transitions'];
  };
  tokens?: Array<{ id: string; nodeKey: string; status: string; arrivedFromEdge?: string | null; createdAt: string; completedAt?: string | null }>;
  tasks?: WorkflowTaskItem[];
  approvals?: Array<{ id: string; taskId: string; decision: string; justification?: string | null; decidedAt: string; decidedByUserId: string }>;
  timers?: Array<{ id: string; nodeKey: string; status: string; fireAt: string; firedAt?: string | null; attempts: number; lastError?: string | null }>;
  logs?: Array<{ id: string; nodeKey?: string | null; taskId?: string | null; eventType: string; message: string; createdAt: string }>;
  errors?: Array<{ id: string; nodeKey?: string | null; errorCode: string; message: string; resolvedAt?: string | null; createdAt: string }>;
  _count?: { tasks: number; approvals: number; errors: number };
}

export interface WorkflowNotificationItem {
  id: string;
  instanceId?: string | null;
  taskId?: string | null;
  kind: string;
  title: string;
  message: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface WorkflowDashboardData {
  kpis: {
    totalInstances: number;
    inProgress: number;
    completed: number;
    suspended: number;
    failed: number;
    cancelled: number;
    pendingTasks: number;
    overdueTasks: number;
    pendingApprovals: number;
    avgDurationMinutes: number;
    slaMet: number;
    slaBreached: number;
  };
  byCategory: Array<{ category: string; count: number }>;
  byModule: Array<{ module: string; count: number }>;
  bottlenecks: Array<{ nodeKey: string; openCount: number; overdueCount: number }>;
  recentActivity: Array<{
    id: string;
    eventType: string;
    message: string;
    nodeKey?: string | null;
    createdAt: string;
    instance: { id?: string; number: string };
  }>;
}

export interface WorkflowServiceAction {
  actionKey: string;
  module: string;
  label: string;
  requiredPermission: string;
  description: string;
}
