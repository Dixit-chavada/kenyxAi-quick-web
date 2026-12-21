import { expect, test } from '@playwright/test';
import { checkTranscripts, signUp } from './helpers.ts';

// Chromium's fake microphone beeps; the local stand-in for OpenAI hears each beep as the next word
// of "Hello everyone. My business name is Prime Engineering. …". Everything else is the real app:
// recorder, WebSocket relay through the API, turn cutting, storage and review.

test('shows text growing in the editor while recording, before Stop', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const submissions: string[] = [];
  page.on('request', (r) => r.url().endsWith('/submit') && submissions.push(r.url()));
  const sockets: string[] = [];
  page.on('websocket', (ws) => sockets.push(new URL(ws.url()).pathname));

  await signUp(page, 'Lina');
  await checkTranscripts(page);
  // Older screens ask for consent with a checkbox; newer ones take the microphone press as consent.
  const consent = page.getByLabel(/Everyone in the room/);
  if (await consent.count()) await consent.check();
  await page.getByRole('button', { name: 'Start Recording' }).click();
  // The live connection opens first; on a slow machine that takes a few seconds.
  await expect(page.getByText('Recording…')).toBeVisible({ timeout: 15_000 });

  const live = page.getByLabel('Live transcript, editable');
  await expect(live).toHaveValue(/Hello/, { timeout: 30_000 });
  const early = await live.inputValue();
  // More words arrive while the recording goes on.
  await expect
    .poll(async () => (await live.inputValue()).split(/\s+/).length, { timeout: 30_000 })
    .toBeGreaterThan(early.split(/\s+/).length + 2);
  await expect(page.getByRole('button', { name: 'Stop Recording' })).toBeVisible();
  expect(sockets.filter((p) => p.endsWith('/live'))).toHaveLength(1);

  // An edit while text keeps arriving is kept and not repeated.
  const box = live;
  await box.press('End');
  await box.pressSequentially(' [checked]');
  await expect
    .poll(async () => (await live.inputValue()).split(/\s+/).length, { timeout: 30_000 })
    .toBeGreaterThan((await live.inputValue()).split(/\s+/).length + 1);
  const during = await live.inputValue();
  expect(during.match(/\[checked\]/g)).toHaveLength(1);

  await page.getByRole('button', { name: 'Stop Recording' }).click();
  const dialog = page.getByRole('dialog', { name: 'Check your text' });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const review = dialog.getByRole('textbox').first();
  await expect(review).toHaveValue(/Hello everyone\./);
  await expect(review).toHaveValue(/\[checked\]/);
  // Nothing was generated without an explicit submission.
  expect(submissions).toHaveLength(0);
  expect(problems).toEqual([]);
});
