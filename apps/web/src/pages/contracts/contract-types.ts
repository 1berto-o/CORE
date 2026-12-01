export type Paginated<T> = {
  data: T[];
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
};

/** Decimals are serialized as strings by the API. */
export type Dec = string | number;

export type ContractStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'EXPIRED'
  | 'TERMINATED'
  | 'CANCELLED'
  | 'RENEWED';
export type ContractType = 'CUSTOMER' | 'SUPPLIER' | 'SERVICE' | 'SUPPLY' | 'INTERNAL' | 'OTHER';
export type PartyRole = 'CUSTOMER' | 'SUPPLIER' | 'INTERNAL' | 'WITNESS' | 'OTHER';
export type ObligationStatus = 'PENDING' | 'IN_PROGRESS' | 'FULFILLED' | 'OVERDUE' | 'WAIVED' | 'BREACHED';
export type AmendmentStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED' | 'APPLIED';

export const CONTRACT_STATUSES: ContractStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'APPROVED',
  'ACTIVE',
  'SUSPENDED',
  'EXPIRED',
  'TERMINATED',
  'CANCELLED',
  'RENEWED',
];

/** Mirrors the state machine enforced by the API. */
export const CONTRACT_TRANSITIONS: Record<ContractStatus, ContractStatus[]> = {
  DRAFT: ['IN_REVIEW', 'CANCELLED'],
  IN_REVIEW: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['SUSPENDED', 'EXPIRED', 'TERMINATED', 'RENEWED'],
  SUSPENDED: ['ACTIVE', 'TERMINATED', 'CANCELLED'],
  EXPIRED: ['RENEWED', 'TERMINATED'],
  TERMINATED: [],
  CANCELLED: [],
  RENEWED: [],
};

export const CONTRACT_TRANSITION_LABELS: Record<ContractStatus, string> = {
  DRAFT: 'Voltar para rascunho',
  IN_REVIEW: 'Enviar para revisão',
  APPROVED: 'Aprovar',
  ACTIVE: 'Ativar',
  SUSPENDED: 'Suspender',
  EXPIRED: 'Marcar como expirado',
  TERMINATED: 'Encerrar',
  CANCELLED: 'Cancelar',
  RENEWED: 'Marcar como renovado',
};

export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  CUSTOMER: 'Cliente',
  SUPPLIER: 'Fornecedor',
  SERVICE: 'Serviço',
  SUPPLY: 'Fornecimento',
  INTERNAL: 'Interno',
  OTHER: 'Outro',
};

export const PARTY_ROLE_LABELS: Record<PartyRole, string> = {
  CUSTOMER: 'Cliente',
  SUPPLIER: 'Fornecedor',
  INTERNAL: 'Interno',
  WITNESS: 'Testemunha',
  OTHER: 'Outro',
};

export const OBLIGATION_STATUSES: ObligationStatus[] = [
  'PENDING',
  'IN_PROGRESS',
  'FULFILLED',
  'OVERDUE',
  'WAIVED',
  'BREACHED',
];

export function typeOptions() {
  return (Object.keys(CONTRACT_TYPE_LABELS) as ContractType[]).map((value) => ({
    value,
    label: CONTRACT_TYPE_LABELS[value],
  }));
}

export function roleOptions() {
  return (Object.keys(PARTY_ROLE_LABELS) as PartyRole[]).map((value) => ({
    value,
    label: PARTY_ROLE_LABELS[value],
  }));
}

export type Contract = {
  id: string;
  number: string;
  title: string;
  description?: string | null;
  contractType: ContractType;
  status: ContractStatus;
  primaryPartnerId?: string | null;
  currency: string;
  totalValue?: Dec | null;
  startDate?: string | null;
  endDate?: string | null;
  noticeDays: number;
  autoRenew: boolean;
  renewalPeriodMonths?: number | null;
  version: number;
  tags: string[];
  conditions?: string | null;
  createdAt?: string;
  _count?: { parties: number; obligations: number; amendments: number };
};

export type ContractParty = {
  id: string;
  partnerId: string;
  role: PartyRole;
  isPrimary: boolean;
  partner?: { id: string; legalName: string; tradeName?: string | null; document?: string | null };
};

export type Obligation = {
  id: string;
  contractId: string;
  description: string;
  responsiblePartyRole?: PartyRole | null;
  dueDate?: string | null;
  frequency?: string | null;
  acceptanceCriteria?: string | null;
  evidenceNotes?: string | null;
  status: ObligationStatus;
  fulfilledAt?: string | null;
};

export type ContractDocument = {
  id: string;
  storedFileId: string;
  docType: string;
  title: string;
  version: number;
  notes?: string | null;
  createdAt: string;
};

export type Amendment = {
  id: string;
  number: string;
  title: string;
  amendmentType: string;
  justification: string;
  valueDelta?: Dec | null;
  newEndDate?: string | null;
  scopeChanges?: string | null;
  status: AmendmentStatus;
  createdAt: string;
};

export type PaymentSchedule = {
  id: string;
  sequence: number;
  description?: string | null;
  dueDate?: string | null;
  amount: Dec;
  direction: 'RECEIVABLE' | 'PAYABLE' | string;
  status: string;
  notes?: string | null;
};

export type ContractMilestone = {
  id: string;
  name: string;
  dueDate?: string | null;
  amount?: Dec | null;
  reached: boolean;
};

export type Renewal = {
  id: string;
  previousEndDate: string;
  newEndDate: string;
  notes?: string | null;
  createdAt: string;
};

export type ContractStatusHistoryRow = {
  id: string;
  fromStatus?: string | null;
  toStatus: string;
  reason?: string | null;
  createdAt: string;
};

export type ContractProjectLink = {
  id: string;
  linkType: string;
  notes?: string | null;
  project: { id: string; number: string; name: string; status: string };
};

export type ContractDetail = Contract & {
  parties: ContractParty[];
  obligations: Obligation[];
  documents: ContractDocument[];
  amendments: Amendment[];
  milestones: ContractMilestone[];
  paymentSchedules: PaymentSchedule[];
  renewals: Renewal[];
  statusHistory: ContractStatusHistoryRow[];
  projectLinks: ContractProjectLink[];
};

export type ExpiringRow = {
  id: string;
  number: string;
  title: string;
  endDate: string;
  noticeDays: number;
  autoRenew: boolean;
  daysToEnd?: number;
};

export type ContractsDashboard = {
  contractsByStatus: Record<string, number>;
  active: number;
  expiring: { count: number; items: ExpiringRow[] };
  expired: number;
  activePastEndDate: { count: number; items: ExpiringRow[] };
  overdueObligations: number;
  amendmentsInReview: number;
  suspended: number;
  totalContractedValue: Dec;
  totalContractedValueByCurrency: Array<{ currency: string; total: Dec }>;
};

export type ContractsReportSummary = {
  byStatus: Array<{ status: string; count: number }>;
  byType: Array<{ contractType: string; count: number }>;
  valueByStatus: Array<{ status: string; currency: string; total: Dec }>;
  expiring: { in30Days: number; in60Days: number; in90Days: number };
  obligationsByStatus: Array<{ status: string; count: number }>;
  amendmentsByStatus: Array<{ status: string; count: number; valueDelta: Dec }>;
  paymentForecast: Array<{ direction: string; status: string; count: number; total: Dec }>;
  renewals: number;
};

export type PartnerOption = { id: string; legalName?: string; tradeName?: string };

export function partnerLabel(p: PartnerOption): string {
  return p.tradeName || p.legalName || p.id;
}
