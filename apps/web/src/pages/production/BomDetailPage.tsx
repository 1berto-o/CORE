import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Detail = {
  id: string;
  code?: string;
  name?: string;
  version?: string;
  status?: string;
  items?: Array<{ id: string; componentCode?: string; componentName?: string; quantity?: string }>;
};

export function BomDetailPage() {
  const { id = '' } = useParams();
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['bom', id],
    queryFn: () => api<Detail>(`/boms/${id}`),
    enabled: !!id,
  });

  if (isLoading) return <LoadingBlock />;
  if (isError) {
    return (
      <div>
        <PageHeader
          title="Estrutura BOM"
          actions={
            <Link className="btn-secondary" to="/boms">
              Voltar
            </Link>
          }
        />
        <ErrorBanner message={queryErrorMessage(error)} />
        <EmptyState title="BOM não encontrada ou módulo indisponível" />
      </div>
    );
  }
  if (!data) return null;

  return (
    <div>
      <PageHeader
        title={data.name || data.code || `BOM ${data.id.slice(0, 8)}`}
        description={[data.code, data.version ? `v${data.version}` : null].filter(Boolean).join(' · ')}
        actions={
          <Link className="btn-secondary" to="/boms">
            Voltar
          </Link>
        }
      />
      {data.status ? <div className="mb-4"><StatusBadge status={data.status} /></div> : null}
      {!data.items?.length ? (
        <EmptyState title="Sem itens na estrutura" />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Componente</th>
                <th>Qtd</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((line) => (
                <tr key={line.id}>
                  <td>
                    {line.componentCode || '—'} {line.componentName ? `— ${line.componentName}` : ''}
                  </td>
                  <td>{line.quantity ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}