import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { fmtDate, fmtMoney } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  fiscalStatusBadgeClass,
  OPERATION_TYPE_LABELS,
  REFORM_MODE_LABELS,
  REGIME_LABELS,
  TAX_TYPE_LABELS,
  useFiscalCompany,
} from './fiscal-types';

interface TaxRuleVersionRow {
  id: string;
  version: number;
  status: string;
  validFrom: string;
  validTo?: string | null;
  taxRegime?: string | null;
  operationType?: string | null;
  scope?: string | null;
  originUf?: string | null;
  destUf?: string | null;
  ncmPrefix?: string | null;
  cfopCode?: string | null;
  cstOrCsosn?: string | null;
  baseReductionPercent: string;
  ratePercent: string;
  creditRatePercent?: string | null;
  stMvaPercent?: string | null;
  stRatePercent?: string | null;
  isExempt: boolean;
  generatesCredit: boolean;
  priority: number;
  legalBasis: string;
  ruleOrigin: string;
  changeReason?: string | null;
}

interface TaxRuleRow {
  id: string;
  code: string;
  name: string;
  taxType: string;
  currentVersion: number;
  status: string;
  versions: TaxRuleVersionRow[];
}

interface CalcResult {
  scope: string;
  referenceDate: string;
  originUf: string;
  destUf: string;
  taxRegime: string;
  taxReformMode: string;
  totalGrossAmount: string;
  totalNetAmount: string;
  totalTaxes: string;
  totalCredit: string;
  totalsByTax: Record<string, string>;
  items: Array<{
    lineNumber: number;
    grossTotal: string;
    netTotal: string;
    totalTaxes: string;
    taxes: Array<{
      taxType: string;
      ruleCodeSnapshot: string;
      ruleVersionNumber: number;
      legalBasis: string;
      taxableBase: string;
      ratePercent: string;
      taxAmount: string;
      creditAmount: string;
      stAmount: string;
      isExempt: boolean;
    }>;
  }>;
}

export function FiscalRulesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useFiscalCompany();
  const [taxFilter, setTaxFilter] = useState('');
  const [search, setSearch] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Create rule / new version modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [versionTarget, setVersionTarget] = useState<TaxRuleRow | null>(null);
  const [historyTarget, setHistoryTarget] = useState<TaxRuleRow | null>(null);

  const [ruleForm, setRuleForm] = useState({
    code: '',
    name: '',
    taxType: 'ICMS',
    validFrom: '2026-01-01',
    validTo: '',
    taxRegime: 'LUCRO_REAL',
    operationType: '',
    scope: 'INTERNAL',
    originUf: 'SP',
    destUf: 'SP',
    ncmPrefix: '',
    cfopCode: '',
    cstOrCsosn: '00',
    baseReductionPercent: '0',
    ratePercent: '18',
    creditRatePercent: '18',
    stMvaPercent: '',
    stRatePercent: '',
    isExempt: false,
    generatesCredit: true,
    priority: '100',
    legalBasis: '',
    ruleOrigin: 'LEGISLACAO_ESTADUAL',
    changeReason: '',
  });

  // Tax Simulator state
  const [simForm, setSimForm] = useState({
    operationType: 'SALE',
    originUf: 'SP',
    destUf: 'SP',
    taxRegime: 'LUCRO_REAL',
    taxReformMode: 'TRANSITION_COEXISTENCE',
    referenceDate: '2026-12-02',
    itemCode: 'SKU-001',
    itemName: 'Notebook Corporativo',
    itemType: 'PRODUCT' as 'PRODUCT' | 'SERVICE',
    ncm: '84713019',
    cfop: '5102',
    quantity: '2',
    unitPrice: '1500.00',
  });
  const [simResult, setSimResult] = useState<CalcResult | null>(null);

  const rulesQ = useQuery({
    queryKey: ['fiscal-rules', companyId, taxFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (companyId) qs.set('companyId', companyId);
      if (taxFilter) qs.set('taxType', taxFilter);
      if (search.trim()) qs.set('search', search.trim());
      return api<TaxRuleRow[]>(`/fiscal/rules?${qs.toString()}`);
    },
    enabled: Boolean(companyId),
  });

  const saveRuleMut = useMutation({
    mutationFn: () => {
      const basePayload = {
        validFrom: ruleForm.validFrom,
        validTo: ruleForm.validTo || undefined,
        taxRegime: ruleForm.taxRegime || undefined,
        operationType: ruleForm.operationType || undefined,
        scope: ruleForm.scope || undefined,
        originUf: ruleForm.originUf.trim().toUpperCase() || undefined,
        destUf: ruleForm.destUf.trim().toUpperCase() || undefined,
        ncmPrefix: ruleForm.ncmPrefix.trim() || undefined,
        cfopCode: ruleForm.cfopCode.trim() || undefined,
        cstOrCsosn: ruleForm.cstOrCsosn.trim() || undefined,
        baseReductionPercent: ruleForm.baseReductionPercent || '0',
        ratePercent: ruleForm.ratePercent,
        creditRatePercent: ruleForm.creditRatePercent || undefined,
        stMvaPercent: ruleForm.stMvaPercent || undefined,
        stRatePercent: ruleForm.stRatePercent || undefined,
        isExempt: ruleForm.isExempt,
        generatesCredit: ruleForm.generatesCredit,
        priority: Number(ruleForm.priority) || 100,
        legalBasis: ruleForm.legalBasis,
        ruleOrigin: ruleForm.ruleOrigin,
        changeReason: ruleForm.changeReason || undefined,
      };
      if (versionTarget) {
        return api(`/fiscal/rules/${versionTarget.id}/versions`, {
          method: 'POST',
          body: basePayload,
        });
      }
      return api('/fiscal/rules', {
        method: 'POST',
        body: {
          ...basePayload,
          companyId: companyId || undefined,
          code: ruleForm.code.trim(),
          name: ruleForm.name.trim(),
          taxType: ruleForm.taxType,
        },
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg(
        versionTarget
          ? 'Nova versão da regra criada sem alterar documentos emitidos anteriormente.'
          : 'Regra tributária criada com sucesso.',
      );
      setRuleModalOpen(false);
      setVersionTarget(null);
      void qc.invalidateQueries({ queryKey: ['fiscal-rules'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const calcMut = useMutation({
    mutationFn: () =>
      api<CalcResult>('/fiscal/calculate', {
        method: 'POST',
        body: {
          companyId: companyId || undefined,
          referenceDate: simForm.referenceDate,
          operationType: simForm.operationType,
          originUf: simForm.originUf.trim().toUpperCase(),
          destUf: simForm.destUf.trim().toUpperCase(),
          taxRegime: simForm.taxRegime,
          taxReformMode: simForm.taxReformMode,
          items: [
            {
              itemCode: simForm.itemCode,
              itemName: simForm.itemName,
              itemType: simForm.itemType,
              ncm: simForm.itemType === 'PRODUCT' ? simForm.ncm : undefined,
              cfop: simForm.cfop,
              quantity: simForm.quantity,
              unitPrice: simForm.unitPrice,
            },
          ],
        },
      }),
    onSuccess: (res) => {
      setErrMsg(null);
      setSimResult(res);
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const openVersionModal = (rule: TaxRuleRow) => {
    const cur = rule.versions[0];
    setVersionTarget(rule);
    setRuleForm({
      code: rule.code,
      name: rule.name,
      taxType: rule.taxType,
      validFrom: '2026-01-01',
      validTo: '',
      taxRegime: cur?.taxRegime || '',
      operationType: cur?.operationType || '',
      scope: cur?.scope || '',
      originUf: cur?.originUf || '',
      destUf: cur?.destUf || '',
      ncmPrefix: cur?.ncmPrefix || '',
      cfopCode: cur?.cfopCode || '',
      cstOrCsosn: cur?.cstOrCsosn || '',
      baseReductionPercent: cur?.baseReductionPercent || '0',
      ratePercent: cur?.ratePercent || '0',
      creditRatePercent: cur?.creditRatePercent || '',
      stMvaPercent: cur?.stMvaPercent || '',
      stRatePercent: cur?.stRatePercent || '',
      isExempt: cur?.isExempt ?? false,
      generatesCredit: cur?.generatesCredit ?? false,
      priority: String(cur?.priority ?? 100),
      legalBasis: cur?.legalBasis || '',
      ruleOrigin: cur?.ruleOrigin || 'ATUALIZACAO_NORMATIVA',
      changeReason: '',
    });
    setRuleModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Motor Tributário & Versionamento Normativo"
        title="Regras Tributárias & Simulador"
        description="Regras tributárias versionadas por vigência, UF, regime, NCM, CFOP e transição da Reforma Tributária (IBS/CBS/IS), com cálculo exato em Decimal."
        actions={
          <div className="flex flex-wrap gap-2">
            <FiscalCompanySelect companies={companies} companyId={companyId} onChange={setCompanyId} />
            {hasPermission('fiscal.rules.manage') ? (
              <button
                type="button"
                className="btn-primary text-xs"
                onClick={() => {
                  setVersionTarget(null);
                  setRuleForm((f) => ({ ...f, code: '', name: '', legalBasis: '', changeReason: '' }));
                  setRuleModalOpen(true);
                }}
              >
                Nova Regra Tributária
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

      {/* Simulator Panel */}
      <div className="card-panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-ink">Simulador do Motor Tributário</h2>
            <p className="text-xs text-ink-muted">
              Calcula tributos em Decimal com arredondamento ROUND_HALF_UP e detecta ambiguidades de regras.
            </p>
          </div>
          {hasPermission('fiscal.calculate') ? (
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={calcMut.isPending}
              onClick={() => calcMut.mutate()}
            >
              {calcMut.isPending ? 'Calculando...' : 'Simular Cálculo Tributário'}
            </button>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="label">Operação</label>
            <select className="input" value={simForm.operationType} onChange={(e) => setSimForm({ ...simForm, operationType: e.target.value })}>
              {Object.entries(OPERATION_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">UF Origem → Destino</label>
            <div className="flex gap-1">
              <input className="input text-center" maxLength={2} value={simForm.originUf} onChange={(e) => setSimForm({ ...simForm, originUf: e.target.value.toUpperCase() })} />
              <input className="input text-center" maxLength={2} value={simForm.destUf} onChange={(e) => setSimForm({ ...simForm, destUf: e.target.value.toUpperCase() })} />
            </div>
          </div>
          <div>
            <label className="label">Regime</label>
            <select className="input" value={simForm.taxRegime} onChange={(e) => setSimForm({ ...simForm, taxRegime: e.target.value })}>
              {Object.entries(REGIME_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Reforma Tributária</label>
            <select className="input" value={simForm.taxReformMode} onChange={(e) => setSimForm({ ...simForm, taxReformMode: e.target.value })}>
              {Object.entries(REFORM_MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">NCM / CFOP</label>
            <div className="flex gap-1">
              <input className="input" value={simForm.ncm} onChange={(e) => setSimForm({ ...simForm, ncm: e.target.value })} />
              <input className="input w-20" value={simForm.cfop} onChange={(e) => setSimForm({ ...simForm, cfop: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Qtd × Valor Unit.</label>
            <div className="flex gap-1">
              <input className="input w-20" value={simForm.quantity} onChange={(e) => setSimForm({ ...simForm, quantity: e.target.value })} />
              <input className="input" value={simForm.unitPrice} onChange={(e) => setSimForm({ ...simForm, unitPrice: e.target.value })} />
            </div>
          </div>
        </div>

        {simResult ? (
          <div className="mt-4 rounded-lg border border-line bg-canvas-overlay/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                Escopo: <strong>{simResult.scope}</strong> ({simResult.originUf} → {simResult.destUf}) • Base Líquida:{' '}
                <strong>{fmtMoney(simResult.totalNetAmount)}</strong>
              </span>
              <span>
                Total Tributos: <strong className="text-accent-strong">{fmtMoney(simResult.totalTaxes)}</strong> • Crédito:{' '}
                <strong>{fmtMoney(simResult.totalCredit)}</strong>
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tributo</th>
                    <th>Regra Aplicada</th>
                    <th>Base Legal</th>
                    <th className="text-right">Base Calc.</th>
                    <th className="text-right">Alíquota</th>
                    <th className="text-right">Valor</th>
                    <th className="text-right">Crédito</th>
                  </tr>
                </thead>
                <tbody>
                  {simResult.items[0]?.taxes.map((t, idx) => (
                    <tr key={`${t.taxType}-${idx}`}>
                      <td className="font-medium">{TAX_TYPE_LABELS[t.taxType] || t.taxType}</td>
                      <td className="font-mono text-xs">
                        {t.ruleCodeSnapshot} (v{t.ruleVersionNumber})
                      </td>
                      <td className="text-xs text-ink-muted">{t.legalBasis}</td>
                      <td className="text-right tabular-nums">{fmtMoney(t.taxableBase)}</td>
                      <td className="text-right tabular-nums">{Number(t.ratePercent).toFixed(2)}%</td>
                      <td className="text-right font-semibold tabular-nums">{fmtMoney(t.taxAmount)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(t.creditAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>

      {/* Rules list */}
      <div className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <select className="input w-48" value={taxFilter} onChange={(e) => setTaxFilter(e.target.value)} aria-label="Filtrar tributo">
            <option value="">Todos os tributos</option>
            {Object.entries(TAX_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            className="input w-72"
            placeholder="Buscar regra por código ou nome..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {rulesQ.isLoading ? (
          <LoadingBlock />
        ) : (rulesQ.data || []).length === 0 ? (
          <EmptyState title="Nenhuma regra tributária encontrada" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nome / Base Legal</th>
                  <th>Tributo</th>
                  <th>Regime / UF</th>
                  <th className="text-right">Alíquota</th>
                  <th>Vigência</th>
                  <th>Versão</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(rulesQ.data || []).map((rule) => {
                  const cur = rule.versions[0];
                  return (
                    <tr key={rule.id}>
                      <td className="font-mono text-xs font-semibold">{rule.code}</td>
                      <td>
                        <div className="font-medium text-ink">{rule.name}</div>
                        <div className="text-xs text-ink-muted">{cur?.legalBasis || '—'}</div>
                      </td>
                      <td>{TAX_TYPE_LABELS[rule.taxType] || rule.taxType}</td>
                      <td className="text-xs">
                        {cur?.taxRegime ? REGIME_LABELS[cur.taxRegime] || cur.taxRegime : 'Todos'} •{' '}
                        {cur?.originUf || '*'} → {cur?.destUf || '*'}
                      </td>
                      <td className="text-right font-semibold tabular-nums">
                        {cur?.isExempt ? 'Isento' : `${Number(cur?.ratePercent || 0).toFixed(2)}%`}
                      </td>
                      <td className="text-xs">
                        {cur ? fmtDate(cur.validFrom) : '—'}
                        {cur?.validTo ? ` até ${fmtDate(cur.validTo)}` : ' (vigente)'}
                      </td>
                      <td className="font-mono text-xs">v{rule.currentVersion}</td>
                      <td>
                        <span className={fiscalStatusBadgeClass(rule.status)}>{rule.status}</span>
                      </td>
                      <td className="space-x-1 text-right whitespace-nowrap">
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => setHistoryTarget(rule)}
                        >
                          Histórico
                        </button>
                        {hasPermission('fiscal.rules.manage') ? (
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => openVersionModal(rule)}
                          >
                            Nova Versão
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {ruleModalOpen ? (
        <Modal
          open
          title={versionTarget ? `Nova Versão — ${versionTarget.code}` : 'Nova Regra Tributária'}
          onClose={() => setRuleModalOpen(false)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {!versionTarget ? (
              <>
                <div>
                  <label className="label">Código Único</label>
                  <input className="input" value={ruleForm.code} onChange={(e) => setRuleForm({ ...ruleForm, code: e.target.value })} placeholder="ICMS-SP-MG-12" />
                </div>
                <div>
                  <label className="label">Tributo</label>
                  <select className="input" value={ruleForm.taxType} onChange={(e) => setRuleForm({ ...ruleForm, taxType: e.target.value })}>
                    {Object.entries(TAX_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Nome da Regra</label>
                  <input className="input" value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} />
                </div>
              </>
            ) : null}

            <div>
              <label className="label">Vigência Inicial</label>
              <input type="date" className="input" value={ruleForm.validFrom} onChange={(e) => setRuleForm({ ...ruleForm, validFrom: e.target.value })} />
            </div>
            <div>
              <label className="label">Vigência Final (opcional)</label>
              <input type="date" className="input" value={ruleForm.validTo} onChange={(e) => setRuleForm({ ...ruleForm, validTo: e.target.value })} />
            </div>
            <div>
              <label className="label">Regime Tributário (vazio = todos)</label>
              <select className="input" value={ruleForm.taxRegime} onChange={(e) => setRuleForm({ ...ruleForm, taxRegime: e.target.value })}>
                <option value="">Todos os regimes</option>
                {Object.entries(REGIME_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Abrangência</label>
              <select className="input" value={ruleForm.scope} onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value })}>
                <option value="">Qualquer</option>
                <option value="INTERNAL">Interna (mesma UF)</option>
                <option value="INTERSTATE">Interestadual</option>
                <option value="IMPORT">Importação</option>
                <option value="EXPORT">Exportação</option>
              </select>
            </div>
            <div>
              <label className="label">UF Origem (opcional)</label>
              <input className="input" maxLength={2} value={ruleForm.originUf} onChange={(e) => setRuleForm({ ...ruleForm, originUf: e.target.value.toUpperCase() })} />
            </div>
            <div>
              <label className="label">UF Destino (opcional)</label>
              <input className="input" maxLength={2} value={ruleForm.destUf} onChange={(e) => setRuleForm({ ...ruleForm, destUf: e.target.value.toUpperCase() })} />
            </div>
            <div>
              <label className="label">Prefixo NCM (opcional)</label>
              <input className="input" value={ruleForm.ncmPrefix} onChange={(e) => setRuleForm({ ...ruleForm, ncmPrefix: e.target.value })} />
            </div>
            <div>
              <label className="label">Alíquota (%)</label>
              <input className="input" value={ruleForm.ratePercent} onChange={(e) => setRuleForm({ ...ruleForm, ratePercent: e.target.value })} />
            </div>
            <div>
              <label className="label">Redução Base (%)</label>
              <input className="input" value={ruleForm.baseReductionPercent} onChange={(e) => setRuleForm({ ...ruleForm, baseReductionPercent: e.target.value })} />
            </div>
            <div>
              <label className="label">Prioridade (menor = maior prioridade)</label>
              <input className="input" value={ruleForm.priority} onChange={(e) => setRuleForm({ ...ruleForm, priority: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Fundamento Legal (obrigatório)</label>
              <input className="input" value={ruleForm.legalBasis} onChange={(e) => setRuleForm({ ...ruleForm, legalBasis: e.target.value })} placeholder="Ex: RICMS/SP Art. 52 I / EC 132/2023" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Origem da Regra / Justificativa</label>
              <input className="input" value={ruleForm.changeReason} onChange={(e) => setRuleForm({ ...ruleForm, changeReason: e.target.value })} placeholder="Ex: Alteração de alíquota 2026" />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRuleModalOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" disabled={saveRuleMut.isPending} onClick={() => saveRuleMut.mutate()}>
              {saveRuleMut.isPending ? 'Salvando...' : 'Salvar Versão da Regra'}
            </button>
          </div>
        </Modal>
      ) : null}

      {historyTarget ? (
        <Modal open title={`Histórico de Versões — ${historyTarget.code}`} onClose={() => setHistoryTarget(null)}>
          <div className="space-y-3">
            {historyTarget.versions.map((v) => (
              <div key={v.id} className="rounded-lg border border-line bg-canvas-overlay/40 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    Versão {v.version} — Alíquota {Number(v.ratePercent).toFixed(2)}%
                  </span>
                  <span className={fiscalStatusBadgeClass(v.status)}>{v.status}</span>
                </div>
                <div className="mt-1 text-ink-muted">
                  Vigência: {fmtDate(v.validFrom)} {v.validTo ? `até ${fmtDate(v.validTo)}` : 'em diante'} • Base legal: {v.legalBasis}
                </div>
                {v.changeReason ? <div className="mt-1 text-ink-faint">Motivo: {v.changeReason}</div> : null}
              </div>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
