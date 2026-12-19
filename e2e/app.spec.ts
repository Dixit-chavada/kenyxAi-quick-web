import { expect, test, type Page } from '@playwright/test';
import { checkTranscripts, expectNoGuide, expectNotice, openAdmin, signUp } from './helpers.ts';

const shot = (page: Page, name: string) =>
  process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null;

const noSidewaysScroll = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    )
    .toBeLessThanOrEqual(0);

test('from one microphone to two published-ready websites', async ({ page }) => {
  const problems: string[] = [];
  // Playwright inspects the preview with its own script, which the sandbox rightly refuses.
  const ours = (m: string) => !m.startsWith('Blocked script execution');
  page.on('console', (m) => m.type() === 'error' && ours(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  const submissions: string[] = [];
  page.on('request', (r) => r.url().endsWith('/submit') && submissions.push(r.url()));

  await signUp(page, 'Asha');
  await checkTranscripts(page);
  problems.length = 0; // the first "who am I" request is answered with 401
  await shot(page, '01-record');

  const start = page.getByRole('button', { name: 'Start Recording' });
  await expectNotice(page);
  await expectNoGuide(page);
  await expect(start).toBeEnabled();
  await expect(start).toHaveAttribute('title', 'Start Recording');
  await start.click();
  await expect(page.getByText('Recording…')).toBeVisible();
  await expectNoGuide(page);
  await expect(page.getByRole('button', { name: /Submit/ })).toHaveCount(0);

  const live = page.getByLabel('Live transcript, editable');
  await expect(live).toHaveValue(/provisional words/, { timeout: 30_000 });
  await shot(page, '02-live');

  await openAdmin(page);
  await page.getByRole('link', { name: 'Meetings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Meetings' })).toBeVisible();
  await page.getByRole('banner').getByRole('link', { name: 'Recording' }).click();
  await expect(live).toHaveValue(/provisional words/);

  await page.getByRole('button', { name: 'Stop Recording' }).click();
  await expect(page.getByRole('heading', { name: 'Review the transcript' })).toBeVisible({ timeout: 30_000 });
  const second = page.getByLabel('Owner 2: transcript text, editable');
  await expect(second).toHaveValue(/Amit Shah/);
  await expect(second).not.toHaveValue(/provisional/);
  await second.fill((await second.inputValue()).replace('ABC Industries', 'ABC Valves'));
  await expect(page.getByText('Draft saved')).toBeVisible();
  await page.reload();
  await expect(second).toHaveValue(/ABC Valves/);
  for (const box of await page.getByLabel('Boundary checked').all()) await box.check();
  await shot(page, '03-review');

  expect(submissions).toHaveLength(0);
  await page.getByRole('button', { name: 'Submit & Generate Websites' }).click();
  const dialog = page.getByRole('dialog');
  const send = dialog.getByRole('button', { name: 'Submit & Generate Websites' });
  await expect(send).toBeDisabled();
  await dialog.getByLabel(/I have reviewed/).check();
  await shot(page, '04-submit');
  await send.dblclick();

  // While they are created, the orb shows what happens now and the three steps; no owners, counts or timer.
  const box = page.getByRole('region', { name: 'Meeting' });
  await expect(box.getByRole('heading', { name: 'Generating' })).toBeVisible({ timeout: 20_000 });
  await expect(box.getByRole('listitem').filter({ hasText: 'Listening' })).not.toHaveAttribute(
    'aria-current',
  );
  await expect(box.locator('[aria-current="step"]')).toHaveText(/Analyzing|Building your website/);
  await expect(box).not.toContainText(/Prime Engineering|ABC|ready|Owner/);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await shot(page, '04b-creating');

  await expect(page.getByText('Websites ready')).toBeVisible({ timeout: 40_000 });
  expect(submissions).toHaveLength(1);
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('article').nth(0)).toContainText('Prime Engineering');
  // The business owner sees the name and the website only: no state, checks, counts or contact details.
  await expect(page.getByRole('article').nth(0)).not.toContainText(/Awaiting review|to check|\+91/);
  const meetingId = new URL(page.url()).pathname.split('/').pop()!;
  const { cards } = await (await page.request.get(`/api/meeting-sessions/${meetingId}/results`)).json();
  expect(cards[0].contactNumber).toBe('+919876543210');
  expect(cards[1].contactNumber).toBeNull();
  await shot(page, '05-results');

  await page.getByRole('article').nth(1).getByRole('link', { name: 'Open website' }).click();
  // The meeting page with its small previews stays until the website page has replaced it.
  await expect(page).toHaveURL(/\/websites\//);
  await expect(page.getByRole('article')).toHaveCount(0);
  const site = page.frameLocator('iframe');
  await expect(site.getByRole('heading', { level: 1 })).toContainText('ABC Valves');
  await expect
    .poll(() =>
      site
        .locator('img')
        .first()
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0);
  await shot(page, '06-preview');
  // The website fills the window and scrolls inside, with nothing on it but a way back.
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight),
  ).toBeLessThanOrEqual(0);
  const frame = await page.getByTitle('Website preview').boundingBox();
  expect(frame!.width).toBe(page.viewportSize()!.width);
  for (const name of [/Approve/, /Publish/, /Details/, /Request changes/, /Mobile/]) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }
  await expect(page.getByText(/Awaiting review/)).toHaveCount(0);

  // The decisions are made in the admin panel, on the same full view with a bar.
  const websiteId = new URL(page.url()).pathname.split('/').pop()!;
  await page.goto('/admin');
  // The row's name opens the business; its button opens the preview.
  await page
    .getByRole('region', { name: 'Websites to review' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'ABC Valves', exact: true }) })
    .getByRole('link', { name: 'Open preview' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/websites/${websiteId}$`));
  await expect(page.getByText('Awaiting review')).toBeVisible();
  await page.getByRole('button', { name: 'Hide the bar' }).click();
  await expect(page.getByRole('button', { name: 'Approve this version' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the bar' }).click();
  await page.getByRole('button', { name: 'Mobile' }).click();
  await shot(page, '07-preview-mobile');

  await page.getByRole('button', { name: 'Approve this version' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const link = page.getByRole('link', { name: 'Open the live website' });
  await expect(link).toBeVisible();
  const url = (await link.getAttribute('href'))!;
  expect(problems).toEqual([]);

  // A visitor without an account sees the published site, and only that one.
  const visitor = await page.context().browser()!.newContext();
  const visit = await visitor.newPage();
  const broken: string[] = [];
  visit.on('response', (r) => r.status() >= 400 && broken.push(r.url()));
  await visit.goto(url);
  await expect(visit.getByRole('heading', { level: 1 })).toContainText('ABC Valves');
  await expect(visit.locator('a[href^="tel:"]')).toHaveCount(0);
  await noSidewaysScroll(visit);
  await visit.setViewportSize({ width: 360, height: 740 });
  await noSidewaysScroll(visit);
  await shot(visit, '08-site-mobile');
  expect(broken).toEqual([]);
  await visitor.close();

  await page.getByRole('button', { name: 'Details' }).click();
  // The details are corrected inside the dialog, beside the website, not on the admin page.
  await page.getByRole('button', { name: 'Edit details' }).click();
  const edit = page.getByRole('region', { name: 'Edit details' });
  await expect(edit.getByRole('heading', { name: 'Business' })).toBeVisible();
  await shot(page, '09-business');
  await edit.getByLabel('Locations (one per line)').fill('Surat\nVapi');
  await edit.getByRole('button', { name: 'Save corrections' }).click();
  await expect(edit.getByText('Corrections saved. Make the website again to use them.')).toBeVisible();
  await edit.getByRole('button', { name: 'Make the website again' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The new version is made from the corrections: its footer names the corrected area.
  await expect(
    page.frameLocator('iframe[title="Website preview"]').getByText('Surat · Vapi').first(),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Awaiting review').first()).toBeVisible();
  // The admin page of the business still opens, with the saved corrections and their sources.
  const { businessId } = (await (await page.request.get(`/api/websites/${websiteId}`)).json()) as {
    businessId: string;
  };
  await page.goto(`/admin/businesses/${businessId}`);
  await expect(page.getByRole('heading', { name: 'Where each fact comes from' })).toBeVisible();
  await expect(page.getByLabel('Locations (one per line)')).toHaveValue('Surat\nVapi');
  await expect(page.getByText('The details changed after the website was made.')).toHaveCount(0);
  await page.goto('/admin/publishing');
  // Every website made is listed; the other business still waits for review, this one is online.
  await expect(page.getByRole('tab', { selected: true })).toContainText('Awaiting review');
  await page.getByRole('tab', { name: /Online/ }).click();
  await shot(page, '10-publishing');
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.getByRole('button', { name: 'Unpublish' })).toHaveCount(0);
  expect((await page.request.get(url)).status()).toBe(404);
});

test('starting a recording changes only the inside of the box, and Stop leads on to the websites', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signUp(page, 'Kavya');
  const heading = page.getByRole('heading', { level: 1, name: 'Let’s Grow Your Business, Hand in Hand.' });
  const box = page.getByRole('region', { name: 'Recording' });
  const top = page.getByRole('banner');
  const before = { heading: await heading.boundingBox(), box: await box.boundingBox() };
  await expect(top.getByRole('img', { name: 'KenyxAI' })).toBeVisible();

  await page.getByRole('button', { name: 'Start Recording' }).click();
  await expect(page.getByText('Recording…')).toBeAttached();
  await expect(page).toHaveURL(/\/meetings\//);
  await expect(page.getByRole('button', { name: 'Stop Recording' })).toBeVisible();
  await expect(page.getByLabel('Live transcript, editable')).toHaveValue(/provisional words/, {
    timeout: 30_000,
  });
  const after = { heading: await heading.boundingBox(), box: await box.boundingBox() };
  await expect(top.getByRole('img', { name: 'KenyxAI' })).toBeVisible();
  await expect(top.getByRole('button', { name: 'Account' })).toBeVisible();
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(after.box![key] - before.box![key]), `box ${key}`).toBeLessThanOrEqual(4);
    expect(Math.abs(after.heading![key] - before.heading![key]), `heading ${key}`).toBeLessThanOrEqual(4);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight),
  ).toBeLessThanOrEqual(0);
  await noSidewaysScroll(page);

  // By default the websites are made right after Stop: the box works on, with nothing to press.
  await page.getByRole('button', { name: 'Stop Recording' }).click();
  const meeting = page.getByRole('region', { name: 'Meeting' });
  await expect(meeting.getByRole('heading', { name: 'Generating' })).toBeVisible();
  await expect(meeting.locator('[aria-current="step"]')).toHaveText('Building your website', {
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: 'Submit & Generate Websites' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Review the transcript' })).toHaveCount(0);
  const placed = await heading.boundingBox();
  expect(Math.abs(placed!.y - before.heading!.y)).toBeLessThanOrEqual(4);
});

// The server allows ten sign-ups an hour from one address, so some tests share one.
test('recovers by itself when the server answers again, and deletes from the admin panel', async ({
  page,
}) => {
  await signUp(page, 'Mira');
  await checkTranscripts(page);
  const uploaded = page.waitForResponse((r) => r.url().includes('upload-part') && r.ok());
  await page.getByRole('button', { name: 'Start Recording' }).click();
  await uploaded;
  await page.getByRole('button', { name: 'Stop Recording' }).click();
  const review = page.getByRole('heading', { name: 'Review the transcript' });
  await expect(review).toBeVisible({ timeout: 30_000 });

  // The server stops answering, and the page asks again when it is shown again.
  await page.route('**/api/meeting-sessions/**', (r) => r.abort('connectionrefused'));
  await page.waitForTimeout(5500);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const lost = page.getByText('Connection lost. Trying again…');
  await expect(lost).toBeVisible();
  await expect(review).toBeVisible();
  await page.waitForTimeout(3000);
  await page.unroute('**/api/meeting-sessions/**');
  await expect(lost).toHaveCount(0, { timeout: 20_000 });
  await expect(review).toBeVisible();

  // Deleting is in the admin panel only.
  const id = new URL(page.url()).pathname.split('/').pop()!;
  await page.goto(`/admin/meetings/${id}`);
  await page.getByRole('button', { name: 'Delete audio' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete audio' }).click();
  await expect(page.getByRole('button', { name: 'Delete audio' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete meeting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete meeting' }).click();
  await expect(page).toHaveURL(/\/admin\/meetings$/);
  expect((await page.request.get(`/api/meeting-sessions/${id}`)).status()).toBe(404);
});

test('recovers a recording after the page was reloaded', async ({ page }) => {
  await signUp(page, 'Bina');
  await checkTranscripts(page);
  const uploaded = page.waitForResponse((r) => r.url().includes('upload-part') && r.ok());
  await page.getByRole('button', { name: 'Start Recording' }).click();
  await uploaded;
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This recording was interrupted' })).toBeVisible();
  await page.getByRole('button', { name: 'Use the saved audio' }).click();
  await expect(page.getByRole('heading', { name: 'Review the transcript' })).toBeVisible({ timeout: 30_000 });
});

test('fits a phone, and throws a recording away on request', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page, 'Chetna');
  await noSidewaysScroll(page);
  await shot(page, '11-phone');
  for (const path of ['', '/meetings', '/publishing', '/team', '/system']) {
    await page.goto(`/admin${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await noSidewaysScroll(page);
  }
  await shot(page, '12-phone-admin');

  // A recording can be thrown away: asked once, kept on "Keep recording", gone on "Discard".
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Recording' }).click();
  await expect(page.getByText('Recording…')).toBeAttached({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]+$/);
  const id = new URL(page.url()).pathname.split('/').pop()!;
  await page.getByRole('button', { name: 'Cancel recording' }).click();
  await page.getByRole('button', { name: 'Keep recording' }).click();
  await expect(page.getByText('Recording…')).toBeAttached();
  await page.getByRole('button', { name: 'Cancel recording' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Recording…')).toHaveCount(0);
  await expect(page.getByLabel('Tell us about your business')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Start Recording' })).toBeEnabled();
  await expect(page.getByText(/stopped|could not/i)).toHaveCount(0);
  const meeting = await (await page.request.get(`/api/meeting-sessions/${id}`)).json();
  expect(meeting.status).toBe('CANCELLED');
  // The discarded meeting is not shown to the business owner again.
  await page.goto(`/meetings/${id}`);
  await expect(page).toHaveURL(/\/$/);
});

test('explains what to do when the microphone is blocked, and makes the website from typed text', async ({
  page,
}) => {
  // Headless Chromium cannot show the prompt, so the refusal is raised the way a browser does.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await signUp(page, 'Daksha');
  const about = page.getByLabel('Tell us about your business');
  await about.fill('My name is Rahul Patel. My business is Prime Engineering. We make gears in Rajkot.');
  await page.getByRole('button', { name: 'Start Recording' }).click();
  await expect(page.getByText(/The browser blocked the microphone/)).toBeVisible();
  await expect(page.getByText('Recording…')).toHaveCount(0);
  // Nothing typed is lost when the microphone is refused: the website can be made from the text instead.
  await expect(page).toHaveURL(/\/$/);
  await expect(about).toHaveValue(/Prime Engineering/);

  await page.getByRole('button', { name: 'Create website' }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]+$/);
  const box = page.getByRole('region', { name: 'Meeting' });
  await expect(box.getByRole('heading', { name: 'Generating' })).toBeVisible();
  await expect(page.getByText('Websites ready')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('Prime Engineering');
});

test('shows business owners no admin navigation beyond the account menu', async ({ page }) => {
  await signUp(page, 'Esha');
  await checkTranscripts(page);
  const adminLinks = page.locator('a[href^="/admin"]');
  const onlyInAccountMenu = async () => {
    await expect(page.getByRole('navigation')).toHaveCount(0);
    // Deleting, and renaming with the date label, belong to the admin panel.
    await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
    await expect(page.getByLabel('Meeting title', { exact: true })).toHaveCount(0);
    await expect(adminLinks.filter({ visible: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(adminLinks.filter({ visible: true })).toHaveText(['Admin panel']);
    await page.keyboard.press('Escape');
    await expect(adminLinks.filter({ visible: true })).toHaveCount(0);
  };
  await onlyInAccountMenu();
  const uploaded = page.waitForResponse((r) => r.url().includes('upload-part') && r.ok());
  await page.getByRole('button', { name: 'Start Recording' }).click();
  await uploaded;
  await onlyInAccountMenu();
  await page.getByRole('button', { name: 'Stop Recording' }).click();
  await expect(page.getByRole('heading', { name: 'Review the transcript' })).toBeVisible({ timeout: 30_000 });
  await onlyInAccountMenu();

  await page.getByRole('button', { name: 'Submit & Generate Websites' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/I have reviewed/).check();
  await dialog.getByRole('button', { name: 'Submit & Generate Websites' }).click();
  await expect(page.getByText('Websites ready')).toBeVisible({ timeout: 40_000 });
  // The business owner sees the websites only: not the submitted transcript either.
  await expect(page.getByText('Submitted transcript')).toHaveCount(0);
  // With results still no way into the admin panel but the account menu.
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(adminLinks.filter({ visible: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open website' }).first().click();
  // The meeting page with its small previews stays until the website page has replaced it.
  await expect(page).toHaveURL(/\/websites\//);
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByTitle('Website preview')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  // Nothing on top of the website; Escape or the browser's Back leads back to the meeting.
  const view = page.getByRole('main');
  await expect(view.getByRole('link')).toHaveCount(0);
  await expect(view.getByRole('button')).toHaveCount(0);
  await expect(view.getByRole('combobox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]+$/);
  await page.getByRole('link', { name: 'Open website' }).first().click();
  await expect(page).toHaveURL(/\/websites\//);
  await page.goBack();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]+$/);
});

test('tells an operator that the team section is for administrators', async ({ page }) => {
  await signUp(page, 'Falguni');
  await openAdmin(page);
  await page.getByRole('link', { name: 'Team' }).click();
  await page.getByText('Add a person').click();
  await page.getByLabel('Name', { exact: true }).fill('Gita');
  await page.getByLabel('Email').fill('gita@example.com');
  await page.getByLabel('First password').fill('another long password');
  await page.getByRole('combobox', { name: /^Role/ }).selectOption('OPERATOR');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('gita@example.com')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.getByLabel('Email').fill('gita@example.com');
  await page.getByLabel('Password').fill('another long password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  const refused: string[] = [];
  page.on('response', (r) => r.status() >= 400 && refused.push(r.url()));
  for (const path of ['/admin/team', '/admin/system', '/admin/settings']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'You have no access to this section' })).toBeVisible();
  }
  const sections = page.getByRole('navigation', { name: 'Admin' }).getByRole('link');
  // Leads is for every role (operators see the leads they saved); Team, System and Settings are not.
  await expect(sections).toHaveText(['Overview', 'Meetings', 'Publishing', 'Leads']);
  await sections.first().click();
  await expect(page.getByRole('tab', { name: /Recent meetings/ })).toBeVisible();
  expect(refused).toEqual([]);
});

test('continues to the requested page after signing in, and leads old addresses there', async ({ page }) => {
  await signUp(page, 'Ila');
  await page.context().clearCookies();
  await page.goto('/admin/publishing');
  await page.getByLabel('Email').fill('ila@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Publishing' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/publishing$/);

  // Old addresses lead to the admin panel.
  for (const path of ['/meetings', '/publishing', '/businesses/00000000-0000-4000-8000-000000000000']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/admin${path}$`));
  }
});

test.describe('on a server without a speech service', () => {
  test.use({ baseURL: 'http://127.0.0.1:8192' });

  test('keeps a failure calm for guests and exact for the team', async ({ page }) => {
    const steps = page.getByRole('list', { name: 'Progress' });
    const cause = page.getByText(/Speech-to-text is not set up on the server/);
    const setup = page.getByText(/not set up/i);
    const calm = async () => {
      await expect(steps).toHaveCount(0);
      await expect(setup).toHaveCount(0);
    };
    await signUp(page, 'Jaya');
    await checkTranscripts(page);
    await expect(page.getByRole('button', { name: 'Start Recording' })).toBeEnabled();
    await calm();
    const uploaded = page.waitForResponse((r) => r.url().includes('upload-part') && r.ok());
    await page.getByRole('button', { name: 'Start Recording' }).click();
    await uploaded;
    await calm();
    await page.getByRole('button', { name: 'Stop Recording' }).click();

    const safe = page.getByRole('heading', { level: 2, name: 'Your recording is safe' });
    await expect(safe).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('The text is not ready yet.')).toBeVisible();
    // The way on is for the team: nothing to press on the client screen.
    for (const name of ['Try again', 'Continue with typed text', 'Record more']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await expect(page.getByRole('link', { name: 'Details' })).toHaveCount(0);
    await calm();
    await shot(page, '11-failed');

    const id = new URL(page.url()).pathname.split('/').pop()!;
    await page.goto(`/admin/meetings/${id}`);
    await expect(steps).toBeVisible();
    await expect(steps.locator('[aria-current="step"]')).toContainText('Transcribe, failed');
    await expect(cause).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await shot(page, '12-failed-admin');
    await page.getByRole('button', { name: 'Continue with typed text' }).click();

    await page.getByRole('link', { name: 'Open meeting' }).click();
    await expect(page.getByRole('heading', { name: 'Review the transcript' })).toBeVisible();
    await calm();
  });
});
