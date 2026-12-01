export type Paginated<T> = {
  data: T[];
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
};

/** Decimals are serialized as strings by the API. */
export type Dec = string | number;

export type ProjectStatus =
  | 'DRAFT'
  | 'PLANNING'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'CANCELLED';
export type ProjectPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'CANCELLED';
export type TimesheetStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
export type RiskStatus = 'OPEN' | 'MITIGATING' | 'CLOSED' | 'ACCEPTED';
export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type ChangeStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'IMPLEMENTED';
export type WbsNodeType = 'PHASE' | 'WORK_PACKAGE' | 'DELIVERABLE';

export const PROJECT_STATUSES: ProjectStatus[] = [
  'DRAFT',
  'PLANNING',
  'APPROVED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED',
];
export const PROJECT_PRIORITIES: ProjectPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
export const TASK_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'];
export const TIMESHEET_STATUSES: TimesheetStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'];

/** Mirrors the state machine enforced by the API. */
export const PROJECT_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  DRAFT: ['PLANNING', 'CANCELLED'],
  PLANNING: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['BLOCKED', 'DONE', 'CANCELLED'],
  BLOCKED: ['TODO', 'IN_PROGRESS', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
};

export const PROJECT_TRANSITION_LABELS: Record<ProjectStatus, string> = {
  DRAFT: 'Voltar para rascunho',
  PLANNING: 'Enviar para planejamento',
  APPROVED: 'Aprovar projeto',
  IN_PROGRESS: 'Iniciar / retomar',
  ON_HOLD: 'Colocar em espera',
  COMPLETED: 'Concluir projeto',
  CANCELLED: 'Cancelar projeto',
};

export const WBS_TYPE_LABELS: Record<WbsNodeType, string> = {
  PHASE: 'Fase',
  WORK_PACKAGE: 'Pacote de trabalho',
  DELIVERABLE: 'Entregável',
};

export type Ref = { id: string; code?: string; name: string };

export type Project = {
  id: string;
  number: string;
  name: string;
  description?: string | null;
  objectives?: string | null;
  status: ProjectStatus;
  priority: ProjectPriority;
  portfolioId?: string | null;
  programId?: string | null;
  partnerId?: string | null;
  ownerUserId?: string | null;
  sponsorUserId?: string | null;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  actualStartDate?: string | null;
  actualEndDate?: string | null;
  percentComplete: Dec;
  budgetAmount?: Dec | null;
  currency: string;
  createdAt?: string;
  portfolio?: Ref | null;
  program?: Ref | null;
  _count?: { tasks: number };
};

export type WbsNode = {
  id: string;
  parentId?: string | null;
  code: string;
  name: string;
  description?: string | null;
  nodeType: WbsNodeType;
  sortOrder: number;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  effortHours?: Dec | null;
  completionCriteria?: string | null;
  children?: WbsNode[];
  _count?: { tasks: number; deliverables: number };
};

export type WbsResponse = { projectId: string; tree: WbsNode[]; flat: WbsNode[] };

export type Milestone = {
  id: string;
  name: string;
  description?: string | null;
  plannedDate: string;
  actualDate?: string | null;
  reached: boolean;
  acceptanceCriteria?: string | null;
};

export type Deliverable = {
  id: string;
  name: string;
  description?: string | null;
  wbsNodeId?: string | null;
  dueDate?: string | null;
  completedAt?: string | null;
  acceptanceCriteria?: string | null;
  status: string;
};

export type BudgetLine = {
  id: string;
  category: string;
  plannedAmount: Dec;
  actualAmount: Dec;
  notes?: string | null;
};

export type BudgetRevision = {
  id: string;
  reason?: string | null;
  previousTotal?: Dec | null;
  newTotal?: Dec | null;
  createdAt: string;
};

export type Budget = {
  id: string;
  version: number;
  name: string;
  totalPlanned: Dec;
  totalActual?: Dec;
  variance?: Dec;
  currency: string;
  isActive: boolean;
  notes?: string | null;
  lines: BudgetLine[];
  revisions?: BudgetRevision[];
};

export type Risk = {
  id: string;
  title: string;
  description?: string | null;
  probability: number;
  impact: number;
  severity: number;
  mitigation?: string | null;
  status: RiskStatus;
};

export type Issue = {
  id: string;
  title: string;
  description?: string | null;
  status: IssueStatus;
  createdAt?: string;
};

export type ChangeRequest = {
  id: string;
  title: string;
  justification: string;
  impactScope?: string | null;
  impactSchedule?: string | null;
  impactBudget?: Dec | null;
  status: ChangeStatus;
};

export type StatusHistoryRow = {
  id: string;
  fromStatus?: string | null;
  toStatus: string;
  reason?: string | null;
  createdAt: string;
};

export type ProjectContractLinkRow = {
  id: string;
  linkType: string;
  notes?: string | null;
  contract: {
    id: string;
    number: string;
    title: string;
    status: string;
    contractType: string;
    totalValue?: Dec | null;
    endDate?: string | null;
  };
};

export type ProjectDetail = Project & {
  wbsNodes: WbsNode[];
  milestones: Milestone[];
  deliverables: Deliverable[];
  budgets: Budget[];
  risks: Risk[];
  issues: Issue[];
  changeRequests: ChangeRequest[];
  statusHistory: StatusHistoryRow[];
  contractLinks: ProjectContractLinkRow[];
};

export type Task = {
  id: string;
  number: string;
  projectId: string;
  wbsNodeId?: string | null;
  title: string;
  description?: string | null;
  assigneeUserId?: string | null;
  priority: ProjectPriority;
  status: TaskStatus;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  actualStartDate?: string | null;
  actualEndDate?: string | null;
  estimateHours?: Dec | null;
  actualHours: Dec;
  percentComplete: Dec;
  notes?: string | null;
};

export type Allocation = {
  id: string;
  userId: string;
  roleName?: string | null;
  plannedHours: Dec;
  allocatedHours: Dec;
  approvedHours?: Dec;
  startDate?: string | null;
  endDate?: string | null;
  hourlyCost?: Dec | null;
};

export type Timesheet = {
  id: string;
  projectId: string;
  taskId?: string | null;
  userId: string;
  workDate: string;
  hours: Dec;
  description?: string | null;
  activityType?: string | null;
  status: TimesheetStatus;
  rejectionReason?: string | null;
};

export type Portfolio = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  priority: ProjectPriority;
  status: string;
  budgetAmount?: Dec | null;
  currency: string;
  _count?: { projects: number; programs: number };
};

export type Program = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  status: string;
  portfolioId?: string | null;
  portfolio?: Ref | null;
  _count?: { projects: number };
};

export type ScheduleTask = Pick<
  Task,
  | 'id'
  | 'number'
  | 'title'
  | 'status'
  | 'priority'
  | 'plannedStartDate'
  | 'plannedEndDate'
  | 'actualStartDate'
  | 'actualEndDate'
  | 'percentComplete'
  | 'estimateHours'
  | 'actualHours'
> & { overdue: boolean };

export type Schedule = {
  project: Pick<Project, 'id' | 'number' | 'name' | 'status' | 'plannedStartDate' | 'plannedEndDate' | 'percentComplete'>;
  range: { start: string | null; end: string | null };
  tasks: ScheduleTask[];
  milestones: Array<Milestone & { late: boolean }>;
  dependencies: Array<{ id: string; predecessorId: string; successorId: string; dependencyType: string; lagDays: number }>;
};

export type OverdueProjectRow = {
  id: string;
  number: string;
  name: string;
  status: ProjectStatus;
  plannedEndDate?: string | null;
  percentComplete: Dec;
  priority: ProjectPriority;
};

export type ProjectsDashboard = {
  projectsByStatus: Record<string, number>;
  totalProjects: number;
  overdueProjects: { count: number; items: OverdueProjectRow[] };
  openTasks: number;
  overdueTasks: number;
  pendingTimesheets: number;
  criticalRisks: number;
  budget: { projectBudgetTotal: Dec; planned: Dec; actual: Dec; variance: Dec };
};

export type ProjectsReportSummary = {
  byStatus: Array<{ status: string; count: number }>;
  byPriority: Array<{ priority: string; count: number }>;
  averagePercentComplete: Dec;
  budgetAmountTotal: Dec;
  budget: { planned: Dec; actual: Dec; variance: Dec };
  tasks: { count: number; estimateHours: Dec; actualHours: Dec };
  timesheetHoursByStatus: Array<{ status: string; hours: Dec }>;
  allocation: { plannedHours: Dec; allocatedHours: Dec };
  milestones: { reached: number; pending: number; late: number };
};

export function priorityOptions() {
  return [
    { value: 'LOW', label: 'Baixa' },
    { value: 'MEDIUM', label: 'Média' },
    { value: 'HIGH', label: 'Alta' },
    { value: 'CRITICAL', label: 'Crítica' },
  ];
}

export function flattenWbs(nodes: WbsNode[], depth = 0): Array<{ node: WbsNode; depth: number }> {
  const out: Array<{ node: WbsNode; depth: number }> = [];
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.children?.length) out.push(...flattenWbs(n.children, depth + 1));
  }
  return out;
}

export const RISK_TRANSITIONS: Record<RiskStatus, RiskStatus[]> = {
  OPEN: ['MITIGATING', 'ACCEPTED', 'CLOSED'],
  MITIGATING: ['OPEN', 'ACCEPTED', 'CLOSED'],
  ACCEPTED: ['OPEN', 'CLOSED'],
  CLOSED: ['OPEN'],
};

export const ISSUE_TRANSITIONS: Record<IssueStatus, IssueStatus[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['OPEN', 'RESOLVED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: [],
};

export const CHANGE_TRANSITIONS: Record<ChangeStatus, ChangeStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'DRAFT'],
  APPROVED: ['IMPLEMENTED'],
  REJECTED: ['DRAFT'],
  IMPLEMENTED: [],
};

export type UserOption = { id: string; name: string; email?: string };
