import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { videoModelsForProvider, videoProviders, type VideoProvider } from '../shared/video-models';

const video = await readFile(new URL('./fixtures/video.mp4', import.meta.url));
const startImage = await readFile(new URL('./fixtures/start-image.png', import.meta.url));
const keys = { fal: 'video-e2e-fal-key-not-real', replicate: 'video-e2e-replicate-key-not-real' };
const jobId = 'e2e-video-job-only';
async function save(page: Page, provider: VideoProvider = 'fal') {
  await page.goto('/#settings');
  await page.getByRole('button', { name: 'Test connection', exact: true }).waitFor();
  await page.getByRole('radio', { name: provider === 'fal' ? /fal.ai/ : /Replicate/ }).check();
  await page.getByLabel(provider === 'fal' ? 'API key' : 'API token', { exact: true }).fill(keys[provider]);
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
}
async function connect(page: Page, provider: VideoProvider = 'fal') {
  await save(page, provider);
  await page.getByRole('link', { name: 'Video', exact: true }).click();
  await expect(page.getByLabel('Set the scene', { exact: true })).toBeVisible();
}
function ready(route: Parameters<Parameters<Page['route']>[1]>[0]) { return route.fulfill({ contentType: 'video/mp4', body: video }); }

test('video picker is only the shared video allowlist, including when Settings selected Cloudflare', async ({ page }) => {
  await page.goto('/#settings');
  await page.getByRole('radio', { name: /Cloudflare Workers AI/ }).check();
  await page.getByRole('link', { name: 'Video', exact: true }).click();
  await expect(page.getByLabel('Provider', { exact: true })).toHaveValue('fal');
  expect(await page.getByLabel('Provider', { exact: true }).locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual(videoProviders);
  for (const provider of videoProviders) {
    await page.getByLabel('Provider', { exact: true }).selectOption(provider);
    expect(await page.getByLabel('Model', { exact: true }).locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual(videoModelsForProvider(provider).map((model) => model.id));
    await page.getByLabel('Model', { exact: true }).selectOption(videoModelsForProvider(provider)[1].id);
    expect(await page.getByLabel('Duration', { exact: true }).locator('option').evaluateAll((options) => options.map((option) => Number((option as HTMLOptionElement).value)))).toEqual([3, 5, 10, 15]);
    await page.getByLabel('Duration', { exact: true }).selectOption('15');
    await page.getByLabel('Model', { exact: true }).selectOption(videoModelsForProvider(provider)[0].id);
    await expect(page.getByLabel('Duration', { exact: true })).toHaveValue('5');
  }
  await expect(page.getByText('Cloudflare stays available for images, not video generation.', { exact: true })).toBeVisible();
});

for (const provider of videoProviders) for (const withImage of [false, true]) {
  test(`${provider}: ${withImage ? 'image-to-video' : 'text-to-video'} tracks one job and downloads the real MP4 bytes`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.clock.install();
    const submissions: Record<string, unknown>[] = [], checks: Record<string, unknown>[] = [], outputs: Record<string, unknown>[] = [];
    await page.route('**/api/generate/video', async (route) => { submissions.push(route.request().postDataJSON()); await route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued', queuePosition: 2 } } }); });
    await page.route('**/api/generate/video/status', async (route) => { checks.push(route.request().postDataJSON()); await route.fulfill({ json: { job: { id: jobId, status: checks.length === 1 ? 'processing' : 'succeeded' } } }); });
    await page.route('**/api/generate/video/output', async (route) => { outputs.push(route.request().postDataJSON()); await ready(route); });
    await connect(page, provider);
    const model = videoModelsForProvider(provider)[1];
    await page.getByLabel('Model', { exact: true }).selectOption(model.id);
    await page.getByLabel('Duration', { exact: true }).selectOption('15');
    if (withImage) {
      await page.getByLabel('Starting image (optional)', { exact: true }).setInputFiles('tests/fixtures/start-image.png');
      await expect(page.getByRole('img', { name: 'Selected starting frame', exact: true })).toBeVisible();
      await expect(page.getByText(/no aspect ratio override is sent/)).toBeVisible();
      await expect(page.getByRole('radio')).toHaveCount(0);
    } else await page.getByRole('radio', { name: /9:16/ }).check();
    expect(submissions).toHaveLength(0);
    await page.getByLabel('Set the scene', { exact: true }).fill('The camera slowly glides through a sunlit greenhouse.');
    await page.getByRole('button', { name: 'Generate video', exact: true }).click();
    const progress = page.getByRole('status', { name: 'Video job progress', exact: true });
    await expect(progress).toContainText('Waiting in the provider queue');
    await expect(progress).toContainText('Estimated requests ahead: 2');
    await page.clock.runFor(5000);
    await expect(progress).toContainText('Your video is rendering');
    await page.clock.runFor(5000);
    const downloadLink = page.getByRole('link', { name: 'Download video', exact: true });
    await expect(downloadLink).toBeVisible();
    const player = page.getByLabel('Generated video', { exact: true });
    await expect(player).toHaveJSProperty('videoWidth', 160);
    await expect(player).toHaveJSProperty('videoHeight', 120);
    expect(submissions).toEqual([{ provider, model: model.id, prompt: 'The camera slowly glides through a sunlit greenhouse.', duration: 15, aspectRatio: withImage ? 'source' : '9:16', ...(withImage ? { startingImage: `data:image/png;base64,${startImage.toString('base64')}` } : {}), credentials: { apiKey: keys[provider] } }]);
    const reference = { provider, model: model.id, jobId, credentials: { apiKey: keys[provider] } };
    expect(checks).toEqual([reference, reference]); expect(outputs).toEqual([reference]);
    await expect(page.locator('body')).not.toContainText(keys[provider]);
    const downloading = page.waitForEvent('download'); await downloadLink.click(); const download = await downloading;
    expect(download.suggestedFilename()).toMatch(new RegExp(`^vexa-${provider}-\\d+\\.mp4$`));
    expect(await readFile((await download.path())!)).toEqual(video);
    await page.getByRole('button', { name: 'Expand generated video', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await expect(page.getByLabel('Expanded generated video', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    await page.reload();
    await expect(page.getByRole('link', { name: 'Download video', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Set the scene', { exact: true })).toHaveValue('');
    expect(submissions).toHaveLength(1);
  });
}

test('bad starting images are explained locally and never uploaded or silently used', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/generate/video', (route) => { calls += 1; return route.abort(); });
  await page.goto('/#video');
  const file = page.getByLabel('Starting image (optional)', { exact: true });
  const small = await readFile(new URL('./fixtures/image.png', import.meta.url));
  for (const input of [{ name: 'small.png', mimeType: 'image/png', buffer: small }, { name: 'script.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload="alert(1)"></svg>') }, { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 1) }]) {
    await file.setInputFiles(input);
    await expect(page.getByRole('alert', { name: 'Starting image error', exact: true })).toContainText('Use a valid PNG or JPEG');
    await expect(page.getByRole('button', { name: 'Generate video', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Continue without an image', exact: true }).click();
  }
  await file.setInputFiles('tests/fixtures/start-image.png');
  await expect(page.getByRole('img', { name: 'Selected starting frame', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove starting image', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(3);
  expect(calls).toBe(0);
});

test('slow jobs show real stages and elapsed time; pause/resume and removal never create another job', async ({ page }) => {
  await page.clock.install();
  let starts = 0, checks = 0;
  await page.route('**/api/generate/video', (route) => { starts += 1; return route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued' } } }); });
  await page.route('**/api/generate/video/status', (route) => { checks += 1; return route.fulfill({ json: { job: { id: jobId, status: 'processing' } } }); });
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('A single deliberate cinematic scene.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click({ clickCount: 2 });
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Waiting in the provider queue');
  await page.clock.runFor(5000);
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Your video is rendering');
  await page.clock.runFor(65_000);
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Still working.');
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pause status checks', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Status checks paused');
  const before = checks;
  await page.clock.runFor(60_000); expect(checks).toBe(before);
  await expect(page.getByRole('button', { name: 'Generate video', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Resume status checks', exact: true }).click();
  await page.clock.runFor(5000); await expect.poll(() => checks).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Pause status checks', exact: true }).click();
  await page.getByRole('button', { name: 'Remove job from this page', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('not the provider job');
  await page.getByRole('button', { name: 'Keep this job', exact: true }).click();
  await page.getByRole('button', { name: 'Remove job from this page', exact: true }).click();
  await page.getByRole('button', { name: 'Remove local job', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Generate video', exact: true })).toBeEnabled();
  await expect(page.getByRole('status', { name: 'Video generation notice' })).toContainText('not canceled');
  expect(starts).toBe(1);
});

test('invalid key, balance, and rate errors stay distinct, never echo secrets, and do not delete the saved key', async ({ page }) => {
  let starts = 0;
  const failures = [{ status: 401, code: 'INVALID_KEY', title: 'Invalid API key or token' }, { status: 402, code: 'INSUFFICIENT_BALANCE', title: 'Insufficient provider balance' }, { status: 429, code: 'PROVIDER_RATE_LIMITED', title: 'Rate limit reached' }];
  await page.route('**/api/generate/video', (route) => { const failure = failures[starts++]; return route.fulfill({ status: failure.status, json: { error: { code: failure.code, message: keys.fal } }, headers: { 'Retry-After': '30' } }); });
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('A test prompt.');
  for (const [index, failure] of failures.entries()) {
    await page.getByRole('button', { name: 'Generate video', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Video generation error' })).toContainText(failure.title);
    await expect(page.locator('body')).not.toContainText(keys.fal); expect(starts).toBe(index + 1);
  }
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(keys.fal);
});

test('a failed output retrieval can retry the same job without another generation or losing the reference', async ({ page }) => {
  await page.clock.install();
  let starts = 0, checks = 0, outputs = 0;
  await page.route('**/api/generate/video', (route) => { starts += 1; return route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued' } } }); });
  await page.route('**/api/generate/video/status', (route) => { checks += 1; return route.fulfill({ json: { job: { id: jobId, status: 'succeeded' } } }); });
  await page.route('**/api/generate/video/output', (route) => { outputs += 1; return outputs === 1 ? route.fulfill({ status: 502, json: { error: { code: 'OUTPUT_UNAVAILABLE' } } }) : ready(route); });
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('One video, even if the download fails.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Waiting in the provider queue');
  await page.clock.runFor(5000);
  await expect(page.getByRole('alert', { name: 'Video generation error' })).toContainText('Could not retrieve the video');
  await page.getByRole('button', { name: 'Retrieve this video', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toBeVisible();
  expect({ starts, checks, outputs }).toEqual({ starts: 1, checks: 1, outputs: 2 });
});

test('switching video providers pauses the job; resuming uses its original provider key, never the selected other key', async ({ page }) => {
  await page.clock.install();
  await save(page, 'fal'); await save(page, 'replicate');
  await page.getByRole('link', { name: 'Video', exact: true }).click();
  await page.getByLabel('Provider', { exact: true }).selectOption('fal');
  let starts = 0; const checked: Record<string, unknown>[] = [];
  await page.route('**/api/generate/video', (route) => { starts += 1; return route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued' } } }); });
  await page.route('**/api/generate/video/status', (route) => { checked.push(route.request().postDataJSON()); return checked.length === 1 ? route.fulfill({ status: 402, json: { error: { code: 'INSUFFICIENT_BALANCE' } } }) : route.fulfill({ json: { job: { id: jobId, status: 'succeeded' } } }); });
  await page.route('**/api/generate/video/output', ready);
  await page.getByLabel('Set the scene', { exact: true }).fill('Remember which account started this scene.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Waiting in the provider queue');
  await page.getByLabel('Provider', { exact: true }).selectOption('replicate');
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Status checks paused');
  await page.getByRole('button', { name: 'Resume status checks', exact: true }).click();
  await page.clock.runFor(5000);
  const error = page.getByRole('alert', { name: 'Video generation error' });
  await expect(error).toContainText('fal.ai · Insufficient provider balance');
  await expect(error.getByRole('link', { name: 'Open provider dashboard' })).toHaveAttribute('href', 'https://fal.ai/dashboard');
  await page.getByRole('button', { name: 'Resume status checks', exact: true }).click();
  await page.clock.runFor(5000);
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toBeVisible();
  expect(checked).toEqual(Array.from({ length: 2 }, () => ({ provider: 'fal', model: videoModelsForProvider('fal')[0].id, jobId, credentials: { apiKey: keys.fal } })));
  expect(starts).toBe(1);
  await expect(page.getByRole('region', { name: 'Video canvas' })).toContainText('fal.ai');
});

test('deleting the active video connection in another tab pauses retrieval and cannot restore a late success', async ({ page, context }) => {
  await page.clock.install();
  let checks = 0, outputs = 0, entered!: () => void, release!: () => void, finished!: () => void;
  const retrieving = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const done = new Promise<void>((resolve) => { finished = resolve; });
  await page.route('**/api/generate/video', (route) => route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued' } } }));
  await page.route('**/api/generate/video/status', (route) => { checks += 1; return route.fulfill({ json: { job: { id: jobId, status: 'succeeded' } } }); });
  await page.route('**/api/generate/video/output', async (route) => { outputs += 1; entered(); await gate; await ready(route).catch(() => {}); finished(); });
  await connect(page);
  const other = await context.newPage(); await other.goto('/#settings');
  await expect(other.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await page.getByLabel('Set the scene', { exact: true }).fill('A local connection can be removed.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Waiting in the provider queue');
  await page.clock.runFor(5000); await retrieving;
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Retrieving your video');
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await other.getByRole('button', { name: 'Delete from this device', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Status checks paused');
  release(); await done;
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retrieve this video', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Video generation error' })).toContainText('Add your video connection');
  expect({ checks, outputs }).toEqual({ checks: 1, outputs: 1 });
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toHaveCount(0);
  await other.close();
});

test('a failed follow-up generation preserves the previous video download without a stale success toast', async ({ page }) => {
  let starts = 0;
  await page.route('**/api/generate/video', (route) => { starts += 1; return starts === 1 ? route.fulfill({ status: 202, json: { job: { id: jobId, status: 'succeeded' } } }) : route.fulfill({ status: 402, json: { error: { code: 'INSUFFICIENT_BALANCE' } } }); });
  await page.route('**/api/generate/video/output', ready);
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('The original scene.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download video', exact: true });
  await expect(link).toBeVisible(); const original = await link.getAttribute('href');
  await page.getByLabel('Set the scene', { exact: true }).fill('A new idea with insufficient balance.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Video generation error' })).toContainText('Insufficient provider balance');
  await expect(link).toHaveAttribute('href', original!);
  await expect(page.getByRole('region', { name: 'Video canvas' })).toContainText('The original scene.');
  await expect(page.getByRole('status', { name: 'Studio notification' })).toHaveCount(0);
  expect(starts).toBe(2);
});

test('stopping an uncertain submission ignores its late response and never starts polling or claims cancellation', async ({ page }) => {
  let started!: () => void, release!: () => void, finished!: () => void, starts = 0, checks = 0;
  const arrived = new Promise<void>((resolve) => { started = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const done = new Promise<void>((resolve) => { finished = resolve; });
  await page.route('**/api/generate/video', async (route) => { starts += 1; started(); await gate; await route.fulfill({ status: 202, json: { job: { id: jobId, status: 'succeeded' } } }).catch(() => {}); finished(); });
  await page.route('**/api/generate/video/status', (route) => { checks += 1; return route.abort(); });
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('An uncertain submission must not be automatically retried.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click(); await arrived;
  await page.getByRole('button', { name: 'Stop waiting', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video generation notice' })).toContainText('already have been accepted and charged');
  release(); await done;
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toHaveCount(0);
  expect({ starts, checks }).toEqual({ starts: 1, checks: 0 });
});

test('the local wait ceiling pauses a slow job instead of resubmitting or pretending provider cancellation', async ({ page }) => {
  await page.clock.install();
  let starts = 0;
  await page.route('**/api/generate/video', (route) => { starts += 1; return route.fulfill({ status: 202, json: { job: { id: jobId, status: 'queued' } } }); });
  await page.route('**/api/generate/video/status', (route) => route.fulfill({ json: { job: { id: jobId, status: 'processing' } } }));
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('One long-running scene.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Waiting in the provider queue');
  // Skip recurring elapsed-label paints; only the next timer needs the advanced wall clock.
  await page.clock.fastForward(31 * 60 * 1000);
  await expect(page.getByRole('status', { name: 'Video generation notice' })).toContainText('Paused after 30 minutes');
  await expect(page.getByRole('button', { name: 'Resume status checks', exact: true })).toBeVisible();
  expect(starts).toBe(1);
});

test('leaving Video during retrieval ignores late output and drops the memory-only job without a success notification', async ({ page }) => {
  let starts = 0, entered!: () => void, release!: () => void, finished!: () => void;
  const retrieving = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const done = new Promise<void>((resolve) => { finished = resolve; });
  await page.route('**/api/generate/video', (route) => { starts += 1; return route.fulfill({ status: 202, json: { job: { id: jobId, status: 'succeeded' } } }); });
  await page.route('**/api/generate/video/output', async (route) => { entered(); await gate; await ready(route).catch(() => {}); finished(); });
  await connect(page);
  await page.getByLabel('Set the scene', { exact: true }).fill('Do not show an old video after leaving.');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click(); await retrieving;
  await expect(page.getByRole('status', { name: 'Video job progress' })).toContainText('Retrieving your video');
  await page.getByRole('link', { name: 'Image', exact: true }).click();
  release(); await done;
  await expect(page.getByRole('status', { name: 'Studio notification' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Video', exact: true }).click();
  await expect(page.getByLabel('Set the scene', { exact: true })).toHaveValue('');
  await expect(page.getByRole('status', { name: 'Video job progress' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toHaveCount(0);
  expect(starts).toBe(1);
});
