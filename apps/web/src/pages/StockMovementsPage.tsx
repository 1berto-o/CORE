import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type Row = { id: string; type: string; quantity: string; reason?: string; createdAt: string; catalogItem?: { code: string; name: string }; warehouse?: { code: string } };

export function StockMovementsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['movements'], queryFn: () => api<{ data: Row[] }>('/stock-movements?pageSize=100') });
  return (
    <div>
      <PageHeader title="Movimentações" description="Livro imutável de estoque." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Sem movimentações" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Data</th><th>Tipo</th><th>Produto</th><th>Armazém</th><th>Qtd</th><th>Motivo</th></tr></thead>
          <tbody>{data.data.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleString('pt-BR')}</td>
              <td className="font-mono text-xs">{r.type}</td>
              <td>{r.catalogItem?.code}</td><td>{r.warehouse?.code}</td><td>{r.quantity}</td><td>{r.reason || '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}
