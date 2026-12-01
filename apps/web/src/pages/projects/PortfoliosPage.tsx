import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { FormModal, fmtMoney, optNum, optStr, StatusPill, type FormValues } from '../../components/module-ui';
import { priorityOptions, type Portfolio } from './project-types';

export function PortfoliosPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('projects.portfolios.manage');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['project-portfolios'],
    queryFn: () => api<Portfolio[]>('/projects/portfolios'),
  });

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      api('/projects/portfolios', {
        method: 'POST',
        body: {
          code: v.code.trim(),
          name: v.name.trim(),
          description: optStr(v.description),
          priority: v.priority || undefined,
          budgetAmount: optNum(v.budgetAmount),
          currency: optStr(v.currency)?.toUpperCase(),
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['project-portfolios'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Portfólios"
        description="Agrupamento estratégico de programas e projetos."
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
              Novo portfólio
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhum portfólio" hint="Crie o primeiro portfólio para organizar programas e projetos." />
      ) : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Prioridade</th>
                <th>Orçamento</th>
                <th>Programas</th>
                <th>Projetos</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.code}</td>
                  <td>
                    <Link className="text-accent hover:underline" to={`/projects/list?portfolioId=${r.id}`}>
                      {r.name}
                    </Link>
                  </td>
                  <td>
                    <StatusPill status={r.priority} />
                  </td>
                  <td>{fmtMoney(r.budgetAmount, r.currency)}</td>
                  <td>{r._count?.programs ?? 0}</td>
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
        title="Novo portfólio"
        idPrefix="pf"
        submitLabel="Criar portfólio"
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
          { name: 'priority', label: 'Prioridade', type: 'select', options: priorityOptions(), defaultValue: 'MEDIUM', required: true },
          { name: 'budgetAmount', label: 'Orçamento', type: 'number', min: 0 },
          {
            name: 'currency',
            label: 'Moeda',
            defaultValue: 'BRL',
            maxLength: 3,
            pattern: /^[A-Za-z]{3}$/,
            patternMessage: 'Moeda: use 3 letras (ex.: BRL).',
          },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
      />
    </div>
  );
}
