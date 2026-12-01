import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import {
  ConfirmModal,
  FormModal,
  InfoCard,
  InlineEmpty,
  Section,
  StatusPill,
  Tabs,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  optNum,
  optStr,
  statusLabel,
  toDateInput,
} from '../../components/module-ui';
import {
  CONTRACT_TRANSITIONS,
  CONTRACT_TRANSITION_LABELS,
  CONTRACT_TYPE_LABELS,
  PARTY_ROLE_LABELS,
  partnerLabel,
  roleOptions,
  type ContractDetail,
  type ContractStatus,
  type Obligation,
  type Amendment,
  type Paginated,
  type PartnerOption,
} from './contract-types';
import type { Project } from '../projects/project-types';

type TabId = 'overview' | 'parties' | 'obligations' | 'documents' | 'amendments' | 'payments' | 'projects';

type ModalState =
  | { kind: 'party' }
  | { kind: 'obligation' }
  | { kind: 'fulfill'; row: Obligation }
  | { kind: 'document' }
  | { kind: 'amendment' }
  | { kind: 'schedule' }
  | { kind: 'milestone' }
  | { kind: 'renew' }
  | { kind: 'link' };

type ConfirmState = {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  run: (reason: string) => void;
};

type ActInput = { path: string; method?: string; body?: unknown };

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function Table({ heads, children }: { heads: string[]; children: React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function ContractDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>('overview');
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const canUpdate = hasPermission('contracts.contracts.update');
  const canTransition = hasPermission('contracts.contracts.transition');
  const canObligations = hasPermission('contracts.obligations.manage');
  const canDocuments = hasPermission('contracts.documents.manage');
  const canAmend = hasPermission('contracts.amendments.manage');
  const canApproveAmend = hasPermission('contracts.amendments.approve');
  const readObligations = hasPermission('contracts.obligations.read');
  const readDocuments = hasPermission('contracts.documents.read');
  const readAmendments = hasPermission('contracts.amendments.read');

  const q = useQuery({
    queryKey: ['contract', id],
    queryFn: () => api<ContractDetail>(`/contracts/${id}`),
    enabled: !!id,
  });

  const customersQ = useQuery({
    queryKey: ['customers-pick'],
    queryFn: () => api<{ data: PartnerOption[] }>('/customers?pageSize=100'),
    enabled: modal?.kind === 'party' && hasPermission('customers.read'),
  });
  const suppliersQ = useQuery({
    queryKey: ['suppliers-pick'],
    queryFn: () => api<{ data: PartnerOption[] }>('/suppliers?pageSize=100'),
    enabled: modal?.kind === 'party' && hasPermission('suppliers.read'),
  });
  const projectsQ = useQuery({
    queryKey: ['projects-pick'],
    queryFn: () => api<Paginated<Project>>('/projects?pageSize=100'),
    enabled: modal?.kind === 'link' && hasPermission('projects.projects.read'),
  });

  const act = useMutation({
    mutationFn: (a: ActInput) =>
      api(a.path, {
        method: a.method || 'POST',
        body: a.method === 'DELETE' ? undefined : (a.body ?? {}),
      }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      setError(null);
      await qc.invalidateQueries({ queryKey: ['contract', id] });
      await qc.invalidateQueries({ queryKey: ['contracts-list'] });
      await qc.invalidateQueries({ queryKey: ['contracts-dashboard'] });
      await qc.invalidateQueries({ queryKey: ['contract-obligations'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const c = q.data;

  if (q.isLoading) return <LoadingBlock />;
  if (!c) {
    return (
      <div>
        <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
        <EmptyState title="Contrato não encontrado" />
        <Link className="btn-secondary mt-4 inline-flex" to="/contracts/list">
          Voltar
        </Link>
      </div>
    );
  }

  const closed = ['EXPIRED', 'TERMINATED', 'CANCELLED', 'RENEWED'].includes(c.status);
  const canRenew = canTransition && (c.status === 'ACTIVE' || c.status === 'EXPIRED');
  const amendAllowed = ['APPROVED', 'ACTIVE', 'SUSPENDED'].includes(c.status);

  const openModal = (m: ModalState) => {
    setError(null);
    setModal(m);
  };
  const askConfirm = (cf: ConfirmState) => {
    setError(null);
    setConfirm(cf);
  };
  const post = (path: string, body?: unknown) => act.mutate({ path, body });

  const askTransition = (to: ContractStatus) =>
    askConfirm({
      title: CONTRACT_TRANSITION_LABELS[to],
      message: (
        <>
          Mudar o status do contrato <strong>{c.number}</strong> de <strong>{statusLabel(c.status)}</strong> para{' '}
          <strong>{statusLabel(to)}</strong>?
          {to === 'TERMINATED' || to === 'CANCELLED' ? ' Esta ação é definitiva.' : ''}
        </>
      ),
      confirmLabel: 'Confirmar',
      danger: to === 'TERMINATED' || to === 'CANCELLED',
      reasonLabel: 'Motivo',
      reasonRequired: to === 'TERMINATED' || to === 'CANCELLED',
      run: (reason) => post(`/contracts/${id}/transition`, { toStatus: to, reason: reason || undefined }),
    });

  const tabs: Array<{ id: TabId; label: string; count?: number }> = [
    { id: 'overview', label: 'Resumo' },
    { id: 'parties', label: 'Partes', count: c.parties.length },
    ...(readObligations ? [{ id: 'obligations' as const, label: 'Obrigações', count: c.obligations.length }] : []),
    ...(readDocuments ? [{ id: 'documents' as const, label: 'Documentos', count: c.documents.length }] : []),
    ...(readAmendments ? [{ id: 'amendments' as const, label: 'Aditivos', count: c.amendments.length }] : []),
    { id: 'payments', label: 'Pagamentos e marcos', count: c.paymentSchedules.length },
    { id: 'projects', label: 'Projetos', count: c.projectLinks.length },
  ];

  const partnerOptions = [
    ...(customersQ.data?.data || []).map((p) => ({ value: p.id, label: `${partnerLabel(p)} (cliente)` })),
    ...(suppliersQ.data?.data || []).map((p) => ({ value: p.id, label: `${partnerLabel(p)} (fornecedor)` })),
  ];
  const linkedProjectIds = new Set(c.projectLinks.map((l) => l.project.id));
  const projectOptions = (projectsQ.data?.data || [])
    .filter((p) => !linkedProjectIds.has(p.id))
    .map((p) => ({ value: p.id, label: `${p.number} — ${p.name}` }));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader
        eyebrow="Contratos"
        title={`${c.number} — ${c.title}`}
        description={`${CONTRACT_TYPE_LABELS[c.contractType] || c.contractType} · versão ${c.version}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="btn-secondary" to="/contracts/list">
              Voltar
            </Link>
            <StatusPill status={c.status} />
            {canRenew ? (
              <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'renew' })}>
                Renovar
              </button>
            ) : null}
            {canTransition
              ? CONTRACT_TRANSITIONS[c.status]
                  .filter((to) => to !== 'RENEWED')
                  .map((to) => (
                    <button
                      key={to}
                      type="button"
                      className={to === 'CANCELLED' || to === 'TERMINATED' ? 'btn-danger' : to === 'DRAFT' || to === 'SUSPENDED' || to === 'EXPIRED' ? 'btn-secondary' : 'btn-primary'}
                      onClick={() => askTransition(to)}
                    >
                      {CONTRACT_TRANSITION_LABELS[to]}
                    </button>
                  ))
              : null}
          </div>
        }
      />
      <ErrorBanner message={error} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {/* ───────────── Resumo ───────────── */}
      {tab === 'overview' ? (
        <div>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InfoCard label="Valor total" value={fmtMoney(c.totalValue, c.currency)} />
            <InfoCard label="Início" value={fmtDate(c.startDate)} />
            <InfoCard label="Término" value={fmtDate(c.endDate)} />
            <InfoCard label="Aviso prévio" value={`${c.noticeDays} dias`} />
            <InfoCard label="Renovação automática" value={c.autoRenew ? `Sim (${c.renewalPeriodMonths ?? '—'} meses)` : 'Não'} />
            <InfoCard label="Tipo" value={CONTRACT_TYPE_LABELS[c.contractType] || c.contractType} />
            <InfoCard label="Moeda" value={c.currency} />
            <InfoCard label="Criado em" value={fmtDateTime(c.createdAt)} />
          </div>
          {c.description || c.conditions ? (
            <div className="mb-6 grid gap-3 md:grid-cols-2">
              {c.description ? <InfoCard label="Descrição" value={<span className="whitespace-pre-wrap font-normal">{c.description}</span>} /> : null}
              {c.conditions ? <InfoCard label="Condições" value={<span className="whitespace-pre-wrap font-normal">{c.conditions}</span>} /> : null}
            </div>
          ) : null}

          {c.renewals.length ? (
            <Section title="Renovações">
              <Table heads={['Data', 'Término anterior', 'Novo término', 'Observações']}>
                {c.renewals.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDateTime(r.createdAt)}</td>
                    <td>{fmtDate(r.previousEndDate)}</td>
                    <td>{fmtDate(r.newEndDate)}</td>
                    <td>{r.notes || '—'}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          ) : null}

          <Section title="Histórico de status">
            {c.statusHistory.length ? (
              <Table heads={['Data', 'De', 'Para', 'Motivo']}>
                {c.statusHistory.map((h) => (
                  <tr key={h.id}>
                    <td>{fmtDateTime(h.createdAt)}</td>
                    <td>{h.fromStatus ? <StatusPill status={h.fromStatus} /> : '—'}</td>
                    <td>
                      <StatusPill status={h.toStatus} />
                    </td>
                    <td>{h.reason || '—'}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Sem histórico registrado.</InlineEmpty>
            )}
          </Section>
        </div>
      ) : null}

      {/* ───────────── Partes ───────────── */}
      {tab === 'parties' ? (
        <Section
          title="Partes envolvidas"
          actions={
            canUpdate && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'party' })}>
                Adicionar parte
              </button>
            ) : null
          }
        >
          {c.parties.length ? (
            <Table heads={['Parte', 'Documento', 'Papel', 'Principal', '']}>
              {c.parties.map((p) => (
                <tr key={p.id}>
                  <td>{p.partner ? p.partner.tradeName || p.partner.legalName : p.partnerId}</td>
                  <td>{p.partner?.document || '—'}</td>
                  <td>{PARTY_ROLE_LABELS[p.role] || p.role}</td>
                  <td>{p.isPrimary ? <span className="badge-active">Principal</span> : '—'}</td>
                  <td className="text-right">
                    {canUpdate && !closed ? (
                      <button
                        className="btn-ghost px-2 py-1 text-xs text-danger"
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: 'Remover parte',
                            message: `Remover ${p.partner?.legalName || 'a parte'} deste contrato?`,
                            confirmLabel: 'Remover',
                            danger: true,
                            run: () => act.mutate({ path: `/contracts/${id}/parties/${p.id}`, method: 'DELETE' }),
                          })
                        }
                      >
                        Remover
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhuma parte cadastrada.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Obrigações ───────────── */}
      {tab === 'obligations' ? (
        <Section
          title="Obrigações"
          actions={
            canObligations && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'obligation' })}>
                Nova obrigação
              </button>
            ) : null
          }
        >
          {c.obligations.length ? (
            <Table heads={['Descrição', 'Responsável', 'Prazo', 'Status', 'Ações']}>
              {c.obligations.map((o) => {
                const open = o.status === 'PENDING' || o.status === 'IN_PROGRESS' || o.status === 'OVERDUE';
                const overdue = o.status === 'OVERDUE' || (open && !!o.dueDate && o.dueDate.slice(0, 10) < today);
                return (
                  <tr key={o.id}>
                    <td>
                      {o.description}
                      {o.evidenceNotes ? <div className="text-xs text-ink-faint">Evidência: {o.evidenceNotes}</div> : null}
                    </td>
                    <td>{o.responsiblePartyRole ? PARTY_ROLE_LABELS[o.responsiblePartyRole] : '—'}</td>
                    <td className={overdue ? 'font-medium text-danger' : ''}>{fmtDate(o.dueDate)}</td>
                    <td>
                      <StatusPill status={o.status} />
                    </td>
                    <td>
                      {canObligations && open ? (
                        <div className="flex flex-wrap gap-1">
                          <button className="btn-primary px-2 py-1 text-xs" type="button" onClick={() => openModal({ kind: 'fulfill', row: o })}>
                            Cumprir
                          </button>
                          <button
                            className="btn-secondary px-2 py-1 text-xs"
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Dispensar obrigação',
                                message: `Dispensar a obrigação "${o.description}"?`,
                                confirmLabel: 'Dispensar',
                                reasonLabel: 'Motivo',
                                reasonRequired: true,
                                run: (reason) => post(`/contracts/obligations/${o.id}/waive`, { reason }),
                              })
                            }
                          >
                            Dispensar
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <InlineEmpty>Nenhuma obrigação cadastrada.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Documentos ───────────── */}
      {tab === 'documents' ? (
        <Section
          title="Documentos"
          actions={
            canDocuments && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'document' })}>
                Registrar documento
              </button>
            ) : null
          }
        >
          {c.documents.length ? (
            <Table heads={['Título', 'Tipo', 'Versão', 'ID do arquivo', 'Registrado em', 'Notas']}>
              {c.documents.map((d) => (
                <tr key={d.id}>
                  <td>{d.title}</td>
                  <td>{d.docType}</td>
                  <td>v{d.version}</td>
                  <td className="font-mono text-xs">{d.storedFileId}</td>
                  <td>{fmtDateTime(d.createdAt)}</td>
                  <td>{d.notes || '—'}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum documento registrado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Aditivos ───────────── */}
      {tab === 'amendments' ? (
        <Section
          title="Aditivos"
          actions={
            canAmend && amendAllowed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'amendment' })}>
                Novo aditivo
              </button>
            ) : null
          }
        >
          {c.amendments.length ? (
            <Table heads={['Número', 'Título', 'Tipo', 'Δ Valor', 'Novo término', 'Status', 'Ações']}>
              {c.amendments.map((a: Amendment) => (
                <tr key={a.id}>
                  <td className="font-mono text-xs">{a.number}</td>
                  <td>
                    {a.title}
                    <div className="text-xs text-ink-faint">{a.justification}</div>
                  </td>
                  <td>{a.amendmentType}</td>
                  <td>{a.valueDelta != null ? fmtMoney(a.valueDelta, c.currency) : '—'}</td>
                  <td>{fmtDate(a.newEndDate)}</td>
                  <td>
                    <StatusPill status={a.status} />
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {canAmend && a.status === 'DRAFT' ? (
                        <button
                          className="btn-primary px-2 py-1 text-xs"
                          type="button"
                          onClick={() =>
                            askConfirm({
                              title: 'Enviar aditivo para revisão',
                              message: `Enviar o aditivo ${a.number} para revisão?`,
                              confirmLabel: 'Enviar',
                              run: () => post(`/contracts/amendments/${a.id}/submit`),
                            })
                          }
                        >
                          Enviar
                        </button>
                      ) : null}
                      {canApproveAmend && a.status === 'IN_REVIEW' ? (
                        <>
                          <button
                            className="btn-primary px-2 py-1 text-xs"
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Aprovar aditivo',
                                message: `Aprovar o aditivo ${a.number}? O valor e/ou a data de término do contrato serão atualizados.`,
                                confirmLabel: 'Aprovar',
                                run: () => post(`/contracts/amendments/${a.id}/approve`),
                              })
                            }
                          >
                            Aprovar
                          </button>
                          <button
                            className="btn-danger px-2 py-1 text-xs"
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Rejeitar aditivo',
                                message: `Rejeitar o aditivo ${a.number}?`,
                                confirmLabel: 'Rejeitar',
                                danger: true,
                                reasonLabel: 'Motivo da rejeição',
                                reasonRequired: true,
                                run: (reason) => post(`/contracts/amendments/${a.id}/reject`, { reason }),
                              })
                            }
                          >
                            Rejeitar
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum aditivo registrado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Pagamentos e marcos ───────────── */}
      {tab === 'payments' ? (
        <div>
          <Section
            title="Cronograma de pagamentos (previsão)"
            actions={
              canUpdate && !closed ? (
                <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'schedule' })}>
                  Nova parcela prevista
                </button>
              ) : null
            }
          >
            <p className="mb-3 text-xs text-ink-faint">
              Previsões de planejamento. Não geram contas a pagar nem a receber.
            </p>
            {c.paymentSchedules.length ? (
              <Table heads={['#', 'Descrição', 'Vencimento', 'Direção', 'Valor', 'Status']}>
                {c.paymentSchedules.map((s) => (
                  <tr key={s.id}>
                    <td>{s.sequence}</td>
                    <td>{s.description || '—'}</td>
                    <td>{fmtDate(s.dueDate)}</td>
                    <td>{statusLabel(s.direction)}</td>
                    <td>{fmtMoney(s.amount, c.currency)}</td>
                    <td>
                      <StatusPill status={s.status} />
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Nenhuma parcela prevista.</InlineEmpty>
            )}
          </Section>

          <Section
            title="Marcos contratuais"
            actions={
              canUpdate && !closed ? (
                <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'milestone' })}>
                  Novo marco
                </button>
              ) : null
            }
          >
            {c.milestones.length ? (
              <Table heads={['Marco', 'Vencimento', 'Valor', 'Situação']}>
                {c.milestones.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td>{fmtDate(m.dueDate)}</td>
                    <td>{m.amount != null ? fmtMoney(m.amount, c.currency) : '—'}</td>
                    <td>{m.reached ? <span className="badge-active">Atingido</span> : <span className="badge-neutral">Pendente</span>}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Nenhum marco contratual.</InlineEmpty>
            )}
          </Section>
        </div>
      ) : null}

      {/* ───────────── Projetos ───────────── */}
      {tab === 'projects' ? (
        <Section
          title="Projetos vinculados"
          actions={
            canUpdate && !closed && hasPermission('projects.projects.read') ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'link' })}>
                Vincular projeto
              </button>
            ) : null
          }
        >
          {c.projectLinks.length ? (
            <Table heads={['Projeto', 'Nome', 'Tipo de vínculo', 'Status', '']}>
              {c.projectLinks.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono text-xs">
                    {hasPermission('projects.projects.read') ? (
                      <Link className="text-accent hover:underline" to={`/projects/${l.project.id}`}>
                        {l.project.number}
                      </Link>
                    ) : (
                      l.project.number
                    )}
                  </td>
                  <td>{l.project.name}</td>
                  <td>{l.linkType}</td>
                  <td>
                    <StatusPill status={l.project.status} />
                  </td>
                  <td className="text-right">
                    {canUpdate ? (
                      <button
                        className="btn-ghost px-2 py-1 text-xs text-danger"
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: 'Remover vínculo',
                            message: `Remover o vínculo com o projeto ${l.project.number}?`,
                            confirmLabel: 'Remover',
                            danger: true,
                            run: () => act.mutate({ path: `/contracts/${id}/projects/${l.id}`, method: 'DELETE' }),
                          })
                        }
                      >
                        Remover
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum projeto vinculado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── modals ───────────── */}
      <ConfirmModal
        open={!!confirm}
        title={confirm?.title || ''}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        reasonLabel={confirm?.reasonLabel}
        reasonRequired={confirm?.reasonRequired}
        pending={act.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={(reason) => confirm?.run(reason)}
      />

      <FormModal
        open={modal?.kind === 'party'}
        title="Adicionar parte"
        idPrefix="cp"
        submitLabel="Adicionar"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'partnerId', label: 'Parceiro', type: 'select', required: true, options: partnerOptions, full: true },
          { name: 'role', label: 'Papel', type: 'select', required: true, options: roleOptions(), defaultValue: 'CUSTOMER' },
          { name: 'isPrimary', label: 'Parte principal', type: 'checkbox' },
        ]}
        onSubmit={(v) =>
          post(`/contracts/${id}/parties`, { partnerId: v.partnerId, role: v.role, isPrimary: v.isPrimary === 'true' })
        }
      />

      <FormModal
        open={modal?.kind === 'obligation'}
        title="Nova obrigação"
        idPrefix="ob"
        submitLabel="Criar obrigação"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'description', label: 'Descrição', type: 'textarea', required: true },
          { name: 'responsiblePartyRole', label: 'Responsável', type: 'select', options: roleOptions() },
          { name: 'dueDate', label: 'Prazo', type: 'date' },
          { name: 'frequency', label: 'Frequência', maxLength: 40, placeholder: 'Ex.: mensal' },
          { name: 'acceptanceCriteria', label: 'Critério de aceite', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/contracts/${id}/obligations`, {
            description: v.description.trim(),
            responsiblePartyRole: optStr(v.responsiblePartyRole),
            dueDate: optStr(v.dueDate),
            frequency: optStr(v.frequency),
            acceptanceCriteria: optStr(v.acceptanceCriteria),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'fulfill'}
        title="Cumprir obrigação"
        idPrefix="of"
        submitLabel="Marcar como cumprida"
        pending={act.isPending}
        error={error}
        size="md"
        onClose={() => setModal(null)}
        fields={[{ name: 'evidenceNotes', label: 'Evidência / observações', type: 'textarea' }]}
        onSubmit={(v) => {
          if (modal?.kind !== 'fulfill') return;
          post(`/contracts/obligations/${modal.row.id}/fulfill`, { evidenceNotes: optStr(v.evidenceNotes) });
        }}
      />

      <FormModal
        open={modal?.kind === 'document'}
        title="Registrar documento"
        idPrefix="cd"
        submitLabel="Registrar"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          {
            name: 'storedFileId',
            label: 'ID do arquivo (StoredFile)',
            required: true,
            full: true,
            placeholder: '00000000-0000-0000-0000-000000000000',
            pattern: UUID_RE,
            patternMessage: 'ID do arquivo: informe um UUID válido.',
            hint: 'O arquivo deve já existir no armazenamento; aqui apenas o vinculamos ao contrato.',
          },
          { name: 'title', label: 'Título', required: true, maxLength: 255 },
          { name: 'docType', label: 'Tipo de documento', required: true, maxLength: 80, defaultValue: 'CONTRATO' },
          { name: 'version', label: 'Versão', type: 'number', min: 1, step: '1', hint: 'Em branco = próxima versão automática.' },
          { name: 'notes', label: 'Notas', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          const version = optNum(v.version);
          post(`/contracts/${id}/documents`, {
            storedFileId: v.storedFileId.trim(),
            title: v.title.trim(),
            docType: v.docType.trim(),
            version: version !== undefined ? Math.round(version) : undefined,
            notes: optStr(v.notes),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'amendment'}
        title="Novo aditivo"
        idPrefix="am"
        submitLabel="Criar aditivo"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'amendmentType', label: 'Tipo de aditivo', required: true, maxLength: 80, placeholder: 'Ex.: Valor, Prazo, Escopo' },
          { name: 'valueDelta', label: 'Variação de valor', type: 'number', hint: 'Pode ser negativa.' },
          { name: 'newEndDate', label: 'Novo término', type: 'date', hint: 'Substitui o término ao aprovar.' },
          { name: 'justification', label: 'Justificativa', type: 'textarea', required: true },
          { name: 'scopeChanges', label: 'Mudanças de escopo', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          const nd = optStr(v.newEndDate);
          if (nd && c.endDate && nd <= toDateInput(c.endDate)) {
            setError('O novo término deve ser posterior ao término atual do contrato.');
            return;
          }
          post(`/contracts/${id}/amendments`, {
            title: v.title.trim(),
            amendmentType: v.amendmentType.trim(),
            valueDelta: optNum(v.valueDelta),
            newEndDate: nd,
            justification: v.justification.trim(),
            scopeChanges: optStr(v.scopeChanges),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'schedule'}
        title="Nova parcela prevista"
        idPrefix="ps"
        submitLabel="Adicionar parcela"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'amount', label: 'Valor', type: 'number', required: true, min: 0.01 },
          {
            name: 'direction',
            label: 'Direção',
            type: 'select',
            required: true,
            defaultValue: c.contractType === 'SUPPLIER' || c.contractType === 'SUPPLY' ? 'PAYABLE' : 'RECEIVABLE',
            options: [
              { value: 'RECEIVABLE', label: 'A receber' },
              { value: 'PAYABLE', label: 'A pagar' },
            ],
          },
          { name: 'dueDate', label: 'Vencimento', type: 'date' },
          { name: 'description', label: 'Descrição', maxLength: 255 },
          { name: 'notes', label: 'Notas', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/contracts/${id}/payment-schedules`, {
            amount: optNum(v.amount),
            direction: v.direction,
            dueDate: optStr(v.dueDate),
            description: optStr(v.description),
            notes: optStr(v.notes),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'milestone'}
        title="Novo marco contratual"
        idPrefix="cm"
        submitLabel="Criar marco"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'name', label: 'Nome', required: true, maxLength: 255, full: true },
          { name: 'dueDate', label: 'Vencimento', type: 'date' },
          { name: 'amount', label: 'Valor', type: 'number', min: 0 },
        ]}
        onSubmit={(v) =>
          post(`/contracts/${id}/milestones`, {
            name: v.name.trim(),
            dueDate: optStr(v.dueDate),
            amount: optNum(v.amount),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'renew'}
        title="Renovar contrato"
        idPrefix="rn"
        size="md"
        submitLabel="Renovar contrato"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          {
            name: 'newEndDate',
            label: 'Novo término',
            type: 'date',
            required: true,
            hint: `Término atual: ${fmtDate(c.endDate)}. A nova data deve ser posterior.`,
          },
          { name: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          if (!c.endDate) {
            setError('O contrato não possui data de término para renovar.');
            return;
          }
          if (v.newEndDate <= toDateInput(c.endDate)) {
            setError('O novo término deve ser posterior ao término atual do contrato.');
            return;
          }
          setConfirm({
            title: 'Confirmar renovação',
            message: `Renovar o contrato ${c.number} até ${fmtDate(v.newEndDate)}?`,
            confirmLabel: 'Renovar',
            run: () => post(`/contracts/${id}/renew`, { newEndDate: v.newEndDate, notes: optStr(v.notes) }),
          });
          setModal(null);
        }}
      />

      <FormModal
        open={modal?.kind === 'link'}
        title="Vincular projeto"
        idPrefix="lk"
        size="md"
        submitLabel="Vincular"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'projectId', label: 'Projeto', type: 'select', required: true, options: projectOptions, full: true },
          { name: 'linkType', label: 'Tipo de vínculo', maxLength: 40, defaultValue: 'RELATED' },
          { name: 'notes', label: 'Notas', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/contracts/${id}/projects`, {
            projectId: v.projectId,
            linkType: optStr(v.linkType),
            notes: optStr(v.notes),
          })
        }
      />
    </div>
  );
}
