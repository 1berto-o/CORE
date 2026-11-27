import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { LoadingBlock, PageHeader } from '../components/ui';

type Dash = {
  productsControlled: number; onHand: string; reserved: string; blocked: string; available: string;
  activeReservations: number; pendingPurchases: number; pendingReceipts: number; pendingShipments: number;
  belowMinimum: Array<{ code: string; name: string; on_hand: string; min_stock_qty: string }>;
  recentEntries: Array<{ id: string; type: string; quantity: string; catalogItem?: { code: string; name: string }; createdAt: string }>;
  recentExits: Array<{ id: string; type: string; quantity: string; catalogItem?: { code: string; name: string }; createdAt: string }>;
};

export function InventoryDashboardPage() {
  const { data, isLoading } = useQuery({ queryKey: ['inv-dash'], queryFn: () => api<Dash>('/inventory/dashboard') });
  if (isLoading) return <LoadingBlock />;
  if (!data) return null;
  const cards = [
    ['Produtos', data.productsControlled],
    ['Disponível', data.available],
    ['Reservado', data.reserved],
    ['Bloqueado', data.blocked],
    ['Reservas ativas', data.activeReservations],
    ['Compras pendentes', data.pendingPurchases],
    ['Recebimentos', data.pendingReceipts],
    ['Expedições', data.pendingShipments],
  ];
  return (
    <div>
      <PageHeader title="Estoque" description="Indicadores operacionais em tempo real." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={String(label)} className="card-panel p-4">
            <div className="text-xs uppercase tracking-wide text-ink-faint">{label}</div>
            <div className="mt-2 font-display text-2xl">{value}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th colSpan={3}>Entradas recentes</th></tr></thead>
            <tbody>
              {data.recentEntries.map((m) => (
                <tr key={m.id}><td className="font-mono text-xs">{m.type}</td><td>{m.catalogItem?.name}</td><td>{m.quantity}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th colSpan={3}>Saídas recentes</th></tr></thead>
            <tbody>
              {data.recentExits.map((m) => (
                <tr key={m.id}><td className="font-mono text-xs">{m.type}</td><td>{m.catalogItem?.name}</td><td>{m.quantity}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {data.belowMinimum?.length ? (
        <div className="mt-4 table-wrap">
          <table className="data-table">
            <thead><tr><th>Abaixo do mínimo</th><th>Saldo</th><th>Mínimo</th></tr></thead>
            <tbody>
              {data.belowMinimum.map((i) => (
                <tr key={i.code}><td>{i.code} — {i.name}</td><td>{String(i.on_hand)}</td><td>{String(i.min_stock_qty)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
