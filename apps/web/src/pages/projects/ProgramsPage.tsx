import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { FormModal, optStr, StatusPill, type FormValues } from '../../components/module-ui';
import type { Portfolio, Program } from './project-types';

export function ProgramsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('projects.portfolios.manage');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [portfolioId, setPortfolioId] = useState('');

  const portfoliosQ = useQuery({
    queryKey: ['project-portfolios'],
    queryFn: () => api<Portfolio[]>('/projects/portfolios'),
  });

  const q = useQuery({
    queryKey: ['project-programs', portfolioId],
    queryFn: () => api<Program[]>(`/projects/programs${portfolioId ? `?portfolioId=${portfolioId}` : ''}`),
  });

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      api('/projects/programs', {
        method: 'POST',
        body: {
          code: v.code.trim(),
          name: v.name.trim(),
          portfolioId: optStr(v.portfolioId),
          description: optStr(v.description),
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['project-programs'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data || [];
  const portfolios = portfoliosQ.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Programas"
        description="Conjuntos de projetos relacionados dentro de um portfólio."
        actions={
          canManage ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Novo programa
            </button>
          ) : null
        }
      />
      <div className="mb-4 max-w-xs">
        <label className="label" htmlFor="pg-filter">
          Portfólio
        </label>
        <Select
          id="pg-filter"
          ariaLabel="Portfólio"
          value={portfolioId}
          onChange={setPortfolioId}
          loading={portfoliosQ.isLoading}
          options={[
            { value: '', label: 'Todos' },
            ...portfolios.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
          ]}
        />
      </div>
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhum programa" hint="Crie um programa para agrupar projetos relacionados." />
      ) : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Portfólio</th>
                <th>Projetos</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.code}</td>
                  <td>
                    <Link className="text-accent hover:underline" to={`/projects/list?programId=${r.id}`}>
                      {r.name}
                    </Link>
                  </td>
                  <td>{r.portfolio ? `${r.portfolio.code} — ${r.portfolio.name}` : '—'}</td>
                  <td>{r._count?.projects ?? 0}</td>
                  <td>
                    <StatusPill status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <FormModal
        open={open}
        title="Novo programa"
        idPrefix="pg"
        submitLabel="Criar programa"
        pending={create.isPending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(v) => {
          setError(null);
          create.mutate(v);
        }}
        fields={[
          { name: 'code', label: 'Código', required: true, maxLength: 40 },
          { name: 'name', label: 'Nome', required: true, maxLength: 200 },
          {
            name: 'portfolioId',
            label: 'Portfólio',
            type: 'select',
            full: true,
            options: portfolios.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
          },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
      />
    </div>
  );
}
