import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtDate, optStr, Pagination } from '../../components/module-ui';
import { dateOrderError, FilterSelect, HrStatus, HrTable, Msg, QueryState, SearchFilter, usePick } from './hr-ui';
import {
  enumLabel,
  labelOptions,
  LEAVE_STATUS_LABELS,
  LEAVE_TRANSITIONS,
  LEAVE_TYPE_LABELS,
  type LeaveRequest,
  type Paginated,
} from './hr-types';

type Action = 'submit' | 'approve' | 'reject' | 'cancel';
type Pending = { action: Action; row: LeaveRequest };

const ACTION_TEXT: Record<Action, { title: string; confirm: string; success: string; danger?: boolean }> = {
  submit: { title: 'Enviar para aprovação', confirm: 'Enviar', success: 'Solicitação enviada para aprovação.' },
  approve: { title: 'Aprovar afastamento', confirm: 'Aprovar', success: 'Afastamento aprovado.' },
  reject: { title: 'Rejeitar afastamento', confirm: 'Rejeitar', success: 'Afastamento rejeitado.', danger: true },
  cancel: { title: 'Cancelar solicitação', confirm: 'Cancelar solicitação', success: 'Solicitação cancelada.', danger: true },
};

export function LeaveRequestsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canRequest = hasPermission('hr.absences.request');
  const canApprove = hasPermission('hr.absences.approve');
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [leaveType, setLeaveType] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const employees = usePick('employees');

  const q = useQuery({
    queryKey: ['hr-leave', { page, search, status, leaveType, employeeId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (leaveType) qs.set('leaveType', leaveType);
      if (employeeId) qs.set('employeeId', employeeId);
      return api<Paginated<LeaveRequest>>(`/hr/leave-requests?${qs.toString()}`);
    },
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['hr-leave'] });
    await qc.invalidateQueries({ queryKey: ['hr-employee-leave'] });
    await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
  };

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/hr/leave-requests', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      setNotice('Solicitação criada como rascunho. Envie-a para aprovação.');
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const decide = useMutation({
    mutationFn: (a: { action: Action; id: string; notes?: string }) =>
      api(`/hr/leave-requests/${a.id}/${a.action}`, { method: 'POST', body: a.action === 'submit' ? undefined : { notes: a.notes } }),
    onSuccess: async (_d, a) => {
      setPending(null);
      setNotice(ACTION_TEXT[a.action].success);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];

  const actionsFor = (r: LeaveRequest): Action[] => {
    const next = LEAVE_TRANSITIONS[r.status];
    const out: Action[] = [];
    if (r.status === 'DRAFT' && canRequest) out.push('submit');
    if (r.status === 'SUBMITTED' && canApprove) out.push('approve', 'reject');
    if (next.includes('CANCELLED') && canRequest) out.push('cancel');
    return out;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Afastamentos e férias"
        description="Solicitações de férias, licenças e afastamentos com fluxo de aprovação."
        actions={
          canRequest ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Nova solicitação
            </button>
          ) : null
        }
      />
      {notice ? <Msg tone="ok">{notice}</Msg> : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="lv-f-q" value={search} placeholder="Número" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="lv-f-emp" label="Colaborador" value={employeeId} options={employees.options} onChange={(v) => { setEmployeeId(v); setPage(1); }} />
        <FilterSelect id="lv-f-status" label="Situação" value={status} options={labelOptions(LEAVE_STATUS_LABELS)} onChange={(v) => { setStatus(v); setPage(1); }} />
        <FilterSelect id="lv-f-type" label="Tipo" value={leaveType} options={labelOptions(LEAVE_TYPE_LABELS)} onChange={(v) => { setLeaveType(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhuma solicitação encontrada"
        emptyHint={canRequest ? 'Registre a primeira solicitação de afastamento ou férias.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Número', 'Colaborador', 'Tipo', 'Início', 'Fim', 'Situação', 'Motivo / decisão', 'Ações']}>
            {rows.map((r) => {
              const acts = actionsFor(r);
              return (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.number}</td>
                  <td>
                    {r.employee ? (
                      <Link className="text-accent hover:underline" to={`/hr/employees/${r.employee.id}`}>
                        {r.employee.fullName}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{enumLabel(LEAVE_TYPE_LABELS, r.leaveType)}</td>
                  <td>{fmtDate(r.startDate)}</td>
                  <td>{fmtDate(r.endDate)}</td>
                  <td>
                    <HrStatus status={r.status} />
                  </td>
                  <td className="max-w-xs truncate" title={r.decisionNotes || r.reason || ''}>
                    {r.decisionNotes || r.reason || '—'}
                  </td>
                  <td className="space-x-3 whitespace-nowrap">
                    {acts.map((a) => (
                      <button
                        key={a}
                        className={a === 'reject' || a === 'cancel' ? 'text-danger hover:underline' : 'text-accent hover:underline'}
                        type="button"
                        onClick={() => {
                          setError(null);
                          setPending({ action: a, row: r });
                        }}
                      >
                        {a === 'submit' ? 'Enviar' : a === 'approve' ? 'Aprovar' : a === 'reject' ? 'Rejeitar' : 'Cancelar'}
                      </button>
                    ))}
                    {!acts.length ? '—' : null}
                  </td>
                </tr>
              );
            })}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={open}
        title="Nova solicitação de afastamento"
        idPrefix="lv"
        submitLabel="Criar solicitação"
        pending={create.isPending}
        error={error}
        onClose={() => setOpen(false)}
        fields={[
          { name: 'employeeId', label: 'Colaborador', type: 'select', required: true, options: employees.options, full: true },
          { name: 'leaveType', label: 'Tipo', type: 'select', required: true, defaultValue: 'VACATION', options: labelOptions(LEAVE_TYPE_LABELS) },
          { name: 'startDate', label: 'Início', type: 'date', required: true },
          { name: 'endDate', label: 'Fim', type: 'date', required: true },
          { name: 'reason', label: 'Motivo', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          setError(null);
          const msg = dateOrderError(v.startDate, v.endDate);
          if (msg) return setError(msg);
          create.mutate({
            employeeId: v.employeeId,
            leaveType: v.leaveType,
            startDate: v.startDate,
            endDate: v.endDate,
            reason: optStr(v.reason),
          });
        }}
      />

      <ConfirmModal
        open={!!pending}
        title={pending ? ACTION_TEXT[pending.action].title : ''}
        message={
          pending
            ? `${pending.action === 'submit' ? 'Enviar' : pending.action === 'approve' ? 'Aprovar' : pending.action === 'reject' ? 'Rejeitar' : 'Cancelar'} a solicitação ${pending.row.number} de ${pending.row.employee?.fullName ?? 'colaborador'} (${fmtDate(pending.row.startDate)} a ${fmtDate(pending.row.endDate)})?`
            : ''
        }
        confirmLabel={pending ? ACTION_TEXT[pending.action].confirm : 'Confirmar'}
        danger={pending ? ACTION_TEXT[pending.action].danger : false}
        reasonLabel={
          pending?.action === 'reject' ? 'Motivo da rejeição' : pending?.action === 'submit' ? undefined : 'Observações (opcional)'
        }
        reasonRequired={pending?.action === 'reject'}
        pending={decide.isPending}
        error={error}
        onClose={() => setPending(null)}
        onConfirm={(notes) => {
          if (!pending) return;
          setError(null);
          decide.mutate({ action: pending.action, id: pending.row.id, notes: notes || undefined });
        }}
      />
    </div>
  );
}
