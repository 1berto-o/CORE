import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
type Unit = { id: string; code: string; name: string; symbol?: string; status: string };
export function UnitsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['units'], queryFn: () => api<Unit[]>('/units') });
  return (
    <div>
      <PageHeader title="Unidades de medida" description="Unidades configuráveis do catálogo." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.length ? <EmptyState title="Nenhuma unidade" /> : null}
      {data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Código</th><th>Nome</th><th>Símbolo</th><th>Status</th></tr></thead>
          <tbody>{data.map((u) => (
            <tr key={u.id}><td className="font-mono text-xs">{u.code}</td><td>{u.name}</td><td>{u.symbol || '—'}</td><td><StatusBadge status={u.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}

