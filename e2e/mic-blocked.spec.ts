import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers.ts';

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

// A browser that does not let the page use the microphone (no flag that answers its question). The whole
// Chromium: the small headless one knows no permissions, every microphone is "not supported" there.
test.use({
  baseURL: 'http://127.0.0.1:8191',
  channel: 'chromium',
  launchOptions: { args: ['--use-fake-device-for-media-stream'] },
});

test('says how to allow it, on the same screen; allowed, the next tap listens', async ({ page, context }) => {
  await signUp(page, 'Blocked');
  for (const width of [1440, 390]) {
    // Everything that is not granted is denied. Grants add up, so the one of the width before is taken back
    await context.clearPermissions();
    await context.grantPermissions(['geolocation']);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/leads/new');
    const mic = page.getByRole('button', { name: 'Tell us your name and number' });
    await page.waitForTimeout(600);
    const before = await mic.boundingBox();
    await mic.click();
    const help = page.getByRole('alert');
    await expect(help).toContainText('The microphone is blocked');
    await expect(help.getByRole('listitem')).toHaveCount(2);
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByText(/Voice is not available/)).toHaveCount(0);
    expect(await mic.boundingBox()).toEqual(before);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(0);
    await shot(page, `mic-blocked-${width}`);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(help).toContainText('The microphone is blocked');
    // Allowed in the browser: the message goes without a reload, and nothing listens before a tap
    await context.grantPermissions(['microphone']);
    await expect(help).toHaveCount(0);
    await expect(page.getByText('Tap the mic and tell us your name and number')).toBeVisible();
    await mic.click();
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
  }
});

test('pictures of the other microphone messages', async ({ page }) => {
  test.skip(!process.env.SHOTS, 'pictures only');
  await signUp(page, 'Nomic');
  for (const [name, error, message] of [
    ['missing', 'NotFoundError', 'none'],
    ['dismissed', 'NotAllowedError', 'Permission dismissed'],
  ] as const) {
    await page.addInitScript(
      ([n, m]) => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException(m, n));
        const state = { state: 'prompt', addEventListener() {}, removeEventListener() {} };
        navigator.permissions.query = () => Promise.resolve(state as unknown as PermissionStatus);
      },
      [error, message] as const,
    );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/leads/new');
      await page.getByRole('button', { name: 'Tell us your name and number' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await shot(page, `mic-${name}-${width}`);
    }
  }
});
