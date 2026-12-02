import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';

type Carrier = { id: string; name: string; code: string };
type FreightTable = {
  id: string;
  code: string;
  name: string;
  status: string;
  carrier?: Carrier;
  lines?: unknown[];
};
type Quote = {
  id: string;
  number: string;
  originRegion: string;
  destRegion: string;
  weightKg: string;
  status: string;
  options?: Array<{ id: string; carrierName: string; amount: string; leadTimeDays: number; rank: number }>;
};

export function FreightTablesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      carrierId: '',
      code: '',
      name: '',
      validFrom: new Date().toISOString().slice(0, 10),
      originRegion: 'SP',
      destRegion: 'RJ',
      weightToKg: 1000,
      fixedAmount: 50,
      perKgAmount: 1,
      perM3Amount: 0,
      minAmount: 50,
      leadTimeDays: 2,
    },
  });
  const q = useQuery({
    queryKey: ['freight-tables'],
    queryFn: () => api<{ data: FreightTable[] }>('/freight-tables?pageSize=100'),
  });
  const carriers = useQuery({
    queryKey: ['carriers'],
    queryFn: () => api<{ data: Carrier[] }>('/carriers?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/freight-tables', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['freight-tables'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const activate = useMutation({
    mutationFn: (id: string) => api(`/freight-tables/${id}/activate`, { method: 'POST', body: {} }),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ['freight-tables'] }),
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Tabelas de frete"
        description="Vigência, faixas e valores calculados no backend."
        actions={
          hasPermission('freight_tables.manage') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova tabela
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma tabela de frete" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Transportadora</th>
                <th>Linhas</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.carrier?.name || '—'}</td>
                  <td>{r.lines?.length ?? 0}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="text-right">
                    {hasPermission('freight_tables.manage') && r.status !== 'ACTIVE' ? (
                      <button className="btn-ghost text-xs" type="button" onClick={() => activate.mutate(r.id)}>
                        Ativar
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova tabela de frete" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              carrierId: v.carrierId,
              code: v.code,
              name: v.name,
              validFrom: v.validFrom,
              lines: [
                {
                  originRegion: v.originRegion,
                  destRegion: v.destRegion,
                  weightFromKg: 0,
                  weightToKg: Number(v.weightToKg),
                  volumeFromM3: 0,
                  volumeToM3: 999999,
                  fixedAmount: Number(v.fixedAmount),
                  perKgAmount: Number(v.perKgAmount),
                  perM3Amount: Number(v.perM3Amount),
                  adValoremPct: 0,
                  minAmount: Number(v.minAmount),
                  leadTimeDays: Number(v.leadTimeDays),
                },
              ],
            });
          })}
        >
          <div>
            <label className="label" htmlFor="ft-carrier">
              Transportadora
            </label>
            <FormSelect
              id="ft-carrier"
              control={form.control}
              name="carrierId"
              rules={{ required: true }}
              ariaLabel="Transportadora"
              loading={carriers.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(carriers.data?.data || []).map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ft-code">
                Código
              </label>
              <input id="ft-code" className="input" {...form.register('code', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="ft-from">
                Vigência inicial
              </label>
              <input id="ft-from" className="input" type="date" {...form.register('validFrom', { required: true })} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ft-name">
              Nome
            </label>
            <input id="ft-name" className="input" {...form.register('name', { required: true })} />
          </div>
          <p className="text-xs text-ink-muted">Primeira faixa (pode ampliar depois via API/admin).</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ft-o">
                Origem
              </label>
              <input id="ft-o" className="input" {...form.register('originRegion', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="ft-d">
                Destino
              </label>
              <input id="ft-d" className="input" {...form.register('destRegion', { required: true })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="ft-fix">
                Fixo
              </label>
              <input id="ft-fix" className="input" type="number" step="0.01" {...form.register('fixedAmount', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="ft-kg">
                Por kg
              </label>
              <input id="ft-kg" className="input" type="number" step="0.01" {...form.register('perKgAmount', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="ft-min">
                Mínimo
              </label>
              <input id="ft-min" className="input" type="number" step="0.01" {...form.register('minAmount', { valueAsNumber: true })} />
            </div>
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Salvar
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function FreightQuotesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { originRegion: 'SP', destRegion: 'RJ', weightKg: 10, volumeM3: 1, goodsValue: 0 },
  });
  const q = useQuery({
    queryKey: ['freight-quotes'],
    queryFn: () => api<{ data: Quote[] }>('/freight-quotes?pageSize=50'),
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Quote>('/freight-quotes', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['freight-quotes'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const select = useMutation({
    mutationFn: ({ quoteId, optionId }: { quoteId: string; optionId: string }) =>
      api(`/freight-quotes/${quoteId}/options/${optionId}/select`, { method: 'POST', body: {} }),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ['freight-quotes'] }),
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Cotações de frete"
        description="Comparação determinística entre transportadoras (cálculo no servidor)."
        actions={
          hasPermission('freight_quotes.manage') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova cotação
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma cotação" /> : null}
      {rows.length ? (
        <div className="space-y-4">
          {rows.map((r) => (
            <div key={r.id} className="card-panel p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xs text-ink-muted">{r.number}</div>
                  <div className="font-medium">
                    {r.originRegion} → {r.destRegion} · {r.weightKg} kg
                  </div>
                </div>
                <StatusBadge status={r.status} />
              </div>
              {(r.options || []).length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Transportadora</th>
                        <th>Valor</th>
                        <th>Prazo</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {(r.options || []).map((o) => (
                        <tr key={o.id}>
                          <td>{o.rank}</td>
                          <td>{o.carrierName}</td>
                          <td>{o.amount}</td>
                          <td>{o.leadTimeDays}d</td>
                          <td className="text-right">
                            {hasPermission('freight_quotes.manage') && r.status !== 'SELECTED' ? (
                              <button
                                className="btn-ghost text-xs"
                                type="button"
                                onClick={() => {
                                  if (confirm('Selecionar esta opção de frete?')) {
                                    select.mutate({ quoteId: r.id, optionId: o.id });
                                  }
                                }}
                              >
                                Selecionar
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-ink-muted">Nenhuma opção encontrada para os parâmetros.</p>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <Modal open={open} title="Nova cotação" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              originRegion: v.originRegion,
              destRegion: v.destRegion,
              weightKg: Number(v.weightKg),
              volumeM3: Number(v.volumeM3 || 0),
              goodsValue: Number(v.goodsValue || 0),
            });
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="q-o">
                Origem
              </label>
              <input id="q-o" className="input" {...form.register('originRegion', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="q-d">
                Destino
              </label>
              <input id="q-d" className="input" {...form.register('destRegion', { required: true })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="q-w">
                Peso (kg)
              </label>
              <input id="q-w" className="input" type="number" step="0.01" {...form.register('weightKg', { valueAsNumber: true, required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="q-v">
                Volume (m³)
              </label>
              <input id="q-v" className="input" type="number" step="0.01" {...form.register('volumeM3', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="q-g">
                Valor mercadoria
              </label>
              <input id="q-g" className="input" type="number" step="0.01" {...form.register('goodsValue', { valueAsNumber: true })} />
            </div>
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Calcular opções
          </button>
        </form>
      </Modal>
    </div>
  );
}
