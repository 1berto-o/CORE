import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export interface CompanyOption {
  id: string;
  legalName: string;
  tradeName?: string | null;
}

export function useAccountingCompany() {
  const { session, hasPermission } = useAuth();
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companyId, setCompanyId] = useState<string>(session?.context.companyId || '');

  useEffect(() => {
    if (!session) return;
    if (!hasPermission('companies.read')) {
      if (session.context.companyId) setCompanyId(session.context.companyId);
      return;
    }
    api<{ data: CompanyOption[] }>('/companies?pageSize=100')
      .then((res) => {
        const list = res.data || [];
        setCompanies(list);
        if (list.length > 0) {
          setCompanyId((prev) =>
            prev && list.some((c) => c.id === prev)
              ? prev
              : session.context.companyId || list[0].id,
          );
        }
      })
      .catch(() => {
        if (session.context.companyId) setCompanyId(session.context.companyId);
      });
  }, [session, hasPermission]);

  return { companies, companyId, setCompanyId };
}

export interface AccountingChartItem {
  id: string;
  companyId: string | null;
  code: string;
  name: string;
  description?: string | null;
  isTemplate: boolean;
  isDefault: boolean;
  status: string;
  _count?: { accounts: number };
}

export interface AccountingAccountItem {
  id: string;
  chartId: string;
  parentId: string | null;
  code: string;
  name: string;
  description?: string | null;
  accountType: string;
  nature: 'DEBIT' | 'CREDIT';
  isAnalytical: boolean;
  level: number;
  allowsCostCenter: boolean;
  allowsProject: boolean;
  dreGroup?: string | null;
  balanceGroup?: string | null;
  status: string;
  _count?: { entryLines: number; children: number };
}

export interface AccountingPeriodItem {
  id: string;
  fiscalYearId: string;
  periodNumber: number;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  closedAt?: string | null;
  reopenedAt?: string | null;
  reopenReason?: string | null;
  history?: Array<{
    id: string;
    action: string;
    fromStatus?: string | null;
    toStatus: string;
    reason?: string | null;
    createdAt: string;
  }>;
}

export interface AccountingFiscalYearItem {
  id: string;
  companyId: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  closedAt?: string | null;
  periods: AccountingPeriodItem[];
  closing?: {
    id: string;
    closingEntryId: string;
    totalRevenue: string;
    totalDeduction: string;
    totalCost: string;
    totalExpense: string;
    netResult: string;
    executedAt: string;
  } | null;
}

export interface AccountingJournalItem {
  id: string;
  code: string;
  name: string;
  journalType: string;
  description?: string | null;
  status: string;
}

export interface AccountingEntrySummary {
  id: string;
  number: string;
  entryOrigin: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  documentDate: string;
  competenceDate: string;
  postingDate?: string | null;
  memo: string;
  currency: string;
  totalDebit: string;
  totalCredit: string;
  sourceModule?: string | null;
  sourceDocType?: string | null;
  sourceDocId?: string | null;
  sourceDocNumber?: string | null;
  journal?: { id: string; code: string; name: string };
  period?: { id: string; code: string; name: string; status: string };
  _count?: { lines: number };
}

export interface AccountingPostingRuleItem {
  id: string;
  chartId: string;
  journalId: string;
  code: string;
  name: string;
  eventType: string;
  sourceDocType?: string | null;
  debitAccountId: string;
  creditAccountId: string;
  memoTemplate: string;
  priority: number;
  version: number;
  isActive: boolean;
  journal?: { id: string; code: string; name: string };
  debitAccount?: { id: string; code: string; name: string };
  creditAccount?: { id: string; code: string; name: string };
}

export interface AccountingIntegrationItem {
  id: string;
  companyId?: string | null;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  sourceDocType?: string | null;
  sourceDocId?: string | null;
  status: 'PENDING' | 'RETRY' | 'PROCESSED' | 'FAILED' | 'IGNORED';
  attempts: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  lastAttemptAt?: string | null;
  processedAt?: string | null;
  createdAt: string;
  payloadJson?: Record<string, unknown>;
  rule?: { id: string; code: string; name: string } | null;
  entry?: { id: string; number: string; status: string; totalDebit: string } | null;
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  ASSET: 'Ativo',
  LIABILITY: 'Passivo',
  EQUITY: 'Patrimônio Líquido',
  REVENUE: 'Receita',
  DEDUCTION: 'Dedução de Receita',
  COST: 'Custo',
  EXPENSE: 'Despesa',
  RESULT: 'Apuração de Resultado',
};

export const ENTRY_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Rascunho',
  POSTED: 'Contabilizado',
  REVERSED: 'Estornado',
};

export const ENTRY_ORIGIN_LABELS: Record<string, string> = {
  MANUAL: 'Manual',
  AUTOMATIC: 'Automático',
  REVERSAL: 'Estorno',
  CLOSING: 'Encerramento',
  OPENING: 'Abertura',
};
