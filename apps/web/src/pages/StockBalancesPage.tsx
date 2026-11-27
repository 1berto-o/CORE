import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type Row = { id: string; onHand: string; reserved: string; blocked: string; available: string; catalogItem?: { code: string; name: string }; warehouse?: { code: string }; location?: { code: string } };

export function StockBalancesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['balances'], queryFn: () => api<{ data: Row[] }>('/inventory/balances?pageSize=100') });
  return (
    <div>
      <PageHeader title="Saldos de estoque" description="Físico, reservado, bloqueado e disponível por localização." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Sem saldos" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Produto</th><th>Armazém</th><th>Local</th><th>Físico</th><th>Reservado</th><th>Bloqueado</th><th>Disponível</th></tr></thead>
          <tbody>{data.data.map((r) => (
            <tr key={r.id}>
              <td>{r.catalogItem?.code} — {r.catalogItem?.name}</td>
              <td>{r.warehouse?.code}</td><td>{r.location?.code}</td>
              <td>{r.onHand}</td><td>{r.reserved}</td><td>{r.blocked}</td><td className="font-medium">{r.available}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}
