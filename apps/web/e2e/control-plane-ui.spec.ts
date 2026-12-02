import { expect, test, type Page } from '@playwright/test';

async function loginAs(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('Control Plane, Licensing & Provisioning UI', () => {
  test('Platform Admin navigates Control Plane overview, catalog, plans, subscriptions, installations and cryptographic license verifier', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, 'platform@core.local');

    // 1. Overview
    await page.goto('/control-plane');
    await expect(page.getByRole('heading', { name: 'Visão Geral da Plataforma' })).toBeVisible();
    await expect(page.getByText('Módulos no Catálogo')).toBeVisible();
    await expect(page.getByText('core-saas-primary').first()).toBeVisible();

    // 2. Catalog & dependency modal
    await page.goto('/control-plane/catalog');
    await expect(page.getByRole('heading', { name: 'Catálogo de Produtos e Módulos' })).toBeVisible();
    await expect(page.getByText('CORE_ADMIN').first()).toBeVisible();
    await expect(page.getByText('FISCAL').first()).toBeVisible();
    await page.getByRole('button', { name: /Detalhes \/ Editar/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Histórico de alterações do módulo/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 3. Plans & Packages
    await page.goto('/control-plane/plans');
    await expect(page.getByRole('heading', { name: 'Planos e Pacotes de Módulos' })).toBeVisible();
    await expect(page.getByText('CORE_STARTER').first()).toBeVisible();
    await expect(page.getByText('CORE_BUSINESS').first()).toBeVisible();
    await expect(page.getByText('CORE_ENTERPRISE').first()).toBeVisible();

    // 4. Subscriptions & Licenses
    await page.goto('/control-plane/subscriptions');
    await expect(page.getByRole('heading', { name: 'Assinaturas, Entitlements e Licenças' })).toBeVisible();
    await expect(page.getByText('ACME Demonstração').first()).toBeVisible();
    await page.getByRole('button', { name: 'Gerenciar' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Alterar Estado da Assinatura/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 5. Installations & Provisioning + Cryptographic License Verification
    await page.goto('/control-plane/installations');
    await expect(page.getByRole('heading', { name: 'Instalações e Provisionamento' })).toBeVisible();
    await expect(page.getByText('ent-acme-dedicated').first()).toBeVisible();
    await page.getByRole('button', { name: 'Detalhes' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page
      .getByPlaceholder(/Cole aqui o JSON do SignedLicenseEnvelope/i)
      .fill('{"keyId":"cp-key-v1","algorithm":"HMAC-SHA256","payload":{"schemaVersion":1,"licenseNumber":"BAD","organizationId":"11111111-1111-1111-1111-111111111111","modules":["CORE_ADMIN"],"expiresAt":"2026-12-30T00:00:00.000Z","gracePeriodHours":72},"payloadHash":"00","signature":"00"}');
    await page.getByRole('button', { name: /Validar criptograficamente/i }).click();
    await expect(page.getByText(/TAMPERED/).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // 6. Tenant Self-service summary view
    await page.goto('/subscription');
    await expect(page.getByRole('heading', { name: 'Assinatura, Módulos e Limites' })).toBeVisible();
    await expect(page.getByText('Matriz de Entitlements por Módulo')).toBeVisible();
  });

  test('Organization Admin sees own /subscription view without global Control Plane menu items', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, 'admin@core.local');

    await expect(page.getByRole('link', { name: 'Assinatura & Módulos' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Visão Geral CP' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Catálogo de Módulos' })).toHaveCount(0);

    await page.goto('/subscription');
    await expect(page.getByRole('heading', { name: 'Assinatura, Módulos e Limites' })).toBeVisible();
    await expect(page.getByText('CORE_ENTERPRISE').first()).toBeVisible();
  });

  test('validates Light/Dark themes and zero horizontal overflow across 1440, 1366, 1024 and 390 viewports', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAs(page, 'platform@core.local');

    const viewports = [
      { width: 1440, height: 900 },
      { width: 1366, height: 768 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
    ];
    const routes = [
      '/control-plane',
      '/control-plane/catalog',
      '/control-plane/plans',
      '/control-plane/subscriptions',
      '/control-plane/installations',
      '/subscription',
    ];

    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => localStorage.setItem('core.theme', t), theme);
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        for (const route of routes) {
          await page.goto(route);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          );
          expect(overflow).toBe(false);
        }
      }
    }
  });
});
