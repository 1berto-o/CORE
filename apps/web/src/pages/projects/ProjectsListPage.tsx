import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import {
  FormModal,
  fmtDate,
  fmtNumber,
  optNum,
  optStr,
  Pagination,
  ProgressBar,
  StatusPill,
  statusLabel,
  type FormValues,
} from '../../components/module-ui';
import {
  PROJECT_STATUSES,
  priorityOptions,
  type Paginated,
  type Portfolio,
  type Program,
  type Project,
} from './project-types';

export function ProjectsListPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const status = params.get('status') || '';
  const portfolioId = params.get('portfolioId') || '';
  const programId = params.get('programId') || '';

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };

  const q = useQuery({
    queryKey: ['projects-list', { status, portfolioId, programId, search, page }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (status) qs.set('status', status);
      if (portfolioId) qs.set('portfolioId', portfolioId);
      if (programId) qs.set('programId', programId);
      if (search.trim()) qs.set('q', search.trim());
      return api<Paginated<Project>>(`/projects?${qs.toString()}`);
    },
  });

  const canCreate = hasPermission('projects.projects.create');
  const portfoliosQ = useQuery({
    queryKey: ['project-portfolios'],
    queryFn: () => api<Portfolio[]>('/projects/portfolios'),
    enabled: hasPermission('projects.portfolios.read'),
  });
  const programsQ = useQuery({
    queryKey: ['project-programs', ''],
    queryFn: () => api<Program[]>('/projects/programs'),
    enabled: hasPermission('projects.portfolios.read'),
  });
  const partnersQ = useQuery({
    queryKey: ['customers-pick'],
    queryFn: () =>
      api<{ data: Array<{ id: string; legalName?: string; tradeName?: string }> }>('/customers?pageSize=100'),
    enabled: open && hasPermission('customers.read'),
  });

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      api<Project>('/projects', {
        method: 'POST',
        body: {
          name: v.name.trim(),
          description: optStr(v.description),
          objectives: optStr(v.objectives),
          priority: v.priority || undefined,
          portfolioId: optStr(v.portfolioId),
          programId: optStr(v.programId),
          partnerId: optStr(v.partnerId),
          plannedStartDate: optStr(v.plannedStartDate),
          plannedEndDate: optStr(v.plannedEndDate),
          budgetAmount: optNum(v.budgetAmount),
          currency: optStr(v.currency)?.toUpperCase(),
        },
      }),
    onSuccess: async (p) => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['projects-list'] });
      await qc.invalidateQueries({ queryKey: ['projects-dashboard'] });
      if (p?.id) navigate(`/projects/${p.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data || [];
  const portfolios = portfoliosQ.data || [];
  const programs = programsQ.data || [];
  const partners = partnersQ.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Projetos"
        description="Gerencie o ciclo de vida de projetos: planejamento, execução e encerramento."
        actions={
          canCreate ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Novo projeto
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="pj-f-q">
            Busca
          </label>
          <input
            id="pj-f-q"
            className="input"
            placeholder="Número ou nome"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="pj-f-status">
            Status
          </label>
          <Select
            id="pj-f-status"
            ariaLabel="Status"
            value={status}
            onChange={(v) => setFilter('status', v)}
            options={[
              { value: '', label: 'Todos' },
              ...PROJECT_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="pj-f-pf">
            Portfólio
          </label>
          <Select
            id="pj-f-pf"
            ariaLabel="Portfólio"
            value={portfolioId}
            onChange={(v) => setFilter('portfolioId', v)}
            loading={portfoliosQ.isLoading}
            options={[
              { value: '', label: 'Todos' },
              ...portfolios.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="pj-f-pg">
            Programa
          </label>
          <Select
            id="pj-f-pg"
            ariaLabel="Programa"
            value={programId}
            onChange={(v) => setFilter('programId', v)}
            loading={programsQ.isLoading}
            options={[
              { value: '', label: 'Todos' },
              ...programs.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
            ]}
          />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhum projeto encontrado" hint="Ajuste os filtros ou crie um novo projeto." />
      ) : null}
      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Nome</th>
                  <th>Status</th>
                  <th>Prioridade</th>
                  <th>Início</th>
                  <th>Término</th>
                  <th className="w-36">Progresso</th>
                  <th>Tarefas</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">
                      <Link className="text-accent hover:underline" to={`/projects/${r.id}`}>
                        {r.number}
                      </Link>
                    </td>
                    <td>{r.name}</td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td>
                      <StatusPill status={r.priority} />
                    </td>
                    <td>{fmtDate(r.plannedStartDate)}</td>
                    <td>{fmtDate(r.plannedEndDate)}</td>
                    <td>
                      <ProgressBar value={Number(r.percentComplete)} />
                      <span className="text-xs text-ink-faint">{fmtNumber(r.percentComplete, 0)}%</span>
                    </td>
                    <td>{r._count?.tasks ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={open}
        title="Novo projeto"
        idPrefix="pj"
        size="xl"
        submitLabel="Criar projeto"
        pending={create.isPending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(v) => {
          const start = optStr(v.plannedStartDate);
          const end = optStr(v.plannedEndDate);
          if (start && end && end < start) {
            setError('O término previsto deve ser igual ou posterior ao início previsto.');
            return;
          }
          setError(null);
          create.mutate(v);
        }}
        fields={[
          { name: 'name', label: 'Nome', required: true, maxLength: 255, full: true },
          { name: 'priority', label: 'Prioridade', type: 'select', options: priorityOptions(), defaultValue: 'MEDIUM', required: true },
          {
            name: 'currency',
            label: 'Moeda',
            defaultValue: 'BRL',
            maxLength: 3,
            pattern: /^[A-Za-z]{3}$/,
            patternMessage: 'Moeda: use 3 letras (ex.: BRL).',
          },
          { name: 'plannedStartDate', label: 'Início previsto', type: 'date' },
          { name: 'plannedEndDate', label: 'Término previsto', type: 'date' },
          { name: 'budgetAmount', label: 'Orçamento', type: 'number', min: 0 },
          {
            name: 'partnerId',
            label: 'Cliente',
            type: 'select',
            options: partners.map((p) => ({ value: p.id, label: p.tradeName || p.legalName || p.id })),
          },
          {
            name: 'portfolioId',
            label: 'Portfólio',
            type: 'select',
            options: portfolios.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
          },
          {
            name: 'programId',
            label: 'Programa',
            type: 'select',
            options: programs.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
          },
          { name: 'description', label: 'Descrição', type: 'textarea' },
          { name: 'objectives', label: 'Objetivos', type: 'textarea' },
        ]}
      />
    </div>
  );
}
