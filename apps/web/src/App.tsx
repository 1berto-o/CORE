import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { AppLayout } from './layouts/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { BranchesPage } from './pages/BranchesPage';
import { UsersPage } from './pages/UsersPage';
import { RolesPage } from './pages/RolesPage';
import { AuditPage } from './pages/AuditPage';
import { SettingsPage } from './pages/SettingsPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { ProductsPage } from './pages/ProductsPage';
import { ServicesPage } from './pages/ServicesPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { UnitsPage } from './pages/UnitsPage';
import { PriceListsPage } from './pages/PriceListsPage';
import { PaymentTermsPage } from './pages/PaymentTermsPage';
import { QuotationsPage } from './pages/QuotationsPage';
import { QuotationDetailPage } from './pages/QuotationDetailPage';
import { SalesOrdersPage } from './pages/SalesOrdersPage';
import { SalesOrderDetailPage } from './pages/SalesOrderDetailPage';
import { InventoryDashboardPage } from './pages/InventoryDashboardPage';
import { WarehousesPage } from './pages/WarehousesPage';
import { StockBalancesPage } from './pages/StockBalancesPage';
import { StockMovementsPage } from './pages/StockMovementsPage';
import { StockReservationsPage } from './pages/StockReservationsPage';
import { StockTransfersPage } from './pages/StockTransfersPage';
import { StockTransferDetailPage } from './pages/StockTransferDetailPage';
import { InventoryCountsPage } from './pages/InventoryCountsPage';
import { InventoryCountDetailPage } from './pages/InventoryCountDetailPage';
import { PurchaseRequestsPage } from './pages/PurchaseRequestsPage';
import { PurchaseOrdersPage } from './pages/PurchaseOrdersPage';
import { PurchaseOrderDetailPage } from './pages/PurchaseOrderDetailPage';
import { GoodsReceiptsPage } from './pages/GoodsReceiptsPage';
import { PickListsPage } from './pages/PickListsPage';
import { PickListDetailPage } from './pages/PickListDetailPage';
import { ShipmentsPage } from './pages/ShipmentsPage';
import { FinanceDashboardPage } from './pages/FinanceDashboardPage';
import { PayablesPage } from './pages/PayablesPage';
import { PayableDetailPage } from './pages/PayableDetailPage';
import { ReceivablesPage } from './pages/ReceivablesPage';
import { ReceivableDetailPage } from './pages/ReceivableDetailPage';
import { SettlementsPage } from './pages/SettlementsPage';
import { FinanceAccountsPage } from './pages/FinanceAccountsPage';
import { FinanceTransfersPage } from './pages/FinanceTransfersPage';
import { FinanceMovementsPage } from './pages/FinanceMovementsPage';
import { FinanceReconciliationPage } from './pages/FinanceReconciliationPage';
import { FinanceCategoriesPage } from './pages/FinanceCategoriesPage';
import { FinanceReportsPage } from './pages/FinanceReportsPage';
import { ProductionDashboardPage } from './pages/production/ProductionDashboardPage';
import { BomsPage } from './pages/production/BomsPage';
import { BomDetailPage } from './pages/production/BomDetailPage';
import { RoutingsPage } from './pages/production/RoutingsPage';
import { WorkCentersPage } from './pages/production/WorkCentersPage';
import { ProductionOrdersPage } from './pages/production/ProductionOrdersPage';
import { ProductionOrderDetailPage } from './pages/production/ProductionOrderDetailPage';
import { MrpPage } from './pages/production/MrpPage';
import { LogisticsDashboardPage } from './pages/logistics/LogisticsDashboardPage';
import { CarriersPage } from './pages/logistics/CarriersPage';
import { CarrierDetailPage } from './pages/logistics/CarrierDetailPage';
import { FleetPage } from './pages/logistics/FleetPage';
import { FreightQuotesPage, FreightTablesPage } from './pages/logistics/FreightPages';
import { LoadDetailPage, LoadsPage } from './pages/logistics/LoadsPage';
import { RoutesPage, TripsPage } from './pages/logistics/TripsRoutesPages';
import {
  OccurrencesPage,
  PodsPage,
  ReverseLogisticsDetailPage,
  ReverseLogisticsPage,
  TrackingPage,
} from './pages/logistics/DeliveryPages';
import { CrmDashboardPage } from './pages/crm/CrmDashboardPage';
import { LeadsPage } from './pages/crm/LeadsPage';
import { LeadDetailPage } from './pages/crm/LeadDetailPage';
import { PipelineKanbanPage } from './pages/crm/PipelineKanbanPage';
import { OpportunitiesPage } from './pages/crm/OpportunitiesPage';
import { OpportunityDetailPage } from './pages/crm/OpportunityDetailPage';
import { ActivitiesPage } from './pages/crm/ActivitiesPage';
import { CrmTeamsPage } from './pages/crm/CrmTeamsPage';
import { CloseReasonsPage } from './pages/crm/CloseReasonsPage';
import { CrmReportsPage } from './pages/crm/CrmReportsPage';

import { ProjectsDashboardPage } from './pages/projects/ProjectsDashboardPage';
import { PortfoliosPage } from './pages/projects/PortfoliosPage';
import { ProgramsPage } from './pages/projects/ProgramsPage';
import { ProjectsListPage } from './pages/projects/ProjectsListPage';
import { ProjectDetailPage } from './pages/projects/ProjectDetailPage';
import { ProjectTasksPage } from './pages/projects/ProjectTasksPage';
import { ProjectSchedulePage } from './pages/projects/ProjectSchedulePage';
import { ProjectTimesheetsPage } from './pages/projects/ProjectTimesheetsPage';
import { ProjectReportsPage } from './pages/projects/ProjectReportsPage';
import { ContractsDashboardPage } from './pages/contracts/ContractsDashboardPage';
import { ContractsListPage } from './pages/contracts/ContractsListPage';
import { ContractDetailPage } from './pages/contracts/ContractDetailPage';
import { ContractObligationsPage } from './pages/contracts/ContractObligationsPage';
import { ContractsReportsPage } from './pages/contracts/ContractsReportsPage';

import { HrDashboardPage } from './pages/hr/HrDashboardPage';
import { EmployeesPage } from './pages/hr/EmployeesPage';
import { EmployeeDetailPage } from './pages/hr/EmployeeDetailPage';
import { DepartmentsPage } from './pages/hr/DepartmentsPage';
import { JobRolesPage } from './pages/hr/JobRolesPage';
import { PositionsPage } from './pages/hr/PositionsPage';
import { WorkSchedulesPage } from './pages/hr/WorkSchedulesPage';
import { LeaveRequestsPage } from './pages/hr/LeaveRequestsPage';
import { CompetenciesPage } from './pages/hr/CompetenciesPage';
import { DevelopmentPlansPage } from './pages/hr/DevelopmentPlansPage';
import { RecruitmentPage } from './pages/hr/RecruitmentPage';
import { CandidatesPage } from './pages/hr/CandidatesPage';
import { CandidateDetailPage } from './pages/hr/CandidateDetailPage';
import { AllocationsPage } from './pages/hr/AllocationsPage';
import { HrReportsPage } from './pages/hr/HrReportsPage';
import { WorkflowDashboardPage } from './pages/workflow/WorkflowDashboardPage';
import { WorkflowCatalogPage } from './pages/workflow/WorkflowCatalogPage';
import { WorkflowDefinitionEditorPage } from './pages/workflow/WorkflowDefinitionEditorPage';
import { WorkflowInstancesPage } from './pages/workflow/WorkflowInstancesPage';
import { WorkflowInstanceDetailPage } from './pages/workflow/WorkflowInstanceDetailPage';
import { WorkflowTasksPage } from './pages/workflow/WorkflowTasksPage';
import { WorkflowNotificationsPage } from './pages/workflow/WorkflowNotificationsPage';
import { WorkflowReportsPage } from './pages/workflow/WorkflowReportsPage';
import { AccountingDashboardPage } from './pages/accounting/AccountingDashboardPage';
import { AccountingChartsPage } from './pages/accounting/AccountingChartsPage';
import { AccountingAccountDetailPage } from './pages/accounting/AccountingAccountDetailPage';
import { AccountingPeriodsPage } from './pages/accounting/AccountingPeriodsPage';
import { AccountingJournalsPage } from './pages/accounting/AccountingJournalsPage';
import { AccountingEntriesPage } from './pages/accounting/AccountingEntriesPage';
import { AccountingEntryEditorPage } from './pages/accounting/AccountingEntryEditorPage';
import { AccountingReportsPage } from './pages/accounting/AccountingReportsPage';
import { AccountingIntegrationsPage } from './pages/accounting/AccountingIntegrationsPage';
import { FiscalDashboardPage } from './pages/fiscal/FiscalDashboardPage';
import { FiscalRegistersPage } from './pages/fiscal/FiscalRegistersPage';
import { FiscalRulesPage } from './pages/fiscal/FiscalRulesPage';
import { FiscalDocumentsPage } from './pages/fiscal/FiscalDocumentsPage';
import { FiscalDocumentDetailPage } from './pages/fiscal/FiscalDocumentDetailPage';
import { FiscalApurationPage } from './pages/fiscal/FiscalApurationPage';
import { FiscalIntegrationsPage } from './pages/fiscal/FiscalIntegrationsPage';
import { IntegrationsDashboardPage } from './pages/integrations/IntegrationsDashboardPage';
import { IntegrationsAppsPage } from './pages/integrations/IntegrationsAppsPage';
import { IntegrationsWebhooksPage } from './pages/integrations/IntegrationsWebhooksPage';
import { IntegrationsCatalogPage } from './pages/integrations/IntegrationsCatalogPage';
import { IntegrationsConnectorsPage } from './pages/integrations/IntegrationsConnectorsPage';
import { AnalyticsExecutivePage } from './pages/analytics/AnalyticsExecutivePage';
import { AnalyticsDomainsPage } from './pages/analytics/AnalyticsDomainsPage';
import { AnalyticsReportsPage } from './pages/analytics/AnalyticsReportsPage';
import { AnalyticsOperationsPage } from './pages/analytics/AnalyticsOperationsPage';
import { ControlPlaneOverviewPage } from './pages/control-plane/ControlPlaneOverviewPage';
import { ControlPlaneCatalogPage } from './pages/control-plane/ControlPlaneCatalogPage';
import { ControlPlanePlansPage } from './pages/control-plane/ControlPlanePlansPage';
import { ControlPlaneSubscriptionsPage } from './pages/control-plane/ControlPlaneSubscriptionsPage';
import { ControlPlaneInstallationsPage } from './pages/control-plane/ControlPlaneInstallationsPage';
import { ControlPlaneTenantLicensePage } from './pages/control-plane/ControlPlaneTenantLicensePage';

function Protected({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-ink-muted">Carregando sessão...</div>;
  }
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Protected><AppLayout /></Protected>}>
        <Route index element={<DashboardPage />} />
        <Route path="organizations" element={<OrganizationsPage />} />
        <Route path="companies" element={<CompaniesPage />} />
        <Route path="branches" element={<BranchesPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="suppliers" element={<SuppliersPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="services" element={<ServicesPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="units" element={<UnitsPage />} />
        <Route path="price-lists" element={<PriceListsPage />} />
        <Route path="payment-terms" element={<PaymentTermsPage />} />
        <Route path="quotations" element={<QuotationsPage />} />
        <Route path="quotations/:id" element={<QuotationDetailPage />} />
        <Route path="sales-orders" element={<SalesOrdersPage />} />
        <Route path="sales-orders/:id" element={<SalesOrderDetailPage />} />
        <Route path="inventory" element={<InventoryDashboardPage />} />
        <Route path="warehouses" element={<WarehousesPage />} />
        <Route path="stock-balances" element={<StockBalancesPage />} />
        <Route path="stock-movements" element={<StockMovementsPage />} />
        <Route path="stock-reservations" element={<StockReservationsPage />} />
        <Route path="stock-transfers" element={<StockTransfersPage />} />
        <Route path="stock-transfers/:id" element={<StockTransferDetailPage />} />
        <Route path="inventory-counts" element={<InventoryCountsPage />} />
        <Route path="inventory-counts/:id" element={<InventoryCountDetailPage />} />
        <Route path="purchase-requests" element={<PurchaseRequestsPage />} />
        <Route path="purchase-orders" element={<PurchaseOrdersPage />} />
        <Route path="purchase-orders/:id" element={<PurchaseOrderDetailPage />} />
        <Route path="goods-receipts" element={<GoodsReceiptsPage />} />
        <Route path="pick-lists" element={<PickListsPage />} />
        <Route path="pick-lists/:id" element={<PickListDetailPage />} />
        <Route path="shipments" element={<ShipmentsPage />} />
        <Route path="finance" element={<FinanceDashboardPage />} />
        <Route path="payables" element={<PayablesPage />} />
        <Route path="payables/:id" element={<PayableDetailPage />} />
        <Route path="receivables" element={<ReceivablesPage />} />
        <Route path="receivables/:id" element={<ReceivableDetailPage />} />
        <Route path="finance-settlements" element={<SettlementsPage />} />
        <Route path="finance-accounts" element={<FinanceAccountsPage />} />
        <Route path="finance-transfers" element={<FinanceTransfersPage />} />
        <Route path="finance-movements" element={<FinanceMovementsPage />} />
        <Route path="finance-reconciliation" element={<FinanceReconciliationPage />} />
        <Route path="finance-categories" element={<FinanceCategoriesPage />} />
        <Route path="finance-reports" element={<FinanceReportsPage />} />
        <Route path="production" element={<ProductionDashboardPage />} />
        <Route path="boms" element={<BomsPage />} />
        <Route path="boms/:id" element={<BomDetailPage />} />
        <Route path="routings" element={<RoutingsPage />} />
        <Route path="work-centers" element={<WorkCentersPage />} />
        <Route path="production-orders" element={<ProductionOrdersPage />} />
        <Route path="production-orders/:id" element={<ProductionOrderDetailPage />} />
        <Route path="mrp" element={<MrpPage />} />
        <Route path="logistics" element={<LogisticsDashboardPage />} />
        <Route path="carriers" element={<CarriersPage />} />
        <Route path="carriers/:id" element={<CarrierDetailPage />} />
        <Route path="fleet" element={<FleetPage />} />
        <Route path="freight-tables" element={<FreightTablesPage />} />
        <Route path="freight-quotes" element={<FreightQuotesPage />} />
        <Route path="loads" element={<LoadsPage />} />
        <Route path="loads/:id" element={<LoadDetailPage />} />
        <Route path="trips" element={<TripsPage />} />
        <Route path="logistics-routes" element={<RoutesPage />} />
        <Route path="tracking" element={<TrackingPage />} />
        <Route path="occurrences" element={<OccurrencesPage />} />
        <Route path="proofs-of-delivery" element={<PodsPage />} />
        <Route path="reverse-logistics" element={<ReverseLogisticsPage />} />
        <Route path="reverse-logistics/:id" element={<ReverseLogisticsDetailPage />} />
        <Route path="crm" element={<CrmDashboardPage />} />
        <Route path="crm/leads" element={<LeadsPage />} />
        <Route path="crm/leads/:id" element={<LeadDetailPage />} />
        <Route path="crm/pipeline" element={<PipelineKanbanPage />} />
        <Route path="crm/opportunities" element={<OpportunitiesPage />} />
        <Route path="crm/opportunities/:id" element={<OpportunityDetailPage />} />
        <Route path="crm/activities" element={<ActivitiesPage />} />
        <Route path="crm/teams" element={<CrmTeamsPage />} />
        <Route path="crm/close-reasons" element={<CloseReasonsPage />} />
        <Route path="crm/reports" element={<CrmReportsPage />} />
        <Route path="projects" element={<ProjectsDashboardPage />} />
        <Route path="projects/portfolios" element={<PortfoliosPage />} />
        <Route path="projects/programs" element={<ProgramsPage />} />
        <Route path="projects/list" element={<ProjectsListPage />} />
        <Route path="projects/tasks" element={<ProjectTasksPage />} />
        <Route path="projects/timesheets" element={<ProjectTimesheetsPage />} />
        <Route path="projects/reports" element={<ProjectReportsPage />} />
        <Route path="projects/:id/schedule" element={<ProjectSchedulePage />} />
        <Route path="projects/:id" element={<ProjectDetailPage />} />
        <Route path="contracts" element={<ContractsDashboardPage />} />
        <Route path="contracts/list" element={<ContractsListPage />} />
        <Route path="contracts/obligations" element={<ContractObligationsPage />} />
        <Route path="contracts/reports" element={<ContractsReportsPage />} />
        <Route path="contracts/:id" element={<ContractDetailPage />} />
        <Route path="hr" element={<HrDashboardPage />} />
        <Route path="hr/employees" element={<EmployeesPage />} />
        <Route path="hr/employees/:id" element={<EmployeeDetailPage />} />
        <Route path="hr/departments" element={<DepartmentsPage />} />
        <Route path="hr/job-roles" element={<JobRolesPage />} />
        <Route path="hr/positions" element={<PositionsPage />} />
        <Route path="hr/schedules" element={<WorkSchedulesPage />} />
        <Route path="hr/leave" element={<LeaveRequestsPage />} />
        <Route path="hr/competencies" element={<CompetenciesPage />} />
        <Route path="hr/development" element={<DevelopmentPlansPage />} />
        <Route path="hr/recruitment" element={<RecruitmentPage />} />
        <Route path="hr/candidates" element={<CandidatesPage />} />
        <Route path="hr/candidates/:id" element={<CandidateDetailPage />} />
        <Route path="hr/allocations" element={<AllocationsPage />} />
        <Route path="hr/reports" element={<HrReportsPage />} />
        <Route path="workflow" element={<WorkflowDashboardPage />} />
        <Route path="workflow/catalog" element={<WorkflowCatalogPage />} />
        <Route path="workflow/definitions/:id" element={<WorkflowDefinitionEditorPage />} />
        <Route path="workflow/instances" element={<WorkflowInstancesPage />} />
        <Route path="workflow/instances/:id" element={<WorkflowInstanceDetailPage />} />
        <Route path="workflow/tasks" element={<WorkflowTasksPage />} />
        <Route path="workflow/notifications" element={<WorkflowNotificationsPage />} />
        <Route path="workflow/reports" element={<WorkflowReportsPage />} />
        <Route path="accounting" element={<AccountingDashboardPage />} />
        <Route path="accounting/charts" element={<AccountingChartsPage />} />
        <Route path="accounting/accounts/:id" element={<AccountingAccountDetailPage />} />
        <Route path="accounting/periods" element={<AccountingPeriodsPage />} />
        <Route path="accounting/journals" element={<AccountingJournalsPage />} />
        <Route path="accounting/entries" element={<AccountingEntriesPage />} />
        <Route path="accounting/entries/new" element={<AccountingEntryEditorPage />} />
        <Route path="accounting/entries/:id" element={<AccountingEntryEditorPage />} />
        <Route path="accounting/reports" element={<AccountingReportsPage />} />
        <Route path="accounting/integrations" element={<AccountingIntegrationsPage />} />
        <Route path="fiscal" element={<FiscalDashboardPage />} />
        <Route path="fiscal/registers" element={<FiscalRegistersPage />} />
        <Route path="fiscal/rules" element={<FiscalRulesPage />} />
        <Route path="fiscal/documents" element={<FiscalDocumentsPage />} />
        <Route path="fiscal/documents/:id" element={<FiscalDocumentDetailPage />} />
        <Route path="fiscal/apuration" element={<FiscalApurationPage />} />
        <Route path="fiscal/integrations" element={<FiscalIntegrationsPage />} />
        <Route path="integrations" element={<IntegrationsDashboardPage />} />
        <Route path="integrations/apps" element={<IntegrationsAppsPage />} />
        <Route path="integrations/webhooks" element={<IntegrationsWebhooksPage />} />
        <Route path="integrations/catalog" element={<IntegrationsCatalogPage />} />
        <Route path="integrations/connectors" element={<IntegrationsConnectorsPage />} />
        <Route path="analytics" element={<AnalyticsExecutivePage />} />
        <Route path="analytics/domains" element={<AnalyticsDomainsPage />} />
        <Route path="analytics/reports" element={<AnalyticsReportsPage />} />
        <Route path="analytics/operations" element={<AnalyticsOperationsPage />} />
        <Route path="control-plane" element={<ControlPlaneOverviewPage />} />
        <Route path="control-plane/catalog" element={<ControlPlaneCatalogPage />} />
        <Route path="control-plane/plans" element={<ControlPlanePlansPage />} />
        <Route path="control-plane/subscriptions" element={<ControlPlaneSubscriptionsPage />} />
        <Route path="control-plane/installations" element={<ControlPlaneInstallationsPage />} />
        <Route path="subscription" element={<ControlPlaneTenantLicensePage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
