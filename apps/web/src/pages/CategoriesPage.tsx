import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
type Cat = { id: string; code: string; name: string; parentId?: string|null; status: string };
export function CategoriesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['categories'], queryFn: () => api<Cat[]>('/categories') });
  return (
    <div>
      <PageHeader title="Categorias" description="Hierarquia de categorias de produtos e serviços." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.length ? <EmptyState title="Nenhuma categoria" /> : null}
      {data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Código</th><th>Nome</th><th>Pai</th><th>Status</th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id}><td className="font-mono text-xs">{c.code}</td><td>{c.name}</td>
            <td className="font-mono text-xs">{c.parentId ? c.parentId.slice(0,8) : '—'}</td>
            <td><StatusBadge status={c.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}

