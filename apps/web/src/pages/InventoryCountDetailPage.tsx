import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';

type Detail = { id: string; number: string; status: string; items: Array<{ itemCode: string; systemQty: string; countedQty?: string; varianceQty?: string; reason?: string }> };

export function InventoryCountDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string|null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['count', id], queryFn: () => api<Detail>(`/inventory-counts/${id}`), enabled: !!id });
  const act = useMutation({
    mutationFn: (action: string) => api(`/inventory-counts/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['count', id] }); },
    onError: (e: Error) => setError(e.message),
  });
  if (isLoading) return <LoadingBlock />;
  if (!data) return null;
  return (
    <div>
      <PageHeader title={`Inventário ${data.number}`} description={`Status: ${data.status}`}
        actions={<div className="flex flex-wrap gap-2">
          <Link className="btn-secondary" to="/inventory-counts">Voltar</Link>
          {hasPermission('inventory_counts.count') && ['DRAFT','COUNTING'].includes(data.status) ? <button className="btn-secondary" type="button" onClick={() => act.mutate('submit')}>Submeter</button> : null}
          {hasPermission('inventory_counts.approve') && data.status === 'PENDING_APPROVAL' ? <button className="btn-primary" type="button" onClick={() => act.mutate('approve')}>Aprovar ajustes</button> : null}
        </div>} />
      <ErrorBanner message={error} />
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Item</th><th>Sistema</th><th>Contado</th><th>Divergência</th><th>Motivo</th></tr></thead>
        <tbody>{data.items.map((i, idx) => (
          <tr key={idx}><td>{i.itemCode}</td><td>{i.systemQty}</td><td>{i.countedQty ?? '—'}</td><td>{i.varianceQty ?? '—'}</td><td>{i.reason || '—'}</td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
