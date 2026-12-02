import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  ALL_PERMISSIONS,
  EVENT_TYPES,
  PERMISSIONS,
  SYSTEM_ROLES,
  TENANT_ALL_PERMISSIONS,
} from '@core/contracts';
import { ensureFiscalSeedData } from './fiscal-seed';
import { runBootstrap } from './bootstrap';
import { signLicensePayload } from '../src/modules/control-plane/license-crypto.util';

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
    update: {},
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
    update: {},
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

  const orgAdminPerms = [...TENANT_ALL_PERMISSIONS];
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
      update: {},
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
      update: {},
      create: { organizationId, userId, status: 'ACTIVE', isDefault },
    });
  }

  async function ensureCompanyMembership(organizationId: string, companyId: string, userId: string) {
    await prisma.companyMembership.upsert({
      where: { companyId_userId: { companyId, userId } },
      update: {},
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
      update: {},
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

  // --- Accounting & General Ledger (EXECUÇÃO 11) ---
  type SeedAccDef = {
    code: string;
    name: string;
    parentCode?: string;
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'DEDUCTION' | 'COST' | 'EXPENSE' | 'RESULT';
    nature: 'DEBIT' | 'CREDIT';
    isAnalytical: boolean;
    level: number;
    allowsCostCenter?: boolean;
    allowsProject?: boolean;
    dreGroup?: string;
    balanceGroup?: string;
  };

  const STANDARD_ACCOUNTS: SeedAccDef[] = [
    { code: '1', name: 'ATIVO', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 1, balanceGroup: 'ASSET' },
    { code: '1.1', name: 'ATIVO CIRCULANTE', parentCode: '1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 2, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.01', name: 'Disponibilidades', parentCode: '1.1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.01.001', name: 'Caixa Geral', parentCode: '1.1.01', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.01.002', name: 'Bancos Conta Movimento', parentCode: '1.1.01', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.02', name: 'Adiantamentos e Créditos', parentCode: '1.1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.02.001', name: 'Adiantamentos a Fornecedores', parentCode: '1.1.02', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.03', name: 'Contas a Receber', parentCode: '1.1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.03.001', name: 'Clientes a Receber', parentCode: '1.1.03', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, allowsProject: true, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.04', name: 'Estoques', parentCode: '1.1', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.04.001', name: 'Estoque de Mercadorias e Insumos', parentCode: '1.1.04', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.04.002', name: 'Produtos em Elaboração (WIP)', parentCode: '1.1.04', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, balanceGroup: 'CURRENT_ASSET' },
    { code: '1.1.04.003', name: 'Estoque de Produtos Acabados', parentCode: '1.1.04', accountType: 'ASSET', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, balanceGroup: 'CURRENT_ASSET' },

    { code: '2', name: 'PASSIVO E PATRIMÔNIO LÍQUIDO', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 1, balanceGroup: 'LIABILITY_EQUITY' },
    { code: '2.1', name: 'PASSIVO CIRCULANTE', parentCode: '2', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 2, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.01', name: 'Fornecedores e Obrigações', parentCode: '2.1', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.01.001', name: 'Fornecedores a Pagar', parentCode: '2.1.01', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 4, allowsCostCenter: true, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.01.002', name: 'Obrigações por Recebimento (GR/IR)', parentCode: '2.1.01', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.01.003', name: 'Fretes a Pagar', parentCode: '2.1.01', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.02', name: 'Adiantamentos de Clientes', parentCode: '2.1', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.02.001', name: 'Adiantamentos Recebidos de Clientes', parentCode: '2.1.02', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.03', name: 'Obrigações Trabalhistas e Provisões', parentCode: '2.1', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: false, level: 3, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.1.03.001', name: 'Obrigações de Pessoal a Pagar', parentCode: '2.1.03', accountType: 'LIABILITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'CURRENT_LIABILITY' },
    { code: '2.3', name: 'PATRIMÔNIO LÍQUIDO', parentCode: '2', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: false, level: 2, balanceGroup: 'EQUITY' },
    { code: '2.3.01', name: 'Capital Social', parentCode: '2.3', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: false, level: 3, balanceGroup: 'EQUITY' },
    { code: '2.3.01.001', name: 'Capital Social Integralizado', parentCode: '2.3.01', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'EQUITY' },
    { code: '2.3.02', name: 'Reservas e Resultados Acumulados', parentCode: '2.3', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: false, level: 3, balanceGroup: 'EQUITY' },
    { code: '2.3.02.001', name: 'Lucros ou Prejuízos Acumulados', parentCode: '2.3.02', accountType: 'EQUITY', nature: 'CREDIT', isAnalytical: true, level: 4, balanceGroup: 'EQUITY' },

    { code: '3', name: 'RECEITAS', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: false, level: 1, dreGroup: 'REVENUE' },
    { code: '3.1', name: 'RECEITA OPERACIONAL', parentCode: '3', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: false, level: 2, dreGroup: 'REVENUE' },
    { code: '3.1.01', name: 'Receita Bruta de Vendas e Serviços', parentCode: '3.1', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: false, level: 3, dreGroup: 'GROSS_REVENUE' },
    { code: '3.1.01.001', name: 'Receita de Vendas de Mercadorias', parentCode: '3.1.01', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: true, level: 4, allowsCostCenter: true, allowsProject: true, dreGroup: 'GROSS_REVENUE' },
    { code: '3.1.01.002', name: 'Receita de Prestação de Serviços', parentCode: '3.1.01', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: true, level: 4, allowsCostCenter: true, allowsProject: true, dreGroup: 'GROSS_REVENUE' },
    { code: '3.1.02', name: 'Deduções de Receita', parentCode: '3.1', accountType: 'DEDUCTION', nature: 'DEBIT', isAnalytical: false, level: 3, dreGroup: 'DEDUCTIONS' },
    { code: '3.1.02.001', name: 'Devoluções e Abatimentos de Vendas', parentCode: '3.1.02', accountType: 'DEDUCTION', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'DEDUCTIONS' },
    { code: '3.1.02.002', name: 'Descontos Incondicionais Concedidos', parentCode: '3.1.02', accountType: 'DEDUCTION', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'DEDUCTIONS' },
    { code: '3.2', name: 'OUTRAS RECEITAS E FINANCEIRAS', parentCode: '3', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: false, level: 2, dreGroup: 'OTHER_REVENUE' },
    { code: '3.2.01.001', name: 'Receitas Financeiras e Descontos Obtidos', parentCode: '3.2', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'FINANCIAL_REVENUE' },
    { code: '3.2.01.002', name: 'Ganhos e Sobras de Inventário', parentCode: '3.2', accountType: 'REVENUE', nature: 'CREDIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'OTHER_REVENUE' },

    { code: '4', name: 'CUSTOS E DESPESAS', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: false, level: 1, dreGroup: 'EXPENSE' },
    { code: '4.1', name: 'CUSTOS OPERACIONAIS', parentCode: '4', accountType: 'COST', nature: 'DEBIT', isAnalytical: false, level: 2, dreGroup: 'COST' },
    { code: '4.1.01.001', name: 'Custo das Mercadorias Vendidas (CMV)', parentCode: '4.1', accountType: 'COST', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, allowsProject: true, dreGroup: 'COGS' },
    { code: '4.1.02.001', name: 'Perdas e Refugos de Produção', parentCode: '4.1', accountType: 'COST', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'COGS' },
    { code: '4.1.03.001', name: 'Custos com Fretes e Transportes', parentCode: '4.1', accountType: 'COST', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'COGS' },
    { code: '4.1.04.001', name: 'Perdas e Ajustes Negativos de Inventário', parentCode: '4.1', accountType: 'COST', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'COGS' },
    { code: '4.2', name: 'DESPESAS OPERACIONAIS E DE PESSOAL', parentCode: '4', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: false, level: 2, dreGroup: 'OPERATING_EXPENSE' },
    { code: '4.2.01.001', name: 'Despesas com Pessoal e Benefícios', parentCode: '4.2', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'OPERATING_EXPENSE' },
    { code: '4.2.02.001', name: 'Despesas Administrativas e Gerais', parentCode: '4.2', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, allowsProject: true, dreGroup: 'OPERATING_EXPENSE' },
    { code: '4.3', name: 'DESPESAS FINANCEIRAS', parentCode: '4', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: false, level: 2, dreGroup: 'FINANCIAL_EXPENSE' },
    { code: '4.3.01.001', name: 'Despesas, Juros e Tarifas Financeiras', parentCode: '4.3', accountType: 'EXPENSE', nature: 'DEBIT', isAnalytical: true, level: 4, allowsCostCenter: true, dreGroup: 'FINANCIAL_EXPENSE' },

    { code: '5', name: 'APURAÇÃO DO RESULTADO', accountType: 'RESULT', nature: 'CREDIT', isAnalytical: false, level: 1, dreGroup: 'RESULT' },
    { code: '5.1', name: 'ENCERRAMENTO DO EXERCÍCIO', parentCode: '5', accountType: 'RESULT', nature: 'CREDIT', isAnalytical: false, level: 2, dreGroup: 'RESULT' },
    { code: '5.1.01.001', name: 'Apuração do Resultado do Exercício (ARE)', parentCode: '5.1', accountType: 'RESULT', nature: 'CREDIT', isAnalytical: true, level: 4, dreGroup: 'RESULT' },
  ];

  async function ensureChartWithAccounts(
    organizationId: string,
    companyId: string | null,
    code: string,
    name: string,
    isTemplate: boolean,
    isDefault: boolean,
    createdById: string,
    sourceTemplateId?: string,
  ) {
    const chart = await prisma.accountingChart.upsert({
      where: { organizationId_code: { organizationId, code } },
      update: { name, isDefault, status: 'ACTIVE' },
      create: {
        organizationId,
        companyId,
        code,
        name,
        description: 'Plano de contas padrão CORE preparado para futura camada fiscal brasileira',
        isTemplate,
        isDefault,
        sourceTemplateId,
        createdById,
      },
    });

    const accByCode = new Map<string, string>();
    for (const def of STANDARD_ACCOUNTS) {
      const parentId = def.parentCode ? accByCode.get(def.parentCode) ?? null : null;
      const acc = await prisma.accountingAccount.upsert({
        where: { chartId_code: { chartId: chart.id, code: def.code } },
        update: {
          name: def.name,
          parentId,
          accountType: def.accountType,
          nature: def.nature,
          isAnalytical: def.isAnalytical,
          level: def.level,
          allowsCostCenter: Boolean(def.allowsCostCenter),
          allowsProject: Boolean(def.allowsProject),
          dreGroup: def.dreGroup ?? null,
          balanceGroup: def.balanceGroup ?? null,
        },
        create: {
          organizationId,
          chartId: chart.id,
          parentId,
          code: def.code,
          name: def.name,
          accountType: def.accountType,
          nature: def.nature,
          isAnalytical: def.isAnalytical,
          level: def.level,
          allowsCostCenter: Boolean(def.allowsCostCenter),
          allowsProject: Boolean(def.allowsProject),
          dreGroup: def.dreGroup ?? null,
          balanceGroup: def.balanceGroup ?? null,
        },
      });
      accByCode.set(def.code, acc.id);
    }

    return { chart, accByCode };
  }

  async function ensureSeedAccountingForCompany(
    organizationId: string,
    companyId: string,
    chartCode: string,
    chartName: string,
    templateId: string,
    actorId: string,
  ) {
    const { chart, accByCode } = await ensureChartWithAccounts(
      organizationId,
      companyId,
      chartCode,
      chartName,
      false,
      true,
      actorId,
      templateId,
    );

    const fy = await prisma.accountingFiscalYear.upsert({
      where: { organizationId_companyId_code: { organizationId, companyId, code: 'FY-2026' } },
      update: {},
      create: {
        organizationId,
        companyId,
        code: 'FY-2026',
        name: 'Exercício 2026',
        startDate: new Date('2026-01-01T00:00:00Z'),
        endDate: new Date('2026-12-31T00:00:00Z'),
        status: 'OPEN',
        createdById: actorId,
      },
    });

    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
    ];
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const startDate = new Date(Date.UTC(2026, m - 1, 1));
      const endDate = new Date(Date.UTC(2026, m, 0));
      const pCode = `2026-${mm}`;
      const existingPeriod = await prisma.accountingPeriod.findUnique({
        where: { organizationId_companyId_code: { organizationId, companyId, code: pCode } },
      });
      if (!existingPeriod) {
        const createdPeriod = await prisma.accountingPeriod.create({
          data: {
            organizationId,
            companyId,
            fiscalYearId: fy.id,
            periodNumber: m,
            code: pCode,
            name: `${monthNames[m - 1]}/2026`,
            startDate,
            endDate,
            status: 'OPEN',
          },
        });
        await prisma.accountingPeriodHistory.create({
          data: {
            organizationId,
            periodId: createdPeriod.id,
            action: 'OPENED',
            toStatus: 'OPEN',
            reason: 'Abertura inicial do exercício 2026',
            actorUserId: actorId,
          },
        });
      }
    }

    const journals = new Map<string, string>();
    for (const [code, name, journalType] of [
      ['DIARIO', 'Diário Geral', 'GENERAL'],
      ['FIN', 'Diário Financeiro', 'FINANCE'],
      ['COM', 'Diário Comercial e Faturamento', 'SALES'],
      ['EST', 'Diário de Estoque e Compras', 'INVENTORY'],
      ['PRD', 'Diário de Produção', 'PRODUCTION'],
      ['ENC', 'Diário de Encerramento', 'CLOSING'],
    ] as const) {
      const j = await prisma.accountingJournal.upsert({
        where: { organizationId_companyId_code: { organizationId, companyId, code } },
        update: { name, journalType },
        create: { organizationId, companyId, code, name, journalType },
      });
      journals.set(code, j.id);
    }

    const ruleSpecs = [
      { code: 'RULE-STOCK-RECEIPT', name: 'Entrada em Estoque no Recebimento (GR)', eventType: EVENT_TYPES.INVENTORY_STOCK_RECEIVED, sourceDocType: 'GOODS_RECEIPT', journal: 'EST', debit: '1.1.04.001', credit: '2.1.01.002', memo: 'Entrada estoque recebimento {{docNumber}}' },
      { code: 'RULE-AP-GOODS', name: 'Reconhecimento AP de Recebimento de Mercadorias', eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, sourceDocType: 'GOODS_RECEIPT', journal: 'FIN', debit: '2.1.01.002', credit: '2.1.01.001', memo: 'Obrigação fornecedor {{docNumber}}' },
      { code: 'RULE-AP-FREIGHT', name: 'Reconhecimento AP de Frete Logístico', eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, sourceDocType: 'LOGISTICS_LOAD', journal: 'FIN', debit: '4.1.03.001', credit: '2.1.01.001', memo: 'Frete carga {{docNumber}}' },
      { code: 'RULE-AP-MANUAL', name: 'Reconhecimento AP Manual / Despesa Geral', eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, sourceDocType: 'MANUAL', journal: 'FIN', debit: '4.2.02.001', credit: '2.1.01.001', memo: 'Obrigação AP manual {{docNumber}}' },
      { code: 'RULE-AP-CONTRACT', name: 'Reconhecimento AP de Contrato', eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, sourceDocType: 'CONTRACT', journal: 'FIN', debit: '4.2.02.001', credit: '2.1.01.001', memo: 'Obrigação contrato {{docNumber}}' },
      { code: 'RULE-AP-PAYMENT', name: 'Pagamento a Fornecedor', eventType: EVENT_TYPES.FINANCE_PAYMENT_POSTED, sourceDocType: 'PAYMENT', journal: 'FIN', debit: '2.1.01.001', credit: '1.1.01.002', memo: 'Pagamento {{docNumber}}' },
      { code: 'RULE-AP-ADVANCE', name: 'Adiantamento a Fornecedor', eventType: EVENT_TYPES.FINANCE_PAYMENT_POSTED, sourceDocType: 'ADVANCE_PAYMENT', journal: 'FIN', debit: '1.1.02.001', credit: '1.1.01.002', memo: 'Adiantamento fornecedor {{docNumber}}' },
      { code: 'RULE-AR-SHIPMENT', name: 'Reconhecimento de Receita na Expedição', eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED, sourceDocType: 'SHIPMENT', journal: 'COM', debit: '1.1.03.001', credit: '3.1.01.001', memo: 'Reconhecimento receita {{docNumber}}' },
      { code: 'RULE-AR-MANUAL', name: 'Reconhecimento AR Manual / Serviços', eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED, sourceDocType: 'MANUAL', journal: 'COM', debit: '1.1.03.001', credit: '3.1.01.002', memo: 'Receita AR manual {{docNumber}}' },
      { code: 'RULE-AR-CONTRACT', name: 'Reconhecimento AR de Contrato / Projeto', eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED, sourceDocType: 'CONTRACT', journal: 'COM', debit: '1.1.03.001', credit: '3.1.01.002', memo: 'Receita faturamento contrato {{docNumber}}' },
      { code: 'RULE-AR-RECEIPT', name: 'Recebimento de Cliente', eventType: EVENT_TYPES.FINANCE_RECEIPT_POSTED, sourceDocType: 'RECEIPT', journal: 'FIN', debit: '1.1.01.002', credit: '1.1.03.001', memo: 'Recebimento {{docNumber}}' },
      { code: 'RULE-AR-ADVANCE', name: 'Adiantamento Recebido de Cliente', eventType: EVENT_TYPES.FINANCE_RECEIPT_POSTED, sourceDocType: 'ADVANCE_RECEIPT', journal: 'FIN', debit: '1.1.01.002', credit: '2.1.02.001', memo: 'Adiantamento cliente {{docNumber}}' },
      { code: 'RULE-FIN-TRANSFER', name: 'Transferência Entre Contas Financeiras', eventType: EVENT_TYPES.FINANCE_TRANSFER_POSTED, sourceDocType: 'FINANCE_TRANSFER', journal: 'FIN', debit: '1.1.01.002', credit: '1.1.01.001', memo: 'Transferência financeira {{docNumber}}' },
      { code: 'RULE-FIN-REVERSAL', name: 'Estorno Automático de Liquidação Financeira', eventType: EVENT_TYPES.FINANCE_REVERSAL_POSTED, sourceDocType: 'FINANCE_REVERSAL', journal: 'FIN', debit: '1.1.01.002', credit: '2.1.01.001', memo: 'Estorno liquidação {{docNumber}}' },
      { code: 'RULE-CMV-SHIPMENT', name: 'Baixa de Estoque e CMV na Expedição', eventType: EVENT_TYPES.INVENTORY_STOCK_DISPATCHED, sourceDocType: 'SHIPMENT', journal: 'EST', debit: '4.1.01.001', credit: '1.1.04.001', memo: 'Baixa CMV expedição {{docNumber}}' },
      { code: 'RULE-INV-ADJ-POS', name: 'Ajuste Positivo / Sobra de Estoque', eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED, sourceDocType: 'ADJUST_POS', journal: 'EST', debit: '1.1.04.001', credit: '3.2.01.002', memo: 'Ajuste positivo inventário {{docNumber}}' },
      { code: 'RULE-INV-ADJ-NEG', name: 'Perda / Ajuste Negativo de Estoque', eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED, sourceDocType: 'ADJUST_NEG', journal: 'EST', debit: '4.1.04.001', credit: '1.1.04.001', memo: 'Ajuste negativo inventário {{docNumber}}' },
      { code: 'RULE-LOG-REVERSE', name: 'Devolução em Logística Reversa', eventType: EVENT_TYPES.LOGISTICS_REVERSE_RECEIVED, sourceDocType: 'REVERSE_LOGISTICS', journal: 'EST', debit: '1.1.04.001', credit: '4.1.01.001', memo: 'Retorno logística reversa {{docNumber}}' },
      { code: 'RULE-PROD-ISSUE', name: 'Consumo de Matéria-Prima em Produção (WIP)', eventType: EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED, sourceDocType: 'ISSUE', journal: 'PRD', debit: '1.1.04.002', credit: '1.1.04.001', memo: 'Requisição produção {{docNumber}}' },
      { code: 'RULE-PROD-RETURN', name: 'Devolução de Material da Produção', eventType: EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED, sourceDocType: 'RETURN', journal: 'PRD', debit: '1.1.04.001', credit: '1.1.04.002', memo: 'Devolução produção {{docNumber}}' },
      { code: 'RULE-PROD-SCRAP', name: 'Perda e Refugo de Produção', eventType: EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED, sourceDocType: 'SCRAP', journal: 'PRD', debit: '4.1.02.001', credit: '1.1.04.001', memo: 'Refugo produção {{docNumber}}' },
      { code: 'RULE-PROD-FG', name: 'Transferência Produção para Acabados', eventType: EVENT_TYPES.PRODUCTION_FG_RECEIVED, sourceDocType: 'FG_RECEIPT', journal: 'PRD', debit: '1.1.04.003', credit: '1.1.04.002', memo: 'Produto acabado {{docNumber}}' },
    ];

    for (const r of ruleSpecs) {
      const existingRule = await prisma.accountingPostingRule.findUnique({
        where: { organizationId_companyId_code: { organizationId, companyId, code: r.code } },
      });
      if (!existingRule) {
        const createdRule = await prisma.accountingPostingRule.create({
          data: {
            organizationId,
            companyId,
            chartId: chart.id,
            journalId: journals.get(r.journal)!,
            code: r.code,
            name: r.name,
            eventType: r.eventType,
            sourceDocType: r.sourceDocType,
            criteriaJson: {},
            debitAccountId: accByCode.get(r.debit)!,
            creditAccountId: accByCode.get(r.credit)!,
            memoTemplate: r.memo,
            priority: 10,
            isActive: true,
            createdById: actorId,
            updatedById: actorId,
          },
        });
        await prisma.accountingPostingRuleHistory.create({
          data: {
            organizationId,
            ruleId: createdRule.id,
            version: 1,
            snapshotJson: { code: r.code, eventType: r.eventType, sourceDocType: r.sourceDocType, debit: r.debit, credit: r.credit },
            changedById: actorId,
            reason: 'Carga inicial de regras contábeis',
          },
        });
      }
    }
  }

  const tplA = await ensureChartWithAccounts(orgA.id, null, 'TEMPLATE-BR-PADRAO', 'Modelo Plano de Contas Padrão CORE', true, false, admin.id);
  await ensureSeedAccountingForCompany(orgA.id, companyA1.id, 'PC-ACME-SP', 'Plano de Contas ACME SP', tplA.chart.id, admin.id);
  await ensureSeedAccountingForCompany(orgA.id, companyA2.id, 'PC-ACME-RJ', 'Plano de Contas ACME RJ', tplA.chart.id, admin.id);

  const tplB = await ensureChartWithAccounts(orgB.id, null, 'TEMPLATE-BR-PADRAO', 'Modelo Plano de Contas Padrão CORE', true, false, betaAdmin.id);
  await ensureSeedAccountingForCompany(orgB.id, companyB1.id, 'PC-BETA', 'Plano de Contas Beta', tplB.chart.id, betaAdmin.id);

  await ensureFiscalSeedData(prisma, console.log);

  // --- Execução 15: Control Plane, Platform Admin & Licensing Seed ---
  await runBootstrap(prisma, console.log);

  const platformAdmin = await prisma.user.upsert({
    where: { email: 'platform@core.local' },
    update: { isPlatformAdmin: true, status: 'ACTIVE' },
    create: {
      email: 'platform@core.local',
      name: 'Administrador da Plataforma CORE',
      passwordHash,
      status: 'ACTIVE',
      isPlatformAdmin: true,
    },
  });
  await ensureOrgMembership(orgA.id, platformAdmin.id, true);
  await ensureCompanyMembership(orgA.id, companyA1.id, platformAdmin.id);
  await ensureBranchMembership(orgA.id, companyA1.id, branchA1HQ.id, platformAdmin.id);
  await ensureUserRole(orgA.id, platformAdmin.id, roleOrgAdminA.id);

  // Ensure admin@core.local and admin@beta.local remain strict tenant ORG_ADMINs (isPlatformAdmin = false)
  await prisma.user.updateMany({
    where: { email: { in: ['admin@core.local', 'admin@beta.local', 'empresa@core.local', 'viewer@core.local'] } },
    data: { isPlatformAdmin: false },
  });

  const enterprisePlan = await prisma.platformPlan.findUnique({
    where: { code: 'CORE_ENTERPRISE' },
    include: { modules: { where: { included: true }, include: { module: true } } },
  });
  const businessPlan = await prisma.platformPlan.findUnique({
    where: { code: 'CORE_BUSINESS' },
    include: { modules: { where: { included: true }, include: { module: true } } },
  });

  async function ensureTenantSubscription(
    organizationId: string,
    plan: typeof enterprisePlan,
    deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED',
    notes: string,
  ) {
    if (!plan) return null;
    const existing = await prisma.tenantSubscription.findFirst({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) return existing;

    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 365 * 86_400_000);
    const created = await prisma.tenantSubscription.create({
      data: {
        organizationId,
        planId: plan.id,
        status: 'ACTIVE',
        deploymentMode,
        startsAt,
        endsAt,
        autoRenew: true,
        billingAdapter: 'MANUAL_CONTRACT',
        notes,
        createdById: platformAdmin.id,
        modules: {
          create: plan.modules.map((pm) => ({
            moduleId: pm.moduleId,
            enabled: true,
            source: 'PLAN',
          })),
        },
      },
    });
    await prisma.tenantSubscriptionHistory.create({
      data: {
        subscriptionId: created.id,
        organizationId,
        action: 'SEEDED_ACTIVE',
        toStatus: 'ACTIVE',
        reason: notes,
        snapshotJson: { planCode: plan.code, deploymentMode },
        actorId: platformAdmin.id,
      },
    });
    return created;
  }

  const subA = await ensureTenantSubscription(
    orgA.id,
    enterprisePlan,
    'SAAS',
    'Assinatura inicial Enterprise da organização ACME Demonstração',
  );
  await ensureTenantSubscription(
    orgB.id,
    enterprisePlan ?? businessPlan,
    'SAAS',
    'Assinatura inicial da organização Beta Isolada',
  );

  // Ensure an Enterprise Dedicated demo installation + signed offline-resilient license for ACME
  const entInstall = await prisma.platformInstallation.upsert({
    where: { installationKey: 'ent-acme-dedicated' },
    update: {},
    create: {
      installationKey: 'ent-acme-dedicated',
      name: 'ACME Enterprise Dedicada SP',
      deploymentMode: 'ENTERPRISE_DEDICATED',
      organizationId: orgA.id,
      coreVersion: process.env.CORE_VERSION?.trim() || '1.15.0',
      status: 'PROVISIONED',
      healthStatus: 'HEALTHY',
      environmentLabel: 'dedicated-demo',
      gracePeriodHours: 72,
      lastHeartbeatAt: new Date(),
      lastSyncAt: new Date(),
      capabilitiesJson: {
        deploymentMode: 'ENTERPRISE_DEDICATED',
        offlineToleranceHours: 72,
        externalInfraAutomated: false,
      },
    },
  });

  if (subA && enterprisePlan) {
    const existingLic = await prisma.platformLicenseToken.findFirst({
      where: { organizationId: orgA.id, installationId: entInstall.id },
    });
    if (!existingLic) {
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + 365 * 86_400_000);
      const signingSecret =
        process.env.CONTROL_PLANE_LICENSE_SECRET?.trim() ||
        `dev-cp-${process.env.JWT_ACCESS_SECRET || 'local-dev-ephemeral-control-plane-key-material'}`.slice(
          0,
          64,
        );
      const keyId = process.env.CONTROL_PLANE_LICENSE_KEY_ID?.trim() || 'cp-key-v1';
      const payload = {
        schemaVersion: 1 as const,
        licenseNumber: `LIC-${issuedAt.getUTCFullYear()}-ACME01`,
        organizationId: orgA.id,
        organizationSlug: orgA.slug,
        installationId: entInstall.id,
        installationKey: entInstall.installationKey,
        subscriptionId: subA.id,
        planCode: enterprisePlan.code,
        deploymentMode: 'ENTERPRISE_DEDICATED' as const,
        coreVersion: entInstall.coreVersion,
        modules: enterprisePlan.modules.map((m) => m.module.code).sort(),
        limits: (enterprisePlan.limitsJson as Record<string, number>) || {},
        issuedAt: issuedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        gracePeriodHours: 72,
      };
      const envelope = signLicensePayload(payload, keyId, signingSecret);
      await prisma.platformLicenseToken.create({
        data: {
          licenseNumber: payload.licenseNumber,
          organizationId: orgA.id,
          installationId: entInstall.id,
          subscriptionId: subA.id,
          deploymentMode: 'ENTERPRISE_DEDICATED',
          status: 'ACTIVE',
          keyId: envelope.keyId,
          issuedAt,
          expiresAt,
          gracePeriodHours: 72,
          payloadJson: envelope.payload as unknown as object,
          payloadHash: envelope.payloadHash,
          signature: envelope.signature,
          issuedById: platformAdmin.id,
        },
      });
    }
  }

  console.log('Seed complete.');
  console.log('Demo credentials (development only):');
  console.log(`  platform@core.local / ${process.env.SEED_ADMIN_PASSWORD || 'CoreAdmin!2024'} (platform admin Control Plane)`);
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
