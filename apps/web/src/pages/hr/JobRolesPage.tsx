import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtMoney, InlineEmpty, optStr, Pagination, type FormValues } from '../../components/module-ui';
import {
  CURRENCY_PATTERN,
  FilterSelect,
  HrStatus,
  HrTable,
  intOrUndef,
  numOrUndef,
  QueryState,
  SearchFilter,
  usePick,
} from './hr-ui';
import { ENTITY_STATUS_LABELS, labelOptions, type JobRole, type JobRoleCompetency, type Paginated } from './hr-types';

type Item = { competencyId: string; requiredLevel: number };

function JobRoleCompetenciesModal({ role, canManage, onClose }: { role: JobRole; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const competencies = usePick('competencies');
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newComp, setNewComp] = useState('');
  const [newLevel, setNewLevel] = useState('3');

  const q = useQuery({
    queryKey: ['hr-job-role-competencies', role.id],
    queryFn: () => api<JobRoleCompetency[]>(`/hr/job-roles/${role.id}/competencies`),
  });

  useEffect(() => {
    if (q.data && !loaded) {
      setItems(q.data.map((c) => ({ competencyId: c.competencyId, requiredLevel: c.requiredLevel })));
      setLoaded(true);
    }
  }, [q.data, loaded]);

  const save = useMutation({
    mutationFn: () => api(`/hr/job-roles/${role.id}/competencies`, { method: 'PUT', body: { items } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['hr-job-roles'] });
      await qc.invalidateQueries({ queryKey: ['hr-job-role-competencies', role.id] });
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const add = () => {
    const level = intOrUndef(newLevel);
    if (!newComp) return setError('Selecione uma competência.');
    if (!level || level < 1 || level > 5) return setError('O nível exigido deve estar entre 1 e 5.');
    if (items.some((i) => i.competencyId === newComp)) return setError('Esta competência já foi adicionada.');
    setError(null);
    setItems((p) => [...p, { competencyId: newComp, requiredLevel: level }]);
    setNewComp('');
  };

  return (
    <Modal open title={`Competências exigidas — ${role.name}`} size="lg" onClose={onClose}>
      <div className="space-y-3">
        <ErrorBanner message={error} />
        {q.isLoading ? <LoadingBlock /> : null}
        <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
        {loaded && !items.length ? <InlineEmpty>Nenhuma competência exigida para este cargo.</InlineEmpty> : null}
        {items.length ? (
          <HrTable heads={['Competência', 'Nível exigido', ...(canManage ? [''] : [])]}>
            {items.map((i) => (
              <tr key={i.competencyId}>
                <td>{competencies.labelOf(i.competencyId)}</td>
                <td>
                  {canManage ? (
                    <input
                      className="input w-20 py-1"
                      type="number"
                      min={1}
                      max={5}
                      aria-label="Nível exigido"
                      value={i.requiredLevel}
                      onChange={(e) =>
                        setItems((p) =>
                          p.map((x) =>
                            x.competencyId === i.competencyId ? { ...x, requiredLevel: Number(e.target.value) || 1 } : x,
                          ),
                        )
                      }
                    />
                  ) : (
                    i.requiredLevel
                  )}
                </td>
                {canManage ? (
                  <td>
                    <button
                      className="text-danger hover:underline"
                      type="button"
                      onClick={() => setItems((p) => p.filter((x) => x.competencyId !== i.competencyId))}
                    >
                      Remover
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </HrTable>
        ) : null}
        {canManage ? (
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_auto]">
            <div>
              <label className="label" htmlFor="jr-comp">
                Adicionar competência
              </label>
              <select id="jr-comp" className="input" value={newComp} onChange={(e) => setNewComp(e.target.value)}>
                <option value="">Selecione...</option>
                {competencies.options
                  .filter((o) => !items.some((i) => i.competencyId === o.value))
                  .map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="jr-level">
                Nível (1-5)
              </label>
              <input id="jr-level" className="input" type="number" min={1} max={5} value={newLevel} onChange={(e) => setNewLevel(e.target.value)} />
            </div>
            <button className="btn-secondary" type="button" onClick={add}>
              Adicionar
            </button>
          </div>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-secondary" type="button" onClick={onClose}>
            {canManage ? 'Cancelar' : 'Fechar'}
          </button>
          {canManage ? (
            <button className="btn-primary" type="button" disabled={save.isPending || !loaded} onClick={() => save.mutate()}>
              Salvar competências
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export function JobRolesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.positions.manage');
  const canComp = hasPermission('hr.employees.compensation.read');
  const canCompRead = hasPermission('hr.competencies.read');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: JobRole } | null>(null);
  const [compRole, setCompRole] = useState<JobRole | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [departmentId, setDepartmentId] = useState('');

  const departments = usePick('departments');

  const q = useQuery({
    queryKey: ['hr-job-roles', { page, search, status, departmentId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (departmentId) qs.set('departmentId', departmentId);
      return api<Paginated<JobRole>>(`/hr/job-roles?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id ? api(`/hr/job-roles/${a.id}`, { method: 'PATCH', body: a.body }) : api('/hr/job-roles', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-job-roles'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    const min = numOrUndef(v.salaryMin);
    const max = numOrUndef(v.salaryMax);
    if (min !== undefined && max !== undefined && max < min) {
      setError('A faixa salarial máxima deve ser maior ou igual à mínima.');
      return;
    }
    const body: Record<string, unknown> = {
      name: v.name.trim(),
      description: optStr(v.description),
      departmentId: edit ? v.departmentId || null : optStr(v.departmentId),
      level: intOrUndef(v.level),
    };
    if (canComp) {
      body.salaryMin = min;
      body.salaryMax = max;
      body.currency = optStr(v.currency)?.toUpperCase();
    }
    if (edit) {
      body.status = v.status || undefined;
      if (edit.status === 'ACTIVE' && v.status === 'INACTIVE') {
        setModal(null);
        setConfirm({ id: edit.id, name: edit.name, body });
        return;
      }
      save.mutate({ id: edit.id, body });
    } else {
      body.code = v.code.trim();
      save.mutate({ body });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Cargos"
        description="Catálogo de cargos, níveis e competências exigidas."
        actions={
          canManage ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setModal({ kind: 'create' });
              }}
            >
              Novo cargo
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="jr-f-q" value={search} placeholder="Código ou nome" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="jr-f-dept" label="Departamento" value={departmentId} options={departments.options} onChange={(v) => { setDepartmentId(v); setPage(1); }} />
        <FilterSelect
          id="jr-f-status"
          label="Situação"
          value={status}
          options={labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE'])}
          onChange={(v) => { setStatus(v); setPage(1); }}
        />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhum cargo encontrado"
        emptyHint={canManage ? 'Cadastre o primeiro cargo.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable
            heads={[
              'Código',
              'Cargo',
              'Departamento',
              'Nível',
              ...(canComp ? ['Faixa salarial'] : []),
              'Colaboradores',
              'Competências',
              'Situação',
              'Ações',
            ]}
          >
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.code}</td>
                <td>{r.name}</td>
                <td>{r.department?.name ?? '—'}</td>
                <td>{r.level}</td>
                {canComp ? (
                  <td>
                    {r.salaryMin || r.salaryMax ? `${fmtMoney(r.salaryMin, r.currency)} – ${fmtMoney(r.salaryMax, r.currency)}` : '—'}
                  </td>
                ) : null}
                <td>{r._count?.employees ?? 0}</td>
                <td>{r._count?.competencies ?? 0}</td>
                <td>
                  <HrStatus status={r.status} />
                </td>
                <td className="space-x-3 whitespace-nowrap">
                  {canCompRead ? (
                    <button className="text-accent hover:underline" type="button" onClick={() => setCompRole(r)}>
                      Competências
                    </button>
                  ) : null}
                  {canManage ? (
                    <button
                      className="text-accent hover:underline"
                      type="button"
                      onClick={() => {
                        setError(null);
                        setModal({ kind: 'edit', row: r });
                      }}
                    >
                      Editar
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={modal !== null}
        title={edit ? 'Editar cargo' : 'Novo cargo'}
        idPrefix="jr"
        size="xl"
        submitLabel={edit ? 'Salvar' : 'Criar cargo'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit ? [] : [{ name: 'code', label: 'Código', required: true, maxLength: 40 }]),
          { name: 'name', label: 'Nome', required: true, maxLength: 200, defaultValue: edit?.name ?? '' },
          { name: 'departmentId', label: 'Departamento', type: 'select' as const, options: departments.options, defaultValue: edit?.departmentId ?? '' },
          { name: 'level', label: 'Nível (1 a 20)', type: 'number' as const, min: 1, max: 20, step: '1', defaultValue: String(edit?.level ?? 1) },
          ...(canComp
            ? [
                { name: 'salaryMin', label: 'Salário mínimo', type: 'number' as const, min: 0, defaultValue: edit?.salaryMin ? String(edit.salaryMin) : '' },
                { name: 'salaryMax', label: 'Salário máximo', type: 'number' as const, min: 0, defaultValue: edit?.salaryMax ? String(edit.salaryMax) : '' },
                {
                  name: 'currency',
                  label: 'Moeda',
                  maxLength: 3,
                  defaultValue: edit?.currency ?? 'BRL',
                  pattern: CURRENCY_PATTERN,
                  patternMessage: 'Moeda: use 3 letras (ex.: BRL).',
                },
              ]
            : []),
          ...(edit
            ? [
                {
                  name: 'status',
                  label: 'Situação',
                  type: 'select' as const,
                  required: true,
                  defaultValue: edit.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                  options: labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE']),
                },
              ]
            : []),
          { name: 'description', label: 'Descrição', type: 'textarea' as const, defaultValue: edit?.description ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Inativar cargo"
        message={`Confirma a inativação do cargo "${confirm?.name ?? ''}"?`}
        confirmLabel="Inativar"
        danger
        pending={save.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && save.mutate({ id: confirm.id, body: confirm.body })}
      />

      {compRole ? <JobRoleCompetenciesModal role={compRole} canManage={hasPermission('hr.competencies.manage')} onClose={() => setCompRole(null)} /> : null}
    </div>
  );
}
