import { expect, test, type Page, type Route } from '@playwright/test';

const falKey = 'e2e-fal-fake-key-not-real';
const replicateKey = 'e2e-replicate-fake-token-not-real';
const cloudflareKey = 'e2e-cloudflare-fake-token-not-real';
const accountId = 'a'.repeat(32);
const checks: Record<string, string> = { fal: 'authenticated-pricing', replicate: 'authenticated-account', cloudflare: 'account-model-search' };

async function ready(page: Page) {
  await page.goto('/#settings');
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeVisible();
}
async function mockChecks(page: Page, collect: { provider: string; body: unknown }[] = []) {
  await page.route('**/api/providers/*/test', async (route) => {
    const provider = new URL(route.request().url()).pathname.split('/')[3];
    collect.push({ provider, body: route.request().postDataJSON() });
    await route.fulfill({ json: { ok: true, provider, check: checks[provider], checkedAt: new Date().toISOString(), message: 'This upstream text must not be displayed.' } });
  });
}
async function save(page: Page) {
  await page.getByRole('button', { name: /^(Save on this device|Update connection)$/ }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
}
async function vaultSnapshot(page: Page) {
  return page.evaluate(async () => new Promise<{ providers: string[]; plaintext: string; ciphertextText: string; extractable: boolean | null; local: number; session: number }>((resolve, reject) => {
    const opening = indexedDB.open('vexa-device-v1', 1);
    opening.onerror = () => reject(new Error('Test database could not open'));
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(['connections', 'device'], 'readonly');
      const records = tx.objectStore('connections').getAll();
      const names = tx.objectStore('connections').getAllKeys();
      const key = tx.objectStore('device').get('encryption-key');
      tx.oncomplete = () => {
        resolve({ providers: names.result.map(String), plaintext: JSON.stringify(records.result), ciphertextText: records.result.map((record: { ciphertext: ArrayBuffer }) => new TextDecoder().decode(record.ciphertext)).join(''), extractable: (key.result as CryptoKey | undefined)?.extractable ?? null, local: localStorage.length, session: sessionStorage.length });
        db.close();
      };
      tx.onerror = () => { db.close(); reject(new Error('Test database could not be read')); };
    };
  }));
}

test('save persists encrypted credentials locally without automatic transmission; providers stay independent', async ({ page }) => {
  const outgoing: string[] = [];
  page.on('request', (request) => outgoing.push(request.postData() ?? '', request.url()));
  await ready(page);
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await save(page);
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(falKey);
  await expect(page.getByLabel('API key', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByRole('radio', { name: /Replicate/ }).check();
  await page.getByLabel('API token', { exact: true }).fill(replicateKey);
  await save(page);
  await page.reload();
  await expect(page.getByRole('radio', { name: /Replicate/ })).toBeChecked();
  await expect(page.getByLabel('API token', { exact: true })).toHaveValue(replicateKey);
  await page.getByRole('radio', { name: /fal.ai/ }).check();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(falKey);
  const storage = await vaultSnapshot(page);
  expect(storage.providers).toEqual(['fal', 'replicate']);
  expect(storage.extractable).toBe(false);
  expect(storage.plaintext + storage.ciphertextText).not.toContain(falKey);
  expect(storage.plaintext + storage.ciphertextText).not.toContain(replicateKey);
  expect(storage.local).toBe(0);
  expect(storage.session).toBe(0);
  expect(outgoing.join('\n')).not.toContain(falKey);
  expect(outgoing.join('\n')).not.toContain(replicateKey);
});

test('Cloudflare requires and retains the correct Account ID; secrets are masked and can be revealed', async ({ page }) => {
  await ready(page);
  await page.getByRole('radio', { name: /Cloudflare Workers AI/ }).check();
  const token = page.getByLabel('API token', { exact: true });
  await token.fill(cloudflareKey);
  await page.getByLabel('Account ID', { exact: true }).fill('bad-account');
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('32-character');
  await page.getByLabel('Account ID', { exact: true }).fill(accountId.toUpperCase());
  await save(page);
  await page.reload();
  await expect(page.getByLabel('API token', { exact: true })).toHaveValue(cloudflareKey);
  await expect(page.getByLabel('Account ID', { exact: true })).toHaveValue(accountId);
  await expect(token).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show API key or token' }).click();
  await expect(token).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide API key or token' }).click();
  await expect(token).toHaveAttribute('type', 'password');
  const storage = await vaultSnapshot(page);
  expect(storage.plaintext + storage.ciphertextText).not.toContain(accountId);
});

test('a draft can be tested without being saved; only the selected provider receives its details', async ({ page }) => {
  const requests: { provider: string; body: unknown }[] = [];
  await mockChecks(page, requests);
  await ready(page);
  for (const [provider, secret] of [['fal', falKey], ['replicate', replicateKey], ['cloudflare', cloudflareKey]] as const) {
    const label = provider === 'fal' ? /fal.ai/ : provider === 'replicate' ? /Replicate/ : /Cloudflare Workers AI/;
    await page.getByRole('radio', { name: label }).check();
    await page.getByLabel(provider === 'fal' ? 'API key' : 'API token', { exact: true }).fill(secret);
    if (provider === 'cloudflare') await page.getByLabel('Account ID', { exact: true }).fill(accountId);
    expect(requests).toHaveLength(Object.keys(checks).indexOf(provider));
    await page.getByRole('button', { name: 'Test connection', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Connection test result' })).toContainText('Read-only check passed');
    await expect(page.getByRole('status', { name: 'Connection test result' })).toContainText('not saved');
    expect((await vaultSnapshot(page)).providers).toEqual([]);
  }
  expect(requests).toEqual([
    { provider: 'fal', body: { apiKey: falKey } },
    { provider: 'replicate', body: { apiKey: replicateKey } },
    { provider: 'cloudflare', body: { apiKey: cloudflareKey, accountId } },
  ]);
});

test('a failed test is honest, never echoes upstream secrets, and does not delete saved credentials', async ({ page }) => {
  await page.route('**/api/providers/fal/test', (route) => route.fulfill({ status: 403, json: { error: { code: 'PROVIDER_FORBIDDEN', message: `Never display ${falKey}` } } }));
  await ready(page);
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await save(page);
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  const result = page.getByRole('status', { name: 'Connection test result' });
  await expect(result).toContainText('Connection not verified');
  await expect(result).toContainText('not necessarily invalid');
  await expect(page.locator('body')).not.toContainText(falKey);
  expect((await vaultSnapshot(page)).providers).toEqual(['fal']);
});

test('delete is confirmed, survives refresh, and removes only the chosen provider', async ({ page }) => {
  // This multi-provider flow includes two writes, two dialogs, and a fresh storage reopen.
  test.setTimeout(60_000);
  await ready(page);
  await page.getByRole('radio', { name: /Replicate/ }).check();
  await page.getByLabel('API token', { exact: true }).fill(replicateKey);
  await save(page);
  await page.getByRole('radio', { name: /fal.ai/ }).check();
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await save(page);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Keep connection', exact: true }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(falKey);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete from this device', exact: true }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await page.reload();
  // A reload first reopens device storage; wait for the editor, not a fixed delay.
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
  expect((await vaultSnapshot(page)).providers).toEqual(['replicate']);
  await page.getByRole('radio', { name: /Replicate/ }).check();
  await expect(page.getByLabel('API token', { exact: true })).toHaveValue(replicateKey);
});

async function heldCheck(page: Page) {
  let release!: () => void;
  let markArrived!: () => void;
  let markFinished!: () => void;
  const arrived = new Promise<void>((resolve) => { markArrived = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const finished = new Promise<void>((resolve) => { markFinished = resolve; });
  await page.route('**/api/providers/fal/test', async (route: Route) => {
    markArrived();
    await gate;
    await route.fulfill({ json: { ok: true, provider: 'fal', check: checks.fal, checkedAt: new Date().toISOString() } }).catch(() => {});
    markFinished();
  });
  return { arrived, release, finished };
}

test('editing during a pending test cancels it and cannot show a stale successful result', async ({ page }) => {
  const check = await heldCheck(page);
  await ready(page);
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await check.arrived;
  await page.getByLabel('API key', { exact: true }).fill('a-different-fake-key');
  check.release();
  await check.finished;
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Connection test result' })).toHaveCount(0);
});

test('deleting during a pending test cancels it without restoring credentials or a green status', async ({ page }) => {
  const check = await heldCheck(page);
  await ready(page);
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await save(page);
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await check.arrived;
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete from this device', exact: true }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
  check.release();
  await check.finished;
  await expect(page.getByRole('status', { name: 'Connection test result' })).toHaveCount(0);
  expect((await vaultSnapshot(page)).providers).toEqual([]);
});

test('blocked device storage is explained, does not save plaintext, and still allows an unsaved test', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new DOMException('Test-only blocked storage', 'SecurityError'); } });
  });
  await mockChecks(page);
  await ready(page);
  await expect(page.getByRole('alert')).toContainText('No plaintext fallback');
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await expect(page.getByRole('button', { name: 'Save on this device', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Connection test result' })).toContainText('Read-only check passed');
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
});

test('deleting a connection updates another open tab without broadcasting credentials', async ({ page, context }) => {
  await ready(page);
  await page.getByLabel('API key', { exact: true }).fill(falKey);
  await save(page);
  const other = await context.newPage();
  await ready(other);
  await expect(other.getByLabel('API key', { exact: true })).toHaveValue(falKey);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete from this device', exact: true }).click();
  await expect(other.getByLabel('API key', { exact: true })).toHaveValue('');
  await expect(other.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await other.close();
});
