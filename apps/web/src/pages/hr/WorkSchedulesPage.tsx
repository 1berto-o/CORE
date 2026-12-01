import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtNumber, optStr, Pagination, type FieldDef, type FormValues } from '../../components/module-ui';
import { FilterSelect, HrStatus, HrTable, intOrUndef, numOrUndef, QueryState, SearchFilter } from './hr-ui';
import { ENTITY_STATUS_LABELS, labelOptions, WEEKDAY_LABELS, type Paginated, type WorkSchedule } from './hr-types';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function daysOf(s: WorkSchedule): number[] {
  return Array.isArray(s.workDays) ? (s.workDays as number[]) : [];
}

function trimTime(t?: string | null): string {
  return t ? t.slice(0, 5) : '';
}

export function WorkSchedulesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.schedules.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: WorkSchedule } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const q = useQuery({
    queryKey: ['hr-schedules', { page, search, status }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      return api<Paginated<WorkSchedule>>(`/hr/work-schedules?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id
        ? api(`/hr/work-schedules/${a.id}`, { method: 'PATCH', body: a.body })
        : api('/hr/work-schedules', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-schedules'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;
  const editDays = edit ? daysOf(edit) : [1, 2, 3, 4, 5];

  const submit = (v: FormValues) => {
    setError(null);
    const workDays = WEEKDAY_LABELS.map((_, i) => i).filter((i) => v[`wd${i}`] === 'true');
    if (!workDays.length) {
      setError('Selecione ao menos um dia de trabalho.');
      return;
    }
    const start = optStr(v.startTime);
    const end = optStr(v.endTime);
    if ((start && !end) || (!start && end)) {
      setError('Informe o horário de entrada e de saída (ou deixe ambos em branco).');
      return;
    }
    const body: Record<string, unknown> = {
      name: v.name.trim(),
      description: optStr(v.description),
      weeklyHours: numOrUndef(v.weeklyHours),
      workDays,
      startTime: start,
      endTime: end,
      breakMinutes: intOrUndef(v.breakMinutes),
    };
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

  const fields: FieldDef[] = [
    ...(edit ? [] : [{ name: 'code', label: 'Código', required: true, maxLength: 40 }]),
    { name: 'name', label: 'Nome', required: true, maxLength: 200, defaultValue: edit?.name ?? '' },
    { name: 'weeklyHours', label: 'Carga semanal (horas)', type: 'number', required: true, min: 1, max: 168, defaultValue: edit ? String(Number(edit.weeklyHours)) : '44' },
    { name: 'breakMinutes', label: 'Intervalo (minutos)', type: 'number', min: 0, step: '1', defaultValue: String(edit?.breakMinutes ?? 60) },
    { name: 'startTime', label: 'Entrada (HH:mm)', placeholder: '08:00', defaultValue: trimTime(edit?.startTime), pattern: TIME_PATTERN, patternMessage: 'Entrada: use o formato HH:mm.' },
    { name: 'endTime', label: 'Saída (HH:mm)', placeholder: '17:00', defaultValue: trimTime(edit?.endTime), pattern: TIME_PATTERN, patternMessage: 'Saída: use o formato HH:mm.' },
    ...WEEKDAY_LABELS.map<FieldDef>((label, i) => ({
      name: `wd${i}`,
      label,
      type: 'checkbox',
      defaultValue: editDays.includes(i) ? 'true' : '',
    })),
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
    { name: 'description', label: 'Descrição', type: 'textarea', defaultValue: edit?.description ?? '' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Jornadas de trabalho"
        description="Escalas e horários de trabalho utilizados no cadastro dos colaboradores."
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
              Nova jornada
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="ws-f-q" value={search} placeholder="Código ou nome" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="ws-f-status" label="Situação" value={status} options={labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE'])} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhuma jornada encontrada"
        emptyHint={canManage ? 'Cadastre a primeira jornada de trabalho.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Código', 'Nome', 'Carga semanal', 'Dias', 'Horário', 'Intervalo', 'Colaboradores', 'Situação', ...(canManage ? ['Ações'] : [])]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.code}</td>
                <td>{r.name}</td>
                <td>{fmtNumber(r.weeklyHours, 1)} h</td>
                <td>{daysOf(r).map((d) => WEEKDAY_LABELS[d]).join(', ') || '—'}</td>
                <td>{r.startTime && r.endTime ? `${trimTime(r.startTime)} – ${trimTime(r.endTime)}` : '—'}</td>
                <td>{r.breakMinutes} min</td>
                <td>{r._count?.employees ?? 0}</td>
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
        title={edit ? 'Editar jornada' : 'Nova jornada'}
        idPrefix="ws"
        size="xl"
        submitLabel={edit ? 'Salvar' : 'Criar jornada'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={fields}
      />

      <ConfirmModal
        open={!!confirm}
        title="Inativar jornada"
        message={`Confirma a inativação da jornada "${confirm?.name ?? ''}"?`}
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
