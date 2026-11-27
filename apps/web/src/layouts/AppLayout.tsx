import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeftRight,
  Building2,
  ClipboardList,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Package,
  PackageCheck,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Tags,
  Truck,
  Users,
  Wallet,
  Banknote,
  CircleDollarSign,
  Warehouse,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import clsx from 'clsx';

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm: string | string[];
};

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard.read' },
  { to: '/organizations', label: 'Organizações', icon: Warehouse, perm: 'organizations.read' },
  { to: '/companies', label: 'Empresas', icon: Building2, perm: 'companies.read' },
  { to: '/branches', label: 'Filiais', icon: GitBranch, perm: 'branches.read' },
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
  { to: '/finance', label: 'Financeiro', icon: Wallet, perm: 'finance.dashboard.read' },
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
  { to: '/inventory', label: 'Estoque', icon: PackageCheck, perm: 'inventory.read' },
  { to: '/warehouses', label: 'Armazéns', icon: Warehouse, perm: 'warehouses.read' },
  { to: '/stock-balances', label: 'Saldos', icon: Package, perm: 'inventory.read' },
  { to: '/stock-movements', label: 'Movimentações', icon: ClipboardList, perm: 'stock_movements.read' },
  { to: '/stock-reservations', label: 'Reservas', icon: PackageCheck, perm: 'stock_reservations.read' },
  { to: '/stock-transfers', label: 'Transferências', icon: ArrowLeftRight, perm: 'stock_transfers.read' },
  { to: '/inventory-counts', label: 'Inventários', icon: ClipboardList, perm: 'inventory_counts.read' },
  { to: '/purchase-requests', label: 'Solic. compra', icon: ShoppingBag, perm: 'purchase_requests.read' },
  { to: '/purchase-orders', label: 'Ped. compra', icon: ShoppingBag, perm: 'purchase_orders.read' },
  { to: '/goods-receipts', label: 'Recebimentos', icon: PackageCheck, perm: 'goods_receipts.read' },
  { to: '/pick-lists', label: 'Separação', icon: Package, perm: 'picking.read' },
  { to: '/shipments', label: 'Expedições', icon: Truck, perm: 'shipments.read' },
  { to: '/users', label: 'Usuários', icon: Users, perm: 'users.read' },
  { to: '/roles', label: 'Papéis', icon: Shield, perm: 'roles.read' },
  { to: '/audit', label: 'Auditoria', icon: ClipboardList, perm: 'audit.read' },
  { to: '/settings', label: 'Configurações', icon: Settings, perm: 'settings.read' },
];

export function AppLayout() {
  const { session, logout, switchContext, hasPermission } = useAuth();
  const location = useLocation();
  const [companies, setCompanies] = useState<Array<{ id: string; tradeName?: string; legalName: string }>>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; companyId: string }>>([]);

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
  const visibleNav = NAV.filter((n) => {
    const perms = Array.isArray(n.perm) ? n.perm : [n.perm];
    return perms.some((p) => hasPermission(p));
  });

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="border-b border-line bg-canvas-raised/80 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-accent font-display text-sm font-bold text-white">
            C
          </div>
          <div>
            <div className="font-display text-lg font-semibold tracking-wide">CORE</div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-ink-faint">ERP</div>
          </div>
        </div>
        <nav className="space-y-1 px-3 pb-6">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition',
                    isActive
                      ? 'bg-accent/15 text-accent-strong'
                      : 'text-ink-muted hover:bg-canvas-overlay hover:text-ink',
                  )
                }
              >
                <Icon size={16} />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur">
          <div className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div className="text-xs text-ink-muted">
              <span className="text-ink-faint">CORE</span>
              {crumbs.length === 0 ? (
                <span> / Dashboard</span>
              ) : (
                crumbs.map((c) => (
                  <span key={c}>
                    {' / '}
                    <span className="capitalize text-ink">{c}</span>
                  </span>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="input max-w-[180px] py-1.5"
                value={session.context.organizationId}
                onChange={(e) =>
                  void switchContext({ organizationId: e.target.value })
                }
                aria-label="Organização"
              >
                {session.organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <select
                className="input max-w-[180px] py-1.5"
                value={session.context.companyId || ''}
                onChange={(e) =>
                  void switchContext({
                    organizationId: session.context.organizationId,
                    companyId: e.target.value || undefined,
                  })
                }
                aria-label="Empresa"
              >
                <option value="">Empresa</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.tradeName || c.legalName}
                  </option>
                ))}
              </select>
              <select
                className="input max-w-[180px] py-1.5"
                value={session.context.branchId || ''}
                onChange={(e) =>
                  void switchContext({
                    organizationId: session.context.organizationId,
                    companyId: session.context.companyId || undefined,
                    branchId: e.target.value || undefined,
                  })
                }
                aria-label="Filial"
              >
                <option value="">Filial</option>
                {branches
                  .filter((b) => !session.context.companyId || b.companyId === session.context.companyId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
              <div className="hidden items-center gap-2 rounded-md border border-line px-3 py-1.5 sm:flex">
                <div className="text-right">
                  <div className="text-xs font-medium text-ink">{session.user.name}</div>
                  <div className="text-[11px] text-ink-faint">{session.user.email}</div>
                </div>
              </div>
              <button className="btn-secondary" type="button" onClick={() => void logout()} title="Sair">
                <LogOut size={14} />
                Sair
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
