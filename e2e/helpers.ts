import { expect, type Page } from '@playwright/test';

/**
 * A new organization and its administrator, signed in. The web app has no sign-up form, so this uses
 * the test server's sign-up API (open there only: ALLOW_SIGNUP=true outside production). The page's
 * request context shares the browser's cookies, so the page is signed in afterwards.
 */
export async function signUp(page: Page, name: string) {
  const res = await page.request.post('/api/auth/signup', {
    headers: { 'x-kenyx-request': '1' },
    data: {
      organization: `${name} Org`,
      name,
      email: `${name.toLowerCase()}@example.com`,
      password: 'correct horse battery',
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Let’s Build Something Bigger Together.' })).toBeVisible();
  await expect(page.getByText('Tell us about your business.', { exact: true })).toBeVisible();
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

/** Turns on the check of the transcript before websites are made, in the admin panel, and goes back. */
export async function checkTranscripts(page: Page) {
  await page.goto('/admin/system');
  const toggle = page.getByLabel('Check the transcript before websites are made');
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  // Kept by the server
  await page.reload();
  await expect(toggle).toBeChecked();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start Recording' })).toBeEnabled();
}
