import { expect, test } from '@playwright/test';
import { crowd, over, talk } from '../apps/web/tests/voice.ts';
import { signUp } from './helpers.ts';
import { hearing } from './mic.ts';

// A meeting recorded where it is as loud as the people talking: only a hint, in the place of the sound
// display. The recording goes on, whole, and nothing on the page moves. On the server without speech-to-text,
// which shows that the hint needs none; the other server has no sign-ups left for it.
test.use({
  baseURL: 'http://127.0.0.1:8192',
  launchOptions: {
    args: hearing(
      over(crowd(20, -22), [1, talk(5, -24, 120)], [8, talk(5, -22, 200)], [15, talk(4, -24, 130)]),
    ),
  },
});

test('asks to hold the phone closer where it is noisy, and goes on recording', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, 'Noisy');
  await page.getByRole('button', { name: 'Start Recording' }).click();
  const stop = page.getByRole('button', { name: 'Stop Recording' });
  await expect(stop).toBeVisible();
  const box = page.getByRole('region', { name: 'Recording' });
  await expect(page.getByRole('timer')).toHaveText('00:03', { timeout: 15_000 });
  const hint = page.getByText('Noisy here. Hold the phone closer.');
  await expect(hint).toHaveCount(0);
  const before = { box: await box.boundingBox(), stop: await stop.boundingBox() };
  await expect(hint).toBeVisible({ timeout: 30_000 });
  expect({ box: await box.boundingBox(), stop: await stop.boundingBox() }).toEqual(before);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await hint.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/meeting-noisy-${width}.png` });
  }
  await expect(page.getByRole('timer')).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  await expect(page.getByText('could not', { exact: false })).toHaveCount(0);
});
