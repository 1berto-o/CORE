import { expect, request, test, type Page } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL || 'http://localhost:3000';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('CRM UI', () => {
  test('login and open crm pages', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/crm');
    await expect(page.getByRole('heading', { name: /dashboard comercial/i })).toBeVisible({ timeout: 15_000 });

    await page.goto('/crm/leads');
    await expect(page.getByRole('heading', { name: /^Leads$/i })).toBeVisible({ timeout: 10_000 });

    const createBtn = page.getByRole('button', { name: /novo lead/i });
    if (await createBtn.isVisible()) {
      const name = `Lead UI ${Date.now()}`;
      await createBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.locator('#ld-name').fill(name);
      await dialog.getByRole('button', { name: /criar lead/i }).click();
      await expect(page.getByText(name).first()).toBeVisible({ timeout: 15_000 });
    }

    await page.goto('/crm/pipeline');
    await expect(page.getByRole('heading', { name: /pipeline/i })).toBeVisible({ timeout: 10_000 });
  });

  test('crm api requires auth', async () => {
    const api = await request.newContext({ baseURL: API_BASE });
    const unauth = await api.get('/api/v1/crm/dashboard');
    expect([401, 403]).toContain(unauth.status());
    await api.dispose();
  });
});
