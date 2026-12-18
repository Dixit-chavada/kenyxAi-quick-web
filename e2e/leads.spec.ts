import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { crowd, over, talk } from '../apps/web/tests/voice.ts';
import { signUp } from './helpers.ts';
import { hearing } from './mic.ts';

// Quick leads at an expo, voice first: an operator says an owner's name and number, checks it and
// saves it; types two more; the Leads page shows them all, plays the voice note and exports them.

// After the page's entrance animations (about half a second), so the picture shows what people see
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

/**
 * What Chromium's microphone hears, over and over: a crowd all the time, and three people who speak close
 * to it one after another (MIC_FILE: a recording to use instead).
 */
const CYCLE = 24;
const PEOPLE = over(
  crowd(CYCLE, -42),
  [2.5, talk(2.5, -20, 120)],
  [10, talk(2.5, -18, 210)],
  [18, talk(2.5, -21, 160)],
);
test.use({ launchOptions: { args: hearing(process.env.MIC_FILE ?? PEOPLE) } });

// On the server with live transcription (and the same scripted speech-to-text): the main one has
// reached its limit of ten sign-ups an hour from one address.
test.describe('with speech-to-text', () => {
  test.use({ baseURL: 'http://127.0.0.1:8191' });

  test('a lead said by voice, two typed, all on the Leads page and in the CSV', async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await signUp(page, 'Expo');

    // From the recorder home
    await page.getByRole('link', { name: 'Quick lead' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeVisible();
    // No event to type; only the logo in the header (no New meeting, no account menu)
    await expect(page.getByRole('textbox', { name: 'Event' })).toHaveCount(0);
    await expect(page.getByPlaceholder(/Event/)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'New meeting' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Account' })).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'KenyxAI' })).toBeVisible();
    // The microphone at rest: nothing to close, no ×
    const close = page.getByRole('button', { name: 'Close quick lead' });
    await expect(close).toHaveCount(0);
    await shot(page, 'quick-lead-mic');

    // Said close to the microphone: the page notices by itself when it is said (the scripted
    // speech-to-text hears "Maru naam Ramesh Patel chhe, mobile number nav aath saat chha …")
    const mic = page.getByRole('button', { name: 'Say the name and number' });
    await mic.click();
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    await expect(close).toBeVisible();
    const card = page.getByRole('form', { name: 'Check and save' });
    await expect(card.getByText('Ramesh Patel', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText('+91 98765 43210', { exact: true })).toBeVisible();
    await shot(page, 'quick-lead-heard');
    await expect(card.getByRole('button', { name: 'Save' })).toBeFocused();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible();
    await shot(page, 'quick-lead-voice-saved');
    // Listening again by itself, for the next person
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused();

    // Typed instead: nobody is listened to behind the form
    await page.getByRole('button', { name: 'Type instead' }).click();
    const name = page.getByRole('textbox', { name: 'Name' });
    const mobile = page.getByRole('textbox', { name: 'Mobile number' });
    for (const [who, number, saved] of [
      ['Kiran Shah', '+91-98250-12345', 'Saved successfully'],
      ['Amit', '98765 01234', 'Saved successfully'],
    ]) {
      await expect(name).toBeFocused();
      await name.fill(who!);
      await mobile.fill(number!);
      await mobile.press('Enter');
      await expect(page.getByText(saved!, { exact: true })).toBeVisible();
      await expect(name).toHaveValue('');
    }
    // The number is masked: +91 in front, digits only, and only a complete mobile number is saved
    await name.fill('Hemant');
    await mobile.pressSequentially('98a765 4321');
    await expect(mobile).toHaveValue('98765 4321');
    await mobile.press('Enter');
    await expect(page.getByText('Enter a 10-digit mobile number')).toBeVisible();
    await expect(mobile).toBeFocused();
    await name.fill('');
    await mobile.fill('');
    // Saved again: no second lead
    await name.fill('Ramesh');
    await mobile.fill('9876543210');
    await mobile.press('Enter');
    await expect(page.getByText('Already saved', { exact: true })).toBeVisible();
    await shot(page, 'quick-lead-typed');
    // × on the empty typed form: the microphone again, on the same page
    await page.getByRole('button', { name: 'Close quick lead' }).click();
    await expect(mic).toBeVisible();
    await expect(page.getByText('Tap and say the name and mobile number')).toBeVisible();
    await expect(close).toHaveCount(0);
    await expect(page).toHaveURL(/\/leads\/new$/);

    // Everything on the Leads page
    await page.goto('/admin/leads');
    await expect(page.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible();
    const panel = page.getByRole('tabpanel');
    for (const who of ['Ramesh Patel', 'Kiran Shah', 'Amit']) {
      await expect(panel.getByText(who, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('tab', { name: /New/ })).toHaveText('New3');
    // The voice note, kept privately and played from the server
    const ramesh = panel.locator('li', { hasText: 'Ramesh Patel' });
    const play = ramesh.getByRole('button', { name: 'Play voice note of Ramesh Patel' });
    await expect(play).toBeVisible();
    const audio = await page.request.get(
      await ramesh
        .locator('audio')
        .getAttribute('src')
        .then((s) => s!),
    );
    expect(audio.status()).toBe(200);
    expect(audio.headers()['content-type']).toMatch(/^audio\/wav/);
    await ramesh.getByText('What was heard').click();
    await expect(ramesh.getByText(/Maru naam Ramesh Patel chhe/)).toBeVisible();
    await shot(page, 'leads');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Export CSV' }).click(),
    ]);
    const csv = readFileSync((await download.path())!, 'utf8');
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(4);
    expect(csv).toContain('+919825012345');

    // Mark one contacted, then start an interview from another
    await panel
      .locator('li', { hasText: 'Kiran Shah' })
      .getByRole('button', { name: 'Mark contacted' })
      .click();
    await expect(page.getByRole('tab', { name: /Contacted/ })).toHaveText('Contacted1');
    await ramesh.getByRole('button', { name: 'Start interview' }).click();
    await expect(page).toHaveURL(/\/meetings\/[\w-]+$/);
    await expect(page.getByRole('button', { name: 'Start Recording' })).toBeVisible();
    // Other client pages keep New meeting and the account menu
    await expect(page.getByRole('link', { name: 'New meeting' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Account' })).toBeVisible();
    expect(problems).toEqual([]);
  });

  // Hands-free at a crowded stall: one tap, three people one after another, a crowd all the time.
  test('three people in a row with one tap, and nothing of the crowd is sent', async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await signUp(page, 'Handsfree');
    const people = [
      ['Jignesh Desai', '+919879012554'],
      ['Mahesh Chavda', '+919824731650'],
      ['Priya Sharma', '+919123456789'],
    ] as const;
    const seconds: number[] = [];
    await page.route('**/api/leads/voice?*', async (route) => {
      const [name, phone] = people[seconds.length % 3]!;
      seconds.push((route.request().postDataBuffer()!.length - 44) / 32_000);
      const noteId = `00000000-0000-4000-8000-00000000000${seconds.length}`;
      await route.fulfill({
        json: { noteId, name, phone, number: '', check: false, heard: `${name} ${phone}` },
      });
    });
    await page.goto('/leads/new');
    await page.getByRole('button', { name: 'Say the name and number' }).click();
    const card = page.getByRole('form', { name: 'Check and save' });
    for (const [i, [name]] of people.entries()) {
      await expect(card.getByText(name, { exact: true })).toBeVisible({ timeout: 45_000 });
      expect(seconds).toHaveLength(i + 1);
      await card.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible();
      await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    }
    if (process.env.MIC_FILE) console.log('seconds sent', seconds);
    // What was said and a little around it: not the crowd before and after
    else for (const s of seconds) expect(Math.abs(s - 2.9)).toBeLessThan(0.8);
    await page.getByRole('button', { name: 'Cancel recording' }).click();
    await expect(page.getByText('Tap and say the name and mobile number')).toBeVisible();
    expect(problems).toEqual([]);
  });

  // Pictures of every state of the quick page, signed in, at a phone's width and a desktop's (only
  // with SHOTS): at rest, listening, hearing somebody, recognising (the
  // answer held back a moment), the typed form, and the microphone again after ×.
  test('the quick page in every state, at 390 and 1440', async ({ page }) => {
    test.skip(!process.env.SHOTS, 'pictures only');
    await signUp(page, 'Pictures');
    test.setTimeout(240_000);
    const answers: object[] = [];
    await page.route('**/api/leads/voice?*', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      const noteId = '00000000-0000-4000-8000-000000000001';
      await route.fulfill({
        json: { noteId, name: null, phone: null, number: '', check: false, heard: '', ...answers.shift() },
      });
    });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/leads/new');
      const mic = page.getByRole('button', { name: 'Say the name and number' });
      await expect(mic).toBeVisible();
      await expect(page.getByRole('button', { name: 'Account' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'New meeting' })).toHaveCount(0);
      const box = async () => (await mic.boundingBox())!;
      // After the page's entrance animations (shot waits for them)
      await shot(page, `idle-${width}`);
      const rest = await box();

      const states = page.locator('.ql-voice-text');
      answers.length = 0;
      await mic.click();
      await expect(page.getByText('Listening… tap to stop')).toBeVisible();
      await shot(page, `listening-${width}`);
      // The microphone does not move between states
      expect(await page.getByRole('button', { name: 'Stop' }).boundingBox()).toEqual(rest);
      await expect(states.getByText('Hearing you…')).toBeVisible({ timeout: 30_000 });
      await page.screenshot({ path: `${process.env.SHOTS}/hearing-${width}.png`, fullPage: true });
      // Only a name at first: kept, and the number asked for
      answers.push({ name: 'Ramesh Patel', phone: null, heard: 'Maru naam Ramesh Patel' });
      await expect(states.getByText('Recognising…')).toBeVisible({ timeout: 30_000 });
      await page.screenshot({ path: `${process.env.SHOTS}/recognising-${width}.png`, fullPage: true });
      await expect(states.getByText('Now say the mobile number')).toBeVisible();
      await page.screenshot({ path: `${process.env.SHOTS}/kept-name-${width}.png`, fullPage: true });
      expect(await page.getByRole('button', { name: 'Stop' }).boundingBox()).toEqual(rest);
      answers.push({
        name: null,
        phone: '+919876543210',
        check: true,
        several: ['number'],
        heard: '98765 43210',
      });
      const card = page.getByRole('form', { name: 'Check and save' });
      await expect(card).toBeVisible({ timeout: 30_000 });
      await shot(page, `heard-${width}`);
      // The number stays on one line, also on the narrowest phones
      for (const w of width === 390 ? [320, 360, 390] : [width]) {
        await page.setViewportSize({ width: w, height: 900 });
        const lines = await card
          .locator('.ql-tel')
          .evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
        expect(lines, `${w}`).toBeLessThan(1.5);
        expect(
          await card.locator('.ql-tel').evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(0);
        if (w === 360) await page.screenshot({ path: `${process.env.SHOTS}/heard-360.png`, fullPage: true });
      }
      answers.push({ name: null, phone: null, check: true, heard: 'Come this way' });
      await card.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('Listening… tap to stop')).toBeVisible();
      await page.screenshot({ path: `${process.env.SHOTS}/saved-listening-${width}.png`, fullPage: true });
      await expect(page.getByText(/No name or number was heard/)).toBeVisible({ timeout: 30_000 });
      await shot(page, `no-number-${width}`);

      await page.getByRole('button', { name: 'Type instead' }).click();
      await shot(page, `typed-empty-${width}`);
      await page.getByRole('textbox', { name: 'Name' }).fill('Ramesh Patel');
      await page.getByRole('textbox', { name: 'Mobile number' }).fill('98765 43210');
      await shot(page, `typed-${width}`);
      await page.getByRole('textbox', { name: 'Name' }).fill('');
      await page.getByRole('textbox', { name: 'Mobile number' }).fill('');
      await page.getByRole('button', { name: 'Close quick lead' }).click();
      await expect(mic).toBeVisible();
      await expect(page).toHaveURL(/\/leads\/new$/);
      await shot(page, `closed-to-mic-${width}`);
    }
  });
});

test.describe('without speech-to-text', () => {
  test.use({ baseURL: 'http://127.0.0.1:8192' });

  test('voice is not available, and typing works', async ({ page }) => {
    await signUp(page, 'Quiet');
    await page.goto('/leads/new');
    await expect(page.getByText('Voice is not available right now, please type.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Say the name and number' })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Name' }).fill('Nilesh');
    // Closing with something typed asks first; Keep editing keeps it
    await page.getByRole('button', { name: 'Close quick lead' }).click();
    const ask = page.getByRole('dialog', { name: 'Discard this lead?' });
    await expect(ask).toBeVisible();
    await shot(page, 'quick-lead-discard');
    await ask.getByRole('button', { name: 'Keep editing' }).click();
    await expect(ask).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Nilesh');
    await page.getByRole('textbox', { name: 'Mobile number' }).fill('9824098240');
    await page.getByRole('button', { name: 'Save lead' }).click();
    await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible();
    await shot(page, 'quick-lead-no-voice');
    // Saved, nothing left: × (Esc is the same) shows the microphone at once, on the same page
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/leads\/new$/);
    const mic = page.getByRole('button', { name: 'Say the name and number' });
    await expect(mic).toBeVisible();
    await expect(page.getByText('Tap and say the name and mobile number')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Type instead' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close quick lead' })).toHaveCount(0);
    await shot(page, 'quick-lead-closed-to-mic');
    // Voice is still not available: tapping the microphone says so, and shows the typed form
    await mic.click();
    await expect(page.getByText('Voice is not available right now, please type.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
  });

  test('the Quick lead link works without signing in; administrators see what it saved', async ({
    page,
    browser,
  }) => {
    await signUp(page, 'Linked');
    await page.goto('/admin/leads');
    const panel = page.getByRole('region', { name: 'Quick lead link' });
    await panel.getByRole('button', { name: 'Create link' }).click();
    const address = panel.getByRole('textbox', { name: 'Quick lead link address' });
    await expect(address).toHaveValue(/\/q\/[\w-]{43}$/);
    const url = await address.inputValue();
    await shot(page, 'leads-link-panel');

    // A fresh browser: no cookies, never signed in
    const guest = await browser.newContext();
    const visitor = await guest.newPage();
    const problems: string[] = [];
    visitor.on('pageerror', (e) => problems.push(e.message));
    await visitor.goto(url);
    await expect(visitor.getByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeVisible();
    await expect(visitor.getByText('Linked Org')).toBeVisible();
    await expect(visitor.getByRole('link')).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: 'Account' })).toHaveCount(0);
    await visitor.getByRole('textbox', { name: 'Name' }).fill('Hetal Shah');
    await visitor.getByRole('textbox', { name: 'Mobile number' }).fill('9898012345');
    await visitor.getByRole('button', { name: 'Save lead' }).click();
    await expect(visitor.getByText('Saved successfully', { exact: true })).toBeVisible();
    await shot(visitor, 'quick-lead-link');
    // Nothing else of the application through it
    expect((await visitor.request.get('/api/leads')).status()).toBe(401);

    // The device is remembered (a cookie the page cannot read): /leads/new works without signing in
    const remembered = (await guest.cookies()).find((c) => c.name === 'kenyx_ql');
    expect(remembered).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(await visitor.evaluate(() => document.cookie)).not.toContain('kenyx_ql');
    await visitor.goto('/leads/new');
    await expect(visitor.getByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeVisible();
    await expect(visitor).toHaveURL(/\/leads\/new$/);
    await expect(visitor.getByText('Linked Org')).toBeVisible();
    await expect(visitor.getByRole('link')).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: 'Account' })).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: 'Forget this device' })).toBeVisible();
    if (process.env.SHOTS) {
      for (const width of [390, 1440]) {
        await visitor.setViewportSize({ width, height: 900 });
        await shot(visitor, `quick-lead-device-${width}`);
      }
    }
    // After a save: only "Saved successfully" in the card, for a few seconds; no name, number or list
    for (const [width, who, number] of [
      [390, 'Device Patel', '9898054321'],
      [1440, 'Device Shah', '9898054322'],
    ] as const) {
      await visitor.setViewportSize({ width, height: 900 });
      await visitor.getByRole('textbox', { name: 'Name' }).fill(who);
      await visitor.getByRole('textbox', { name: 'Mobile number' }).fill(number);
      await visitor.getByRole('button', { name: 'Save lead' }).click();
      await expect(
        visitor.locator('.ql-main').getByText('Saved successfully', { exact: true }),
      ).toBeVisible();
      await expect(visitor.getByRole('textbox', { name: 'Name' })).toHaveValue('');
      await shot(visitor, `quick-lead-saved-${width}`);
      await expect(visitor.getByText(who)).toHaveCount(0);
      await expect(visitor.getByText('Saved just now')).toHaveCount(0);
      await expect(visitor.getByText('Saved successfully', { exact: true })).toHaveCount(0, {
        timeout: 7000,
      });
    }
    expect((await visitor.request.get('/api/leads')).status()).toBe(401);
    expect(problems).toEqual([]);

    await page.reload();
    const row = page.getByRole('tabpanel').locator('li', { hasText: 'Hetal Shah' });
    await expect(row).toBeVisible();
    await expect(row.getByText(/Quick lead link/)).toBeVisible();
    await expect(page.getByRole('tabpanel').locator('li', { hasText: 'Device Patel' })).toBeVisible();
    await expect(
      panel.getByText('Devices that open this link once can then use /leads/new without signing in'),
    ).toBeVisible();
    await shot(page, 'leads-link-panel-device');

    // Disabled: the page says only that
    await panel.getByRole('button', { name: 'Disable' }).click();
    await page
      .getByRole('dialog', { name: 'Disable the Quick lead link?' })
      .getByRole('button', { name: 'Disable link' })
      .click();
    await expect(panel.getByRole('button', { name: 'Create link' })).toBeVisible();
    await visitor.goto(url);
    await expect(visitor.getByText('This link is no longer active.')).toBeVisible();
    // The remembered device stops too: /leads/new asks to sign in, and the cookie is gone
    await visitor.goto('/leads/new');
    await expect(visitor.getByRole('heading', { name: /Sign in/ })).toBeVisible();
    await expect(visitor.getByRole('heading', { name: 'Get a Call Back' })).toHaveCount(0);
    expect((await guest.cookies()).find((c) => c.name === 'kenyx_ql')).toBeUndefined();
    await guest.close();
  });
});
