import { test, expect } from '@playwright/test';
import { countSelectOptions, pickSelect } from './select-helper';

test.describe('CORE admin flows', () => {
  test('authenticate, dashboard, create company/branch/user with pagination & fixture isolation, audit', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const suffix = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
    const cnpj = `99${suffix}000199`.slice(0, 14);
    const companyName = `Empresa E2E ${suffix} LTDA`;
    const branchCode = `E${suffix.slice(-5)}`;
    const branchName = `Filial E2E ${suffix}`;
    const userEmail = `e2e.${suffix}@core.local`;
    const userName = `Usuario E2E ${suffix}`;

    let createdCompanyId: string | null = null;
    let createdBranchId: string | null = null;
    let createdUserId: string | null = null;

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Entrar no CORE' })).toBeVisible();

    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Organização')).toBeVisible();

    try {
      await page.getByRole('link', { name: 'Empresas' }).click();
      await expect(page.getByRole('heading', { name: 'Empresas' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova empresa' }).click();
      await expect(page.getByRole('heading', { name: 'Cadastrar empresa' })).toBeVisible();

      await page.getByLabel('Razão social').fill(companyName);
      await page.getByLabel('Nome fantasia').fill(`E2E ${suffix}`);
      await page.getByLabel('CNPJ (14 dígitos)').fill(cnpj);

      const [companyRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/companies') && r.request().method() === 'POST'),
        page.getByRole('button', { name: 'Salvar' }).click(),
      ]);
      expect(companyRes.status()).toBe(201);
      createdCompanyId = (await companyRes.json()).id as string;

      // Search directly by unique fixture suffix so pagination/legacy rows never mask new fixture
      await page.getByLabel('Buscar empresas').fill(suffix);
      await expect(page.getByText(companyName)).toBeVisible({ timeout: 15_000 });

      await page.getByRole('link', { name: 'Filiais' }).click();
      await page.getByRole('button', { name: 'Nova filial' }).click();
      await expect(page.getByRole('heading', { name: 'Cadastrar filial' })).toBeVisible();
      await pickSelect(
        page,
        page.locator('#branch-companyId'),
        createdCompanyId ? `E2E ${suffix}` : { index: 1 },
      );
      await page.locator('#branch-code').fill(branchCode);
      await page.locator('#branch-name').fill(branchName);

      const [branchRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/branches') && r.request().method() === 'POST'),
        page.getByRole('button', { name: 'Salvar' }).click(),
      ]);
      expect(branchRes.status()).toBe(201);
      createdBranchId = (await branchRes.json()).id as string;

      await page.getByLabel('Buscar filiais').fill(suffix);
      await expect(page.getByText(branchName)).toBeVisible({ timeout: 15_000 });

      await page.getByRole('link', { name: 'Usuários' }).click();
      await page.getByRole('button', { name: 'Novo usuário' }).click();
      await expect(page.getByRole('heading', { name: 'Cadastrar usuário' })).toBeVisible();
      await page.locator('#user-name').fill(userName);
      await page.locator('#user-email').fill(userEmail);
      await page.locator('#user-password').fill('TempPass!2024');
      const roleSelect = page.locator('#user-roleId');
      const optionCount = await countSelectOptions(page, roleSelect);
      if (optionCount > 1) await pickSelect(page, roleSelect, { index: 1 });

      const [userRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/users') && r.request().method() === 'POST'),
        page.getByRole('button', { name: 'Salvar' }).click(),
      ]);
      expect(userRes.status()).toBe(201);
      createdUserId = (await userRes.json()).id as string;

      await page.getByLabel('Buscar usuários').fill(userEmail);
      await expect(page.getByText(userName)).toBeVisible({ timeout: 15_000 });

      await page.getByRole('link', { name: 'Papéis' }).click();
      await expect(page.getByRole('heading', { name: 'Papéis e permissões' })).toBeVisible();
      await expect(page.getByText('organizations.read').first()).toBeVisible();

      await page.getByRole('link', { name: 'Auditoria' }).click();
      await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();
      await expect(page.getByText('company.create').first()).toBeVisible({ timeout: 15_000 });
    } finally {
      // Clean up strictly the fixtures created during this test run (never touching pre-existing data)
      const apiBase = process.env.API_URL || 'http://localhost:3000';
      await page.evaluate(
        async ({ apiBase: base, userId, branchId, companyId }) => {
          const csrfMatch = document.cookie.match(/(?:^|; )core_csrf=([^;]*)/);
          const headers: Record<string, string> = {};
          if (csrfMatch) headers['x-csrf-token'] = decodeURIComponent(csrfMatch[1]);
          if (userId) {
            await fetch(`${base}/api/v1/users/${userId}/disable`, {
              method: 'POST',
              credentials: 'include',
              headers,
            }).catch(() => undefined);
          }
          if (branchId) {
            await fetch(`${base}/api/v1/branches/${branchId}/deactivate`, {
              method: 'POST',
              credentials: 'include',
              headers,
            }).catch(() => undefined);
          }
          if (companyId) {
            await fetch(`${base}/api/v1/companies/${companyId}/deactivate`, {
              method: 'POST',
              credentials: 'include',
              headers,
            }).catch(() => undefined);
          }
        },
        { apiBase, userId: createdUserId, branchId: createdBranchId, companyId: createdCompanyId },
      );
    }
  });
});
