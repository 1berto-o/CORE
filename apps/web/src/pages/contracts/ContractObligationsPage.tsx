import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import {
  ConfirmModal,
  FormModal,
  Pagination,
  StatusPill,
  fmtDate,
  optStr,
  statusLabel,
} from '../../components/module-ui';
import {
  OBLIGATION_STATUSES,
  PARTY_ROLE_LABELS,
  type Contract,
  type Obligation,
  type Paginated,
} from './contract-types';

type Action = { kind: 'fulfill' | 'waive'; row: Obligation };

export function ContractObligationsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('contracts.obligations.manage');
  const [status, setStatus] = useState('');
  const [contractId, setContractId] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  const contractsQ = useQuery({
    queryKey: ['contracts-pick'],
    queryFn: () => api<Paginated<Contract>>('/contracts?pageSize=100'),
    enabled: hasPermission('contracts.contracts.read'),
  });
  const contracts = contractsQ.data?.data || [];
  const contractById = new Map(contracts.map((c) => [c.id, c]));

  const q = useQuery({
    queryKey: ['contract-obligations', { status, contractId, page }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (status) qs.set('status', status);
      if (contractId) qs.set('contractId', contractId);
      return api<Paginated<Obligation>>(`/contracts/obligations?${qs.toString()}`);
    },
  });

  const run = useMutation({
    mutationFn: (a: { id: string; verb: 'fulfill' | 'waive'; evidenceNotes?: string; reason?: string }) =>
      api(`/contracts/obligations/${a.id}/${a.verb}`, {
        method: 'POST',
        body: a.verb === 'fulfill' ? { evidenceNotes: a.evidenceNotes } : { reason: a.reason },
      }),
    onSuccess: async () => {
      setAction(null);
      setError(null);
      await qc.invalidateQueries({ queryKey: ['contract-obligations'] });
      await qc.invalidateQueries({ queryKey: ['contract'] });
      await qc.invalidateQueries({ queryKey: ['contracts-dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const today = new Date().toISOString().slice(0, 10);
  const rows = q.data?.data || [];
  const isOpen = (o: Obligation) => o.status === 'PENDING' || o.status === 'IN_PROGRESS' || o.status === 'OVERDUE';
  const isOverdue = (o: Obligation) =>
    o.status === 'OVERDUE' || (isOpen(o) && !!o.dueDate && o.dueDate.slice(0, 10) < today);
  const overdueCount = rows.filter(isOverdue).length;

  return (
    <div>
      <PageHeader
        eyebrow="Contratos"
        title="Obrigações contratuais"
        description="Todas as obrigações do contexto ativo. Obrigações vencidas aparecem em destaque."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="ob-f-status">
            Status
          </label>
          <Select
            id="ob-f-status"
            ariaLabel="Status"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos' },
              ...OBLIGATION_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
            ]}
          />
        </div>
        <div className="lg:col-span-2">
          <label className="label" htmlFor="ob-f-contract">
            Contrato
          </label>
          <Select
            id="ob-f-contract"
            ariaLabel="Contrato"
            value={contractId}
            loading={contractsQ.isLoading}
            onChange={(v) => {
              setContractId(v);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos' },
              ...contracts.map((c) => ({ value: c.id, label: `${c.number} — ${c.title}` })),
            ]}
          />
        </div>
        <div className="flex items-end">
          <KpiCard label="Atrasadas nesta página" value={overdueCount} emphasis={overdueCount > 0} />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhuma obrigação" hint="Ajuste os filtros ou cadastre obrigações no detalhe do contrato." />
      ) : null}
      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Contrato</th>
                  <th>Descrição</th>
                  <th>Responsável</th>
                  <th>Prazo</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const overdue = isOverdue(o);
                  const contract = contractById.get(o.contractId);
                  return (
                    <tr key={o.id} className={overdue ? 'bg-danger/10' : undefined} data-overdue={overdue ? 'true' : undefined}>
                      <td className="font-mono text-xs">
                        <Link className="text-accent hover:underline" to={`/contracts/${o.contractId}`}>
                          {contract?.number || o.contractId.slice(0, 8)}
                        </Link>
                      </td>
                      <td className={overdue ? 'font-medium' : ''}>{o.description}</td>
                      <td>{o.responsiblePartyRole ? PARTY_ROLE_LABELS[o.responsiblePartyRole] : '—'}</td>
                      <td className={overdue ? 'font-semibold text-danger' : ''}>{fmtDate(o.dueDate)}</td>
                      <td>
                        <StatusPill status={overdue && o.status !== 'OVERDUE' ? 'OVERDUE' : o.status} />
                      </td>
                      <td>
                        {canManage && isOpen(o) ? (
                          <div className="flex flex-wrap gap-1">
                            <button
                              className="btn-primary px-2 py-1 text-xs"
                              type="button"
                              onClick={() => {
                                setError(null);
                                setAction({ kind: 'fulfill', row: o });
                              }}
                            >
                              Cumprir
                            </button>
                            <button
                              className="btn-secondary px-2 py-1 text-xs"
                              type="button"
                              onClick={() => {
                                setError(null);
                                setAction({ kind: 'waive', row: o });
                              }}
                            >
                              Dispensar
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={action?.kind === 'fulfill'}
        title="Cumprir obrigação"
        idPrefix="of"
        size="md"
        submitLabel="Marcar como cumprida"
        pending={run.isPending}
        error={error}
        onClose={() => setAction(null)}
        fields={[{ name: 'evidenceNotes', label: 'Evidência / observações', type: 'textarea' }]}
        onSubmit={(v) => action && run.mutate({ id: action.row.id, verb: 'fulfill', evidenceNotes: optStr(v.evidenceNotes) })}
      />

      <ConfirmModal
        open={action?.kind === 'waive'}
        title="Dispensar obrigação"
        message={action ? `Dispensar a obrigação "${action.row.description}"? Esta ação é definitiva.` : ''}
        confirmLabel="Dispensar"
        reasonLabel="Motivo"
        reasonRequired
        pending={run.isPending}
        error={error}
        onClose={() => setAction(null)}
        onConfirm={(reason) => action && run.mutate({ id: action.row.id, verb: 'waive', reason })}
      />
    </div>
  );
}
