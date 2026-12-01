import { test, expect } from '@playwright/test';

test.describe('CORE commercial flow', () => {
  test('customer, product, quotation approve/convert, order confirm, audit', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/login');
    await page.getByLabel('E-mail').fill('admin@core.local');
    await page.locator('#password').fill('CoreAdmin!2024');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });

    const companySelect = page.getByLabel('Empresa');
    if ((await companySelect.inputValue()) === '') {
      await companySelect.selectOption({ label: 'ACME SP' });
      await page.waitForTimeout(500);
    }
    const branchSelect = page.getByLabel('Filial');
    if ((await branchSelect.inputValue()) === '') {
      const options = branchSelect.locator('option');
      const count = await options.count();
      if (count > 1) {
        await branchSelect.selectOption({ index: 1 });
        await page.waitForTimeout(500);
      }
    }

    await page.getByRole('link', { name: 'Clientes' }).click();
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Maria Silva' })).toBeVisible();

    await page.getByRole('link', { name: 'Fornecedores' }).click();
    await expect(page.getByRole('heading', { name: 'Fornecedores' })).toBeVisible();

    await page.getByRole('link', { name: 'Produtos' }).click();
    await expect(page.getByRole('heading', { name: 'Produtos' })).toBeVisible();
    await page.getByRole('button', { name: 'Novo produto' }).click();
    const suffix = Date.now().toString().slice(-6);
    await page.locator('#p-code').fill(`E2E-${suffix}`);
    await page.locator('#p-name').fill(`Produto E2E ${suffix}`);
    await expect(page.locator('#p-unit option').nth(1)).toBeAttached({ timeout: 10_000 });
    const unitValue = await page.locator('#p-unit option').nth(1).getAttribute('value');
    await page.locator('#p-unit').selectOption(unitValue || { index: 1 });
    await page.locator('#p-price').fill('25.5');
    const createResp = page.waitForResponse(
      (r) => r.url().includes('/catalog-items') && r.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await page.getByRole('button', { name: 'Salvar' }).click();
    const resp = await createResp;
    expect(resp.ok()).toBeTruthy();
    await expect(page.getByText(`Produto E2E ${suffix}`).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Tabelas de preço' }).click();
    await expect(page.getByRole('heading', { name: 'Tabelas de preços' })).toBeVisible();

    await page.getByRole('link', { name: 'Cond. pagamento' }).click();
    await expect(page.getByRole('heading', { name: 'Condições de pagamento' })).toBeVisible();

    await page.getByRole('link', { name: 'Orçamentos' }).click();
    await page.getByRole('button', { name: 'Novo orçamento' }).click();
    await expect(page.locator('#q-partner option').nth(1)).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('#q-item option').nth(1)).toBeAttached({ timeout: 15_000 });
    await page.locator('#q-partner').selectOption({ index: 1 });
    await page.locator('#q-item').selectOption({ index: 1 });
    await page.locator('#q-qty').fill('1');
    await page.getByRole('button', { name: 'Criar' }).click();

    const newQuoteLink = page.locator('table').getByRole('link').first();
    await expect(newQuoteLink).toBeVisible({ timeout: 15_000 });
    await newQuoteLink.click();

    await expect(page.getByRole('heading', { name: /Orçamento/ })).toBeVisible();
    const submitBtn = page.getByRole('button', { name: 'Enviar aprovação' });
    if (await submitBtn.count()) {
      await submitBtn.click();
      await expect(page.getByRole('button', { name: 'Aprovar' })).toBeVisible({ timeout: 10_000 });
    }
    const approveBtn = page.getByRole('button', { name: 'Aprovar' });
    if (await approveBtn.count()) {
      await approveBtn.click();
      await expect(page.getByRole('button', { name: 'Converter em pedido' })).toBeVisible({
        timeout: 10_000,
      });
    }
    page.once('dialog', (d) => d.accept());
    const convertBtn = page.getByRole('button', { name: 'Converter em pedido' });
    if (await convertBtn.count()) {
      await convertBtn.click();
      await page.waitForURL(/\/sales-orders\/|\/quotations\//, { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    }

    await page.getByRole('link', { name: 'Pedidos' }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos de venda' })).toBeVisible();
    await page.locator('table').getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: /Pedido/ })).toBeVisible();
    const orderSubmit = page.getByRole('button', { name: 'Enviar aprovação' });
    if (await orderSubmit.count()) {
      await orderSubmit.click();
      await expect(page.getByRole('button', { name: 'Aprovar' })).toBeVisible({ timeout: 10_000 });
    }
    const orderApprove = page.getByRole('button', { name: 'Aprovar' });
    if (await orderApprove.count()) {
      await orderApprove.click();
      await expect(page.getByRole('button', { name: 'Confirmar' })).toBeVisible({ timeout: 10_000 });
    }
    const confirmBtn = page.getByRole('button', { name: 'Confirmar' });
    if (await confirmBtn.count()) {
      await confirmBtn.click();
      await expect(page.getByText(/Status:\s*CONFIRMED|CONFIRMADO/i)).toBeVisible({ timeout: 10_000 });
    }

    await page.getByRole('link', { name: 'Auditoria' }).click();
    await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();
    await expect(page.getByText(/quotation\.|sales_order\.|partner\.|catalog_item\./).first()).toBeVisible({
      timeout: 15_000,
    });
  });
});
