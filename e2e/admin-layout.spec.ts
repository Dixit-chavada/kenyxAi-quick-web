import { expect, test, type Page } from '@playwright/test';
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
    for (const path of ['/admin', '/admin/meetings']) await checkLayout(page, path, width);
  }
});
