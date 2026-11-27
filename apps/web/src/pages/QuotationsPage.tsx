import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';

type Quotation = {
  id: string;
  number: string;
  status: string;
  totalAmount: string;
  partner?: { legalName: string };
  createdAt: string;
};
type Partner = { id: string; legalName: string };
type Item = { id: string; name: string; code: string };
type Term = { id: string; name: string };
type Form = { partnerId: string; catalogItemId: string; quantity: number; paymentTermId?: string };

export function QuotationsPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, reset } = useForm<Form>({ defaultValues: { quantity: 1 } });

  const list = useQuery({
    queryKey: ['quotations'],
    queryFn: () => api<{ data: Quotation[] }>('/quotations'),
  });
  const customers = useQuery({
    queryKey: ['customers'],
    queryFn: () => api<{ data: Partner[] }>('/customers'),
    enabled: open,
  });
  const products = useQuery({
    queryKey: ['catalog-items'],
    queryFn: () => api<{ data: Item[] }>('/catalog-items?pageSize=100'),
    enabled: open,
  });
  const terms = useQuery({
    queryKey: ['payment-terms'],
    queryFn: () => api<{ data: Term[] }>('/payment-terms'),
    enabled: open,
  });

  const create = useMutation({
    mutationFn: (body: Form) =>
      api('/quotations', {
        method: 'POST',
        body: {
          partnerId: body.partnerId,
          companyId: session?.context.companyId,
          branchId: session?.context.branchId || undefined,
          paymentTermId: body.paymentTermId || undefined,
          validUntil: new Date(Date.now() + 15 * 86400000).toISOString(),
          items: [{ catalogItemId: body.catalogItemId, quantity: Number(body.quantity) }],
          idempotencyKey: `ui-quote-${Date.now()}`,
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      reset({ quantity: 1 });
      await qc.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div>
      <PageHeader
        title="Orçamentos"
        description="Ciclo comercial com estados explícitos e conversão para pedido."
        actions={
          hasPermission('quotations.create') ? (
            <button className="btn-primary" type="button" onClick={() => setOpen(true)}>
              Novo orçamento
            </button>
          ) : null
        }
      />
      {list.isLoading ? <LoadingBlock /> : null}
      {!list.isLoading && !list.data?.data?.length ? <EmptyState title="Nenhum orçamento" /> : null}
      {list.data?.data?.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Cliente</th>
                <th>Status</th>
                <th>Total</th>
                <th>Criado em</th>
              </tr>
            </thead>
            <tbody>
              {list.data.data.map((q) => (
                <tr key={q.id}>
                  <td>
                    <Link className="text-accent-strong hover:underline" to={`/quotations/${q.id}`}>
                      {q.number}
                    </Link>
                  </td>
                  <td>{q.partner?.legalName || '—'}</td>
                  <td className="font-mono text-xs">{q.status}</td>
                  <td>{q.totalAmount}</td>
                  <td>{new Date(q.createdAt).toLocaleString('pt-BR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Novo orçamento" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form
          className="space-y-3"
          onSubmit={handleSubmit((v) => {
            setError(null);
            create.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="q-partner">
              Cliente
            </label>
            <select id="q-partner" className="input" {...register('partnerId', { required: true })}>
              <option value="">Selecione</option>
              {(customers.data?.data || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="q-item">
              Item
            </label>
            <select id="q-item" className="input" {...register('catalogItemId', { required: true })}>
              <option value="">Selecione</option>
              {(products.data?.data || []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.code} — {i.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="q-qty">
              Quantidade
            </label>
            <input
              id="q-qty"
              className="input"
              type="number"
              step="0.0001"
              {...register('quantity', { required: true, valueAsNumber: true })}
            />
          </div>
          <div>
            <label className="label" htmlFor="q-term">
              Condição de pagamento
            </label>
            <select id="q-term" className="input" {...register('paymentTermId')}>
              <option value="">Nenhuma</option>
              {(terms.data?.data || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            Criar
          </button>
        </form>
      </Modal>
    </div>
  );
}
