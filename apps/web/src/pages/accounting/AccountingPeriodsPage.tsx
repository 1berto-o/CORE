import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { fmtDate, fmtDateTime, fmtMoney, StatusPill } from '../../components/module-ui';
import {
  AccountingFiscalYearItem,
  AccountingPeriodItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

export function AccountingPeriodsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useAccountingCompany();

  const [showNewFy, setShowNewFy] = useState(false);
  const [fyForm, setFyForm] = useState({
    code: 'FY-2027',
    name: 'Exercício 2027',
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    generateMonthlyPeriods: true,
  });

  const [reopenTarget, setReopenTarget] = useState<AccountingPeriodItem | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  const [closeFyTarget, setCloseFyTarget] = useState<AccountingFiscalYearItem | null>(null);
  const [closeFyNotes, setCloseFyNotes] = useState('');

  const fyQ = useQuery({
    queryKey: ['accounting-fiscal-years', companyId],
    queryFn: () =>
      api<AccountingFiscalYearItem[]>(
        `/accounting/fiscal-years${companyId ? `?companyId=${companyId}` : ''}`,
      ),
    enabled: Boolean(companyId),
  });

  const createFyMut = useMutation({
    mutationFn: () =>
      api('/accounting/fiscal-years', {
        method: 'POST',
        body: { companyId: companyId || undefined, ...fyForm },
      }),
    onSuccess: () => {
      setShowNewFy(false);
      qc.invalidateQueries({ queryKey: ['accounting-fiscal-years'] });
      qc.invalidateQueries({ queryKey: ['accounting-periods-select'] });
    },
  });

  const closePeriodMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/accounting/periods/${id}/close`, { method: 'POST', body: { reason } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-fiscal-years'] }),
  });

  const reopenPeriodMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/accounting/periods/${id}/reopen`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      setReopenTarget(null);
      setReopenReason('');
      qc.invalidateQueries({ queryKey: ['accounting-fiscal-years'] });
    },
  });

  const closeFyMut = useMutation({
    mutationFn: (id: string) =>
      api(`/accounting/fiscal-years/${id}/close`, {
        method: 'POST',
        body: { notes: closeFyNotes || undefined },
      }),
    onSuccess: () => {
      setCloseFyTarget(null);
      setCloseFyNotes('');
      qc.invalidateQueries({ queryKey: ['accounting-fiscal-years'] });
    },
  });

  const canManagePeriods = hasPermission('accounting.periods.manage');
  const canClose = hasPermission('accounting.closing.execute');
  const canReopen = hasPermission('accounting.closing.reopen');

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Exercícios Fiscais, Períodos & Encerramento"
        description="Controle de abertura, fechamento mensal, reabertura auditada e apuração anual de resultado (ARE)."
        actions={
          <>
            <CompanySelector companies={companies} companyId={companyId} onChange={setCompanyId} />
            {canManagePeriods ? (
              <button type="button" className="btn-primary" onClick={() => setShowNewFy(true)}>
                Novo Exercício Fiscal
              </button>
            ) : null}
          </>
        }
      />

      <ErrorBanner message={fyQ.isError ? queryErrorMessage(fyQ.error) : null} />
      <ErrorBanner message={closePeriodMut.isError ? queryErrorMessage(closePeriodMut.error) : null} />

      {fyQ.isLoading ? <LoadingBlock /> : null}
      {!fyQ.isLoading && (fyQ.data || []).length === 0 ? (
        <EmptyState title="Nenhum exercício fiscal cadastrado" />
      ) : null}

      <div className="space-y-6">
        {(fyQ.data || []).map((fy) => (
          <div key={fy.id} className="card-panel p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-ink">
                    {fy.code} — {fy.name}
                  </h2>
                  <StatusPill status={fy.status} />
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Vigência: {fmtDate(fy.startDate)} a {fmtDate(fy.endDate)}
                </p>
              </div>
              {canClose && fy.status === 'OPEN' ? (
                <button
                  type="button"
                  className="btn-primary text-xs"
                  onClick={() => setCloseFyTarget(fy)}
                >
                  Encerrar Exercício (ARE)
                </button>
              ) : null}
            </div>

            {fy.closing ? (
              <div className="mb-4 rounded-lg border border-accent/30 bg-accent/10 p-3 text-xs">
                <div className="font-semibold text-ink">
                  Exercício encerrado em {fmtDateTime(fy.closing.executedAt)}
                </div>
                <div className="mt-1 flex flex-wrap gap-4 text-ink-muted">
                  <span>Receitas: {fmtMoney(fy.closing.totalRevenue)}</span>
                  <span>Deduções: {fmtMoney(fy.closing.totalDeduction)}</span>
                  <span>Custos: {fmtMoney(fy.closing.totalCost)}</span>
                  <span>Despesas: {fmtMoney(fy.closing.totalExpense)}</span>
                  <span className="font-semibold text-ink">
                    Resultado Líquido: {fmtMoney(fy.closing.netResult)}
                  </span>
                  <Link
                    to={`/accounting/entries/${fy.closing.closingEntryId}`}
                    className="text-accent hover:underline"
                  >
                    Ver Lançamento de Encerramento
                  </Link>
                </div>
              </div>
            ) : null}

            <div className="table-shell overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                    <th className="px-4 py-2">#</th>
                    <th className="px-4 py-2">Código</th>
                    <th className="px-4 py-2">Período</th>
                    <th className="px-4 py-2">Início</th>
                    <th className="px-4 py-2">Término</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Último Evento</th>
                    <th className="px-4 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {fy.periods.map((p) => {
                    const lastHist = p.history?.[0];
                    return (
                      <tr key={p.id} className="border-b border-line/60">
                        <td className="px-4 py-2 text-xs text-ink-faint">{p.periodNumber}</td>
                        <td className="px-4 py-2 font-mono text-xs">{p.code}</td>
                        <td className="px-4 py-2 text-xs font-medium">{p.name}</td>
                        <td className="px-4 py-2 text-xs">{fmtDate(p.startDate)}</td>
                        <td className="px-4 py-2 text-xs">{fmtDate(p.endDate)}</td>
                        <td className="px-4 py-2">
                          <StatusPill status={p.status} />
                        </td>
                        <td className="px-4 py-2 text-xs text-ink-muted">
                          {lastHist
                            ? `${lastHist.action} (${fmtDateTime(lastHist.createdAt)})${lastHist.reason ? ` — ${lastHist.reason}` : ''}`
                            : '—'}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {p.status === 'OPEN' && canClose ? (
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-xs"
                              disabled={closePeriodMut.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Fechar o período ${p.code}? Lançamentos serão bloqueados após o fechamento.`,
                                  )
                                ) {
                                  closePeriodMut.mutate({
                                    id: p.id,
                                    reason: 'Fechamento mensal aprovado',
                                  });
                                }
                              }}
                            >
                              Fechar Período
                            </button>
                          ) : null}
                          {p.status === 'CLOSED' && fy.status === 'OPEN' && canReopen ? (
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-xs"
                              onClick={() => setReopenTarget(p)}
                            >
                              Reabrir
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <Modal open={showNewFy} onClose={() => setShowNewFy(false)} title="Novo Exercício Fiscal">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createFyMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={createFyMut.isError ? queryErrorMessage(createFyMut.error) : null} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Código</label>
              <input
                className="input"
                required
                value={fyForm.code}
                onChange={(e) => setFyForm((f) => ({ ...f, code: e.target.value }))}
              />
            </div>
            <div>
              <label className="label">Nome</label>
              <input
                className="input"
                required
                value={fyForm.name}
                onChange={(e) => setFyForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Data Inicial</label>
              <input
                type="date"
                className="input"
                required
                value={fyForm.startDate}
                onChange={(e) => setFyForm((f) => ({ ...f, startDate: e.target.value }))}
              />
            </div>
            <div>
              <label className="label">Data Final</label>
              <input
                type="date"
                className="input"
                required
                value={fyForm.endDate}
                onChange={(e) => setFyForm((f) => ({ ...f, endDate: e.target.value }))}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={fyForm.generateMonthlyPeriods}
              onChange={(e) => setFyForm((f) => ({ ...f, generateMonthlyPeriods: e.target.checked }))}
            />
            Gerar períodos mensais automaticamente
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowNewFy(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={createFyMut.isPending}>
              {createFyMut.isPending ? 'Criando...' : 'Criar Exercício'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title={`Reabrir Período ${reopenTarget?.code || ''}`}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (reopenTarget) reopenPeriodMut.mutate({ id: reopenTarget.id, reason: reopenReason });
          }}
          className="space-y-3"
        >
          <ErrorBanner message={reopenPeriodMut.isError ? queryErrorMessage(reopenPeriodMut.error) : null} />
          <p className="text-xs text-ink-muted">
            A reabertura é registrada na trilha de auditoria e no histórico do período. Informe uma justificativa objetiva.
          </p>
          <div>
            <label className="label">Justificativa Obrigatória</label>
            <textarea
              className="input min-h-[80px]"
              required
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Ex.: Ajuste contábil de conciliação autorizado pela controladoria"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setReopenTarget(null)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={reopenPeriodMut.isPending}>
              {reopenPeriodMut.isPending ? 'Reabrindo...' : 'Confirmar Reabertura'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(closeFyTarget)}
        onClose={() => setCloseFyTarget(null)}
        title={`Encerrar Exercício ${closeFyTarget?.code || ''}`}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (closeFyTarget) closeFyMut.mutate(closeFyTarget.id);
          }}
          className="space-y-3"
        >
          <ErrorBanner message={closeFyMut.isError ? queryErrorMessage(closeFyMut.error) : null} />
          <p className="text-xs text-ink-muted">
            Este processo verifica se todos os períodos estão fechados, zera as contas de receitas, deduções, custos e despesas via ARE, transfere o lucro ou prejuízo para Lucros/Prejuízos Acumulados no Patrimônio Líquido e trava o exercício.
          </p>
          <div>
            <label className="label">Observações do Encerramento</label>
            <textarea
              className="input min-h-[70px]"
              value={closeFyNotes}
              onChange={(e) => setCloseFyNotes(e.target.value)}
              placeholder="Opcional"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCloseFyTarget(null)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={closeFyMut.isPending}>
              {closeFyMut.isPending ? 'Encerrando...' : 'Executar Encerramento Anual'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
