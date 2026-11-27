import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader } from '../components/ui';

type Order = {
  id: string;
  number: string;
  status: string;
  totalAmount: string;
  partner?: { legalName: string };
  quotation?: { number: string } | null;
  createdAt: string;
};

export function SalesOrdersPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sales-orders'],
    queryFn: () => api<{ data: Order[] }>('/sales-orders'),
  });

  return (
    <div>
      <PageHeader
        title="Pedidos de venda"
        description="Pedidos com snapshots comerciais, numeração segura e rastreio de orçamento."
      />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum pedido" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Cliente</th>
                <th>Orçamento</th>
                <th>Status</th>
                <th>Total</th>
                <th>Criado em</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link className="text-accent-strong hover:underline" to={`/sales-orders/${o.id}`}>
                      {o.number}
                    </Link>
                  </td>
                  <td>{o.partner?.legalName || '—'}</td>
                  <td>{o.quotation?.number || '—'}</td>
                  <td className="font-mono text-xs">{o.status}</td>
                  <td>{o.totalAmount}</td>
                  <td>{new Date(o.createdAt).toLocaleString('pt-BR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
