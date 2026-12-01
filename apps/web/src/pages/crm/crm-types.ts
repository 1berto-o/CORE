export type Paginated<T> = { data: T[]; meta?: { page: number; pageSize: number; total: number; totalPages: number } };

export type CrmLead = {
  id: string;
  number?: string;
  personType: string;
  name: string;
  companyName?: string | null;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  campaign?: string | null;
  segment?: string | null;
  priority?: string;
  status: string;
  notes?: string | null;
  ownerUserId?: string | null;
  partnerId?: string | null;
  createdAt?: string;
  qualifications?: Array<{
    result?: string;
    interest?: string | null;
    need?: string | null;
    timeline?: string | null;
    budgetAmount?: string | number | null;
    score?: number | null;
    justification?: string | null;
  }>;
  qualification?: {
    result?: string;
    interest?: string | null;
    need?: string | null;
    timeline?: string | null;
    budgetAmount?: string | number | null;
    score?: number | null;
    justification?: string | null;
  } | null;
};

export type CrmPipeline = {
  id: string;
  code?: string;
  name: string;
  isDefault?: boolean;
  active?: boolean;
  stages?: CrmPipelineStage[];
};

export type CrmPipelineStage = {
  id: string;
  code?: string;
  name: string;
  sequence?: number;
  winProbability?: string | number;
  isInitial?: boolean;
  isWon?: boolean;
  isLost?: boolean;
  active?: boolean;
  pipelineId?: string;
};

export type CrmOpportunity = {
  id: string;
  number?: string;
  title: string;
  status: string;
  pipelineId?: string;
  stageId?: string;
  leadId?: string | null;
  partnerId?: string | null;
  amount?: string | number;
  currency?: string;
  probability?: string | number;
  expectedCloseDate?: string | null;
  quotationId?: string | null;
  stage?: { id: string; name: string; sequence?: number } | null;
  pipeline?: { id: string; name: string } | null;
  lead?: { id: string; number?: string; name?: string } | null;
  partner?: { id: string; legalName?: string; tradeName?: string; fullName?: string } | null;
  items?: Array<{
    id?: string;
    catalogItemId: string;
    quantity: string | number;
    unitPrice?: string | number;
    lineTotal?: string | number;
    itemName?: string;
    itemCode?: string;
  }>;
};

export type CrmActivity = {
  id: string;
  number?: string;
  type: string;
  title: string;
  description?: string | null;
  status: string;
  dueAt?: string | null;
  priority?: string;
  leadId?: string | null;
  opportunityId?: string | null;
  ownerUserId?: string | null;
};

export type CrmTeam = {
  id: string;
  code?: string;
  name: string;
  active?: boolean;
  status?: string;
  members?: Array<{ id: string; userId: string; role?: string; user?: { name?: string; email?: string } }>;
};

export type CrmCloseReason = {
  id: string;
  code?: string;
  name: string;
  type: 'WIN' | 'LOSS' | string;
  active?: boolean;
  status?: string;
};

export type CrmTimelineEvent = {
  id: string;
  eventType: string;
  title?: string;
  payload?: Record<string, unknown>;
  createdAt: string;
  createdById?: string | null;
};

export type CrmDashboard = {
  leads: { open: number; qualified: number };
  opportunities: { open: number; won: number; lost: number; openAmount: string | number | null };
  activities: { overdue: number };
};

export type CrmReportsSummary = {
  open: { count: number; amount: string | number | null; weightedAmount: string | number };
  won: number;
  lost: number;
  cancelled: number;
  byStage: Array<{ stageId: string; stage?: { name?: string } | null; count: number; amount: string | number | null }>;
  activities: { overdue: number };
};
