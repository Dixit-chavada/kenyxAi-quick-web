/**
 * Layout QA of generated websites: renders every case of the matrix (matrix.ts) and the saved real
 * websites (fixtures/), loads each page at four window widths with reduced motion, and measures the
 * layout in the browser (audit.ts). The marquees are measured again with motion allowed. No server:
 * pages, the stylesheet, fonts and placeholder pictures are answered from memory by request routing.
 *
 *   npm run test:layout                       every case
 *   QA_ONLY=bento npm run test:layout         cases whose name matches
 *   QA_SHOTS=<dir> npm run test:layout        also full-page pictures at 1440 and 390 for review
 *
 * The no-photo cases (matrix.ts, noPhotoCases) render with every picture missing, as when the image
 * service has no credit: the audit checks the art drawn instead and the text contrast around it.
 *
 * Failing sections are saved as pictures to test-results/layout-qa/<case>/, the issues of each case
 * to test-results/layout-qa/<case>.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { renderSitePage, SITE_ASSETS, SITE_CSS } from '../src/index.tsx';
import { audit, type Issue } from './audit.ts';
import { allCases, type QaCase } from './matrix.ts';

const WIDTHS = [1440, 1024, 768, 390];
const ORIGIN = 'http://qa.test';
const OUT = resolve('test-results/layout-qa');
const SHOTS = process.env.QA_SHOTS ? resolve(process.env.QA_SHOTS) : null;
const require = createRequire(import.meta.url);
const fontRoot = (font: string) => dirname(require.resolve(`@fontsource-variable/${font}/index.css`));

/** A placeholder picture: a gradient with a few shapes, so pictures look like pictures. */
const picture = (key: string) => {
  const hue = [...key].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 35% 55%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 30% 25%)"/></linearGradient></defs><rect width="1600" height="1200" fill="url(#g)"/><circle cx="1100" cy="500" r="260" fill="hsl(${hue} 30% 70% / .5)"/><rect x="200" y="700" width="700" height="260" rx="30" fill="hsl(${hue} 20% 15% / .45)"/></svg>`;
};

const pages = new Map<string, string>();
const test = base.extend<object, { qa: Page }>({
  qa: [
    async ({ browser }, use) => {
      const page = await browser.newPage();
      await page.route(`${ORIGIN}/**`, async (route) => {
        const url = new URL(route.request().url());
        const path = decodeURIComponent(url.pathname);
        if (path === `${SITE_ASSETS}/site.css`)
          return route.fulfill({ contentType: 'text/css', body: SITE_CSS });
        const font = /^\/site-assets\/fonts\/([a-z-]+)\/(.+)$/.exec(path);
        if (font) {
          const file = join(fontRoot(font[1]!), font[2]!);
          return route.fulfill({
            contentType: file.endsWith('.css') ? 'text/css' : 'font/woff2',
            body: readFileSync(file),
          });
        }
        const img = /^\/img\/([a-z0-9_]+)\.svg$/.exec(path);
        if (img) return route.fulfill({ contentType: 'image/svg+xml', body: picture(img[1]!) });
        const html = pages.get(path);
        if (html) return route.fulfill({ contentType: 'text/html', body: html });
        return route.fulfill({ status: 404, body: '' });
      });
      await use(page);
      await page.close();
    },
    { scope: 'worker' },
  ],
});

interface Found extends Issue {
  page: string;
  width: number;
  motion: boolean;
}

async function load(page: Page, path: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${ORIGIN}${path}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function check(page: Page, c: QaCase): Promise<Found[]> {
  const found: Found[] = [];
  for (const p of c.spec.pages) {
    const path = `/c/${c.name}/${p.slug}`;
    pages.set(
      path,
      renderSitePage({
        spec: c.spec,
        page: p.slug,
        basePath: `/c/${c.name}`,
        assetUrl: (k) => (c.noImages ? null : `/img/${k}.svg`),
      }),
    );
    for (const width of WIDTHS) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page, path, width);
      const issues = (await page.evaluate(audit, {})).map((i) => ({
        ...i,
        page: p.slug,
        width,
        motion: false,
      }));
      if (SHOTS && (width === 1440 || width === 390)) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({
          path: join(SHOTS, `${c.name}--${p.slug}--${width}.jpg`),
          fullPage: true,
          type: 'jpeg',
          quality: 60,
        });
      }
      // The marquee again, with motion allowed
      if (await page.locator('.marquee').count()) {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        const moving = await page.evaluate(audit, { only: 'marquee' as const });
        issues.push(...moving.map((i) => ({ ...i, page: p.slug, width, motion: true })));
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      // A picture of each failing section, for review
      const sections = [...new Set(issues.map((i) => /^#(s\d+)/.exec(i.section)?.[1]).filter(Boolean))];
      for (const id of sections.slice(0, 8)) {
        const dir = join(OUT, c.name);
        mkdirSync(dir, { recursive: true });
        await page
          .locator(`#${id}`)
          .screenshot({ path: join(dir, `${p.slug}-${width}-${id}.png`), animations: 'disabled' })
          .catch(() => undefined);
      }
      found.push(...issues);
    }
    pages.delete(path);
  }
  return found;
}

const only = process.env.QA_ONLY ? new RegExp(process.env.QA_ONLY) : null;
for (const c of allCases().filter((x) => !only || only.test(x.name))) {
  test(c.name, async ({ qa }) => {
    test.setTimeout(600_000);
    const found = await check(qa, c);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${c.name}.json`), JSON.stringify(found, null, 2));
    const lines = found.map(
      (f) =>
        `${f.page}@${f.width}${f.motion ? ' (motion)' : ''} ${f.check} ${f.section} ${f.where}: ${f.detail}`,
    );
    expect(lines, `layout issues in ${c.name}`).toEqual([]);
  });
}
