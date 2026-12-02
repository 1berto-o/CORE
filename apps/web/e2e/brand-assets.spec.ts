import { expect, test, type Page } from '@playwright/test';

const BRAND_FILES = [
  '/assets/brand/core-badge.png',
  '/assets/brand/core-symbol.png',
  '/assets/brand/core-wordmark.png',
  '/assets/brand/core-lockup-horizontal.png',
  '/assets/brand/core-lockup-vertical.png',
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

test.describe('CORE brand assets & visual integration', () => {
  test('all standardized brand PNG assets are served cleanly', async ({ request }) => {
    for (const assetPath of BRAND_FILES) {
      const res = await request.get(assetPath);
      expect(res.status(), `Asset ${assetPath} must return 200`).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
      const body = await res.body();
      // PNG magic bytes: 89 50 4E 47
      expect(body.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
  });

  test('login page renders desktop and mobile brand lockups without broken images', async ({ page }) => {
    const failedAssetResponses: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/assets/') && res.status() >= 400) {
        failedAssetResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // Desktop viewport
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Entrar no CORE' })).toBeVisible();

    const faviconHref = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(faviconHref).toBe('/assets/brand/core-badge.png');

    const desktopLockup = page.locator('img[src="/assets/brand/core-lockup-vertical.png"]');
    await expect(desktopLockup).toBeVisible();
    const desktopMetrics = await desktopLockup.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
      rect: el.getBoundingClientRect(),
    }));
    expect(desktopMetrics.complete).toBe(true);
    expect(desktopMetrics.naturalWidth).toBeGreaterThan(0);
    expect(desktopMetrics.rect.width).toBeGreaterThan(80);
    await expectNoBrokenVisibleImages(page);

    // Mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileLockup = page.locator('img[src="/assets/brand/core-lockup-horizontal.png"]');
    await expect(mobileLockup).toBeVisible();
    const mobileMetrics = await mobileLockup.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      naturalWidth: el.naturalWidth,
      rect: el.getBoundingClientRect(),
    }));
    expect(mobileMetrics.complete).toBe(true);
    expect(mobileMetrics.naturalWidth).toBeGreaterThan(0);
    expect(mobileMetrics.rect.width).toBeGreaterThan(80);
    await expectNoBrokenVisibleImages(page);

    expect(failedAssetResponses).toEqual([]);
  });

  test('authenticated shell renders sidebar, collapsed, mobile drawer, and module screens cleanly', async ({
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

    const sidebarBadge = page.locator('aside img[src="/assets/brand/core-badge.png"]').first();
    const sidebarWordmark = page.locator('aside img[src="/assets/brand/core-wordmark.png"]').first();
    await expect(sidebarBadge).toBeVisible();
    await expect(sidebarWordmark).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    // Collapse sidebar: badge remains visible and healthy, wordmark hides
    await page.getByRole('button', { name: 'Recolher menu' }).click();
    await expect(sidebarBadge).toBeVisible();
    await expect(sidebarWordmark).toBeHidden();
    await page.getByRole('button', { name: 'Expandir menu' }).click();
    await expect(sidebarWordmark).toBeVisible();

    // Check key internal module dashboards load cleanly without broken images
    for (const route of ['/production', '/crm', '/hr', '/workflow', '/accounting']) {
      await page.goto(route);
      await expect(sidebarBadge).toBeVisible({ timeout: 15_000 });
      await expectNoBrokenVisibleImages(page);
    }

    // Mobile drawer check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    const drawerBadge = page.locator('div.fixed img[src="/assets/brand/core-badge.png"]');
    const drawerWordmark = page.locator('div.fixed img[src="/assets/brand/core-wordmark.png"]');
    await expect(drawerBadge).toBeVisible();
    await expect(drawerWordmark).toBeVisible();
    await expectNoBrokenVisibleImages(page);

    expect(failedAssetResponses).toEqual([]);
  });
});
