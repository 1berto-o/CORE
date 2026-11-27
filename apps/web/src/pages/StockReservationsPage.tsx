import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';

type Row = { id: string; quantity: string; quantityConsumed: string; status: string; catalogItem?: { code: string; name: string }; salesOrder?: { number: string }; warehouse?: { code: string } };

export function StockReservationsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['reservations'], queryFn: () => api<{ data: Row[] }>('/stock-reservations?pageSize=100') });
  return (
    <div>
      <PageHeader title="Reservas" description="Reservas vinculadas a pedidos de venda." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Sem reservas" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Pedido</th><th>Produto</th><th>Armazém</th><th>Qtd</th><th>Consumido</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((r) => (
            <tr key={r.id}>
              <td>{r.salesOrder?.number}</td><td>{r.catalogItem?.code}</td><td>{r.warehouse?.code}</td>
              <td>{r.quantity}</td><td>{r.quantityConsumed}</td><td><StatusBadge status={r.status} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}
