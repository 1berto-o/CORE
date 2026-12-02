/** Shared contracts between API, Worker and Web */

export const PERMISSIONS = {
  ORGANIZATIONS_READ: 'organizations.read',
  ORGANIZATIONS_CREATE: 'organizations.create',
  ORGANIZATIONS_UPDATE: 'organizations.update',
  ORGANIZATIONS_DISABLE: 'organizations.disable',
  COMPANIES_READ: 'companies.read',
  COMPANIES_CREATE: 'companies.create',
  COMPANIES_UPDATE: 'companies.update',
  COMPANIES_DISABLE: 'companies.disable',
  BRANCHES_READ: 'branches.read',
  BRANCHES_CREATE: 'branches.create',
  BRANCHES_UPDATE: 'branches.update',
  BRANCHES_DISABLE: 'branches.disable',
  USERS_READ: 'users.read',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_DISABLE: 'users.disable',
  ROLES_MANAGE: 'roles.manage',
  ROLES_READ: 'roles.read',
  AUDIT_READ: 'audit.read',
  SETTINGS_MANAGE: 'settings.manage',
  SETTINGS_READ: 'settings.read',
  FILES_READ: 'files.read',
  FILES_UPLOAD: 'files.upload',
  FILES_DELETE: 'files.delete',
  DASHBOARD_READ: 'dashboard.read',

  PARTNERS_READ: 'partners.read',
  PARTNERS_CREATE: 'partners.create',
  PARTNERS_UPDATE: 'partners.update',
  PARTNERS_DISABLE: 'partners.disable',
  CUSTOMERS_READ: 'customers.read',
  CUSTOMERS_CREATE: 'customers.create',
  CUSTOMERS_UPDATE: 'customers.update',
  CUSTOMERS_DISABLE: 'customers.disable',
  SUPPLIERS_READ: 'suppliers.read',
  SUPPLIERS_CREATE: 'suppliers.create',
  SUPPLIERS_UPDATE: 'suppliers.update',
  SUPPLIERS_DISABLE: 'suppliers.disable',
  PRODUCTS_READ: 'products.read',
  PRODUCTS_CREATE: 'products.create',
  PRODUCTS_UPDATE: 'products.update',
  PRODUCTS_DISABLE: 'products.disable',
  PRODUCTS_MANAGE_PRICES: 'products.manage_prices',
  CATEGORIES_MANAGE: 'categories.manage',
  UNITS_MANAGE: 'units.manage',
  PRICE_LISTS_READ: 'price_lists.read',
  PRICE_LISTS_MANAGE: 'price_lists.manage',
  PAYMENT_TERMS_READ: 'payment_terms.read',
  PAYMENT_TERMS_MANAGE: 'payment_terms.manage',
  QUOTATIONS_READ: 'quotations.read',
  QUOTATIONS_CREATE: 'quotations.create',
  QUOTATIONS_UPDATE: 'quotations.update',
  QUOTATIONS_APPROVE: 'quotations.approve',
  QUOTATIONS_REJECT: 'quotations.reject',
  QUOTATIONS_CONVERT: 'quotations.convert',
  QUOTATIONS_CANCEL: 'quotations.cancel',
  SALES_ORDERS_READ: 'sales_orders.read',
  SALES_ORDERS_CREATE: 'sales_orders.create',
  SALES_ORDERS_UPDATE: 'sales_orders.update',
  SALES_ORDERS_APPROVE: 'sales_orders.approve',
  SALES_ORDERS_CONFIRM: 'sales_orders.confirm',
  SALES_ORDERS_CANCEL: 'sales_orders.cancel',
  COMMERCIAL_DISCOUNT: 'commercial.discount',
  FINANCE_DASHBOARD_READ: 'finance.dashboard.read',
  FINANCE_ACCOUNTS_READ: 'finance_accounts.read',
  FINANCE_ACCOUNTS_MANAGE: 'finance_accounts.manage',
  FINANCE_CATEGORIES_MANAGE: 'finance_categories.manage',
  COST_CENTERS_MANAGE: 'cost_centers.manage',
  PAYABLE_READ: 'payables.read',
  PAYABLE_CREATE: 'payables.create',
  PAYABLE_UPDATE: 'payables.update',
  PAYABLE_PAY: 'payables.pay',
  PAYABLE_CANCEL: 'payables.cancel',
  RECEIVABLE_READ: 'receivables.read',
  RECEIVABLE_CREATE: 'receivables.create',
  RECEIVABLE_UPDATE: 'receivables.update',
  RECEIVABLE_RECEIVE: 'receivables.receive',
  RECEIVABLE_CANCEL: 'receivables.cancel',
  FINANCE_TRANSFERS_MANAGE: 'finance_transfers.manage',
  FINANCE_LEDGER_READ: 'finance_ledger.read',
  FINANCE_RECONCILE: 'finance.reconcile',
  FINANCE_REPORTS_READ: 'finance.reports.read',
  FINANCE_REVERSAL: 'finance.reversal',

  WAREHOUSES_READ: 'warehouses.read',
  WAREHOUSES_CREATE: 'warehouses.create',
  WAREHOUSES_UPDATE: 'warehouses.update',
  WAREHOUSES_DISABLE: 'warehouses.disable',
  WAREHOUSE_LOCATIONS_MANAGE: 'warehouse_locations.manage',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_ADJUST: 'inventory.adjust',
  STOCK_MOVEMENTS_READ: 'stock_movements.read',
  STOCK_RESERVATIONS_READ: 'stock_reservations.read',
  STOCK_RESERVATIONS_MANAGE: 'stock_reservations.manage',
  STOCK_TRANSFERS_READ: 'stock_transfers.read',
  STOCK_TRANSFERS_CREATE: 'stock_transfers.create',
  STOCK_TRANSFERS_APPROVE: 'stock_transfers.approve',
  STOCK_TRANSFERS_DISPATCH: 'stock_transfers.dispatch',
  STOCK_TRANSFERS_RECEIVE: 'stock_transfers.receive',
  STOCK_TRANSFERS_CANCEL: 'stock_transfers.cancel',
  INVENTORY_COUNTS_READ: 'inventory_counts.read',
  INVENTORY_COUNTS_CREATE: 'inventory_counts.create',
  INVENTORY_COUNTS_COUNT: 'inventory_counts.count',
  INVENTORY_COUNTS_APPROVE: 'inventory_counts.approve',
  PURCHASE_REQUESTS_READ: 'purchase_requests.read',
  PURCHASE_REQUESTS_CREATE: 'purchase_requests.create',
  PURCHASE_REQUESTS_UPDATE: 'purchase_requests.update',
  PURCHASE_REQUESTS_APPROVE: 'purchase_requests.approve',
  PURCHASE_ORDERS_READ: 'purchase_orders.read',
  PURCHASE_ORDERS_CREATE: 'purchase_orders.create',
  PURCHASE_ORDERS_UPDATE: 'purchase_orders.update',
  PURCHASE_ORDERS_APPROVE: 'purchase_orders.approve',
  PURCHASE_ORDERS_SEND: 'purchase_orders.send',
  PURCHASE_ORDERS_CANCEL: 'purchase_orders.cancel',
  GOODS_RECEIPTS_READ: 'goods_receipts.read',
  GOODS_RECEIPTS_CREATE: 'goods_receipts.create',
  GOODS_RECEIPTS_CONFIRM: 'goods_receipts.confirm',
  PICKING_READ: 'picking.read',
  PICKING_CREATE: 'picking.create',
  PICKING_COMPLETE: 'picking.complete',
  SHIPMENTS_READ: 'shipments.read',
  SHIPMENTS_CREATE: 'shipments.create',
  SHIPMENTS_CONFIRM: 'shipments.confirm',

  // Production / Engineering / MRP (Execução 05)
  PRODUCTION_DASHBOARD_READ: 'production.dashboard.read',
  BOM_READ: 'bom.read',
  BOM_MANAGE: 'bom.manage',
  BOM_APPROVE: 'bom.approve',
  ROUTING_READ: 'routing.read',
  ROUTING_MANAGE: 'routing.manage',
  WORK_CENTERS_READ: 'work_centers.read',
  WORK_CENTERS_MANAGE: 'work_centers.manage',
  PRODUCTION_ORDERS_READ: 'production_orders.read',
  PRODUCTION_ORDERS_CREATE: 'production_orders.create',
  PRODUCTION_ORDERS_PLAN: 'production_orders.plan',
  PRODUCTION_ORDERS_RELEASE: 'production_orders.release',
  PRODUCTION_ORDERS_EXECUTE: 'production_orders.execute',
  PRODUCTION_ORDERS_COMPLETE: 'production_orders.complete',
  PRODUCTION_ORDERS_CANCEL: 'production_orders.cancel',
  PRODUCTION_REPORTING: 'production.reporting',
  PRODUCTION_CONSUME: 'production.consume',
  PRODUCTION_COSTS_READ: 'production.costs.read',
  MRP_READ: 'mrp.read',
  MRP_RUN: 'mrp.run',
  MRP_APPROVE: 'mrp.approve',

  // Logistics / Transport (Execução 06)
  LOGISTICS_DASHBOARD_READ: 'logistics.dashboard.read',
  CARRIERS_READ: 'carriers.read',
  CARRIERS_MANAGE: 'carriers.manage',
  FLEET_READ: 'fleet.read',
  FLEET_MANAGE: 'fleet.manage',
  DRIVERS_READ: 'drivers.read',
  DRIVERS_MANAGE: 'drivers.manage',
  FREIGHT_TABLES_READ: 'freight_tables.read',
  FREIGHT_TABLES_MANAGE: 'freight_tables.manage',
  FREIGHT_QUOTES_READ: 'freight_quotes.read',
  FREIGHT_QUOTES_MANAGE: 'freight_quotes.manage',
  LOADS_READ: 'loads.read',
  LOADS_CREATE: 'loads.create',
  LOADS_PLAN: 'loads.plan',
  LOADS_RELEASE: 'loads.release',
  LOADS_EXECUTE: 'loads.execute',
  LOADS_COMPLETE: 'loads.complete',
  LOADS_CANCEL: 'loads.cancel',
  TRIPS_READ: 'trips.read',
  TRIPS_MANAGE: 'trips.manage',
  ROUTES_READ: 'routes.read',
  ROUTES_MANAGE: 'routes.manage',
  DELIVERIES_READ: 'deliveries.read',
  DELIVERIES_CONFIRM: 'deliveries.confirm',
  LOGISTICS_EVENTS_READ: 'logistics.events.read',
  LOGISTICS_EVENTS_RECORD: 'logistics.events.record',
  OCCURRENCES_READ: 'occurrences.read',
  OCCURRENCES_MANAGE: 'occurrences.manage',
  REVERSE_LOGISTICS_READ: 'reverse_logistics.read',
  REVERSE_LOGISTICS_MANAGE: 'reverse_logistics.manage',
  REVERSE_LOGISTICS_APPROVE: 'reverse_logistics.approve',
  LOGISTICS_COSTS_READ: 'logistics.costs.read',

  // CRM (Execução 07)
  CRM_DASHBOARD_READ: 'crm.dashboard.read',
  CRM_LEADS_READ: 'crm.leads.read',
  CRM_LEADS_CREATE: 'crm.leads.create',
  CRM_LEADS_UPDATE: 'crm.leads.update',
  CRM_LEADS_QUALIFY: 'crm.leads.qualify',
  CRM_LEADS_ASSIGN: 'crm.leads.assign',
  CRM_LEADS_CONVERT: 'crm.leads.convert',
  CRM_LEADS_ARCHIVE: 'crm.leads.archive',
  CRM_OPPORTUNITIES_READ: 'crm.opportunities.read',
  CRM_OPPORTUNITIES_CREATE: 'crm.opportunities.create',
  CRM_OPPORTUNITIES_UPDATE: 'crm.opportunities.update',
  CRM_OPPORTUNITIES_ASSIGN: 'crm.opportunities.assign',
  CRM_OPPORTUNITIES_MOVE: 'crm.opportunities.move',
  CRM_OPPORTUNITIES_WIN: 'crm.opportunities.win',
  CRM_OPPORTUNITIES_LOSE: 'crm.opportunities.lose',
  CRM_OPPORTUNITIES_CONVERT: 'crm.opportunities.convert',
  CRM_PIPELINE_READ: 'crm.pipeline.read',
  CRM_PIPELINE_MANAGE: 'crm.pipeline.manage',
  CRM_ACTIVITIES_READ: 'crm.activities.read',
  CRM_ACTIVITIES_MANAGE: 'crm.activities.manage',
  CRM_TEAMS_READ: 'crm.teams.read',
  CRM_TEAMS_MANAGE: 'crm.teams.manage',
  CRM_REASONS_MANAGE: 'crm.reasons.manage',
  CRM_REPORTS_READ: 'crm.reports.read',

  // Projects (Execução 08)
  PROJECTS_DASHBOARD_READ: 'projects.dashboard.read',
  PROJECTS_PORTFOLIOS_READ: 'projects.portfolios.read',
  PROJECTS_PORTFOLIOS_MANAGE: 'projects.portfolios.manage',
  PROJECTS_PROJECTS_READ: 'projects.projects.read',
  PROJECTS_PROJECTS_CREATE: 'projects.projects.create',
  PROJECTS_PROJECTS_UPDATE: 'projects.projects.update',
  PROJECTS_PROJECTS_TRANSITION: 'projects.projects.transition',
  PROJECTS_WBS_MANAGE: 'projects.wbs.manage',
  PROJECTS_TASKS_READ: 'projects.tasks.read',
  PROJECTS_TASKS_MANAGE: 'projects.tasks.manage',
  PROJECTS_RESOURCES_READ: 'projects.resources.read',
  PROJECTS_RESOURCES_MANAGE: 'projects.resources.manage',
  PROJECTS_TIMESHEETS_READ: 'projects.timesheets.read',
  PROJECTS_TIMESHEETS_MANAGE: 'projects.timesheets.manage',
  PROJECTS_TIMESHEETS_APPROVE: 'projects.timesheets.approve',
  PROJECTS_BUDGETS_READ: 'projects.budgets.read',
  PROJECTS_BUDGETS_MANAGE: 'projects.budgets.manage',
  PROJECTS_RISKS_MANAGE: 'projects.risks.manage',
  PROJECTS_CHANGES_MANAGE: 'projects.changes.manage',
  PROJECTS_REPORTS_READ: 'projects.reports.read',

  // Contracts (Execução 08)
  CONTRACTS_DASHBOARD_READ: 'contracts.dashboard.read',
  CONTRACTS_CONTRACTS_READ: 'contracts.contracts.read',
  CONTRACTS_CONTRACTS_CREATE: 'contracts.contracts.create',
  CONTRACTS_CONTRACTS_UPDATE: 'contracts.contracts.update',
  CONTRACTS_CONTRACTS_TRANSITION: 'contracts.contracts.transition',
  CONTRACTS_OBLIGATIONS_READ: 'contracts.obligations.read',
  CONTRACTS_OBLIGATIONS_MANAGE: 'contracts.obligations.manage',
  CONTRACTS_DOCUMENTS_READ: 'contracts.documents.read',
  CONTRACTS_DOCUMENTS_MANAGE: 'contracts.documents.manage',
  CONTRACTS_AMENDMENTS_READ: 'contracts.amendments.read',
  CONTRACTS_AMENDMENTS_MANAGE: 'contracts.amendments.manage',
  CONTRACTS_AMENDMENTS_APPROVE: 'contracts.amendments.approve',
  CONTRACTS_APPROVALS_MANAGE: 'contracts.approvals.manage',
  CONTRACTS_REPORTS_READ: 'contracts.reports.read',

  // HR (Execução 09)
  HR_DASHBOARD_READ: 'hr.dashboard.read',
  HR_EMPLOYEES_READ: 'hr.employees.read',
  HR_EMPLOYEES_CREATE: 'hr.employees.create',
  HR_EMPLOYEES_UPDATE: 'hr.employees.update',
  HR_EMPLOYEES_DOCUMENTS_READ: 'hr.employees.documents.read',
  HR_EMPLOYEES_DOCUMENTS_MANAGE: 'hr.employees.documents.manage',
  HR_EMPLOYEES_COMPENSATION_READ: 'hr.employees.compensation.read',
  HR_RELATIONSHIPS_MANAGE: 'hr.relationships.manage',
  HR_DEPARTMENTS_READ: 'hr.departments.read',
  HR_DEPARTMENTS_MANAGE: 'hr.departments.manage',
  HR_POSITIONS_READ: 'hr.positions.read',
  HR_POSITIONS_MANAGE: 'hr.positions.manage',
  HR_SCHEDULES_READ: 'hr.schedules.read',
  HR_SCHEDULES_MANAGE: 'hr.schedules.manage',
  HR_ABSENCES_READ: 'hr.absences.read',
  HR_ABSENCES_REQUEST: 'hr.absences.request',
  HR_ABSENCES_APPROVE: 'hr.absences.approve',
  HR_VACATIONS_MANAGE: 'hr.vacations.manage',
  HR_COMPETENCIES_READ: 'hr.competencies.read',
  HR_COMPETENCIES_MANAGE: 'hr.competencies.manage',
  HR_DEVELOPMENT_MANAGE: 'hr.development.manage',
  HR_RECRUITMENT_READ: 'hr.recruitment.read',
  HR_RECRUITMENT_MANAGE: 'hr.recruitment.manage',
  HR_RECRUITMENT_APPROVE: 'hr.recruitment.approve',
  HR_ALLOCATIONS_READ: 'hr.allocations.read',
  HR_ALLOCATIONS_MANAGE: 'hr.allocations.manage',
  HR_REPORTS_READ: 'hr.reports.read',

  // BPM & Workflows (Execução 10)
  WORKFLOW_DASHBOARD_READ: 'workflow.dashboard.read',
  WORKFLOW_DEFINITIONS_READ: 'workflow.definitions.read',
  WORKFLOW_DEFINITIONS_CREATE: 'workflow.definitions.create',
  WORKFLOW_DEFINITIONS_UPDATE: 'workflow.definitions.update',
  WORKFLOW_DEFINITIONS_PUBLISH: 'workflow.definitions.publish',
  WORKFLOW_INSTANCES_READ: 'workflow.instances.read',
  WORKFLOW_INSTANCES_START: 'workflow.instances.start',
  WORKFLOW_INSTANCES_CANCEL: 'workflow.instances.cancel',
  WORKFLOW_INSTANCES_SUSPEND: 'workflow.instances.suspend',
  WORKFLOW_TASKS_READ: 'workflow.tasks.read',
  WORKFLOW_TASKS_CLAIM: 'workflow.tasks.claim',
  WORKFLOW_TASKS_COMPLETE: 'workflow.tasks.complete',
  WORKFLOW_TASKS_DELEGATE: 'workflow.tasks.delegate',
  WORKFLOW_APPROVALS_DECIDE: 'workflow.approvals.decide',
  WORKFLOW_NOTIFICATIONS_READ: 'workflow.notifications.read',
  WORKFLOW_REPORTS_READ: 'workflow.reports.read',
  WORKFLOW_ADMIN: 'workflow.admin',

  // Accounting & General Ledger (Execução 11)
  ACCOUNTING_DASHBOARD_READ: 'accounting.dashboard.read',
  ACCOUNTING_CHARTS_READ: 'accounting.charts.read',
  ACCOUNTING_CHARTS_MANAGE: 'accounting.charts.manage',
  ACCOUNTING_ACCOUNTS_READ: 'accounting.accounts.read',
  ACCOUNTING_ACCOUNTS_MANAGE: 'accounting.accounts.manage',
  ACCOUNTING_PERIODS_READ: 'accounting.periods.read',
  ACCOUNTING_PERIODS_MANAGE: 'accounting.periods.manage',
  ACCOUNTING_JOURNALS_READ: 'accounting.journals.read',
  ACCOUNTING_JOURNALS_MANAGE: 'accounting.journals.manage',
  ACCOUNTING_ENTRIES_READ: 'accounting.entries.read',
  ACCOUNTING_ENTRIES_CREATE: 'accounting.entries.create',
  ACCOUNTING_ENTRIES_UPDATE: 'accounting.entries.update',
  ACCOUNTING_ENTRIES_POST: 'accounting.entries.post',
  ACCOUNTING_ENTRIES_REVERSE: 'accounting.entries.reverse',
  ACCOUNTING_REPORTS_READ: 'accounting.reports.read',
  ACCOUNTING_INTEGRATIONS_READ: 'accounting.integrations.read',
  ACCOUNTING_INTEGRATIONS_MANAGE: 'accounting.integrations.manage',
  ACCOUNTING_INTEGRATIONS_REPROCESS: 'accounting.integrations.reprocess',
  ACCOUNTING_CLOSING_EXECUTE: 'accounting.closing.execute',
  ACCOUNTING_CLOSING_REOPEN: 'accounting.closing.reopen',
  ACCOUNTING_ADMIN: 'accounting.admin',

  // Brazilian Fiscal & Tax Management (Execução 12)
  FISCAL_DASHBOARD_READ: 'fiscal.dashboard.read',
  FISCAL_PROFILES_READ: 'fiscal.profiles.read',
  FISCAL_PROFILES_MANAGE: 'fiscal.profiles.manage',
  FISCAL_TABLES_READ: 'fiscal.tables.read',
  FISCAL_TABLES_MANAGE: 'fiscal.tables.manage',
  FISCAL_CATALOG_MANAGE: 'fiscal.catalog.manage',
  FISCAL_RULES_READ: 'fiscal.rules.read',
  FISCAL_RULES_MANAGE: 'fiscal.rules.manage',
  FISCAL_CALCULATE: 'fiscal.calculate',
  FISCAL_DOCUMENTS_READ: 'fiscal.documents.read',
  FISCAL_DOCUMENTS_CREATE: 'fiscal.documents.create',
  FISCAL_DOCUMENTS_PREPARE: 'fiscal.documents.prepare',
  FISCAL_DOCUMENTS_CANCEL: 'fiscal.documents.cancel',
  FISCAL_DOCUMENTS_VOID: 'fiscal.documents.void',
  FISCAL_PERIODS_READ: 'fiscal.periods.read',
  FISCAL_PERIODS_MANAGE: 'fiscal.periods.manage',
  FISCAL_PERIODS_CLOSE: 'fiscal.periods.close',
  FISCAL_PERIODS_REOPEN: 'fiscal.periods.reopen',
  FISCAL_APURATION_READ: 'fiscal.apuration.read',
  FISCAL_APURATION_RUN: 'fiscal.apuration.run',
  FISCAL_APURATION_ADJUST: 'fiscal.apuration.adjust',
  FISCAL_INTEGRATIONS_READ: 'fiscal.integrations.read',
  FISCAL_INTEGRATIONS_MANAGE: 'fiscal.integrations.manage',
  FISCAL_REPORTS_READ: 'fiscal.reports.read',
  FISCAL_OBLIGATIONS_READ: 'fiscal.obligations.read',
  FISCAL_OBLIGATIONS_MANAGE: 'fiscal.obligations.manage',

  // Integrations & Ecosystem Platform (Execução 13)
  INTEGRATIONS_DASHBOARD_READ: 'integrations.dashboard.read',
  INTEGRATIONS_APPS_READ: 'integrations.apps.read',
  INTEGRATIONS_APPS_MANAGE: 'integrations.apps.manage',
  INTEGRATIONS_WEBHOOKS_READ: 'integrations.webhooks.read',
  INTEGRATIONS_WEBHOOKS_MANAGE: 'integrations.webhooks.manage',
  INTEGRATIONS_CATALOG_READ: 'integrations.catalog.read',
  INTEGRATIONS_LOGS_READ: 'integrations.logs.read',
  INTEGRATIONS_CONNECTORS_READ: 'integrations.connectors.read',
  INTEGRATIONS_CONNECTORS_MANAGE: 'integrations.connectors.manage',

  // BI & Analytics (Execução 14)
  ANALYTICS_DASHBOARD_READ: 'analytics.dashboard.read',
  ANALYTICS_COMMERCIAL_READ: 'analytics.commercial.read',
  ANALYTICS_FINANCE_READ: 'analytics.finance.read',
  ANALYTICS_INVENTORY_READ: 'analytics.inventory.read',
  ANALYTICS_PRODUCTION_READ: 'analytics.production.read',
  ANALYTICS_LOGISTICS_READ: 'analytics.logistics.read',
  ANALYTICS_PROJECTS_READ: 'analytics.projects.read',
  ANALYTICS_HR_READ: 'analytics.hr.read',
  ANALYTICS_FISCAL_READ: 'analytics.fiscal.read',
  ANALYTICS_REPORTS_READ: 'analytics.reports.read',
  ANALYTICS_EXPORTS_RUN: 'analytics.exports.run',
  ANALYTICS_OPERATIONS_MANAGE: 'analytics.operations.manage',

  // Control Plane, Licensing & Provisioning (Execução 15)
  CONTROL_PLANE_TENANT_READ: 'control_plane.tenant.read',
  CONTROL_PLANE_DASHBOARD_READ: 'control_plane.dashboard.read',
  CONTROL_PLANE_CATALOG_READ: 'control_plane.catalog.read',
  CONTROL_PLANE_CATALOG_MANAGE: 'control_plane.catalog.manage',
  CONTROL_PLANE_PLANS_READ: 'control_plane.plans.read',
  CONTROL_PLANE_PLANS_MANAGE: 'control_plane.plans.manage',
  CONTROL_PLANE_SUBSCRIPTIONS_READ: 'control_plane.subscriptions.read',
  CONTROL_PLANE_SUBSCRIPTIONS_MANAGE: 'control_plane.subscriptions.manage',
  CONTROL_PLANE_LICENSES_READ: 'control_plane.licenses.read',
  CONTROL_PLANE_LICENSES_MANAGE: 'control_plane.licenses.manage',
  CONTROL_PLANE_INSTALLATIONS_READ: 'control_plane.installations.read',
  CONTROL_PLANE_INSTALLATIONS_MANAGE: 'control_plane.installations.manage',
  CONTROL_PLANE_AUDIT_READ: 'control_plane.audit.read',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const PLATFORM_ONLY_PERMISSIONS: readonly PermissionCode[] = [
  PERMISSIONS.CONTROL_PLANE_DASHBOARD_READ,
  PERMISSIONS.CONTROL_PLANE_CATALOG_READ,
  PERMISSIONS.CONTROL_PLANE_CATALOG_MANAGE,
  PERMISSIONS.CONTROL_PLANE_PLANS_READ,
  PERMISSIONS.CONTROL_PLANE_PLANS_MANAGE,
  PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_READ,
  PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_MANAGE,
  PERMISSIONS.CONTROL_PLANE_LICENSES_READ,
  PERMISSIONS.CONTROL_PLANE_LICENSES_MANAGE,
  PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_READ,
  PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_MANAGE,
  PERMISSIONS.CONTROL_PLANE_AUDIT_READ,
] as const;

const PLATFORM_ONLY_SET = new Set<PermissionCode>(PLATFORM_ONLY_PERMISSIONS);
export const TENANT_ALL_PERMISSIONS: readonly PermissionCode[] = ALL_PERMISSIONS.filter(
  (p) => !PLATFORM_ONLY_SET.has(p),
);

export const SYSTEM_ROLES = {
  PLATFORM_ADMIN: 'platform_admin',
  ORG_ADMIN: 'org_admin',
  COMPANY_ADMIN: 'company_admin',
  BRANCH_MANAGER: 'branch_manager',
  VIEWER: 'viewer',
} as const;

export type SystemRoleCode = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];

export const EVENT_TYPES = {
  AUDIT_RECORDED: 'audit.recorded',
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  ORGANIZATION_CREATED: 'organization.created',
  COMPANY_CREATED: 'company.created',
  BRANCH_CREATED: 'branch.created',
  DATA_MAINTENANCE: 'maintenance.data_cleanup',
  FILE_UPLOADED: 'file.uploaded',
  PARTNER_CREATED: 'partner.created',
  PARTNER_UPDATED: 'partner.updated',
  PRODUCT_CREATED: 'product.created',
  PRICE_LIST_UPDATED: 'price_list.updated',
  QUOTATION_CREATED: 'quotation.created',
  QUOTATION_APPROVED: 'quotation.approved',
  QUOTATION_REJECTED: 'quotation.rejected',
  QUOTATION_CONVERTED: 'quotation.converted',
  QUOTATION_CANCELLED: 'quotation.cancelled',
  SALES_ORDER_CREATED: 'sales_order.created',
  SALES_ORDER_APPROVED: 'sales_order.approved',
  SALES_ORDER_CONFIRMED: 'sales_order.confirmed',
  SALES_ORDER_CANCELLED: 'sales_order.cancelled',
  INVENTORY_STOCK_RECEIVED: 'inventory.stock_received',
  INVENTORY_STOCK_RESERVED: 'inventory.stock_reserved',
  INVENTORY_STOCK_RELEASED: 'inventory.stock_released',
  INVENTORY_STOCK_DISPATCHED: 'inventory.stock_dispatched',
  INVENTORY_STOCK_ADJUSTED: 'inventory.stock_adjusted',
  INVENTORY_TRANSFER_DISPATCHED: 'inventory.transfer_dispatched',
  INVENTORY_TRANSFER_RECEIVED: 'inventory.transfer_received',
  PURCHASING_PO_CREATED: 'purchasing.purchase_order_created',
  PURCHASING_PO_APPROVED: 'purchasing.purchase_order_approved',
  PURCHASING_PO_RECEIVED: 'purchasing.purchase_order_received',
  FULFILLMENT_PICKING_COMPLETED: 'fulfillment.picking_completed',
  FULFILLMENT_SHIPMENT_CONFIRMED: 'fulfillment.shipment_confirmed',
  SALES_ORDER_FULFILLMENT: 'sales_order.in_fulfillment',
  SALES_ORDER_COMPLETED: 'sales_order.completed',
  FINANCE_PAYABLE_RECOGNIZED: 'finance.payable_recognized',
  FINANCE_RECEIVABLE_RECOGNIZED: 'finance.receivable_recognized',
  FINANCE_PAYMENT_POSTED: 'finance.payment_posted',
  FINANCE_RECEIPT_POSTED: 'finance.receipt_posted',
  FINANCE_TRANSFER_POSTED: 'finance.transfer_posted',
  FINANCE_REVERSAL_POSTED: 'finance.reversal_posted',
  BOM_APPROVED: 'engineering.bom_approved',
  PRODUCTION_ORDER_RELEASED: 'production.order_released',
  PRODUCTION_ORDER_COMPLETED: 'production.order_completed',
  PRODUCTION_ORDER_CANCELLED: 'production.order_cancelled',
  PRODUCTION_MATERIAL_ISSUED: 'production.material_issued',
  PRODUCTION_FG_RECEIVED: 'production.finished_goods_received',
  MRP_RUN_COMPLETED: 'mrp.run_completed',
  LOGISTICS_LOAD_RELEASED: 'logistics.load_released',
  LOGISTICS_LOAD_COMPLETED: 'logistics.load_completed',
  LOGISTICS_TRIP_STARTED: 'logistics.trip_started',
  LOGISTICS_TRIP_COMPLETED: 'logistics.trip_completed',
  LOGISTICS_DELIVERY_CONFIRMED: 'logistics.delivery_confirmed',
  LOGISTICS_OCCURRENCE_RECORDED: 'logistics.occurrence_recorded',
  LOGISTICS_REVERSE_APPROVED: 'logistics.reverse_approved',
  LOGISTICS_REVERSE_RECEIVED: 'logistics.reverse_received',
  LOGISTICS_FREIGHT_COST_READY: 'logistics.freight_cost_ready',
  CRM_LEAD_CREATED: 'crm.lead_created',
  CRM_LEAD_QUALIFIED: 'crm.lead_qualified',
  CRM_LEAD_CONVERTED: 'crm.lead_converted',
  CRM_OPPORTUNITY_CREATED: 'crm.opportunity_created',
  CRM_OPPORTUNITY_STAGE_CHANGED: 'crm.opportunity_stage_changed',
  CRM_OPPORTUNITY_WON: 'crm.opportunity_won',
  CRM_OPPORTUNITY_LOST: 'crm.opportunity_lost',
  CRM_ACTIVITY_COMPLETED: 'crm.activity_completed',
  CRM_OPPORTUNITY_CONVERTED_TO_SALE: 'crm.opportunity_converted_to_sale',
  PROJECTS_PROJECT_CREATED: 'projects.project_created',
  PROJECTS_PROJECT_STARTED: 'projects.project_started',
  PROJECTS_PROJECT_COMPLETED: 'projects.project_completed',
  PROJECTS_TASK_COMPLETED: 'projects.task_completed',
  PROJECTS_MILESTONE_REACHED: 'projects.milestone_reached',
  PROJECTS_BUDGET_REVISED: 'projects.budget_revised',
  PROJECTS_TIMESHEET_APPROVED: 'projects.timesheet_approved',
  CONTRACTS_CONTRACT_APPROVED: 'contracts.contract_approved',
  CONTRACTS_CONTRACT_ACTIVATED: 'contracts.contract_activated',
  CONTRACTS_CONTRACT_EXPIRING: 'contracts.contract_expiring',
  CONTRACTS_OBLIGATION_OVERDUE: 'contracts.obligation_overdue',
  CONTRACTS_AMENDMENT_APPROVED: 'contracts.amendment_approved',
  CONTRACTS_CONTRACT_RENEWED: 'contracts.contract_renewed',
  HR_EMPLOYEE_CREATED: 'hr.employee_created',
  HR_EMPLOYEE_UPDATED: 'hr.employee_updated',
  HR_EMPLOYEE_ADMITTED: 'hr.employee_admitted',
  HR_EMPLOYEE_TERMINATED: 'hr.employee_terminated',
  HR_EMPLOYEE_MOVED: 'hr.employee_moved',
  HR_LEAVE_REQUESTED: 'hr.leave_requested',
  HR_LEAVE_APPROVED: 'hr.leave_approved',
  HR_VACATION_REQUESTED: 'hr.vacation_requested',
  HR_VACATION_APPROVED: 'hr.vacation_approved',
  HR_RECRUITMENT_OPENED: 'hr.recruitment_opened',
  HR_RECRUITMENT_COMPLETED: 'hr.recruitment_completed',
  HR_ALLOCATION_CREATED: 'hr.allocation_created',
  WORKFLOW_DEFINITION_PUBLISHED: 'workflow.definition_published',
  WORKFLOW_INSTANCE_STARTED: 'workflow.instance_started',
  WORKFLOW_INSTANCE_COMPLETED: 'workflow.instance_completed',
  WORKFLOW_INSTANCE_CANCELLED: 'workflow.instance_cancelled',
  WORKFLOW_INSTANCE_FAILED: 'workflow.instance_failed',
  WORKFLOW_TASK_ASSIGNED: 'workflow.task_assigned',
  WORKFLOW_TASK_COMPLETED: 'workflow.task_completed',
  WORKFLOW_TASK_ESCALATED: 'workflow.task_escalated',
  WORKFLOW_APPROVAL_DECIDED: 'workflow.approval_decided',
  WORKFLOW_TIMER_SCHEDULED: 'workflow.timer_scheduled',
  WORKFLOW_TIMER_FIRED: 'workflow.timer_fired',
  ACCOUNTING_ENTRY_CREATED: 'accounting.entry.created',
  ACCOUNTING_ENTRY_POSTED: 'accounting.entry.posted',
  ACCOUNTING_ENTRY_REVERSED: 'accounting.entry.reversed',
  ACCOUNTING_PERIOD_CLOSED: 'accounting.period.closed',
  ACCOUNTING_PERIOD_REOPENED: 'accounting.period.reopened',
  ACCOUNTING_INTEGRATION_FAILED: 'accounting.integration.failed',
  ACCOUNTING_INTEGRATION_PROCESSED: 'accounting.integration.processed',
  ACCOUNTING_FISCAL_YEAR_CLOSED: 'accounting.fiscal_year.closed',
  FISCAL_DOCUMENT_CREATED: 'fiscal.document.created',
  FISCAL_DOCUMENT_VALIDATED: 'fiscal.document.validated',
  FISCAL_DOCUMENT_PREPARED: 'fiscal.document.prepared',
  FISCAL_DOCUMENT_AUTHORIZED: 'fiscal.document.authorized',
  FISCAL_DOCUMENT_CANCELLED: 'fiscal.document.cancelled',
  FISCAL_DOCUMENT_VOIDED: 'fiscal.document.voided',
  FISCAL_TAX_CALCULATION_COMPLETED: 'fiscal.tax_calculation.completed',
  FISCAL_PERIOD_CLOSED: 'fiscal.period.closed',
  FISCAL_PERIOD_REOPENED: 'fiscal.period.reopened',
  FISCAL_APURATION_COMPLETED: 'fiscal.apuration.completed',
  FISCAL_OBLIGATION_CREATED: 'fiscal.obligation.created',
  FISCAL_INTEGRATION_FAILED: 'fiscal.integration.failed',

  // Integrations & Ecosystem Platform (Execução 13)
  INTEGRATION_APP_CREATED: 'integration.app.created',
  INTEGRATION_CREDENTIAL_ROTATED: 'integration.credential.rotated',
  INTEGRATION_CREDENTIAL_REVOKED: 'integration.credential.revoked',
  INTEGRATION_WEBHOOK_CREATED: 'integration.webhook.created',
  INTEGRATION_WEBHOOK_DELIVERY_SUCCEEDED: 'integration.webhook.delivery_succeeded',
  INTEGRATION_WEBHOOK_DELIVERY_FAILED: 'integration.webhook.delivery_failed',
  INTEGRATION_WEBHOOK_DLQ_MOVED: 'integration.webhook.dlq_moved',
  INTEGRATION_WEBHOOK_DISABLED: 'integration.webhook.disabled',
  INTEGRATION_INBOUND_RECEIVED: 'integration.inbound.received',
  INTEGRATION_CONNECTOR_RUN_COMPLETED: 'integration.connector.run_completed',

  // BI & Analytics (Execução 14)
  ANALYTICS_PROJECTION_UPDATED: 'analytics.projection.updated',
  ANALYTICS_RECONCILIATION_COMPLETED: 'analytics.reconciliation.completed',
  ANALYTICS_JOB_FAILED: 'analytics.job.failed',

  // Control Plane, Licensing & Provisioning (Execução 15)
  CONTROL_PLANE_MODULE_UPDATED: 'control_plane.module.updated',
  CONTROL_PLANE_PLAN_UPDATED: 'control_plane.plan.updated',
  CONTROL_PLANE_SUBSCRIPTION_UPDATED: 'control_plane.subscription.updated',
  CONTROL_PLANE_LICENSE_ISSUED: 'control_plane.license.issued',
  CONTROL_PLANE_LICENSE_VALIDATED: 'control_plane.license.validated',
  CONTROL_PLANE_LICENSE_REVOKED: 'control_plane.license.revoked',
  CONTROL_PLANE_INSTALLATION_PROVISIONED: 'control_plane.installation.provisioned',
  CONTROL_PLANE_INSTALLATION_SYNCED: 'control_plane.installation.synced',
} as const;

export type EventType = (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES];

export const QUEUE_NAMES = {
  OUTBOX: 'outbox',
  AUDIT: 'audit',
  MAINTENANCE: 'maintenance',
  NOTIFICATIONS: 'notifications',
  COMMERCIAL: 'commercial',
  INVENTORY: 'inventory',
  FINANCE: 'finance',
  PRODUCTION: 'production',
  LOGISTICS: 'logistics',
  CRM: 'crm',
  PROJECTS: 'projects',
  CONTRACTS: 'contracts',
  HR: 'hr',
  WORKFLOW: 'workflow',
  ACCOUNTING: 'accounting',
  FISCAL: 'fiscal',
  INTEGRATIONS: 'integrations',
  WEBHOOKS: 'webhooks',
  WEBHOOKS_DLQ: 'webhooks-dlq',
  ANALYTICS: 'analytics',
} as const;

export const ANALYTICS_DOMAINS = [
  'COMMERCIAL',
  'CRM',
  'FINANCE',
  'ACCOUNTING',
  'INVENTORY',
  'PURCHASING',
  'PRODUCTION',
  'LOGISTICS',
  'PROJECTS',
  'CONTRACTS',
  'HR',
  'FISCAL',
] as const;
export type AnalyticsDomainCode = (typeof ANALYTICS_DOMAINS)[number];

export const ANALYTICS_VALUE_TYPES = ['REALIZED', 'FORECAST', 'ESTIMATED'] as const;
export type AnalyticsValueTypeCode = (typeof ANALYTICS_VALUE_TYPES)[number];

export const ANALYTICS_SYNC_STATUSES = ['HEALTHY', 'SYNCING', 'DEGRADED', 'REPROCESSING'] as const;
export type AnalyticsSyncStatusCode = (typeof ANALYTICS_SYNC_STATUSES)[number];

export const QUOTATION_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'SENT',
  'ACCEPTED',
  'EXPIRED',
  'CONVERTED',
  'CANCELLED',
] as const;

export type QuotationStatusCode = (typeof QUOTATION_STATUSES)[number];

export const QUOTATION_TRANSITIONS: Record<QuotationStatusCode, QuotationStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['SENT', 'ACCEPTED', 'CONVERTED', 'EXPIRED', 'CANCELLED'],
  REJECTED: ['DRAFT', 'CANCELLED'],
  SENT: ['ACCEPTED', 'EXPIRED', 'CANCELLED', 'CONVERTED'],
  ACCEPTED: ['CONVERTED', 'EXPIRED', 'CANCELLED'],
  EXPIRED: ['DRAFT', 'CANCELLED'],
  CONVERTED: [],
  CANCELLED: [],
};

export const SALES_ORDER_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'CONFIRMED',
  'IN_FULFILLMENT',
  'COMPLETED',
  'CANCELLED',
] as const;

export type SalesOrderStatusCode = (typeof SALES_ORDER_STATUSES)[number];

export const SALES_ORDER_TRANSITIONS: Record<SalesOrderStatusCode, SalesOrderStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_FULFILLMENT', 'CANCELLED'],
  IN_FULFILLMENT: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};


export const PURCHASE_ORDER_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'SENT',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;
export type PurchaseOrderStatusCode = (typeof PURCHASE_ORDER_STATUSES)[number];
export const PURCHASE_ORDER_TRANSITIONS: Record<PurchaseOrderStatusCode, PurchaseOrderStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['SENT', 'CANCELLED'],
  SENT: ['PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'],
  PARTIALLY_RECEIVED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
};

export const STOCK_TRANSFER_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'IN_TRANSIT',
  'RECEIVED',
  'CANCELLED',
] as const;
export type StockTransferStatusCode = (typeof STOCK_TRANSFER_STATUSES)[number];
export const STOCK_TRANSFER_TRANSITIONS: Record<StockTransferStatusCode, StockTransferStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['RECEIVED', 'CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
};

export const INVENTORY_COUNT_STATUSES = [
  'DRAFT',
  'COUNTING',
  'PENDING_APPROVAL',
  'APPROVED',
  'CANCELLED',
] as const;
export type InventoryCountStatusCode = (typeof INVENTORY_COUNT_STATUSES)[number];
export const INVENTORY_COUNT_TRANSITIONS: Record<InventoryCountStatusCode, InventoryCountStatusCode[]> = {
  DRAFT: ['COUNTING', 'CANCELLED'],
  COUNTING: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'COUNTING', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};

export const RESERVATION_STATUSES = ['ACTIVE', 'CONSUMED', 'RELEASED'] as const;
export type ReservationStatusCode = (typeof RESERVATION_STATUSES)[number];

export const BOM_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'OBSOLETE', 'CANCELLED'] as const;
export type BomStatusCode = (typeof BOM_STATUSES)[number];
export const BOM_TRANSITIONS: Record<BomStatusCode, BomStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['OBSOLETE'],
  OBSOLETE: [],
  CANCELLED: [],
};

export const PRODUCTION_ORDER_STATUSES = [
  'DRAFT',
  'PLANNED',
  'RELEASED',
  'IN_PROGRESS',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type ProductionOrderStatusCode = (typeof PRODUCTION_ORDER_STATUSES)[number];
export const PRODUCTION_ORDER_TRANSITIONS: Record<ProductionOrderStatusCode, ProductionOrderStatusCode[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['RELEASED', 'DRAFT', 'CANCELLED'],
  RELEASED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const MRP_SUGGESTION_STATUSES = ['OPEN', 'APPROVED', 'REJECTED', 'CONVERTED', 'EXPIRED'] as const;
export type MrpSuggestionStatusCode = (typeof MRP_SUGGESTION_STATUSES)[number];

export const LOAD_STATUSES = [
  'DRAFT',
  'PLANNED',
  'RELEASED',
  'IN_TRANSIT',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type LoadStatusCode = (typeof LOAD_STATUSES)[number];
export const LOAD_TRANSITIONS: Record<LoadStatusCode, LoadStatusCode[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['RELEASED', 'DRAFT', 'CANCELLED'],
  RELEASED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED'],
  PARTIALLY_DELIVERED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const TRIP_STATUSES = [
  'DRAFT',
  'PLANNED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const;
export type TripStatusCode = (typeof TRIP_STATUSES)[number];
export const TRIP_TRANSITIONS: Record<TripStatusCode, TripStatusCode[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const REVERSE_LOGISTICS_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'COLLECTING',
  'RECEIVED',
  'INSPECTING',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
] as const;
export type ReverseLogisticsStatusCode = (typeof REVERSE_LOGISTICS_STATUSES)[number];
export const REVERSE_LOGISTICS_TRANSITIONS: Record<
  ReverseLogisticsStatusCode,
  ReverseLogisticsStatusCode[]
> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['COLLECTING', 'CANCELLED'],
  COLLECTING: ['RECEIVED', 'CANCELLED'],
  RECEIVED: ['INSPECTING', 'CANCELLED'],
  INSPECTING: ['CLOSED'],
  CLOSED: [],
  REJECTED: [],
  CANCELLED: [],
};

export const LEAD_STATUSES = [
  'NEW',
  'CONTACTED',
  'QUALIFYING',
  'QUALIFIED',
  'UNQUALIFIED',
  'CONVERTED',
  'ARCHIVED',
] as const;
export type LeadStatusCode = (typeof LEAD_STATUSES)[number];
export const LEAD_TRANSITIONS: Record<LeadStatusCode, LeadStatusCode[]> = {
  NEW: ['CONTACTED', 'QUALIFYING', 'ARCHIVED'],
  CONTACTED: ['QUALIFYING', 'UNQUALIFIED', 'ARCHIVED'],
  QUALIFYING: ['QUALIFIED', 'UNQUALIFIED', 'ARCHIVED'],
  QUALIFIED: ['CONVERTED', 'ARCHIVED'],
  UNQUALIFIED: ['CONTACTED', 'ARCHIVED'],
  CONVERTED: [],
  ARCHIVED: ['NEW', 'CONTACTED'],
};

export const OPPORTUNITY_STATUSES = ['OPEN', 'WON', 'LOST', 'CANCELLED'] as const;
export type OpportunityStatusCode = (typeof OPPORTUNITY_STATUSES)[number];
export const OPPORTUNITY_TRANSITIONS: Record<OpportunityStatusCode, OpportunityStatusCode[]> = {
  OPEN: ['WON', 'LOST', 'CANCELLED'],
  WON: [],
  LOST: [],
  CANCELLED: [],
};

export const ACTIVITY_STATUSES = ['OPEN', 'DONE', 'CANCELLED'] as const;
export type ActivityStatusCode = (typeof ACTIVITY_STATUSES)[number];
export const ACTIVITY_TRANSITIONS: Record<ActivityStatusCode, ActivityStatusCode[]> = {
  OPEN: ['DONE', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
};

export const PROJECT_STATUSES = [
  'DRAFT',
  'PLANNING',
  'APPROVED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED',
] as const;
export type ProjectStatusCode = (typeof PROJECT_STATUSES)[number];
export const PROJECT_TRANSITIONS: Record<ProjectStatusCode, ProjectStatusCode[]> = {
  DRAFT: ['PLANNING', 'CANCELLED'],
  PLANNING: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const PROJECT_TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'] as const;
export type ProjectTaskStatusCode = (typeof PROJECT_TASK_STATUSES)[number];
export const PROJECT_TASK_TRANSITIONS: Record<ProjectTaskStatusCode, ProjectTaskStatusCode[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['BLOCKED', 'DONE', 'CANCELLED'],
  BLOCKED: ['TODO', 'IN_PROGRESS', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
};

export const TIMESHEET_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export type TimesheetStatusCode = (typeof TIMESHEET_STATUSES)[number];
export const TIMESHEET_TRANSITIONS: Record<TimesheetStatusCode, TimesheetStatusCode[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: ['DRAFT'],
};

export const CONTRACT_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'APPROVED',
  'ACTIVE',
  'SUSPENDED',
  'EXPIRED',
  'TERMINATED',
  'CANCELLED',
  'RENEWED',
] as const;
export type ContractStatusCode = (typeof CONTRACT_STATUSES)[number];
export const CONTRACT_TRANSITIONS: Record<ContractStatusCode, ContractStatusCode[]> = {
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

export const CONTRACT_OBLIGATION_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'FULFILLED',
  'OVERDUE',
  'WAIVED',
  'BREACHED',
] as const;
export type ContractObligationStatusCode = (typeof CONTRACT_OBLIGATION_STATUSES)[number];

export const HR_EMPLOYMENT_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'ON_LEAVE',
  'SUSPENDED',
  'TERMINATED',
] as const;
export type HrEmploymentStatusCode = (typeof HR_EMPLOYMENT_STATUSES)[number];
export const HR_EMPLOYMENT_TRANSITIONS: Record<HrEmploymentStatusCode, HrEmploymentStatusCode[]> = {
  DRAFT: ['ACTIVE', 'TERMINATED'],
  ACTIVE: ['ON_LEAVE', 'SUSPENDED', 'TERMINATED'],
  ON_LEAVE: ['ACTIVE', 'TERMINATED'],
  SUSPENDED: ['ACTIVE', 'TERMINATED'],
  TERMINATED: [],
};

export const HR_LEAVE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
] as const;
export type HrLeaveStatusCode = (typeof HR_LEAVE_STATUSES)[number];
export const HR_LEAVE_TRANSITIONS: Record<HrLeaveStatusCode, HrLeaveStatusCode[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['COMPLETED', 'CANCELLED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
};

export const HR_REQUISITION_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'OPEN',
  'FILLED',
  'CANCELLED',
] as const;
export type HrRequisitionStatusCode = (typeof HR_REQUISITION_STATUSES)[number];
export const HR_REQUISITION_TRANSITIONS: Record<HrRequisitionStatusCode, HrRequisitionStatusCode[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['OPEN', 'CANCELLED'],
  REJECTED: [],
  OPEN: ['FILLED', 'CANCELLED'],
  FILLED: [],
  CANCELLED: [],
};

export const HR_CANDIDATE_STATUSES = [
  'NEW',
  'SCREENING',
  'INTERVIEW',
  'OFFER',
  'HIRED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type HrCandidateStatusCode = (typeof HR_CANDIDATE_STATUSES)[number];
export const HR_CANDIDATE_TRANSITIONS: Record<HrCandidateStatusCode, HrCandidateStatusCode[]> = {
  NEW: ['SCREENING', 'REJECTED', 'WITHDRAWN'],
  SCREENING: ['INTERVIEW', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW: ['OFFER', 'REJECTED', 'WITHDRAWN'],
  OFFER: ['HIRED', 'REJECTED', 'WITHDRAWN'],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

export const WORKFLOW_NODE_TYPES = [
  'START',
  'END',
  'USER_TASK',
  'APPROVAL',
  'EXCLUSIVE_GATEWAY',
  'PARALLEL_GATEWAY',
  'TIMER',
  'SERVICE_TASK',
  'NOTIFICATION',
] as const;
export type WorkflowNodeTypeCode = (typeof WORKFLOW_NODE_TYPES)[number];

export const WORKFLOW_INSTANCE_STATUSES = [
  'RUNNING',
  'WAITING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
  'SUSPENDED',
] as const;
export type WorkflowInstanceStatusCode = (typeof WORKFLOW_INSTANCE_STATUSES)[number];

export const WORKFLOW_TASK_STATUSES = [
  'PENDING',
  'CLAIMED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type WorkflowTaskStatusCode = (typeof WORKFLOW_TASK_STATUSES)[number];

export const ACCOUNTING_NATURES = ['DEBIT', 'CREDIT'] as const;
export type AccountingNatureCode = (typeof ACCOUNTING_NATURES)[number];

export const ACCOUNTING_ACCOUNT_TYPES = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'DEDUCTION',
  'COST',
  'EXPENSE',
  'RESULT',
] as const;
export type AccountingAccountTypeCode = (typeof ACCOUNTING_ACCOUNT_TYPES)[number];

export const ACCOUNTING_ENTRY_STATUSES = ['DRAFT', 'POSTED', 'REVERSED'] as const;
export type AccountingEntryStatusCode = (typeof ACCOUNTING_ENTRY_STATUSES)[number];

export const ACCOUNTING_PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type AccountingPeriodStatusCode = (typeof ACCOUNTING_PERIOD_STATUSES)[number];

export const ACCOUNTING_FISCAL_YEAR_STATUSES = ['OPEN', 'CLOSED'] as const;
export type AccountingFiscalYearStatusCode = (typeof ACCOUNTING_FISCAL_YEAR_STATUSES)[number];

export const FISCAL_TAX_TYPES = [
  'ICMS',
  'ICMS_ST',
  'IPI',
  'PIS',
  'COFINS',
  'ISS',
  'IBS',
  'CBS',
  'IS',
] as const;
export type FiscalTaxTypeCode = (typeof FISCAL_TAX_TYPES)[number];

export const FISCAL_TAX_REGIMES = [
  'SIMPLES_NACIONAL',
  'SIMPLES_EXCESSO',
  'LUCRO_PRESUMIDO',
  'LUCRO_REAL',
  'MEI',
] as const;
export type FiscalTaxRegimeCode = (typeof FISCAL_TAX_REGIMES)[number];

export const FISCAL_OPERATION_TYPES = [
  'SALE',
  'PURCHASE',
  'RETURN_IN',
  'RETURN_OUT',
  'TRANSFER',
  'IMPORT',
  'EXPORT',
  'SERVICE',
  'OTHER',
] as const;
export type FiscalOperationTypeCode = (typeof FISCAL_OPERATION_TYPES)[number];

export const FISCAL_OPERATION_SCOPES = ['INTERNAL', 'INTERSTATE', 'IMPORT', 'EXPORT'] as const;
export type FiscalOperationScopeCode = (typeof FISCAL_OPERATION_SCOPES)[number];

export const FISCAL_DOCUMENT_MODELS = [
  'NFE',
  'NFCE',
  'NFSE',
  'INTERNAL_ENTRY',
  'INTERNAL_EXIT',
] as const;
export type FiscalDocumentModelCode = (typeof FISCAL_DOCUMENT_MODELS)[number];

export const FISCAL_DOCUMENT_STATUSES = [
  'DRAFT',
  'VALIDATED',
  'PREPARED_UNTRANSMITTED',
  'AUTHORIZED_EXTERNAL',
  'CANCELLED',
  'VOIDED_INUTILIZED',
  'REJECTED',
] as const;
export type FiscalDocumentStatusCode = (typeof FISCAL_DOCUMENT_STATUSES)[number];

export const FISCAL_TRANSMISSION_STATUSES = [
  'NOT_TRANSMITTED',
  'PENDING_PROVIDER',
  'TRANSMITTED_EXTERNAL',
  'CANCELLED_EXTERNAL',
] as const;
export type FiscalTransmissionStatusCode = (typeof FISCAL_TRANSMISSION_STATUSES)[number];

export const FISCAL_PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type FiscalPeriodStatusCode = (typeof FISCAL_PERIOD_STATUSES)[number];

export const FISCAL_REFORM_PHASES = [
  'LEGACY',
  'TRANSITION_COEXISTENCE',
  'DUAL_VAT_FULL',
] as const;
export type FiscalReformPhaseCode = (typeof FISCAL_REFORM_PHASES)[number];

export const FISCAL_REFERENCE_TABLE_TYPES = [
  'NCM',
  'CEST',
  'CFOP',
  'CST',
  'CSOSN',
  'ORIGIN',
  'SERVICE_LC116',
  'REFORM_CLASS_TRIB',
] as const;
export type FiscalReferenceTableTypeCode = (typeof FISCAL_REFERENCE_TABLE_TYPES)[number];

export const PAYABLE_STATUSES = ['OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED'] as const;
export type PayableStatusCode = (typeof PAYABLE_STATUSES)[number];
export const RECEIVABLE_STATUSES = ['OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED', 'DISPUTED'] as const;
export type ReceivableStatusCode = (typeof RECEIVABLE_STATUSES)[number];

// Integrations & Ecosystem Platform (Execução 13)
export const INTEGRATION_SCOPES = [
  'events:read',
  'partners:read',
  'catalog:read',
  'sales:read',
  'inventory:read',
  'finance:read',
  'fiscal:read',
  'inbound:write',
  'webhooks:manage',
] as const;
export type IntegrationScopeCode = (typeof INTEGRATION_SCOPES)[number];

export const INTEGRATION_CLIENT_TYPES = [
  'SERVER_TO_SERVER',
  'PARTNER_CONNECTOR',
  'INTERNAL_EXTENSION',
] as const;
export type IntegrationClientTypeCode = (typeof INTEGRATION_CLIENT_TYPES)[number];

export const INTEGRATION_CONNECTOR_TYPES = [
  'ERP',
  'CRM',
  'ECOMMERCE',
  'PAYMENT_GATEWAY',
  'LOGISTICS',
  'FISCAL',
  'HR',
  'BI',
] as const;
export type IntegrationConnectorTypeCode = (typeof INTEGRATION_CONNECTOR_TYPES)[number];

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  requestId?: string;
  timestamp: string;
}

export interface AuthUserView {
  id: string;
  email: string;
  name: string;
  status: string;
  isPlatformAdmin?: boolean;
  permissions: PermissionCode[];
}

// Control Plane, Licensing & Provisioning (Execução 15)
export const CORE_MODULE_CODES = [
  'CORE_ADMIN',
  'COMMERCIAL',
  'CRM',
  'INVENTORY',
  'PURCHASING',
  'FINANCE',
  'PRODUCTION',
  'LOGISTICS',
  'PROJECTS',
  'CONTRACTS',
  'HR',
  'WORKFLOW',
  'ACCOUNTING',
  'FISCAL',
  'INTEGRATIONS',
  'ANALYTICS',
] as const;
export type CoreModuleCode = (typeof CORE_MODULE_CODES)[number];

export const SUBSCRIPTION_STATUSES = [
  'DRAFT',
  'TRIAL',
  'ACTIVE',
  'SUSPENDED',
  'EXPIRED',
  'CANCELLED',
] as const;
export type SubscriptionStatusCode = (typeof SUBSCRIPTION_STATUSES)[number];

export const DEPLOYMENT_MODES = ['SAAS', 'ENTERPRISE_DEDICATED'] as const;
export type DeploymentModeCode = (typeof DEPLOYMENT_MODES)[number];

export const INSTALLATION_STATUSES = [
  'PENDING',
  'VALIDATING',
  'CONFIGURING',
  'PROVISIONED',
  'DEGRADED',
  'SUSPENDED',
  'DECOMMISSIONED',
] as const;
export type InstallationStatusCode = (typeof INSTALLATION_STATUSES)[number];

export const INSTALLATION_HEALTH_STATUSES = ['HEALTHY', 'DEGRADED', 'OFFLINE', 'UNKNOWN'] as const;
export type InstallationHealthStatusCode = (typeof INSTALLATION_HEALTH_STATUSES)[number];

export const LICENSE_TOKEN_STATUSES = ['ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'REVOKED'] as const;
export type LicenseTokenStatusCode = (typeof LICENSE_TOKEN_STATUSES)[number];

export const LICENSE_VALIDATION_OUTCOMES = [
  'VALID',
  'GRACE_PERIOD',
  'EXPIRED',
  'REVOKED',
  'TAMPERED',
] as const;
export type LicenseValidationOutcomeCode = (typeof LICENSE_VALIDATION_OUTCOMES)[number];

export interface PlanLimitsConfig {
  maxUsers?: number | null;
  maxCompanies?: number | null;
  maxBranches?: number | null;
  maxIntegrationApps?: number | null;
}

export interface SignedLicensePayload {
  schemaVersion: 1;
  licenseNumber: string;
  organizationId: string;
  organizationSlug: string;
  installationId: string | null;
  installationKey: string | null;
  subscriptionId: string | null;
  planCode: string;
  deploymentMode: DeploymentModeCode;
  coreVersion: string;
  modules: string[];
  limits: PlanLimitsConfig;
  issuedAt: string;
  expiresAt: string;
  gracePeriodHours: number;
}

export interface SignedLicenseEnvelope {
  keyId: string;
  algorithm: 'HMAC-SHA256';
  payload: SignedLicensePayload;
  payloadHash: string;
  signature: string;
}

export interface TenantEntitlementEvaluation {
  organizationId: string;
  moduleCode: string;
  allowed: boolean;
  source:
    | 'CORE_MODULE'
    | 'SUBSCRIPTION'
    | 'ENTERPRISE_LOCAL_LICENSE'
    | 'TRANSITIONAL_FALLBACK'
    | 'DENIED';
  subscriptionStatus: SubscriptionStatusCode | 'NONE';
  licenseOutcome?: LicenseValidationOutcomeCode | null;
  inGracePeriod: boolean;
  reason?: string;
}

export interface TenantContextView {
  organizationId: string;
  organizationName: string;
  companyId?: string | null;
  companyName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
}

export interface SessionView {
  user: AuthUserView;
  context: TenantContextView;
  organizations: Array<{ id: string; name: string; slug: string }>;
}

/** Future stock/finance integration contracts */
export interface CommercialDomainEvent {
  type: EventType;
  organizationId: string;
  companyId?: string | null;
  branchId?: string | null;
  aggregateType: string;
  aggregateId: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}
