import { expect, test } from '@playwright/test';

// Fake values only. No provider request, account signup, or generation is needed here.
const key = 'browser-security-test-key-not-real';
const accountId = 'c'.repeat(32);
const providerLinks = {
  fal: { name: /fal.ai/, keys: 'https://fal.ai/dashboard/keys', pricing: 'https://fal.ai/pricing' },
  replicate: { name: /Replicate/, keys: 'https://replicate.com/account/api-tokens', pricing: 'https://replicate.com/pricing' },
  cloudflare: { name: /Cloudflare Workers AI/, keys: 'https://dash.cloudflare.com/profile/api-tokens', pricing: 'https://developers.cloudflare.com/workers-ai/platform/pricing/' },
};

test('every Settings provider has official key/pricing links and secret fields are excluded from native forms', async ({ page }) => {
  const outgoing: string[] = [];
  page.on('request', (request) => outgoing.push(request.url(), request.postData() ?? ''));
  await page.goto('/#settings');
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeVisible({ timeout: 20_000 });
  for (const [provider, links] of Object.entries(providerLinks)) {
    await page.getByRole('radio', { name: links.name }).check();
    const token = page.getByLabel(provider === 'fal' ? 'API key' : 'API token', { exact: true });
    await token.fill(key);
    if (provider === 'cloudflare') await page.getByLabel('Account ID', { exact: true }).fill(accountId);
    await expect(token).toHaveAttribute('type', 'password');
    for (const [name, url] of [['Get a key or token', links.keys], ['Provider pricing', links.pricing]]) {
      const link = page.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', url);
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(link).toHaveAttribute('target', '_blank');
    }
    const native = await page.locator('.credential-editor').evaluate((element) => {
      const form = element as HTMLFormElement;
      return { method: form.method, entries: [...new FormData(form)] };
    });
    expect(native).toEqual({ method: 'post', entries: [] });
    await expect(page.getByText('Generating may cost money and starts only when you click Generate.', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(outgoing.join('\n')).not.toContain(key);
  expect(outgoing.join('\n')).not.toContain(accountId);
});

test('even a native submission bypassing React cannot put a token or Account ID into a URL or form body', async ({ page }) => {
  await page.goto('/#settings');
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('radio', { name: /Cloudflare Workers AI/ }).check();
  await page.getByLabel('API token', { exact: true }).fill(key);
  await page.getByLabel('Account ID', { exact: true }).fill(accountId);
  const native: { method: string; url: string; body: string }[] = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && request.method() === 'POST') {
      native.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' });
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body>Native submission intercepted safely</body></html>' });
    } else await route.continue();
  });
  // Production CSP blocks this entirely; the Vite test page additionally proves no named secrets can submit.
  await page.locator('.credential-editor').evaluate((element) => HTMLFormElement.prototype.submit.call(element));
  await expect(page.getByText('Native submission intercepted safely', { exact: true })).toBeVisible();
  expect(native).toHaveLength(1); expect(native[0].method).toBe('POST');
  expect(new URL(native[0].url).search).toBe('');
  expect(JSON.stringify(native)).not.toContain(key); expect(JSON.stringify(native)).not.toContain(accountId);
});

test('Image and Video show selected-provider pricing and a direct-billing cost warning before Generate', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/**', async (route) => { calls += 1; await route.abort(); });
  for (const kind of ['image', 'video'] as const) {
    await page.goto(`/#${kind}`);
    await expect(page.getByLabel('Provider', { exact: true })).toBeEnabled({ timeout: 20_000 });
    for (const provider of kind === 'video' ? ['fal', 'replicate'] as const : ['fal', 'replicate', 'cloudflare'] as const) {
      const links = providerLinks[provider];
      await page.getByLabel('Provider', { exact: true }).selectOption(provider);
      const notice = page.getByRole('complementary', { name: 'Generation cost notice' });
      await expect(notice).toContainText(`Generating ${kind === 'video' ? 'video' : 'images'} may cost money.`);
      await expect(notice).toContainText('bills your provider account directly');
      await expect(notice).toContainText('does not guarantee cancellation or prevent charges');
      const pricing = notice.getByRole('link', { name: /pricing/ });
      const keys = notice.getByRole('link', { name: /Get a/ });
      await expect(pricing).toHaveAttribute('href', links.pricing); await expect(keys).toHaveAttribute('href', links.keys);
      for (const link of [pricing, keys]) await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      const generate = page.getByRole('button', { name: `Generate ${kind}`, exact: true });
      await expect(generate).toHaveAttribute('aria-describedby', await notice.getAttribute('id') as string);
      expect(await generate.evaluate((button) => {
        const warning = document.getElementById(button.getAttribute('aria-describedby') ?? '');
        return Boolean(warning && (warning.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING));
      })).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  expect(calls).toBe(0);
});

test('dialog padding is not a destructive backdrop action, and Escape/backdrop remain usable on repeated opens', async ({ page }) => {
  await page.goto('/');
  const help = page.getByRole('button', { name: 'How Vexa works', exact: true });
  const dialog = page.getByRole('dialog');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await help.click(); await expect(dialog).toBeVisible();
    const padding = await dialog.evaluate((element) => { const box = element.getBoundingClientRect(); return { x: box.left + 2, y: box.top + 2 }; });
    await page.mouse.click(padding.x, padding.y); await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  }
  await help.click(); await expect(dialog).toBeVisible();
  await page.mouse.click(3, 3); await expect(dialog).not.toBeVisible();
});
