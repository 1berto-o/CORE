import { CoreModuleCode, DeploymentModeCode, PlanLimitsConfig } from '@core/contracts';
import { PlatformModuleCategory } from '@prisma/client';

export interface CanonicalModuleDefinition {
  code: CoreModuleCode;
  name: string;
  description: string;
  category: PlatformModuleCategory;
  isCore: boolean;
  minCoreVersion: string;
  defaultEnabled: boolean;
  sortOrder: number;
  features: string[];
  dependencies: CoreModuleCode[];
}

export interface CanonicalPlanDefinition {
  code: string;
  name: string;
  description: string;
  deploymentMode: DeploymentModeCode;
  trialDays: number;
  sortOrder: number;
  limits: PlanLimitsConfig;
  moduleCodes: CoreModuleCode[];
}

export const CANONICAL_CORE_MODULES: readonly CanonicalModuleDefinition[] = [
  {
    code: 'CORE_ADMIN',
    name: 'Núcleo Administrativo & RBAC',
    description:
      'Organizações, empresas, filiais, usuários, papéis RBAC, auditoria, arquivos e configurações.',
    category: 'CORE',
    isCore: true,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 10,
    features: ['organizations', 'companies', 'branches', 'users', 'rbac', 'audit', 'settings'],
    dependencies: [],
  },
  {
    code: 'COMMERCIAL',
    name: 'Comercial & Vendas',
    description: 'Parceiros, catálogo de produtos/serviços, tabelas de preço, orçamentos e pedidos.',
    category: 'COMMERCIAL',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 20,
    features: ['partners', 'catalog', 'price_lists', 'payment_terms', 'quotations', 'sales_orders'],
    dependencies: ['CORE_ADMIN'],
  },
  {
    code: 'CRM',
    name: 'CRM & Pipeline Comercial',
    description: 'Leads, funil Kanban, oportunidades, atividades, equipes e motivos de fechamento.',
    category: 'COMMERCIAL',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 30,
    features: ['leads', 'pipeline', 'opportunities', 'activities', 'teams'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL'],
  },
  {
    code: 'INVENTORY',
    name: 'Estoque & Armazéns',
    description: 'Armazéns, saldos, movimentações, reservas, transferências e inventários cíclicos.',
    category: 'OPERATIONS',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 40,
    features: ['warehouses', 'balances', 'movements', 'reservations', 'transfers', 'counts'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL'],
  },
  {
    code: 'PURCHASING',
    name: 'Compras & Expedição',
    description: 'Solicitações, pedidos de compra, recebimentos, separação e expedições.',
    category: 'OPERATIONS',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 50,
    features: ['purchase_requests', 'purchase_orders', 'goods_receipts', 'picking', 'shipments'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL', 'INVENTORY'],
  },
  {
    code: 'FINANCE',
    name: 'Financeiro & Tesouraria',
    description:
      'Contas a pagar e receber, liquidações, contas financeiras, razão financeiro e conciliação.',
    category: 'FINANCE_ACCOUNTING',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 60,
    features: ['payables', 'receivables', 'settlements', 'bank_accounts', 'reconciliation'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL'],
  },
  {
    code: 'PRODUCTION',
    name: 'Produção & MRP',
    description: 'Estruturas BOM, roteiros, centros de trabalho, ordens de produção e MRP.',
    category: 'OPERATIONS',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 70,
    features: ['bom', 'routings', 'work_centers', 'production_orders', 'mrp'],
    dependencies: ['CORE_ADMIN', 'INVENTORY'],
  },
  {
    code: 'LOGISTICS',
    name: 'Logística & Transportes',
    description:
      'Transportadoras, frota, motoristas, fretes, cargas, viagens, rastreamento e reversa.',
    category: 'OPERATIONS',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 80,
    features: ['carriers', 'fleet', 'freight_tables', 'loads', 'trips', 'pod', 'reverse_logistics'],
    dependencies: ['CORE_ADMIN', 'INVENTORY'],
  },
  {
    code: 'PROJECTS',
    name: 'Projetos & Apontamentos',
    description: 'Portfólios, programas, projetos, tarefas, apontamentos e acompanhamento.',
    category: 'OPERATIONS',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 90,
    features: ['portfolios', 'programs', 'projects', 'tasks', 'timesheets'],
    dependencies: ['CORE_ADMIN'],
  },
  {
    code: 'CONTRACTS',
    name: 'Contratos & Obrigações',
    description: 'Ciclo de vida contratual, aditivos, renovações, marcos e obrigações.',
    category: 'GOVERNANCE',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 100,
    features: ['contracts', 'addenda', 'obligations', 'renewals'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL'],
  },
  {
    code: 'HR',
    name: 'Recursos Humanos',
    description: 'Colaboradores, departamentos, cargos, escalas, férias, ausências e recrutamento.',
    category: 'PEOPLE',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 110,
    features: ['employees', 'departments', 'positions', 'leaves', 'recruitment', 'competencies'],
    dependencies: ['CORE_ADMIN'],
  },
  {
    code: 'WORKFLOW',
    name: 'BPM & Workflows',
    description: 'Modelador de fluxos, instâncias, central de tarefas, aprovações e SLA.',
    category: 'GOVERNANCE',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 120,
    features: ['definitions', 'instances', 'tasks', 'approvals', 'sla'],
    dependencies: ['CORE_ADMIN'],
  },
  {
    code: 'ACCOUNTING',
    name: 'Contabilidade & Razão Geral',
    description: 'Plano de contas, exercícios, diários, lançamentos, balancete, DRE, balanço e fechamento.',
    category: 'FINANCE_ACCOUNTING',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 130,
    features: ['charts', 'fiscal_years', 'journals', 'entries', 'closing', 'dre_balance'],
    dependencies: ['CORE_ADMIN', 'FINANCE'],
  },
  {
    code: 'FISCAL',
    name: 'Fiscal & Tributário',
    description: 'Perfis tributários, regras fiscais, motor de cálculo, documentos, apurações e obrigações.',
    category: 'FINANCE_ACCOUNTING',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 140,
    features: ['profiles', 'tax_rules', 'tax_calculator', 'documents', 'apuration', 'obligations'],
    dependencies: ['CORE_ADMIN', 'COMMERCIAL', 'ACCOUNTING'],
  },
  {
    code: 'INTEGRATIONS',
    name: 'Integrações & API Pública',
    description: 'Apps M2M, credenciais OAuth2/API Key, webhooks assinados com DLQ e conectores.',
    category: 'INTEGRATION_BI',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 150,
    features: ['apps', 'credentials', 'webhooks', 'inbound_events', 'connectors', 'public_api'],
    dependencies: ['CORE_ADMIN'],
  },
  {
    code: 'ANALYTICS',
    name: 'BI & Analytics',
    description: 'Painel executivo, painéis setoriais, data marts desacoplados, drill-down e exportação CSV.',
    category: 'INTEGRATION_BI',
    isCore: false,
    minCoreVersion: '1.0.0',
    defaultEnabled: true,
    sortOrder: 160,
    features: ['executive_dashboard', 'domain_dashboards', 'analytical_reports', 'csv_export', 'reconciliation'],
    dependencies: ['CORE_ADMIN'],
  },
];

export const CANONICAL_PLATFORM_PLANS: readonly CanonicalPlanDefinition[] = [
  {
    code: 'CORE_STARTER',
    name: 'CORE Starter SaaS',
    description: 'Pacote inicial SaaS com Comercial, Estoque, Financeiro, CRM e Analytics essencial.',
    deploymentMode: 'SAAS',
    trialDays: 14,
    sortOrder: 10,
    limits: {
      maxUsers: 15,
      maxCompanies: 2,
      maxBranches: 4,
      maxIntegrationApps: 3,
    },
    moduleCodes: ['CORE_ADMIN', 'COMMERCIAL', 'CRM', 'INVENTORY', 'FINANCE', 'ANALYTICS'],
  },
  {
    code: 'CORE_BUSINESS',
    name: 'CORE Business SaaS',
    description: 'Operação empresarial integrada multiempresa com Compras, Contábil, RH, Projetos e Integrações.',
    deploymentMode: 'SAAS',
    trialDays: 14,
    sortOrder: 20,
    limits: {
      maxUsers: 100,
      maxCompanies: 10,
      maxBranches: 25,
      maxIntegrationApps: 15,
    },
    moduleCodes: [
      'CORE_ADMIN',
      'COMMERCIAL',
      'CRM',
      'INVENTORY',
      'PURCHASING',
      'FINANCE',
      'LOGISTICS',
      'PROJECTS',
      'CONTRACTS',
      'HR',
      'WORKFLOW',
      'ACCOUNTING',
      'FISCAL',
      'INTEGRATIONS',
      'ANALYTICS',
    ],
  },
  {
    code: 'CORE_ENTERPRISE',
    name: 'CORE Enterprise Suite',
    description:
      'Suíte completa incluindo Manufatura/MRP e suporte a instalações Enterprise Dedicadas com licença assinada.',
    deploymentMode: 'ENTERPRISE_DEDICATED',
    trialDays: 30,
    sortOrder: 30,
    limits: {
      maxUsers: null,
      maxCompanies: null,
      maxBranches: null,
      maxIntegrationApps: null,
    },
    moduleCodes: CANONICAL_CORE_MODULES.map((m) => m.code),
  },
];
