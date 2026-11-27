import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
type Term = { id: string; code: string; name: string; kind: string; installments: number; status: string };
export function PaymentTermsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['payment-terms'], queryFn: () => api<{ data: Term[] }>('/payment-terms') });
  return (
    <div>
      <PageHeader title="Condições de pagamento" description="À vista, prazo e parcelamentos com distribuição validada." />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !data?.data?.length ? <EmptyState title="Nenhuma condição" /> : null}
      {data?.data?.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Código</th><th>Nome</th><th>Tipo</th><th>Parcelas</th><th>Status</th></tr></thead>
          <tbody>{data.data.map((t) => (
            <tr key={t.id}><td className="font-mono text-xs">{t.code}</td><td>{t.name}</td><td>{t.kind}</td><td>{t.installments}</td><td><StatusBadge status={t.status} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </div>
  );
}

