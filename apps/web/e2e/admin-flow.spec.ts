import { test, expect } from '@playwright/test';

test.describe('CORE admin flows', () => {
  test('authenticate, dashboard, create company/branch/user, audit', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Entrar no CORE' })).toBeVisible();

    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Organização')).toBeVisible();

    await page.getByRole('link', { name: 'Empresas' }).click();
    await expect(page.getByRole('heading', { name: 'Empresas' })).toBeVisible();
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    await expect(page.getByRole('heading', { name: 'Cadastrar empresa' })).toBeVisible();

    const suffix = Date.now().toString().slice(-8);
    const cnpj = `99${suffix}000199`.slice(0, 14);
    await page.getByLabel('Razão social').fill(`Empresa E2E ${suffix} LTDA`);
    await page.getByLabel('Nome fantasia').fill(`E2E ${suffix}`);
    await page.getByLabel('CNPJ (14 dígitos)').fill(cnpj);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(`Empresa E2E ${suffix} LTDA`)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Filiais' }).click();
    await page.getByRole('button', { name: 'Nova filial' }).click();
    await expect(page.getByRole('heading', { name: 'Cadastrar filial' })).toBeVisible();
    await page.locator('#branch-companyId').selectOption({ index: 1 });
    await page.locator('#branch-code').fill(`E${suffix.slice(-4)}`);
    await page.locator('#branch-name').fill(`Filial E2E ${suffix}`);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(`Filial E2E ${suffix}`)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Usuários' }).click();
    await page.getByRole('button', { name: 'Novo usuário' }).click();
    await expect(page.getByRole('heading', { name: 'Cadastrar usuário' })).toBeVisible();
    await page.locator('#user-name').fill(`Usuario E2E ${suffix}`);
    await page.locator('#user-email').fill(`e2e.${suffix}@core.local`);
    await page.locator('#user-password').fill('TempPass!2024');
    const roleSelect = page.locator('#user-roleId');
    const optionCount = await roleSelect.locator('option').count();
    if (optionCount > 1) await roleSelect.selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(`Usuario E2E ${suffix}`)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Papéis' }).click();
    await expect(page.getByRole('heading', { name: 'Papéis e permissões' })).toBeVisible();
    await expect(page.getByText('organizations.read').first()).toBeVisible();

    await page.getByRole('link', { name: 'Auditoria' }).click();
    await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();
    await expect(page.getByText('company.create').first()).toBeVisible({ timeout: 15_000 });
  });
});
