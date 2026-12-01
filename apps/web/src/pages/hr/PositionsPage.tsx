import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, optStr, Pagination, type FormValues } from '../../components/module-ui';
import { FilterSelect, HrStatus, HrTable, intOrUndef, QueryState, SearchFilter, useCompanyField, usePick } from './hr-ui';
import { labelOptions, POSITION_STATUS_LABELS, type Paginated, type Position } from './hr-types';

export function PositionsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.positions.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: Position } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; title: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [jobRoleId, setJobRoleId] = useState('');

  const open = modal !== null;
  const departments = usePick('departments');
  const jobRoles = usePick('jobRoles');
  const branches = usePick('branches', open);
  const company = useCompanyField(modal?.kind === 'create');

  const q = useQuery({
    queryKey: ['hr-positions', { page, search, status, departmentId, jobRoleId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (departmentId) qs.set('departmentId', departmentId);
      if (jobRoleId) qs.set('jobRoleId', jobRoleId);
      return api<Paginated<Position>>(`/hr/positions?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id ? api(`/hr/positions/${a.id}`, { method: 'PATCH', body: a.body }) : api('/hr/positions', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-positions'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
      await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    if (edit) {
      const headcount = intOrUndef(v.headcount);
      if (headcount !== undefined && headcount < edit.occupiedCount) {
        setError(`A quantidade de vagas não pode ser menor que as posições ocupadas (${edit.occupiedCount}).`);
        return;
      }
      const body = {
        title: v.title.trim(),
        jobRoleId: v.jobRoleId || undefined,
        departmentId: v.departmentId || null,
        branchId: v.branchId || null,
        headcount,
        status: v.status && v.status !== 'FILLED' ? v.status : undefined,
      };
      if (edit.status !== 'CLOSED' && v.status === 'CLOSED') {
        setModal(null);
        setConfirm({ id: edit.id, title: edit.title, body });
        return;
      }
      save.mutate({ id: edit.id, body });
    } else {
      save.mutate({
        body: {
          companyId: optStr(v.companyId),
          code: v.code.trim(),
          title: v.title.trim(),
          jobRoleId: v.jobRoleId,
          departmentId: optStr(v.departmentId),
          branchId: optStr(v.branchId),
          headcount: intOrUndef(v.headcount),
        },
      });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Posições"
        description="Quadro de vagas: posições vinculadas a cargos e departamentos, com controle de ocupação."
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
              Nova posição
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="pos-f-q" value={search} placeholder="Código ou título" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="pos-f-status" label="Situação" value={status} options={labelOptions(POSITION_STATUS_LABELS)} onChange={(v) => { setStatus(v); setPage(1); }} />
        <FilterSelect id="pos-f-dept" label="Departamento" value={departmentId} options={departments.options} onChange={(v) => { setDepartmentId(v); setPage(1); }} />
        <FilterSelect id="pos-f-role" label="Cargo" value={jobRoleId} options={jobRoles.options} onChange={(v) => { setJobRoleId(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhuma posição encontrada"
        emptyHint={canManage ? 'Crie posições para controlar o quadro de vagas.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Código', 'Título', 'Cargo', 'Departamento', 'Ocupação', 'Situação', ...(canManage ? ['Ações'] : [])]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.code}</td>
                <td>{r.title}</td>
                <td>{r.jobRole?.name ?? '—'}</td>
                <td>{r.department?.name ?? '—'}</td>
                <td>
                  {r.occupiedCount} / {r.headcount}
                </td>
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
        open={open}
        title={edit ? 'Editar posição' : 'Nova posição'}
        idPrefix="pos"
        size="xl"
        submitLabel={edit ? 'Salvar' : 'Criar posição'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit ? [] : company),
          ...(edit ? [] : [{ name: 'code', label: 'Código', required: true, maxLength: 40 }]),
          { name: 'title', label: 'Título', required: true, maxLength: 200, defaultValue: edit?.title ?? '' },
          { name: 'jobRoleId', label: 'Cargo', type: 'select' as const, required: true, options: jobRoles.options, defaultValue: edit?.jobRoleId ?? '' },
          { name: 'departmentId', label: 'Departamento', type: 'select' as const, options: departments.options, defaultValue: edit?.departmentId ?? '' },
          { name: 'branchId', label: 'Filial', type: 'select' as const, options: branches.options, defaultValue: edit?.branchId ?? '' },
          { name: 'headcount', label: 'Quantidade de vagas', type: 'number' as const, min: 1, step: '1', defaultValue: String(edit?.headcount ?? 1) },
          ...(edit
            ? [
                {
                  name: 'status',
                  label: 'Situação',
                  type: 'select' as const,
                  required: true,
                  defaultValue: edit.status === 'FILLED' ? 'OPEN' : edit.status,
                  options: labelOptions(POSITION_STATUS_LABELS, ['OPEN', 'FROZEN', 'CLOSED']),
                  hint: 'Posições preenchidas são derivadas da quantidade de vagas e da ocupação.',
                },
              ]
            : []),
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Encerrar posição"
        message={`Confirma o encerramento da posição "${confirm?.title ?? ''}"? Posições encerradas não podem receber novos colaboradores.`}
        confirmLabel="Encerrar"
        danger
        pending={save.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && save.mutate({ id: confirm.id, body: confirm.body })}
      />
    </div>
  );
}
