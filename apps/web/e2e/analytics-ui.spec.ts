import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('BI & Analytics Platform UI', () => {
  test('navigates Executive BI, Domain BI, Drill-down, Reports CSV Export, and Operations Reconciliation', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);

    // 1. Operations page: trigger Sync + Reconcile to guarantee fresh projections
    await page.goto('/analytics/operations');
    await expect(
      page.getByRole('heading', { name: /Operações Analíticas & Reconciliação/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sincronizar', exact: true }).click();
    await expect(page.getByText(/Sincronização incremental concluída/i)).toBeVisible({
      timeout: 35_000,
    });
    await page.getByRole('button', { name: /Reconciliar & Corrigir/i }).click();
    await expect(page.getByText(/Reconciliação concluída:/i)).toBeVisible({ timeout: 35_000 });

    // 2. Executive Dashboard: KPIs, freshness, period preset & comparison, Company/Branch Select
    await page.goto('/analytics');
    await expect(page.getByRole('heading', { name: 'Dashboard Executivo BI' })).toBeVisible();
    await expect(page.getByText('Faturamento Realizado')).toBeVisible();
    await expect(page.getByText(/Última atualização analítica:/i)).toBeVisible();

    await page.getByRole('button', { name: '365 dias' }).click();
    const companyCombo = page.getByRole('combobox', { name: 'Filtrar por empresa' });
    await companyCombo.click();
    await page.getByRole('option').nth(1).click();
    await expect(page.getByText('Faturamento Realizado')).toBeVisible();

    // 3. Domain BI: switch domains (FINANCE, PRODUCTION, HR non-PII) + open Drill-down Modal
    await page.goto('/analytics/domains');
    await expect(page.getByRole('heading', { name: 'BI por Domínio Empresarial' })).toBeVisible();

    const domainSelect = page.getByRole('combobox', { name: 'Selecionar domínio analítico' });
    await domainSelect.click();
    await page.getByRole('option', { name: 'Financeiro' }).click();
    await expect(page.getByText('Contas a Receber Aberto')).toBeVisible();

    await domainSelect.click();
    await page.getByRole('option', { name: 'Recursos Humanos (Sem PII)' }).click();
    await expect(page.getByText('Quadro Ativo (Anonimizado)')).toBeVisible();

    await domainSelect.click();
    await page.getByRole('option', { name: 'Comercial' }).click();
    await page.getByRole('button', { name: '365 dias' }).click();
    await page.getByRole('button', { name: /Drill-down Operacional/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByText(/Drill-down Operacional/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 4. Reports & Audited CSV Export
    await page.goto('/analytics/reports');
    await expect(page.getByRole('heading', { name: 'Relatórios Analíticos' })).toBeVisible();
    await page.getByRole('button', { name: '365 dias' }).click();

    const natureSelect = page.getByRole('combobox', { name: 'Filtrar por natureza do valor' });
    await natureSelect.click();
    await page.getByRole('option', { name: 'Realizado' }).click();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Exportar CSV/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^core-analytics-.*\.csv$/);
  });

  test('validates Light/Dark themes and zero horizontal overflow across 1440, 1366, 1024 and 390 viewports', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await login(page);

    const viewports = [
      { width: 1440, height: 900 },
      { width: 1366, height: 768 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
    ];
    const routes = ['/analytics', '/analytics/domains', '/analytics/reports', '/analytics/operations'];

    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => localStorage.setItem('core.theme', t), theme);
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        for (const route of routes) {
          await page.goto(route);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const hasOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          );
          expect(hasOverflow, `Overflow on ${route} (${theme}) at ${vp.width}x${vp.height}`).toBe(
            false,
          );
        }
      }
    }
  });
});
