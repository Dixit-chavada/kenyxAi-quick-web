import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { crowd, over, talk } from '../apps/web/tests/voice.ts';
import { signUp } from './helpers.ts';
import { hearing } from './mic.ts';

// Quick leads at an expo, voice first: an operator says an owner's name and number, and it is saved by
// itself; types two more; the Leads page shows them all, plays the voice note and exports them.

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
    await expect(page.getByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeVisible();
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
    const mic = page.getByRole('button', { name: 'Tell us your name and number' });
    await mic.click();
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    await expect(close).toBeVisible();
    const card = page.getByRole('form', { name: 'Check and save' });
    await expect(card.getByText('Ramesh Patel', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText('+91 98765 43210', { exact: true })).toBeVisible();
    await shot(page, 'quick-lead-heard');
    await expect(card.getByText(/Saving in \d…/)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Save' })).toBeFocused();
    // Nobody touches it: saved when the countdown ends, or, when somebody speaks before, as soon as it is
    // known that they do not correct it
    await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible({ timeout: 20_000 });
    await shot(page, 'quick-lead-voice-saved');
    // Listening went on, for the next person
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
    await expect(page.getByText('Tap the mic and tell us your name and number')).toBeVisible();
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

  /** Answers of the speech-to-text, one after another; counts what is sent */
  const heardAs = async (page: Page, people: readonly object[]) => {
    const seconds: number[] = [];
    await page.route('**/api/leads/voice?*', async (route) => {
      const person = people[seconds.length];
      seconds.push((route.request().postDataBuffer()!.length - 44) / 32_000);
      const noteId = `00000000-0000-4000-8000-${String(seconds.length).padStart(12, '0')}`;
      await route.fulfill({
        json: { noteId, name: null, phone: null, number: '', check: !person, heard: '', ...person },
      });
    });
    return seconds;
  };
  interface SavedLead {
    name: string;
    phone: string | null;
    phoneAsHeard: string;
    phoneCheck: boolean;
  }
  const savedLeads = async (page: Page) =>
    ((await (await page.request.get('/api/leads')).json()) as SavedLead[]).reverse();

  // Hands-free at a crowded stall: one tap, five people one after another, a crowd all the time.
  test('five people in a row with one tap and no other touch, all saved once', async ({ page }) => {
    test.setTimeout(150_000);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await signUp(page, 'Handsfree');
    const people = [
      { name: 'Jignesh Desai', phone: '+919879012554' },
      { name: 'Mahesh Chavda', phone: '+919824731650' },
      { name: 'Priya Sharma', phone: '+919123456789' },
      // Doubtful: saved all the same, marked
      { name: 'Suresh Vora', phone: null, number: '98765 432101', check: true },
      { name: 'Hetal Mehta', phone: '+919898012345' },
    ];
    const seconds = await heardAs(page, people);
    await page.goto('/leads/new');
    await expect(page.getByText('Saved automatically after you speak')).toBeVisible();
    await page.getByRole('button', { name: 'Tell us your name and number' }).click();
    const card = page.getByRole('form', { name: 'Check and save' });
    for (const { name } of people) {
      await expect(card.getByText(name, { exact: true })).toBeVisible({ timeout: 45_000 });
      await expect(card.getByText(/Saving in \d+…/)).toBeVisible();
    }
    await expect.poll(async () => (await savedLeads(page)).length, { timeout: 30_000 }).toBe(5);
    await expect(card).toHaveCount(0, { timeout: 15_000 });
    // They came into the list one by one, the last at the top, while it went on listening
    await expect(page.locator('.ql-row strong')).toHaveText(people.map((l) => l.name).reverse());
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    expect((await savedLeads(page)).map((l) => [l.name, l.phone ?? l.phoneAsHeard, l.phoneCheck])).toEqual(
      people.map((l) => [l.name, l.phone ?? l.number, !l.phone]),
    );
    if (process.env.MIC_FILE) console.log('seconds sent', seconds);
    // What was said and a little around it: not the crowd before and after
    else for (const s of seconds) expect(Math.abs(s - 2.9)).toBeLessThan(0.8);
    await page.getByRole('button', { name: 'Cancel recording' }).click();
    await expect(page.getByText('Tap the mic and tell us your name and number')).toBeVisible();
    await page.goto('/admin/leads');
    const row = (name: string) => page.getByRole('tabpanel').locator('li', { hasText: name });
    await expect(row('Suresh Vora').getByText('check', { exact: true })).toBeVisible();
    await expect(row('Priya Sharma').getByText('check', { exact: true })).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('the connection goes and comes back, and the page is left and opened again: nothing lost', async ({
    page,
    context,
  }) => {
    test.setTimeout(150_000);
    await signUp(page, 'Gone');
    await heardAs(page, [
      { name: 'Jignesh Desai', phone: '+919879012554' },
      { name: 'Mahesh Chavda', phone: '+919824731650' },
    ]);
    await page.goto('/leads/new');
    await page.getByRole('button', { name: 'Tell us your name and number' }).click();
    const card = page.getByRole('form', { name: 'Check and save' });
    await expect(card.getByText('Jignesh Desai', { exact: true })).toBeVisible({ timeout: 45_000 });
    await context.setOffline(true);
    await expect(page.getByText(/No connection. 1 lead is kept here and saved by itself/)).toBeVisible({
      timeout: 15_000,
    });
    // Listening went on meanwhile
    await expect(card.getByText('Mahesh Chavda', { exact: true })).toBeVisible({ timeout: 45_000 });
    expect(await savedLeads(page).catch(() => [])).toHaveLength(0);
    await context.setOffline(false);
    await expect.poll(async () => (await savedLeads(page)).length, { timeout: 30_000 }).toBe(2);
    await expect(page.getByText(/kept here/)).toHaveCount(0);

    // Another page in front: the microphone is let go; back, it listens again without a tap
    const show = (state: 'hidden' | 'visible') =>
      page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: s });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await show('hidden');
    await expect(page.getByText('Starting the microphone…')).toBeVisible();
    await show('visible');
    await expect(page.getByText('Listening… tap to stop')).toBeVisible();
    await expect(page.getByText('Hearing you…')).toBeVisible({ timeout: 30_000 });
    expect(await savedLeads(page)).toHaveLength(2);
  });

  // Beside the microphone where there is room, below it elsewhere; nothing moves when leads arrive.
  test('the list of saved leads at every width: arrive, change, delete', async ({ page }) => {
    test.setTimeout(120_000);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await signUp(page, 'Listed');
    const add = (name: string, phone: string) =>
      page.evaluate(
        (body) =>
          fetch('/api/leads', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-kenyx-request': '1' },
            body: JSON.stringify(body),
          }).then((r) => r.status),
        { name, phone },
      );
    await page.goto('/leads/new');
    const list = page.getByRole('region', { name: 'Saved leads' });
    await expect(list.getByText('No leads yet. Each one saved appears here.')).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await shot(page, 'list-empty-1440');
    expect(await add('Test', '98798 79879')).toBe(201);
    await page.reload();
    await shot(page, 'list-one-1440');
    for (let i = 0; i < 14; i++) {
      expect(await add(`Visitor ${'ABCDEFGHIJKLMN'[i]} Patel`, `98250200${10 + i}`)).toBe(201);
    }
    expect(await add('Venkatanarasimharajuvaripeta Subramaniam Chandrasekaran', '98765 4321')).toBe(201);
    const mic = page.getByRole('button', { name: 'Tell us your name and number' });
    const rows = list.getByRole('listitem');
    /** The list alone, close up */
    const crop = async (name: string) => {
      if (!process.env.SHOTS) return;
      await page.waitForTimeout(350);
      const { x, y, width } = (await list.boundingBox())!;
      const top = y + (await page.evaluate(() => window.scrollY));
      await page.screenshot({
        path: `${process.env.SHOTS}/${name}-crop.png`,
        fullPage: true,
        clip: { x: Math.max(0, x - 12), y: top - 12, width: width + 24, height: 420 },
      });
    };
    let saved = 16;
    for (const width of [390, 768, 1024, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/leads/new');
      await expect(rows).toHaveCount(saved);
      await page.waitForTimeout(600);
      const place = async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        return (await mic.boundingBox())!;
      };
      const before = await place();
      const card = (await page.locator('.ql-main').boundingBox())!;
      const box = (await list.boundingBox())!;
      // In the middle of the page, with or without the list
      expect(Math.abs(card.x + card.width / 2 - width / 2), `${width}`).toBeLessThan(12);
      if (width >= 1360) {
        expect(box.x, `${width}`).toBeGreaterThan(card.x + card.width + 10);
        expect(box.x + box.width, `${width}`).toBeLessThanOrEqual(width - 10);
        expect(box.y + box.height, `${width}`).toBeLessThanOrEqual(900);
      } else expect(box.y, `${width}`).toBeGreaterThan(card.y + card.height);
      const sideways = () =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await sideways(), `${width}`).toBeLessThanOrEqual(0);
      await shot(page, `list-${width}`);
      await crop(`list-${width}`);

      // Typed here, saved, and at the top: the microphone card is where it was
      await page.getByRole('button', { name: 'Type instead' }).click();
      await page.getByRole('textbox', { name: 'Name' }).fill('New Arrival');
      await page.getByRole('textbox', { name: 'Mobile number' }).fill(`97${String(width).padStart(8, '0')}`);
      await page.getByRole('button', { name: 'Save lead' }).click();
      await expect(rows.first()).toContainText('New Arrival');
      saved++;
      await page.getByRole('button', { name: 'Close quick lead' }).click();
      await expect(mic).toBeVisible();
      await page.waitForTimeout(600);
      expect(await place(), `${width}`).toEqual(before);

      // Changed in its row: a number another lead has is refused there, then another name
      await rows.nth(1).hover();
      await crop(`list-hover-${width}`);
      const high = (await rows.first().boundingBox())!.height;
      await rows.first().getByRole('button', { name: /^Edit/ }).click();
      const number = list.getByRole('textbox', { name: 'Mobile number' });
      await crop(`list-edit-name-${width}`);
      // On one line, as high as the row was; on a phone the number has a line of its own
      const top = async (l: Locator) => (await l.boundingBox())!.y;
      const tick = list.getByRole('button', { name: 'Save changes' });
      const field = list.getByRole('textbox', { name: 'Name' });
      expect(Math.abs((await top(number)) - (await top(tick))), `${width}`).toBeLessThan(1);
      if (width > 480) {
        expect(Math.abs((await top(field)) - (await top(tick))), `${width}`).toBeLessThan(1);
        await expect.poll(async () => (await rows.first().boundingBox())!.height).toBe(high);
      }
      // The whole number is seen
      expect(await number.evaluate((el) => el.scrollWidth - el.clientWidth), `${width}`).toBeLessThanOrEqual(
        0,
      );
      await number.fill('9825020010');
      await list.getByRole('button', { name: 'Save changes' }).click();
      await expect(list.getByRole('alert')).toHaveText('This number is already saved for another lead.');
      expect(await sideways(), `${width}`).toBeLessThanOrEqual(0);
      await shot(page, `list-edit-${width}`);
      await crop(`list-edit-${width}`);
      await number.fill(`96${String(width).padStart(8, '0')}`);
      await list.getByRole('textbox', { name: 'Name' }).fill('Changed Here');
      await page.route('**/api/leads/*', async (route) => {
        await new Promise((r) => setTimeout(r, 900));
        await route.continue();
      });
      await number.press('Enter');
      await expect(list.getByRole('button', { name: 'Saving' })).toBeVisible();
      await crop(`list-saving-${width}`);
      await page.unrouteAll({ behavior: 'wait' });
      await expect(rows.first()).toContainText('Changed Here');

      await rows.first().getByRole('button', { name: 'Delete Changed Here' }).click();
      await expect(rows.first().getByText('Delete this lead?')).toBeVisible();
      expect(await sideways(), `${width}`).toBeLessThanOrEqual(0);
      await expect.poll(async () => (await rows.first().boundingBox())!.height).toBe(high);
      await shot(page, `list-delete-${width}`);
      await crop(`list-delete-${width}`);
      await rows.first().getByRole('button', { name: 'Delete', exact: true }).click();
      saved--;
      await expect(rows).toHaveCount(saved);
      await expect(list.getByText('Changed Here')).toHaveCount(0);
    }
    // Hidden, for when a visitor looks at the screen; remembered
    await list.getByRole('button', { name: 'Hide saved leads' }).click();
    await page.reload();
    await expect(mic).toBeVisible();
    await expect(page.getByText('Visitor A Patel')).toHaveCount(0);
    await shot(page, 'list-hidden-1920');
    await list.getByRole('button', { name: 'Show saved leads' }).click();
    await expect(rows).toHaveCount(saved);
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
      const mic = page.getByRole('button', { name: 'Tell us your name and number' });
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
      await expect(states.getByText('Now tell us your mobile number')).toBeVisible();
      await page.screenshot({ path: `${process.env.SHOTS}/kept-name-${width}.png`, fullPage: true });
      expect(await page.getByRole('button', { name: 'Stop' }).boundingBox()).toEqual(rest);
      answers.push({
        name: 'Kiran Shah',
        phone: width === 390 ? '+919825012345' : '+919825012346',
        heard: 'Maru naam Kiran Shah chhe',
      });
      const card = page.getByRole('form', { name: 'Check and save' });
      await expect(card).toBeVisible({ timeout: 30_000 });
      await shot(page, `heard-${width}`);
      await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible({ timeout: 15_000 });
      await page.screenshot({ path: `${process.env.SHOTS}/saved-listening-${width}.png`, fullPage: true });
      // Stopped while somebody speaks, so nobody comes in between: two numbers, saved to be checked
      answers.length = 0;
      await expect(states.getByText('Hearing you…')).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      answers.push({
        name: 'Ramesh Patel',
        phone: '+919876543210',
        check: true,
        several: ['number'],
        heard: 'Ramesh Patel 98765 43210, 98765 43211',
      });
      await page.getByRole('button', { name: 'Stop' }).click();
      await expect(card.getByText(/Saving in 10…/)).toBeVisible({ timeout: 30_000 });
      await shot(page, `doubtful-${width}`);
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
      await card.getByRole('button', { name: 'Edit mobile number' }).click();
      await shot(page, `edit-${width}`);
      // Without a connection: kept, and said so
      await page.context().setOffline(true);
      await card.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(/1 lead is kept here/)).toBeVisible();
      await shot(page, `offline-${width}`);
      await page.context().setOffline(false);
      await expect(page.getByText(/kept here/)).toHaveCount(0, { timeout: 30_000 });
      answers.push({ name: null, phone: null, check: true, heard: 'Come this way' });
      await mic.click();
      await expect(page.getByText(/We didn’t catch a name or number/)).toBeVisible({ timeout: 30_000 });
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
    // The microphone stays; typing is offered, not opened by itself
    await expect(page.getByRole('button', { name: 'Tell us your name and number' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await shot(page, 'quick-lead-no-voice');
    await page.getByRole('button', { name: 'Type instead' }).click();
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
    // Enter in the note is a new line, not Save
    const note = page.getByRole('textbox', { name: 'Note' });
    await note.pressSequentially('Wants a catalogue');
    await note.press('Enter');
    await note.pressSequentially('Call after 6 pm');
    await expect(note).toHaveValue('Wants a catalogue\nCall after 6 pm');
    await page.getByRole('button', { name: 'Save lead' }).click();
    await expect(page.getByText('Saved successfully', { exact: true })).toBeVisible();
    await expect(note).toHaveValue('');
    await shot(page, 'quick-lead-no-voice-saved');
    // Saved, nothing left: × (Esc is the same) shows the microphone at once, on the same page
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/leads\/new$/);
    const mic = page.getByRole('button', { name: 'Tell us your name and number' });
    await expect(mic).toBeVisible();
    await expect(page.getByText('Voice is not available right now, please type.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Type instead' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close quick lead' })).toHaveCount(0);
    await shot(page, 'quick-lead-closed-to-mic');

    // On Leads: shown, found by its words, changed in the row
    await page.goto('/admin/leads');
    await page.getByRole('searchbox', { name: 'Search leads' }).fill('catalogue');
    const row = page.getByRole('tabpanel').locator('li', { hasText: 'Nilesh' });
    await expect(row.getByText(/Wants a catalogue\s+Call after 6 pm/)).toBeVisible();
    await row.getByRole('button', { name: 'Edit note for Nilesh' }).click();
    await row.getByRole('textbox', { name: 'Note for Nilesh' }).fill('Has the catalogue');
    await row.getByRole('button', { name: 'Save note' }).click();
    await expect(row.getByText('Has the catalogue', { exact: true })).toBeVisible();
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
    await expect(visitor.getByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeVisible();
    await expect(visitor.getByText('Linked Org')).toBeVisible();
    await expect(visitor.getByRole('link')).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: 'Account' })).toHaveCount(0);
    await visitor.getByRole('button', { name: 'Type instead' }).click();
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
    await expect(visitor.getByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeVisible();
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
    // After a save: "Saved successfully" in the card, for a few seconds, and the lead in this device's list
    // (the typed form comes back with the tab)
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
      await expect(visitor.locator('.ql-main').getByText(who)).toHaveCount(0);
      await expect(visitor.locator('.ql-row').first()).toContainText(who);
      await expect(visitor.getByText('Saved successfully', { exact: true })).toHaveCount(0, {
        timeout: 7000,
      });
    }
    expect((await visitor.request.get('/api/leads')).status()).toBe(401);
    // Its own three, also after a reload; another device with the same link sees none of them
    await visitor.reload();
    await expect(visitor.locator('.ql-row strong')).toHaveText(['Device Shah', 'Device Patel', 'Hetal Shah']);
    const other = await browser.newContext();
    const stranger = await other.newPage();
    await stranger.goto(url);
    await expect(stranger.getByText('No leads yet. Each one saved appears here.')).toBeVisible();
    await expect(stranger.getByText('Device Shah')).toHaveCount(0);
    await other.close();
    // Corrected and deleted there, without signing in
    const own = visitor.getByRole('region', { name: 'Saved leads' });
    await own.getByRole('button', { name: 'Edit Device Patel' }).click();
    await own.getByRole('textbox', { name: 'Name' }).fill('Device Patel Two');
    await own.getByRole('button', { name: 'Save changes' }).click();
    await expect(own.getByText('Device Patel Two')).toBeVisible();
    await own.getByRole('button', { name: 'Delete Device Shah' }).click();
    await own.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(own.getByText('Device Shah')).toHaveCount(0);
    await expect(visitor.locator('.ql-row')).toHaveCount(2);
    expect(problems).toEqual([]);

    await page.reload();
    const row = page.getByRole('tabpanel').locator('li', { hasText: 'Hetal Shah' });
    await expect(row).toBeVisible();
    await expect(row.getByText(/Quick lead link/)).toBeVisible();
    await expect(page.getByRole('tabpanel').locator('li', { hasText: 'Device Patel Two' })).toBeVisible();
    await expect(page.getByRole('tabpanel').getByText('Device Shah')).toHaveCount(0);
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
    await expect(visitor.getByRole('heading', { name: 'We’re Just a Call Away' })).toHaveCount(0);
    expect((await guest.cookies()).find((c) => c.name === 'kenyx_ql')).toBeUndefined();
    await guest.close();
  });
});
