import { expect, request, test, type Page } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL || 'http://localhost:3000';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('Projects & Contracts UI', () => {
  test('login and open projects pages, create a project', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/projects');
    await expect(page.getByRole('heading', { name: /dashboard de projetos/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/total de projetos/i)).toBeVisible({ timeout: 10_000 });

    await page.goto('/projects/portfolios');
    await expect(page.getByRole('heading', { name: /^Portfólios$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/projects/programs');
    await expect(page.getByRole('heading', { name: /^Programas$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/projects/list');
    await expect(page.getByRole('heading', { name: /^Projetos$/i })).toBeVisible({ timeout: 10_000 });

    const createBtn = page.getByRole('button', { name: /novo projeto/i });
    if (await createBtn.isVisible()) {
      const name = `Projeto UI ${Date.now()}`;
      await createBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      // basic validation: empty name must be blocked client-side
      await dialog.getByRole('button', { name: /criar projeto/i }).click();
      await expect(dialog.getByRole('alert')).toContainText(/nome/i);

      await dialog.locator('#pj-name').fill(name);
      await dialog.getByRole('button', { name: /criar projeto/i }).click();

      // creation redirects to the project detail page
      await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('tab', { name: /visão geral/i })).toBeVisible();
      await expect(page.getByRole('tab', { name: /wbs/i })).toBeVisible();

      // a DRAFT project offers a (confirmed) transition to planning
      const planBtn = page.getByRole('button', { name: /enviar para planejamento/i });
      if (await planBtn.isVisible()) {
        await planBtn.click();
        const confirm = page.getByRole('dialog');
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: /^confirmar$/i }).click();
        await expect(page.getByText('Planejamento').first()).toBeVisible({ timeout: 15_000 });
      }
    }

    await page.goto('/projects/tasks');
    await expect(page.getByRole('heading', { name: /^Tarefas$/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/projects/timesheets');
    await expect(page.getByRole('heading', { name: /apontamentos de horas/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/projects/reports');
    await expect(page.getByRole('heading', { name: /relatórios de projetos/i })).toBeVisible({ timeout: 10_000 });
  });

  test('login and open contracts pages, create a contract', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/contracts');
    await expect(page.getByRole('heading', { name: /dashboard de contratos/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/contratos ativos/i).first()).toBeVisible({ timeout: 10_000 });

    await page.goto('/contracts/list');
    await expect(page.getByRole('heading', { name: /^Contratos$/i })).toBeVisible({ timeout: 10_000 });

    const createBtn = page.getByRole('button', { name: /novo contrato/i });
    if (await createBtn.isVisible()) {
      const title = `Contrato UI ${Date.now()}`;
      await createBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.locator('#ct-title').fill(title);
      await dialog.getByRole('button', { name: /criar contrato/i }).click();

      await expect(page).toHaveURL(/\/contracts\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('tab', { name: /partes/i })).toBeVisible();
    }

    await page.goto('/contracts/obligations');
    await expect(page.getByRole('heading', { name: /obrigações contratuais/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/contracts/reports');
    await expect(page.getByRole('heading', { name: /relatórios de contratos/i })).toBeVisible({ timeout: 10_000 });
  });

  test('projects and contracts api require auth', async () => {
    const api = await request.newContext({ baseURL: API_BASE });
    for (const path of ['/api/v1/projects/dashboard', '/api/v1/contracts/dashboard']) {
      const unauth = await api.get(path);
      expect([401, 403]).toContain(unauth.status());
    }
    await api.dispose();
  });
});
