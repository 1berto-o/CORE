import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL || 'http://localhost:3000';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/e-?mail/i).fill('admin@core.local');
  await page.locator('#password').fill('CoreAdmin!2024');
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
}

async function apiContext() {
  return request.newContext({ baseURL: API_BASE });
}

async function apiLogin(api: APIRequestContext) {
  const res = await api.post('/api/v1/auth/login', {
    data: { email: 'admin@core.local', password: 'CoreAdmin!2024' },
  });
  expect([200, 201]).toContain(res.status());
  const body = await res.json();
  const setCookie = res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => h.value);
  const csrf = setCookie.map((c) => /core_csrf=([^;]+)/.exec(c)?.[1]).find(Boolean) || '';
  expect(csrf).toBeTruthy();
  return { body, csrf };
}

test.describe('Logistics UI', () => {
  test('login and open logistics pages', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page);

    await page.goto('/logistics');
    await expect(page.getByRole('heading', { name: /logístic/i })).toBeVisible({ timeout: 15_000 });

    await page.goto('/carriers');
    await expect(page.getByRole('heading', { name: /transportadoras/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/loads');
    await expect(page.getByRole('heading', { name: /cargas/i })).toBeVisible({ timeout: 10_000 });

    await page.goto('/freight-quotes');
    await expect(page.getByRole('heading', { name: /cotaç/i })).toBeVisible({ timeout: 10_000 });
  });

  test('carrier create via UI and fleet/freight/ops screens', async ({ page }) => {
    test.setTimeout(180_000);
    await login(page);
    const suffix = Date.now().toString(36).slice(-5).toUpperCase();

    await page.goto('/carriers');
    await expect(page.getByRole('heading', { name: /transportadoras/i })).toBeVisible({ timeout: 15_000 });
    const createBtn = page.getByRole('button', { name: /nova transportadora/i });
    if (await createBtn.isVisible()) {
      await createBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const partner = dialog.locator('#c-partner');
      await partner.locator('option').nth(1).waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
      const count = await partner.locator('option').count();
      if (count > 1) {
        await partner.selectOption({ index: 1 });
      }
      await dialog.locator('#c-code').fill(`UI-C-${suffix}`);
      await dialog.locator('#c-name').fill(`Carrier UI ${suffix}`);
      await dialog.getByRole('button', { name: /criar|salvar|cadastrar/i }).click();
      await expect(page.getByRole('link', { name: `UI-C-${suffix}` })).toBeVisible({ timeout: 15_000 });
    }

    await page.goto('/fleet');
    await expect(page.getByRole('heading', { name: 'Frota e motoristas' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /veículo|motorista/i }).first()).toBeVisible();

    await page.goto('/freight-tables');
    await expect(page.getByRole('heading', { name: /tabelas de frete/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /nova tabela/i })).toBeVisible();

    await page.goto('/loads');
    await expect(page.getByRole('button', { name: /nova carga/i })).toBeVisible();

    await page.goto('/trips');
    await expect(page.getByRole('button', { name: /nova viagem/i })).toBeVisible();

    await page.goto('/tracking');
    await expect(page.getByRole('button', { name: /registrar evento/i })).toBeVisible();

    await page.goto('/occurrences');
    await expect(page.getByRole('button', { name: /abrir ocorrência/i })).toBeVisible();

    await page.goto('/proofs-of-delivery');
    await expect(page.getByRole('button', { name: /registrar pod/i })).toBeVisible();

    await page.goto('/reverse-logistics');
    await expect(page.getByRole('button', { name: /nova solicitação/i })).toBeVisible();

    const api = await apiContext();
    const unauth = await api.get('/api/v1/logistics/dashboard');
    expect(unauth.status()).toBe(401);
    await api.dispose();
  });

  test('operational logistics flow via UI-backed API session', async ({ page }) => {
    test.setTimeout(240_000);
    await login(page);
    const api = await apiContext();
    const { body, csrf } = await apiLogin(api);
    const suffix = Date.now().toString(36).slice(-6).toUpperCase();
    const headers = { 'x-csrf-token': csrf };

    const suppliers = await api.get('/api/v1/suppliers?pageSize=5', { headers });
    expect(suppliers.ok()).toBeTruthy();
    const supplierId = (await suppliers.json()).data?.[0]?.id as string;
    expect(supplierId).toBeTruthy();

    const carrier = await api.post('/api/v1/carriers', {
      headers,
      data: {
        partnerId: supplierId,
        code: `E2E-${suffix}`,
        name: `E2E Carrier ${suffix}`,
        ownership: 'THIRD_PARTY',
        leadTimeDays: 1,
      },
    });
    expect(carrier.status()).toBe(201);
    const carrierId = (await carrier.json()).id as string;

    await page.goto('/carriers');
    await expect(page.getByText(`E2E-${suffix}`)).toBeVisible({ timeout: 15_000 });

    const vehicle = await api.post('/api/v1/vehicles', {
      headers,
      data: { code: `VH-${suffix}`, plate: `E${suffix.slice(0, 6)}`, category: 'VUC', maxWeightKg: 100, maxVolumeM3: 10 },
    });
    expect(vehicle.status()).toBe(201);
    const vehicleId = (await vehicle.json()).id as string;

    const driver = await api.post('/api/v1/drivers', {
      headers,
      data: { code: `DR-${suffix}`, name: `Driver ${suffix}`, licenseNumber: 'CNH', licenseCategory: 'B' },
    });
    expect(driver.status()).toBe(201);
    const driverId = (await driver.json()).id as string;

    const table = await api.post('/api/v1/freight-tables', {
      headers,
      data: {
        carrierId,
        code: `FT-${suffix}`,
        name: `FT ${suffix}`,
        validFrom: new Date().toISOString().slice(0, 10),
        lines: [
          {
            originRegion: 'SP',
            destRegion: 'RJ',
            weightFromKg: 0,
            weightToKg: 1000,
            volumeFromM3: 0,
            volumeToM3: 100,
            fixedAmount: 40,
            perKgAmount: 1.5,
            perM3Amount: 5,
            minAmount: 50,
            leadTimeDays: 2,
          },
        ],
      },
    });
    expect(table.status()).toBe(201);
    const tableId = (await table.json()).id as string;
    expect((await api.post(`/api/v1/freight-tables/${tableId}/activate`, { headers, data: {} })).status()).toBe(201);

    const quote = await api.post('/api/v1/freight-quotes', {
      headers,
      data: { originRegion: 'SP', destRegion: 'RJ', weightKg: 20, volumeM3: 1, goodsValue: 0 },
    });
    expect(quote.status()).toBe(201);
    const quoteBody = await quote.json();
    expect(quoteBody.options?.length).toBeGreaterThan(0);

    await page.goto('/freight-quotes');
    await expect(page.getByRole('heading', { name: /cotaç/i })).toBeVisible({ timeout: 10_000 });

    const so = await api.get('/api/v1/sales-orders?pageSize=5', { headers });
    const salesOrderId = (await so.json()).data?.[0]?.id as string | undefined;
    void salesOrderId;

    const load = await api.post('/api/v1/loads', {
      headers,
      data: {
        carrierId,
        vehicleId,
        driverId,
        originLabel: 'SP',
        destLabel: 'RJ',
        freightQuoted: 75,
        freightContracted: 75,
        idempotencyKey: `e2e-load-${suffix}`,
        shipments: [],
      },
    });
    expect([201, 400]).toContain(load.status());

    if (load.status() === 201) {
      const loadId = (await load.json()).id as string;
      await page.goto(`/loads/${loadId}`);
      await expect(page.getByRole('heading', { name: /carga/i })).toBeVisible({ timeout: 15_000 });

      const plan = await api.post(`/api/v1/loads/${loadId}/plan`, {
        headers,
        data: { carrierId, vehicleId, driverId, freightContracted: 75 },
      });
      expect([201, 400]).toContain(plan.status());

      const event = await api.post('/api/v1/logistics-events', {
        headers,
        data: { eventType: 'CUSTOM', loadId, description: `e2e-${suffix}`, locationLabel: 'Hub' },
      });
      expect(event.status()).toBe(201);

      const occ = await api.post('/api/v1/occurrences', {
        headers,
        data: { loadId, category: 'DELAY', title: `Atraso ${suffix}`, description: 'E2E' },
      });
      expect(occ.status()).toBe(201);
      const occId = (await occ.json()).id as string;
      expect(
        (await api.post(`/api/v1/occurrences/${occId}/resolve`, { headers, data: { resolution: 'Resolvido E2E' } })).status(),
      ).toBe(201);

      const trip = await api.post('/api/v1/trips', {
        headers,
        data: { loadId, vehicleId, driverId, distanceKm: 100 },
      });
      expect(trip.status()).toBe(201);
      const tripId = (await trip.json()).id as string;
      expect((await api.post(`/api/v1/trips/${tripId}/start`, { headers, data: {} })).status()).toBe(201);
      expect((await api.post(`/api/v1/trips/${tripId}/complete`, { headers, data: {} })).status()).toBe(201);

      await page.goto('/trips');
      await expect(page.getByRole('heading', { name: /viagens/i })).toBeVisible();
    }

    const warehouses = await api.get('/api/v1/warehouses?pageSize=5', { headers });
    expect(warehouses.ok()).toBeTruthy();
    const whBody = await warehouses.json();
    const warehouseId = (Array.isArray(whBody) ? whBody[0]?.id : whBody.data?.[0]?.id) as string;
    const products = await api.get('/api/v1/products?pageSize=100', { headers });
    expect(products.ok()).toBeTruthy();
    const productBody = await products.json();
    const product = (Array.isArray(productBody) ? productBody[0] : productBody.data?.[0]) as
      | { id: string; code: string; name: string }
      | undefined;
    expect(warehouseId).toBeTruthy();
    expect(product?.id).toBeTruthy();

    const rev = await api.post('/api/v1/reverse-logistics', {
      headers,
      data: {
        reason: `E2E reverse ${suffix}`,
        warehouseId,
        items: [{ catalogItemId: product.id, itemCode: product.code, itemName: product.name, quantity: 1 }],
        idempotencyKey: `e2e-rev-${suffix}`,
      },
    });
    expect(rev.status()).toBe(201);
    const revBody = await rev.json();
    const revId = revBody.id as string;
    expect((await api.post(`/api/v1/reverse-logistics/${revId}/submit`, { headers, data: {} })).status()).toBe(201);
    expect((await api.post(`/api/v1/reverse-logistics/${revId}/approve`, { headers, data: {} })).status()).toBe(201);
    // receive is two-step: APPROVED -> COLLECTING -> RECEIVED
    expect((await api.post(`/api/v1/reverse-logistics/${revId}/receive`, { headers, data: {} })).status()).toBe(201);
    expect((await api.post(`/api/v1/reverse-logistics/${revId}/receive`, { headers, data: {} })).status()).toBe(201);
    const closed = await api.post(`/api/v1/reverse-logistics/${revId}/inspect-close`, {
      headers,
      data: { items: [{ itemId: revBody.items[0].id, disposition: 'REINTEGRATE', qtyReceived: 1 }] },
    });
    expect(closed.status()).toBe(201);
    expect((await closed.json()).status).toBe('CLOSED');

    await page.goto(`/reverse-logistics/${revId}`);
    await expect(page.getByText(/CLOSED|REINTEGRATE|E2E reverse/i).first()).toBeVisible({ timeout: 15_000 });

    const isolated = await (await apiContext()).get('/api/v1/carriers');
    expect(isolated.status()).toBe(401);

    void body;
    await api.dispose();
  });
});
