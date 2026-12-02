import { Prisma } from '@prisma/client';
import {
  FiscalOperationScopeCode,
  FiscalOperationTypeCode,
  FiscalReformPhaseCode,
  FiscalTaxRegimeCode,
  FiscalTaxTypeCode,
} from '@core/contracts';
import { d, roundMoney } from '../commercial/money';

export const BRAZILIAN_UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

export function validateUf(uf?: string | null): boolean {
  if (!uf) return false;
  const upper = uf.trim().toUpperCase();
  return BRAZILIAN_UFS.has(upper) || upper === 'EX';
}

export function validateNcmFormat(code?: string | null): boolean {
  return Boolean(code && /^\d{8}$/.test(code.trim()));
}

export function validateCestFormat(code?: string | null): boolean {
  return Boolean(code && /^\d{7}$/.test(code.trim()));
}

export function validateCfopFormat(code?: string | null): boolean {
  return Boolean(code && /^[123567]\d{3}$/.test(code.trim()));
}

export function validateOriginCodeFormat(code?: string | null): boolean {
  return Boolean(code && /^[0-8]$/.test(code.trim()));
}

export function validateCstOrCsosnFormat(code?: string | null): boolean {
  return Boolean(code && /^\d{2,4}$/.test(code.trim()));
}

export function validateCfopScopeCompatibility(
  cfop: string,
  direction: 'INBOUND' | 'OUTBOUND',
  scope: FiscalOperationScopeCode,
): string | null {
  if (!validateCfopFormat(cfop)) {
    return `CFOP "${cfop}" inválido: deve conter 4 dígitos iniciando por 1, 2, 3, 5, 6 ou 7.`;
  }
  const first = cfop[0];
  if (direction === 'INBOUND' && !['1', '2', '3'].includes(first)) {
    return `CFOP "${cfop}" incompatível com operação de entrada (esperado 1xxx, 2xxx ou 3xxx).`;
  }
  if (direction === 'OUTBOUND' && !['5', '6', '7'].includes(first)) {
    return `CFOP "${cfop}" incompatível com operação de saída (esperado 5xxx, 6xxx ou 7xxx).`;
  }
  if (scope === 'INTERNAL' && !['1', '5'].includes(first)) {
    return `CFOP "${cfop}" incompatível com operação interna (esperado 1xxx ou 5xxx).`;
  }
  if (scope === 'INTERSTATE' && !['2', '6'].includes(first)) {
    return `CFOP "${cfop}" incompatível com operação interestadual (esperado 2xxx ou 6xxx).`;
  }
  if ((scope === 'IMPORT' || scope === 'EXPORT') && !['3', '7'].includes(first)) {
    return `CFOP "${cfop}" incompatível com operação exterior (esperado 3xxx ou 7xxx).`;
  }
  return null;
}

export function deriveOperationScope(
  originUf: string,
  destUf: string,
  operationType: FiscalOperationTypeCode,
): FiscalOperationScopeCode {
  if (operationType === 'IMPORT' || originUf.toUpperCase() === 'EX') return 'IMPORT';
  if (operationType === 'EXPORT' || destUf.toUpperCase() === 'EX') return 'EXPORT';
  return originUf.toUpperCase() === destUf.toUpperCase() ? 'INTERNAL' : 'INTERSTATE';
}

export interface TaxRuleCandidate {
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  companyId: string | null;
  taxType: FiscalTaxTypeCode;
  versionId: string;
  versionNumber: number;
  status: 'DRAFT' | 'ACTIVE' | 'SUPERSEDED' | 'INACTIVE';
  ruleStatus: 'ACTIVE' | 'INACTIVE' | 'PENDING';
  validFrom: Date;
  validTo: Date | null;
  taxRegime: FiscalTaxRegimeCode | null;
  operationType: FiscalOperationTypeCode | null;
  scope: FiscalOperationScopeCode | null;
  originUf: string | null;
  destUf: string | null;
  municipalityCode: string | null;
  ncmPrefix: string | null;
  cestCode: string | null;
  cfopCode: string | null;
  serviceCode: string | null;
  taxClassificationCode: string | null;
  originCode: string | null;
  cstOrCsosn: string | null;
  baseReductionPercent: Prisma.Decimal | string | number;
  baseAdditionPercent: Prisma.Decimal | string | number;
  ratePercent: Prisma.Decimal | string | number;
  creditRatePercent: Prisma.Decimal | string | number | null;
  stMvaPercent: Prisma.Decimal | string | number | null;
  stRatePercent: Prisma.Decimal | string | number | null;
  isExempt: boolean;
  generatesCredit: boolean;
  benefitCode: string | null;
  roundingMode: string;
  priority: number;
  legalBasis: string;
  ruleOrigin: string;
  accountingAccountId: string | null;
}

export interface TaxCalculationItemInput {
  lineNumber: number;
  catalogItemId?: string | null;
  itemCode: string;
  itemName: string;
  itemType: 'PRODUCT' | 'SERVICE';
  ncm?: string | null;
  cest?: string | null;
  cfop: string;
  originCode?: string | null;
  cstOrCsosn?: string | null;
  serviceCode?: string | null;
  taxClassificationCode?: string | null;
  quantity: Prisma.Decimal | string | number;
  unitPrice: Prisma.Decimal | string | number;
  discountAmount?: Prisma.Decimal | string | number;
  freightAmount?: Prisma.Decimal | string | number;
}

export interface TaxCalculationContextInput {
  companyId: string;
  referenceDate: Date;
  taxRegime: FiscalTaxRegimeCode;
  taxReformMode?: FiscalReformPhaseCode;
  operationType: FiscalOperationTypeCode;
  originUf: string;
  destUf: string;
  destMunicipalityCode?: string | null;
}

export interface ComputedItemTaxLine {
  taxType: FiscalTaxTypeCode;
  ruleId: string;
  ruleVersionId: string;
  ruleCodeSnapshot: string;
  ruleVersionNumber: number;
  legalBasis: string;
  ruleOrigin: string;
  cstOrCsosn: string | null;
  baseAmount: Prisma.Decimal;
  reductionPercent: Prisma.Decimal;
  additionPercent: Prisma.Decimal;
  taxableBase: Prisma.Decimal;
  ratePercent: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  stBaseAmount: Prisma.Decimal;
  stAmount: Prisma.Decimal;
  isExempt: boolean;
  benefitCode: string | null;
  accountingAccountId: string | null;
}

export interface ComputedItemResult {
  lineNumber: number;
  grossTotal: Prisma.Decimal;
  netTotal: Prisma.Decimal;
  totalTaxes: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  taxes: ComputedItemTaxLine[];
}

export interface ComputedCalculationResult {
  scope: FiscalOperationScopeCode;
  items: ComputedItemResult[];
  totalsByTax: Record<FiscalTaxTypeCode, Prisma.Decimal>;
  totalGrossAmount: Prisma.Decimal;
  totalNetAmount: Prisma.Decimal;
  totalTaxes: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
}

export class TaxRuleConflictError extends Error {
  constructor(
    public readonly taxType: FiscalTaxTypeCode,
    public readonly lineNumber: number,
    public readonly conflictingRules: Array<{ code: string; version: number; priority: number }>,
  ) {
    super(
      `Conflito tributário para ${taxType} no item ${lineNumber}: regras concorrentes com mesma prioridade e especificidade (${conflictingRules
        .map((r) => `${r.code} v${r.version}`)
        .join(', ')}).`,
    );
    this.name = 'TaxRuleConflictError';
  }
}

function dateOnlyUtc(dt: Date): number {
  return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

function isRuleEligibleForReformPhase(
  taxType: FiscalTaxTypeCode,
  phase: FiscalReformPhaseCode,
): boolean {
  const isReformVat = taxType === 'IBS' || taxType === 'CBS' || taxType === 'IS';
  if (phase === 'LEGACY') return !isReformVat;
  return true;
}

function matchesRuleAndScore(
  rule: TaxRuleCandidate,
  ctx: TaxCalculationContextInput,
  scope: FiscalOperationScopeCode,
  item: TaxCalculationItemInput,
): number | null {
  if (rule.ruleStatus !== 'ACTIVE' || rule.status !== 'ACTIVE') return null;

  const refDay = dateOnlyUtc(ctx.referenceDate);
  const fromDay = dateOnlyUtc(rule.validFrom);
  if (refDay < fromDay) return null;
  if (rule.validTo && refDay > dateOnlyUtc(rule.validTo)) return null;

  if (!isRuleEligibleForReformPhase(rule.taxType, ctx.taxReformMode ?? 'TRANSITION_COEXISTENCE')) {
    return null;
  }

  // Services normally incur ISS/PIS/COFINS/IBS/CBS; goods incur ICMS/ICMS_ST/IPI/PIS/COFINS/IBS/CBS/IS
  if (item.itemType === 'SERVICE' && ['ICMS', 'ICMS_ST', 'IPI'].includes(rule.taxType)) {
    return null;
  }
  if (item.itemType === 'PRODUCT' && rule.taxType === 'ISS') {
    return null;
  }

  let specificity = 0;
  if (rule.companyId) {
    if (rule.companyId !== ctx.companyId) return null;
    specificity += 100;
  }
  if (rule.taxRegime) {
    if (rule.taxRegime !== ctx.taxRegime) return null;
    specificity += 40;
  }
  if (rule.operationType) {
    if (rule.operationType !== ctx.operationType) return null;
    specificity += 40;
  }
  if (rule.scope) {
    if (rule.scope !== scope) return null;
    specificity += 30;
  }
  if (rule.originUf) {
    if (rule.originUf.toUpperCase() !== ctx.originUf.toUpperCase()) return null;
    specificity += 25;
  }
  if (rule.destUf) {
    if (rule.destUf.toUpperCase() !== ctx.destUf.toUpperCase()) return null;
    specificity += 25;
  }
  if (rule.municipalityCode) {
    if (
      !ctx.destMunicipalityCode ||
      rule.municipalityCode !== ctx.destMunicipalityCode
    ) {
      return null;
    }
    specificity += 35;
  }
  if (rule.ncmPrefix) {
    if (!item.ncm || !item.ncm.startsWith(rule.ncmPrefix)) return null;
    specificity += 20 + rule.ncmPrefix.length * 3;
  }
  if (rule.cestCode) {
    if (!item.cest || rule.cestCode !== item.cest) return null;
    specificity += 30;
  }
  if (rule.cfopCode) {
    if (rule.cfopCode !== item.cfop) return null;
    specificity += 30;
  }
  if (rule.serviceCode) {
    if (!item.serviceCode || rule.serviceCode !== item.serviceCode) return null;
    specificity += 30;
  }
  if (rule.taxClassificationCode) {
    if (
      !item.taxClassificationCode ||
      rule.taxClassificationCode !== item.taxClassificationCode
    ) {
      return null;
    }
    specificity += 30;
  }
  if (rule.originCode) {
    if (!item.originCode || rule.originCode !== item.originCode) return null;
    specificity += 15;
  }

  return specificity;
}

export function roundFiscal(val: Prisma.Decimal, decimals = 2): Prisma.Decimal {
  return val.toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
}

export function computeTaxCalculation(
  ctx: TaxCalculationContextInput,
  items: TaxCalculationItemInput[],
  rules: TaxRuleCandidate[],
): ComputedCalculationResult {
  const scope = deriveOperationScope(ctx.originUf, ctx.destUf, ctx.operationType);
  const totalsByTax: Record<FiscalTaxTypeCode, Prisma.Decimal> = {
    ICMS: d(0),
    ICMS_ST: d(0),
    IPI: d(0),
    PIS: d(0),
    COFINS: d(0),
    ISS: d(0),
    IBS: d(0),
    CBS: d(0),
    IS: d(0),
  };

  let totalGrossAmount = d(0);
  let totalNetAmount = d(0);
  let totalTaxes = d(0);
  let totalCredit = d(0);

  const computedItems: ComputedItemResult[] = [];
  const taxOrder: FiscalTaxTypeCode[] = [
    'ICMS',
    'ICMS_ST',
    'IPI',
    'PIS',
    'COFINS',
    'ISS',
    'IBS',
    'CBS',
    'IS',
  ];

  for (const item of items) {
    const qty = d(item.quantity);
    const unitPrice = d(item.unitPrice);
    const discount = d(item.discountAmount ?? 0);
    const freight = d(item.freightAmount ?? 0);

    const grossTotal = roundMoney(qty.mul(unitPrice));
    const rawNet = grossTotal.minus(discount).plus(freight);
    const netTotal = rawNet.lessThan(0) ? d(0) : roundMoney(rawNet);

    totalGrossAmount = totalGrossAmount.plus(grossTotal);
    totalNetAmount = totalNetAmount.plus(netTotal);

    const itemTaxes: ComputedItemTaxLine[] = [];
    let itemTotalTaxes = d(0);
    let itemTotalCredit = d(0);
    let icmsOwnAmount = d(0);

    for (const taxType of taxOrder) {
      const matched = rules
        .filter((r) => r.taxType === taxType)
        .map((r) => ({ rule: r, specificity: matchesRuleAndScore(r, ctx, scope, item) }))
        .filter((m): m is { rule: TaxRuleCandidate; specificity: number } => m.specificity !== null);

      if (matched.length === 0) continue;

      matched.sort((a, b) => {
        if (a.rule.priority !== b.rule.priority) return a.rule.priority - b.rule.priority;
        return b.specificity - a.specificity;
      });

      const best = matched[0];
      const tied = matched.filter(
        (m) => m.rule.priority === best.rule.priority && m.specificity === best.specificity,
      );
      if (tied.length > 1) {
        throw new TaxRuleConflictError(
          taxType,
          item.lineNumber,
          tied.map((t) => ({
            code: t.rule.ruleCode,
            version: t.rule.versionNumber,
            priority: t.rule.priority,
          })),
        );
      }

      const rule = best.rule;
      const redPct = d(rule.baseReductionPercent);
      const addPct = d(rule.baseAdditionPercent);
      const ratePct = d(rule.ratePercent);

      const factorRed = d(1).minus(redPct.div(100));
      const factorAdd = d(1).plus(addPct.div(100));
      const taxableBase = rule.isExempt
        ? d(0)
        : roundFiscal(netTotal.mul(factorRed).mul(factorAdd), 2);

      let taxAmount = d(0);
      let creditAmount = d(0);
      let stBaseAmount = d(0);
      let stAmount = d(0);

      if (!rule.isExempt) {
        if (taxType === 'ICMS_ST' && rule.stMvaPercent != null && rule.stRatePercent != null) {
          const mvaFactor = d(1).plus(d(rule.stMvaPercent).div(100));
          stBaseAmount = roundFiscal(taxableBase.mul(mvaFactor), 2);
          const stGross = roundFiscal(stBaseAmount.mul(d(rule.stRatePercent)).div(100), 2);
          const ownDeduct =
            icmsOwnAmount.greaterThan(0)
              ? icmsOwnAmount
              : roundFiscal(taxableBase.mul(ratePct).div(100), 2);
          const diff = stGross.minus(ownDeduct);
          stAmount = diff.greaterThan(0) ? diff : d(0);
          taxAmount = stAmount;
        } else {
          taxAmount = roundFiscal(taxableBase.mul(ratePct).div(100), 2);
          if (taxType === 'ICMS') {
            icmsOwnAmount = taxAmount;
          }
          if (rule.generatesCredit) {
            const effCreditRate =
              rule.creditRatePercent != null ? d(rule.creditRatePercent) : ratePct;
            creditAmount = roundFiscal(taxableBase.mul(effCreditRate).div(100), 2);
          }
        }
      }

      totalsByTax[taxType] = totalsByTax[taxType].plus(taxAmount);
      itemTotalTaxes = itemTotalTaxes.plus(taxAmount);
      itemTotalCredit = itemTotalCredit.plus(creditAmount);

      itemTaxes.push({
        taxType,
        ruleId: rule.ruleId,
        ruleVersionId: rule.versionId,
        ruleCodeSnapshot: rule.ruleCode,
        ruleVersionNumber: rule.versionNumber,
        legalBasis: rule.legalBasis,
        ruleOrigin: rule.ruleOrigin,
        cstOrCsosn: rule.cstOrCsosn ?? item.cstOrCsosn ?? null,
        baseAmount: netTotal,
        reductionPercent: redPct,
        additionPercent: addPct,
        taxableBase,
        ratePercent: ratePct,
        taxAmount,
        creditAmount,
        stBaseAmount,
        stAmount,
        isExempt: rule.isExempt,
        benefitCode: rule.benefitCode,
        accountingAccountId: rule.accountingAccountId,
      });
    }

    totalTaxes = totalTaxes.plus(itemTotalTaxes);
    totalCredit = totalCredit.plus(itemTotalCredit);

    computedItems.push({
      lineNumber: item.lineNumber,
      grossTotal,
      netTotal,
      totalTaxes: roundMoney(itemTotalTaxes),
      totalCredit: roundMoney(itemTotalCredit),
      taxes: itemTaxes,
    });
  }

  return {
    scope,
    items: computedItems,
    totalsByTax,
    totalGrossAmount: roundMoney(totalGrossAmount),
    totalNetAmount: roundMoney(totalNetAmount),
    totalTaxes: roundMoney(totalTaxes),
    totalCredit: roundMoney(totalCredit),
  };
}

/**
 * Generates an internal draft NF-e/NFC-e XML preview clearly flagged as UNTRANSMITTED.
 * Never claims SEFAZ protocol authorization.
 */
export function buildInternalDraftFiscalXml(params: {
  model: string;
  series: string;
  number: string;
  direction: string;
  operationType: string;
  issueDate: Date;
  companyName: string;
  companyDocument: string;
  originUf: string;
  destUf: string;
  totalDocument: string;
  totalTaxes: string;
  items: Array<{
    lineNumber: number;
    itemCode: string;
    itemName: string;
    ncm?: string | null;
    cfop: string;
    quantity: string;
    unitPrice: string;
    netTotal: string;
    taxes: Array<{
      taxType: string;
      taxableBase: string;
      ratePercent: string;
      taxAmount: string;
    }>;
  }>;
}): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const itemsXml = params.items
    .map(
      (it) => `    <det nItem="${it.lineNumber}">
      <prod>
        <cProd>${esc(it.itemCode)}</cProd>
        <xProd>${esc(it.itemName)}</xProd>
        <NCM>${esc(it.ncm || '')}</NCM>
        <CFOP>${esc(it.cfop)}</CFOP>
        <qCom>${it.quantity}</qCom>
        <vUnCom>${it.unitPrice}</vUnCom>
        <vProd>${it.netTotal}</vProd>
      </prod>
      <imposto>
${it.taxes
  .map(
    (t) =>
      `        <tributo tipo="${esc(t.taxType)}"><vBC>${t.taxableBase}</vBC><pAliq>${t.ratePercent}</pAliq><vTrib>${t.taxAmount}</vTrib></tributo>`,
  )
  .join('\n')}
      </imposto>
    </det>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<coreFiscalDraft status="PREPARACAO_INTERNA_NAO_TRANSMITIDA" autorizacaoSefaz="false">
  <ide>
    <mod>${esc(params.model)}</mod>
    <serie>${esc(params.series)}</serie>
    <nDocInternal>${esc(params.number)}</nDocInternal>
    <tpNF>${params.direction === 'INBOUND' ? '0' : '1'}</tpNF>
    <natOp>${esc(params.operationType)}</natOp>
    <dhEmi>${params.issueDate.toISOString()}</dhEmi>
    <ufOrig>${esc(params.originUf)}</ufOrig>
    <ufDest>${esc(params.destUf)}</ufDest>
  </ide>
  <emit>
    <CNPJ>${esc(params.companyDocument)}</CNPJ>
    <xNome>${esc(params.companyName)}</xNome>
  </emit>
  <itens>
${itemsXml}
  </itens>
  <total>
    <vTotTrib>${params.totalTaxes}</vTotTrib>
    <vNF>${params.totalDocument}</vNF>
  </total>
</coreFiscalDraft>`;
}
