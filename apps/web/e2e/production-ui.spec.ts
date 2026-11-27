import { expect, test } from '@playwright/test';

test.describe('Production UI & layout', () => {
  test('login redesigned, sidebar independent, production pages load', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /entrar|acesso|CORE/i }).first()).toBeVisible();
    // Demo credentials must not be pre-filled
    const email = page.getByLabel(/e-?mail/i);
    await expect(email).toHaveValue('');

    await email.fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: /entrar/i }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });

    // Sidebar brand / production section
    await expect(page.getByRole('navigation').or(page.locator('aside')).first()).toBeVisible();

    await page.goto('/production');
    await expect(page.getByRole('heading', { name: /produção/i })).toBeVisible({ timeout: 15_000 });

    await page.goto('/boms');
    await expect(page.getByRole('heading', { name: /bom|estruturas/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/mrp');
    await expect(page.getByRole('heading', { name: /mrp|planejamento/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/production-orders');
    await expect(page.getByRole('heading', { name: /ordens de produção/i })).toBeVisible({ timeout: 10_000 });
  });
});
