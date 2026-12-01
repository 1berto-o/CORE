export type Paginated<T> = {
  data: T[];
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
};

/** Decimals are serialized as strings by the API. */
export type Dec = string | number;

export type Ref = { id: string; code: string; name: string };

/* ───────────── enums ───────────── */

export type EntityStatus = 'ACTIVE' | 'INACTIVE' | 'PENDING';
export type EmploymentStatus = 'DRAFT' | 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED';
export type EmploymentType = 'CLT' | 'CONTRACTOR' | 'INTERN' | 'TEMPORARY' | 'OTHER';
export type MovementType =
  | 'ADMISSION'
  | 'ROLE_CHANGE'
  | 'DEPARTMENT_TRANSFER'
  | 'MANAGER_CHANGE'
  | 'BRANCH_CHANGE'
  | 'COMPENSATION_CHANGE'
  | 'SCHEDULE_CHANGE'
  | 'LEAVE_START'
  | 'LEAVE_RETURN'
  | 'TERMINATION'
  | 'OTHER';
export type LeaveType = 'VACATION' | 'SICK' | 'PERSONAL' | 'MATERNITY' | 'PATERNITY' | 'UNPAID' | 'OTHER';
export type LeaveStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
export type RequisitionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'OPEN'
  | 'FILLED'
  | 'CANCELLED';
export type CandidateStatus = 'NEW' | 'SCREENING' | 'INTERVIEW' | 'OFFER' | 'HIRED' | 'REJECTED' | 'WITHDRAWN';
export type PositionStatus = 'OPEN' | 'FILLED' | 'FROZEN' | 'CLOSED';

/* ───────────── labels (pt-BR) ───────────── */

export const ENTITY_STATUS_LABELS: Record<EntityStatus, string> = {
  ACTIVE: 'Ativo',
  INACTIVE: 'Inativo',
  PENDING: 'Pendente',
};

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  DRAFT: 'Rascunho',
  ACTIVE: 'Ativo',
  ON_LEAVE: 'Afastado',
  SUSPENDED: 'Suspenso',
  TERMINATED: 'Desligado',
};

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  CLT: 'CLT',
  CONTRACTOR: 'Prestador / PJ',
  INTERN: 'Estagiário',
  TEMPORARY: 'Temporário',
  OTHER: 'Outro',
};

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  ADMISSION: 'Admissão',
  ROLE_CHANGE: 'Mudança de cargo',
  DEPARTMENT_TRANSFER: 'Transferência de departamento',
  MANAGER_CHANGE: 'Mudança de gestor',
  BRANCH_CHANGE: 'Mudança de filial',
  COMPENSATION_CHANGE: 'Alteração de remuneração',
  SCHEDULE_CHANGE: 'Mudança de jornada',
  LEAVE_START: 'Início de afastamento',
  LEAVE_RETURN: 'Retorno de afastamento',
  TERMINATION: 'Desligamento',
  OTHER: 'Outro',
};

/** Movement types that can be registered manually through POST /hr/employees/:id/move. */
export const MANUAL_MOVEMENT_TYPES: MovementType[] = [
  'ROLE_CHANGE',
  'DEPARTMENT_TRANSFER',
  'MANAGER_CHANGE',
  'BRANCH_CHANGE',
  'COMPENSATION_CHANGE',
  'SCHEDULE_CHANGE',
  'LEAVE_START',
  'LEAVE_RETURN',
  'OTHER',
];

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  VACATION: 'Férias',
  SICK: 'Doença / atestado',
  PERSONAL: 'Pessoal',
  MATERNITY: 'Licença-maternidade',
  PATERNITY: 'Licença-paternidade',
  UNPAID: 'Não remunerada',
  OTHER: 'Outro',
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  DRAFT: 'Rascunho',
  SUBMITTED: 'Aguardando aprovação',
  APPROVED: 'Aprovada',
  REJECTED: 'Rejeitada',
  CANCELLED: 'Cancelada',
  COMPLETED: 'Concluída',
};

export const REQUISITION_STATUS_LABELS: Record<RequisitionStatus, string> = {
  DRAFT: 'Rascunho',
  PENDING_APPROVAL: 'Aguardando aprovação',
  APPROVED: 'Aprovada',
  REJECTED: 'Rejeitada',
  OPEN: 'Aberta',
  FILLED: 'Preenchida',
  CANCELLED: 'Cancelada',
};

export const CANDIDATE_STATUS_LABELS: Record<CandidateStatus, string> = {
  NEW: 'Novo',
  SCREENING: 'Triagem',
  INTERVIEW: 'Entrevista',
  OFFER: 'Proposta',
  HIRED: 'Contratado',
  REJECTED: 'Reprovado',
  WITHDRAWN: 'Desistiu',
};

export const POSITION_STATUS_LABELS: Record<PositionStatus, string> = {
  OPEN: 'Aberta',
  FILLED: 'Preenchida',
  FROZEN: 'Congelada',
  CLOSED: 'Encerrada',
};

export const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Combined lookup used by the generic status pill. */
export const ALL_STATUS_LABELS: Record<string, string> = {
  ...ENTITY_STATUS_LABELS,
  ...POSITION_STATUS_LABELS,
  ...REQUISITION_STATUS_LABELS,
  ...CANDIDATE_STATUS_LABELS,
  ...LEAVE_STATUS_LABELS,
  ...EMPLOYMENT_STATUS_LABELS,
};

/* ───────────── state machines (mirror of the API) ───────────── */

export const LEAVE_TRANSITIONS: Record<LeaveStatus, LeaveStatus[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['COMPLETED', 'CANCELLED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
};

export const REQUISITION_TRANSITIONS: Record<RequisitionStatus, RequisitionStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['OPEN', 'CANCELLED'],
  REJECTED: [],
  OPEN: ['FILLED', 'CANCELLED'],
  FILLED: [],
  CANCELLED: [],
};

export const CANDIDATE_TRANSITIONS: Record<CandidateStatus, CandidateStatus[]> = {
  NEW: ['SCREENING', 'REJECTED', 'WITHDRAWN'],
  SCREENING: ['INTERVIEW', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW: ['OFFER', 'REJECTED', 'WITHDRAWN'],
  OFFER: ['HIRED', 'REJECTED', 'WITHDRAWN'],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

export const CANDIDATE_PIPELINE: CandidateStatus[] = ['NEW', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED'];
export const CANDIDATE_CLOSED: CandidateStatus[] = ['REJECTED', 'WITHDRAWN'];

/* ───────────── option helpers ───────────── */

export function labelOptions<T extends string>(labels: Record<T, string>, only?: T[]): Array<{ value: string; label: string }> {
  const keys = (only ?? (Object.keys(labels) as T[])) as T[];
  return keys.map((k) => ({ value: k, label: labels[k] }));
}

export function enumLabel(labels: Record<string, string>, value?: string | null): string {
  if (!value) return '—';
  return labels[value] ?? value;
}

/* ───────────── entities ───────────── */

export type Department = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  parentId?: string | null;
  managerEmployeeId?: string | null;
  status: EntityStatus;
  parent?: Ref | null;
  _count?: { employees: number; children: number };
};

export type JobRole = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  departmentId?: string | null;
  level: number;
  salaryMin?: Dec | null;
  salaryMax?: Dec | null;
  currency: string;
  status: EntityStatus;
  department?: Ref | null;
  _count?: { employees: number; competencies: number };
};

export type JobRoleCompetency = {
  id: string;
  jobRoleId: string;
  competencyId: string;
  requiredLevel: number;
  competency: { id: string; code: string; name: string; category?: string | null };
};

export type Position = {
  id: string;
  code: string;
  title: string;
  companyId: string;
  branchId?: string | null;
  departmentId?: string | null;
  jobRoleId: string;
  status: PositionStatus;
  headcount: number;
  occupiedCount: number;
  department?: Ref | null;
  jobRole?: Ref | null;
};

export type WorkSchedule = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  weeklyHours: Dec;
  workDays: number[] | unknown;
  startTime?: string | null;
  endTime?: string | null;
  breakMinutes: number;
  status: EntityStatus;
  _count?: { employees: number };
};

export type Employee = {
  id: string;
  number: string;
  companyId: string;
  branchId?: string | null;
  fullName: string;
  preferredName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  birthDate?: string | null;
  documentCpf?: string | null;
  addressJson?: Record<string, unknown> | null;
  userId?: string | null;
  departmentId?: string | null;
  jobRoleId?: string | null;
  positionId?: string | null;
  managerId?: string | null;
  workScheduleId?: string | null;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  hiredAt?: string | null;
  terminatedAt?: string | null;
  /** Only present when the caller holds hr.employees.compensation.read and asked for it. */
  baseSalary?: Dec | null;
  currency: string;
  notes?: string | null;
  createdAt: string;
  department?: Ref | null;
  jobRole?: Ref | null;
  position?: { id: string; code: string; title: string } | null;
  manager?: { id: string; number: string; fullName: string } | null;
  workSchedule?: Ref | null;
  _count?: { reports: number; leaveRequests: number; projectAllocations: number };
};

export type EmployeeRef = { id: string; number: string; fullName: string };

export type Movement = {
  id: string;
  employeeId: string;
  movementType: MovementType;
  effectiveDate: string;
  reason?: string | null;
  beforeJson: Record<string, unknown>;
  afterJson: Record<string, unknown>;
  createdAt: string;
};

export type EmployeeDocument = {
  id: string;
  employeeId: string;
  storedFileId: string;
  docType: string;
  title: string;
  notes?: string | null;
  createdAt: string;
  file?: { id: string; originalName: string; mimeType: string; sizeBytes: number | string } | null;
};

export type LeaveRequest = {
  id: string;
  number: string;
  employeeId: string;
  leaveType: LeaveType;
  status: LeaveStatus;
  startDate: string;
  endDate: string;
  reason?: string | null;
  decidedAt?: string | null;
  decisionNotes?: string | null;
  createdAt: string;
  employee?: EmployeeRef;
};

export type Competency = {
  id: string;
  code: string;
  name: string;
  category?: string | null;
  description?: string | null;
  status: EntityStatus;
};

export type EmployeeCompetency = {
  id: string;
  employeeId: string;
  competencyId: string;
  level: number;
  notes?: string | null;
  assessedAt?: string | null;
  competency: { id: string; code: string; name: string; category?: string | null };
};

export type CompetencyGap = {
  competency: { id: string; code: string; name: string; category?: string | null };
  requiredLevel: number;
  currentLevel: number;
  gap: number;
};

export type EmployeeCompetencies = { competencies: EmployeeCompetency[]; gaps: CompetencyGap[] };

export type Assessment = {
  id: string;
  competencyId: string;
  level: number;
  notes?: string | null;
  assessedAt: string;
  competency: { id: string; code: string; name: string };
};

export type DevelopmentPlan = {
  id: string;
  employeeId: string;
  title: string;
  goals?: string | null;
  status: EntityStatus;
  dueDate?: string | null;
  createdAt: string;
  employee?: EmployeeRef;
};

export type Requisition = {
  id: string;
  number: string;
  title: string;
  companyId: string;
  jobRoleId?: string | null;
  departmentId?: string | null;
  headcount: number;
  justification?: string | null;
  status: RequisitionStatus;
  approvedAt?: string | null;
  createdAt: string;
  jobRole?: Ref | null;
  _count?: { openings: number };
};

export type Opening = {
  id: string;
  requisitionId: string;
  positionId?: string | null;
  title: string;
  description?: string | null;
  isOpen: boolean;
  openedAt: string;
  closedAt?: string | null;
  requisition?: { id: string; number: string; status: RequisitionStatus; headcount: number };
  _count?: { candidates: number };
};

export type Candidate = {
  id: string;
  number: string;
  openingId?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  documentCpf?: string | null;
  status: CandidateStatus;
  notes?: string | null;
  convertedEmployeeId?: string | null;
  createdAt: string;
  opening?: { id: string; title: string; isOpen: boolean; requisitionId?: string } | null;
  interviews?: Interview[];
};

export type Interview = {
  id: string;
  candidateId: string;
  scheduledAt: string;
  interviewerUserId?: string | null;
  score?: number | null;
  feedback?: string | null;
  outcome?: string | null;
};

export type Allocation = {
  id: string;
  employeeId: string;
  projectId: string;
  roleName?: string | null;
  allocationPct: Dec;
  plannedHours?: Dec | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
  employee?: EmployeeRef;
  project?: { id: string; number: string; name: string; status: string } | null;
  warnings?: string[];
};

/* ───────────── dashboards / reports ───────────── */

export type HrDashboard = {
  employees: {
    byStatus: Record<string, number>;
    headcount: number;
    hiresLast30Days: number;
    terminationsLast30Days: number;
  };
  leave: { pendingApproval: number; onLeaveToday: number; startingNext30Days: number };
  recruitment: {
    requisitionsInFlight: Record<string, number>;
    openOpenings: number;
    candidatesByStatus: Record<string, number>;
    openPositions: number;
  };
  allocations: { employeesAllocated: number; overallocatedEmployees: number };
};

export type HrReportSummary = {
  period: { from: string; to: string };
  headcount: {
    current: number;
    byStatus: Record<string, number>;
    byEmploymentType: Record<string, number>;
    byDepartment: Array<{ department: { id: string; code?: string; name?: string } | null; count: number }>;
  };
  turnover: {
    hires: number;
    terminations: number;
    headcountStart: number;
    headcountEnd: number;
    turnoverRatePct: number;
  };
  leave: { approvedDaysByType: Record<string, number> };
  recruitment: {
    candidatesByStatus: Record<string, number>;
    requisitionsByStatus: Record<string, number>;
  };
  allocations: { employeesAllocated: number; averageLoadPct: string; overallocatedEmployees: number };
  payroll?: Array<{ currency: string; totalBaseSalary: string }>;
};
