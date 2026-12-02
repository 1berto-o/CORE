import {
  ANALYTICS_DOMAINS,
  AnalyticsDomainCode,
  EVENT_TYPES,
  PERMISSIONS,
  PermissionCode,
} from '@core/contracts';

export const ANALYTICS_MODEL_DEFINITIONS: ReadonlyArray<{
  domain: AnalyticsDomainCode;
  modelName: string;
  version: number;
  schemaDigest: string;
  description: string;
}> = [
  {
    domain: 'COMMERCIAL',
    modelName: 'commercial_sales_mart',
    version: 1,
    schemaDigest: 'sha256:v1-commercial-orders-quotes-items',
    description: 'Fatos de pedidos de venda, orçamentos, descontos e volume por cliente/item.',
  },
  {
    domain: 'CRM',
    modelName: 'crm_pipeline_mart',
    version: 1,
    schemaDigest: 'sha256:v1-crm-leads-opportunities',
    description: 'Funil comercial, conversão de leads, pipeline ponderado e ganhos/perdas.',
  },
  {
    domain: 'FINANCE',
    modelName: 'finance_cash_aging_mart',
    version: 1,
    schemaDigest: 'sha256:v1-finance-ap-ar-cashflow',
    description: 'Contas a pagar/receber, inadimplência, aging, categorias, centros de custo e fluxo de caixa.',
  },
  {
    domain: 'ACCOUNTING',
    modelName: 'accounting_ledger_mart',
    version: 1,
    schemaDigest: 'sha256:v1-accounting-posted-entries',
    description: 'Indicadores contábeis derivados exclusivamente de lançamentos efetivados (POSTED).',
  },
  {
    domain: 'INVENTORY',
    modelName: 'inventory_balance_turnover_mart',
    version: 1,
    schemaDigest: 'sha256:v1-inventory-balances-movements',
    description: 'Posição de estoque, reservado, bloqueado, rupturas, movimentação, giro e cobertura.',
  },
  {
    domain: 'PURCHASING',
    modelName: 'purchasing_suppliers_mart',
    version: 1,
    schemaDigest: 'sha256:v1-purchasing-orders-receipts',
    description: 'Evolução de compras, recebimentos e qualidade/desempenho de fornecedores.',
  },
  {
    domain: 'PRODUCTION',
    modelName: 'production_efficiency_cost_mart',
    version: 1,
    schemaDigest: 'sha256:v1-production-orders-reports-issues',
    description: 'Planejado vs realizado, eficiência, refugo/perdas, tempos, consumo de materiais e custos.',
  },
  {
    domain: 'LOGISTICS',
    modelName: 'logistics_freight_sla_mart',
    version: 1,
    schemaDigest: 'sha256:v1-logistics-loads-pods-occurrences',
    description: 'Entregas concluídas, ocorrências, prazo vs realizado, transportadoras e fretes.',
  },
  {
    domain: 'PROJECTS',
    modelName: 'projects_budget_progress_mart',
    version: 1,
    schemaDigest: 'sha256:v1-projects-progress-budgets-timesheets',
    description: 'Projetos por status, avanço percentual, orçamento vs realizado e horas aprovadas.',
  },
  {
    domain: 'CONTRACTS',
    modelName: 'contracts_obligations_mart',
    version: 1,
    schemaDigest: 'sha256:v1-contracts-obligations',
    description: 'Valor contratado por situação e obrigações contratuais pendentes ou vencidas.',
  },
  {
    domain: 'HR',
    modelName: 'hr_workforce_non_pii_mart',
    version: 1,
    schemaDigest: 'sha256:v1-hr-non-pii-headcount-leaves-recruitment-competencies',
    description: 'Indicadores agregados e anonimizados de quadro, ausências, vagas e competências sem PII/salário.',
  },
  {
    domain: 'FISCAL',
    modelName: 'fiscal_tax_compliance_mart',
    version: 1,
    schemaDigest: 'sha256:v1-fiscal-docs-apurations-divergences',
    description: 'Documentos fiscais, débitos/créditos apurados, divergências e preparação fiscal.',
  },
];

export interface DomainAccessRule {
  analyticsPermission: PermissionCode;
  originPermissions: readonly PermissionCode[];
  label: string;
}

export const ANALYTICS_DOMAIN_ACCESS: Record<AnalyticsDomainCode, DomainAccessRule> = {
  COMMERCIAL: {
    analyticsPermission: PERMISSIONS.ANALYTICS_COMMERCIAL_READ,
    originPermissions: [PERMISSIONS.SALES_ORDERS_READ, PERMISSIONS.QUOTATIONS_READ],
    label: 'Comercial',
  },
  CRM: {
    analyticsPermission: PERMISSIONS.ANALYTICS_COMMERCIAL_READ,
    originPermissions: [PERMISSIONS.CRM_OPPORTUNITIES_READ, PERMISSIONS.CRM_LEADS_READ],
    label: 'CRM',
  },
  FINANCE: {
    analyticsPermission: PERMISSIONS.ANALYTICS_FINANCE_READ,
    originPermissions: [
      PERMISSIONS.FINANCE_DASHBOARD_READ,
      PERMISSIONS.PAYABLE_READ,
      PERMISSIONS.RECEIVABLE_READ,
    ],
    label: 'Financeiro',
  },
  ACCOUNTING: {
    analyticsPermission: PERMISSIONS.ANALYTICS_FINANCE_READ,
    originPermissions: [PERMISSIONS.ACCOUNTING_ENTRIES_READ, PERMISSIONS.ACCOUNTING_REPORTS_READ],
    label: 'Contabilidade',
  },
  INVENTORY: {
    analyticsPermission: PERMISSIONS.ANALYTICS_INVENTORY_READ,
    originPermissions: [PERMISSIONS.INVENTORY_READ, PERMISSIONS.STOCK_MOVEMENTS_READ],
    label: 'Estoque',
  },
  PURCHASING: {
    analyticsPermission: PERMISSIONS.ANALYTICS_INVENTORY_READ,
    originPermissions: [PERMISSIONS.PURCHASE_ORDERS_READ, PERMISSIONS.GOODS_RECEIPTS_READ],
    label: 'Compras',
  },
  PRODUCTION: {
    analyticsPermission: PERMISSIONS.ANALYTICS_PRODUCTION_READ,
    originPermissions: [PERMISSIONS.PRODUCTION_ORDERS_READ, PERMISSIONS.PRODUCTION_DASHBOARD_READ],
    label: 'Produção',
  },
  LOGISTICS: {
    analyticsPermission: PERMISSIONS.ANALYTICS_LOGISTICS_READ,
    originPermissions: [PERMISSIONS.LOADS_READ, PERMISSIONS.DELIVERIES_READ],
    label: 'Logística',
  },
  PROJECTS: {
    analyticsPermission: PERMISSIONS.ANALYTICS_PROJECTS_READ,
    originPermissions: [PERMISSIONS.PROJECTS_PROJECTS_READ, PERMISSIONS.PROJECTS_DASHBOARD_READ],
    label: 'Projetos',
  },
  CONTRACTS: {
    analyticsPermission: PERMISSIONS.ANALYTICS_PROJECTS_READ,
    originPermissions: [PERMISSIONS.CONTRACTS_CONTRACTS_READ, PERMISSIONS.CONTRACTS_OBLIGATIONS_READ],
    label: 'Contratos',
  },
  HR: {
    analyticsPermission: PERMISSIONS.ANALYTICS_HR_READ,
    originPermissions: [PERMISSIONS.HR_EMPLOYEES_READ, PERMISSIONS.HR_REPORTS_READ],
    label: 'RH',
  },
  FISCAL: {
    analyticsPermission: PERMISSIONS.ANALYTICS_FISCAL_READ,
    originPermissions: [PERMISSIONS.FISCAL_DOCUMENTS_READ, PERMISSIONS.FISCAL_APURATION_READ],
    label: 'Fiscal',
  },
};

export const ANALYTICS_SOURCE_EVENT_TO_DOMAINS: Record<string, readonly AnalyticsDomainCode[]> = {
  // Commercial
  [EVENT_TYPES.QUOTATION_CREATED]: ['COMMERCIAL'],
  [EVENT_TYPES.QUOTATION_APPROVED]: ['COMMERCIAL'],
  [EVENT_TYPES.QUOTATION_REJECTED]: ['COMMERCIAL'],
  [EVENT_TYPES.QUOTATION_CONVERTED]: ['COMMERCIAL'],
  [EVENT_TYPES.QUOTATION_CANCELLED]: ['COMMERCIAL'],
  [EVENT_TYPES.SALES_ORDER_CREATED]: ['COMMERCIAL'],
  [EVENT_TYPES.SALES_ORDER_APPROVED]: ['COMMERCIAL'],
  [EVENT_TYPES.SALES_ORDER_CONFIRMED]: ['COMMERCIAL'],
  [EVENT_TYPES.SALES_ORDER_FULFILLMENT]: ['COMMERCIAL', 'INVENTORY'],
  [EVENT_TYPES.SALES_ORDER_COMPLETED]: ['COMMERCIAL'],
  [EVENT_TYPES.SALES_ORDER_CANCELLED]: ['COMMERCIAL'],
  // CRM
  [EVENT_TYPES.CRM_LEAD_CREATED]: ['CRM'],
  [EVENT_TYPES.CRM_LEAD_QUALIFIED]: ['CRM'],
  [EVENT_TYPES.CRM_LEAD_CONVERTED]: ['CRM'],
  [EVENT_TYPES.CRM_OPPORTUNITY_CREATED]: ['CRM'],
  [EVENT_TYPES.CRM_OPPORTUNITY_STAGE_CHANGED]: ['CRM'],
  [EVENT_TYPES.CRM_OPPORTUNITY_WON]: ['CRM', 'COMMERCIAL'],
  [EVENT_TYPES.CRM_OPPORTUNITY_LOST]: ['CRM'],
  [EVENT_TYPES.CRM_OPPORTUNITY_CONVERTED_TO_SALE]: ['CRM', 'COMMERCIAL'],
  // Finance & Accounting
  [EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED]: ['FINANCE'],
  [EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED]: ['FINANCE'],
  [EVENT_TYPES.FINANCE_PAYMENT_POSTED]: ['FINANCE'],
  [EVENT_TYPES.FINANCE_RECEIPT_POSTED]: ['FINANCE'],
  [EVENT_TYPES.FINANCE_TRANSFER_POSTED]: ['FINANCE'],
  [EVENT_TYPES.FINANCE_REVERSAL_POSTED]: ['FINANCE'],
  [EVENT_TYPES.ACCOUNTING_ENTRY_POSTED]: ['ACCOUNTING'],
  [EVENT_TYPES.ACCOUNTING_ENTRY_REVERSED]: ['ACCOUNTING'],
  [EVENT_TYPES.ACCOUNTING_PERIOD_CLOSED]: ['ACCOUNTING'],
  [EVENT_TYPES.ACCOUNTING_FISCAL_YEAR_CLOSED]: ['ACCOUNTING'],
  // Inventory & Purchasing
  [EVENT_TYPES.INVENTORY_STOCK_RECEIVED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_STOCK_RESERVED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_STOCK_RELEASED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_STOCK_DISPATCHED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_STOCK_ADJUSTED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED]: ['INVENTORY'],
  [EVENT_TYPES.INVENTORY_TRANSFER_RECEIVED]: ['INVENTORY'],
  [EVENT_TYPES.PURCHASING_PO_CREATED]: ['PURCHASING'],
  [EVENT_TYPES.PURCHASING_PO_APPROVED]: ['PURCHASING'],
  [EVENT_TYPES.PURCHASING_PO_RECEIVED]: ['PURCHASING', 'INVENTORY'],
  [EVENT_TYPES.FULFILLMENT_PICKING_COMPLETED]: ['INVENTORY'],
  [EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED]: ['INVENTORY', 'COMMERCIAL'],
  // Production
  [EVENT_TYPES.PRODUCTION_ORDER_RELEASED]: ['PRODUCTION'],
  [EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED]: ['PRODUCTION', 'INVENTORY'],
  [EVENT_TYPES.PRODUCTION_FG_RECEIVED]: ['PRODUCTION', 'INVENTORY'],
  [EVENT_TYPES.PRODUCTION_ORDER_COMPLETED]: ['PRODUCTION'],
  [EVENT_TYPES.PRODUCTION_ORDER_CANCELLED]: ['PRODUCTION'],
  [EVENT_TYPES.MRP_RUN_COMPLETED]: ['PRODUCTION'],
  // Logistics
  [EVENT_TYPES.LOGISTICS_LOAD_RELEASED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_LOAD_COMPLETED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_TRIP_STARTED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_TRIP_COMPLETED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_DELIVERY_CONFIRMED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_OCCURRENCE_RECORDED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_FREIGHT_COST_READY]: ['LOGISTICS', 'FINANCE'],
  [EVENT_TYPES.LOGISTICS_REVERSE_APPROVED]: ['LOGISTICS'],
  [EVENT_TYPES.LOGISTICS_REVERSE_RECEIVED]: ['LOGISTICS', 'INVENTORY'],
  // Projects & Contracts
  [EVENT_TYPES.PROJECTS_PROJECT_CREATED]: ['PROJECTS'],
  [EVENT_TYPES.PROJECTS_PROJECT_STARTED]: ['PROJECTS'],
  [EVENT_TYPES.PROJECTS_PROJECT_COMPLETED]: ['PROJECTS'],
  [EVENT_TYPES.PROJECTS_BUDGET_REVISED]: ['PROJECTS'],
  [EVENT_TYPES.PROJECTS_TIMESHEET_APPROVED]: ['PROJECTS'],
  [EVENT_TYPES.CONTRACTS_CONTRACT_APPROVED]: ['CONTRACTS'],
  [EVENT_TYPES.CONTRACTS_CONTRACT_ACTIVATED]: ['CONTRACTS'],
  [EVENT_TYPES.CONTRACTS_OBLIGATION_OVERDUE]: ['CONTRACTS'],
  [EVENT_TYPES.CONTRACTS_AMENDMENT_APPROVED]: ['CONTRACTS'],
  [EVENT_TYPES.CONTRACTS_CONTRACT_RENEWED]: ['CONTRACTS'],
  // HR
  [EVENT_TYPES.HR_EMPLOYEE_CREATED]: ['HR'],
  [EVENT_TYPES.HR_EMPLOYEE_UPDATED]: ['HR'],
  [EVENT_TYPES.HR_EMPLOYEE_ADMITTED]: ['HR'],
  [EVENT_TYPES.HR_EMPLOYEE_TERMINATED]: ['HR'],
  [EVENT_TYPES.HR_EMPLOYEE_MOVED]: ['HR'],
  [EVENT_TYPES.HR_LEAVE_REQUESTED]: ['HR'],
  [EVENT_TYPES.HR_LEAVE_APPROVED]: ['HR'],
  [EVENT_TYPES.HR_VACATION_APPROVED]: ['HR'],
  [EVENT_TYPES.HR_RECRUITMENT_OPENED]: ['HR'],
  [EVENT_TYPES.HR_RECRUITMENT_COMPLETED]: ['HR'],
  // Fiscal
  [EVENT_TYPES.FISCAL_DOCUMENT_PREPARED]: ['FISCAL'],
  [EVENT_TYPES.FISCAL_DOCUMENT_AUTHORIZED]: ['FISCAL'],
  [EVENT_TYPES.FISCAL_DOCUMENT_CANCELLED]: ['FISCAL'],
  [EVENT_TYPES.FISCAL_DOCUMENT_VOIDED]: ['FISCAL'],
  [EVENT_TYPES.FISCAL_APURATION_COMPLETED]: ['FISCAL'],
  [EVENT_TYPES.FISCAL_OBLIGATION_CREATED]: ['FISCAL', 'FINANCE'],
};

export function resolveDomainsForOutboxEvent(eventType: string): AnalyticsDomainCode[] {
  const mapped = ANALYTICS_SOURCE_EVENT_TO_DOMAINS[eventType];
  if (mapped && mapped.length > 0) {
    return [...mapped];
  }
  const prefix = eventType.split('.')[0]?.toUpperCase();
  if (prefix === 'COMMERCIAL' || prefix === 'QUOTATION' || prefix === 'SALES_ORDER') {
    return ['COMMERCIAL'];
  }
  if (prefix === 'CRM') return ['CRM'];
  if (prefix === 'FINANCE') return ['FINANCE'];
  if (prefix === 'ACCOUNTING') return ['ACCOUNTING'];
  if (prefix === 'INVENTORY' || prefix === 'FULFILLMENT') return ['INVENTORY'];
  if (prefix === 'PURCHASING') return ['PURCHASING'];
  if (prefix === 'PRODUCTION' || prefix === 'MRP') return ['PRODUCTION'];
  if (prefix === 'LOGISTICS') return ['LOGISTICS'];
  if (prefix === 'PROJECTS') return ['PROJECTS'];
  if (prefix === 'CONTRACTS') return ['CONTRACTS'];
  if (prefix === 'HR') return ['HR'];
  if (prefix === 'FISCAL') return ['FISCAL'];
  return [];
}

export function isValidAnalyticsDomain(value: string): value is AnalyticsDomainCode {
  return (ANALYTICS_DOMAINS as readonly string[]).includes(value);
}
