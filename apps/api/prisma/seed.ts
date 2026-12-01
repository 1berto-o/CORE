import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { ALL_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '@core/contracts';

const prisma = new PrismaClient();

async function upsertPermission(code: string) {
  const [module, action] = code.split('.');
  return prisma.permission.upsert({
    where: { code },
    update: {},
    create: { code, module, action, description: code },
  });
}

async function main() {
  if (process.env.SEED_ENABLED === 'false') {
    console.log('Seed disabled');
    return;
  }

  console.log('Seeding CORE demo data (idempotent)...');

  for (const code of ALL_PERMISSIONS) {
    await upsertPermission(code);
  }
  const allPerms = await prisma.permission.findMany();

  // --- Organization A (primary demo) ---
  const orgA = await prisma.organization.upsert({
    where: { slug: 'acme-demo' },
    update: { name: 'ACME Demonstração', status: 'ACTIVE' },
    create: {
      name: 'ACME Demonstração',
      slug: 'acme-demo',
      legalName: 'ACME Tecnologia LTDA',
      document: '11222333000181',
      settings: { timezone: 'America/Sao_Paulo', locale: 'pt-BR', currency: 'BRL' },
    },
  });

  // --- Organization B (isolation demo) ---
  const orgB = await prisma.organization.upsert({
    where: { slug: 'beta-isolada' },
    update: { name: 'Beta Isolada', status: 'ACTIVE' },
    create: {
      name: 'Beta Isolada',
      slug: 'beta-isolada',
      legalName: 'Beta Comércio LTDA',
      document: '44555666000199',
    },
  });

  async function ensureRole(
    organizationId: string | null,
    code: string,
    name: string,
    permissionCodes: string[],
    isSystem = true,
  ) {
    let role = await prisma.role.findFirst({ where: { organizationId, code } });
    if (!role) {
      role = await prisma.role.create({
        data: { organizationId, code, name, isSystem, description: name },
      });
    }
    const wanted = allPerms.filter((p) => permissionCodes.includes(p.code));
    for (const p of wanted) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } },
        update: {},
        create: { roleId: role.id, permissionId: p.id },
      });
    }
    return role;
  }

  const orgAdminPerms = ALL_PERMISSIONS;
  const companyAdminPerms = [
    PERMISSIONS.COMPANIES_READ,
    PERMISSIONS.COMPANIES_UPDATE,
    PERMISSIONS.BRANCHES_READ,
    PERMISSIONS.BRANCHES_CREATE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.BRANCHES_DISABLE,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_CREATE,
    PERMISSIONS.USERS_UPDATE,
    PERMISSIONS.ROLES_READ,
    PERMISSIONS.SETTINGS_READ,
    PERMISSIONS.SETTINGS_MANAGE,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.FILES_READ,
    PERMISSIONS.FILES_UPLOAD,
    PERMISSIONS.DASHBOARD_READ,
  ];
  const viewerPerms = [
    PERMISSIONS.ORGANIZATIONS_READ,
    PERMISSIONS.COMPANIES_READ,
    PERMISSIONS.BRANCHES_READ,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.ROLES_READ,
    PERMISSIONS.SETTINGS_READ,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.FILES_READ,
    PERMISSIONS.DASHBOARD_READ,
  ];

  const roleOrgAdminA = await ensureRole(orgA.id, SYSTEM_ROLES.ORG_ADMIN, 'Administrador da Organização', orgAdminPerms);
  const roleCompanyAdminA = await ensureRole(
    orgA.id,
    SYSTEM_ROLES.COMPANY_ADMIN,
    'Administrador de Empresa',
    companyAdminPerms,
  );
  const roleViewerA = await ensureRole(orgA.id, SYSTEM_ROLES.VIEWER, 'Visualizador', viewerPerms);
  const roleOrgAdminB = await ensureRole(orgB.id, SYSTEM_ROLES.ORG_ADMIN, 'Administrador da Organização', orgAdminPerms);

  async function ensureCompany(
    organizationId: string,
    document: string,
    legalName: string,
    tradeName: string,
  ) {
    const existing = await prisma.company.findFirst({ where: { organizationId, document } });
    if (existing) return existing;
    return prisma.company.create({
      data: {
        organizationId,
        document,
        legalName,
        tradeName,
        email: 'contato@demo.local',
        phone: '+55 11 4000-0000',
        city: 'São Paulo',
        state: 'SP',
        country: 'BR',
      },
    });
  }

  const companyA1 = await ensureCompany(orgA.id, '11222333000181', 'ACME Matriz SP LTDA', 'ACME SP');
  const companyA2 = await ensureCompany(orgA.id, '11222333000262', 'ACME Filial RJ LTDA', 'ACME RJ');
  const companyB1 = await ensureCompany(orgB.id, '44555666000199', 'Beta Comércio LTDA', 'Beta');

  async function ensureBranch(
    organizationId: string,
    companyId: string,
    code: string,
    name: string,
    isHeadquarters = false,
  ) {
    const existing = await prisma.branch.findFirst({ where: { companyId, code } });
    if (existing) return existing;
    return prisma.branch.create({
      data: {
        organizationId,
        companyId,
        code,
        name,
        isHeadquarters,
        city: 'São Paulo',
        state: 'SP',
      },
    });
  }

  const branchA1HQ = await ensureBranch(orgA.id, companyA1.id, 'HQ', 'Sede SP', true);
  const branchA1Ops = await ensureBranch(orgA.id, companyA1.id, 'OPS', 'Operações SP');
  const branchA2HQ = await ensureBranch(orgA.id, companyA2.id, 'HQ', 'Sede RJ', true);
  const branchB1HQ = await ensureBranch(orgB.id, companyB1.id, 'HQ', 'Sede Beta', true);

  const passwordHash = await argon2.hash(process.env.SEED_ADMIN_PASSWORD || 'CoreAdmin!2024', {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
  });

  async function ensureUser(email: string, name: string) {
    return prisma.user.upsert({
      where: { email },
      update: { name, status: 'ACTIVE', passwordHash },
      create: { email, name, passwordHash, status: 'ACTIVE' },
    });
  }

  const admin = await ensureUser(process.env.SEED_ADMIN_EMAIL || 'admin@core.local', 'Administrador CORE');
  const companyAdmin = await ensureUser('empresa@core.local', 'Admin Empresa ACME');
  const viewer = await ensureUser('viewer@core.local', 'Visualizador ACME');
  const betaAdmin = await ensureUser('admin@beta.local', 'Admin Beta');

  async function ensureOrgMembership(organizationId: string, userId: string, isDefault = false) {
    await prisma.organizationMembership.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      update: { status: 'ACTIVE', isDefault },
      create: { organizationId, userId, status: 'ACTIVE', isDefault },
    });
  }

  async function ensureCompanyMembership(organizationId: string, companyId: string, userId: string) {
    await prisma.companyMembership.upsert({
      where: { companyId_userId: { companyId, userId } },
      update: { status: 'ACTIVE' },
      create: { organizationId, companyId, userId, status: 'ACTIVE' },
    });
  }

  async function ensureBranchMembership(
    organizationId: string,
    companyId: string,
    branchId: string,
    userId: string,
  ) {
    await prisma.branchMembership.upsert({
      where: { branchId_userId: { branchId, userId } },
      update: { status: 'ACTIVE' },
      create: { organizationId, companyId, branchId, userId, status: 'ACTIVE' },
    });
  }

  async function ensureUserRole(
    organizationId: string,
    userId: string,
    roleId: string,
    companyId?: string,
    branchId?: string,
  ) {
    const existing = await prisma.userRole.findFirst({
      where: {
        organizationId,
        userId,
        roleId,
        companyId: companyId ?? null,
        branchId: branchId ?? null,
      },
    });
    if (!existing) {
      await prisma.userRole.create({
        data: {
          organizationId,
          userId,
          roleId,
          companyId: companyId ?? null,
          branchId: branchId ?? null,
        },
      });
    }
  }

  // Admin ACME — full org
  await ensureOrgMembership(orgA.id, admin.id, true);
  await ensureCompanyMembership(orgA.id, companyA1.id, admin.id);
  await ensureCompanyMembership(orgA.id, companyA2.id, admin.id);
  await ensureBranchMembership(orgA.id, companyA1.id, branchA1HQ.id, admin.id);
  await ensureBranchMembership(orgA.id, companyA1.id, branchA1Ops.id, admin.id);
  await ensureBranchMembership(orgA.id, companyA2.id, branchA2HQ.id, admin.id);
  await ensureUserRole(orgA.id, admin.id, roleOrgAdminA.id);

  // Company admin — company A1 only
  await ensureOrgMembership(orgA.id, companyAdmin.id);
  await ensureCompanyMembership(orgA.id, companyA1.id, companyAdmin.id);
  await ensureBranchMembership(orgA.id, companyA1.id, branchA1HQ.id, companyAdmin.id);
  await ensureUserRole(orgA.id, companyAdmin.id, roleCompanyAdminA.id, companyA1.id);

  // Viewer
  await ensureOrgMembership(orgA.id, viewer.id);
  await ensureCompanyMembership(orgA.id, companyA1.id, viewer.id);
  await ensureBranchMembership(orgA.id, companyA1.id, branchA1HQ.id, viewer.id);
  await ensureUserRole(orgA.id, viewer.id, roleViewerA.id);

  // Beta admin — isolated org
  await ensureOrgMembership(orgB.id, betaAdmin.id, true);
  await ensureCompanyMembership(orgB.id, companyB1.id, betaAdmin.id);
  await ensureBranchMembership(orgB.id, companyB1.id, branchB1HQ.id, betaAdmin.id);
  await ensureUserRole(orgB.id, betaAdmin.id, roleOrgAdminB.id);

  // Default settings
  await prisma.setting.upsert({
    where: {
      scope_organizationId_companyId_branchId_userId_key: {
        scope: 'organization',
        organizationId: orgA.id,
        companyId: null as unknown as string,
        branchId: null as unknown as string,
        userId: null as unknown as string,
        key: 'locale',
      },
    },
    update: { value: { locale: 'pt-BR', timezone: 'America/Sao_Paulo', currency: 'BRL' } },
    create: {
      scope: 'organization',
      organizationId: orgA.id,
      key: 'locale',
      value: { locale: 'pt-BR', timezone: 'America/Sao_Paulo', currency: 'BRL' },
    },
  }).catch(async () => {
    // Unique with nulls can be tricky — fallback create-if-missing
    const found = await prisma.setting.findFirst({
      where: { organizationId: orgA.id, scope: 'organization', key: 'locale' },
    });
    if (!found) {
      await prisma.setting.create({
        data: {
          scope: 'organization',
          organizationId: orgA.id,
          key: 'locale',
          value: { locale: 'pt-BR', timezone: 'America/Sao_Paulo', currency: 'BRL' },
        },
      });
    }
  });

  // --- Commercial domain (EXECUÇÃO 02) ---
  const { Prisma } = await import('@prisma/client');
  const dec = (v: string | number) => new Prisma.Decimal(v);

  async function ensureUnit(code: string, name: string, symbol?: string) {
    const existing = await prisma.unitOfMeasure.findFirst({ where: { organizationId: orgA.id, code } });
    if (existing) return existing;
    return prisma.unitOfMeasure.create({
      data: { organizationId: orgA.id, code, name, symbol, allowsDecimals: code !== 'UN' },
    });
  }
  const unitUN = await ensureUnit('UN', 'Unidade', 'un');
  const unitKG = await ensureUnit('KG', 'Quilograma', 'kg');
  const unitHR = await ensureUnit('HR', 'Hora', 'h');
  const unitSV = await ensureUnit('SV', 'Serviço', 'sv');

  async function ensureCategory(code: string, name: string, parentId?: string) {
    const existing = await prisma.productCategory.findFirst({ where: { organizationId: orgA.id, code } });
    if (existing) return existing;
    return prisma.productCategory.create({
      data: { organizationId: orgA.id, code, name, parentId },
    });
  }
  const catHardware = await ensureCategory('HW', 'Hardware');
  const catServices = await ensureCategory('SV', 'Serviços');
  await ensureCategory('HW-PC', 'Computadores', catHardware.id);

  async function ensureItem(data: {
    type: 'PRODUCT' | 'SERVICE';
    code: string;
    name: string;
    unitId: string;
    categoryId?: string;
    referencePrice: string;
    sku?: string;
  }) {
    const existing = await prisma.catalogItem.findFirst({
      where: { organizationId: orgA.id, code: data.code },
    });
    if (existing) return existing;
    return prisma.catalogItem.create({
      data: {
        organizationId: orgA.id,
        type: data.type,
        code: data.code,
        sku: data.sku,
        name: data.name,
        unitId: data.unitId,
        categoryId: data.categoryId,
        referencePrice: dec(data.referencePrice),
      },
    });
  }
  const productNotebook = await ensureItem({
    type: 'PRODUCT', code: 'NB-14', name: 'Notebook 14"', unitId: unitUN.id,
    categoryId: catHardware.id, referencePrice: '3500.0000', sku: 'SKU-NB14',
  });
  const productMouse = await ensureItem({
    type: 'PRODUCT', code: 'MS-01', name: 'Mouse óptico', unitId: unitUN.id,
    categoryId: catHardware.id, referencePrice: '89.9000', sku: 'SKU-MS01',
  });
  const serviceSupport = await ensureItem({
    type: 'SERVICE', code: 'SUP-H', name: 'Suporte técnico (hora)', unitId: unitHR.id,
    categoryId: catServices.id, referencePrice: '180.0000',
  });
  await ensureItem({
    type: 'SERVICE', code: 'IMPL', name: 'Implantação de sistema', unitId: unitSV.id,
    categoryId: catServices.id, referencePrice: '2500.0000',
  });

  let priceList = await prisma.priceList.findFirst({
    where: { organizationId: orgA.id, name: 'Tabela Padrão ACME' },
  });
  if (!priceList) {
    priceList = await prisma.priceList.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        name: 'Tabela Padrão ACME',
        currency: 'BRL',
        validFrom: new Date('2024-01-01T00:00:00Z'),
        items: {
          create: [
            { catalogItemId: productNotebook.id, unitPrice: dec('3400.0000'), minQuantity: dec(1) },
            { catalogItemId: productMouse.id, unitPrice: dec('79.9000'), minQuantity: dec(1) },
            { catalogItemId: serviceSupport.id, unitPrice: dec('170.0000'), minQuantity: dec(1) },
          ],
        },
      },
    });
  }

  async function ensurePaymentTerm(code: string, name: string, kind: 'CASH' | 'INSTALLMENTS', schedule: Array<{ sequence: number; daysOffset: number; percent: string }>) {
    const existing = await prisma.paymentTerm.findFirst({ where: { organizationId: orgA.id, code } });
    if (existing) return existing;
    return prisma.paymentTerm.create({
      data: {
        organizationId: orgA.id,
        code,
        name,
        kind,
        installments: schedule.length,
        schedule: { create: schedule.map((s) => ({ ...s, percent: dec(s.percent) })) },
      },
    });
  }
  const termCash = await ensurePaymentTerm('AVISTA', 'À vista', 'CASH', [
    { sequence: 1, daysOffset: 0, percent: '100' },
  ]);
  const term30_60 = await ensurePaymentTerm('30_60', '30/60 dias', 'INSTALLMENTS', [
    { sequence: 1, daysOffset: 30, percent: '50' },
    { sequence: 2, daysOffset: 60, percent: '50' },
  ]);

  async function ensurePartner(input: {
    document: string;
    personType: 'INDIVIDUAL' | 'ORGANIZATION';
    legalName: string;
    isCustomer?: boolean;
    isSupplier?: boolean;
    tradeName?: string;
  }) {
    const existing = await prisma.businessPartner.findFirst({
      where: { organizationId: orgA.id, document: input.document },
    });
    if (existing) {
      return prisma.businessPartner.update({
        where: { id: existing.id },
        data: {
          isCustomer: input.isCustomer ?? existing.isCustomer,
          isSupplier: input.isSupplier ?? existing.isSupplier,
          status: 'ACTIVE',
        },
      });
    }
    return prisma.businessPartner.create({
      data: {
        organizationId: orgA.id,
        document: input.document,
        personType: input.personType,
        legalName: input.legalName,
        tradeName: input.tradeName,
        fullName: input.personType === 'INDIVIDUAL' ? input.legalName : null,
        isCustomer: !!input.isCustomer,
        isSupplier: !!input.isSupplier,
        email: 'contato@demo.local',
        addresses: {
          create: [{ type: 'PRIMARY', isPrimary: true, city: 'São Paulo', state: 'SP', street: 'Rua Demo', number: '100' }],
        },
        contacts: {
          create: [{ type: 'COMMERCIAL', name: 'Contato Principal', isPrimary: true, email: 'contato@demo.local' }],
        },
      },
    });
  }

  const customerPF = await ensurePartner({
    document: '52998224725',
    personType: 'INDIVIDUAL',
    legalName: 'Maria Silva',
    isCustomer: true,
  });
  const customerPJ = await ensurePartner({
    document: '60746948000112',
    personType: 'ORGANIZATION',
    legalName: 'Cliente Industrial LTDA',
    tradeName: 'Cliente Industrial',
    isCustomer: true,
  });
  const supplierPJ = await ensurePartner({
    document: '34028316000103',
    personType: 'ORGANIZATION',
    legalName: 'Fornecedor Peças SA',
    tradeName: 'Fornecedor Peças',
    isSupplier: true,
  });
  const bothPartner = await ensurePartner({
    document: '11222333000181',
    personType: 'ORGANIZATION',
    legalName: 'Parceiro Dual LTDA',
    tradeName: 'Parceiro Dual',
    isCustomer: true,
    isSupplier: true,
  });

  // Beta isolation partner
  const betaPartner = await prisma.businessPartner.findFirst({
    where: { organizationId: orgB.id, document: '60746948000112' },
  });
  if (!betaPartner) {
    await prisma.businessPartner.create({
      data: {
        organizationId: orgB.id,
        document: '60746948000112',
        personType: 'ORGANIZATION',
        legalName: 'Cliente Beta LTDA',
        isCustomer: true,
      },
    });
  }

  // Sample quotation + order (idempotent by number)
  let draftQuote = await prisma.quotation.findFirst({
    where: { organizationId: orgA.id, companyId: companyA1.id, number: 'ORC-000001' },
  });
  if (!draftQuote) {
    draftQuote = await prisma.quotation.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        branchId: branchA1HQ.id,
        partnerId: customerPJ.id,
        number: 'ORC-000001',
        status: 'DRAFT',
        priceListId: priceList.id,
        paymentTermId: termCash.id,
        validUntil: new Date(Date.now() + 30 * 86400000),
        discountPercent: dec(0),
        discountAmount: dec(0),
        subtotalAmount: dec('3400.0000'),
        totalAmount: dec('3400.0000'),
        partnerSnapshot: { id: customerPJ.id, legalName: customerPJ.legalName },
        paymentSnapshot: { code: termCash.code },
        createdById: admin.id,
        items: {
          create: [{
            lineNumber: 1,
            catalogItemId: productNotebook.id,
            itemCode: productNotebook.code,
            itemName: productNotebook.name,
            itemType: 'PRODUCT',
            unitCode: 'UN',
            quantity: dec(1),
            unitPrice: dec('3400.0000'),
            discountPercent: dec(0),
            lineTotal: dec('3400.0000'),
          }],
        },
        history: { create: { toStatus: 'DRAFT', actorUserId: admin.id, reason: 'seed' } },
      },
    });
    await prisma.documentSequence.upsert({
      where: {
        organizationId_companyId_docType: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          docType: 'QUOTATION',
        },
      },
      create: { organizationId: orgA.id, companyId: companyA1.id, docType: 'QUOTATION', prefix: 'ORC', nextNumber: 2 },
      update: { nextNumber: 2 },
    });
  }

  let approvedQuote = await prisma.quotation.findFirst({
    where: { organizationId: orgA.id, companyId: companyA1.id, number: 'ORC-000002' },
  });
  if (!approvedQuote) {
    approvedQuote = await prisma.quotation.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        branchId: branchA1HQ.id,
        partnerId: customerPF.id,
        number: 'ORC-000002',
        status: 'APPROVED',
        priceListId: priceList.id,
        paymentTermId: term30_60.id,
        validUntil: new Date(Date.now() + 15 * 86400000),
        subtotalAmount: dec('429.9000'),
        totalAmount: dec('429.9000'),
        partnerSnapshot: { id: customerPF.id, legalName: customerPF.legalName },
        paymentSnapshot: { code: term30_60.code },
        createdById: admin.id,
        items: {
          create: [
            {
              lineNumber: 1, catalogItemId: productMouse.id, itemCode: productMouse.code, itemName: productMouse.name,
              itemType: 'PRODUCT', unitCode: 'UN', quantity: dec(1), unitPrice: dec('79.9000'),
              discountPercent: dec(0), lineTotal: dec('79.9000'),
            },
            {
              lineNumber: 2, catalogItemId: serviceSupport.id, itemCode: serviceSupport.code, itemName: serviceSupport.name,
              itemType: 'SERVICE', unitCode: 'HR', quantity: dec(2), unitPrice: dec('175.0000'),
              discountPercent: dec(0), lineTotal: dec('350.0000'),
            },
          ],
        },
        history: {
          create: [
            { toStatus: 'DRAFT', actorUserId: admin.id, reason: 'seed' },
            { fromStatus: 'DRAFT', toStatus: 'PENDING_APPROVAL', actorUserId: admin.id },
            { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', actorUserId: admin.id },
          ],
        },
      },
    });
    await prisma.documentSequence.upsert({
      where: {
        organizationId_companyId_docType: {
          organizationId: orgA.id, companyId: companyA1.id, docType: 'QUOTATION',
        },
      },
      create: { organizationId: orgA.id, companyId: companyA1.id, docType: 'QUOTATION', prefix: 'ORC', nextNumber: 3 },
      update: { nextNumber: 3 },
    });
  }

  let confirmedOrder = await prisma.salesOrder.findFirst({
    where: { organizationId: orgA.id, companyId: companyA1.id, number: 'PV-000001' },
  });
  if (!confirmedOrder) {
    confirmedOrder = await prisma.salesOrder.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        branchId: branchA1HQ.id,
        partnerId: bothPartner.id,
        number: 'PV-000001',
        status: 'CONFIRMED',
        paymentTermId: termCash.id,
        subtotalAmount: dec('170.0000'),
        totalAmount: dec('170.0000'),
        partnerSnapshot: { id: bothPartner.id, legalName: bothPartner.legalName },
        paymentSnapshot: { code: termCash.code },
        createdById: admin.id,
        confirmedAt: new Date(),
        items: {
          create: [{
            lineNumber: 1, catalogItemId: serviceSupport.id, itemCode: serviceSupport.code, itemName: serviceSupport.name,
            itemType: 'SERVICE', unitCode: 'HR', quantity: dec(1), unitPrice: dec('170.0000'),
            discountPercent: dec(0), lineTotal: dec('170.0000'),
          }],
        },
        history: {
          create: [
            { toStatus: 'DRAFT', actorUserId: admin.id },
            { fromStatus: 'DRAFT', toStatus: 'PENDING_APPROVAL', actorUserId: admin.id },
            { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', actorUserId: admin.id },
            { fromStatus: 'APPROVED', toStatus: 'CONFIRMED', actorUserId: admin.id },
          ],
        },
      },
    });
    await prisma.documentSequence.upsert({
      where: {
        organizationId_companyId_docType: {
          organizationId: orgA.id, companyId: companyA1.id, docType: 'SALES_ORDER',
        },
      },
      create: { organizationId: orgA.id, companyId: companyA1.id, docType: 'SALES_ORDER', prefix: 'PV', nextNumber: 2 },
      update: { nextNumber: 2 },
    });
  }

  void unitKG;
  void supplierPJ;
  void draftQuote;
  void approvedQuote;
  void confirmedOrder;


  // --- Inventory / Purchasing / Fulfillment (EXECUÇÃO 03) ---
  let warehouseMain = await prisma.warehouse.findFirst({
    where: { organizationId: orgA.id, code: 'WH-SP' },
  });
  if (!warehouseMain) {
    warehouseMain = await prisma.warehouse.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        branchId: branchA1HQ.id,
        code: 'WH-SP',
        name: 'Armazém SP',
        isDefault: true,
        city: 'São Paulo',
        state: 'SP',
        locations: {
          create: [
            { organizationId: orgA.id, code: 'REC', name: 'Recebimento', kind: 'RECEIVING' },
            { organizationId: orgA.id, code: 'STG', name: 'Armazenagem', kind: 'STORAGE' },
            { organizationId: orgA.id, code: 'SHP', name: 'Expedição', kind: 'SHIPPING' },
            { organizationId: orgA.id, code: 'QUA', name: 'Quarentena', kind: 'QUARANTINE' },
          ],
        },
      },
      include: { locations: true },
    });
  }
  let warehouseRJ = await prisma.warehouse.findFirst({ where: { organizationId: orgA.id, code: 'WH-RJ' } });
  if (!warehouseRJ) {
    warehouseRJ = await prisma.warehouse.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA2.id,
        code: 'WH-RJ',
        name: 'Armazém RJ',
        city: 'Rio de Janeiro',
        state: 'RJ',
        locations: {
          create: [
            { organizationId: orgA.id, code: 'REC', name: 'Recebimento', kind: 'RECEIVING' },
            { organizationId: orgA.id, code: 'STG', name: 'Armazenagem', kind: 'STORAGE' },
            { organizationId: orgA.id, code: 'SHP', name: 'Expedição', kind: 'SHIPPING' },
            { organizationId: orgA.id, code: 'QUA', name: 'Quarentena', kind: 'QUARANTINE' },
          ],
        },
      },
    });
  }

  const locSP = await prisma.warehouseLocation.findFirst({
    where: { warehouseId: warehouseMain.id, code: 'STG' },
  });

  if (productNotebook && locSP) {
    await prisma.catalogItem.update({
      where: { id: productNotebook.id },
      data: { minStockQty: dec('5'), avgUnitCost: dec('2800') },
    });
    const bal = await prisma.stockBalance.findUnique({
      where: {
        warehouseId_locationId_catalogItemId: {
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productNotebook.id,
        },
      },
    });
    if (!bal) {
      await prisma.stockBalance.create({
        data: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productNotebook.id,
          onHand: dec('20'),
          reserved: dec(0),
          blocked: dec(0),
          avgUnitCost: dec('2800'),
        },
      });
      await prisma.stockMovement.create({
        data: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productNotebook.id,
          type: 'RECEIPT',
          quantity: dec('20'),
          unitCost: dec('2800'),
          resultingOnHand: dec('20'),
          resultingReserved: dec(0),
          resultingBlocked: dec(0),
          sourceDocType: 'SEED',
          reason: 'Saldo inicial demonstrativo',
          actorUserId: admin.id,
          idempotencyKey: `seed-bal:${productNotebook.id}`,
        },
      });
    }
  }

  if (productMouse && locSP) {
    const balM = await prisma.stockBalance.findUnique({
      where: {
        warehouseId_locationId_catalogItemId: {
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productMouse.id,
        },
      },
    });
    if (!balM) {
      await prisma.stockBalance.create({
        data: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productMouse.id,
          onHand: dec('100'),
          reserved: dec(0),
          blocked: dec(0),
          avgUnitCost: dec('45'),
        },
      });
      await prisma.stockMovement.create({
        data: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          warehouseId: warehouseMain.id,
          locationId: locSP.id,
          catalogItemId: productMouse.id,
          type: 'RECEIPT',
          quantity: dec('100'),
          unitCost: dec('45'),
          resultingOnHand: dec('100'),
          resultingReserved: dec(0),
          resultingBlocked: dec(0),
          sourceDocType: 'SEED',
          reason: 'Saldo inicial demonstrativo',
          actorUserId: admin.id,
          idempotencyKey: `seed-bal:${productMouse.id}`,
        },
      });
    }
  }

  let draftPO = await prisma.purchaseOrder.findFirst({
    where: { organizationId: orgA.id, number: 'PC-000001' },
  });
  if (!draftPO && productNotebook && supplierPJ) {
    draftPO = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        branchId: branchA1HQ.id,
        partnerId: supplierPJ.id,
        number: 'PC-000001',
        status: 'SENT',
        subtotalAmount: dec('5600'),
        totalAmount: dec('5600'),
        partnerSnapshot: { legalName: supplierPJ.legalName, document: supplierPJ.document },
        paymentSnapshot: {},
        createdById: admin.id,
        items: {
          create: [{
            lineNumber: 1,
            catalogItemId: productNotebook.id,
            itemCode: productNotebook.code,
            itemName: productNotebook.name,
            itemType: 'PRODUCT',
            unitCode: 'UN',
            quantity: dec('2'),
            unitPrice: dec('2800'),
            discountPercent: dec(0),
            lineTotal: dec('5600'),
          }],
        },
        history: {
          create: [
            { toStatus: 'DRAFT', actorUserId: admin.id },
            { fromStatus: 'DRAFT', toStatus: 'PENDING_APPROVAL', actorUserId: admin.id },
            { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', actorUserId: admin.id },
            { fromStatus: 'APPROVED', toStatus: 'SENT', actorUserId: admin.id },
          ],
        },
      },
    });
    await prisma.documentSequence.upsert({
      where: {
        organizationId_companyId_docType: {
          organizationId: orgA.id, companyId: companyA1.id, docType: 'PURCHASE_ORDER',
        },
      },
      create: { organizationId: orgA.id, companyId: companyA1.id, docType: 'PURCHASE_ORDER', prefix: 'PC', nextNumber: 2 },
      update: { nextNumber: 2 },
    });
  }

  void warehouseRJ;
  void draftPO;

  // --- Finance demo cadastros ---
  const cashAcc = await prisma.financeAccount.upsert({
    where: { organizationId_code: { organizationId: orgA.id, code: 'CX-01' } },
    update: { name: 'Caixa Matriz', status: 'ACTIVE' },
    create: {
      organizationId: orgA.id,
      companyId: companyA1.id,
      branchId: branchA1HQ.id,
      code: 'CX-01',
      name: 'Caixa Matriz',
      type: 'CASH',
      openingBalance: dec('5000'),
      currentBalance: dec('5000'),
    },
  });
  const bankAcc = await prisma.financeAccount.upsert({
    where: { organizationId_code: { organizationId: orgA.id, code: 'BB-01' } },
    update: { name: 'Banco Brasil Conta Corrente', status: 'ACTIVE' },
    create: {
      organizationId: orgA.id,
      companyId: companyA1.id,
      branchId: branchA1HQ.id,
      code: 'BB-01',
      name: 'Banco Brasil Conta Corrente',
      type: 'BANK',
      institution: 'Banco do Brasil',
      openingBalance: dec('25000'),
      currentBalance: dec('25000'),
    },
  });
  for (const [code, name, kind] of [
    ['REC-VENDAS', 'Receitas de vendas', 'income'],
    ['DESP-COMPRAS', 'Compras de mercadorias', 'expense'],
    ['DESP-TARIFAS', 'Tarifas bancárias', 'expense'],
  ] as const) {
    await prisma.financeCategory.upsert({
      where: { organizationId_code: { organizationId: orgA.id, code } },
      update: { name, kind },
      create: { organizationId: orgA.id, code, name, kind },
    });
  }
  await prisma.costCenter.upsert({
    where: { organizationId_code: { organizationId: orgA.id, code: 'CC-COM' } },
    update: { name: 'Comercial' },
    create: { organizationId: orgA.id, companyId: companyA1.id, code: 'CC-COM', name: 'Comercial' },
  });
  await prisma.costCenter.upsert({
    where: { organizationId_code: { organizationId: orgA.id, code: 'CC-OPS' } },
    update: { name: 'Operações' },
    create: { organizationId: orgA.id, companyId: companyA1.id, code: 'CC-OPS', name: 'Operações' },
  });
  // Opening balance ledger lines (idempotent)
  for (const [acc, key, amt] of [
    [cashAcc, `fin-open:${cashAcc.id}`, '5000'],
    [bankAcc, `fin-open:${bankAcc.id}`, '25000'],
  ] as const) {
    const existing = await prisma.financeMovement.findUnique({ where: { idempotencyKey: key } });
    if (!existing) {
      await prisma.financeMovement.create({
        data: {
          organizationId: orgA.id,
          companyId: companyA1.id,
          financeAccountId: acc.id,
          type: 'IN',
          amount: dec(amt),
          resultingBalance: dec(amt),
          postedAt: new Date(),
          sourceDocType: 'OPENING_BALANCE',
          sourceDocId: acc.id,
          description: 'Saldo inicial',
          actorUserId: admin.id,
          idempotencyKey: key,
        },
      });
    }
  }
  await prisma.setting.upsert({
    where: {
      scope_organizationId_companyId_branchId_userId_key: {
        scope: 'organization',
        organizationId: orgA.id,
        companyId: null as unknown as string,
        branchId: null as unknown as string,
        userId: null as unknown as string,
        key: 'finance.recognition',
      },
    },
    update: {
      value: {
        apOn: 'goods_receipt_confirmed',
        arOn: 'shipment_confirmed',
        notes: 'Execução 04 — operacional; faturamento futuro substitui AR',
      },
    },
    create: {
      scope: 'organization',
      organizationId: orgA.id,
      key: 'finance.recognition',
      value: {
        apOn: 'goods_receipt_confirmed',
        arOn: 'shipment_confirmed',
        notes: 'Execução 04 — operacional; faturamento futuro substitui AR',
      },
    },
  }).catch(async () => {
    const found = await prisma.setting.findFirst({
      where: { organizationId: orgA.id, scope: 'organization', key: 'finance.recognition' },
    });
    if (!found) {
      await prisma.setting.create({
        data: {
          scope: 'organization',
          organizationId: orgA.id,
          key: 'finance.recognition',
          value: { apOn: 'goods_receipt_confirmed', arOn: 'shipment_confirmed' },
        },
      });
    }
  });

  // --- Production / Engineering demo (EXECUÇÃO 05): minimal work center + approved BOM ---
  const demoWorkCenter = await prisma.workCenter.upsert({
    where: { organizationId_code: { organizationId: orgA.id, code: 'WC-ASM' } },
    update: {},
    create: {
      organizationId: orgA.id,
      companyId: companyA1.id,
      code: 'WC-ASM',
      name: 'Montagem e Kitting',
      description: 'Centro de trabalho demo',
      capacityPerHour: dec('20'),
      costPerHour: dec('45'),
      calendarJson: { hoursPerDay: 8, workDays: [1, 2, 3, 4, 5] },
    },
  });
  const kitItem = await ensureItem({
    type: 'PRODUCT', code: 'KIT-MS2', name: 'Kit 2 mouses ópticos', unitId: unitUN.id,
    categoryId: catHardware.id, referencePrice: '169.9000', sku: 'SKU-KITMS2',
  });
  const demoBom = await prisma.bomHeader.findFirst({
    where: { organizationId: orgA.id, companyId: companyA1.id, code: 'BOM-KIT-MS2', version: 1 },
  });
  if (!demoBom) {
    await prisma.bomHeader.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        catalogItemId: kitItem.id,
        code: 'BOM-KIT-MS2',
        name: 'Kit 2 mouses ópticos',
        version: 1,
        revision: 'A',
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedById: admin.id,
        createdById: admin.id,
        items: {
          create: [{ lineNumber: 1, componentItemId: productMouse.id, quantity: dec('2'), unitCode: 'UN' }],
        },
        history: { create: [{ toStatus: 'APPROVED', reason: 'seed', actorUserId: admin.id }] },
      },
    });
  }
  const demoRouting = await prisma.routingHeader.findFirst({
    where: { organizationId: orgA.id, companyId: companyA1.id, code: 'ROT-KIT-MS2', version: 1 },
  });
  if (!demoRouting) {
    await prisma.routingHeader.create({
      data: {
        organizationId: orgA.id,
        companyId: companyA1.id,
        catalogItemId: kitItem.id,
        code: 'ROT-KIT-MS2',
        name: 'Roteiro kit 2 mouses',
        operations: {
          create: [{
            sequence: 10, code: 'OP010', name: 'Montagem do kit', workCenterId: demoWorkCenter.id,
            setupMinutes: dec('5'), runMinutesPerUnit: dec('2'),
          }],
        },
      },
    });
  }

  // --- CRM (Execução 07): default pipeline + close reasons ---
  async function ensureCrmPipeline(organizationId: string, companyId: string) {
    let pipeline = await prisma.crmSalesPipeline.findFirst({
      where: { organizationId, code: 'DEFAULT' },
    });
    if (!pipeline) {
      pipeline = await prisma.crmSalesPipeline.create({
        data: {
          organizationId,
          companyId,
          code: 'DEFAULT',
          name: 'Pipeline padrão de vendas',
          isDefault: true,
          active: true,
          stages: {
            create: [
              { code: 'PROSPECT', name: 'Prospecção', sequence: 10, winProbability: dec('10'), isInitial: true },
              { code: 'QUALIFY', name: 'Qualificação', sequence: 20, winProbability: dec('25') },
              { code: 'PROPOSAL', name: 'Proposta', sequence: 30, winProbability: dec('50') },
              { code: 'NEGOTIATE', name: 'Negociação', sequence: 40, winProbability: dec('75') },
              { code: 'WON', name: 'Ganho', sequence: 50, winProbability: dec('100'), isWon: true },
              { code: 'LOST', name: 'Perdido', sequence: 60, winProbability: dec('0'), isLost: true },
            ],
          },
        },
      });
    }
    return pipeline;
  }
  for (const [org, company] of [
    [orgA, companyA1],
    [orgB, companyB1],
  ] as const) {
    await ensureCrmPipeline(org.id, company.id);
    for (const [type, code, name] of [
      ['WIN', 'PRICE', 'Melhor preço'],
      ['WIN', 'RELATIONSHIP', 'Relacionamento'],
      ['LOSS', 'PRICE', 'Preço alto'],
      ['LOSS', 'TIMING', 'Timing inadequado'],
    ] as const) {
      await prisma.crmCloseReason.upsert({
        where: { organizationId_type_code: { organizationId: org.id, type, code } },
        update: { name },
        create: { organizationId: org.id, type, code, name },
      });
    }
  }

  // Seed sample BPM workflows (Execução 10) for orgA and orgB
  async function ensureSeedWorkflow(
    orgId: string,
    companyId: string,
    ownerUserId: string,
    defCode: string,
    defName: string,
    category: string,
    businessModule: string,
    approveActionKey: string,
  ) {
    const existing = await prisma.workflowDefinition.findUnique({
      where: { organizationId_code: { organizationId: orgId, code: defCode } },
    });
    if (existing) return existing;

    const nodes = [
      { nodeKey: 'start', nodeType: 'START' as const, label: 'Início', posX: 60, posY: 160, configJson: {} },
      {
        nodeKey: 'aprov_gestor',
        nodeType: 'APPROVAL' as const,
        label: 'Aprovação do Gestor',
        posX: 250,
        posY: 160,
        configJson: { assigneeRoleCode: 'org_admin', slaMinutes: 1440, priority: 'HIGH' },
      },
      {
        nodeKey: 'decisao',
        nodeType: 'EXCLUSIVE_GATEWAY' as const,
        label: 'Aprovado?',
        posX: 460,
        posY: 160,
        configJson: {},
      },
      {
        nodeKey: 'exec_modulo',
        nodeType: 'SERVICE_TASK' as const,
        label: 'Aplicar no Módulo',
        posX: 680,
        posY: 80,
        configJson: { actionKey: approveActionKey },
      },
      {
        nodeKey: 'notif_ok',
        nodeType: 'NOTIFICATION' as const,
        label: 'Notificar Aprovação',
        posX: 890,
        posY: 80,
        configJson: { recipientType: 'INITIATOR', title: `${defName} aprovado`, message: 'Processo aprovado e aplicado no módulo de destino.' },
      },
      {
        nodeKey: 'notif_rejeicao',
        nodeType: 'NOTIFICATION' as const,
        label: 'Notificar Rejeição',
        posX: 680,
        posY: 260,
        configJson: { recipientType: 'INITIATOR', title: `${defName} rejeitado`, message: 'Solicitação rejeitada na etapa de aprovação.' },
      },
      { nodeKey: 'end', nodeType: 'END' as const, label: 'Fim', posX: 1080, posY: 160, configJson: {} },
    ];
    const transitions = [
      { edgeKey: 'e1', fromNodeKey: 'start', toNodeKey: 'aprov_gestor', label: 'Enviar', isDefault: false, priority: 0 },
      { edgeKey: 'e2', fromNodeKey: 'aprov_gestor', toNodeKey: 'decisao', label: 'Decidir', isDefault: false, priority: 0 },
      { edgeKey: 'e3', fromNodeKey: 'decisao', toNodeKey: 'exec_modulo', label: 'Sim', conditionExpr: 'approved == true', isDefault: false, priority: 1 },
      { edgeKey: 'e4', fromNodeKey: 'decisao', toNodeKey: 'notif_rejeicao', label: 'Não', isDefault: true, priority: 2 },
      { edgeKey: 'e5', fromNodeKey: 'exec_modulo', toNodeKey: 'notif_ok', label: 'Notificar', isDefault: false, priority: 0 },
      { edgeKey: 'e6', fromNodeKey: 'notif_ok', toNodeKey: 'end', label: 'Concluir', isDefault: false, priority: 0 },
      { edgeKey: 'e7', fromNodeKey: 'notif_rejeicao', toNodeKey: 'end', label: 'Encerrar', isDefault: false, priority: 0 },
    ];

    const def = await prisma.workflowDefinition.create({
      data: {
        organizationId: orgId,
        companyId,
        code: defCode,
        name: defName,
        description: `Fluxo corporativo padrão para ${defName}`,
        category,
        businessModule,
        ownerUserId,
        latestVersion: 1,
        createdById: ownerUserId,
      },
    });
    const ver = await prisma.workflowVersion.create({
      data: {
        organizationId: orgId,
        definitionId: def.id,
        version: 1,
        status: 'PUBLISHED',
        preventSelfApproval: true,
        defaultSlaMinutes: 1440,
        escalationRoleCode: 'org_admin',
        publishedAt: new Date(),
        publishedById: ownerUserId,
        createdById: ownerUserId,
        graphJson: { nodes, transitions },
      },
    });
    const idMap = new Map<string, string>();
    for (const n of nodes) {
      const createdNode = await prisma.workflowNode.create({
        data: { versionId: ver.id, ...n },
      });
      idMap.set(n.nodeKey, createdNode.id);
    }
    for (const t of transitions) {
      await prisma.workflowTransition.create({
        data: {
          versionId: ver.id,
          edgeKey: t.edgeKey,
          fromNodeId: idMap.get(t.fromNodeKey)!,
          toNodeId: idMap.get(t.toNodeKey)!,
          label: t.label,
          conditionExpr: t.conditionExpr ?? undefined,
          isDefault: t.isDefault,
          priority: t.priority,
        },
      });
    }
    await prisma.workflowDefinition.update({
      where: { id: def.id },
      data: { publishedVersionId: ver.id },
    });
    return def;
  }

  await ensureSeedWorkflow(
    orgA.id,
    companyA1.id,
    admin.id,
    'PROC-APROV-COMPRA',
    'Aprovação de Pedido de Compra',
    'COMPRAS',
    'PURCHASING',
    'purchasing.approve_order',
  );
  await ensureSeedWorkflow(
    orgA.id,
    companyA1.id,
    admin.id,
    'PROC-APROV-AUSENCIA',
    'Aprovação de Férias e Ausências',
    'RH',
    'HR',
    'hr.approve_leave',
  );
  await ensureSeedWorkflow(
    orgA.id,
    companyA1.id,
    admin.id,
    'PROC-REVISAO-CONTRATO',
    'Revisão e Aprovação Contratual',
    'CONTRATOS',
    'CONTRACTS',
    'contracts.approve_contract',
  );
  await ensureSeedWorkflow(
    orgB.id,
    companyB1.id,
    betaAdmin.id,
    'PROC-APROV-COMPRA',
    'Aprovação de Pedido de Compra',
    'COMPRAS',
    'PURCHASING',
    'purchasing.approve_order',
  );

  console.log('Seed complete.');
  console.log('Demo credentials (development only):');
  console.log(`  admin@core.local / ${process.env.SEED_ADMIN_PASSWORD || 'CoreAdmin!2024'} (org admin ACME)`);
  console.log('  empresa@core.local / same password (company admin)');
  console.log('  viewer@core.local / same password (viewer)');
  console.log('  admin@beta.local / same password (isolated tenant)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
