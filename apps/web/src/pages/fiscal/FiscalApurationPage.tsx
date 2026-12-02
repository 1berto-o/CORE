import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtMoney, Section } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  fiscalStatusBadgeClass,
  TAX_TYPE_LABELS,
  useFiscalCompany,
} from './fiscal-types';

interface PeriodRow {
  id: string;
  code: string;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  _count: { documents: number; apurations: number; divergences: number };
}

interface ApurationRow {
  id: string;
  periodId: string;
  version: number;
  status: string;
  documentCount: number;
  totalOutbound: string;
  totalInbound: string;
  totalDebits: string;
  totalCredits: string;
  totalNetPayable: string;
  executedAt: string;
  period: { id: string; code: string; status: string };
  lines: Array<{
    id: string;
    taxType: string;
    taxableBase: string;
    debitAmount: string;
    creditAmount: string;
    adjustmentsDebit: string;
    adjustmentsCredit: string;
    netPayableAmount: string;
    carriedCreditAmount: string;
  }>;
  adjustments: Array<{
    id: string;
    taxType: string;
    kind: string;
    amount: string;
    reason: string;
    createdAt: string;
  }>;
  obligations: Array<{
    id: string;
    number: string;
    taxType: string;
    dueDate: string;
    amount: string;
    status: string;
    payableId?: string | null;
  }>;
}

interface AccessoryReportRow {
  id: string;
  obligationType: string;
  layoutVersion: string;
  readiness: string;
  issuesCount: number;
  issuesJson: string[];
  previewText?: string | null;
  generatedAt: string;
  period: { code: string };
}

export function FiscalApurationPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useFiscalCompany();
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [newPeriodOpen, setNewPeriodOpen] = useState(false);
  const [newPeriodForm, setNewPeriodForm] = useState({ year: '2027', month: '1' });

  const [periodModal, setPeriodModal] = useState<{ mode: 'close' | 'reopen'; period: PeriodRow } | null>(null);
  const [periodReason, setPeriodReason] = useState('');

  const [adjTarget, setAdjTarget] = useState<ApurationRow | null>(null);
  const [adjForm, setAdjForm] = useState({
    taxType: 'ICMS',
    kind: 'CREDIT_ADJUST',
    amount: '100.00',
    reason: '',
    legalBasis: '',
  });

  const [oblTarget, setOblTarget] = useState<ApurationRow | null>(null);
  const [oblForm, setOblForm] = useState({
    taxType: 'ICMS',
    dueDate: '2026-12-20',
    revenueCode: '046-2',
    createFinancePayable: true,
  });

  const [previewReport, setPreviewReport] = useState<AccessoryReportRow | null>(null);

  const periodsQ = useQuery({
    queryKey: ['fiscal-periods', companyId],
    queryFn: () => api<PeriodRow[]>(`/fiscal/periods?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const apurationsQ = useQuery({
    queryKey: ['fiscal-apurations', companyId, selectedPeriodId],
    queryFn: () =>
      api<ApurationRow[]>(
        `/fiscal/apurations?companyId=${companyId}${selectedPeriodId ? `&periodId=${selectedPeriodId}` : ''}`,
      ),
    enabled: Boolean(companyId),
  });

  const reportsQ = useQuery({
    queryKey: ['fiscal-accessory-reports', companyId, selectedPeriodId],
    queryFn: () =>
      api<AccessoryReportRow[]>(
        `/fiscal/accessory-reports?companyId=${companyId}${selectedPeriodId ? `&periodId=${selectedPeriodId}` : ''}`,
      ),
    enabled: Boolean(companyId) && hasPermission('fiscal.obligations.read'),
  });

  const createPeriodMut = useMutation({
    mutationFn: () =>
      api('/fiscal/periods', {
        method: 'POST',
        body: {
          companyId,
          year: Number(newPeriodForm.year),
          month: Number(newPeriodForm.month),
        },
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Período fiscal aberto com sucesso.');
      setNewPeriodOpen(false);
      void qc.invalidateQueries({ queryKey: ['fiscal-periods'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const periodTransitionMut = useMutation({
    mutationFn: () => {
      if (!periodModal) throw new Error('Período não selecionado');
      return api(`/fiscal/periods/${periodModal.period.id}/${periodModal.mode}`, {
        method: 'POST',
        body: { reason: periodReason },
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg(periodModal?.mode === 'close' ? 'Período fiscal fechado.' : 'Período fiscal reaberto.');
      setPeriodModal(null);
      setPeriodReason('');
      void qc.invalidateQueries({ queryKey: ['fiscal-periods'] });
      void qc.invalidateQueries({ queryKey: ['fiscal-apurations'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const runApurMut = useMutation({
    mutationFn: (periodId: string) =>
      api('/fiscal/apurations/run', {
        method: 'POST',
        body: { companyId, periodId },
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Apuração fiscal consolidada com sucesso.');
      void qc.invalidateQueries({ queryKey: ['fiscal-apurations'] });
      void qc.invalidateQueries({ queryKey: ['fiscal-periods'] });
      void qc.invalidateQueries({ queryKey: ['fiscal-dashboard'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const adjMut = useMutation({
    mutationFn: () => {
      if (!adjTarget) throw new Error('Apuração não selecionada');
      return api(`/fiscal/apurations/${adjTarget.id}/adjustments`, {
        method: 'POST',
        body: adjForm,
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Ajuste fiscal registrado e saldos recalculados.');
      setAdjTarget(null);
      void qc.invalidateQueries({ queryKey: ['fiscal-apurations'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const oblMut = useMutation({
    mutationFn: () => {
      if (!oblTarget) throw new Error('Apuração não selecionada');
      return api(`/fiscal/apurations/${oblTarget.id}/obligations`, {
        method: 'POST',
        body: oblForm,
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Obrigação tributária gerada e integrada ao Contas a Pagar (sem duplicidade).');
      setOblTarget(null);
      void qc.invalidateQueries({ queryKey: ['fiscal-apurations'] });
      void qc.invalidateQueries({ queryKey: ['fiscal-dashboard'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const genReportMut = useMutation({
    mutationFn: (obligationType: string) => {
      const pId = selectedPeriodId || periodsQ.data?.[0]?.id;
      if (!pId) throw new Error('Selecione um período fiscal primeiro.');
      return api<AccessoryReportRow>('/fiscal/accessory-reports/generate', {
        method: 'POST',
        body: { companyId, periodId: pId, obligationType },
      });
    },
    onSuccess: (r) => {
      setErrMsg(null);
      setMsg(`Pré-validação preparatória ${r.obligationType} concluída (${r.issuesCount} pendência(s)).`);
      void qc.invalidateQueries({ queryKey: ['fiscal-accessory-reports'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const periods = periodsQ.data || [];
  const activePeriodId = selectedPeriodId || periods[0]?.id || '';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Apuração, Períodos & Conformidade"
        title="Apuração Fiscal & Obrigações"
        description="Períodos fiscais com fechamento/reabertura auditada, apuração por tributo, ajustes manuais, guias a pagar no Financeiro e pré-validação SPED/EFD/ECD/ECF."
        actions={
          <div className="flex flex-wrap gap-2">
            <FiscalCompanySelect companies={companies} companyId={companyId} onChange={setCompanyId} />
            {hasPermission('fiscal.periods.manage') ? (
              <button type="button" className="btn-secondary text-xs" onClick={() => setNewPeriodOpen(true)}>
                Abrir Novo Período
              </button>
            ) : null}
            {activePeriodId && hasPermission('fiscal.apuration.run') ? (
              <button
                type="button"
                className="btn-primary text-xs"
                disabled={runApurMut.isPending}
                onClick={() => runApurMut.mutate(activePeriodId)}
              >
                {runApurMut.isPending ? 'Apurando...' : 'Executar Apuração do Período'}
              </button>
            ) : null}
          </div>
        }
      />

      {errMsg ? <ErrorBanner message={errMsg} /> : null}
      {msg ? (
        <div className="rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-sm text-ink">
          {msg}
        </div>
      ) : null}

      {/* Periods Table */}
      <Section title="Períodos Fiscais">
        {periodsQ.isLoading ? (
          <LoadingBlock />
        ) : periods.length === 0 ? (
          <EmptyState title="Nenhum período fiscal cadastrado" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Competência</th>
                  <th>Início — Fim</th>
                  <th>Docs</th>
                  <th>Apurações</th>
                  <th>Divergências</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <tr
                    key={p.id}
                    className={activePeriodId === p.id ? 'bg-accent/5' : undefined}
                  >
                    <td>
                      <button
                        type="button"
                        className="font-mono text-xs font-semibold text-accent-strong hover:underline"
                        onClick={() => setSelectedPeriodId(p.id)}
                      >
                        {p.code}
                      </button>
                    </td>
                    <td className="text-xs">
                      {fmtDate(p.startDate)} — {fmtDate(p.endDate)}
                    </td>
                    <td className="tabular-nums">{p._count.documents}</td>
                    <td className="tabular-nums">{p._count.apurations}</td>
                    <td className="tabular-nums">{p._count.divergences}</td>
                    <td>
                      <span className={fiscalStatusBadgeClass(p.status)}>
                        {p.status === 'OPEN' ? 'Aberto' : 'Fechado'}
                      </span>
                    </td>
                    <td className="space-x-2 text-right whitespace-nowrap">
                      {p.status === 'OPEN' && hasPermission('fiscal.apuration.run') ? (
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-xs"
                          onClick={() => runApurMut.mutate(p.id)}
                        >
                          Apurar
                        </button>
                      ) : null}
                      {p.status === 'OPEN' && hasPermission('fiscal.periods.close') ? (
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => setPeriodModal({ mode: 'close', period: p })}
                        >
                          Fechar
                        </button>
                      ) : null}
                      {p.status === 'CLOSED' && hasPermission('fiscal.periods.reopen') ? (
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => setPeriodModal({ mode: 'reopen', period: p })}
                        >
                          Reabrir
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Apurations */}
      <Section title="Apurações Consolidadas">
        {apurationsQ.isLoading ? (
          <LoadingBlock />
        ) : (apurationsQ.data || []).length === 0 ? (
          <EmptyState
            title="Nenhuma apuração executada"
            hint="Clique em 'Executar Apuração do Período' acima para consolidar débitos, créditos e obrigações."
          />
        ) : (
          <div className="space-y-4">
            {(apurationsQ.data || []).map((ap) => (
              <div key={ap.id} className="card-panel p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-ink">
                        Competência {ap.period.code} • Versão {ap.version}
                      </h3>
                      <span className={fiscalStatusBadgeClass(ap.status)}>{ap.status}</span>
                    </div>
                    <p className="text-xs text-ink-muted">
                      {ap.documentCount} documento(s) • Débitos {fmtMoney(ap.totalDebits)} • Créditos {fmtMoney(ap.totalCredits)} • A Recolher{' '}
                      <strong>{fmtMoney(ap.totalNetPayable)}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ap.period.status === 'OPEN' && hasPermission('fiscal.apuration.adjust') ? (
                      <button type="button" className="btn-secondary text-xs" onClick={() => setAdjTarget(ap)}>
                        Lançar Ajuste
                      </button>
                    ) : null}
                    {hasPermission('fiscal.obligations.manage') && ap.lines.some((l) => Number(l.netPayableAmount) > 0) ? (
                      <button
                        type="button"
                        className="btn-primary text-xs"
                        onClick={() => {
                          const firstPayable = ap.lines.find((l) => Number(l.netPayableAmount) > 0);
                          setOblForm((f) => ({ ...f, taxType: firstPayable?.taxType || 'ICMS' }));
                          setOblTarget(ap);
                        }}
                      >
                        Gerar Guia (Financeiro AP)
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tributo</th>
                        <th className="text-right">Base Calc.</th>
                        <th className="text-right">Débitos</th>
                        <th className="text-right">Créditos</th>
                        <th className="text-right">Aj. Débito</th>
                        <th className="text-right">Aj. Crédito</th>
                        <th className="text-right">A Recolher</th>
                        <th className="text-right">Saldo Credor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ap.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="font-medium">{TAX_TYPE_LABELS[l.taxType] || l.taxType}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.taxableBase)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.debitAmount)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.creditAmount)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.adjustmentsDebit)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.adjustmentsCredit)}</td>
                          <td className="text-right font-semibold tabular-nums">{fmtMoney(l.netPayableAmount)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(l.carriedCreditAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {ap.obligations.length > 0 ? (
                  <div className="rounded-lg border border-line bg-canvas-overlay/30 p-3 text-xs">
                    <div className="mb-1 font-semibold text-ink">Obrigações a Recolher Geradas</div>
                    {ap.obligations.map((ob) => (
                      <div key={ob.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                        <span>
                          <strong className="font-mono">{ob.number}</strong> • {ob.taxType} • Venc. {fmtDate(ob.dueDate)}
                        </span>
                        <span>
                          {fmtMoney(ob.amount)} • {ob.payableId ? 'Integrada ao Contas a Pagar' : ob.status}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Accessory Reports Preparation (SPED / EFD / ECD / ECF) */}
      <Section
        title="Obrigações Acessórias (Pré-validação Preparatória)"
        actions={
          hasPermission('fiscal.obligations.manage') ? (
            <div className="flex flex-wrap gap-1.5">
              {(['SPED_FISCAL', 'EFD_CONTRIBUICOES', 'ECD', 'ECF'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  disabled={genReportMut.isPending}
                  onClick={() => genReportMut.mutate(t)}
                >
                  Pré-validar {t}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        <div className="mb-3 rounded-lg border border-warn/40 bg-warn/10 px-4 py-2 text-xs text-ink">
          Escopo preparatório: verifica completude cadastral (IE, IBGE, NCM), apuração e divergências para SPED Fiscal, EFD-Contribuições, ECD e ECF. Não substitui PVA oficial nem realiza transmissão à RFB/SEFAZ.
        </div>

        {(reportsQ.data || []).length === 0 ? (
          <EmptyState title="Nenhuma pré-validação gerada ainda" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Obrigação</th>
                  <th>Competência</th>
                  <th>Layout Preparatório</th>
                  <th>Prontidão</th>
                  <th>Pendências</th>
                  <th>Gerado em</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(reportsQ.data || []).map((rep) => (
                  <tr key={rep.id}>
                    <td className="font-semibold">{rep.obligationType}</td>
                    <td className="font-mono text-xs">{rep.period.code}</td>
                    <td className="font-mono text-xs">{rep.layoutVersion}</td>
                    <td>
                      <span className={fiscalStatusBadgeClass(rep.readiness)}>{rep.readiness}</span>
                    </td>
                    <td className="tabular-nums">{rep.issuesCount}</td>
                    <td className="text-xs">{fmtDate(rep.generatedAt)}</td>
                    <td className="text-right">
                      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setPreviewReport(rep)}>
                        Inspecionar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Modals */}
      {newPeriodOpen ? (
        <Modal open title="Abrir Período Fiscal" onClose={() => setNewPeriodOpen(false)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Ano</label>
              <input className="input" value={newPeriodForm.year} onChange={(e) => setNewPeriodForm({ ...newPeriodForm, year: e.target.value })} />
            </div>
            <div>
              <label className="label">Mês (1–12)</label>
              <input className="input" value={newPeriodForm.month} onChange={(e) => setNewPeriodForm({ ...newPeriodForm, month: e.target.value })} />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setNewPeriodOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" disabled={createPeriodMut.isPending} onClick={() => createPeriodMut.mutate()}>
              Criar Período
            </button>
          </div>
        </Modal>
      ) : null}

      {periodModal ? (
        <Modal
          open
          title={`${periodModal.mode === 'close' ? 'Fechar' : 'Reabrir'} Período ${periodModal.period.code}`}
          onClose={() => setPeriodModal(null)}
        >
          <div className="space-y-3">
            <label className="label">Justificativa Obrigatória (Auditável)</label>
            <textarea className="input" rows={3} value={periodReason} onChange={(e) => setPeriodReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPeriodModal(null)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary" disabled={!periodReason.trim()} onClick={() => periodTransitionMut.mutate()}>
                Confirmar
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {adjTarget ? (
        <Modal open title={`Ajuste Fiscal — Competência ${adjTarget.period.code}`} onClose={() => setAdjTarget(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Tributo</label>
              <Select
                ariaLabel="Tributo"
                value={adjForm.taxType}
                onChange={(val) => setAdjForm({ ...adjForm, taxType: val })}
                options={Object.entries(TAX_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </div>
            <div>
              <label className="label">Tipo de Ajuste</label>
              <Select
                ariaLabel="Tipo de Ajuste"
                value={adjForm.kind}
                onChange={(val) => setAdjForm({ ...adjForm, kind: val })}
                options={[
                  { value: 'CREDIT_ADJUST', label: 'Ajuste a Crédito' },
                  { value: 'DEBIT_ADJUST', label: 'Ajuste a Débito' },
                  { value: 'CARRYOVER', label: 'Saldo Credor Transportado' },
                  { value: 'REVERSAL', label: 'Estorno' },
                ]}
              />
            </div>
            <div>
              <label className="label">Valor (R$)</label>
              <input className="input" value={adjForm.amount} onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })} />
            </div>
            <div>
              <label className="label">Base Legal (opcional)</label>
              <input className="input" value={adjForm.legalBasis} onChange={(e) => setAdjForm({ ...adjForm, legalBasis: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Motivo / Justificativa</label>
              <input className="input" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setAdjTarget(null)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" disabled={!adjForm.reason.trim()} onClick={() => adjMut.mutate()}>
              Registrar Ajuste
            </button>
          </div>
        </Modal>
      ) : null}

      {oblTarget ? (
        <Modal open title={`Gerar Guia a Pagar — ${oblTarget.period.code}`} onClose={() => setOblTarget(null)}>
          <div className="space-y-3">
            <div>
              <label className="label">Tributo com Saldo Devedor</label>
              <Select
                ariaLabel="Tributo com Saldo Devedor"
                value={oblForm.taxType}
                onChange={(val) => setOblForm({ ...oblForm, taxType: val })}
                options={oblTarget.lines
                  .filter((l) => Number(l.netPayableAmount) > 0)
                  .map((l) => ({ value: l.taxType, label: `${l.taxType} — ${fmtMoney(l.netPayableAmount)}` }))}
              />
            </div>
            <div>
              <label className="label">Data de Vencimento</label>
              <input type="date" className="input" value={oblForm.dueDate} onChange={(e) => setOblForm({ ...oblForm, dueDate: e.target.value })} />
            </div>
            <div>
              <label className="label">Código Receita / Guia (DARF/GNRE/DARE)</label>
              <input className="input" value={oblForm.revenueCode} onChange={(e) => setOblForm({ ...oblForm, revenueCode: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={oblForm.createFinancePayable}
                onChange={(e) => setOblForm({ ...oblForm, createFinancePayable: e.target.checked })}
              />
              Integrar automaticamente ao Contas a Pagar (Financeiro) de forma idempotente
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setOblTarget(null)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary" disabled={oblMut.isPending} onClick={() => oblMut.mutate()}>
                Gerar Obrigação
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {previewReport ? (
        <Modal open title={`Pré-validação ${previewReport.obligationType} — ${previewReport.period.code}`} onClose={() => setPreviewReport(null)}>
          <div className="space-y-3 text-xs">
            <div>
              <strong>Pendências ({previewReport.issuesCount}):</strong>
              {previewReport.issuesJson.length === 0 ? (
                <p className="mt-1 text-success">Nenhuma inconsistência cadastral ou de apuração encontrada.</p>
              ) : (
                <ul className="mt-1 list-disc space-y-1 pl-4 text-warn">
                  {previewReport.issuesJson.map((iss, i) => (
                    <li key={i}>{iss}</li>
                  ))}
                </ul>
              )}
            </div>
            {previewReport.previewText ? (
              <pre className="max-h-60 overflow-auto rounded-lg border border-line bg-canvas p-3 font-mono text-[11px] text-ink-muted">
                {previewReport.previewText}
              </pre>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
