import { expect, test } from '@playwright/test';

test('updating a saved key and Account ID clears verification and persists only the new values', async ({ page }) => {
  const sent: unknown[] = [];
  await page.route('**/api/providers/cloudflare/test', async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, provider: 'cloudflare', check: 'account-model-search', checkedAt: new Date().toISOString() } });
  });
  await page.goto('/#settings');
  await page.getByRole('button', { name: 'Test connection', exact: true }).waitFor();
  await page.getByRole('radio', { name: /Cloudflare Workers AI/ }).check();
  await page.getByLabel('API token', { exact: true }).fill('old-test-token-not-real');
  await page.getByLabel('Account ID', { exact: true }).fill('a'.repeat(32));
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Connection test result' })).toContainText('Read-only check passed');
  await page.getByLabel('API token', { exact: true }).fill('new-test-token-not-real');
  await page.getByLabel('Account ID', { exact: true }).fill('b'.repeat(32));
  await expect(page.getByRole('status', { name: 'Connection test result' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Update connection', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('API token', { exact: true })).toHaveValue('new-test-token-not-real');
  await expect(page.getByLabel('Account ID', { exact: true })).toHaveValue('b'.repeat(32));
  await expect(page.getByRole('status', { name: 'Connection test result' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Connection test result' })).toContainText('Read-only check passed');
  expect(sent).toEqual([
    { apiKey: 'old-test-token-not-real', accountId: 'a'.repeat(32) },
    { apiKey: 'new-test-token-not-real', accountId: 'b'.repeat(32) },
  ]);
});
