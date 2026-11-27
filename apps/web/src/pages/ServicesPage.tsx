import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';

type Item = { id: string; code: string; name: string; referencePrice?: string; status: string; unit?: { code: string } };

export function ServicesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['services'], queryFn: () => api<{ data: Item[] }>('/services') });
  return (
    <div>
      <PageHeader title="Serviços" description="Itens comercializáveis sem estoque físico obrigatório." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhum serviço" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Código</th><th>Nome</th><th>Unidade</th><th>Preço ref.</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((i) => (
            <tr key={i.id}><td className="font-mono text-xs">{i.code}</td><td className="font-medium">{i.name}</td>
            <td>{i.unit?.code || '—'}</td><td>{i.referencePrice ?? '—'}</td><td><StatusBadge status={i.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}

