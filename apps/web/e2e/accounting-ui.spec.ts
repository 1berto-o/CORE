import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('Accounting & General Ledger UI', () => {
  test('chart of accounts, manual entry, posting, reversal, reports, period closing & integration rules', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await login(page);

    // 1. Dashboard Contábil + verificação de consistência de saldos
    await page.goto('/accounting');
    await expect(page.getByRole('heading', { name: /visão contábil consolidada/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/ativo total/i)).toBeVisible();
    await page.getByRole('button', { name: /verificar integridade dos saldos/i }).click();
    await expect(page.getByText(/conferência íntegra/i)).toBeVisible({ timeout: 15_000 });

    // 2. Plano de Contas & Detalhe da Conta
    await page.goto('/accounting/charts');
    await expect(page.getByRole('heading', { name: /plano de contas/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('1.1.01.002')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('4.2.02.001')).toBeVisible();
    const bankRow = page.locator('tr', { hasText: '1.1.01.002' }).first();
    await bankRow.getByRole('link', { name: /detalhes/i }).click();
    await expect(page).toHaveURL(/\/accounting\/accounts\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /1\.1\.01\.002/i })).toBeVisible({ timeout: 15_000 });

    // 3. Lançamento Manual (Rascunho -> Contabilização -> Estorno)
    await page.goto('/accounting/entries/new');
    await expect(page.getByRole('heading', { name: /novo lançamento contábil/i })).toBeVisible({
      timeout: 15_000,
    });

    const form = page.locator('form');
    const journalSelect = form.locator('select').first();
    await expect(journalSelect.locator('option', { hasText: /DIARIO/ })).toBeAttached({ timeout: 15_000 });
    const diarioOpt = await journalSelect.locator('option', { hasText: /DIARIO/ }).first().getAttribute('value');
    await journalSelect.selectOption(diarioOpt!);

    const dateInputs = form.locator('input[type="date"]');
    await dateInputs.nth(0).fill('2026-12-02');
    await dateInputs.nth(1).fill('2026-12-02');

    const uniqueMemo = `Lançamento E2E ${Date.now()}`;
    await form.getByPlaceholder(/apropriação de despesa/i).fill(uniqueMemo);

    const rows = form.locator('tbody tr');
    const debitAccSelect = rows.nth(0).locator('select').nth(0);
    await expect(debitAccSelect.locator('option', { hasText: /4\.2\.02\.001/ })).toBeAttached({ timeout: 15_000 });
    const expOpt = await debitAccSelect.locator('option', { hasText: /4\.2\.02\.001/ }).first().getAttribute('value');
    await debitAccSelect.selectOption(expOpt!);
    await rows.nth(0).locator('select').nth(1).selectOption('DEBIT');
    await rows.nth(0).locator('input[type="number"]').fill('150.00');

    const creditAccSelect = rows.nth(1).locator('select').nth(0);
    const bankOpt = await creditAccSelect.locator('option', { hasText: /1\.1\.01\.002/ }).first().getAttribute('value');
    await creditAccSelect.selectOption(bankOpt!);
    await rows.nth(1).locator('select').nth(1).selectOption('CREDIT');
    await rows.nth(1).locator('input[type="number"]').fill('150.00');

    await expect(form.getByText(/diferença:/i)).toBeVisible();

    // Salvar rascunho primeiro
    await page.getByRole('button', { name: /salvar rascunho/i }).click();
    await expect(page).toHaveURL(/\/accounting\/entries\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByText(/rascunho/i).first()).toBeVisible({ timeout: 15_000 });

    // Contabilizar rascunho
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: /^contabilizar$/i }).click();
    await expect(page.getByText(/partidas contábeis registradas \(somente leitura\)/i)).toBeVisible({
      timeout: 15_000,
    });
    const entryHeading = (await page.locator('h1').textContent()) || '';
    const entryNumberMatch = /LCT-[0-9A-Z-]+/.exec(entryHeading);
    expect(entryNumberMatch).toBeTruthy();

    // Estornar lançamento contabilizado
    await page.getByRole('button', { name: /estornar lançamento/i }).click();
    const revModal = page.getByRole('dialog');
    await expect(revModal).toBeVisible();
    await revModal.locator('textarea').fill('Estorno E2E validado via Playwright');
    await revModal.getByRole('button', { name: /confirmar estorno/i }).click();
    await expect(page.getByRole('heading', { name: /lançamento EST-/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/este lançamento estorna/i)).toBeVisible();

    // 4. Consulta de Razão, Balancete, Balanço Patrimonial & DRE
    await page.goto('/accounting/reports');
    await expect(page.getByRole('heading', { name: /livros & demonstrações contábeis/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/partidas dobradas equilibradas/i)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('tab', { name: /balanço patrimonial/i }).click();
    await expect(page.getByText(/ativo/i).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('tab', { name: /^dre$/i }).click();
    await expect(page.getByText(/receita operacional bruta/i)).toBeVisible({ timeout: 10_000 });

    await page.getByRole('tab', { name: /razão analítico/i }).click();
    await expect(page.getByText(/saldo inicial/i).first()).toBeVisible({ timeout: 10_000 });

    // 5. Fechamento e Reabertura auditada de Período (2026-01)
    await page.goto('/accounting/periods');
    await expect(page.getByRole('heading', { name: /exercícios fiscais, períodos & encerramento/i })).toBeVisible({
      timeout: 15_000,
    });
    const janRow = page.locator('tr', { hasText: '2026-01' }).first();
    await expect(janRow).toBeVisible({ timeout: 15_000 });

    if ((await janRow.getByRole('button', { name: /fechar período/i }).count()) > 0) {
      page.once('dialog', (dialog) => dialog.accept());
      await janRow.getByRole('button', { name: /fechar período/i }).click();
      await expect(janRow.getByRole('button', { name: /reabrir/i })).toBeVisible({ timeout: 15_000 });
    }

    await janRow.getByRole('button', { name: /reabrir/i }).click();
    const reopenDialog = page.getByRole('dialog');
    await expect(reopenDialog).toBeVisible();
    await reopenDialog.locator('textarea').fill('Reabertura auditada E2E mantendo período aberto');
    await reopenDialog.getByRole('button', { name: /confirmar reabertura/i }).click();
    await expect(janRow.getByRole('button', { name: /fechar período/i })).toBeVisible({ timeout: 15_000 });

    // 6. Regras de Integração e Pendências
    await page.goto('/accounting/integrations');
    await expect(page.getByRole('heading', { name: /regras & integrações automáticas/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('tab', { name: /regras de contabilização/i }).click();
    await expect(page.getByText('RULE-STOCK-RECEIPT')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('RULE-AP-GOODS')).toBeVisible();
  });
});
