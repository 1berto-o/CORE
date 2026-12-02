import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '@core/contracts';

export async function ensureFiscalSeedData(prisma: PrismaClient, log: (msg: string) => void = console.log) {
  log('Applying non-destructive Fiscal RBAC & reference baseline...');

  // 1. Ensure all permissions exist cleanly (never deleting or mutating existing)
  for (const code of ALL_PERMISSIONS) {
    const [module, action] = code.split('.');
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, module, action, description: code },
    });
  }

  const fiscalPerms = await prisma.permission.findMany({
    where: { code: { startsWith: 'fiscal.' } },
  });
  const fiscalReadCodes = new Set<string>([
    PERMISSIONS.FISCAL_DASHBOARD_READ,
    PERMISSIONS.FISCAL_PROFILES_READ,
    PERMISSIONS.FISCAL_TABLES_READ,
    PERMISSIONS.FISCAL_RULES_READ,
    PERMISSIONS.FISCAL_DOCUMENTS_READ,
    PERMISSIONS.FISCAL_PERIODS_READ,
    PERMISSIONS.FISCAL_APURATION_READ,
    PERMISSIONS.FISCAL_INTEGRATIONS_READ,
    PERMISSIONS.FISCAL_REPORTS_READ,
    PERMISSIONS.FISCAL_OBLIGATIONS_READ,
  ]);
  const fiscalCompanyAdminCodes = new Set<string>([
    ...fiscalReadCodes,
    PERMISSIONS.FISCAL_PROFILES_MANAGE,
    PERMISSIONS.FISCAL_CATALOG_MANAGE,
    PERMISSIONS.FISCAL_CALCULATE,
    PERMISSIONS.FISCAL_DOCUMENTS_CREATE,
    PERMISSIONS.FISCAL_DOCUMENTS_PREPARE,
    PERMISSIONS.FISCAL_DOCUMENTS_CANCEL,
    PERMISSIONS.FISCAL_PERIODS_MANAGE,
    PERMISSIONS.FISCAL_APURATION_RUN,
    PERMISSIONS.FISCAL_APURATION_ADJUST,
    PERMISSIONS.FISCAL_OBLIGATIONS_MANAGE,
  ]);

  const orgs = await prisma.organization.findMany({ where: { status: 'ACTIVE' } });
  for (const org of orgs) {
    const roles = await prisma.role.findMany({ where: { organizationId: org.id } });
    for (const role of roles) {
      let targetPerms = [] as typeof fiscalPerms;
      if (role.code === SYSTEM_ROLES.ORG_ADMIN) {
        targetPerms = fiscalPerms;
      } else if (role.code === SYSTEM_ROLES.COMPANY_ADMIN) {
        targetPerms = fiscalPerms.filter((p) => fiscalCompanyAdminCodes.has(p.code));
      } else if (role.code === SYSTEM_ROLES.VIEWER) {
        targetPerms = fiscalPerms.filter((p) => fiscalReadCodes.has(p.code));
      }
      for (const perm of targetPerms) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
          update: {},
          create: { roleId: role.id, permissionId: perm.id },
        });
      }
    }

    // 2. Reference tables (versioned, non-overwriting)
    const refSpecs: Array<{
      tableType: 'ORIGIN' | 'CST' | 'CSOSN' | 'CFOP' | 'NCM' | 'CEST' | 'SERVICE_LC116' | 'REFORM_CLASS_TRIB';
      version: string;
      source: string;
      items: Array<{ code: string; description: string }>;
    }> = [
      {
        tableType: 'ORIGIN',
        version: 'CONFAZ-2024',
        source: 'Tabela A — Origem da Mercadoria (Ajuste SINIEF 07/05)',
        items: [
          { code: '0', description: 'Nacional, exceto as indicadas nos códigos 3, 4, 5 e 8' },
          { code: '1', description: 'Estrangeira - Importação direta, exceto a indicada no código 6' },
          { code: '2', description: 'Estrangeira - Adquirida no mercado interno, exceto a indicada no código 7' },
          { code: '3', description: 'Nacional com Conteúdo de Importação superior a 40% e até 70%' },
          { code: '4', description: 'Nacional produzida conforme processos produtivos básicos' },
          { code: '5', description: 'Nacional com Conteúdo de Importação inferior ou igual a 40%' },
          { code: '6', description: 'Estrangeira - Importação direta, sem similar nacional (CAMEX)' },
          { code: '7', description: 'Estrangeira - Adquirida no mercado interno, sem similar nacional (CAMEX)' },
          { code: '8', description: 'Nacional com Conteúdo de Importação superior a 70%' },
        ],
      },
      {
        tableType: 'CST',
        version: 'CONFAZ-ICMS-2024',
        source: 'Tabela B — Código de Situação Tributária ICMS',
        items: [
          { code: '00', description: 'Tributada integralmente' },
          { code: '10', description: 'Tributada e com cobrança do ICMS por substituição tributária' },
          { code: '20', description: 'Com redução de base de cálculo' },
          { code: '40', description: 'Isenta' },
          { code: '41', description: 'Não tributada' },
          { code: '60', description: 'ICMS cobrado anteriormente por substituição tributária' },
          { code: '90', description: 'Outras' },
        ],
      },
      {
        tableType: 'CSOSN',
        version: 'CGSN-2024',
        source: 'Simples Nacional — CSOSN (Ajuste SINIEF 07/05)',
        items: [
          { code: '101', description: 'Tributada pelo Simples Nacional com permissão de crédito' },
          { code: '102', description: 'Tributada pelo Simples Nacional sem permissão de crédito' },
          { code: '103', description: 'Isenção do ICMS no Simples Nacional para faixa de receita bruta' },
          { code: '201', description: 'Tributada pelo Simples Nacional com permissão de crédito e cobrança de ICMS-ST' },
          { code: '500', description: 'ICMS cobrado anteriormente por substituição tributária ou antecipação' },
          { code: '900', description: 'Outros' },
        ],
      },
      {
        tableType: 'CFOP',
        version: 'CONFAZ-2024',
        source: 'Tabela CFOP — Código Fiscal de Operações e Prestações',
        items: [
          { code: '1102', description: 'Compra para comercialização (operação interna)' },
          { code: '2102', description: 'Compra para comercialização (operação interestadual)' },
          { code: '1202', description: 'Devolução de venda de mercadoria adquirida (interna)' },
          { code: '2202', description: 'Devolução de venda de mercadoria adquirida (interestadual)' },
          { code: '5101', description: 'Venda de produção do estabelecimento (operação interna)' },
          { code: '5102', description: 'Venda de mercadoria adquirida de terceiros (operação interna)' },
          { code: '6101', description: 'Venda de produção do estabelecimento (operação interestadual)' },
          { code: '6102', description: 'Venda de mercadoria adquirida de terceiros (operação interestadual)' },
          { code: '5152', description: 'Transferência de mercadoria adquirida de terceiros (interna)' },
          { code: '6152', description: 'Transferência de mercadoria adquirida de terceiros (interestadual)' },
          { code: '5202', description: 'Devolução de compra para comercialização (interna)' },
          { code: '6202', description: 'Devolução de compra para comercialização (interestadual)' },
          { code: '5405', description: 'Venda de mercadoria sujeita a ST na condição de substituído' },
          { code: '5933', description: 'Prestação de serviço tributado pelo ISSQN (interna)' },
          { code: '6933', description: 'Prestação de serviço tributado pelo ISSQN (interestadual)' },
        ],
      },
      {
        tableType: 'NCM',
        version: 'TIPI-2024-BASE',
        source: 'Nomenclatura Comum do Mercosul (itens referenciais base)',
        items: [
          { code: '84713019', description: 'Máquinas automáticas para processamento de dados portáteis' },
          { code: '85176259', description: 'Aparelhos para recepção, conversão e transmissão de dados (roteadores/switches)' },
          { code: '85285220', description: 'Monitores policromáticos de vídeo' },
          { code: '39269090', description: 'Outras obras de plástico e manufaturas industriais' },
          { code: '73181500', description: 'Parafusos e pinos roscados de ferro ou aço' },
        ],
      },
      {
        tableType: 'CEST',
        version: 'CONFAZ-142-2018',
        source: 'Convênio ICMS 142/2018 (exemplos referenciais)',
        items: [
          { code: '2103000', description: 'Máquinas automáticas de processamento de dados portáteis' },
          { code: '2104800', description: 'Monitores e projetores para informática' },
        ],
      },
      {
        tableType: 'SERVICE_LC116',
        version: 'LC-116-2003',
        source: 'Lei Complementar 116/2003 — Lista de Serviços ISS',
        items: [
          { code: '01.01', description: 'Análise e desenvolvimento de sistemas' },
          { code: '01.07', description: 'Suporte técnico em informática, instalação, configuração e manutenção' },
          { code: '14.01', description: 'Lubrificação, limpeza, revisão, conserto e manutenção de equipamentos' },
          { code: '17.01', description: 'Assessoria ou consultoria de qualquer natureza' },
        ],
      },
      {
        tableType: 'REFORM_CLASS_TRIB',
        version: 'EC132-LC214-PREP',
        source: 'Classificação Tributária Preparatória IBS/CBS (LC 214/2025)',
        items: [
          { code: '000001', description: 'Operação tributada integralmente por IBS e CBS (alíquota padrão)' },
          { code: '200001', description: 'Operação com alíquota reduzida (preparatório para regulamento específico)' },
          { code: '410001', description: 'Operação imune/isenta sem incidência de IBS/CBS' },
        ],
      },
    ];

    for (const spec of refSpecs) {
      const table = await prisma.fiscalReferenceTable.upsert({
        where: {
          organizationId_tableType_version: {
            organizationId: org.id,
            tableType: spec.tableType,
            version: spec.version,
          },
        },
        update: {},
        create: {
          organizationId: org.id,
          tableType: spec.tableType,
          version: spec.version,
          source: spec.source,
          validFrom: new Date('2024-01-01T00:00:00Z'),
          status: 'ACTIVE',
        },
      });
      for (const item of spec.items) {
        await prisma.fiscalReferenceItem.upsert({
          where: { tableId_code: { tableId: table.id, code: item.code } },
          update: {},
          create: {
            organizationId: org.id,
            tableId: table.id,
            tableType: spec.tableType,
            code: item.code,
            description: item.description,
            validFrom: new Date('2024-01-01T00:00:00Z'),
          },
        });
      }
    }

    // 3. Ensure Tax Authority partner (idempotent) for AP integration
    const taxPartner =
      (await prisma.businessPartner.findFirst({
        where: { organizationId: org.id, document: '00394460000141' },
      })) ||
      (await prisma.businessPartner.create({
        data: {
          organizationId: org.id,
          isSupplier: true,
          isCustomer: false,
          personType: 'ORGANIZATION',
          legalName: 'Fazenda Pública / Receita Federal e SEFAZ',
          tradeName: 'Fazenda Pública (Guias)',
          document: '00394460000141',
          notes: 'Parceiro fazendário padrão para geração de obrigações fiscais no Contas a Pagar',
        },
      }));

    // 4. Ensure CompanyFiscalProfile & open periods for each active company
    const companies = await prisma.company.findMany({
      where: { organizationId: org.id, deletedAt: null, status: 'ACTIVE' },
    });

    for (const company of companies) {
      const existingProfile = await prisma.companyFiscalProfile.findUnique({
        where: { companyId: company.id },
      });
      if (!existingProfile) {
        const isRj = (company.state || '').toUpperCase() === 'RJ' || company.tradeName.includes('RJ');
        const isSimples = company.tradeName.toLowerCase().includes('beta');
        await prisma.companyFiscalProfile.create({
          data: {
            organizationId: org.id,
            companyId: company.id,
            taxRegime: isSimples ? 'SIMPLES_NACIONAL' : isRj ? 'LUCRO_PRESUMIDO' : 'LUCRO_REAL',
            crt: isSimples ? 1 : 3,
            cnaeCode: '6201501',
            stateRegistration: isRj ? '77112233' : '110042490114',
            municipalRegistration: isRj ? '04112233' : '34567890',
            uf: isRj ? 'RJ' : (company.state || 'SP').toUpperCase(),
            municipalityCode: isRj ? '3304557' : '3550308',
            municipalityName: isRj ? 'Rio de Janeiro' : 'São Paulo',
            environment: 'HOMOLOGATION',
            taxReformMode: 'TRANSITION_COEXISTENCE',
            taxAuthorityPartnerId: taxPartner.id,
          },
        });
      }

      for (const [year, month] of [
        [2026, 11],
        [2026, 12],
      ] as const) {
        const existingPeriod = await prisma.fiscalPeriod.findUnique({
          where: {
            organizationId_companyId_year_month: {
              organizationId: org.id,
              companyId: company.id,
              year,
              month,
            },
          },
        });
        if (!existingPeriod) {
          const p = await prisma.fiscalPeriod.create({
            data: {
              organizationId: org.id,
              companyId: company.id,
              year,
              month,
              code: `${year}-${String(month).padStart(2, '0')}`,
              startDate: new Date(Date.UTC(year, month - 1, 1)),
              endDate: new Date(Date.UTC(year, month, 0)),
              status: 'OPEN',
            },
          });
          await prisma.fiscalPeriodHistory.create({
            data: {
              organizationId: org.id,
              periodId: p.id,
              action: 'OPENED',
              toStatus: 'OPEN',
              reason: 'Abertura inicial do período fiscal 2026',
            },
          });
        }
      }
    }

    // 5. Baseline versioned TaxRules (only created if rule code doesn't exist yet)
    const ruleSpecs = [
      {
        code: 'ICMS-SP-INTERNA-18',
        name: 'ICMS Operação Interna SP (18%)',
        taxType: 'ICMS' as const,
        taxRegime: 'LUCRO_REAL' as const,
        scope: 'INTERNAL' as const,
        originUf: 'SP',
        destUf: 'SP',
        cstOrCsosn: '00',
        ratePercent: '18.0000',
        creditRatePercent: '18.0000',
        generatesCredit: true,
        priority: 50,
        legalBasis: 'RICMS/SP Art. 52, inciso I',
        ruleOrigin: 'LEGISLACAO_ESTADUAL_SP',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'ICMS-INTERESTADUAL-12',
        name: 'ICMS Interestadual Saída SP->SE/S (12%)',
        taxType: 'ICMS' as const,
        taxRegime: 'LUCRO_REAL' as const,
        scope: 'INTERSTATE' as const,
        originUf: 'SP',
        destUf: null,
        cstOrCsosn: '00',
        ratePercent: '12.0000',
        creditRatePercent: '12.0000',
        generatesCredit: true,
        priority: 60,
        legalBasis: 'Resolução do Senado Federal nº 22/1989',
        ruleOrigin: 'LEGISLACAO_CONFAZ',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'ICMS-SIMPLES-SN102',
        name: 'Simples Nacional ICMS Informativo CSOSN 102',
        taxType: 'ICMS' as const,
        taxRegime: 'SIMPLES_NACIONAL' as const,
        scope: null,
        originUf: null,
        destUf: null,
        cstOrCsosn: '102',
        ratePercent: '0.0000',
        creditRatePercent: null,
        generatesCredit: false,
        priority: 40,
        legalBasis: 'LC 123/2006 (recolhimento unificado via DAS/PGDAS-D)',
        ruleOrigin: 'LEGISLACAO_FEDERAL_SN',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'PIS-NAO-CUM-165',
        name: 'PIS Não-Cumulativo Lucro Real (1,65%)',
        taxType: 'PIS' as const,
        taxRegime: 'LUCRO_REAL' as const,
        scope: null,
        originUf: null,
        destUf: null,
        cstOrCsosn: '01',
        ratePercent: '1.6500',
        creditRatePercent: '1.6500',
        generatesCredit: true,
        priority: 50,
        legalBasis: 'Lei nº 10.637/2002 Art. 2º',
        ruleOrigin: 'LEGISLACAO_FEDERAL_RFB',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'COFINS-NAO-CUM-760',
        name: 'COFINS Não-Cumulativo Lucro Real (7,60%)',
        taxType: 'COFINS' as const,
        taxRegime: 'LUCRO_REAL' as const,
        scope: null,
        originUf: null,
        destUf: null,
        cstOrCsosn: '01',
        ratePercent: '7.6000',
        creditRatePercent: '7.6000',
        generatesCredit: true,
        priority: 50,
        legalBasis: 'Lei nº 10.833/2003 Art. 2º',
        ruleOrigin: 'LEGISLACAO_FEDERAL_RFB',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'ISS-SERVICO-SP-2',
        name: 'ISS Prestação de Serviços TI SP (2%)',
        taxType: 'ISS' as const,
        taxRegime: null,
        scope: null,
        originUf: 'SP',
        destUf: null,
        cstOrCsosn: null,
        ratePercent: '2.0000',
        creditRatePercent: null,
        generatesCredit: false,
        priority: 70,
        legalBasis: 'LC 116/2003 / Lei Municipal SP 13.701/2003 Art. 16',
        ruleOrigin: 'LEGISLACAO_MUNICIPAL_SP',
        validFrom: new Date('2024-01-01T00:00:00Z'),
      },
      {
        code: 'IBS-TRANSICAO-2026',
        name: 'IBS Alíquota-Teste Transição 2026 (0,10%)',
        taxType: 'IBS' as const,
        taxRegime: null,
        scope: null,
        originUf: null,
        destUf: null,
        cstOrCsosn: null,
        ratePercent: '0.1000',
        creditRatePercent: '0.1000',
        generatesCredit: true,
        priority: 80,
        legalBasis: 'EC nº 132/2023 e LC nº 214/2025 (ano-teste 2026)',
        ruleOrigin: 'REFORMA_TRIBUTARIA_TRANSICAO_2026',
        validFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        code: 'CBS-TRANSICAO-2026',
        name: 'CBS Alíquota-Teste Transição 2026 (0,90%)',
        taxType: 'CBS' as const,
        taxRegime: null,
        scope: null,
        originUf: null,
        destUf: null,
        cstOrCsosn: null,
        ratePercent: '0.9000',
        creditRatePercent: '0.9000',
        generatesCredit: true,
        priority: 80,
        legalBasis: 'EC nº 132/2023 e LC nº 214/2025 (ano-teste 2026)',
        ruleOrigin: 'REFORMA_TRIBUTARIA_TRANSICAO_2026',
        validFrom: new Date('2026-01-01T00:00:00Z'),
      },
    ];

    for (const r of ruleSpecs) {
      const exists = await prisma.taxRule.findUnique({
        where: { organizationId_code: { organizationId: org.id, code: r.code } },
      });
      if (!exists) {
        const rule = await prisma.taxRule.create({
          data: {
            organizationId: org.id,
            code: r.code,
            name: r.name,
            taxType: r.taxType,
            currentVersion: 1,
            status: 'ACTIVE',
          },
        });
        await prisma.taxRuleVersion.create({
          data: {
            organizationId: org.id,
            ruleId: rule.id,
            version: 1,
            status: 'ACTIVE',
            validFrom: r.validFrom,
            taxRegime: r.taxRegime,
            scope: r.scope,
            originUf: r.originUf,
            destUf: r.destUf,
            cstOrCsosn: r.cstOrCsosn,
            ratePercent: r.ratePercent,
            creditRatePercent: r.creditRatePercent,
            generatesCredit: r.generatesCredit,
            priority: r.priority,
            legalBasis: r.legalBasis,
            ruleOrigin: r.ruleOrigin,
            changeReason: 'Carga inicial normativa CORE Fiscal',
          },
        });
      }
    }
  }

  log('Fiscal baseline & RBAC sync completed without altering existing records.');
}

if (require.main === module) {
  const prisma = new PrismaClient();
  ensureFiscalSeedData(prisma)
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
