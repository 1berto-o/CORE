import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  Calculator,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Cog,
  Factory,
  FileText,
  GitBranch,
  LayoutDashboard,
  ListTree,
  LogOut,
  MapPinned,
  Menu,
  Package,
  PackageCheck,
  Route,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Tags,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
  X,
  Contact,
  Kanban,
  Target,
  CalendarCheck,
  UsersRound,
  BarChart3,
  ListOrdered,
  FolderKanban,
  Briefcase,
  Layers,
  ListChecks,
  Clock,
  FileSignature,
  ClipboardCheck,
  UserRound,
  Network,
  BadgeCheck,
  CalendarDays,
  CalendarOff,
  GraduationCap,
  TrendingUp,
  UserPlus,
  UserSearch,
  Users2,
  Workflow,
  Bell,
  Activity,
  CheckSquare,
  Scale,
  BookOpen,
  FileSpreadsheet,
  ReceiptText,
  Plug,
  KeyRound,
  Webhook,
  Compass,
  Blocks,
  Server,
  BadgeCheck as LicenseBadge,
  CreditCard,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { getBrandAssetSrc, useTheme } from '../lib/theme';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { Select } from '../components/Select';
import clsx from 'clsx';

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm: string | string[];
  /** Match the route exactly (avoids highlighting a dashboard for nested routes). */
  end?: boolean;
};

type NavSection = {
  title: string;
  items: NavItem[];
};

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Geral',
    items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard.read' }],
  },
  {
    title: 'Administração',
    items: [
      { to: '/organizations', label: 'Organizações', icon: Warehouse, perm: 'organizations.read' },
      { to: '/companies', label: 'Empresas', icon: Building2, perm: 'companies.read' },
      { to: '/branches', label: 'Filiais', icon: GitBranch, perm: 'branches.read' },
      { to: '/users', label: 'Usuários', icon: Users, perm: 'users.read' },
      { to: '/roles', label: 'Papéis', icon: Shield, perm: 'roles.read' },
      { to: '/audit', label: 'Auditoria', icon: ClipboardList, perm: 'audit.read' },
      { to: '/settings', label: 'Configurações', icon: Settings, perm: 'settings.read' },
      { to: '/subscription', label: 'Assinatura & Módulos', icon: CreditCard, perm: 'control_plane.tenant.read' },
    ],
  },
  {
    title: 'Control Plane',
    items: [
      { to: '/control-plane', label: 'Visão Geral CP', icon: LicenseBadge, perm: 'control_plane.dashboard.read', end: true },
      { to: '/control-plane/catalog', label: 'Catálogo de Módulos', icon: Blocks, perm: 'control_plane.catalog.read' },
      { to: '/control-plane/plans', label: 'Planos & Pacotes', icon: Layers, perm: 'control_plane.plans.read' },
      { to: '/control-plane/subscriptions', label: 'Assinaturas & Licenças', icon: KeyRound, perm: 'control_plane.subscriptions.read' },
      { to: '/control-plane/installations', label: 'Instalações', icon: Server, perm: 'control_plane.installations.read' },
    ],
  },
  {
    title: 'Comercial',
    items: [
      { to: '/customers', label: 'Clientes', icon: Users, perm: 'customers.read' },
      { to: '/suppliers', label: 'Fornecedores', icon: Building2, perm: 'suppliers.read' },
      { to: '/products', label: 'Produtos', icon: Package, perm: 'products.read' },
      { to: '/services', label: 'Serviços', icon: Wrench, perm: 'products.read' },
      { to: '/categories', label: 'Categorias', icon: Tags, perm: 'categories.manage' },
      { to: '/units', label: 'Unidades', icon: Tags, perm: 'units.manage' },
      { to: '/price-lists', label: 'Tabelas de preço', icon: Tags, perm: 'price_lists.read' },
      { to: '/payment-terms', label: 'Cond. pagamento', icon: FileText, perm: 'payment_terms.read' },
      { to: '/quotations', label: 'Orçamentos', icon: FileText, perm: 'quotations.read' },
      { to: '/sales-orders', label: 'Pedidos', icon: ShoppingCart, perm: 'sales_orders.read' },
    ],
  },
  {
    title: 'Estoque',
    items: [
      { to: '/inventory', label: 'Dashboard estoque', icon: PackageCheck, perm: 'inventory.read' },
      { to: '/warehouses', label: 'Armazéns', icon: Warehouse, perm: 'warehouses.read' },
      { to: '/stock-balances', label: 'Saldos', icon: Package, perm: 'inventory.read' },
      { to: '/stock-movements', label: 'Movimentações', icon: ClipboardList, perm: 'stock_movements.read' },
      { to: '/stock-reservations', label: 'Reservas', icon: PackageCheck, perm: 'stock_reservations.read' },
      { to: '/stock-transfers', label: 'Transferências', icon: ArrowLeftRight, perm: 'stock_transfers.read' },
      { to: '/inventory-counts', label: 'Inventários', icon: ClipboardList, perm: 'inventory_counts.read' },
    ],
  },
  {
    title: 'Compras',
    items: [
      { to: '/purchase-requests', label: 'Solic. compra', icon: ShoppingBag, perm: 'purchase_requests.read' },
      { to: '/purchase-orders', label: 'Ped. compra', icon: ShoppingBag, perm: 'purchase_orders.read' },
      { to: '/goods-receipts', label: 'Recebimentos', icon: PackageCheck, perm: 'goods_receipts.read' },
      { to: '/pick-lists', label: 'Separação', icon: Package, perm: 'picking.read' },
      { to: '/shipments', label: 'Expedições', icon: Truck, perm: 'shipments.read' },
    ],
  },
  {
    title: 'Financeiro',
    items: [
      { to: '/finance', label: 'Dashboard financeiro', icon: Wallet, perm: 'finance.dashboard.read' },
      { to: '/payables', label: 'A pagar', icon: CircleDollarSign, perm: 'payables.read' },
      { to: '/receivables', label: 'A receber', icon: Banknote, perm: 'receivables.read' },
      { to: '/finance-settlements', label: 'Liquidações', icon: Wallet, perm: 'payables.read' },
      { to: '/finance-accounts', label: 'Contas fin.', icon: Banknote, perm: 'finance_accounts.read' },
      { to: '/finance-movements', label: 'Razão fin.', icon: ClipboardList, perm: 'finance_ledger.read' },
      { to: '/finance-reports', label: 'Rel. finanças', icon: CircleDollarSign, perm: 'finance.reports.read' },
      { to: '/finance-transfers', label: 'Transf. fin.', icon: ArrowLeftRight, perm: 'finance_transfers.manage' },
      { to: '/finance-reconciliation', label: 'Conciliação', icon: FileText, perm: 'finance.reconcile' },
      {
        to: '/finance-categories',
        label: 'Cat. finanças',
        icon: Tags,
        perm: ['finance_categories.manage', 'cost_centers.manage'],
      },
    ],
  },
  {
    title: 'Produção',
    items: [
      { to: '/production', label: 'Dashboard produção', icon: Factory, perm: 'production.dashboard.read' },
      { to: '/boms', label: 'Estruturas BOM', icon: ListTree, perm: 'bom.read' },
      { to: '/routings', label: 'Roteiros', icon: Route, perm: 'routing.read' },
      { to: '/work-centers', label: 'Centros de trabalho', icon: Cog, perm: 'work_centers.read' },
      { to: '/production-orders', label: 'Ordens de produção', icon: ClipboardList, perm: 'production_orders.read' },
      { to: '/mrp', label: 'Planejamento MRP', icon: Calculator, perm: 'mrp.read' },
    ],
  },
  {
    title: 'Logística',
    items: [
      { to: '/logistics', label: 'Dashboard logística', icon: Truck, perm: 'logistics.dashboard.read' },
      { to: '/carriers', label: 'Transportadoras', icon: Building2, perm: 'carriers.read' },
      { to: '/fleet', label: 'Frota e motoristas', icon: Cog, perm: ['fleet.read', 'drivers.read'] },
      { to: '/freight-tables', label: 'Tabelas de frete', icon: FileText, perm: 'freight_tables.read' },
      { to: '/freight-quotes', label: 'Cotações frete', icon: Calculator, perm: 'freight_quotes.read' },
      { to: '/loads', label: 'Cargas', icon: Package, perm: 'loads.read' },
      { to: '/trips', label: 'Viagens', icon: MapPinned, perm: 'trips.read' },
      { to: '/logistics-routes', label: 'Rotas', icon: Route, perm: 'routes.read' },
      { to: '/tracking', label: 'Rastreamento', icon: ClipboardList, perm: 'logistics.events.read' },
      { to: '/occurrences', label: 'Ocorrências', icon: FileText, perm: 'occurrences.read' },
      { to: '/proofs-of-delivery', label: 'Comprovantes', icon: PackageCheck, perm: 'deliveries.read' },
      { to: '/reverse-logistics', label: 'Logística reversa', icon: ArrowLeftRight, perm: 'reverse_logistics.read' },
    ],
  },
  {
    title: 'CRM',
    items: [
      { to: '/crm', label: 'Dashboard CRM', icon: LayoutDashboard, perm: 'crm.dashboard.read' },
      { to: '/crm/leads', label: 'Leads', icon: Contact, perm: 'crm.leads.read' },
      { to: '/crm/pipeline', label: 'Pipeline', icon: Kanban, perm: 'crm.pipeline.read' },
      { to: '/crm/opportunities', label: 'Oportunidades', icon: Target, perm: 'crm.opportunities.read' },
      { to: '/crm/activities', label: 'Atividades', icon: CalendarCheck, perm: 'crm.activities.read' },
      { to: '/crm/teams', label: 'Equipes', icon: UsersRound, perm: 'crm.teams.read' },
      { to: '/crm/close-reasons', label: 'Motivos fechamento', icon: ListOrdered, perm: 'crm.reasons.manage' },
      { to: '/crm/reports', label: 'Relatórios CRM', icon: BarChart3, perm: 'crm.reports.read' },
    ],
  },
  {
    title: 'Projetos',
    items: [
      { to: '/projects', label: 'Dashboard projetos', icon: FolderKanban, perm: 'projects.dashboard.read', end: true },
      { to: '/projects/portfolios', label: 'Portfólios', icon: Briefcase, perm: 'projects.portfolios.read' },
      { to: '/projects/programs', label: 'Programas', icon: Layers, perm: 'projects.portfolios.read' },
      { to: '/projects/list', label: 'Projetos', icon: ListTree, perm: 'projects.projects.read' },
      { to: '/projects/tasks', label: 'Tarefas', icon: ListChecks, perm: 'projects.tasks.read' },
      { to: '/projects/timesheets', label: 'Apontamentos', icon: Clock, perm: 'projects.timesheets.read' },
      { to: '/projects/reports', label: 'Relatórios projetos', icon: BarChart3, perm: 'projects.reports.read' },
    ],
  },
  {
    title: 'Contratos',
    items: [
      { to: '/contracts', label: 'Dashboard contratos', icon: FileSignature, perm: 'contracts.dashboard.read', end: true },
      { to: '/contracts/list', label: 'Contratos', icon: FileText, perm: 'contracts.contracts.read' },
      { to: '/contracts/obligations', label: 'Obrigações', icon: ClipboardCheck, perm: 'contracts.obligations.read' },
      { to: '/contracts/reports', label: 'Relatórios contratos', icon: BarChart3, perm: 'contracts.reports.read' },
    ],
  },
  {
    title: 'Recursos Humanos',
    items: [
      { to: '/hr', label: 'Dashboard RH', icon: UsersRound, perm: 'hr.dashboard.read', end: true },
      { to: '/hr/employees', label: 'Colaboradores', icon: UserRound, perm: 'hr.employees.read' },
      { to: '/hr/departments', label: 'Departamentos', icon: Network, perm: 'hr.departments.read' },
      { to: '/hr/job-roles', label: 'Cargos', icon: BadgeCheck, perm: 'hr.positions.read' },
      { to: '/hr/positions', label: 'Posições', icon: Users2, perm: 'hr.positions.read' },
      { to: '/hr/schedules', label: 'Jornadas', icon: CalendarDays, perm: 'hr.schedules.read' },
      { to: '/hr/leave', label: 'Afastamentos e férias', icon: CalendarOff, perm: 'hr.absences.read' },
      { to: '/hr/competencies', label: 'Competências', icon: ListChecks, perm: 'hr.competencies.read' },
      { to: '/hr/development', label: 'Desenvolvimento', icon: GraduationCap, perm: 'hr.competencies.read' },
      { to: '/hr/recruitment', label: 'Recrutamento', icon: UserPlus, perm: 'hr.recruitment.read' },
      { to: '/hr/candidates', label: 'Candidatos', icon: UserSearch, perm: 'hr.recruitment.read' },
      { to: '/hr/allocations', label: 'Alocações', icon: TrendingUp, perm: 'hr.allocations.read' },
      { to: '/hr/reports', label: 'Relatórios RH', icon: BarChart3, perm: 'hr.reports.read' },
    ],
  },
  {
    title: 'BPM & Workflows',
    items: [
      { to: '/workflow', label: 'Dashboard BPM', icon: Workflow, perm: 'workflow.dashboard.read', end: true },
      { to: '/workflow/catalog', label: 'Catálogo & Editor', icon: GitBranch, perm: 'workflow.definitions.read' },
      { to: '/workflow/instances', label: 'Instâncias', icon: Activity, perm: 'workflow.instances.read' },
      { to: '/workflow/tasks', label: 'Tarefas & Aprovações', icon: CheckSquare, perm: 'workflow.tasks.read' },
      { to: '/workflow/notifications', label: 'Notificações', icon: Bell, perm: 'workflow.notifications.read' },
      { to: '/workflow/reports', label: 'Monitoramento & SLA', icon: BarChart3, perm: 'workflow.reports.read' },
    ],
  },
  {
    title: 'Contabilidade',
    items: [
      { to: '/accounting', label: 'Dashboard contábil', icon: Calculator, perm: 'accounting.dashboard.read', end: true },
      { to: '/accounting/charts', label: 'Plano de contas', icon: ListTree, perm: 'accounting.charts.read' },
      { to: '/accounting/periods', label: 'Exercícios & períodos', icon: CalendarDays, perm: 'accounting.periods.read' },
      { to: '/accounting/journals', label: 'Diários contábeis', icon: FileText, perm: 'accounting.journals.read' },
      { to: '/accounting/entries', label: 'Lançamentos', icon: ClipboardCheck, perm: 'accounting.entries.read' },
      { to: '/accounting/reports', label: 'Razão, Balancete & DRE', icon: BarChart3, perm: 'accounting.reports.read' },
      { to: '/accounting/integrations', label: 'Regras & integrações', icon: Workflow, perm: 'accounting.integrations.read' },
    ],
  },
  {
    title: 'Fiscal & Tributário',
    items: [
      { to: '/fiscal', label: 'Dashboard fiscal', icon: Scale, perm: 'fiscal.dashboard.read', end: true },
      { to: '/fiscal/registers', label: 'Cadastros & Tabelas', icon: BookOpen, perm: ['fiscal.profiles.read', 'fiscal.tables.read'] },
      { to: '/fiscal/rules', label: 'Regras & Simulador', icon: Calculator, perm: ['fiscal.rules.read', 'fiscal.calculate'] },
      { to: '/fiscal/documents', label: 'Documentos fiscais', icon: ReceiptText, perm: 'fiscal.documents.read' },
      { to: '/fiscal/apuration', label: 'Apuração & Períodos', icon: FileSpreadsheet, perm: ['fiscal.apuration.read', 'fiscal.periods.read', 'fiscal.obligations.read'] },
      { to: '/fiscal/integrations', label: 'Integrações & Conferência', icon: Workflow, perm: ['fiscal.integrations.read', 'fiscal.reports.read'] },
    ],
  },
  {
    title: 'Integrações & API',
    items: [
      { to: '/integrations', label: 'Dashboard integrações', icon: Plug, perm: 'integrations.dashboard.read', end: true },
      { to: '/integrations/apps', label: 'Apps & credenciais', icon: KeyRound, perm: 'integrations.apps.read' },
      { to: '/integrations/webhooks', label: 'Webhooks & entregas', icon: Webhook, perm: 'integrations.webhooks.read' },
      { to: '/integrations/catalog', label: 'Catálogo & logs API', icon: Compass, perm: ['integrations.catalog.read', 'integrations.logs.read'] },
      { to: '/integrations/connectors', label: 'Conectores', icon: Blocks, perm: 'integrations.connectors.read' },
    ],
  },
  {
    title: 'BI & Analytics',
    items: [
      { to: '/analytics', label: 'Dashboard Executivo', icon: BarChart3, perm: 'analytics.dashboard.read', end: true },
      { to: '/analytics/domains', label: 'BI por Domínio', icon: Layers, perm: 'analytics.dashboard.read' },
      { to: '/analytics/reports', label: 'Relatórios & CSV', icon: FileSpreadsheet, perm: 'analytics.reports.read' },
      { to: '/analytics/operations', label: 'Operações & Reconciliação', icon: Activity, perm: 'analytics.operations.manage' },
    ],
  },
];

const SIDEBAR_KEY = 'core.sidebar.collapsed';

function itemVisible(item: NavItem, hasPermission: (p: string) => boolean) {
  const perms = Array.isArray(item.perm) ? item.perm : [item.perm];
  return perms.some((p) => hasPermission(p));
}

export function AppLayout() {
  const { session, logout, switchContext, hasPermission } = useAuth();
  const { resolvedTheme } = useTheme();
  const location = useLocation();
  const [companies, setCompanies] = useState<Array<{ id: string; tradeName?: string; legalName: string }>>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; companyId: string }>>([]);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!session) return;
    if (hasPermission('companies.read')) {
      api<{ data: Array<{ id: string; tradeName?: string; legalName: string }> }>('/companies?pageSize=100')
        .then((r) => setCompanies(r.data))
        .catch(() => setCompanies([]));
    }
    if (hasPermission('branches.read')) {
      api<{ data: Array<{ id: string; name: string; companyId: string }> }>('/branches?pageSize=100')
        .then((r) => setBranches(r.data))
        .catch(() => setBranches([]));
    }
  }, [session, hasPermission]);

  if (!session) return null;

  const crumbs = location.pathname.split('/').filter(Boolean);
  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => itemVisible(item, hasPermission)),
  })).filter((s) => s.items.length > 0);

  const sidebarNav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
      {sections.map((section) => (
        <div key={section.title}>
          {!collapsed ? <div className="nav-section-label">{section.title}</div> : null}
          {section.items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  clsx(
                    'mb-0.5 flex items-center rounded-md py-2 text-sm transition',
                    collapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
                    isActive
                      ? 'bg-accent/15 text-accent-strong'
                      : 'text-ink-muted hover:bg-canvas-overlay hover:text-ink',
                  )
                }
              >
                <Icon size={16} className="shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const sidebarChrome = (
    <>
      <div
        className={clsx(
          'flex h-[var(--header-height)] shrink-0 items-center border-b border-line',
          collapsed ? 'justify-center px-2' : 'gap-3 px-4',
        )}
      >
        <img
          src="/assets/brand/core-badge.png"
          alt={collapsed ? 'CORE' : ''}
          className="h-9 w-9 shrink-0 object-contain"
        />
        {!collapsed ? (
          <img
            src={getBrandAssetSrc('wordmark', resolvedTheme)}
            alt="CORE"
            className="h-5 max-w-[5.5rem] object-contain object-left"
          />
        ) : null}
      </div>
      {sidebarNav}
      <div className="hidden shrink-0 border-t border-line p-2 lg:block">
        <button
          type="button"
          className={clsx('btn-ghost w-full', collapsed ? 'justify-center px-2' : 'justify-start')}
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          {!collapsed ? <span className="text-xs">Recolher</span> : null}
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      {/* Desktop sidebar */}
      <aside
        className={clsx(
          'hidden h-screen shrink-0 flex-col border-r border-line bg-canvas-raised/90 lg:flex',
          'transition-[width] duration-200',
          collapsed ? 'w-[var(--sidebar-width-collapsed)]' : 'w-[var(--sidebar-width)]',
        )}
      >
        {sidebarChrome}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/55"
            aria-label="Fechar menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[min(18rem,88vw)] flex-col overflow-hidden border-r border-line bg-canvas-raised shadow-panel">
            <div className="flex h-[var(--header-height)] shrink-0 items-center justify-between gap-2 border-b border-line px-3">
              <div className="flex items-center gap-2.5">
                <img src="/assets/brand/core-badge.png" alt="" className="h-8 w-8 shrink-0 object-contain" />
                <img
                  src={getBrandAssetSrc('wordmark', resolvedTheme)}
                  alt="CORE"
                  className="h-[18px] max-w-[5rem] object-contain object-left"
                />
              </div>
              <button type="button" className="btn-ghost px-2 py-1" onClick={() => setMobileOpen(false)} aria-label="Fechar menu lateral">
                <X size={18} />
              </button>
            </div>
            <div className="shrink-0 space-y-2 border-b border-line p-3 lg:hidden">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Contexto ativo
              </div>
              <Select
                size="sm"
                ariaLabel="Organização (mobile)"
                value={session.context.organizationId}
                onChange={(val) => void switchContext({ organizationId: val })}
                options={session.organizations.map((o) => ({ value: o.id, label: o.name }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <Select
                  size="sm"
                  ariaLabel="Empresa (mobile)"
                  value={session.context.companyId || ''}
                  onChange={(val) =>
                    void switchContext({
                      organizationId: session.context.organizationId,
                      companyId: val || undefined,
                    })
                  }
                  options={[
                    { value: '', label: 'Empresa' },
                    ...companies.map((c) => ({ value: c.id, label: c.tradeName || c.legalName })),
                  ]}
                />
                <Select
                  size="sm"
                  ariaLabel="Filial (mobile)"
                  value={session.context.branchId || ''}
                  onChange={(val) =>
                    void switchContext({
                      organizationId: session.context.organizationId,
                      companyId: session.context.companyId || undefined,
                      branchId: val || undefined,
                    })
                  }
                  options={[
                    { value: '', label: 'Filial' },
                    ...branches
                      .filter((b) => !session.context.companyId || b.companyId === session.context.companyId)
                      .map((b) => ({ value: b.id, label: b.name })),
                  ]}
                />
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidebarNav}</div>
          </aside>
        </div>
      ) : null}

      <div className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-20 flex h-[var(--header-height)] w-full min-w-0 shrink-0 items-center gap-2 border-b border-line bg-canvas-raised/80 px-3 backdrop-blur sm:gap-3 sm:px-4">
          <button
            type="button"
            className="btn-ghost shrink-0 px-2 py-1 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menu"
          >
            <Menu size={18} />
          </button>

          <div className="min-w-0 flex-1 truncate whitespace-nowrap text-xs text-ink-muted">
            <span className="text-ink-faint">CORE</span>
            {crumbs.length === 0 ? (
              <span> / Dashboard</span>
            ) : (
              crumbs.map((c) => (
                <span key={c}>
                  {' / '}
                  <span className="capitalize text-ink">{c.replace(/-/g, ' ')}</span>
                </span>
              ))
            )}
          </div>

          <div className="flex min-w-0 shrink-0 flex-nowrap items-center justify-end gap-1.5 sm:gap-2">
            <Select
              size="sm"
              ariaLabel="Organização"
              className="hidden w-[8.5rem] sm:block xl:w-[10.5rem]"
              value={session.context.organizationId}
              onChange={(val) => void switchContext({ organizationId: val })}
              options={session.organizations.map((o) => ({ value: o.id, label: o.name }))}
            />
            <Select
              size="sm"
              ariaLabel="Empresa"
              className="hidden w-[8.5rem] md:block xl:w-[10.5rem]"
              value={session.context.companyId || ''}
              onChange={(val) =>
                void switchContext({
                  organizationId: session.context.organizationId,
                  companyId: val || undefined,
                })
              }
              options={[
                { value: '', label: 'Empresa' },
                ...companies.map((c) => ({ value: c.id, label: c.tradeName || c.legalName })),
              ]}
            />
            <Select
              size="sm"
              ariaLabel="Filial"
              className="hidden w-[7.5rem] lg:block xl:w-[9.5rem]"
              value={session.context.branchId || ''}
              onChange={(val) =>
                void switchContext({
                  organizationId: session.context.organizationId,
                  companyId: session.context.companyId || undefined,
                  branchId: val || undefined,
                })
              }
              options={[
                { value: '', label: 'Filial' },
                ...branches
                  .filter((b) => !session.context.companyId || b.companyId === session.context.companyId)
                  .map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
            <ThemeSwitcher />
            <div className="hidden min-w-0 max-w-[11rem] items-center gap-2 rounded-md border border-line px-2.5 py-1 xl:flex">
              <div className="min-w-0 text-right">
                <div className="truncate text-xs font-medium text-ink">{session.user.name}</div>
                <div className="truncate text-[11px] text-ink-faint">{session.user.email}</div>
              </div>
            </div>
            <button
              className="btn-secondary shrink-0 whitespace-nowrap px-2.5 py-1.5 text-xs"
              type="button"
              onClick={() => void logout()}
              title="Sair"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}