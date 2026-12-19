import { expect, test, type Page } from '@playwright/test';
import { webmAudio } from '../apps/api/tests/helpers.ts';
import { signUp } from './helpers.ts';

// The admin pages at four widths: the top bar stays at the top, tab labels never overlap, the tab
// strip is one row, and the page never scrolls sideways.

const WIDTHS = [1440, 1024, 768, 390];
// The server with few sign-ups so far: sign-ups are limited to ten an hour from one address.
test.use({ baseURL: 'http://127.0.0.1:8192' });

async function checkLayout(page: Page, path: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(page.getByRole('tablist')).toBeVisible();
  await page.waitForTimeout(300);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, `${path} at ${width}: sideways scroll`).toBeLessThanOrEqual(0);

  const tabs = await page.getByRole('tab').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    }),
  );
  expect(tabs.length).toBeGreaterThan(1);
  for (let i = 1; i < tabs.length; i++) {
    const a = tabs[i - 1]!;
    const b = tabs[i]!;
    // Side by side, in one row, without touching each other.
    expect(b.x, `${path} at ${width}: tab ${i} overlaps the one before`).toBeGreaterThanOrEqual(
      a.x + a.w - 0.5,
    );
    expect(Math.abs(b.y - a.y), `${path} at ${width}: tabs in one row`).toBeLessThan(1);
    expect(a.w, `${path} at ${width}: tab ${i - 1} is wide enough for its label`).toBeGreaterThan(40);
  }
  const strip = await page.getByRole('tablist').evaluate((e) => ({
    h: e.getBoundingClientRect().height,
    scrollH: e.scrollHeight,
    clientH: e.clientHeight,
  }));
  expect(strip.h, `${path} at ${width}: tab strip is one row`).toBeLessThanOrEqual(tabs[0]!.h + 4);
  expect(strip.scrollH, `${path} at ${width}: no scrolling up and down`).toBeLessThanOrEqual(
    strip.clientH + 1,
  );

  // The top bar is at the top, and stays there while the page scrolls. On phones the short row
  // with the way back to the recorder sits above it until the page is scrolled.
  const bar = page.locator('.topbar');
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  const above = await page.evaluate(() => {
    const rail = document.querySelector('.rail')!;
    const fixed = getComputedStyle(rail).position === 'fixed';
    return fixed ? 0 : Math.max(0, rail.getBoundingClientRect().bottom);
  });
  const box = await bar.boundingBox();
  expect(box!.y, `${path} at ${width}: top bar at the top`).toBeLessThanOrEqual(above + 1);
  // Nothing in the page is drawn over it.
  const onTop = await page.evaluate(() => {
    const r = document.querySelector('.topbar')!.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit?.closest('.topbar');
  });
  expect(onTop, `${path} at ${width}: nothing over the top bar`).toBe(true);
  // Its pieces do not overlap.
  const parts = await bar.evaluate((e) =>
    [e.querySelector('.crumbs'), e.querySelector('.topbar-end')].map((x) => {
      const r = x!.getBoundingClientRect();
      return { x: r.x, w: r.width };
    }),
  );
  expect(parts[1]!.x).toBeGreaterThanOrEqual(parts[0]!.x + parts[0]!.w - 0.5);
}

test('admin pages keep their header, tabs and top bar in shape at every width', async ({ page }) => {
  await signUp(page, 'Layla');
  for (const width of WIDTHS) {
    for (const path of ['/admin', '/admin/meetings', '/admin/leads']) await checkLayout(page, path, width);
  }
});

// The business page, the Publishing page and the bar above the website preview, with a business
// whose details must be checked: nothing leaves the window and no two buttons overlap.
const ALL_WIDTHS = [1800, 1440, 1024, 768, 390];

/** Visible buttons and button links in `scope` that leave the window or overlap each other. */
async function misplaced(page: Page, scope: string) {
  return page.evaluate((scope) => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    const boxes = [
      ...document.querySelectorAll<HTMLElement>(`${scope} :is(button, a.button, a.meeting-chip)`),
    ]
      // Tabs scroll sideways inside their own strip by design. Controls inside a closed menu
      // (the account menu's Sign out) are laid out but not shown, so they cannot overlap anything.
      .filter((e) => !e.closest('.page-tabs, dialog') && e.checkVisibility())
      .map((e) => ({
        name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim(),
        r: e.getBoundingClientRect(),
      }))
      .filter((b) => b.r.width > 0 && b.r.height > 0);
    for (const b of boxes) {
      if (b.r.left < -0.5 || b.r.right > width + 0.5) found.push(`"${b.name}" outside the window`);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!.r;
        const b = boxes[j]!.r;
        const overlap =
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        // A button inside another (an icon in a link) is not an overlap.
        if (
          overlap &&
          !(a.left >= b.left && a.right <= b.right) &&
          !(b.left >= a.left && b.right <= a.right)
        ) {
          found.push(`"${boxes[i]!.name}" overlaps "${boxes[j]!.name}"`);
        }
      }
    }
    return found;
  }, scope);
}

async function noSideways(page: Page, label: string) {
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, `${label}: sideways scroll`).toBeLessThanOrEqual(0);
}

test('the business page, Publishing and the preview bar fit every width', async ({ page }) => {
  await signUp(page, 'Mira');
  const headers = { 'x-kenyx-request': '1' };
  const typed = await page.request.post('/api/meeting-sessions/typed', {
    headers,
    data: {
      title: 'Visit at Vadodara GIDC',
      text: 'My name is Jignesh Desai. My number is 98250 44556. My business is Shreenathji Steel. We make steel doors and grills and safety gates. We are in Vadodara. [overlapping] the price was not clear.',
    },
  });
  expect(typed.ok()).toBe(true);
  let row: { id: string; businessId: string } | undefined;
  await expect
    .poll(
      async () => {
        const list = (await (await page.request.get('/api/publishing', { headers })).json()) as {
          rows: { id: string; businessId: string }[];
        };
        row = list.rows[0];
        return list.rows.length;
      },
      { timeout: 60_000 },
    )
    .toBe(1);

  for (const width of ALL_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });

    for (const path of ['/admin', '/admin?tab=websites']) {
      await checkLayout(page, path, width);
      await expect(page.getByRole('tabpanel').getByRole('link', { name: 'Open preview' })).toBeVisible();
      expect(await misplaced(page, 'main'), `${path} at ${width}`).toEqual([]);
    }
    await checkLayout(page, '/admin/publishing', width);
    await expect(page.getByRole('tabpanel').getByRole('link', { name: 'Open preview' })).toBeVisible();
    expect(await misplaced(page, 'main'), `publishing at ${width}`).toEqual([]);

    await page.goto(`/admin/businesses/${row!.businessId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Shreenathji Steel' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'I checked everything' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'You are here' })).toContainText(
      'Visit at Vadodara GIDC',
    );
    await page.waitForTimeout(300);
    await noSideways(page, `business at ${width}`);
    expect(await misplaced(page, 'main'), `business at ${width}`).toEqual([]);

    await page.getByRole('link', { name: 'Open preview' }).click();
    const back = page.getByRole('link', { name: 'Back to the business' });
    await expect(back).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `preview at ${width}`);
    expect(await misplaced(page, '.float-bar'), `preview bar at ${width}`).toEqual([]);
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/admin/businesses/${row!.businessId}$`));
  }
});

// The Team page and its dialog: nothing leaves the window, the parts of a member row never overlap,
// and the dialog fits the window (a sheet at the bottom on phones) and closes with Escape.
test('the Team page and the dialog to add a person fit every width', async ({ page }) => {
  await signUp(page, 'Tara');
  const headers = { 'x-kenyx-request': '1' };
  const people = [
    ['Bhavesh Patel', 'bhavesh.tara@example.com', 'REVIEWER'],
    ['Chirag Desai', 'chirag.desai@kenyx-operations-gujarat.example.com', 'OPERATOR'],
  ];
  const ids: string[] = [];
  for (const [name, email, role] of people) {
    const res = await page.request.post('/api/admin/users', {
      headers,
      data: { name, email, password: 'correct horse battery', role },
    });
    expect(res.ok()).toBe(true);
    ids.push(((await res.json()) as { id: string }).id);
  }
  expect(
    (await page.request.patch(`/api/admin/users/${ids[1]}`, { headers, data: { active: false } })).ok(),
  ).toBe(true);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/team');
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await expect(page.locator('.team-row')).toHaveCount(3);
    await page.waitForTimeout(300);
    await noSideways(page, `team at ${width}`);
    expect(await misplaced(page, 'main'), `team at ${width}`).toEqual([]);
    const crossing = await page.evaluate(() => {
      const found: string[] = [];
      for (const row of document.querySelectorAll('.team-row')) {
        const parts = [...row.children].map((e) => e.getBoundingClientRect());
        for (let i = 0; i < parts.length; i++) {
          for (let j = i + 1; j < parts.length; j++) {
            const a = parts[i]!;
            const b = parts[j]!;
            if (
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
            ) {
              found.push(`${row.querySelector('strong')?.textContent}: part ${i} overlaps part ${j}`);
            }
          }
        }
      }
      return found;
    });
    expect(crossing, `team rows at ${width}`).toEqual([]);

    const add = page.getByRole('button', { name: 'Add a person' });
    await add.click();
    const dialog = page.getByRole('dialog', { name: 'New team member' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Name', { exact: true })).toBeFocused();
    await page.waitForTimeout(500);
    const box = (await dialog.boundingBox())!;
    expect(box.x, `dialog at ${width}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `dialog at ${width}`).toBeLessThanOrEqual(width + 0.5);
    const buttons = await dialog.locator('.team-form-actions button').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top };
      }),
    );
    expect(buttons[1]!.left, `dialog buttons at ${width}`).toBeGreaterThanOrEqual(buttons[0]!.right);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();
  }
});

// System, the meeting page, the business page and the preview bar after the admin polish: at every
// width nothing scrolls sideways, no button leaves the window and no two buttons overlap.
test('System, the meeting page, the business page and the preview bar fit every width', async ({ page }) => {
  await signUp(page, 'Nisha');
  const headers = { 'x-kenyx-request': '1' };
  const typed = await page.request.post('/api/meeting-sessions/typed', {
    headers,
    data: {
      title: 'Mulakat at Rajkot',
      text: 'My name is Bhavesh Joshi. My number is 98240 11223. My business is Khodiyar Namkeen. We make farsan and namkeen. We are in Rajkot.',
    },
  });
  expect(typed.ok()).toBe(true);
  const { id: meetingId } = (await typed.json()) as { id: string };
  let row: { businessId: string } | undefined;
  await expect
    .poll(
      async () => {
        const list = (await (await page.request.get('/api/publishing', { headers })).json()) as {
          rows: { businessId: string }[];
        };
        row = list.rows[0];
        return list.rows.length;
      },
      { timeout: 60_000 },
    )
    .toBe(1);

  for (const width of [1440, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });

    await page.goto('/admin/system');
    await expect(page.getByRole('region', { name: 'System health' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `system at ${width}`);
    expect(await misplaced(page, 'main'), `system at ${width}`).toEqual([]);

    await page.goto(`/admin/meetings/${meetingId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mulakat at Rajkot' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete meeting' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `meeting at ${width}`);
    expect(await misplaced(page, 'main'), `meeting at ${width}`).toEqual([]);

    await page.goto(`/admin/businesses/${row!.businessId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Khodiyar Namkeen' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `business at ${width}`);
    expect(await misplaced(page, 'main'), `business at ${width}`).toEqual([]);

    await page.getByRole('link', { name: 'Open preview' }).click();
    await expect(page.getByRole('link', { name: 'Back to the business' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `preview at ${width}`);
    expect(await misplaced(page, '.float-bar'), `preview bar at ${width}`).toEqual([]);
  }
});

// The Leads page with long names, events, a number to check and a voice note, and the quick page
// at the microphone and in its typed form: nothing leaves the window or overlaps. The microphone stays
// also on this server, which has no speech-to-text; typing is a choice.
test('the Leads page and the quick page fit every width', async ({ page }) => {
  await signUp(page, 'Lina');
  const headers = { 'x-kenyx-request': '1' };
  // Without speech-to-text the voice note is still kept, and goes with the lead typed instead.
  const heard = await page.request.post('/api/leads/voice?mimeType=audio%2Fwebm', {
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    data: webmAudio(),
  });
  expect(heard.status()).toBe(503);
  const { noteId } = ((await heard.json()) as { error: { details: { noteId: string } } }).error.details;
  const leads = [
    { name: 'Ramesh Patel', phone: '9876543210', event: 'Rajkot Engineering Expo 2026', noteId },
    {
      name: 'Bhavanishankar Venkataraghavan Subramaniam',
      phone: '98250 1234',
      event: 'Gujarat Industrial Machinery and Tools Exhibition, Gandhinagar Hall B',
    },
    { name: '', phone: '9909988776', event: null },
  ];
  for (const lead of leads) {
    expect(
      (await page.request.post('/api/leads', { headers, data: { source: 'typed', ...lead } })).ok(),
    ).toBe(true);
  }
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/leads?tab=all');
    await expect(page.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible();
    await expect(page.locator('.lead-row')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Play voice note of Ramesh Patel' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `leads at ${width}`);
    expect(await misplaced(page, 'main'), `leads at ${width}`).toEqual([]);

    await page.goto('/leads/new');
    await expect(page.getByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Event' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'New meeting' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Account' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Tell us your name and number' })).toBeVisible();
    await page.waitForTimeout(300);
    await noSideways(page, `quick lead at ${width}`);
    expect(await misplaced(page, 'main'), `quick lead at ${width}`).toEqual([]);
    await page.getByRole('button', { name: 'Type instead' }).click();
    await page.getByRole('textbox', { name: 'Mobile number' }).fill('98765 4321');
    await page.waitForTimeout(300);
    await noSideways(page, `quick lead typed at ${width}`);
    expect(await misplaced(page, 'main'), `quick lead typed at ${width}`).toEqual([]);
    // What is typed is kept for this tab: thrown away, so the next width starts at the microphone
    await page.getByRole('button', { name: 'Close quick lead' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Mobile number' })).toHaveCount(0);
  }
});

// Settings > AI accounts on a server without AI keys (no provider is ever called): both accounts are
// shown as not set up, the seven sections fit the navigation, and nothing leaves the window.
test('Settings and its AI accounts fit every width', async ({ page }) => {
  await signUp(page, 'Sejal');
  const sections = page.getByRole('navigation', { name: 'Admin' }).getByRole('link');
  for (const width of ALL_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /AI accounts/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'OpenAI' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Anthropic' })).toBeVisible();
    await expect(page.getByText('Not set up: no key on the server')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Check OpenAI now' })).toBeDisabled();
    await page.waitForTimeout(300);
    await noSideways(page, `settings at ${width}`);
    expect(await misplaced(page, 'main'), `settings at ${width}`).toEqual([]);
    await expect(sections).toHaveCount(7);
    // Every section's label fits its place in the navigation.
    const clipped = await sections.evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
    );
    expect(clipped, `navigation at ${width}`).toEqual([]);
  }
  await expect(sections.last()).toHaveText('Settings');
});
