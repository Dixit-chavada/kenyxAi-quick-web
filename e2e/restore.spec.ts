import { expect, test } from '@playwright/test';
import { signUp } from './helpers.ts';

// Chrome discards a tab that stays in the background for a while (Memory Saver) and loads it again when
// it is opened. A reload does the same to the page: what the person had must come back.

// On the server with live transcription: the main one has reached its limit of ten sign-ups an hour
// from one address.
test.use({ baseURL: 'http://127.0.0.1:8191' });

test('a reload keeps the Leads tab and search, and the name typed in Quick lead', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await signUp(page, 'Resume');
  for (const [name, phone] of [
    ['Ramesh Patel', '98765 43210'],
    ['Sita Shah', '91234 56789'],
  ]) {
    const res = await page.request.post('/api/leads', {
      headers: { 'x-kenyx-request': '1' },
      data: { name, phone, source: 'typed' },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }

  // Admin Leads: the All tab and a search
  await page.goto('/admin/leads');
  await page.getByRole('tab', { name: /^All/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search leads' });
  await search.fill('patel');
  await expect(page.getByText('Sita Shah')).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]tab=all/);
  await expect(page).toHaveURL(/[?&]q=patel/);

  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search leads' })).toHaveValue('patel');
  await expect(page.getByRole('tab', { name: /^All/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Ramesh Patel').first()).toBeVisible();
  await expect(page.getByText('Sita Shah')).toHaveCount(0);

  // Quick lead: a name typed, not saved yet
  await page.goto('/leads/new');
  await page.getByRole('button', { name: 'Type instead' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Kiran Mehta');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('9988776655');
  // Kept as it is typed; give the page a moment, as a person switching tabs would
  await page.waitForTimeout(200);

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Kiran Mehta');
  await expect(page.getByRole('textbox', { name: 'Mobile number' })).toHaveValue('99887 76655');
  // Saved: the draft is forgotten
  await page.getByRole('button', { name: 'Save lead' }).click();
  await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  expect(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((k) => k.startsWith('kenyx.draft:') && k.endsWith(':ql:typed')),
    ),
  ).toEqual([]);

  expect(problems).toEqual([]);
});

test('a page opened by its address starts at the top; a reload and back keep the position', async ({
  page,
}) => {
  await signUp(page, 'Scroll');
  await page.setViewportSize({ width: 1024, height: 500 });
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const open = async (path: string, title: string) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  };

  await open('/admin/system', 'System');
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, 90);
  await expect.poll(scrollY).toBe(90);
  // The position is written shortly after scrolling stops
  await page.waitForTimeout(300);

  await page.reload();
  await expect.poll(scrollY).toBe(90);

  await open('/admin/settings', 'Settings');
  await page.waitForTimeout(500);
  expect(await scrollY(), 'another page opens at the top').toBe(0);

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'System' })).toBeVisible();
  await expect.poll(scrollY).toBe(90);
});
