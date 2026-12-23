import { expect, test, type Page } from '@playwright/test';

function navigation(page: Page, isMobile: boolean) {
  return page.getByRole('navigation', { name: isMobile ? 'Mobile navigation' : 'Main navigation', exact: true });
}

test('all four tabs work, including gallery filters and the live video form', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Big ideas start here.' })).toBeVisible();
  await expect(page.getByText('Proxy ready')).toBeVisible();
  const nav = navigation(page, isMobile);
  await nav.getByRole('link', { name: 'Gallery', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Good ideas deserve a home.' })).toBeVisible();
  await page.getByRole('button', { name: /Videos/ }).click();
  await expect(page.getByRole('heading', { name: 'Your first story is still unwritten.' })).toBeVisible();
  await page.getByRole('link', { name: 'Explore the video studio' }).click();
  await expect(page.getByRole('heading', { name: 'Let your ideas move.' })).toBeVisible();
  await expect(page.getByLabel('Duration')).toHaveValue('5');
  await nav.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your studio. Your rules.' })).toBeVisible();
});

test('video prompt tools, duration, and reset work without generating when a connection is missing', async ({ page }) => {
  await page.goto('/#video');
  await page.getByRole('button', { name: 'Use this prompt' }).click();
  await expect(page.getByLabel('Set the scene')).toHaveValue(/cinematic orbit/);
  await page.getByRole('radio', { name: /9:16/ }).check();
  await page.getByLabel('Duration', { exact: true }).selectOption('10');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Video generation error' })).toContainText('Add your video connection');
  await page.getByRole('button', { name: 'Reset video settings' }).click();
  await expect(page.getByLabel('Set the scene')).toHaveValue('');
  await expect(page.getByLabel('Duration', { exact: true })).toHaveValue('5');
});

test('help and expanded artwork dialogs close with Escape', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How Vexa works' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Expand example image' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
});

test('every tab fits the viewport without horizontal overflow or runtime errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const tab of ['image', 'video', 'gallery', 'settings']) {
    await page.goto(`/#${tab}`);
    await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});
