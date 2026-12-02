import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

async function assertHeaderWithinBounds(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(150);

  const metrics = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const header = document.querySelector('header');
    if (!header) return { hasHeader: false, docOverflow, headerRect: null, badChildren: [] as string[] };

    const hr = header.getBoundingClientRect();
    const badChildren: string[] = [];
    const controls = header.querySelectorAll('button, select, [data-header-item], .truncate');
    controls.forEach((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (r.top < hr.top - 2 || r.bottom > hr.bottom + 2 || r.left < -1 || r.right > window.innerWidth + 1) {
        badChildren.push(
          `${el.tagName}(${el.getAttribute('aria-label') || el.textContent?.trim() || ''})=[t:${Math.round(r.top)},b:${Math.round(r.bottom)},l:${Math.round(r.left)},r:${Math.round(r.right)}]`,
        );
      }
    });

    return {
      hasHeader: true,
      docOverflow,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      headerRect: { top: hr.top, bottom: hr.bottom, left: hr.left, right: hr.right, height: hr.height },
      badChildren,
    };
  });

  expect(metrics.hasHeader).toBe(true);
  expect(
    metrics.docOverflow,
    `Horizontal overflow at ${width}x${height}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`,
  ).toBe(false);
  expect(metrics.headerRect!.top).toBeGreaterThanOrEqual(0);
  expect(metrics.headerRect!.right).toBeLessThanOrEqual(width + 1);
  expect(
    metrics.badChildren,
    `Header elements out of bounds at ${width}x${height}: ${metrics.badChildren.join('; ')}`,
  ).toEqual([]);
}

test.describe('Top Header Layout & Fiscal Module UI', () => {
  test('top header stays inside viewport across 1440x900, 1366x768, 1024x768, and 390x844 mobile', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await login(page);

    for (const route of ['/', '/fiscal/documents', '/fiscal/apuration']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      for (const [w, h] of [
        [1440, 900],
        [1366, 768],
        [1024, 768],
        [390, 844],
      ] as const) {
        await assertHeaderWithinBounds(page, w, h);
      }
    }

    // Mobile drawer context selectors accessible at 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(page.getByLabel('Organização (mobile)')).toBeVisible();
    await expect(page.getByLabel('Empresa (mobile)')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar menu lateral', exact: true }).click();
  });

  test('navigates all Fiscal screens, simulates tax calculation, creates/prepares XML document, runs apuration and SPED pre-validation', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);

    // 1. Dashboard Fiscal
    await page.goto('/fiscal');
    await expect(page.getByRole('heading', { name: /visão fiscal consolidada/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/regime tributário/i)).toBeVisible();

    // 2. Cadastros & Tabelas
    await page.goto('/fiscal/registers');
    await expect(page.getByRole('heading', { name: /perfis fiscais & tabelas oficiais/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /tabelas oficiais/i }).click();
    await expect(page.getByText('5102')).toBeVisible({ timeout: 15_000 });

    // 3. Regras & Simulador Tributário
    await page.goto('/fiscal/rules');
    await expect(page.getByRole('heading', { name: /regras tributárias & simulador/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /simular cálculo tributário/i }).click();
    await expect(page.getByText(/total tributos:/i)).toBeVisible({ timeout: 15_000 });

    // 4. Documentos Fiscais -> criar rascunho -> preparar XML interno -> cancelar documento de teste
    await page.goto('/fiscal/documents');
    await expect(page.getByRole('heading', { name: /^documentos fiscais$/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /novo documento fiscal/i }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: /criar documento/i }).click();

    await expect(page).toHaveURL(/\/fiscal\/documents\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByText(/aviso de conformidade:/i)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /preparar xml interno/i }).click();
    await expect(page.getByText(/xml rascunho interno \(não transmitido\)/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/autorizacaoSefaz="false"/)).toBeVisible();

    // Limpar documento criado pelo teste cancelando-o para manter base organizada
    await page.getByRole('button', { name: /^cancelar$/i }).click();
    const cancelModal = page.getByRole('dialog');
    await cancelModal.locator('textarea').fill('Cancelamento automático ao fim do teste E2E');
    await cancelModal.getByRole('button', { name: /confirmar/i }).click();
    await expect(page.getByText(/cancelado/i).first()).toBeVisible({ timeout: 15_000 });

    // 5. Apuração & Obrigações Acessórias
    await page.goto('/fiscal/apuration');
    await expect(page.getByRole('heading', { name: /apuração fiscal & obrigações/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /executar apuração do período/i }).click();
    await expect(page.getByText(/apuração fiscal consolidada com sucesso/i)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /pré-validar sped_fiscal/i }).click();
    await expect(page.getByText(/pré-validação preparatória sped_fiscal concluída/i)).toBeVisible({
      timeout: 15_000,
    });

    // 6. Integrações & Conferência
    await page.goto('/fiscal/integrations');
    await expect(page.getByRole('heading', { name: /integrações & auditoria fiscal/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/relatório de conferência por cfop e tributo/i)).toBeVisible();
  });
});
