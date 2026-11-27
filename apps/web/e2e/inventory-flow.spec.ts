import { test, expect } from '@playwright/test';

test.describe('CORE inventory flows', () => {
  test('purchase receipt and stock balances visible', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/login');
    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });

    await page.getByRole('link', { name: 'Dashboard estoque' }).click();
    await expect(page.getByRole('heading', { name: /estoque/i })).toBeVisible();
    await expect(page.getByText('Disponível')).toBeVisible();

    await page.getByRole('link', { name: 'Armazéns' }).click();
    await expect(page.getByRole('heading', { name: 'Armazéns' })).toBeVisible();
    await expect(page.getByText('WH-SP')).toBeVisible();

    await page.getByRole('link', { name: 'Saldos' }).click();
    await expect(page.getByRole('heading', { name: 'Saldos de estoque' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /NB-14/ }).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Ped. compra' }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos de compra' })).toBeVisible();
    await expect(page.getByRole('link', { name: /PC-/ }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Recebimentos' }).click();
    await expect(page.getByRole('heading', { name: 'Recebimentos' })).toBeVisible();

    await page.getByRole('link', { name: 'Movimentações' }).click();
    await expect(page.getByRole('heading', { name: 'Movimentações' })).toBeVisible();
    await expect(page.getByText(/RECEIPT|RESERVE|SHIPMENT|TRANSFER/).first()).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole('link', { name: 'Auditoria' }).click();
    await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();
  });
});
