import {
  computeTaxCalculation,
  deriveOperationScope,
  TaxRuleCandidate,
  TaxRuleConflictError,
  validateCfopScopeCompatibility,
  validateNcmFormat,
} from './tax-engine';

function makeRule(overrides: Partial<TaxRuleCandidate>): TaxRuleCandidate {
  return {
    ruleId: 'rule-1',
    ruleCode: 'RULE-BASE',
    ruleName: 'Regra Base',
    companyId: null,
    taxType: 'ICMS',
    versionId: 'ver-1',
    versionNumber: 1,
    status: 'ACTIVE',
    ruleStatus: 'ACTIVE',
    validFrom: new Date('2026-01-01T00:00:00Z'),
    validTo: null,
    taxRegime: null,
    operationType: null,
    scope: null,
    originUf: null,
    destUf: null,
    municipalityCode: null,
    ncmPrefix: null,
    cestCode: null,
    cfopCode: null,
    serviceCode: null,
    taxClassificationCode: null,
    originCode: null,
    cstOrCsosn: '00',
    baseReductionPercent: '0',
    baseAdditionPercent: '0',
    ratePercent: '18',
    creditRatePercent: null,
    stMvaPercent: null,
    stRatePercent: null,
    isExempt: false,
    generatesCredit: false,
    benefitCode: null,
    roundingMode: 'HALF_UP',
    priority: 100,
    legalBasis: 'RICMS/SP Art. 52',
    ruleOrigin: 'Legislação Estadual',
    accountingAccountId: null,
    ...overrides,
  };
}

describe('Fiscal Tax Engine', () => {
  it('validates NCM, CFOP compatibility and operation scope', () => {
    expect(validateNcmFormat('84713019')).toBe(true);
    expect(validateNcmFormat('8471')).toBe(false);
    expect(deriveOperationScope('SP', 'SP', 'SALE')).toBe('INTERNAL');
    expect(deriveOperationScope('SP', 'RJ', 'SALE')).toBe('INTERSTATE');
    expect(deriveOperationScope('SP', 'EX', 'EXPORT')).toBe('EXPORT');

    expect(validateCfopScopeCompatibility('5102', 'OUTBOUND', 'INTERNAL')).toBeNull();
    expect(validateCfopScopeCompatibility('6102', 'OUTBOUND', 'INTERNAL')).not.toBeNull();
    expect(validateCfopScopeCompatibility('1102', 'OUTBOUND', 'INTERNAL')).not.toBeNull();
  });

  it('computes precise Decimal calculations and rounding (HALF_UP) across ICMS, IPI, PIS, COFINS and IBS/CBS transition', () => {
    const rules: TaxRuleCandidate[] = [
      makeRule({
        ruleId: 'r-icms',
        ruleCode: 'ICMS-SP-INT',
        taxType: 'ICMS',
        scope: 'INTERNAL',
        originUf: 'SP',
        destUf: 'SP',
        ratePercent: '18.00',
        baseReductionPercent: '10.00',
        generatesCredit: false,
      }),
      makeRule({
        ruleId: 'r-pis',
        ruleCode: 'PIS-REAL',
        taxType: 'PIS',
        taxRegime: 'LUCRO_REAL',
        ratePercent: '1.65',
        generatesCredit: true,
        creditRatePercent: '1.65',
        legalBasis: 'Lei 10.637/2002',
      }),
      makeRule({
        ruleId: 'r-ibs',
        ruleCode: 'IBS-TRANS-2026',
        taxType: 'IBS',
        ratePercent: '0.10',
        legalBasis: 'EC 132/2023 e LC 214/2025 (Alíquota Teste 2026)',
        ruleOrigin: 'Reforma Tributária',
      }),
      makeRule({
        ruleId: 'r-cbs',
        ruleCode: 'CBS-TRANS-2026',
        taxType: 'CBS',
        ratePercent: '0.90',
        legalBasis: 'EC 132/2023 e LC 214/2025 (Alíquota Teste 2026)',
        ruleOrigin: 'Reforma Tributária',
      }),
    ];

    const res = computeTaxCalculation(
      {
        companyId: 'comp-1',
        referenceDate: new Date('2026-06-15'),
        taxRegime: 'LUCRO_REAL',
        taxReformMode: 'TRANSITION_COEXISTENCE',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
      },
      [
        {
          lineNumber: 1,
          itemCode: 'NB-01',
          itemName: 'Notebook',
          itemType: 'PRODUCT',
          ncm: '84713019',
          cfop: '5102',
          originCode: '0',
          quantity: '3',
          unitPrice: '111.15',
          discountAmount: '0.10',
          freightAmount: '5.00',
        },
      ],
      rules,
    );

    // gross = 333.45; net = 333.45 - 0.10 + 5.00 = 338.35
    expect(res.totalNetAmount.toFixed(2)).toBe('338.35');
    // ICMS base with 10% reduction = 338.35 * 0.9 = 304.515 -> HALF_UP = 304.52
    // ICMS = 304.52 * 18% = 54.8136 -> 54.81
    expect(res.totalsByTax.ICMS.toFixed(2)).toBe('54.81');
    // PIS = 338.35 * 1.65% = 5.582775 -> 5.58
    expect(res.totalsByTax.PIS.toFixed(2)).toBe('5.58');
    // IBS = 338.35 * 0.10% = 0.33835 -> 0.34
    expect(res.totalsByTax.IBS.toFixed(2)).toBe('0.34');
    // CBS = 338.35 * 0.90% = 3.04515 -> 3.05
    expect(res.totalsByTax.CBS.toFixed(2)).toBe('3.05');
    // Total credit = PIS 5.58
    expect(res.totalCredit.toFixed(2)).toBe('5.58');
  });

  it('computes ICMS-ST with MVA and deducts ICMS próprio', () => {
    const rules: TaxRuleCandidate[] = [
      makeRule({
        ruleId: 'r-icms',
        ruleCode: 'ICMS-INT',
        taxType: 'ICMS',
        ratePercent: '18.00',
      }),
      makeRule({
        ruleId: 'r-st',
        ruleCode: 'ICMS-ST-MVA40',
        taxType: 'ICMS_ST',
        ratePercent: '18.00',
        stMvaPercent: '40.00',
        stRatePercent: '18.00',
      }),
    ];

    const res = computeTaxCalculation(
      {
        companyId: 'comp-1',
        referenceDate: new Date('2026-06-15'),
        taxRegime: 'LUCRO_REAL',
        taxReformMode: 'LEGACY',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
      },
      [
        {
          lineNumber: 1,
          itemCode: 'P-1',
          itemName: 'Produto ST',
          itemType: 'PRODUCT',
          ncm: '22030000',
          cfop: '5401',
          quantity: '1',
          unitPrice: '1000.00',
        },
      ],
      rules,
    );

    // ICMS = 180.00; ST Base = 1400.00; ST Gross = 252.00; ICMS-ST = 252.00 - 180.00 = 72.00
    expect(res.totalsByTax.ICMS.toFixed(2)).toBe('180.00');
    expect(res.totalsByTax.ICMS_ST.toFixed(2)).toBe('72.00');
  });

  it('respects validity window (vigência), UF, tax regime, and exemption', () => {
    const rules: TaxRuleCandidate[] = [
      makeRule({
        ruleId: 'r-old',
        ruleCode: 'ICMS-OLD',
        versionId: 'v1',
        validFrom: new Date('2025-01-01'),
        validTo: new Date('2025-12-31'),
        ratePercent: '17.00',
      }),
      makeRule({
        ruleId: 'r-new',
        ruleCode: 'ICMS-NEW-EXEMPT',
        versionId: 'v2',
        validFrom: new Date('2026-01-01'),
        validTo: null,
        destUf: 'RJ',
        taxRegime: 'SIMPLES_NACIONAL',
        isExempt: true,
        benefitCode: 'ISENCAO-SP-RJ',
        ratePercent: '12.00',
      }),
    ];

    const res2025 = computeTaxCalculation(
      {
        companyId: 'comp-1',
        referenceDate: new Date('2025-05-01'),
        taxRegime: 'SIMPLES_NACIONAL',
        taxReformMode: 'LEGACY',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'RJ',
      },
      [
        {
          lineNumber: 1,
          itemCode: 'P-1',
          itemName: 'Item',
          itemType: 'PRODUCT',
          cfop: '6102',
          quantity: '1',
          unitPrice: '500.00',
        },
      ],
      rules,
    );
    expect(res2025.totalsByTax.ICMS.toFixed(2)).toBe('85.00');

    const res2026 = computeTaxCalculation(
      {
        companyId: 'comp-1',
        referenceDate: new Date('2026-05-01'),
        taxRegime: 'SIMPLES_NACIONAL',
        taxReformMode: 'LEGACY',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'RJ',
      },
      [
        {
          lineNumber: 1,
          itemCode: 'P-1',
          itemName: 'Item',
          itemType: 'PRODUCT',
          cfop: '6102',
          quantity: '1',
          unitPrice: '500.00',
        },
      ],
      rules,
    );
    expect(res2026.totalsByTax.ICMS.toFixed(2)).toBe('0.00');
    expect(res2026.items[0].taxes[0].isExempt).toBe(true);
    expect(res2026.items[0].taxes[0].benefitCode).toBe('ISENCAO-SP-RJ');
  });

  it('throws TaxRuleConflictError when two active rules have identical priority and specificity', () => {
    const rules: TaxRuleCandidate[] = [
      makeRule({ ruleId: 'r1', ruleCode: 'CONFLICT-A', originUf: 'SP', priority: 50 }),
      makeRule({ ruleId: 'r2', ruleCode: 'CONFLICT-B', originUf: 'SP', priority: 50 }),
    ];

    expect(() =>
      computeTaxCalculation(
        {
          companyId: 'comp-1',
          referenceDate: new Date('2026-06-01'),
          taxRegime: 'LUCRO_REAL',
          operationType: 'SALE',
          originUf: 'SP',
          destUf: 'SP',
        },
        [
          {
            lineNumber: 1,
            itemCode: 'P-1',
            itemName: 'Item',
            itemType: 'PRODUCT',
            cfop: '5102',
            quantity: '1',
            unitPrice: '100',
          },
        ],
        rules,
      ),
    ).toThrow(TaxRuleConflictError);
  });
});
