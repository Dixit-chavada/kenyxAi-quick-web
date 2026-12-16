import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers.ts';

const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' })
    : null;

test('sends the website on WhatsApp with a link that opens without sign-in', async ({ page, browser }) => {
  const context = page.context();
  // WhatsApp itself is not opened in tests: the address it is sent to is what counts.
  await context.route('https://wa.me/**', (r) => r.fulfill({ contentType: 'text/html', body: 'WhatsApp' }));
  await signUp(page, 'Farah');
  await page
    .getByLabel('Tell us about your business')
    .fill('My name is Rahul Patel. My business is Prime Engineering. We make gears in Rajkot.');
  await page.getByRole('button', { name: 'Create website' }).click();
  await expect(page.getByText('Websites ready')).toBeVisible({ timeout: 60_000 });
  const card = page.getByRole('article');
  await expect(card).toHaveCount(1);
  const send = card.getByRole('button', { name: 'Send on WhatsApp' }).first();
  await expect(send).toBeVisible();
  // The owner sees no state or admin control next to it.
  await expect(card.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
  await send.scrollIntoViewIfNeeded();
  await shot(page, 'client-card-1366');

  // The panel shows the owner's details first. No number was given in the text, so it is empty.
  await send.click();
  const panel = page.getByRole('dialog', { name: 'Send website on WhatsApp' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Owner name')).toHaveValue('Rahul Patel');
  await expect(panel.getByLabel('Company name')).toHaveValue('Prime Engineering');
  const number = panel.getByLabel('Mobile number');
  await expect(number).toHaveValue('');
  await expect(number).toBeFocused();
  await expect(panel.getByLabel('Message')).toContainText(
    'Hello Rahul, we have prepared a website for Prime Engineering. Take a look: [website link]',
  );
  const submit = panel.getByRole('button', { name: 'Send on WhatsApp' });
  await number.fill('12345');
  await submit.click();
  await expect(panel.getByText('Enter a valid mobile number, for example 98250 12345.')).toBeVisible();
  await number.fill('98250 12345');
  await shot(page, 'panel-1366');
  const [popup] = await Promise.all([context.waitForEvent('page'), submit.click()]);
  await popup.waitForURL(/^https:\/\/wa\.me\/919825012345\?text=/);
  const sent = new URL(popup.url());
  const text = sent.searchParams.get('text')!;
  expect(text).toMatch(/^Hello Rahul, we have prepared a website for Prime Engineering\. Take a look: /);
  const shareUrl = /(http:\/\/127\.0\.0\.1:8190\/s\/[\w-]+)/.exec(text)![1]!;
  expect(text).toContain('Learn more about us: https://www.kenyxai.com/');
  await popup.close();
  await expect(panel).toHaveCount(0);
  // Saved to the business: the panel now starts with that number. Escape closes it.
  await send.click();
  await expect(panel.getByLabel('Mobile number')).toHaveValue('+919825012345');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // A visitor who never signed in.
  const guest = await browser.newContext();
  const visitor = await guest.newPage();
  const res = await visitor.goto(shareUrl);
  expect(res!.status()).toBe(200);
  expect(res!.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await expect(visitor.getByText('Prime Engineering').first()).toBeVisible();
  await expect(visitor).toHaveURL(shareUrl);
  await guest.close();

  await page.setViewportSize({ width: 360, height: 800 });
  await send.scrollIntoViewIfNeeded();
  await expect(send).toBeVisible();
  await shot(page, 'client-card-360');
  await send.click();
  await expect(panel).toBeVisible();
  await shot(page, 'panel-360');
  await page.keyboard.press('Escape');

  // The team: the same action and copying the link, in the bar over the website.
  const websiteId = /\/websites\/([0-9a-f-]+)/.exec(
    (await card.getByRole('link', { name: 'Open website' }).getAttribute('href'))!,
  )![1]!;
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto(`/admin/websites/${websiteId}`);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const bar = page.locator('.float-bar');
  await expect(bar.getByRole('button', { name: 'Send on WhatsApp' })).toBeVisible();
  await bar.getByRole('button', { name: 'Copy link' }).click();
  await expect(bar.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shareUrl);
  await shot(page, 'admin-bar-1366');
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(bar.getByRole('button', { name: 'Send on WhatsApp' })).toBeVisible();
  await shot(page, 'admin-bar-360');
  await bar.getByRole('button', { name: 'Send on WhatsApp' }).click();
  await expect(panel.getByLabel('Mobile number')).toHaveValue('+919825012345');
  await shot(page, 'admin-panel-360');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1366, height: 800 });
  await bar.getByRole('button', { name: 'Send on WhatsApp' }).click();
  await expect(panel).toBeVisible();
  await shot(page, 'admin-panel-1366');
});
