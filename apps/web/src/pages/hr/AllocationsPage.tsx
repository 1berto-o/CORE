import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtDate, fmtNumber, optStr, Pagination, toDateInput, type FormValues } from '../../components/module-ui';
import { dateOrderError, FilterSelect, HrTable, Msg, numOrUndef, QueryState, usePick } from './hr-ui';
import type { Allocation, Paginated } from './hr-types';

export function AllocationsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.allocations.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: Allocation } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; body: Record<string, unknown>; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [employeeId, setEmployeeId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [activeOn, setActiveOn] = useState('');

  const open = modal !== null;
  const employees = usePick('employees');
  const projects = usePick('projects');

  const q = useQuery({
    queryKey: ['hr-allocations', { page, employeeId, projectId, activeOn }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (employeeId) qs.set('employeeId', employeeId);
      if (projectId) qs.set('projectId', projectId);
      if (activeOn) qs.set('activeOn', activeOn);
      return api<Paginated<Allocation>>(`/hr/allocations?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id
        ? api<Allocation>(`/hr/allocations/${a.id}`, { method: 'PATCH', body: a.body })
        : api<Allocation>('/hr/allocations', { method: 'POST', body: a.body }),
    onSuccess: async (res) => {
      setModal(null);
      setConfirm(null);
      setWarnings(res?.warnings ?? []);
      await qc.invalidateQueries({ queryKey: ['hr-allocations'] });
      await qc.invalidateQueries({ queryKey: ['hr-employee-allocs'] });
      await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    setWarnings([]);
    const msg = dateOrderError(v.startDate, v.endDate, 'A data final deve ser igual ou posterior à data inicial.');
    if (msg) return setError(msg);
    const body: Record<string, unknown> = {
      roleName: optStr(v.roleName),
      allocationPct: numOrUndef(v.allocationPct),
      plannedHours: numOrUndef(v.plannedHours),
      startDate: optStr(v.startDate),
      endDate: optStr(v.endDate),
      notes: optStr(v.notes),
    };
    if (edit) {
      setModal(null);
      setConfirm({ id: edit.id, body, label: edit.employee?.fullName ?? 'colaborador' });
    } else {
      save.mutate({ body: { ...body, employeeId: v.employeeId, projectId: v.projectId } });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Alocações em projetos"
        description="Percentual de dedicação dos colaboradores aos projetos, com alerta de superalocação."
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
              Nova alocação
            </button>
          ) : null
        }
      />
      {warnings.map((w) => (
        <Msg key={w} tone="warn">
          {w}
        </Msg>
      ))}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FilterSelect id="al-f-emp" label="Colaborador" value={employeeId} options={employees.options} onChange={(v) => { setEmployeeId(v); setPage(1); }} />
        <FilterSelect id="al-f-proj" label="Projeto" value={projectId} options={projects.options} onChange={(v) => { setProjectId(v); setPage(1); }} />
        <div>
          <label className="label" htmlFor="al-f-on">
            Ativas em
          </label>
          <input id="al-f-on" className="input" type="date" value={activeOn} onChange={(e) => { setActiveOn(e.target.value); setPage(1); }} />
        </div>
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhuma alocação encontrada"
        emptyHint={canManage ? 'Aloque colaboradores em projetos para planejar a capacidade.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Colaborador', 'Projeto', 'Papel', 'Alocação', 'Horas planejadas', 'Início', 'Fim', ...(canManage ? ['Ações'] : [])]}>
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
                <td>{r.project ? `${r.project.number} — ${r.project.name}` : r.projectId.slice(0, 8)}</td>
                <td>{r.roleName || '—'}</td>
                <td>{fmtNumber(r.allocationPct, 2)}%</td>
                <td>{fmtNumber(r.plannedHours, 1)}</td>
                <td>{fmtDate(r.startDate)}</td>
                <td>{fmtDate(r.endDate)}</td>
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
        open={open}
        title={edit ? 'Editar alocação' : 'Nova alocação'}
        idPrefix="al"
        size="xl"
        submitLabel={edit ? 'Continuar' : 'Criar alocação'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit
            ? []
            : [
                { name: 'employeeId', label: 'Colaborador', type: 'select' as const, required: true, options: employees.options },
                { name: 'projectId', label: 'Projeto', type: 'select' as const, required: true, options: projects.options },
              ]),
          { name: 'roleName', label: 'Papel no projeto', maxLength: 120, defaultValue: edit?.roleName ?? '' },
          {
            name: 'allocationPct',
            label: 'Alocação (%)',
            type: 'number' as const,
            required: true,
            min: 0.01,
            max: 100,
            defaultValue: edit ? String(Number(edit.allocationPct)) : '100',
          },
          { name: 'plannedHours', label: 'Horas planejadas', type: 'number' as const, min: 0, defaultValue: edit?.plannedHours ? String(Number(edit.plannedHours)) : '' },
          { name: 'startDate', label: 'Início', type: 'date' as const, defaultValue: toDateInput(edit?.startDate) },
          { name: 'endDate', label: 'Fim', type: 'date' as const, defaultValue: toDateInput(edit?.endDate) },
          { name: 'notes', label: 'Observações', type: 'textarea' as const, defaultValue: edit?.notes ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Atualizar alocação"
        message={`Confirma a atualização da alocação de ${confirm?.label ?? ''}? Alterações de percentual ou período podem gerar alerta de superalocação.`}
        confirmLabel="Atualizar"
        pending={save.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && save.mutate({ id: confirm.id, body: confirm.body })}
      />
    </div>
  );
}
