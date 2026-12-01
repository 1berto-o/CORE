import { expect, request, test, type Page } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL || 'http://localhost:3000';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('HR UI', () => {
  test('login and open the HR dashboard and cadastre pages', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/hr');
    await expect(page.getByRole('heading', { name: /dashboard de rh/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/headcount ativo/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Recursos Humanos').first()).toBeVisible();

    await page.goto('/hr/departments');
    await expect(page.getByRole('heading', { name: /^Departamentos$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/job-roles');
    await expect(page.getByRole('heading', { name: /^Cargos$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/positions');
    await expect(page.getByRole('heading', { name: /^Posições$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/schedules');
    await expect(page.getByRole('heading', { name: /jornadas de trabalho/i })).toBeVisible({ timeout: 10_000 });
  });

  test('open employees and create an employee', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/hr/employees');
    await expect(page.getByRole('heading', { name: /^Colaboradores$/i })).toBeVisible({ timeout: 10_000 });

    const createBtn = page.getByRole('button', { name: /novo colaborador/i });
    if (await createBtn.isVisible()) {
      const name = `Colaborador UI ${Date.now()}`;
      await createBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      // basic validation: empty name must be blocked client-side
      await dialog.getByRole('button', { name: /criar colaborador/i }).click();
      await expect(dialog.getByRole('alert')).toContainText(/nome/i);

      await dialog.locator('#emp-fullName').fill(name);
      await dialog.getByRole('button', { name: /criar colaborador/i }).click();

      // creation redirects to the employee detail page
      await expect(page).toHaveURL(/\/hr\/employees\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('tab', { name: /visão geral/i })).toBeVisible();
      await expect(page.getByRole('tab', { name: /movimentações/i })).toBeVisible();

      await page.getByRole('tab', { name: /movimentações/i }).click();
      await expect(page.getByText(/histórico de movimentações/i)).toBeVisible({ timeout: 10_000 });

      // a DRAFT employee offers a (confirmed) admission
      const admitBtn = page.getByRole('button', { name: /^admitir$/i });
      if (await admitBtn.isVisible()) {
        await admitBtn.click();
        const confirm = page.getByRole('dialog');
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: /confirmar admissão/i }).click();
        await expect(page.getByText('Ativo').first()).toBeVisible({ timeout: 15_000 });
      }
    }
  });

  test('open leave, recruitment and reports pages', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/hr/leave');
    await expect(page.getByRole('heading', { name: /afastamentos e férias/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/recruitment');
    await expect(page.getByRole('heading', { name: /^Recrutamento$/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('tab', { name: /requisições/i })).toBeVisible();
    await page.getByRole('tab', { name: /funil de candidatos/i }).click();
    await expect(page.getByText(/funil de candidatos/i).first()).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/candidates');
    await expect(page.getByRole('heading', { name: /^Candidatos$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/competencies');
    await expect(page.getByRole('heading', { name: /^Competências$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/allocations');
    await expect(page.getByRole('heading', { name: /alocações em projetos/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/hr/reports');
    await expect(page.getByRole('heading', { name: /relatórios de rh/i })).toBeVisible({ timeout: 10_000 });
  });

  test('hr api requires auth', async () => {
    const api = await request.newContext({ baseURL: API_BASE });
    const unauth = await api.get('/api/v1/hr/dashboard');
    expect(unauth.status()).toBe(401);
    await api.dispose();
  });
});
