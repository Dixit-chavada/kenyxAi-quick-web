import { expect, test, type Page } from '@playwright/test';
import { crowd, over, talk } from '../apps/web/tests/voice.ts';
import { en, type Dictionary } from '../apps/web/src/i18n/en.ts';
import { gu } from '../apps/web/src/i18n/gu.ts';
import { hi } from '../apps/web/src/i18n/hi.ts';
import { signInShared, signUp } from './helpers.ts';
import { hearing } from './mic.ts';

// The language of the client pages: switched in the top bar on the start page and on Quick lead, at once
// and while recording, kept on this device, and no screen left half in English. With SHOTS, pictures of
// every state in the three languages at four widths; without, Gujarati and Hindi at one width each.

const PEOPLE = over(crowd(16, -42), [2.5, talk(2.5, -20, 120)], [10, talk(2.5, -18, 210)]);
test.use({ baseURL: 'http://127.0.0.1:8191', launchOptions: { args: hearing(PEOPLE) } });

const PICTURES = !!process.env.SHOTS;
const LANGUAGES = { en, gu, hi } as Record<string, Dictionary>;
const NAMES: Record<string, string> = { en: 'English', gu: 'ગુજરાતી', hi: 'हिन्दी' };
const RUNS: [string, number][] = PICTURES
  ? ['en', 'gu', 'hi'].flatMap((l) => [390, 768, 1440, 1920].map((w): [string, number] => [l, w]))
  : [
      ['gu', 390],
      ['hi', 1440],
    ];

const shot = async (page: Page, name: string, wait = 450) => {
  if (!PICTURES) return;
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

async function choose(page: Page, code: string) {
  await page.locator('.language').click();
  await page.getByRole('menuitemradio', { name: NAMES[code], exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', code);
}

/** Names, numbers and what the browser or WhatsApp is called stay as they are */
const KEPT =
  /KenyxAI|WhatsApp( Business)?|(Bhasha|Layla)( Org)?|Ramesh Patel|Kiran Shah|Rahul Patel|Prime Engineering|Priya Textiles|Vimal Creation|RP|KS|\bAI\b|Meeting, [^\n]*|Allow|Microphone|English/g;

/** Nothing half translated, nothing cut off, and no sideways scrolling */
async function reads(page: Page, lang: string, where: string) {
  const { text, cut, wide } = await page.evaluate(() => {
    const open = document.querySelector('dialog[open]');
    const root = (open ?? document.body) as HTMLElement;
    // The light around the microphone key is drawn past its edge on purpose: it is no text that is cut off
    const noGlow = document.createElement('style');
    noGlow.textContent = '.mic-face::before { display: none !important; }';
    document.head.append(noGlow);
    const cut = [...root.querySelectorAll<HTMLElement>('button, .button, h1, h2, label, .ql-voice-text *')]
      .filter((el) => el.offsetParent && !el.closest('.sr, .ql-said, [hidden]') && el.clientWidth > 1)
      .filter((el) => getComputedStyle(el).overflow !== 'visible' || el.matches('button, .button'))
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.outerHTML.slice(0, 160));
    noGlow.remove();
    const { scrollWidth, clientWidth } = document.documentElement;
    return { text: root.innerText, cut, wide: scrollWidth - clientWidth };
  });
  expect(wide, `${where} ${lang}: sideways`).toBeLessThanOrEqual(0);
  expect(cut, `${where} ${lang}: cut off`).toEqual([]);
  if (lang === 'en') return;
  const left = text.replace(KEPT, '').match(/[^\n]*[A-Za-z]{3,}[^\n]*/g);
  expect(left, `${where} ${lang}: still English`).toBeNull();
}

test('the language changes every client screen at once and is remembered', async ({ page }) => {
  test.setTimeout(PICTURES ? 1_500_000 : 180_000);
  await signUp(page, 'Bhasha');

  // The menu, with the keyboard only
  const button = page.getByRole('button', { name: 'Language: English' });
  await button.focus();
  await page.keyboard.press('Enter');
  const items = page.getByRole('menuitemradio');
  await expect(items).toHaveText(['English', 'ગુજરાતી', 'हिन्दी']);
  await expect(items.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await shot(page, 'menu-1280');
  await page.keyboard.press('Escape');
  await expect(items.first()).toBeHidden();
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(items.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: hi.home.title })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: hi.home.title })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  // The Indic fonts come from this server, and only the ones needed
  const fonts = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')),
  );
  expect(fonts).toContain('Anek Devanagari Variable');

  // What is said is scripted, so every state can be waited for
  const answers: object[] = [];
  await page.route('**/api/leads/voice?*', async (route) => {
    await new Promise((r) => setTimeout(r, 300));
    const noteId = '00000000-0000-4000-8000-000000000001';
    await route.fulfill({
      json: { noteId, name: null, phone: null, number: '', check: false, heard: '', ...answers.shift() },
    });
  });

  let number = 9_800_000_000;
  for (const [lang, width] of RUNS) {
    const t = LANGUAGES[lang]!;
    const at = (name: string) => `${name}-${lang}-${width}`;
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await choose(page, lang);
    await expect(page.getByText(t.recorder.consent)).toBeVisible();
    await reads(page, lang, 'home');
    // The heading on one line where there is room; what the empty field asks is never cut off
    const lines = await page
      .locator('.home h1 > span')
      .evaluate((el) =>
        Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
      );
    expect(lines, `heading ${lang} ${width}`).toBeLessThanOrEqual(width >= 1440 ? 1 : 3);
    expect(
      await page.locator('textarea.typed').evaluate((el: HTMLTextAreaElement) => {
        const { value, placeholder, scrollHeight, clientHeight } = el;
        return value === '' && placeholder !== '' && scrollHeight <= clientHeight + 1;
      }),
      `placeholder ${lang} ${width}`,
    ).toBe(true);
    await shot(page, at('home'));
    // Quick lead at the right, its edge with the card's
    const card = (await page.locator('.home > .box').boundingBox())!;
    const quick = (await page.getByRole('link', { name: t.home.quickLead }).boundingBox())!;
    expect(Math.abs(card.x + card.width - quick.x - quick.width)).toBeLessThanOrEqual(1);
    expect(quick.height).toBeGreaterThanOrEqual(44);

    // Recording: the language can change without touching it
    await page.getByRole('button', { name: t.recorder.start }).click();
    await expect(page.getByRole('button', { name: t.recorder.stop })).toBeVisible();
    await choose(page, lang === 'gu' ? 'hi' : 'gu');
    await choose(page, lang);
    await expect(page.getByRole('timer')).toBeVisible();
    await shot(page, at('home-recording'), 1200);
    await page.getByRole('button', { name: t.recorder.cancel }).click();
    await expect(page.getByRole('alertdialog')).toContainText(t.recorder.discardAsk);
    await shot(page, at('home-discard'));
    await page.getByRole('button', { name: t.common.discard, exact: true }).click();
    await expect(page).toHaveURL(/\/$/);

    // We’re Just a Call Away
    await page.getByRole('link', { name: t.home.quickLead }).click();
    await expect(page.getByRole('heading', { level: 1, name: t.lead.title })).toBeVisible();
    await reads(page, lang, 'quick lead');
    await shot(page, at('lead'));
    const mic = page.getByRole('button', { name: t.lead.say });
    answers.length = 0;
    await mic.click();
    await expect(page.getByText(t.lead.listening)).toBeVisible();
    await shot(page, at('lead-listening'));
    // Changed while listening: it goes on
    await choose(page, lang === 'en' ? 'hi' : 'en');
    await choose(page, lang);
    await expect(page.getByText(t.lead.listening)).toBeVisible();
    answers.push({
      name: 'Ramesh Patel',
      phone: `+91${++number}`,
      heard: `Maru naam Ramesh Patel chhe`,
    });
    const heard = page.getByRole('form', { name: t.lead.check });
    await expect(heard).toBeVisible({ timeout: 30_000 });
    await shot(page, at('lead-countdown'), 350);
    await expect(page.locator('.ql-saved')).toContainText(t.lead.saved, { timeout: 20_000 });
    await page.getByRole('button', { name: t.lead.cancelRec }).click();
    await shot(page, at('lead-saved'), 250);
    // The panel
    const list = page.getByRole('region', { name: t.list.title });
    await expect(list.getByText('Ramesh Patel').first()).toBeVisible();
    await reads(page, lang, 'saved leads');
    await list
      .getByRole('button', { name: t.list.editWho('Ramesh Patel'), exact: true })
      .first()
      .click();
    await page.evaluate(() => document.querySelector('.ql-list')?.scrollIntoView({ block: 'nearest' }));
    await reads(page, lang, 'edit a lead');
    await shot(page, at('lead-edit'));
    await list.getByRole('button', { name: t.list.cancelChanges }).click();
    await list
      .getByRole('button', { name: t.list.deleteWho('Ramesh Patel'), exact: true })
      .first()
      .click();
    await reads(page, lang, 'delete a lead');
    await shot(page, at('lead-delete'));
    await list.getByRole('button', { name: t.list.delete, exact: true }).click();
    await page.evaluate(() => scrollTo(0, 0));
    // Typed, and the question before something is thrown away
    await page.getByRole('button', { name: t.lead.typeInstead }).click();
    await page.getByLabel(t.lead.number).first().fill('98765');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText(t.lead.numberInvalid);
    await reads(page, lang, 'typed form');
    await shot(page, at('lead-typed'));
    await page.getByRole('button', { name: t.lead.closeLabel }).click();
    await expect(page.getByRole('dialog', { name: t.lead.discardAsk })).toBeVisible();
    await reads(page, lang, 'discard a lead');
    await shot(page, at('lead-discard'));
    await page.getByRole('dialog').getByRole('button', { name: t.common.discard, exact: true }).click();
  }
});

test('a meeting from typed text to its website, in every language', async ({ page }) => {
  test.setTimeout(PICTURES ? 600_000 : 180_000);
  await page.goto('http://127.0.0.1:8192/');
  await signInShared(page, 'Layla', 'http://127.0.0.1:8192');
  await choose(page, 'gu');
  await page
    .getByLabel(gu.home.box)
    .fill('My name is Rahul Patel. My business is Prime Engineering. We make gears in Rajkot.');
  await page.getByRole('button', { name: gu.home.create }).click();
  await expect(page.getByRole('heading', { name: gu.progress.generating })).toBeVisible();
  for (const [lang, width] of RUNS) {
    await page.setViewportSize({ width, height: 900 });
    await choose(page, lang);
    if (!(await page.locator('.orb-title').isVisible())) break;
    await reads(page, lang, 'processing');
    await shot(page, `processing-${lang}-${width}`, 60);
  }
  await expect(page.locator('.task.ok')).toBeVisible({ timeout: 90_000 });
  const url = /meetings\/([\w-]+)/.exec(page.url())![1]!;
  const results = (await (
    await page.request.get(`http://127.0.0.1:8192/api/meeting-sessions/${url}/results`)
  ).json()) as { cards: object[] };
  let extra: object = {};
  await page.route('**/results', (r) =>
    r.fulfill({
      json: { ...results, cards: results.cards.map((c) => ({ ...c, askSoftware: false, ...extra })) },
    }),
  );
  const unclear = [
    {
      id: 'a',
      about: 'business_name',
      heard: 'Prime Engineering',
      choices: ['Vimal Creation'],
      clip: { recordingId: 'r', startMs: 0, endMs: 1 },
    },
    { id: 'b', about: 'contact_number', heard: '98765 4321', choices: [], clip: null },
    { id: 'c', about: 'business', heard: '', choices: [], clip: null },
  ];
  for (const [lang, width] of RUNS) {
    const t = LANGUAGES[lang]!;
    const at = (name: string) => `${name}-${lang}-${width}`;
    await page.setViewportSize({ width, height: 900 });
    extra = {};
    await page.reload();
    await choose(page, lang);
    await expect(page.getByRole('link', { name: t.results.open })).toBeVisible();
    await reads(page, lang, 'results');
    await shot(page, at('results'));
    await page.getByRole('button', { name: t.share.send }).click();
    await expect(page.getByLabel(t.share.owner)).toBeVisible();
    await shot(page, at('share'));
    await page.keyboard.press('Escape');
    // Software asked for and not made, and the dialog that changes the text and the details
    extra = { demoMissing: 'new' };
    await page.reload();
    await expect(page.getByRole('button', { name: t.results.makeDemo })).toBeVisible();
    await reads(page, lang, 'software missing');
    await shot(page, at('make-software'));
    await page.getByRole('button', { name: t.edit.openWho('Prime Engineering') }).click();
    const editor = page.getByRole('dialog', { name: t.edit.title });
    await editor.getByLabel(t.edit.text).fill('My name is Rahul Patel. We make gears and software.');
    await editor.getByLabel(t.edit.number, { exact: true }).fill('98765');
    await reads(page, lang, 'edit');
    await shot(page, at('dialog-edit'));
    await editor.getByText(t.edit.softwareFromText).scrollIntoViewIfNeeded();
    await shot(page, at('dialog-edit-software'));
    await page.keyboard.press('Escape');
    await expect(editor.getByText(t.edit.leave)).toBeVisible();
    await reads(page, lang, 'edit, leaving');
    await shot(page, at('dialog-edit-leave'));
    await editor.getByRole('button', { name: t.edit.discard }).click();
    await expect(editor).toHaveCount(0);
    const dialogs: [string, object, string][] = [
      ['software', { askSoftware: true }, t.results.software],
      ['unclear', { website: null, held: true, unclear }, t.unclear.title],
      [
        'details',
        {
          website: null,
          missing: [{ field: 'description', question: 'What does the business sell or make?' }],
        },
        t.now.details,
      ],
    ];
    for (const [name, change, title] of dialogs) {
      extra = change;
      await page.reload();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await reads(page, lang, name);
      await shot(page, at(`dialog-${name}`));
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await reads(page, lang, `${name} closed`);
    }
    await shot(page, at('waiting'));
  }
});

test('sign-in and the microphone steps', async ({ page }) => {
  for (const [lang, width] of RUNS) {
    const t = LANGUAGES[lang]!;
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await choose(page, lang);
    await expect(page.getByRole('heading', { name: t.signIn.title })).toBeVisible();
    await reads(page, lang, 'sign in');
    await shot(page, `signin-${lang}-${width}`);
  }
});
