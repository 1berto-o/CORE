import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtDate, optStr, Pagination, toDateInput, type FormValues } from '../../components/module-ui';
import { FilterSelect, HrStatus, HrTable, QueryState, SearchFilter, usePick } from './hr-ui';
import { ENTITY_STATUS_LABELS, labelOptions, type DevelopmentPlan, type Paginated } from './hr-types';

export function DevelopmentPlansPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.development.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: DevelopmentPlan } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; title: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const employees = usePick('employees');

  const q = useQuery({
    queryKey: ['hr-dev-plans', { page, search, status, employeeId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (employeeId) qs.set('employeeId', employeeId);
      return api<Paginated<DevelopmentPlan>>(`/hr/development-plans?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; employeeId?: string; body: Record<string, unknown> }) =>
      a.id
        ? api(`/hr/development-plans/${a.id}`, { method: 'PATCH', body: a.body })
        : api(`/hr/employees/${a.employeeId}/development-plans`, { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-dev-plans'] });
      await qc.invalidateQueries({ queryKey: ['hr-employee-plans'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    const body: Record<string, unknown> = {
      title: v.title.trim(),
      goals: optStr(v.goals),
      dueDate: optStr(v.dueDate),
    };
    if (edit) {
      body.status = v.status || undefined;
      if (edit.status !== 'INACTIVE' && v.status === 'INACTIVE') {
        setModal(null);
        setConfirm({ id: edit.id, title: edit.title, body });
        return;
      }
      save.mutate({ id: edit.id, body });
    } else {
      save.mutate({ employeeId: v.employeeId, body });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Planos de desenvolvimento"
        description="Metas e ações de desenvolvimento individual dos colaboradores."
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
              Novo plano
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="dp-f-q" value={search} placeholder="Título" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="dp-f-emp" label="Colaborador" value={employeeId} options={employees.options} onChange={(v) => { setEmployeeId(v); setPage(1); }} />
        <FilterSelect id="dp-f-status" label="Situação" value={status} options={labelOptions(ENTITY_STATUS_LABELS)} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhum plano de desenvolvimento"
        emptyHint={canManage ? 'Crie um plano para acompanhar o desenvolvimento de um colaborador.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Colaborador', 'Título', 'Metas', 'Prazo', 'Situação', ...(canManage ? ['Ações'] : [])]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.employee ? (
                    <Link className="text-accent hover:underline" to={`/hr/employees/${r.employee.id}`}>
                      {r.employee.fullName}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td>{r.title}</td>
                <td className="max-w-xs truncate" title={r.goals ?? ''}>
                  {r.goals || '—'}
                </td>
                <td>{fmtDate(r.dueDate)}</td>
                <td>
                  <HrStatus status={r.status} />
                </td>
                {canManage ? (
                  <td>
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
                  </td>
                ) : null}
              </tr>
            ))}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={modal !== null}
        title={edit ? 'Editar plano' : 'Novo plano de desenvolvimento'}
        idPrefix="dp"
        submitLabel={edit ? 'Salvar' : 'Criar plano'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit
            ? []
            : [{ name: 'employeeId', label: 'Colaborador', type: 'select' as const, required: true, options: employees.options, full: true }]),
          { name: 'title', label: 'Título', required: true, maxLength: 200, defaultValue: edit?.title ?? '', full: true },
          { name: 'dueDate', label: 'Prazo', type: 'date' as const, defaultValue: toDateInput(edit?.dueDate) },
          ...(edit
            ? [
                {
                  name: 'status',
                  label: 'Situação',
                  type: 'select' as const,
                  required: true,
                  defaultValue: edit.status,
                  options: labelOptions(ENTITY_STATUS_LABELS),
                },
              ]
            : []),
          { name: 'goals', label: 'Metas', type: 'textarea' as const, defaultValue: edit?.goals ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Inativar plano"
        message={`Confirma a inativação do plano "${confirm?.title ?? ''}"?`}
        confirmLabel="Inativar"
        danger
        pending={save.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && save.mutate({ id: confirm.id, body: confirm.body })}
      />
    </div>
  );
}
