import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';

type Detail = {
  id: string;
  number?: string;
  status?: string;
  quantity?: string;
  productName?: string;
  operations?: Array<{ id: string; name?: string; sequence?: number; status?: string }>;
};

export function ProductionOrderDetailPage() {
  const { id = '' } = useParams();
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ['production-order', id],
    queryFn: () => api<Detail>(`/production-orders/${id}`),
    enabled: !!id,
  });

  if (isLoading) return <LoadingBlock />;
  if (isError) {
    return (
      <div>
        <PageHeader
          title="Ordem de produção"
          actions={
            <Link className="btn-secondary" to="/production-orders">
              Voltar
            </Link>
          }
        />
        <ErrorBanner message={queryErrorMessage(error)} />
        <EmptyState title="Ordem não encontrada ou módulo indisponível" />
      </div>
    );
  }
  if (!data) return null;

  return (
    <div>
      <PageHeader
        title={`OP ${data.number || data.id.slice(0, 8)}`}
        description={data.productName || undefined}
        actions={
          <Link className="btn-secondary" to="/production-orders">
            Voltar
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3 text-sm text-ink-muted">
        {data.status ? <StatusBadge status={data.status} /> : null}
        {data.quantity ? <span>Qtd: {data.quantity}</span> : null}
      </div>
      {!data.operations?.length ? (
        <EmptyState title="Sem operações registradas" />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Seq.</th>
                <th>Operação</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.operations.map((op) => (
                <tr key={op.id}>
                  <td>{op.sequence ?? '—'}</td>
                  <td>{op.name || '—'}</td>
                  <td>{op.status ? <StatusBadge status={op.status} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}