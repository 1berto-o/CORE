import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import {
  ConfirmModal,
  FormModal,
  fmtDate,
  fmtDateTime,
  InfoCard,
  InlineEmpty,
  optStr,
  Section,
  todayIso,
  type FormValues,
} from '../../components/module-ui';
import { CURRENCY_PATTERN, formatCpf, HrStatus, HrTable, intOrUndef, Msg, numOrUndef, usePick } from './hr-ui';
import {
  CANDIDATE_STATUS_LABELS,
  CANDIDATE_TRANSITIONS,
  EMPLOYMENT_TYPE_LABELS,
  labelOptions,
  type Candidate,
  type CandidateStatus,
  type Employee,
  type Interview,
} from './hr-types';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function splitDateTime(iso?: string | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

function toIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

type ModalState =
  | null
  | { kind: 'transition'; to: CandidateStatus }
  | { kind: 'interview' }
  | { kind: 'editInterview'; row: Interview }
  | { kind: 'convert' }
  | { kind: 'confirmConvert'; body: Record<string, unknown> };

export function CandidateDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canManage = hasPermission('hr.recruitment.manage');
  const canConvert = canManage && hasPermission('hr.employees.create');
  const canComp = hasPermission('hr.employees.compensation.read');
  const canDocsRead = hasPermission('hr.employees.documents.read');
  const [modal, setModal] = useState<ModalState>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['hr-candidate', id],
    queryFn: () => api<Candidate>(`/hr/candidates/${id}`),
    enabled: !!id,
  });
  const c = q.data;

  const convertOpen = modal?.kind === 'convert';
  const branches = usePick('branches', convertOpen);
  const departments = usePick('departments', convertOpen);
  const jobRoles = usePick('jobRoles', convertOpen);
  const positions = usePick('positions', convertOpen);
  const managers = usePick('employees', convertOpen);
  const schedules = usePick('schedules', convertOpen);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['hr-candidate', id] });
    await qc.invalidateQueries({ queryKey: ['hr-candidates'] });
    await qc.invalidateQueries({ queryKey: ['hr-board'] });
    await qc.invalidateQueries({ queryKey: ['hr-employees'] });
    await qc.invalidateQueries({ queryKey: ['hr-requisitions'] });
    await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
  };

  const act = useMutation({
    mutationFn: (a: { path: string; method?: string; body?: unknown; success: string }) =>
      api<unknown>(a.path, { method: a.method ?? 'POST', body: a.body }),
    onSuccess: async (data, a) => {
      setModal(null);
      setNotice(a.success);
      await refresh();
      const res = data as { employee?: Employee } | undefined;
      if (a.path.endsWith('/convert-to-employee') && res?.employee?.id) navigate(`/hr/employees/${res.employee.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });
  const run = (a: { path: string; method?: string; body?: unknown; success: string }) => {
    setError(null);
    setNotice(null);
    act.mutate(a);
  };
  const openModal = (m: ModalState) => {
    setError(null);
    setModal(m);
  };

  if (q.isLoading) return <LoadingBlock />;
  if (q.isError || !c) {
    return (
      <div>
        <PageHeader eyebrow="Recrutamento" title="Candidato" />
        <ErrorBanner message={queryErrorMessage(q.error)} />
        <EmptyState title="Candidato não encontrado" />
        <div className="mt-4">
          <Link className="btn-secondary" to="/hr/candidates">
            Voltar para candidatos
          </Link>
        </div>
      </div>
    );
  }

  const nextStatuses = CANDIDATE_TRANSITIONS[c.status].filter((t) => t !== 'HIRED');
  const canConvertNow = canConvert && c.status === 'OFFER' && !c.convertedEmployeeId;
  const interviews = c.interviews ?? [];
  const closed = ['HIRED', 'REJECTED', 'WITHDRAWN'].includes(c.status);
  const editing = modal?.kind === 'editInterview' ? modal.row : null;
  const editingParts = splitDateTime(editing?.scheduledAt);

  const interviewBody = (v: FormValues) => {
    const score = v.score?.trim() ? intOrUndef(v.score) : undefined;
    return {
      scheduledAt: toIso(v.date, v.time),
      score,
      feedback: optStr(v.feedback),
      outcome: optStr(v.outcome),
    };
  };
  const interviewFields = (row?: Interview | null, parts = { date: '', time: '' }) => [
    { name: 'date', label: 'Data', type: 'date' as const, required: true, defaultValue: parts.date },
    { name: 'time', label: 'Horário (HH:mm)', required: true, placeholder: '14:30', defaultValue: parts.time, pattern: TIME_PATTERN, patternMessage: 'Horário: use o formato HH:mm.' },
    { name: 'score', label: 'Nota (0 a 10)', type: 'number' as const, min: 0, max: 10, step: '1', defaultValue: row?.score !== null && row?.score !== undefined ? String(row.score) : '' },
    { name: 'outcome', label: 'Resultado', maxLength: 120, defaultValue: row?.outcome ?? '' },
    { name: 'feedback', label: 'Feedback', type: 'textarea' as const, defaultValue: row?.feedback ?? '' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={`Candidato ${c.number}`}
        title={c.fullName}
        description={c.opening ? `Vaga: ${c.opening.title}` : 'Sem vaga vinculada'}
        actions={
          <>
            <Link className="btn-secondary" to="/hr/candidates">
              Voltar
            </Link>
            {canManage && !closed ? (
              <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'interview' })}>
                Agendar entrevista
              </button>
            ) : null}
            {canConvertNow ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'convert' })}>
                Converter em colaborador
              </button>
            ) : null}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <HrStatus status={c.status} />
        {canManage
          ? nextStatuses.map((t) => (
              <button
                key={t}
                type="button"
                className={t === 'REJECTED' || t === 'WITHDRAWN' ? 'btn-ghost py-1 text-xs text-danger' : 'btn-secondary py-1 text-xs'}
                onClick={() => openModal({ kind: 'transition', to: t })}
              >
                → {CANDIDATE_STATUS_LABELS[t]}
              </button>
            ))
          : null}
      </div>
      {notice ? <Msg tone="ok">{notice}</Msg> : null}
      {modal === null ? <ErrorBanner message={error} /> : null}

      <Section title="Dados do candidato">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <InfoCard label="E-mail" value={c.email || '—'} />
          <InfoCard label="Telefone" value={c.phone || '—'} />
          {canDocsRead ? <InfoCard label="CPF" value={formatCpf(c.documentCpf)} /> : null}
          <InfoCard label="Cadastro" value={fmtDate(c.createdAt)} />
          <InfoCard label="Vaga" value={c.opening?.title ?? '—'} />
          <InfoCard
            label="Colaborador"
            value={
              c.convertedEmployeeId ? (
                <Link className="text-accent hover:underline" to={`/hr/employees/${c.convertedEmployeeId}`}>
                  Ver colaborador
                </Link>
              ) : (
                '—'
              )
            }
          />
        </div>
        {c.notes ? <div className="card-panel mt-3 whitespace-pre-wrap p-4 text-sm text-ink">{c.notes}</div> : null}
      </Section>

      <Section title="Entrevistas">
        {!interviews.length ? <InlineEmpty>Nenhuma entrevista agendada.</InlineEmpty> : null}
        {interviews.length ? (
          <HrTable heads={['Data e hora', 'Nota', 'Resultado', 'Feedback', ...(canManage ? ['Ações'] : [])]}>
            {interviews.map((i) => (
              <tr key={i.id}>
                <td>{fmtDateTime(i.scheduledAt)}</td>
                <td>{i.score ?? '—'}</td>
                <td>{i.outcome || '—'}</td>
                <td className="max-w-md">{i.feedback || '—'}</td>
                {canManage ? (
                  <td>
                    <button className="text-accent hover:underline" type="button" onClick={() => openModal({ kind: 'editInterview', row: i })}>
                      Editar
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </HrTable>
        ) : null}
      </Section>

      {/* ───────────── modals ───────────── */}
      <ConfirmModal
        open={modal?.kind === 'transition'}
        title="Mover candidato"
        message={
          modal?.kind === 'transition'
            ? `Mover ${c.fullName} de "${CANDIDATE_STATUS_LABELS[c.status]}" para "${CANDIDATE_STATUS_LABELS[modal.to]}"?`
            : ''
        }
        confirmLabel="Confirmar"
        danger={modal?.kind === 'transition' && (modal.to === 'REJECTED' || modal.to === 'WITHDRAWN')}
        reasonLabel="Observações (opcional)"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        onConfirm={(notes) =>
          modal?.kind === 'transition' &&
          run({
            path: `/hr/candidates/${id}/transition`,
            body: { toStatus: modal.to, notes: notes || undefined },
            success: `Candidato movido para "${CANDIDATE_STATUS_LABELS[modal.to]}".`,
          })
        }
      />

      <FormModal
        open={modal?.kind === 'interview'}
        title="Agendar entrevista"
        idPrefix="iv"
        submitLabel="Agendar"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={interviewFields()}
        onSubmit={(v) => run({ path: `/hr/candidates/${id}/interviews`, body: interviewBody(v), success: 'Entrevista agendada.' })}
      />

      <FormModal
        open={modal?.kind === 'editInterview'}
        title="Editar entrevista"
        idPrefix="ive"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={interviewFields(editing, editingParts)}
        onSubmit={(v) =>
          editing && run({ path: `/hr/interviews/${editing.id}`, method: 'PATCH', body: interviewBody(v), success: 'Entrevista atualizada.' })
        }
      />

      <FormModal
        open={modal?.kind === 'convert'}
        title="Converter candidato em colaborador"
        idPrefix="cv"
        size="xl"
        submitLabel="Continuar"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'activate', label: 'Admitir imediatamente (ativar colaborador)', type: 'checkbox', defaultValue: 'true', full: true },
          { name: 'hiredAt', label: 'Data de admissão', type: 'date', defaultValue: todayIso() },
          { name: 'employmentType', label: 'Tipo de vínculo', type: 'select', required: true, defaultValue: 'CLT', options: labelOptions(EMPLOYMENT_TYPE_LABELS) },
          { name: 'departmentId', label: 'Departamento', type: 'select', options: departments.options },
          { name: 'jobRoleId', label: 'Cargo', type: 'select', options: jobRoles.options },
          { name: 'positionId', label: 'Posição', type: 'select', options: positions.options },
          { name: 'branchId', label: 'Filial', type: 'select', options: branches.options },
          { name: 'managerId', label: 'Gestor', type: 'select', options: managers.options },
          { name: 'workScheduleId', label: 'Jornada', type: 'select', options: schedules.options },
          ...(canComp
            ? [
                { name: 'baseSalary', label: 'Salário base', type: 'number' as const, min: 0 },
                { name: 'currency', label: 'Moeda', maxLength: 3, defaultValue: 'BRL', pattern: CURRENCY_PATTERN, patternMessage: 'Moeda: use 3 letras (ex.: BRL).' },
              ]
            : []),
        ]}
        onSubmit={(v) =>
          setModal({
            kind: 'confirmConvert',
            body: {
              activate: v.activate === 'true',
              hiredAt: optStr(v.hiredAt),
              employmentType: v.employmentType || undefined,
              departmentId: optStr(v.departmentId),
              jobRoleId: optStr(v.jobRoleId),
              positionId: optStr(v.positionId),
              branchId: optStr(v.branchId),
              managerId: optStr(v.managerId),
              workScheduleId: optStr(v.workScheduleId),
              baseSalary: canComp ? numOrUndef(v.baseSalary) : undefined,
              currency: canComp ? optStr(v.currency)?.toUpperCase() : undefined,
            },
          })
        }
      />

      <ConfirmModal
        open={modal?.kind === 'confirmConvert'}
        title="Confirmar contratação"
        message={`Confirma a contratação de ${c.fullName}? Será criado um colaborador e o candidato passará para "Contratado". Esta ação não pode ser desfeita.`}
        confirmLabel="Confirmar contratação"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        onConfirm={() =>
          modal?.kind === 'confirmConvert' &&
          run({ path: `/hr/candidates/${id}/convert-to-employee`, body: modal.body, success: 'Candidato convertido em colaborador.' })
        }
      />
    </div>
  );
}