import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('Visual Consolidation — Inter, Dual Themes, Dropdowns & Responsive Audit', () => {
  test('uses local Inter font without external Google Fonts requests and persists theme across reloads', async ({
    page,
  }) => {
    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);

    // Font verification
    const bodyFont = await page.evaluate(() => window.getComputedStyle(document.body).fontFamily);
    expect(bodyFont.toLowerCase()).toContain('inter');
    expect(externalFontRequests).toEqual([]);

    // Switch to Dark -> verify surface background and reload persistence
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'dark');

    // Switch to Light -> verify crisp light surface and reload persistence
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const lightBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor);
    expect(lightBg).not.toBe(darkBg);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Switch to System via Settings page custom Select and verify prefers-color-scheme sync
    await page.goto('/settings');
    const settingsThemeSelect = page.getByRole('combobox', { name: 'Tema de interface' });
    await settingsThemeSelect.click();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'system');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('validates Select keyboard nav, search filter, modal portal bounds and no-FOUC on /login', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });

    // Login screen in dark & light mode (brand lockup + no FOUC via pre-hydration script)
    await page.goto('/login');
    await page.evaluate(() => localStorage.setItem('core.theme', 'dark'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const loginDarkOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(loginDarkOverflow).toBe(false);

    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await login(page);

    // Test searchable portal Select inside Accounting entry editor (>= 10 options) + Escape close
    await page.goto('/accounting/entries/new');
    const accountCombo = page.getByRole('combobox', { name: 'Conta analítica linha 1' });
    await expect(accountCombo).toBeVisible({ timeout: 15_000 });
    await accountCombo.click();
    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible();
    const searchInput = listbox.locator('input[type="text"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('1.1.01.002');
    await expect(listbox.getByRole('option', { name: /1\.1\.01\.002/ })).toBeVisible();

    const box = await listbox.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1366);
    expect(box!.y + box!.height).toBeLessThanOrEqual(768);

    await page.keyboard.press('Escape');
    await expect(listbox).toBeHidden();

    // Test Select inside Modal (Branches -> Nova filial) stays above modal without clipping
    await page.goto('/branches');
    await page.getByRole('button', { name: 'Nova filial' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const companyCombo = dialog.locator('#branch-companyId');
    await companyCombo.click();
    const modalListbox = page.getByRole('listbox');
    await expect(modalListbox).toBeVisible();
    const modalBox = await modalListbox.boundingBox();
    expect(modalBox).not.toBeNull();
    expect(modalBox!.y + modalBox!.height).toBeLessThanOrEqual(768);
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();
  });

  test('validates zero horizontal overflow and visual screenshots across 4 resolutions and both themes', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await login(page);

    const routes = [
      '/',
      '/companies',
      '/customers',
      '/stock-balances',
      '/purchase-orders',
      '/finance',
      '/production',
      '/loads',
      '/crm',
      '/projects',
      '/contracts',
      '/hr',
      '/workflow',
      '/accounting',
      '/fiscal',
      '/integrations',
      '/integrations/apps',
      '/integrations/webhooks',
    ];

    const viewports: Array<[number, number]> = [
      [1440, 900],
      [1366, 768],
      [1024, 768],
      [390, 844],
    ];

    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByTestId('theme-switcher').click();
      await page.locator(`[data-theme-option="${theme}"]`).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      for (const [w, h] of viewports) {
        await page.setViewportSize({ width: w, height: h });
        for (const route of routes) {
          await page.goto(route);
          await page.waitForLoadState('networkidle');
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            hasOverflow: document.documentElement.scrollWidth > window.innerWidth,
          }));
          expect(
            overflow.hasOverflow,
            `Overflow detected on ${route} [${theme}] at ${w}x${h}: ${overflow.scrollWidth} > ${overflow.innerWidth}`,
          ).toBe(false);
        }
      }
    }

    // Save verification screenshots in light and dark mode for manual visual inspection
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="light"]').click();
    await page.goto('/integrations');
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: '/tmp/core-light-integrations-1440.png' });

    await page.goto('/fiscal');
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: '/tmp/core-light-fiscal-1440.png' });

    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="dark"]').click();
    await page.goto('/integrations');
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: '/tmp/core-dark-integrations-1440.png' });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/integrations/apps');
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: '/tmp/core-dark-apps-390.png' });

    expect(consoleErrors).toEqual([]);
  });
});
