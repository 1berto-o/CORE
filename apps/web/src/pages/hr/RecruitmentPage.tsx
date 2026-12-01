import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBanner, PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, fmtDate, InlineEmpty, optStr, Pagination, Section, Tabs } from '../../components/module-ui';
import { CandidateFormModal } from './CandidatesPage';
import { HrStatus, HrTable, intOrUndef, Msg, QueryState, usePick, useCompanyField, FilterSelect } from './hr-ui';
import {
  CANDIDATE_CLOSED,
  CANDIDATE_PIPELINE,
  CANDIDATE_STATUS_LABELS,
  CANDIDATE_TRANSITIONS,
  labelOptions,
  REQUISITION_STATUS_LABELS,
  REQUISITION_TRANSITIONS,
  type Candidate,
  type CandidateStatus,
  type Opening,
  type Paginated,
  type Requisition,
  type RequisitionStatus,
} from './hr-types';

type TabId = 'requisitions' | 'openings' | 'candidates';

const REQ_ACTION: Record<string, { button: string; title: string; success: string; danger?: boolean; reason?: 'required' | 'optional' }> = {
  PENDING_APPROVAL: { button: 'Enviar para aprovação', title: 'Enviar requisição para aprovação', success: 'Requisição enviada para aprovação.', reason: 'optional' },
  APPROVED: { button: 'Aprovar', title: 'Aprovar requisição', success: 'Requisição aprovada.', reason: 'optional' },
  REJECTED: { button: 'Rejeitar', title: 'Rejeitar requisição', success: 'Requisição rejeitada.', danger: true, reason: 'required' },
  OPEN: { button: 'Abrir vaga', title: 'Abrir vaga', success: 'Vaga aberta para candidaturas.' },
  FILLED: { button: 'Marcar como preenchida', title: 'Marcar requisição como preenchida', success: 'Requisição preenchida.', reason: 'optional' },
  CANCELLED: { button: 'Cancelar', title: 'Cancelar requisição', success: 'Requisição cancelada.', danger: true, reason: 'required' },
};

export function RecruitmentPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.recruitment.manage');
  const canApprove = hasPermission('hr.recruitment.approve');
  const [tab, setTab] = useState<TabId>('requisitions');
  const [notice, setNotice] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* requisitions */
  const [reqPage, setReqPage] = useState(1);
  const [reqStatus, setReqStatus] = useState('');
  const [reqModal, setReqModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: Requisition } | null>(null);
  const [reqAction, setReqAction] = useState<{ to: RequisitionStatus; row: Requisition } | null>(null);
  /* openings */
  const [opPage, setOpPage] = useState(1);
  const [opOnly, setOpOnly] = useState('true');
  /* candidates */
  const [candOpen, setCandOpen] = useState(false);
  const [candAction, setCandAction] = useState<{ to: CandidateStatus; row: Candidate } | null>(null);

  const departments = usePick('departments', reqModal !== null);
  const jobRoles = usePick('jobRoles', reqModal !== null);
  const positions = usePick('positions', reqAction?.to === 'OPEN');
  const branches = usePick('branches', reqModal !== null);
  const company = useCompanyField(reqModal?.kind === 'create');

  const reqQ = useQuery({
    queryKey: ['hr-requisitions', { reqPage, reqStatus }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(reqPage), pageSize: '25' });
      if (reqStatus) qs.set('status', reqStatus);
      return api<Paginated<Requisition>>(`/hr/requisitions?${qs.toString()}`);
    },
    enabled: tab === 'requisitions',
  });
  const opQ = useQuery({
    queryKey: ['hr-openings', { opPage, opOnly }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(opPage), pageSize: '25' });
      if (opOnly) qs.set('isOpen', opOnly);
      return api<Paginated<Opening>>(`/hr/openings?${qs.toString()}`);
    },
    enabled: tab === 'openings',
  });
  const boardQ = useQuery({
    queryKey: ['hr-board'],
    queryFn: () => api<Paginated<Candidate>>('/hr/candidates?pageSize=100'),
    enabled: tab === 'candidates',
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['hr-requisitions'] });
    await qc.invalidateQueries({ queryKey: ['hr-openings'] });
    await qc.invalidateQueries({ queryKey: ['hr-board'] });
    await qc.invalidateQueries({ queryKey: ['hr-candidates'] });
    await qc.invalidateQueries({ queryKey: ['hr-pick'] });
    await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
  };

  const saveReq = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id ? api(`/hr/requisitions/${a.id}`, { method: 'PATCH', body: a.body }) : api('/hr/requisitions', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setReqModal(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const transitionReq = useMutation({
    mutationFn: (a: { id: string; body: Record<string, unknown>; to: RequisitionStatus }) =>
      api(`/hr/requisitions/${a.id}/transition`, { method: 'POST', body: a.body }),
    onSuccess: async (_d, a) => {
      setReqAction(null);
      setNotice(REQ_ACTION[a.to].success);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const transitionCand = useMutation({
    mutationFn: (a: { id: string; toStatus: CandidateStatus; notes?: string }) =>
      api(`/hr/candidates/${a.id}/transition`, { method: 'POST', body: { toStatus: a.toStatus, notes: a.notes } }),
    onSuccess: async (_d, a) => {
      setCandAction(null);
      setNotice(`Candidato movido para "${CANDIDATE_STATUS_LABELS[a.toStatus]}".`);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const reqRows = reqQ.data?.data ?? [];
  const opRows = opQ.data?.data ?? [];
  const candidates = boardQ.data?.data ?? [];
  const editReq = reqModal?.kind === 'edit' ? reqModal.row : null;

  const reqActions = (r: Requisition): RequisitionStatus[] =>
    REQUISITION_TRANSITIONS[r.status].filter((to) => {
      if (to === 'APPROVED' || to === 'REJECTED') return canApprove;
      return canManage;
    });

  const startReqAction = (to: RequisitionStatus, row: Requisition) => {
    setError(null);
    setNotice(null);
    setPageError(null);
    if (to === 'PENDING_APPROVAL' && !row.jobRoleId) {
      setPageError('Defina o cargo da requisição (Editar) antes de enviá-la para aprovação.');
      return;
    }
    setReqAction({ to, row });
  };

  const board: CandidateStatus[] = [...CANDIDATE_PIPELINE, ...CANDIDATE_CLOSED];

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Recrutamento"
        description="Requisições de vaga, divulgações abertas e funil de candidatos."
        actions={
          <>
            <Link className="btn-secondary" to="/hr/candidates">
              Lista de candidatos
            </Link>
            {canManage && tab === 'requisitions' ? (
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  setError(null);
                  setReqModal({ kind: 'create' });
                }}
              >
                Nova requisição
              </button>
            ) : null}
            {canManage && tab === 'candidates' ? (
              <button className="btn-primary" type="button" onClick={() => setCandOpen(true)}>
                Novo candidato
              </button>
            ) : null}
          </>
        }
      />
      {notice ? <Msg tone="ok">{notice}</Msg> : null}
      <ErrorBanner message={pageError} />

      <Tabs
        tabs={[
          { id: 'requisitions' as const, label: 'Requisições' },
          { id: 'openings' as const, label: 'Vagas abertas' },
          { id: 'candidates' as const, label: 'Funil de candidatos' },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPageError(null);
          setNotice(null);
        }}
      />

      {/* ───────────── requisitions ───────────── */}
      {tab === 'requisitions' ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FilterSelect
              id="rq-f-status"
              label="Situação"
              value={reqStatus}
              options={labelOptions(REQUISITION_STATUS_LABELS)}
              onChange={(v) => {
                setReqStatus(v);
                setReqPage(1);
              }}
            />
          </div>
          <QueryState
            isLoading={reqQ.isLoading}
            isError={reqQ.isError}
            error={reqQ.error}
            empty={!reqRows.length}
            emptyTitle="Nenhuma requisição encontrada"
            emptyHint={canManage ? 'Crie uma requisição de vaga para iniciar o recrutamento.' : undefined}
          />
          {reqRows.length ? (
            <>
              <HrTable heads={['Número', 'Título', 'Cargo', 'Vagas', 'Divulgações', 'Situação', 'Criada em', 'Ações']}>
                {reqRows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">{r.number}</td>
                    <td>{r.title}</td>
                    <td>{r.jobRole?.name ?? '—'}</td>
                    <td>{r.headcount}</td>
                    <td>{r._count?.openings ?? 0}</td>
                    <td>
                      <HrStatus status={r.status} />
                    </td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td className="space-x-3 whitespace-nowrap">
                      {canManage && r.status === 'DRAFT' ? (
                        <button
                          className="text-accent hover:underline"
                          type="button"
                          onClick={() => {
                            setError(null);
                            setReqModal({ kind: 'edit', row: r });
                          }}
                        >
                          Editar
                        </button>
                      ) : null}
                      {reqActions(r).map((to) => (
                        <button
                          key={to}
                          type="button"
                          className={REQ_ACTION[to].danger ? 'text-danger hover:underline' : 'text-accent hover:underline'}
                          onClick={() => startReqAction(to, r)}
                        >
                          {REQ_ACTION[to].button}
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
              </HrTable>
              <Pagination meta={reqQ.data?.meta} onPage={setReqPage} />
            </>
          ) : null}
        </>
      ) : null}

      {/* ───────────── openings ───────────── */}
      {tab === 'openings' ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FilterSelect
              id="op-f-open"
              label="Situação"
              value={opOnly}
              allLabel="Todas"
              options={[
                { value: 'true', label: 'Abertas' },
                { value: 'false', label: 'Encerradas' },
              ]}
              onChange={(v) => {
                setOpOnly(v);
                setOpPage(1);
              }}
            />
          </div>
          <QueryState
            isLoading={opQ.isLoading}
            isError={opQ.isError}
            error={opQ.error}
            empty={!opRows.length}
            emptyTitle="Nenhuma vaga encontrada"
            emptyHint="As vagas são criadas ao abrir uma requisição aprovada."
          />
          {opRows.length ? (
            <>
              <HrTable heads={['Vaga', 'Requisição', 'Situação da requisição', 'Candidatos', 'Aberta em', 'Encerrada em', 'Situação']}>
                {opRows.map((o) => (
                  <tr key={o.id}>
                    <td>{o.title}</td>
                    <td className="font-mono text-xs">{o.requisition?.number ?? '—'}</td>
                    <td>{o.requisition ? <HrStatus status={o.requisition.status} /> : '—'}</td>
                    <td>{o._count?.candidates ?? 0}</td>
                    <td>{fmtDate(o.openedAt)}</td>
                    <td>{fmtDate(o.closedAt)}</td>
                    <td>{o.isOpen ? <span className="badge-active">Aberta</span> : <span className="badge-neutral">Encerrada</span>}</td>
                  </tr>
                ))}
              </HrTable>
              <Pagination meta={opQ.data?.meta} onPage={setOpPage} />
            </>
          ) : null}
        </>
      ) : null}

      {/* ───────────── candidates board ───────────── */}
      {tab === 'candidates' ? (
        <Section title="Funil de candidatos">
          <QueryState
            isLoading={boardQ.isLoading}
            isError={boardQ.isError}
            error={boardQ.error}
            empty={!candidates.length}
            emptyTitle="Nenhum candidato cadastrado"
            emptyHint={canManage ? 'Cadastre candidatos para acompanhar o funil.' : undefined}
          />
          {candidates.length ? (
            <div className="grid gap-3 overflow-x-auto pb-2" style={{ gridTemplateColumns: `repeat(${board.length}, minmax(13rem, 1fr))` }}>
              {board.map((col) => {
                const items = candidates.filter((c) => c.status === col);
                return (
                  <div key={col} className="card-panel p-3" aria-label={`Coluna ${CANDIDATE_STATUS_LABELS[col]}`}>
                    <div className="mb-2 flex items-center justify-between">
                      <HrStatus status={col} />
                      <span className="text-xs text-ink-faint">{items.length}</span>
                    </div>
                    <div className="space-y-2">
                      {items.length ? (
                        items.map((c) => (
                          <div key={c.id} className="rounded-md border border-line bg-canvas-overlay/40 p-2 text-sm">
                            <Link className="font-medium text-accent hover:underline" to={`/hr/candidates/${c.id}`}>
                              {c.fullName}
                            </Link>
                            <div className="text-xs text-ink-faint">{c.opening?.title ?? 'Sem vaga'}</div>
                            {canManage && CANDIDATE_TRANSITIONS[c.status].filter((t) => t !== 'HIRED').length ? (
                              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                                {CANDIDATE_TRANSITIONS[c.status]
                                  .filter((t) => t !== 'HIRED')
                                  .map((t) => (
                                    <button
                                      key={t}
                                      type="button"
                                      className={t === 'REJECTED' || t === 'WITHDRAWN' ? 'text-danger hover:underline' : 'text-accent hover:underline'}
                                      onClick={() => {
                                        setError(null);
                                        setNotice(null);
                                        setCandAction({ to: t, row: c });
                                      }}
                                    >
                                      → {CANDIDATE_STATUS_LABELS[t]}
                                    </button>
                                  ))}
                              </div>
                            ) : null}
                          </div>
                        ))
                      ) : (
                        <InlineEmpty>Vazio</InlineEmpty>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── modals ───────────── */}
      <FormModal
        open={reqModal !== null}
        title={editReq ? 'Editar requisição' : 'Nova requisição de vaga'}
        idPrefix="rq"
        size="xl"
        submitLabel={editReq ? 'Salvar' : 'Criar requisição'}
        pending={saveReq.isPending}
        error={error}
        onClose={() => setReqModal(null)}
        onSubmit={(v) => {
          setError(null);
          const body: Record<string, unknown> = {
            title: v.title.trim(),
            jobRoleId: optStr(v.jobRoleId),
            departmentId: optStr(v.departmentId),
            branchId: optStr(v.branchId),
            headcount: intOrUndef(v.headcount),
            justification: optStr(v.justification),
          };
          if (editReq) saveReq.mutate({ id: editReq.id, body });
          else saveReq.mutate({ body: { ...body, companyId: optStr(v.companyId) } });
        }}
        fields={[
          ...(editReq ? [] : company),
          { name: 'title', label: 'Título da vaga', required: true, maxLength: 200, defaultValue: editReq?.title ?? '', full: true },
          { name: 'jobRoleId', label: 'Cargo', type: 'select' as const, options: jobRoles.options, defaultValue: editReq?.jobRoleId ?? '', hint: 'Obrigatório para enviar à aprovação.' },
          { name: 'departmentId', label: 'Departamento', type: 'select' as const, options: departments.options, defaultValue: editReq?.departmentId ?? '' },
          { name: 'branchId', label: 'Filial', type: 'select' as const, options: branches.options },
          { name: 'headcount', label: 'Quantidade de vagas', type: 'number' as const, min: 1, step: '1', defaultValue: String(editReq?.headcount ?? 1) },
          { name: 'justification', label: 'Justificativa', type: 'textarea' as const, defaultValue: editReq?.justification ?? '' },
        ]}
      />

      {/* OPEN opens a vacancy: optional position + description */}
      <FormModal
        open={reqAction?.to === 'OPEN'}
        title="Abrir vaga"
        idPrefix="rqo"
        submitLabel="Confirmar abertura"
        pending={transitionReq.isPending}
        error={error}
        onClose={() => setReqAction(null)}
        onSubmit={(v) => {
          if (!reqAction) return;
          setError(null);
          transitionReq.mutate({
            id: reqAction.row.id,
            to: 'OPEN',
            body: { toStatus: 'OPEN', positionId: optStr(v.positionId), openingDescription: optStr(v.openingDescription) },
          });
        }}
        fields={[
          { name: 'positionId', label: 'Posição vinculada', type: 'select', options: positions.options, full: true, hint: 'Opcional. Vincula a vaga a uma posição do quadro.' },
          { name: 'openingDescription', label: 'Descrição da vaga', type: 'textarea', defaultValue: reqAction?.row.justification ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!reqAction && reqAction.to !== 'OPEN'}
        title={reqAction ? REQ_ACTION[reqAction.to].title : ''}
        message={reqAction ? `${REQ_ACTION[reqAction.to].button} a requisição ${reqAction.row.number} — "${reqAction.row.title}"?` : ''}
        confirmLabel={reqAction ? REQ_ACTION[reqAction.to].button : 'Confirmar'}
        danger={reqAction ? REQ_ACTION[reqAction.to].danger : false}
        reasonLabel={reqAction && REQ_ACTION[reqAction.to].reason ? (REQ_ACTION[reqAction.to].reason === 'required' ? 'Motivo' : 'Observações (opcional)') : undefined}
        reasonRequired={reqAction ? REQ_ACTION[reqAction.to].reason === 'required' : false}
        pending={transitionReq.isPending}
        error={error}
        onClose={() => setReqAction(null)}
        onConfirm={(reason) => {
          if (!reqAction) return;
          setError(null);
          transitionReq.mutate({ id: reqAction.row.id, to: reqAction.to, body: { toStatus: reqAction.to, reason: reason || undefined } });
        }}
      />

      <ConfirmModal
        open={!!candAction}
        title="Mover candidato"
        message={candAction ? `Mover ${candAction.row.fullName} de "${CANDIDATE_STATUS_LABELS[candAction.row.status]}" para "${CANDIDATE_STATUS_LABELS[candAction.to]}"?` : ''}
        confirmLabel="Mover"
        danger={candAction ? candAction.to === 'REJECTED' || candAction.to === 'WITHDRAWN' : false}
        reasonLabel="Observações (opcional)"
        pending={transitionCand.isPending}
        error={error}
        onClose={() => setCandAction(null)}
        onConfirm={(notes) => {
          if (!candAction) return;
          setError(null);
          transitionCand.mutate({ id: candAction.row.id, toStatus: candAction.to, notes: notes || undefined });
        }}
      />

      <CandidateFormModal open={candOpen} onClose={() => setCandOpen(false)} />
    </div>
  );
}
