import { expect, test, type Page } from '@playwright/test';

const BRAND_FILES = [
  '/assets/brand/core-badge.png',
  '/assets/brand/core-symbol.png',
  '/assets/brand/core-symbol-light.png',
  '/assets/brand/core-wordmark.png',
  '/assets/brand/core-wordmark-light.png',
  '/assets/brand/core-lockup-horizontal.png',
  '/assets/brand/core-lockup-horizontal-light.png',
  '/assets/brand/core-lockup-vertical.png',
  '/assets/brand/core-lockup-vertical-light.png',
  '/assets/brand/core-showcase.png',
];

async function expectNoBrokenVisibleImages(page: Page) {
  const broken = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('img'));
    return imgs
      .filter((img) => {
        const style = window.getComputedStyle(img);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = img.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return !img.complete || img.naturalWidth === 0;
      })
      .map((img) => img.getAttribute('src') || '(no src)');
  });
  expect(broken, `Broken visible images found: ${broken.join(', ')}`).toEqual([]);
}

test.describe('CORE brand assets & dual-theme visual integration', () => {
  test('all dark and light brand PNG assets are served cleanly', async ({ request }) => {
    for (const assetPath of BRAND_FILES) {
      const res = await request.get(assetPath);
      expect(res.status(), `Asset ${assetPath} must return 200`).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
      const body = await res.body();
      expect(body.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
  });

  test('login page renders light & dark brand lockups without broken images', async ({ page }) => {
    const failedAssetResponses: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/assets/') && res.status() >= 400) {
        failedAssetResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Entrar no CORE' })).toBeVisible();

    const faviconHref = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(faviconHref).toBe('/assets/brand/core-badge.png');

    // Switch explicitly to Dark and verify dark lockups
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('img[src="/assets/brand/core-lockup-vertical.png"]')).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    // Switch explicitly to Light and verify light lockups
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('img[src="/assets/brand/core-lockup-vertical-light.png"]')).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    // Mobile viewport Light lockup
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('img[src="/assets/brand/core-lockup-horizontal-light.png"]')).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    expect(failedAssetResponses).toEqual([]);
  });

  test('authenticated shell renders sidebar, collapsed, mobile drawer, and module screens cleanly across themes', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const failedAssetResponses: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/assets/') && res.status() >= 400) {
        failedAssetResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });

    // Verify Dark theme sidebar wordmark
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="dark"]').click();
    const sidebarBadge = page.locator('aside img[src="/assets/brand/core-badge.png"]').first();
    const sidebarWordmarkDark = page.locator('aside img[src="/assets/brand/core-wordmark.png"]').first();
    await expect(sidebarBadge).toBeVisible();
    await expect(sidebarWordmarkDark).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    // Switch to Light theme and verify crisp light wordmark
    await page.getByTestId('theme-switcher').click();
    await page.locator('[data-theme-option="light"]').click();
    const sidebarWordmarkLight = page.locator('aside img[src="/assets/brand/core-wordmark-light.png"]').first();
    await expect(sidebarWordmarkLight).toBeVisible();

    // Collapse sidebar: badge remains visible, wordmark hides
    await page.getByRole('button', { name: 'Recolher menu' }).click();
    await expect(sidebarBadge).toBeVisible();
    await expect(sidebarWordmarkLight).toBeHidden();
    await page.getByRole('button', { name: 'Expandir menu' }).click();
    await expect(sidebarWordmarkLight).toBeVisible();

    for (const route of ['/production', '/crm', '/hr', '/workflow', '/accounting', '/integrations']) {
      await page.goto(route);
      await expect(sidebarBadge).toBeVisible({ timeout: 15_000 });
      await expectNoBrokenVisibleImages(page);
    }

    // Mobile drawer check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(page.locator('div.fixed img[src="/assets/brand/core-badge.png"]')).toBeVisible();
    await expect(page.locator('div.fixed img[src="/assets/brand/core-wordmark-light.png"]')).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    expect(failedAssetResponses).toEqual([]);
  });
});
