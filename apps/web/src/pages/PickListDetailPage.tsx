import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';

type Detail = { id: string; number: string; status: string; items: Array<{ catalogItemId: string; itemCode: string; quantity: string; quantityPicked: string }> };

export function PickListDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string|null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['pick', id], queryFn: () => api<Detail>(`/pick-lists/${id}`), enabled: !!id });
  const complete = useMutation({
    mutationFn: () => api(`/pick-lists/${id}/complete`, { method: 'POST', body: {
      items: (data?.items || []).map((i) => ({ catalogItemId: i.catalogItemId, quantityPicked: Number(i.quantity) })),
    }}),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['pick', id] }); },
    onError: (e: Error) => setError(e.message),
  });
  if (isLoading) return <LoadingBlock />;
  if (!data) return null;
  return (
    <div>
      <PageHeader title={`Separação ${data.number}`} description={`Status: ${data.status}`}
        actions={<div className="flex gap-2">
          <Link className="btn-secondary" to="/pick-lists">Voltar</Link>
          {hasPermission('picking.complete') && data.status !== 'COMPLETED' ? <button className="btn-primary" type="button" onClick={() => complete.mutate()}>Concluir</button> : null}
        </div>} />
      <ErrorBanner message={error} />
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Qtd</th><th>Separado</th></tr></thead>
        <tbody>{data.items.map((i) => <tr key={i.catalogItemId}><td>{i.itemCode}</td><td>{i.quantity}</td><td>{i.quantityPicked}</td></tr>)}</tbody></table></div>
    </div>
  );
}
