import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('Integrations & Ecosystem Platform UI', () => {
  test('manages apps, credentials, webhooks, event catalog and loopback connector end-to-end', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);

    const uniqueSuffix = Date.now().toString().slice(-6);
    const appSlug = `e2e-app-${uniqueSuffix}`;
    const appName = `App E2E ${uniqueSuffix}`;

    // 1. Dashboard de Integrações
    await page.goto('/integrations');
    await expect(page.getByRole('heading', { name: 'Dashboard de Integrações' })).toBeVisible();

    // 2. Criar aplicação & emitir credencial
    await page.goto('/integrations/apps');
    await expect(page.getByRole('heading', { name: 'Aplicações & Credenciais' })).toBeVisible();

    await page.getByRole('button', { name: 'Nova aplicação' }).click();
    await page.locator('#app-name').fill(appName);
    await page.locator('#app-slug').fill(appSlug);
    await page.locator('#app-rl').fill('150');
    await page.getByRole('button', { name: 'Criar aplicação' }).click();

    await expect(page.getByText(appName, { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Inbound HMAC Secret/i)).toBeVisible();

    // Emitir credencial
    const row = page.locator('tr', { hasText: appName });
    await row.getByRole('button', { name: 'Credenciais' }).click();
    await page.locator('#cred-label').fill('Chave E2E');
    await page.getByRole('button', { name: 'Emitir credencial' }).click();
    await expect(page.getByText(/core_cli_/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/core_sec_[A-Za-z0-9_-]{10,}/)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();

    // 3. Webhooks & custom Select filters
    await page.goto('/integrations/webhooks');
    await expect(page.getByRole('heading', { name: 'Webhooks & Entregas' })).toBeVisible();
    await page.getByRole('button', { name: /Entregas & DLQ/i }).click();
    const statusFilterTrigger = page.getByRole('combobox', { name: 'Filtrar status de entrega' });
    await statusFilterTrigger.click();
    await page.getByRole('option', { name: 'DEAD_LETTER (DLQ)' }).click();
    await expect(statusFilterTrigger).toContainText('DEAD_LETTER (DLQ)');

    // 4. Catálogo & Guia
    await page.goto('/integrations/catalog');
    await expect(page.getByRole('heading', { name: /Catálogo de Eventos/i })).toBeVisible();
    await expect(page.getByText('fiscal.document.prepared')).toBeVisible();

    const domainSelect = page.getByRole('combobox', { name: 'Filtrar domínio' });
    await domainSelect.click();
    await page.getByRole('option', { name: 'fiscal', exact: true }).click();
    await expect(page.getByText('fiscal.apuration.completed')).toBeVisible();

    await page.getByRole('button', { name: /Guia de integração/i }).click();
    await expect(page.getByText(/Obter Token OAuth2 Client Credentials/i)).toBeVisible();

    // 5. Conectores & Loopback Demo
    await page.goto('/integrations/connectors');
    await expect(page.getByRole('heading', { name: /Conectores & Fundação/i })).toBeVisible();
    await page.getByRole('button', { name: 'Provisionar Loopback Demo' }).click();
    await expect(page.getByText('CORE_LOOPBACK_DEMO')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Executar loopback' }).click();
    await expect(page.getByText(/SUCCEEDED/)).toBeVisible({ timeout: 10_000 });
  });
});
