import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import {
  ConfirmModal,
  FormModal,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  InfoCard,
  InlineEmpty,
  optStr,
  Section,
  Tabs,
  todayIso,
} from '../../components/module-ui';
import { useEmployeeFields } from './EmployeesPage';
import {
  dateOrderError,
  formatCpf,
  HrStatus,
  HrTable,
  intOrUndef,
  Msg,
  numOrUndef,
  usePick,
} from './hr-ui';
import {
  EMPLOYMENT_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  enumLabel,
  labelOptions,
  LEAVE_TYPE_LABELS,
  MANUAL_MOVEMENT_TYPES,
  MOVEMENT_TYPE_LABELS,
  type Allocation,
  type Assessment,
  type DevelopmentPlan,
  type Employee,
  type EmployeeCompetencies,
  type EmployeeDocument,
  type LeaveRequest,
  type MovementType,
  type Movement,
  type Paginated,
} from './hr-types';

type TabId = 'overview' | 'movements' | 'documents' | 'competencies' | 'leave' | 'allocations';

type ModalState =
  | null
  | { kind: 'edit' }
  | { kind: 'admit' }
  | { kind: 'terminate' }
  | { kind: 'move' }
  | { kind: 'leave' }
  | { kind: 'doc' }
  | { kind: 'delDoc'; doc: EmployeeDocument }
  | { kind: 'competency' }
  | { kind: 'assessment' }
  | { kind: 'plan' };

const MOVEMENT_FIELD_LABELS: Record<string, string> = {
  jobRoleId: 'Cargo',
  positionId: 'Posição',
  departmentId: 'Departamento',
  managerId: 'Gestor',
  branchId: 'Filial',
  workScheduleId: 'Jornada',
  employmentStatus: 'Situação',
  compensation: 'Remuneração',
};

function fmtBytes(n: number | string): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

/* ───────────── move dialog (fields depend on the movement type) ───────────── */

function MoveModal({
  employee,
  canComp,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  employee: Employee;
  canComp: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (body: Record<string, unknown>) => void;
}) {
  const departments = usePick('departments');
  const jobRoles = usePick('jobRoles');
  const positions = usePick('positions');
  const schedules = usePick('schedules');
  const managers = usePick('employees');
  const branches = usePick('branches');

  const allowed = MANUAL_MOVEMENT_TYPES.filter((t) => {
    if (t === 'LEAVE_START') return employee.employmentStatus === 'ACTIVE';
    if (t === 'LEAVE_RETURN') return employee.employmentStatus === 'ON_LEAVE' || employee.employmentStatus === 'SUSPENDED';
    if (t === 'COMPENSATION_CHANGE') return canComp;
    return true;
  });
  const [type, setType] = useState<MovementType>(allowed[0] ?? 'OTHER');
  const [v, setV] = useState<Record<string, string>>({ effectiveDate: todayIso() });
  const [localError, setLocalError] = useState<string | null>(null);
  const set = (k: string, val: string) => setV((p) => ({ ...p, [k]: val }));

  const select = (name: string, label: string, options: Array<{ value: string; label: string }>, required = false) => (
    <div>
      <label className="label" htmlFor={`mv-${name}`}>
        {label}
        {required ? ' *' : ''}
      </label>
      <select id={`mv-${name}`} className="input" value={v[name] ?? ''} onChange={(e) => set(name, e.target.value)}>
        <option value="">{required ? 'Selecione...' : '—'}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  const submit = () => {
    setLocalError(null);
    const need = (cond: unknown, msg: string) => {
      if (!cond) {
        setLocalError(msg);
        return false;
      }
      return true;
    };
    if (!need(v.effectiveDate, 'Informe: Data efetiva.')) return;
    const body: Record<string, unknown> = {
      movementType: type,
      effectiveDate: v.effectiveDate,
      reason: optStr(v.reason),
    };
    switch (type) {
      case 'ROLE_CHANGE':
        if (!need(v.jobRoleId || v.positionId, 'Informe o novo cargo ou a nova posição.')) return;
        body.jobRoleId = optStr(v.jobRoleId);
        body.positionId = optStr(v.positionId);
        break;
      case 'DEPARTMENT_TRANSFER':
        if (!need(v.departmentId, 'Informe: Novo departamento.')) return;
        body.departmentId = v.departmentId;
        break;
      case 'MANAGER_CHANGE':
        if (!need(v.managerId, 'Informe: Novo gestor.')) return;
        body.managerId = v.managerId;
        break;
      case 'BRANCH_CHANGE':
        if (!need(v.branchId, 'Informe: Nova filial.')) return;
        body.branchId = v.branchId;
        break;
      case 'SCHEDULE_CHANGE':
        if (!need(v.workScheduleId, 'Informe: Nova jornada.')) return;
        body.workScheduleId = v.workScheduleId;
        break;
      case 'COMPENSATION_CHANGE': {
        const n = numOrUndef(v.baseSalary);
        if (!need(n !== undefined && n >= 0, 'Informe: Novo salário base (valor válido).')) return;
        body.baseSalary = n;
        break;
      }
      case 'OTHER':
        body.toStatus = optStr(v.toStatus);
        body.departmentId = optStr(v.departmentId);
        break;
      default:
        break;
    }
    onSubmit(body);
  };

  return (
    <Modal open title="Movimentar colaborador" size="lg" onClose={onClose}>
      <div className="space-y-3">
        <ErrorBanner message={localError || error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mv-type">
              Tipo de movimentação *
            </label>
            <select id="mv-type" className="input" value={type} onChange={(e) => setType(e.target.value as MovementType)}>
              {allowed.map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="mv-effectiveDate">
              Data efetiva *
            </label>
            <input id="mv-effectiveDate" className="input" type="date" value={v.effectiveDate ?? ''} onChange={(e) => set('effectiveDate', e.target.value)} />
          </div>
          {type === 'ROLE_CHANGE' ? (
            <>
              {select('jobRoleId', 'Novo cargo', jobRoles.options)}
              {select('positionId', 'Nova posição', positions.options)}
            </>
          ) : null}
          {type === 'DEPARTMENT_TRANSFER' ? select('departmentId', 'Novo departamento', departments.options, true) : null}
          {type === 'MANAGER_CHANGE' ? select('managerId', 'Novo gestor', managers.options.filter((o) => o.value !== employee.id), true) : null}
          {type === 'BRANCH_CHANGE' ? select('branchId', 'Nova filial', branches.options, true) : null}
          {type === 'SCHEDULE_CHANGE' ? select('workScheduleId', 'Nova jornada', schedules.options, true) : null}
          {type === 'COMPENSATION_CHANGE' ? (
            <div>
              <label className="label" htmlFor="mv-baseSalary">
                Novo salário base *
              </label>
              <input id="mv-baseSalary" className="input" type="number" min={0} step="any" value={v.baseSalary ?? ''} onChange={(e) => set('baseSalary', e.target.value)} />
            </div>
          ) : null}
          {type === 'OTHER' ? (
            <>
              {select('toStatus', 'Nova situação (opcional)', [
                { value: 'ACTIVE', label: EMPLOYMENT_STATUS_LABELS.ACTIVE },
                { value: 'SUSPENDED', label: EMPLOYMENT_STATUS_LABELS.SUSPENDED },
              ])}
              {select('departmentId', 'Departamento (opcional)', departments.options)}
            </>
          ) : null}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="mv-reason">
              Motivo
            </label>
            <textarea id="mv-reason" className="input min-h-[4.5rem]" value={v.reason ?? ''} onChange={(e) => set('reason', e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-secondary" type="button" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" type="button" disabled={pending} onClick={submit}>
            Registrar movimentação
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── document upload dialog ───────────── */

function DocumentModal({
  pending,
  error,
  onClose,
  onSubmit,
}: {
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (v: { file: File; docType: string; title: string; notes?: string }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  return (
    <Modal open title="Novo documento" onClose={onClose}>
      <div className="space-y-3">
        <ErrorBanner message={localError || error} />
        <div>
          <label className="label" htmlFor="doc-file">
            Arquivo *
          </label>
          <input id="doc-file" className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <p className="mt-1 text-xs text-ink-faint">Tamanho máximo: 10 MB.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="doc-type">
              Tipo *
            </label>
            <input id="doc-type" className="input" placeholder="Ex.: CONTRATO, RG, ASO" maxLength={60} value={docType} onChange={(e) => setDocType(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="doc-title">
              Título *
            </label>
            <input id="doc-title" className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="doc-notes">
            Observações
          </label>
          <textarea id="doc-notes" className="input min-h-[4rem]" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-secondary" type="button" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            type="button"
            disabled={pending}
            onClick={() => {
              if (!file) return setLocalError('Informe: Arquivo.');
              if (!docType.trim()) return setLocalError('Informe: Tipo.');
              if (!title.trim()) return setLocalError('Informe: Título.');
              setLocalError(null);
              onSubmit({ file, docType: docType.trim(), title: title.trim(), notes: optStr(notes) });
            }}
          >
            Enviar documento
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── page ───────────── */

export function EmployeeDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canComp = hasPermission('hr.employees.compensation.read');
  const canUpdate = hasPermission('hr.employees.update');
  const canRel = hasPermission('hr.relationships.manage');
  const canDocsRead = hasPermission('hr.employees.documents.read');
  const canDocsManage = hasPermission('hr.employees.documents.manage') && hasPermission('files.upload');
  const canCompRead = hasPermission('hr.competencies.read');
  const canCompManage = hasPermission('hr.competencies.manage');
  const canDevManage = hasPermission('hr.development.manage');
  const canLeaveRead = hasPermission('hr.absences.read');
  const canLeaveRequest = hasPermission('hr.absences.request');
  const canAllocRead = hasPermission('hr.allocations.read');

  const [tab, setTab] = useState<TabId>('overview');
  const [modal, setModal] = useState<ModalState>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const empQ = useQuery({
    queryKey: ['hr-employee', id, canComp],
    queryFn: () => api<Employee>(`/hr/employees/${id}${canComp ? '?includeCompensation=true' : ''}`),
    enabled: !!id,
  });
  const e = empQ.data;

  const movementsQ = useQuery({
    queryKey: ['hr-employee-movements', id],
    queryFn: () => api<Movement[]>(`/hr/employees/${id}/movements`),
    enabled: !!id && tab === 'movements',
  });
  const docsQ = useQuery({
    queryKey: ['hr-employee-docs', id],
    queryFn: () => api<EmployeeDocument[]>(`/hr/employees/${id}/documents`),
    enabled: !!id && tab === 'documents' && canDocsRead,
  });
  const compQ = useQuery({
    queryKey: ['hr-employee-competencies', id],
    queryFn: () => api<EmployeeCompetencies>(`/hr/employees/${id}/competencies`),
    enabled: !!id && tab === 'competencies' && canCompRead,
  });
  const assessQ = useQuery({
    queryKey: ['hr-employee-assessments', id],
    queryFn: () => api<Assessment[]>(`/hr/employees/${id}/assessments`),
    enabled: !!id && tab === 'competencies' && canCompRead,
  });
  const plansQ = useQuery({
    queryKey: ['hr-employee-plans', id],
    queryFn: () => api<Paginated<DevelopmentPlan>>(`/hr/development-plans?employeeId=${id}&pageSize=50`),
    enabled: !!id && tab === 'competencies' && canCompRead,
  });
  const leaveQ = useQuery({
    queryKey: ['hr-employee-leave', id],
    queryFn: () => api<Paginated<LeaveRequest>>(`/hr/leave-requests?employeeId=${id}&pageSize=50`),
    enabled: !!id && tab === 'leave' && canLeaveRead,
  });
  const allocQ = useQuery({
    queryKey: ['hr-employee-allocs', id],
    queryFn: () => api<Paginated<Allocation>>(`/hr/allocations?employeeId=${id}&pageSize=50`),
    enabled: !!id && tab === 'allocations' && canAllocRead,
  });

  const modalOpen = modal !== null;
  const competencies = usePick('competencies', modal?.kind === 'competency' || modal?.kind === 'assessment');
  // lookups used to render ids in the movement history
  const dept = usePick('departments', tab === 'movements');
  const roles = usePick('jobRoles', tab === 'movements');
  const poss = usePick('positions', tab === 'movements');
  const sched = usePick('schedules', tab === 'movements');
  const mgrs = usePick('employees', tab === 'movements');
  const brs = usePick('branches', tab === 'movements');
  const editFields = useEmployeeFields(modal?.kind === 'edit', 'edit', e);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['hr-employee', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-movements', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-docs', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-competencies', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-assessments', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-plans', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-leave', id] });
    await qc.invalidateQueries({ queryKey: ['hr-employees'] });
    await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
    await qc.invalidateQueries({ queryKey: ['hr-pick'] });
  };

  const act = useMutation({
    mutationFn: (a: { path: string; method?: string; body?: unknown; success?: string }) =>
      api(a.path, { method: a.method ?? 'POST', body: a.body }),
    onSuccess: async (_d, a) => {
      setModal(null);
      setNotice(a.success ?? null);
      await invalidate();
    },
    onError: (err: Error) => setError(err.message),
  });
  const run = (a: { path: string; method?: string; body?: unknown; success?: string }) => {
    setError(null);
    setNotice(null);
    act.mutate(a);
  };

  const upload = useMutation({
    mutationFn: async (v: { file: File; docType: string; title: string; notes?: string }) => {
      const fd = new FormData();
      fd.append('file', v.file);
      const stored = await api<{ id: string }>('/files/upload', { method: 'POST', formData: fd });
      return api(`/hr/employees/${id}/documents`, {
        method: 'POST',
        body: { storedFileId: stored.id, docType: v.docType, title: v.title, notes: v.notes },
      });
    },
    onSuccess: async () => {
      setModal(null);
      setNotice('Documento enviado.');
      await invalidate();
    },
    onError: (err: Error) => setError(err.message),
  });

  const download = async (fileId: string) => {
    try {
      const r = await api<{ url: string }>(`/files/${fileId}/download-url`);
      window.open(r.url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao obter o link de download.');
    }
  };

  const openModal = (m: ModalState) => {
    setError(null);
    setModal(m);
  };

  if (empQ.isLoading) return <LoadingBlock />;
  if (empQ.isError || !e) {
    return (
      <div>
        <PageHeader eyebrow="Recursos Humanos" title="Colaborador" />
        <ErrorBanner message={queryErrorMessage(empQ.error)} />
        <EmptyState title="Colaborador não encontrado" hint="Verifique o endereço ou volte para a listagem." />
        <div className="mt-4">
          <Link className="btn-secondary" to="/hr/employees">
            Voltar para colaboradores
          </Link>
        </div>
      </div>
    );
  }

  const terminated = e.employmentStatus === 'TERMINATED';
  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'overview', label: 'Visão geral' },
    { id: 'movements', label: 'Movimentações' },
    ...(canDocsRead ? [{ id: 'documents' as const, label: 'Documentos' }] : []),
    ...(canCompRead ? [{ id: 'competencies' as const, label: 'Competências' }] : []),
    ...(canLeaveRead ? [{ id: 'leave' as const, label: 'Afastamentos' }] : []),
    ...(canAllocRead ? [{ id: 'allocations' as const, label: 'Alocações' }] : []),
  ];

  const resolveMovementValue = (key: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return '—';
    const s = String(value);
    switch (key) {
      case 'departmentId':
        return dept.labelOf(s);
      case 'jobRoleId':
        return roles.labelOf(s);
      case 'positionId':
        return poss.labelOf(s);
      case 'workScheduleId':
        return sched.labelOf(s);
      case 'managerId':
        return mgrs.labelOf(s);
      case 'branchId':
        return brs.labelOf(s);
      case 'employmentStatus':
        return enumLabel(EMPLOYMENT_STATUS_LABELS, s);
      case 'compensation':
        return 'restrito';
      default:
        return s;
    }
  };
  const describeMovement = (m: Movement): string => {
    const before = (m.beforeJson ?? {}) as Record<string, unknown>;
    const after = (m.afterJson ?? {}) as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    if (!keys.length) return '—';
    return keys
      .map((k) => `${MOVEMENT_FIELD_LABELS[k] ?? k}: ${resolveMovementValue(k, before[k])} → ${resolveMovementValue(k, after[k])}`)
      .join(' · ');
  };

  return (
    <div>
      <PageHeader
        eyebrow={`Colaborador ${e.number}`}
        title={e.fullName}
        description={[e.jobRole?.name, e.department?.name].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Link className="btn-secondary" to="/hr/employees">
              Voltar
            </Link>
            {canUpdate && !terminated ? (
              <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'edit' })}>
                Editar
              </button>
            ) : null}
            {canRel && e.employmentStatus === 'DRAFT' ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'admit' })}>
                Admitir
              </button>
            ) : null}
            {canRel && ['ACTIVE', 'ON_LEAVE', 'SUSPENDED'].includes(e.employmentStatus) ? (
              <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'move' })}>
                Movimentar
              </button>
            ) : null}
            {canRel && !terminated ? (
              <button className="btn-danger" type="button" onClick={() => openModal({ kind: 'terminate' })}>
                Desligar
              </button>
            ) : null}
          </>
        }
      />
      <div className="mb-4">
        <HrStatus status={e.employmentStatus} />
      </div>
      {notice ? <Msg tone="ok">{notice}</Msg> : null}
      {!modalOpen ? <ErrorBanner message={error} /> : null}

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {/* ───────────── overview ───────────── */}
      {tab === 'overview' ? (
        <>
          <Section title="Dados pessoais">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <InfoCard label="Nome completo" value={e.fullName} />
              <InfoCard label="Nome social / preferido" value={e.preferredName || '—'} />
              <InfoCard label="E-mail" value={e.email || '—'} />
              <InfoCard label="Telefone" value={e.phone || '—'} />
              <InfoCard label="Celular" value={e.mobile || '—'} />
              <InfoCard label="Nascimento" value={fmtDate(e.birthDate)} />
              {canDocsRead ? <InfoCard label="CPF" value={formatCpf(e.documentCpf)} /> : null}
              <InfoCard label="Número" value={<span className="font-mono text-xs">{e.number}</span>} />
            </div>
          </Section>
          <Section title="Vínculo e organização">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <InfoCard label="Situação" value={<HrStatus status={e.employmentStatus} />} />
              <InfoCard label="Tipo de vínculo" value={enumLabel(EMPLOYMENT_TYPE_LABELS, e.employmentType)} />
              <InfoCard label="Departamento" value={e.department?.name ?? '—'} />
              <InfoCard label="Cargo" value={e.jobRole?.name ?? '—'} />
              <InfoCard label="Posição" value={e.position ? `${e.position.code} — ${e.position.title}` : '—'} />
              <InfoCard
                label="Gestor"
                value={e.manager ? <Link className="text-accent hover:underline" to={`/hr/employees/${e.manager.id}`}>{e.manager.fullName}</Link> : '—'}
              />
              <InfoCard label="Jornada" value={e.workSchedule?.name ?? '—'} />
              <InfoCard label="Subordinados diretos" value={e._count?.reports ?? 0} />
              <InfoCard label="Admissão" value={fmtDate(e.hiredAt)} />
              <InfoCard label="Desligamento" value={fmtDate(e.terminatedAt)} />
              {canComp ? (
                <InfoCard label="Salário base" value={e.baseSalary !== undefined && e.baseSalary !== null ? fmtMoney(e.baseSalary, e.currency) : '—'} />
              ) : null}
            </div>
          </Section>
          {e.notes ? (
            <Section title="Observações">
              <div className="card-panel whitespace-pre-wrap p-4 text-sm text-ink">{e.notes}</div>
            </Section>
          ) : null}
        </>
      ) : null}

      {/* ───────────── movements ───────────── */}
      {tab === 'movements' ? (
        <Section title="Histórico de movimentações">
          {movementsQ.isLoading ? <LoadingBlock /> : null}
          <ErrorBanner message={movementsQ.isError ? queryErrorMessage(movementsQ.error) : null} />
          {movementsQ.data && !movementsQ.data.length ? <InlineEmpty>Nenhuma movimentação registrada.</InlineEmpty> : null}
          {movementsQ.data?.length ? (
            <HrTable heads={['Data efetiva', 'Tipo', 'Alterações', 'Motivo', 'Registrado em']}>
              {movementsQ.data.map((m) => (
                <tr key={m.id}>
                  <td>{fmtDate(m.effectiveDate)}</td>
                  <td>{enumLabel(MOVEMENT_TYPE_LABELS, m.movementType)}</td>
                  <td className="text-xs">{describeMovement(m)}</td>
                  <td>{m.reason || '—'}</td>
                  <td>{fmtDateTime(m.createdAt)}</td>
                </tr>
              ))}
            </HrTable>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── documents ───────────── */}
      {tab === 'documents' && canDocsRead ? (
        <Section
          title="Documentos"
          actions={
            canDocsManage ? (
              <button className="btn-primary py-1 text-xs" type="button" onClick={() => openModal({ kind: 'doc' })}>
                Novo documento
              </button>
            ) : null
          }
        >
          {docsQ.isLoading ? <LoadingBlock /> : null}
          <ErrorBanner message={docsQ.isError ? queryErrorMessage(docsQ.error) : null} />
          {docsQ.data && !docsQ.data.length ? <InlineEmpty>Nenhum documento anexado.</InlineEmpty> : null}
          {docsQ.data?.length ? (
            <HrTable heads={['Tipo', 'Título', 'Arquivo', 'Tamanho', 'Enviado em', 'Ações']}>
              {docsQ.data.map((d) => (
                <tr key={d.id}>
                  <td>{d.docType}</td>
                  <td>{d.title}</td>
                  <td>{d.file?.originalName ?? '—'}</td>
                  <td>{d.file ? fmtBytes(d.file.sizeBytes) : '—'}</td>
                  <td>{fmtDateTime(d.createdAt)}</td>
                  <td className="space-x-2 whitespace-nowrap">
                    {d.file && hasPermission('files.read') ? (
                      <button className="text-accent hover:underline" type="button" onClick={() => void download(d.file!.id)}>
                        Baixar
                      </button>
                    ) : null}
                    {canDocsManage ? (
                      <button className="text-danger hover:underline" type="button" onClick={() => openModal({ kind: 'delDoc', doc: d })}>
                        Excluir
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </HrTable>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── competencies ───────────── */}
      {tab === 'competencies' && canCompRead ? (
        <>
          <Section
            title="Competências avaliadas"
            actions={
              canCompManage ? (
                <>
                  <button className="btn-secondary py-1 text-xs" type="button" onClick={() => openModal({ kind: 'competency' })}>
                    Definir nível
                  </button>
                  <button className="btn-primary py-1 text-xs" type="button" onClick={() => openModal({ kind: 'assessment' })}>
                    Nova avaliação
                  </button>
                </>
              ) : null
            }
          >
            {compQ.isLoading ? <LoadingBlock /> : null}
            <ErrorBanner message={compQ.isError ? queryErrorMessage(compQ.error) : null} />
            {compQ.data && !compQ.data.competencies.length ? <InlineEmpty>Nenhuma competência avaliada.</InlineEmpty> : null}
            {compQ.data?.competencies.length ? (
              <HrTable heads={['Competência', 'Categoria', 'Nível', 'Avaliada em', 'Observações']}>
                {compQ.data.competencies.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.competency.code} — {c.competency.name}
                    </td>
                    <td>{c.competency.category || '—'}</td>
                    <td>{c.level} / 5</td>
                    <td>{fmtDate(c.assessedAt)}</td>
                    <td>{c.notes || '—'}</td>
                  </tr>
                ))}
              </HrTable>
            ) : null}
          </Section>

          <Section title="Lacunas em relação ao cargo">
            {compQ.data && !compQ.data.gaps.length ? (
              <InlineEmpty>O cargo do colaborador não exige competências ou não há cargo definido.</InlineEmpty>
            ) : null}
            {compQ.data?.gaps.length ? (
              <HrTable heads={['Competência', 'Exigido', 'Atual', 'Lacuna']}>
                {compQ.data.gaps.map((g) => (
                  <tr key={g.competency.id}>
                    <td>{g.competency.name}</td>
                    <td>{g.requiredLevel}</td>
                    <td>{g.currentLevel}</td>
                    <td>{g.gap > 0 ? <span className="badge-warn">-{g.gap}</span> : <span className="badge-active">Atendido</span>}</td>
                  </tr>
                ))}
              </HrTable>
            ) : null}
          </Section>

          <Section title="Histórico de avaliações">
            {assessQ.data && !assessQ.data.length ? <InlineEmpty>Nenhuma avaliação registrada.</InlineEmpty> : null}
            {assessQ.data?.length ? (
              <HrTable heads={['Data', 'Competência', 'Nível', 'Observações']}>
                {assessQ.data.map((a) => (
                  <tr key={a.id}>
                    <td>{fmtDateTime(a.assessedAt)}</td>
                    <td>{a.competency.name}</td>
                    <td>{a.level}</td>
                    <td>{a.notes || '—'}</td>
                  </tr>
                ))}
              </HrTable>
            ) : null}
          </Section>

          <Section
            title="Planos de desenvolvimento"
            actions={
              canDevManage ? (
                <button className="btn-secondary py-1 text-xs" type="button" onClick={() => openModal({ kind: 'plan' })}>
                  Novo plano
                </button>
              ) : null
            }
          >
            {plansQ.data && !plansQ.data.data.length ? <InlineEmpty>Nenhum plano de desenvolvimento.</InlineEmpty> : null}
            {plansQ.data?.data.length ? (
              <HrTable heads={['Título', 'Metas', 'Prazo', 'Situação']}>
                {plansQ.data.data.map((p) => (
                  <tr key={p.id}>
                    <td>{p.title}</td>
                    <td>{p.goals || '—'}</td>
                    <td>{fmtDate(p.dueDate)}</td>
                    <td>
                      <HrStatus status={p.status} />
                    </td>
                  </tr>
                ))}
              </HrTable>
            ) : null}
          </Section>
        </>
      ) : null}

      {/* ───────────── leave ───────────── */}
      {tab === 'leave' && canLeaveRead ? (
        <Section
          title="Afastamentos e férias"
          actions={
            canLeaveRequest && !terminated ? (
              <button className="btn-primary py-1 text-xs" type="button" onClick={() => openModal({ kind: 'leave' })}>
                Solicitar afastamento
              </button>
            ) : null
          }
        >
          {leaveQ.isLoading ? <LoadingBlock /> : null}
          <ErrorBanner message={leaveQ.isError ? queryErrorMessage(leaveQ.error) : null} />
          {leaveQ.data && !leaveQ.data.data.length ? <InlineEmpty>Nenhuma solicitação de afastamento.</InlineEmpty> : null}
          {leaveQ.data?.data.length ? (
            <HrTable heads={['Número', 'Tipo', 'Início', 'Fim', 'Situação', 'Motivo']}>
              {leaveQ.data.data.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono text-xs">{l.number}</td>
                  <td>{enumLabel(LEAVE_TYPE_LABELS, l.leaveType)}</td>
                  <td>{fmtDate(l.startDate)}</td>
                  <td>{fmtDate(l.endDate)}</td>
                  <td>
                    <HrStatus status={l.status} />
                  </td>
                  <td>{l.reason || '—'}</td>
                </tr>
              ))}
            </HrTable>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── allocations ───────────── */}
      {tab === 'allocations' && canAllocRead ? (
        <Section
          title="Alocações em projetos"
          actions={
            <Link className="btn-secondary py-1 text-xs" to="/hr/allocations">
              Gerenciar alocações
            </Link>
          }
        >
          {allocQ.isLoading ? <LoadingBlock /> : null}
          <ErrorBanner message={allocQ.isError ? queryErrorMessage(allocQ.error) : null} />
          {allocQ.data && !allocQ.data.data.length ? <InlineEmpty>Nenhuma alocação em projetos.</InlineEmpty> : null}
          {allocQ.data?.data.length ? (
            <HrTable heads={['Projeto', 'Papel', 'Alocação', 'Horas planejadas', 'Início', 'Fim']}>
              {allocQ.data.data.map((a) => (
                <tr key={a.id}>
                  <td>{a.project ? `${a.project.number} — ${a.project.name}` : a.projectId.slice(0, 8)}</td>
                  <td>{a.roleName || '—'}</td>
                  <td>{Number(a.allocationPct)}%</td>
                  <td>{a.plannedHours ?? '—'}</td>
                  <td>{fmtDate(a.startDate)}</td>
                  <td>{fmtDate(a.endDate)}</td>
                </tr>
              ))}
            </HrTable>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── modals ───────────── */}
      <FormModal
        open={modal?.kind === 'edit'}
        title="Editar colaborador"
        idPrefix="emp-e"
        size="xl"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={editFields}
        onSubmit={(v) =>
          run({
            path: `/hr/employees/${id}`,
            method: 'PATCH',
            success: 'Colaborador atualizado.',
            body: {
              fullName: v.fullName.trim(),
              preferredName: optStr(v.preferredName),
              email: optStr(v.email),
              phone: optStr(v.phone),
              mobile: optStr(v.mobile),
              birthDate: optStr(v.birthDate),
              documentCpf: optStr(v.documentCpf),
              employmentType: v.employmentType || undefined,
              departmentId: v.departmentId || null,
              jobRoleId: v.jobRoleId || null,
              positionId: v.positionId || null,
              managerId: v.managerId || null,
              workScheduleId: v.workScheduleId || null,
              baseSalary: canComp ? numOrUndef(v.baseSalary) : undefined,
              currency: canComp ? optStr(v.currency)?.toUpperCase() : undefined,
              notes: optStr(v.notes),
            },
          })
        }
      />

      <ConfirmModal
        open={modal?.kind === 'admit'}
        title="Admitir colaborador"
        message={`Confirma a admissão de ${e.fullName}? A situação passará para Ativo e a data de admissão será registrada.`}
        confirmLabel="Confirmar admissão"
        reasonLabel="Observação (opcional)"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        onConfirm={(reason) =>
          run({ path: `/hr/employees/${id}/admit`, body: { reason: reason || undefined }, success: 'Colaborador admitido.' })
        }
      />

      <ConfirmModal
        open={modal?.kind === 'terminate'}
        title="Desligar colaborador"
        message={`Confirma o desligamento de ${e.fullName}? Esta ação é irreversível: o colaborador passará para Desligado e a posição será liberada.`}
        confirmLabel="Confirmar desligamento"
        danger
        reasonLabel="Motivo do desligamento"
        reasonRequired
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        onConfirm={(reason) =>
          run({ path: `/hr/employees/${id}/terminate`, body: { reason, terminatedAt: todayIso() }, success: 'Colaborador desligado.' })
        }
      />

      {modal?.kind === 'move' ? (
        <MoveModal
          employee={e}
          canComp={canComp}
          pending={act.isPending}
          error={error}
          onClose={() => setModal(null)}
          onSubmit={(body) => run({ path: `/hr/employees/${id}/move`, body, success: 'Movimentação registrada.' })}
        />
      ) : null}

      <FormModal
        open={modal?.kind === 'leave'}
        title="Solicitar afastamento"
        idPrefix="lv"
        submitLabel="Criar solicitação"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'leaveType', label: 'Tipo', type: 'select', required: true, defaultValue: 'VACATION', options: labelOptions(LEAVE_TYPE_LABELS) },
          { name: 'startDate', label: 'Início', type: 'date', required: true },
          { name: 'endDate', label: 'Fim', type: 'date', required: true },
          { name: 'reason', label: 'Motivo', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          const msg = dateOrderError(v.startDate, v.endDate);
          if (msg) return setError(msg);
          run({
            path: '/hr/leave-requests',
            body: { employeeId: id, leaveType: v.leaveType, startDate: v.startDate, endDate: v.endDate, reason: optStr(v.reason) },
            success: 'Solicitação criada (rascunho). Envie para aprovação em Afastamentos.',
          });
        }}
      />

      {modal?.kind === 'doc' ? (
        <DocumentModal
          pending={upload.isPending}
          error={error}
          onClose={() => setModal(null)}
          onSubmit={(v) => {
            setError(null);
            upload.mutate(v);
          }}
        />
      ) : null}

      <ConfirmModal
        open={modal?.kind === 'delDoc'}
        title="Excluir documento"
        message={`Confirma a exclusão do documento "${modal?.kind === 'delDoc' ? modal.doc.title : ''}"?`}
        confirmLabel="Excluir"
        danger
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        onConfirm={() =>
          modal?.kind === 'delDoc' &&
          run({ path: `/hr/employees/${id}/documents/${modal.doc.id}`, method: 'DELETE', success: 'Documento excluído.' })
        }
      />

      <FormModal
        open={modal?.kind === 'competency'}
        title="Definir nível de competência"
        idPrefix="cp"
        submitLabel="Salvar nível"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'competencyId', label: 'Competência', type: 'select', required: true, options: competencies.options, full: true },
          { name: 'level', label: 'Nível (1 a 5)', type: 'number', required: true, min: 1, max: 5, step: '1' },
          { name: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          run({
            path: `/hr/employees/${id}/competencies/${v.competencyId}`,
            method: 'PUT',
            body: { level: intOrUndef(v.level), notes: optStr(v.notes) },
            success: 'Nível de competência atualizado.',
          })
        }
      />

      <FormModal
        open={modal?.kind === 'assessment'}
        title="Nova avaliação de competência"
        idPrefix="as"
        submitLabel="Registrar avaliação"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'competencyId', label: 'Competência', type: 'select', required: true, options: competencies.options, full: true },
          { name: 'level', label: 'Nível (1 a 5)', type: 'number', required: true, min: 1, max: 5, step: '1' },
          { name: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          run({
            path: `/hr/employees/${id}/assessments`,
            body: { competencyId: v.competencyId, level: intOrUndef(v.level), notes: optStr(v.notes) },
            success: 'Avaliação registrada.',
          })
        }
      />

      <FormModal
        open={modal?.kind === 'plan'}
        title="Novo plano de desenvolvimento"
        idPrefix="pl"
        submitLabel="Criar plano"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 200, full: true },
          { name: 'dueDate', label: 'Prazo', type: 'date' },
          { name: 'goals', label: 'Metas', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          run({
            path: `/hr/employees/${id}/development-plans`,
            body: { title: v.title.trim(), goals: optStr(v.goals), dueDate: optStr(v.dueDate) },
            success: 'Plano criado.',
          })
        }
      />
    </div>
  );
}