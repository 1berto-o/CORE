import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export interface CompanyOption {
  id: string;
  legalName: string;
  tradeName?: string | null;
  document?: string;
  state?: string | null;
}

export function useFiscalCompany() {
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

export const TAX_TYPE_LABELS: Record<string, string> = {
  ICMS: 'ICMS',
  ICMS_ST: 'ICMS-ST',
  IPI: 'IPI',
  PIS: 'PIS',
  COFINS: 'COFINS',
  ISS: 'ISS',
  IBS: 'IBS (Reforma)',
  CBS: 'CBS (Reforma)',
  IS: 'Imposto Seletivo',
};

export const REGIME_LABELS: Record<string, string> = {
  SIMPLES_NACIONAL: 'Simples Nacional',
  SIMPLES_EXCESSO: 'Simples Nacional (Excesso Sublimite)',
  LUCRO_PRESUMIDO: 'Lucro Presumido',
  LUCRO_REAL: 'Lucro Real',
  MEI: 'MEI',
  IMUNE_ISENTA: 'Imune / Isenta',
};

export const REFORM_MODE_LABELS: Record<string, string> = {
  LEGACY: 'Regime Atual (ICMS/IPI/PIS/COFINS/ISS)',
  TRANSITION_COEXISTENCE: 'Transição Coexistência (2026–2032)',
  DUAL_VAT_FULL: 'IVA Dual Pleno (IBS/CBS/IS)',
};

export const DOC_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Rascunho',
  VALIDATED: 'Validado',
  PREPARED_UNTRANSMITTED: 'Preparado (Não Transmitido)',
  AUTHORIZED_EXTERNAL: 'Autorizado (Externo)',
  CANCELLED: 'Cancelado',
  VOIDED_INUTILIZED: 'Inutilizado',
  REJECTED: 'Rejeitado',
};

export const DOC_MODEL_LABELS: Record<string, string> = {
  NFE: 'NF-e (Mod. 55)',
  NFCE: 'NFC-e (Mod. 65)',
  NFSE: 'NFS-e (Serviço)',
  INTERNAL_ENTRY: 'Entrada Interna',
  OTHER: 'Outro',
};

export const OPERATION_TYPE_LABELS: Record<string, string> = {
  SALE: 'Venda',
  PURCHASE: 'Compra',
  RETURN_IN: 'Devolução Entrada',
  RETURN_OUT: 'Devolução Saída',
  TRANSFER: 'Transferência',
  REMITTANCE: 'Remessa',
  SERVICE: 'Serviço',
  ADJUSTMENT: 'Ajuste',
};

export function fiscalStatusBadgeClass(status: string): string {
  switch (status) {
    case 'PREPARED_UNTRANSMITTED':
    case 'AUTHORIZED_EXTERNAL':
    case 'ACTIVE':
    case 'PROCESSED':
    case 'RESOLVED':
    case 'INTERNAL_DRAFT_READY':
    case 'CONSOLIDATED':
    case 'SENT_TO_FINANCE':
      return 'badge-active';
    case 'CANCELLED':
    case 'VOIDED_INUTILIZED':
    case 'REJECTED':
    case 'FAILED':
    case 'INACTIVE':
    case 'CLOSED':
      return 'badge-inactive';
    case 'DRAFT':
    case 'VALIDATED':
    case 'HAS_PREVALIDATION_ISSUES':
    case 'RETRY':
    case 'PENDING':
      return 'badge-warn';
    default:
      return 'badge-neutral';
  }
}
