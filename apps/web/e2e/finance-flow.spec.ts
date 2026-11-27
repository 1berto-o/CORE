import { expect, test } from '@playwright/test';

test.describe('Finance flow', () => {
  test('login, open finance dashboard and payables', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'CORE' })).toBeVisible();

    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.getByLabel('Senha').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });

    await page.goto('/finance');
    await expect(page.getByRole('heading', { name: 'Financeiro' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/saldo|receber|pagar/i).first()).toBeVisible();

    await page.goto('/payables');
    await expect(page.getByRole('heading', { name: 'Contas a pagar' })).toBeVisible({ timeout: 10_000 });

    await page.goto('/finance-accounts');
    await expect(page.getByRole('heading', { name: 'Contas financeiras' })).toBeVisible({ timeout: 10_000 });
  });
});
