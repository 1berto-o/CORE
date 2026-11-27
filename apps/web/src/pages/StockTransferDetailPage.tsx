import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';

type Detail = { id: string; number: string; status: string; items: Array<{ itemCode: string; itemName: string; quantity: string }>; history: Array<{ toStatus: string; createdAt: string }> };

export function StockTransferDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string|null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['transfer', id], queryFn: () => api<Detail>(`/stock-transfers/${id}`), enabled: !!id });
  const act = useMutation({
    mutationFn: (action: string) => api(`/stock-transfers/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['transfer', id] }); },
    onError: (e: Error) => setError(e.message),
  });
  if (isLoading) return <LoadingBlock />;
  if (!data) return null;
  return (
    <div>
      <PageHeader title={`Transferência ${data.number}`} description={`Status: ${data.status}`}
        actions={<div className="flex flex-wrap gap-2">
          <Link className="btn-secondary" to="/stock-transfers">Voltar</Link>
          {hasPermission('stock_transfers.create') && data.status === 'DRAFT' ? <button className="btn-secondary" type="button" onClick={() => act.mutate('submit')}>Enviar</button> : null}
          {hasPermission('stock_transfers.approve') && data.status === 'PENDING_APPROVAL' ? <button className="btn-primary" type="button" onClick={() => act.mutate('approve')}>Aprovar</button> : null}
          {hasPermission('stock_transfers.dispatch') && data.status === 'APPROVED' ? <button className="btn-primary" type="button" onClick={() => act.mutate('dispatch')}>Despachar</button> : null}
          {hasPermission('stock_transfers.receive') && data.status === 'IN_TRANSIT' ? <button className="btn-primary" type="button" onClick={() => act.mutate('receive')}>Receber</button> : null}
        </div>} />
      <ErrorBanner message={error} />
      <div className="table-wrap mb-4"><table className="data-table"><thead><tr><th>Item</th><th>Qtd</th></tr></thead>
        <tbody>{data.items.map((i, idx) => <tr key={idx}><td>{i.itemCode} — {i.itemName}</td><td>{i.quantity}</td></tr>)}</tbody></table></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Histórico</th><th>Quando</th></tr></thead>
        <tbody>{data.history.map((h, idx) => <tr key={idx}><td>{h.toStatus}</td><td>{new Date(h.createdAt).toLocaleString('pt-BR')}</td></tr>)}</tbody></table></div>
    </div>
  );
}
