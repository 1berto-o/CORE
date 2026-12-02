import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

test.describe('BPM & Workflows UI', () => {
  test('create & publish workflow in visual editor, start instance, decide task, track execution & notifications', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await login(page);

    // 1. Dashboard BPM
    await page.goto('/workflow');
    await expect(page.getByRole('heading', { name: /monitoramento de processos/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/processos em andamento/i)).toBeVisible();

    // 2. Catálogo -> criar novo processo
    await page.goto('/workflow/catalog');
    await expect(page.getByRole('heading', { name: /catálogo de processos/i })).toBeVisible({ timeout: 15_000 });

    const procCode = `WF-E2E-${Date.now()}`;
    const procName = `Fluxo E2E ${Date.now()}`;
    await page.getByRole('button', { name: /novo processo/i }).click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toBeVisible();
    await createDialog.locator('#wf-def-code').fill(procCode);
    await createDialog.locator('#wf-def-name').fill(procName);
    await createDialog.getByRole('button', { name: /criar e abrir editor/i }).click();

    // 3. Editor visual -> desabilitar autoaprovação para permitir teste E2E com mesmo usuário, validar e publicar
    await expect(page).toHaveURL(/\/workflow\/definitions\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: procName })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-node-key="start"]')).toBeVisible();
    await expect(page.locator('[data-node-key="task_1"]')).toBeVisible();
    await expect(page.locator('[data-node-key="end"]')).toBeVisible();

    const selfApproveCheckbox = page.getByLabel(/proibir autoaprovação do iniciador/i);
    if (await selfApproveCheckbox.isChecked()) {
      await selfApproveCheckbox.uncheck();
    }

    await page.getByRole('button', { name: /validar fluxo/i }).click();
    await expect(page.getByText(/fluxo validado com sucesso/i)).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: /publicar versão/i }).click();
    await expect(page.getByText(/versão publicada e ativada/i)).toBeVisible({ timeout: 10_000 });

    // 4. Iniciar instância pelo Editor
    await page.getByRole('button', { name: /iniciar instância/i }).click();
    const startDialog = page.getByRole('dialog');
    await expect(startDialog).toBeVisible();
    await startDialog.getByRole('button', { name: /iniciar execução/i }).click();

    // 5. Detalhes da instância (aguardando na etapa task_1)
    await expect(page).toHaveURL(/\/workflow\/instances\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByText(/mapa de execução/i)).toBeVisible({ timeout: 10_000 });
    const instanceNumber = (await page.locator('h1').textContent())?.split('—')[0]?.trim() || '';
    expect(instanceNumber).toMatch(/^WF-/);

    // 6. Receber e decidir tarefa na Central de Tarefas
    await page.goto('/workflow/tasks');
    await expect(page.getByRole('heading', { name: /central de tarefas e aprovações/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('tab', { name: /^aprovações$/i }).click();
    const row = page.locator('tr', { hasText: instanceNumber }).first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole('button', { name: /decidir/i }).click();

    const decideDialog = page.getByRole('dialog');
    await expect(decideDialog).toBeVisible();
    await decideDialog.locator('#wf-decide-justification').fill('Aprovado via E2E Playwright');
    await decideDialog.getByRole('button', { name: /confirmar decisão/i }).click();
    await expect(decideDialog).not.toBeVisible({ timeout: 15_000 });

    // 7. Acompanhar execução concluída
    await page.goto('/workflow/instances');
    await expect(page.getByRole('heading', { name: /instâncias de processos/i })).toBeVisible({ timeout: 15_000 });
    const instRow = page.locator('tr', { hasText: instanceNumber }).first();
    await expect(instRow).toBeVisible({ timeout: 10_000 });
    await expect(instRow).toContainText(/concluído/i);

    // 8. Consultar notificações internas e relatórios SLA
    await page.goto('/workflow/notifications');
    await expect(page.getByRole('heading', { name: /notificações internas/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(new RegExp(instanceNumber)).first()).toBeVisible({ timeout: 10_000 });

    await page.goto('/workflow/reports');
    await expect(page.getByRole('heading', { name: /relatórios, sla e integrações/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('purchasing.approve_order')).toBeVisible();
  });
});
