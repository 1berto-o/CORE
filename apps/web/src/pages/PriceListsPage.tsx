import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
type List = { id: string; name: string; currency: string; validFrom: string; validTo?: string; status: string; _count?: { items: number } };
export function PriceListsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['price-lists'], queryFn: () => api<{ data: List[] }>('/price-lists') });
  return (
    <div>
      <PageHeader title="Tabelas de preços" description="Vigência e preços por item sem sobrescrever snapshots comerciais." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhuma tabela" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Nome</th><th>Moeda</th><th>Vigência</th><th>Itens</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((l) => (
            <tr key={l.id}><td className="font-medium">{l.name}</td><td>{l.currency}</td>
            <td className="text-xs">{new Date(l.validFrom).toLocaleDateString('pt-BR')}{l.validTo ? ` → ${new Date(l.validTo).toLocaleDateString('pt-BR')}` : ''}</td>
            <td>{l._count?.items ?? '—'}</td><td><StatusBadge status={l.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}

