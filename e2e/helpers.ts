import { expect, type Page } from '@playwright/test';

/**
 * A new organization and its administrator, signed in. The web app has no sign-up form, so this uses
 * the test server's sign-up API (open there only: ALLOW_SIGNUP=true outside production). The page's
 * request context shares the browser's cookies, so the page is signed in afterwards.
 */
export async function signUp(page: Page, name: string) {
  await account(page, name);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Let’s Grow Your Business, Hand in Hand.' })).toBeVisible();
  await expect(
    page.getByText('Share your business story with us. We’d love to hear it.', { exact: true }),
  ).toBeVisible();
}

const headers = { 'x-kenyx-request': '1' };
const password = 'correct horse battery';
const emailOf = (name: string) => `${name.toLowerCase()}@example.com`;

async function account(page: Page, name: string, server = '') {
  const res = await page.request.post(`${server}/api/auth/signup`, {
    headers,
    data: { organization: `${name} Org`, name, email: emailOf(name), password },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/**
 * Signed in to an organization that an earlier test may have made already. A server takes ten sign-ups an
 * hour, so a test that does not need an empty organization shares one.
 */
export async function signInShared(page: Page, name: string, server = '') {
  const res = await page.request.post(`${server}/api/auth/login`, {
    headers,
    data: { email: emailOf(name), password },
  });
  if (!res.ok()) await account(page, name, server);
  await page.goto(`${server}/`);
}

/** From a client-facing page, the admin panel is reached through the account menu only. */
export async function openAdmin(page: Page) {
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Admin panel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
}

/** Pressing the microphone is the confirmation, so the notice must be readable before it. */
export async function expectNotice(page: Page) {
  await expect(
    page.getByText(
      /^By starting, you confirm everyone here agrees to be recorded\. Audio is deleted after \d+ days, the transcript after \d+ days\.$/,
    ),
  ).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
}

/** Nothing but the box: no interview guide below or beside it. */
export async function expectNoGuide(page: Page) {
  await expect(page.getByText(/Next Business Owner/)).toHaveCount(0);
  for (const name of ['Name', 'Contact number', 'Business name', 'What they do']) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }
}

/** Turns on the popup with the text before websites are made, in the admin panel, and goes back. */
export async function checkTranscripts(page: Page) {
  await page.goto('/admin/system');
  const toggle = page.getByLabel('Show the text in a popup before the website is made');
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  // Kept by the server
  await page.reload();
  await expect(toggle).toBeChecked();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start Recording' })).toBeEnabled();
}
