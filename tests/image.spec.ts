import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { modelsForProvider, type ImageProvider } from '../shared/image-models';

const fixture = await readFile(new URL('./fixtures/image.png', import.meta.url));
const jpegFixture = await readFile(new URL('./fixtures/image.jpg', import.meta.url));
const accountId = 'b'.repeat(32);
const keys = { fal: 'image-e2e-fal-key-not-real', replicate: 'image-e2e-replicate-token-not-real', cloudflare: 'image-e2e-cloudflare-token-not-real' };
const labels = { fal: /fal.ai/, replicate: /Replicate/, cloudflare: /Cloudflare Workers AI/ };
async function connect(page: Page, provider: ImageProvider = 'fal') {
  await page.goto('/#settings');
  await page.getByRole('button', { name: 'Test connection', exact: true }).waitFor();
  await page.getByRole('radio', { name: labels[provider] }).check();
  await page.getByLabel(provider === 'fal' ? 'API key' : 'API token', { exact: true }).fill(keys[provider]);
  if (provider === 'cloudflare') await page.getByLabel('Account ID', { exact: true }).fill(accountId);
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Image', exact: true }).click();
  await expect(page.getByLabel('Your prompt', { exact: true })).toBeVisible();
}
async function heldGeneration(page: Page) {
  let release!: () => void, arrived!: () => void, finished!: () => void;
  let count = 0;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { arrived = resolve; });
  const done = new Promise<void>((resolve) => { finished = resolve; });
  await page.route('**/api/generate/image', async (route) => {
    count += 1; arrived(); await gate;
    await route.fulfill({ contentType: 'image/png', body: fixture }).catch(() => {});
    finished();
  });
  return { release, started, done, count: () => count };
}

test('model picker is exactly the shared provider allowlist and only offers supported ratios', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/image', async (route) => { calls += 1; await route.abort(); });
  await page.goto('/#image');
  await expect(page.getByLabel('Provider', { exact: true })).toBeEnabled();
  for (const provider of ['fal', 'replicate', 'cloudflare'] as const) {
    await page.getByLabel('Provider', { exact: true }).selectOption(provider);
    expect(await page.getByLabel('Model', { exact: true }).locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual(modelsForProvider(provider).map((model) => model.id));
  }
  await expect(page.getByRole('radio')).toHaveCount(1);
  await expect(page.getByRole('radio', { name: /1:1/ })).toBeChecked();
  await expect(page.getByText('This model has square output only.', { exact: false })).toBeVisible();
  await page.getByLabel('Model', { exact: true }).selectOption('@cf/leonardo/lucid-origin');
  await expect(page.getByRole('radio')).toHaveCount(3);
  await page.getByRole('radio', { name: /16:9/ }).check();
  await page.getByLabel('Model', { exact: true }).selectOption('@cf/black-forest-labs/flux-1-schnell');
  await expect(page.getByRole('radio', { name: /1:1/ })).toBeChecked();
  expect(calls).toBe(0);
});

for (const provider of ['fal', 'replicate', 'cloudflare'] as const) {
  test(`${provider}: explicit generation uses only its saved connection, shows the image, and downloads exact bytes`, async ({ page }) => {
    const requests: unknown[] = [];
    const output = provider === 'cloudflare' ? jpegFixture : fixture;
    const mime = provider === 'cloudflare' ? 'image/jpeg' : 'image/png';
    const extension = provider === 'cloudflare' ? 'jpg' : 'png';
    await page.route('**/api/generate/image', async (route) => {
      requests.push(route.request().postDataJSON());
      expect(new URL(route.request().url()).search).toBe('');
      await route.fulfill({ contentType: mime, body: output });
    });
    await connect(page, provider);
    expect(requests).toHaveLength(0);
    const model = modelsForProvider(provider)[1];
    await page.getByLabel('Model', { exact: true }).selectOption(model.id);
    await page.getByRole('radio', { name: /16:9/ }).check();
    await page.getByLabel('Your prompt', { exact: true }).fill('A sunlit greenhouse beside a still lake.');
    await page.getByRole('button', { name: 'Generate image', exact: true }).click();
    await expect(page.getByRole('img', { name: /^Generated image:/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveAttribute('href', /^blob:/);
    await expect(page.getByRole('region', { name: 'Image canvas', exact: true })).toContainText('64 × 40');
    expect(requests).toEqual([{ provider, model: model.id, prompt: 'A sunlit greenhouse beside a still lake.', aspectRatio: '16:9', credentials: provider === 'cloudflare' ? { apiKey: keys[provider], accountId } : { apiKey: keys[provider] } }]);
    await expect(page.locator('body')).not.toContainText(keys[provider]);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download image', exact: true }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toMatch(new RegExp(`^vexa-${provider}-\\d+\\.${extension}$`));
    expect(await readFile((await download.path())!)).toEqual(output);
    await page.getByRole('button', { name: 'Expand generated image' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    const local = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }));
    expect(local).toEqual({ local: 0, session: 0 });
    await page.reload();
    await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Expand example image' })).toBeVisible();
    expect(requests).toHaveLength(1);
  });
}

test('empty prompts and missing connections have clear inline errors without sending a generation', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/image', async (route) => { calls += 1; await route.abort(); });
  await page.goto('/#image');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('Describe your image');
  await page.getByRole('button', { name: 'Use this prompt' }).click();
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('Add your provider connection');
  await expect(page.getByRole('link', { name: 'Open Settings', exact: true })).toBeVisible();
  expect(calls).toBe(0);
});

test('invalid key, no balance, rate limit, and quota errors are distinct and never echo untrusted messages or retry', async ({ page }) => {
  const failures = [
    { status: 401, code: 'INVALID_KEY', title: 'Invalid API key or token' },
    { status: 402, code: 'INSUFFICIENT_BALANCE', title: 'Insufficient provider balance' },
    { status: 429, code: 'PROVIDER_RATE_LIMITED', title: 'Rate limit reached' },
    { status: 429, code: 'QUOTA_EXCEEDED', title: 'Provider allowance used up' },
    { status: 500, code: 'toString', title: 'Image generation failed' },
  ];
  let calls = 0;
  await page.route('**/api/generate/image', async (route) => {
    const failure = failures[calls++];
    await route.fulfill({ status: failure.status, headers: { 'Retry-After': '30' }, json: { error: { code: failure.code, message: `Never show ${keys.fal}` } } });
  });
  await connect(page);
  await page.getByLabel('Your prompt', { exact: true }).fill('A calm lake at sunrise.');
  for (const [index, failure] of failures.entries()) {
    await page.getByRole('button', { name: 'Generate image', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText(failure.title);
    await expect(page.locator('body')).not.toContainText(keys.fal);
    expect(calls).toBe(index + 1);
    if (failure.code === 'PROVIDER_RATE_LIMITED') await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('30 seconds');
  }
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(keys.fal);
});

test('a failed follow-up request preserves the previous downloadable image', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/image', (route) => {
    calls += 1;
    return calls === 1 ? route.fulfill({ contentType: 'image/png', body: fixture }) : route.fulfill({ status: 402, json: { error: { code: 'INSUFFICIENT_BALANCE' } } });
  });
  await connect(page);
  await page.getByLabel('Your prompt', { exact: true }).fill('An image to keep.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download image', exact: true });
  await expect(link).toBeVisible();
  const original = await link.getAttribute('href');
  await page.getByLabel('Your prompt', { exact: true }).fill('Another idea.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('Insufficient provider balance');
  await expect(page.getByRole('status', { name: 'Studio notification' })).toHaveCount(0);
  await expect(link).toHaveAttribute('href', original!);
  await expect(page.getByRole('img', { name: 'Generated image: An image to keep.', exact: true })).toBeVisible();
  expect(calls).toBe(2);
});

test('rapid clicks create one request; progress is visible; stopping prevents a late response from becoming a result', async ({ page }) => {
  const held = await heldGeneration(page);
  await connect(page);
  await page.getByLabel('Your prompt', { exact: true }).fill('One deliberate image.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click({ clickCount: 2 });
  await held.started;
  await expect(page.getByRole('status', { name: 'Image generation progress' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generating your image…', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Your prompt', { exact: true })).toBeDisabled();
  expect(held.count()).toBe(1);
  await page.getByRole('button', { name: 'Stop waiting', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Image generation status' })).toContainText('may still finish and charge');
  held.release(); await held.done;
  await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Generate image', exact: true })).toBeEnabled();
  expect(held.count()).toBe(1);
});

test('switching provider while waiting cannot show a stale result or reuse another provider’s credentials', async ({ page }) => {
  const held = await heldGeneration(page);
  await connect(page);
  await page.getByLabel('Your prompt', { exact: true }).fill('Keep this prompt when switching.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await held.started;
  await page.getByLabel('Provider', { exact: true }).selectOption('cloudflare');
  await expect(page.getByRole('status', { name: 'Image generation status' })).toContainText('Stopped waiting');
  held.release(); await held.done;
  await expect(page.getByLabel('Your prompt', { exact: true })).toHaveValue('Keep this prompt when switching.');
  await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('@cf/black-forest-labs/flux-1-schnell');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('Add your provider connection');
  expect(held.count()).toBe(1);
});

test('deleting the active connection in another tab invalidates an in-flight generation', async ({ page, context }) => {
  const held = await heldGeneration(page);
  await connect(page);
  const other = await context.newPage();
  await other.goto('/#settings');
  await expect(other.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await page.getByLabel('Your prompt', { exact: true }).fill('Do not restore a deleted connection.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await held.started;
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await other.getByRole('button', { name: 'Delete from this device', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Image generation status' })).toContainText('Stopped waiting');
  held.release(); await held.done;
  await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add in Settings', exact: true })).toBeVisible();
  await other.close();
});

test('invalid image bytes cannot produce a success canvas or download link', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/image', (route) => { calls += 1; return route.fulfill({ contentType: 'image/png', body: '<html>not a PNG</html>' }); });
  await connect(page);
  await page.getByLabel('Your prompt', { exact: true }).fill('A valid prompt.');
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Image generation error' })).toContainText('No usable image was returned');
  await expect(page.getByRole('link', { name: 'Download image', exact: true })).toHaveCount(0);
  expect(calls).toBe(1);
});
