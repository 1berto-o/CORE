import { expect, type Locator, type Page } from '@playwright/test';

export async function pickSelect(
  page: Page,
  trigger: Locator,
  matcher: string | RegExp | { index: number },
) {
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.click();
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible({ timeout: 10_000 });
  const options = listbox.getByRole('option');

  if (typeof matcher === 'object' && 'index' in matcher) {
    await expect(options.nth(matcher.index)).toBeVisible({ timeout: 15_000 });
    await options.nth(matcher.index).click();
    await expect(listbox).toBeHidden({ timeout: 5_000 });
    return;
  }

  await expect(options.first()).toBeVisible({ timeout: 15_000 });
  const matching = options.filter({ hasText: matcher });
  if ((await matching.count()) === 0 && typeof matcher === 'string') {
    const searchInput = listbox.locator('input[type="text"]');
    if ((await searchInput.count()) > 0) {
      await searchInput.fill(matcher);
    }
  }
  await expect(matching.first()).toBeVisible({ timeout: 10_000 });
  await matching.first().click();
  await expect(listbox).toBeHidden({ timeout: 5_000 });
}

export async function countSelectOptions(page: Page, trigger: Locator): Promise<number> {
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.click();
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible({ timeout: 10_000 });
  const count = await listbox.getByRole('option').count();
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden({ timeout: 5_000 });
  return count;
}
