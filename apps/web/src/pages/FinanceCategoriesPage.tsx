import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../components/ui';
import { Select } from '../components/Select';

type Category = { id: string; code: string; name: string; kind: string; status: string };
type CostCenter = { id: string; code: string; name: string; status: string };

export function FinanceCategoriesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [ccOpen, setCcOpen] = useState(false);
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<'income' | 'expense' | 'both'>('both');
  const [ccCode, setCcCode] = useState('');
  const [ccName, setCcName] = useState('');

  const cats = useQuery({
    queryKey: ['finance-categories'],
    queryFn: () => api<Category[]>('/finance-categories'),
    enabled: hasPermission('finance_categories.manage'),
  });

  const centers = useQuery({
    queryKey: ['cost-centers'],
    queryFn: () => api<CostCenter[]>('/cost-centers'),
    enabled: hasPermission('cost_centers.manage'),
  });

  const createCat = useMutation({
    mutationFn: () =>
      api('/finance-categories', {
        method: 'POST',
        body: { code: catCode, name: catName, kind: catKind },
      }),
    onSuccess: async () => {
      setCatOpen(false);
      await qc.invalidateQueries({ queryKey: ['finance-categories'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const createCc = useMutation({
    mutationFn: () =>
      api('/cost-centers', {
        method: 'POST',
        body: { code: ccCode, name: ccName },
      }),
    onSuccess: async () => {
      setCcOpen(false);
      await qc.invalidateQueries({ queryKey: ['cost-centers'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const canCat = hasPermission('finance_categories.manage');
  const canCc = hasPermission('cost_centers.manage');

  return (
    <div>
      <PageHeader title="Categorias e centros de custo" description="Classificação financeira." />
      <ErrorBanner message={error} />

      {canCat ? (
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Categorias</h2>
            <button className="btn-primary" type="button" onClick={() => { setError(null); setCatOpen(true); }}>
              Nova categoria
            </button>
          </div>
          {cats.isLoading ? <LoadingBlock /> : null}
          {!cats.isLoading && !cats.data?.length ? <EmptyState title="Nenhuma categoria" /> : null}
          {cats.data?.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nome</th>
                    <th>Natureza</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cats.data.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs">{c.code}</td>
                      <td>{c.name}</td>
                      <td>{c.kind}</td>
                      <td className="font-mono text-xs">{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {canCc ? (
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Centros de custo</h2>
            <button className="btn-primary" type="button" onClick={() => { setError(null); setCcOpen(true); }}>
              Novo centro
            </button>
          </div>
          {centers.isLoading ? <LoadingBlock /> : null}
          {!centers.isLoading && !centers.data?.length ? <EmptyState title="Nenhum centro de custo" /> : null}
          {centers.data?.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nome</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {centers.data.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs">{c.code}</td>
                      <td>{c.name}</td>
                      <td className="font-mono text-xs">{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {!canCat && !canCc ? (
        <p className="text-ink-muted">Sem permissão para gerenciar categorias ou centros de custo.</p>
      ) : null}

      <Modal open={catOpen} title="Nova categoria" onClose={() => setCatOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Código</label>
            <input className="input" value={catCode} onChange={(e) => setCatCode(e.target.value)} />
          </div>
          <div>
            <label className="label">Nome</label>
            <input className="input" value={catName} onChange={(e) => setCatName(e.target.value)} />
          </div>
          <div>
            <label className="label">Natureza</label>
            <Select
              ariaLabel="Natureza"
              value={catKind}
              onChange={(v) => setCatKind(v as typeof catKind)}
              options={[
                { value: 'income', label: 'Receita' },
                { value: 'expense', label: 'Despesa' },
                { value: 'both', label: 'Ambos' },
              ]}
            />
          </div>
          <button className="btn-primary w-full" type="button" disabled={createCat.isPending} onClick={() => { setError(null); createCat.mutate(); }}>
            Criar
          </button>
        </div>
      </Modal>

      <Modal open={ccOpen} title="Novo centro de custo" onClose={() => setCcOpen(false)}>
        <ErrorBanner message={error} />
        <div className="space-y-3">
          <div>
            <label className="label">Código</label>
            <input className="input" value={ccCode} onChange={(e) => setCcCode(e.target.value)} />
          </div>
          <div>
            <label className="label">Nome</label>
            <input className="input" value={ccName} onChange={(e) => setCcName(e.target.value)} />
          </div>
          <button className="btn-primary w-full" type="button" disabled={createCc.isPending} onClick={() => { setError(null); createCc.mutate(); }}>
            Criar
          </button>
        </div>
      </Modal>
    </div>
  );
}