import {
  DESIGN_HEROES,
  FONT_PAIRS,
  HERO_LAYOUTS,
  MOCKUP_KINDS,
  OPS_KINDS,
  PROCESS_STYLES,
  SERVICE_STYLES,
  TEMPLATE_KEYS,
  websiteSpecSchema,
  type Design,
  type MockupKind,
  type WebsiteSpec,
} from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import { goodsIn } from '../src/goods.tsx';
import { bentoCells, bentoSpans, columnsFor, marqueeClass } from '../src/layout.ts';
import { isDark } from '../src/templates.ts';
import { LIVE_CSS } from '../src/live.tsx';
import { MOCKUP_CSS } from '../src/mockups.tsx';
import { OPS_CSS } from '../src/ops.tsx';
import { POLISH_CSS } from '../src/polish-styles.ts';
import { goodsIcons, iconsFor, LABEL_STYLES, polishOf } from '../src/polish.tsx';
import { CARD_STYLES, FLOW_STYLES, HEAD_STYLES, lookOf, tradeOf } from '../src/trades.tsx';
import { SCENE_CSS } from '../src/scene-styles.ts';
import { SCENE_KEYS, sceneOf, type SceneKey } from '../src/scenes.tsx';
import {
  chooseDesign,
  industryOf,
  INDUSTRY_PALETTES,
  PALETTE_COLORS,
  popsOf,
  renderSitePage,
  SITE_CSS,
  SITE_CSS_VERSION,
  siteCss,
  TEMPLATES,
  type UsedDesign,
} from '../src/index.tsx';

const item = { title: 'Turned shafts', description: 'We turn shafts to your drawing.', fact_ids: ['f1'] };
const spec = (over: Partial<WebsiteSpec> = {}): WebsiteSpec =>
  websiteSpecSchema.parse({
    schema_version: 1,
    business_name: 'Prime Engineering',
    theme: { template_key: 'manufacturing', palette: 'primary', hero_layout: 'split' },
    contact: { phone: null },
    images: { hero_main: { alt: 'A lathe' }, service_1: { alt: 'Parts' } },
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: 'Prime Engineering',
        seo_description: 'Machined parts in Rajkot',
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            headline: 'Machined parts',
            subheadline: 'Made in Rajkot',
            image_key: 'hero_main',
            fact_ids: [],
          },
          {
            type: 'services',
            heading: 'Services',
            intro: null,
            items: [item],
            image_key: 'service_1',
            fact_ids: [],
          },
          { type: 'gallery', heading: 'Work', image_keys: ['hero_main'], fact_ids: [] },
          { type: 'contact', heading: 'Contact us', text: 'Call us.', fact_ids: [] },
        ],
      },
    ],
    ...over,
  });
const render = (s: WebsiteSpec, extra = {}) =>
  renderSitePage({
    spec: s,
    page: 'home',
    basePath: '/sites/x',
    assetUrl: (k) => `/img/${k}.webp`,
    ...extra,
  });

/** Headings without their decorative marker (polish.tsx), which is hidden from assistive technology. */
const plainHeadings = (html: string) =>
  html.replace(
    /<h2><span class="hm" aria-hidden="true">.*?<\/span><span class="hm-l">.*?<\/span><\/span>/g,
    '<h2>',
  );

describe('site renderer', () => {
  it('renders one h1, alt text and no script', () => {
    const html = render(spec());
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('alt="A lathe"');
    expect(html).not.toMatch(/<script|javascript:| on\w+="/);
    expect(html).toContain('<html lang="en">');
  });

  it('shows contact only when the reviewed number is public', () => {
    expect(render(spec())).not.toMatch(/tel:|Contact us/);
    const html = render(spec({ contact: { phone: '+919876543210' } }));
    expect(html).toContain('href="tel:+919876543210"');
    expect(html).toContain('Contact us');
  });

  it('escapes text and refuses markup in the schema', () => {
    const name = 'A & "B"';
    expect(render(spec({ business_name: name }))).toContain('A &amp; &quot;B&quot;');
    expect(() => spec({ business_name: '<img onerror=x>' })).toThrow();
    expect(() => websiteSpecSchema.parse({ ...spec(), script: 'x' })).toThrow();
  });

  it('never shows a broken image', () => {
    const html = render(spec(), { assetUrl: () => null });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('illustrative');
  });

  it('indexes published pages and not previews', () => {
    expect(render(spec())).toContain('noindex');
    const live = render(spec(), { publicOrigin: 'https://example.com' });
    expect(live).not.toContain('noindex');
    expect(live).toContain('href="https://example.com/sites/x"');
  });

  it('links pages of a multi-page site', () => {
    const base = spec();
    const second = {
      ...base.pages[0]!,
      slug: 'services',
      nav_label: 'Services',
      sections: [base.pages[0]!.sections[1]!],
    };
    const multi = spec({ pages: [base.pages[0]!, second] });
    expect(render(multi)).toContain('href="/sites/x/services"');
    const html = render(multi, { page: 'services' });
    expect(html).toContain('aria-current="page"');
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});

/** Removes every block that starts with `head`, braces balanced, so what is left can be inspected. */
const without = (css: string, head: string) => {
  let out = css;
  for (let at = out.indexOf(head); at >= 0; at = out.indexOf(head)) {
    let depth = 0;
    let end = out.indexOf('{', at);
    for (; end < out.length; end++) {
      if (out[end] === '{') depth++;
      else if (out[end] === '}' && --depth === 0) break;
    }
    out = out.slice(0, at) + out.slice(end + 1);
  }
  return out;
};

describe('design and motion', () => {
  const css = siteCss();

  it('works under the site CSP: no inline styles, style blocks or url() resources', () => {
    const html = render(spec({ contact: { phone: '+919876543210' } }));
    expect(html).not.toMatch(/ style=|<style/);
    expect(css).not.toMatch(/url\(|@import/);
  });

  it('animates only for visitors who have not asked for reduced motion', () => {
    const still = without(css, '@media (prefers-reduced-motion:no-preference)');
    expect(still).not.toMatch(/animation(-name)?:|transition:|@keyframes/);
    expect(css).toContain('@media (prefers-reduced-motion:no-preference)');
  });

  it('declares scroll-driven reveals only where view timelines exist, starting from a visible page', () => {
    const outside = without(css, '@supports (animation-timeline:view())');
    expect(outside).not.toContain('animation-timeline:view');
    // Entrances only say where they start, so they always end at the static, visible design.
    for (const name of ['kx-up', 'kx-fade', 'kx-zoom', 'kx-unveil', 'kx-rise', 'kx-reveal']) {
      expect(css).toMatch(new RegExp(`@keyframes ${name}\\{from\\{[^}]*\\}\\}`));
    }
  });

  it('hides decoration from assistive technology and adds no text of its own', () => {
    const html = render(spec({ contact: { phone: '+919876543210' } }));
    for (const m of html.matchAll(/<div class="fx"[^>]*>/g)) expect(m[0]).toContain('aria-hidden="true"');
    const visible = html
      .replace(/<head>.*<\/head>/, '')
      .replace(/<span class="hl">([^<]*)<\/span>/g, '$1')
      .replace(/<[^>]+>/g, '\n')
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean);
    const allowed = new Set([
      'Prime Engineering',
      'Skip to content',
      'Machined parts',
      'Made in Rajkot',
      'Services',
      'Turned shafts',
      'We turn shafts to your drawing.',
      'Work',
      'Images on this website are illustrative.',
      'Contact us',
      'Call us.',
      'Call',
      'Call +919876543210',
      '+919876543210',
      // Footer labels: interface words, not claims about the business
      'On this page',
      'Contact',
      'Back to top',
      'Get in touch',
    ]);
    expect(visible.filter((t) => !allowed.has(t))).toEqual([]);
  });

  it('offers a call button in the header only with a public number', () => {
    expect(render(spec())).not.toContain('btn-sm');
    expect(render(spec({ contact: { phone: '+919876543210' } }))).toMatch(/class="btn btn-sm" href="tel:/);
  });

  it('sets a long headline smaller and labels an empty eyebrow with decoration only', () => {
    const base = spec();
    const hero = { ...base.pages[0]!.sections[0]!, headline: 'Precision '.repeat(10).trim() };
    const html = render(spec({ pages: [{ ...base.pages[0]!, sections: [hero] }] }));
    expect(html).toContain('<h1 class="long">');
    expect(html).toContain('<span class="rule" aria-hidden="true">');
    expect(render(base)).toContain('<h1>Machined <span class="hl">parts</span></h1>');
  });

  it('renders every hero layout with its image and backdrop', () => {
    for (const layout of HERO_LAYOUTS) {
      const html = render(
        spec({ theme: { template_key: 'retail', palette: 'alternate', hero_layout: layout } }),
      );
      expect(html).toContain(`hero hero-${layout}`);
      expect(html).toContain('alt="A lathe"');
      expect(html).toContain('class="fx"');
    }
  });

  it('links the stylesheet by a hash of its content', () => {
    expect(SITE_CSS_VERSION).toMatch(/^[0-9a-f]{10}$/);
    expect(render(spec())).toContain(`href="/site-assets/site.css?v=${SITE_CSS_VERSION}"`);
  });

  it('renders a catalog with icons and pictures, and icon badges on items', () => {
    const base = spec();
    const catalog = {
      type: 'catalog' as const,
      heading: 'Laptops',
      intro: null,
      fact_ids: [],
      items: [
        {
          title: 'Student laptops',
          description: 'For study.',
          fact_ids: ['f1'],
          suggested: true as const,
          icon: 'laptop' as const,
        },
        { title: 'Spare parts', description: 'Parts.', fact_ids: ['f1'], image_key: 'service_1' },
      ],
    };
    const services = { ...base.pages[0]!.sections[1]!, items: [{ ...item, icon: 'wrench' as const }] };
    const s2 = spec({
      pages: [{ ...base.pages[0]!, sections: [base.pages[0]!.sections[0]!, services, catalog] }],
    });
    const html = render(s2);
    expect(html).toContain('class="catalog fit cols-2"');
    expect(html).toMatch(/<div class="art art-v1 art-s1 cat-ico" aria-hidden="true"><svg/);
    expect(html).toContain('alt="Parts"');
    expect(html).toMatch(/<li class="has-ico"><span class="ico"><svg/);
    expect(html).not.toContain('suggested');
    expect(render(s2, { assetUrl: () => null })).not.toContain('<img');
  });

  it('shows the owner profile in the footer, and nothing when there is none', () => {
    const withProfile = render(spec({ profile: { summary: 'Laptop sales in Rajkot.', area: 'Rajkot' } }));
    expect(withProfile).toContain('<p class="foot-sum">Laptop sales in Rajkot.</p>');
    expect(withProfile).toMatch(/class="foot-area">.*<span>Rajkot<\/span>/);
    expect(render(spec())).not.toContain('foot-area');
  });

  it('offers a call button for phones only with a public number', () => {
    expect(render(spec())).not.toContain('class="fab"');
    expect(render(spec({ contact: { phone: '+919876543210' } }))).toContain(
      'class="fab" href="tel:+919876543210" aria-label="Call +919876543210"',
    );
  });

  it('draws the trade motif behind the hero, hidden from assistive technology', () => {
    for (const key of TEMPLATE_KEYS) {
      const html = render(spec({ theme: { template_key: key, palette: 'primary', hero_layout: 'split' } }));
      const motif = TEMPLATES[key].motif;
      if (motif) expect(html).toMatch(new RegExp(`<svg class="motif motif-${motif}"[^>]*aria-hidden="true"`));
      else expect(html).not.toContain('class="motif');
    }
  });

  it('tilts other pictures behind the hero picture as decoration only', () => {
    const html = render(spec());
    expect(html).toMatch(
      /<div class="deco deck deck-1" aria-hidden="true"><img src="\/img\/service_1.webp" alt=""/,
    );
    expect(render(spec(), { assetUrl: () => null })).not.toContain('deck-1');
  });

  it('gives every template its own texture and shape', () => {
    for (const key of TEMPLATE_KEYS) {
      expect(css).toMatch(new RegExp(`\\.t-${key}\\{[^}]*--btn-radius:`));
      expect(css).toMatch(new RegExp(`\\.t-${key} \\.fx-grid\\{background:`));
    }
  });
});

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe('templates', () => {
  it('has readable colours in all palettes', () => {
    const css = siteCss();
    for (const key of TEMPLATE_KEYS) {
      expect(TEMPLATES[key]).toBeDefined();
      for (const palette of ['primary', 'alternate']) {
        const rule = new RegExp(`\\.t-${key}\\.p-${palette}[^{]*\\{([^}]+)\\}`).exec(css)![1]!;
        const v = Object.fromEntries(
          [...rule.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
        );
        const pairs: [string, string][] = [
          ['ink', 'bg'],
          ['ink', 'surface'],
          ['muted', 'bg'],
          ['muted', 'surface'],
          ['on-accent', 'accent'],
          ['on-deep', 'deep'],
          // Eyebrows, numbers and ticks use the accent mixed towards ink, which is darker still.
          ['accent', 'bg'],
        ];
        for (const [fg, bg] of pairs) {
          if (!v[fg] || !v[bg])
            throw new Error(`${key}/${palette} misses --${fg} or --${bg}: ${Object.keys(v)}`);
          expect
            .soft(contrast(v[fg]!, v[bg]!), `${key}/${palette} ${fg} on ${bg}`)
            .toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe('designs', () => {
  const pairs: [string, string][] = [
    ['ink', 'bg'],
    ['ink', 'surface'],
    ['muted', 'bg'],
    ['muted', 'surface'],
    ['on-accent', 'accent'],
    ['on-deep', 'deep'],
    ['accent', 'bg'],
  ];
  it('has readable colours in every named palette', () => {
    const css = siteCss();
    for (const name of Object.keys(PALETTE_COLORS)) {
      const rule = new RegExp(`\\.pal-${name}\\{([^}]+)\\}`).exec(css)![1]!;
      const v = Object.fromEntries(
        [...rule.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
      );
      for (const [fg, bg] of pairs)
        expect.soft(contrast(v[fg]!, v[bg]!), `${name} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('only offers palettes and motifs that exist', () => {
    for (const key of TEMPLATE_KEYS) {
      const tpl = TEMPLATES[key];
      expect(tpl.designPalettes.length, key).toBeGreaterThanOrEqual(4);
      for (const p of [...tpl.designPalettes, ...Object.values(tpl.palettes)])
        expect(PALETTE_COLORS).toHaveProperty(p);
    }
  });

  const run = (template: Parameters<typeof chooseDesign>[0], seeds: string[], meeting = false) => {
    const used: UsedDesign[] = [];
    for (const seed of seeds) {
      const design = chooseDesign(template, seed, used);
      used.forEach((u) => (u.recency += 1));
      used.unshift({ design, template, sameMeeting: meeting, recency: 0 });
    }
    return used.map((u) => u.design).reverse();
  };
  const core = (d: Design) => `${d.palette}|${d.hero}|${d.fonts}`;

  it('gives every owner of one meeting a different palette and hero', () => {
    const designs = run('manufacturing', ['b1', 'b2', 'b3', 'b4', 'b5'], true);
    expect(new Set(designs.map((d) => d.palette)).size).toBe(5);
    expect(new Set(designs.map((d) => d.hero)).size).toBe(5);
  });

  it('gives ten same-industry websites in a row ten different designs', () => {
    for (const template of ['manufacturing', 'electronics', 'beauty'] as const) {
      const designs = run(
        template,
        Array.from({ length: 10 }, (_, i) => `business-${i}`),
      );
      expect(new Set(designs.map(core)).size, template).toBe(10);
      // Neighbours differ in palette, so consecutive sites never look alike at first sight, and no
      // two of the ten share both hero layout and fonts.
      for (let i = 1; i < designs.length; i++) expect(designs[i]!.palette).not.toBe(designs[i - 1]!.palette);
      expect(new Set(designs.map((d) => `${d.hero}|${d.fonts}`)).size, template).toBe(10);
    }
  });

  it('is stable for the same business and history, and can avoid the current design', () => {
    expect(chooseDesign('retail', 'b1', [])).toEqual(chooseDesign('retail', 'b1', []));
    const first = chooseDesign('retail', 'b1', []);
    expect(core(chooseDesign('retail', 'b1', [], { avoid: first }))).not.toBe(core(first));
  });

  it('renders a sample of designs with their classes and without inline styles', () => {
    const base = spec();
    for (const [i, template] of (['manufacturing', 'electronics', 'jewelry', 'beauty'] as const).entries()) {
      for (const seed of ['a', 'b', 'c']) {
        const design = chooseDesign(template, `${seed}${i}`, []);
        const s = spec({
          theme: { ...base.theme, template_key: template },
          design,
          images: { ...base.images, gallery_1: { alt: 'Work' } },
        });
        const html = render(s);
        expect(html).toContain(
          `class="t-${template} pal-${design.palette} f-${design.fonts} sh-${design.shape}`,
        );
        expect(html).toMatch(new RegExp(`hero hero-(${design.hero}|split)`));
        expect(html).not.toMatch(/ style=|<style|<script/);
        expect(html.match(/<h1/g)).toHaveLength(1);
      }
    }
  });

  it('keeps the classic look for websites made before designs', () => {
    // The classic manufacturing palette is dark, so it also gets the dark-page depth.
    expect(render(spec())).toContain('<body class="t-manufacturing p-primary dk">');
  });
});

describe('grids and dark pages', () => {
  it('chooses columns that never leave an empty cell, and bento rows that are always full', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(columnsFor)).toEqual([
      1, 2, 3, 4, 3, 3, 4, 4, 3, 4, 4, 4,
    ]);
    for (let n = 1; n <= 12; n++) {
      const spans = bentoSpans(n);
      if (spans) {
        expect(spans).toHaveLength(n);
        expect(bentoCells(spans) % 4, `bento ${n}`).toBe(0);
      }
    }
    const css = siteCss();
    // Grids wrap in centred rows, so a short last row is centred instead of leaving a hole.
    expect(css).toMatch(/\.fit\{[^}]*display:flex;flex-wrap:wrap;justify-content:center/);
    const eight = render(
      spec({
        pages: [
          {
            ...spec().pages[0]!,
            sections: [
              spec().pages[0]!.sections[0]!,
              {
                type: 'services',
                heading: 'Services',
                intro: null,
                image_key: null,
                fact_ids: [],
                items: Array.from({ length: 8 }, (_, i) => ({ ...item, title: `Item ${i}` })),
              },
            ],
          },
        ],
        design: {
          palette: 'navy-cyan',
          hero: 'split',
          fonts: 'grotesk',
          motif: 'none',
          services: 'tiles',
          about: 'left',
          process: 'cards',
          faq: 'boxed',
          shape: 'soft',
        },
      }),
    );
    expect(eight).toContain('class="tiles fit cols-4"');
  });

  it('never makes a dark page pitch black', () => {
    const lum = (hex: string) => luminance(hex);
    for (const [name, p] of Object.entries(PALETTE_COLORS)) {
      if (!isDark(p.bg)) continue;
      expect(lum(p.bg), `${name} background`).toBeGreaterThanOrEqual(0.0065);
      expect(lum(p.deep), `${name} deep band`).toBeGreaterThanOrEqual(0.003);
    }
    const css = siteCss();
    // Every page, light or dark, gets glows in its sections and lit cards; dark palettes set
    // stronger depth through the theme CSS.
    expect(css).toMatch(/\.sec:not\(\.contact\):not\(\.cta-band\)\{background:radial-gradient/);
    expect(css).toMatch(/\.sec :is\(\.cards,\.tiles,\.bento[^)]*\) li[^{]*\{background:linear-gradient/);
    expect(css).toMatch(/\.pal-navy-cyan\{color-scheme:dark;[^}]*--depth-a:10%/);
  });

  it('never starts an entrance from an invisible state', () => {
    const css = siteCss();
    for (const [, body] of css.matchAll(/@keyframes kx-(?:up|zoom|rise|reveal)\{from\{([^}]*)\}/g)) {
      const opacity = /opacity:([\d.]+)/.exec(body!)?.[1];
      if (opacity) expect(Number(opacity)).toBeGreaterThanOrEqual(0.2);
    }
    expect(css).not.toMatch(/kx-unveil\{from\{clip-path:inset\(0 0 100% 0\)/);
  });

  it('renders a call-to-action band and a technologies marquee', () => {
    const base = spec();
    const sections = [
      base.pages[0]!.sections[0]!,
      {
        type: 'technologies' as const,
        heading: 'Technologies we use',
        labels: ['PHP', 'Laravel', 'React'],
        fact_ids: ['f1'],
      },
      { type: 'cta' as const, heading: 'Start a project', text: 'Tell us what you need.', fact_ids: [] },
    ];
    const html = render(spec({ pages: [{ ...base.pages[0]!, sections }] }));
    expect(html).toContain('class="sec cta-band cta-solo"');
    expect(html).toContain('Start a project');
    expect(html).not.toContain('tel:'); // no button without an approved number
    expect(html).toMatch(/<ul class="labels tech copy" aria-hidden="true">/);
    expect(html.match(/>Laravel</g)).toHaveLength(2);
  });

  it('renders every kind of sample screen, always tagged "Sample", without inline styles', () => {
    const base = spec();
    const rows: Record<MockupKind, string[][]> = {
      scores: [
        ['Team A', '182/4', 'Team B', '176/9', 'Live · 18.2 overs'],
        ['Team C', '150/8', 'Team D', '151/3', 'Team D won'],
      ],
      fixtures: [['Team A vs Team B', 'Saturday', 'City Stadium']],
      table: [
        ['Team', 'P', 'Pts'],
        ['Team A', '6', '10'],
      ],
      games: [['Score Predictor', 'Guess the score', 'Play'], ['Cricket Quiz']],
      listings: [['Second-hand bat', 'Equipment', 'Rajkot']],
      dashboard: [
        ['Visitors', '1,200', '+4%'],
        ['Pages', '800'],
        ['Games', '300'],
      ],
      articles: [['Match preview', 'News', 'What to watch for']],
    };
    const sections = [
      base.pages[0]!.sections[0]!,
      ...MOCKUP_KINDS.map((kind) => ({
        type: 'mockup' as const,
        kind,
        heading: `Sample ${kind}`,
        rows: rows[kind],
        fact_ids: ['f1'],
        suggested: true as const,
      })),
    ];
    const html = render(spec({ pages: [{ ...base.pages[0]!, sections }] }));
    expect(html.match(/<span class="mk-tag">Sample<\/span>/g)).toHaveLength(MOCKUP_KINDS.length);
    expect(html.match(/<figcaption class="note">[^<]*made up|ideas, not finished/g)?.length).toBeGreaterThan(
      0,
    );
    expect(html.match(/class="mk-live">Live</g)).toHaveLength(1);
    expect(html).toContain('<th scope="col">Pts</th>');
    expect(html).toContain('<th scope="row">Team A</th>');
    expect(html).toMatch(/class="mk-bar h10"/);
    expect(html).not.toMatch(/style=/);
    expect(html).not.toMatch(/<a [^>]*class="mk-btn/); // a sample button leads nowhere
    expect(siteCss()).toContain('.mk-tag{');
  });

  it('plays sample values in place, showing only the final value without motion', () => {
    const base = spec();
    const sections = [
      base.pages[0]!.sections[0]!,
      {
        type: 'mockup' as const,
        kind: 'scores' as const,
        heading: 'Live match centre',
        rows: [
          ['Team A', '182/4→186/4→192/5', 'Team B', '176/9', 'Live · 18.2 ov→Live · 18.3 ov', '4 1 W 6 0'],
          ['Team C', '150/8', 'Team D', '151/3', 'Team D won'],
        ],
        fact_ids: ['f1'],
        suggested: true as const,
      },
    ];
    const html = render(spec({ pages: [{ ...base.pages[0]!, sections }] }));
    expect(html).toContain(
      '<span class="seq n3 o0"><span class="i0" aria-hidden="true">182/4</span><span class="i1" aria-hidden="true">186/4</span><span class="i2">192/5</span></span>',
    );
    expect(html).toMatch(
      /<ol class="mk-balls"[^>]*><li class="b0 big">4<\/li><li class="b1">1<\/li><li class="b2 w">W<\/li>/,
    );
    expect(html).toContain('class="mk-ticker"');
    expect(html).toContain('Team A 192/5 · Team B 176/9'); // the ticker shows final values
    expect(html).toContain('Win prediction: Team A or Team B');
    expect(html).not.toMatch(/\d+ ?%/); // no made-up percentages
  });

  it('renders every operations panel, tagged "Illustration", with a note and its own labels', () => {
    const base = spec();
    for (const kind of OPS_KINDS) {
      const panel = {
        type: 'ops' as const,
        kind,
        heading: 'How your work moves',
        steps: ['Drawing review', 'Machining', 'Inspection', 'Dispatch'],
        fact_ids: ['f1'],
      };
      const html = render(
        spec({ pages: [{ ...base.pages[0]!, sections: [base.pages[0]!.sections[0]!, panel] }] }),
      );
      expect(html, kind).toContain(`<figure class="ops ops-${kind}">`);
      expect(html, kind).toContain('<span class="ops-tag">Illustration</span>');
      expect(html, kind).toMatch(/<figcaption class="note">An illustration of how/);
      if (['machining', 'production', 'workflow', 'appointments', 'route'].includes(kind))
        expect(html, kind).toContain('Drawing review');
      expect(html, kind).not.toMatch(/style=/);
    }
  });

  it('adds no numbers outside the panels it adds', () => {
    const base = spec();
    const text = (html: string) =>
      html
        .replace(/<section id="[^"]*" class="sec sec-ops[\s\S]*?<\/section>/g, '')
        .replace(/<[^>]+>/g, ' ')
        .match(/\d+/g) ?? [];
    const panel = {
      type: 'ops' as const,
      kind: 'machining' as const,
      heading: 'Inside a sample job',
      steps: ['Turning', 'Milling'],
      fact_ids: ['f1'],
    };
    const without = render(base);
    const withPanel = render(
      spec({
        pages: [
          {
            ...base.pages[0]!,
            sections: [...base.pages[0]!.sections.slice(0, 2), panel, ...base.pages[0]!.sections.slice(2)],
          },
        ],
      }),
    );
    expect(withPanel).toContain('sec-ops');
    expect(text(withPanel)).toEqual(text(without));
  });

  it('animates the live panels only without a reduced-motion request, and shows final states otherwise', () => {
    for (const css of [LIVE_CSS, MOCKUP_CSS, OPS_CSS]) {
      // Outside the motion block nothing animates or hides a final value
      const statics = css.replace(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*?\n\}\n/g, '');
      expect(statics).not.toMatch(/animation/);
    }
    expect(LIVE_CSS).toContain('.seq>span:not(:last-child){visibility:hidden}');
    expect(LIVE_CSS).toContain('.cnt-parts{--kx-n:24}');
    // Infinite effects move with transform, opacity and clip only (no layout properties)
    const motion = [LIVE_CSS, MOCKUP_CSS, OPS_CSS].join('\n').match(/@keyframes [\w-]+\{[^@]*?\}\}/g) ?? [];
    for (const k of motion) expect(k).not.toMatch(/\b(?:width|height|top|left|margin|padding):/);
  });
});

describe('sites made for their business', () => {
  const base = spec();
  const hero = base.pages[0]!.sections[0]!;
  const services = {
    type: 'services' as const,
    heading: 'Curd, ghee and paneer',
    intro: null,
    image_key: null,
    fact_ids: ['f1'],
    items: [
      { ...item, title: 'Fresh curd' },
      { ...item, title: 'Ghee' },
      { ...item, title: 'Paneer' },
      { ...item, title: 'Butter', suggested: true as const },
    ],
  };
  const cta = (heading: string) => ({
    type: 'cta' as const,
    heading,
    text: 'Tell us what you need.',
    fact_ids: [],
  });
  const page = (sections: WebsiteSpec['pages'][number]['sections'], over: Partial<WebsiteSpec> = {}) =>
    spec({ pages: [{ ...base.pages[0]!, sections }], ...over });
  const design = (over: Partial<Design> = {}): Design => ({
    palette: 'navy-cyan',
    hero: 'split',
    fonts: 'grotesk',
    motif: 'none',
    services: 'cards',
    about: 'left',
    process: 'timeline',
    faq: 'boxed',
    shape: 'soft',
    ...over,
  });
  const block = (html: string, cls: string) => {
    const at = html.indexOf(`class="${cls}`);
    return at < 0
      ? ''
      : html.slice(at, html.indexOf('</section>', at) >= 0 ? html.indexOf('</section>', at) : undefined);
  };

  const ctaNames = (band: string) =>
    [...(band.match(/<ul class="cta-offers.*?<\/ul>/s)?.[0] ?? '').matchAll(/<span>(.*?)<\/span>/g)].map(
      (m) => m[1],
    );

  it('fills the call-to-action band with a card of the business’s own details, never invented ones', () => {
    const area = { profile: { summary: null, area: 'Mahisagar' } };
    // No number: the area and the owner's own offerings, no call button
    const html = render(
      page(
        [
          hero,
          services,
          cta('Bring fresh dairy home'),
          { type: 'industries', heading: 'Homes we deliver to', labels: ['Families'], fact_ids: [] },
          cta('Order for a family function'),
        ],
        area,
      ),
    );
    const first = block(html, 'sec cta-band"');
    expect(first).toContain('class="cta-card"');
    expect(first).toContain('<span>Mahisagar</span>');
    expect(ctaNames(first)).toEqual(['Fresh curd', 'Ghee', 'Paneer']);
    expect(first).toContain('>What we offer</p>');
    expect(first).not.toContain('Butter'); // an AI suggestion is never presented as an offering
    expect(html).not.toContain('tel:');
    // The second band differs: the place, not the same list again
    const second = block(html, 'sec cta-band cta-alt');
    expect(second).toContain('<span>Mahisagar</span>');
    expect(second).not.toContain('cta-offers');
    // With an approved number the card carries the call button
    const phone = render(
      page([hero, services, cta('Bring fresh dairy home')], { ...area, contact: { phone: '+919876543210' } }),
    );
    expect(block(phone, 'sec cta-band"')).toMatch(/class="cta-card".*href="tel:\+919876543210"/);
    // Nothing to show: the band keeps its copy only
    expect(render(page([hero, cta('Talk to us')]))).not.toContain('cta-card');
  });

  it('never shows two call-to-action bands in a row, also when a section between them drops out', () => {
    const empty = { type: 'gallery' as const, heading: 'Our work', image_keys: ['hero_main'], fact_ids: [] };
    const sections = [
      hero,
      services,
      cta('Bring fresh dairy home'),
      empty,
      cta('Order for a family function'),
    ];
    // The gallery shows with its picture, so both bands stay
    expect(render(page(sections)).match(/class="sec cta-band/g)).toHaveLength(2);
    // Without pictures the gallery drops out, and so does the second band
    const html = render(page(sections), { assetUrl: () => null });
    expect(html.match(/class="sec cta-band/g)).toHaveLength(1);
    expect(html).toContain('Bring fresh dairy home');
    expect(html).not.toContain('Order for a family function');
  });

  it('gives the footer a right column: contact, or the area and the offerings, never an empty third column', () => {
    const noPhone = render(
      page([hero, services, cta('Bring fresh dairy home')], {
        profile: { summary: null, area: 'Mahisagar' },
      }),
    );
    expect(noPhone).toContain('class="foot-grid c3"');
    expect(noPhone).toMatch(/<div class="foot-contact"><h2 class="foot-h">Find us<\/h2>.*Mahisagar/);
    expect(noPhone).toMatch(/<ul class="foot-offers"><li><a href="#s1">Fresh curd<\/a><\/li>/);
    const phone = render(page([hero, services], { contact: { phone: '+919876543210' } }));
    expect(phone).toMatch(/<div class="foot-contact"><h2 class="foot-h">Contact<\/h2>/);
    expect(phone).not.toContain('foot-offers');
    // Only a brand: the grid is told it has fewer columns
    const bare = render(page([hero]));
    expect(bare).not.toContain('foot-contact');
    expect(bare).toContain('class="foot-grid c1"');
    const css = siteCss();
    expect(css).toMatch(/\.foot-grid\.c2\{grid-template-columns/);
    expect(css).toMatch(/\.foot-grid\.c1\{grid-template-columns/);
  });

  it('renders every layout variant without inline styles, empty cells or text of its own', () => {
    const about = {
      type: 'about' as const,
      heading: 'A family dairy in Mahisagar',
      paragraphs: ['Every product is made at home.', 'We sell what we make.'],
      image_key: null,
      fact_ids: ['f1'],
    };
    const points = {
      type: 'differentiators' as const,
      heading: 'Made the way a home kitchen makes it',
      items: [
        { ...item, title: 'Made at home' },
        { ...item, title: 'Sold by the makers' },
        { ...item, title: 'Small batches' },
      ],
      fact_ids: ['f1'],
    };
    const process = {
      type: 'process' as const,
      heading: 'From morning milk to curd',
      items: ['Milk collected', 'Set overnight', 'Churned'].map((title) => ({ ...item, title })),
      fact_ids: ['f1'],
    };
    const sections = [hero, about, services, points, process];
    const quote = render(
      page(sections, { design: design({ story: 'quote', points: 'grid', services: 'showcase' }) }),
    );
    expect(plainHeadings(quote)).toContain(
      '<div class="story-quote"><h2>A family dairy in Mahisagar</h2><p class="pull">Every product is made at home.</p>',
    );
    expect(quote).toContain('class="points-grid fit cols-3"');
    expect(quote).toMatch(
      /<ul class="showcase fit cols-4"><li><div class="art art-v1 art-s1 sc-art" aria-hidden="true"><svg/,
    );
    const panel = render(page(sections, { design: design({ story: 'panel' }) }));
    expect(plainHeadings(panel)).toContain(
      '<div class="story-panel"><h2>A family dairy in Mahisagar</h2><div class="prose">',
    );
    // Designs made before these layouts keep the split about section and the checklist
    const before = render(page(sections, { design: design() }));
    expect(plainHeadings(before)).toContain('<div class="two"><h2>A family dairy in Mahisagar</h2>');
    expect(before).toContain('<ul class="points">');
    for (const process of ['timeline', 'cards', 'list', 'zigzag', 'band'] as const) {
      const html = render(page(sections, { design: design({ process }) }));
      expect(html).toContain(` pr-${process} `);
      expect(html).not.toMatch(/ style=|<style/);
    }
    const css = siteCss();
    for (const rule of [
      '.pr-band .steps{',
      '.pr-zigzag .steps{',
      '.showcase{',
      '.story-panel{',
      '.points-grid{',
      '.cta-card{',
    ])
      expect(css, rule).toContain(rule);
    // No drawing behind the band's copy on phones
    expect(css).toMatch(/@media \(max-width:859px\)\{[^}]*\.cta-band \.motif\{display:none\}/);
  });

  it('varies the section layouts between owners of one meeting and recent websites', () => {
    const used: UsedDesign[] = [];
    for (const seed of ['b1', 'b2', 'b3', 'b4', 'b5']) {
      const d = chooseDesign('agriculture', seed, used);
      used.forEach((u) => (u.recency += 1));
      used.unshift({ design: d, template: 'agriculture', sameMeeting: true, recency: 0 });
    }
    const designs = used.map((u) => u.design);
    expect(new Set(designs.map((d) => d.process)).size).toBe(5);
    expect(new Set(designs.map((d) => d.story)).size).toBe(3);
    expect(new Set(designs.map((d) => d.points)).size).toBe(2);
    expect(new Set(designs.map((d) => d.services)).size).toBe(5);
    // Each pair of these sites differs in at least two section layouts
    for (let i = 0; i < designs.length; i++)
      for (let j = i + 1; j < designs.length; j++) {
        const [a, b] = [designs[i]!, designs[j]!];
        const differ = (['services', 'process', 'story', 'points'] as const).filter((k) => a[k] !== b[k]);
        expect(differ.length, `${i} ${j}`).toBeGreaterThanOrEqual(2);
      }
  });

  it('marks a panel of the trade’s usual stages as an illustration of the trade', () => {
    const panel = {
      type: 'ops' as const,
      kind: 'workflow' as const,
      heading: 'From design to finished piece',
      steps: ['Design', 'Wax model', 'Casting', 'Stone setting', 'Polishing'],
      fact_ids: ['f1'],
      trade: true as const,
    };
    const html = render(page([hero, panel]));
    expect(html).toContain('<span class="ops-tag">Illustration of the trade</span>');
    expect(html).toContain('an illustration of the trade, not a record of this business.');
    expect(html).not.toMatch(/Order received|Stock on the shelf/);
  });
});

describe('product listings', () => {
  const base = spec();
  const hero = base.pages[0]!.sections[0]!;
  const product = (title: string, category: string, details?: string[]) => ({
    title,
    description: `${title}, made fresh every morning.`,
    fact_ids: ['f1'],
    category,
    ...(details ? { details } : {}),
  });
  const products = [
    product('Cow milk', 'Milk and curd', ['500 ml and 1 litre pouches']),
    product('Dahi', 'Milk and curd'),
    product('Masala chaas', 'Milk and curd'),
    product('Cow ghee', 'Ghee and butter', ['500 g and 1 kg tins']),
    product('White butter', 'Ghee and butter'),
    product('Paneer', 'Paneer and sweets'),
    product('Shrikhand', 'Paneer and sweets'),
  ];
  const full = {
    type: 'catalog' as const,
    heading: 'Everything we make',
    intro: 'Fresh from our dairy each day.',
    fact_ids: ['f1'],
    items: products,
  };
  const contact = { type: 'contact' as const, heading: 'Order fresh', text: 'Call us.', fact_ids: [] };
  const site = (phone: string | null) =>
    spec({
      theme: { template_key: 'retail', palette: 'primary', hero_layout: 'split' },
      contact: { phone },
      pages: [
        {
          ...base.pages[0]!,
          sections: [
            hero,
            {
              ...full,
              heading: 'Fresh this morning',
              intro: null,
              items: products.slice(0, 4),
              more: 'products',
            },
            contact,
          ],
        },
        {
          slug: 'products',
          nav_label: 'Products',
          seo_title: 'Products',
          seo_description: 'Milk, curd, ghee and paneer',
          sections: [full, contact],
        },
      ],
    });

  it('filters products by category with radio buttons and CSS only, no script', () => {
    const html = render(site('+919825012345'), { page: 'products' });
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/ style="/);
    // All, then one chip per category, each a label for a hidden radio button
    expect(html.match(/<input type="radio"/g)).toHaveLength(4);
    expect(html).toMatch(/<input type="radio"[^>]*class="f0"[^>]*checked/);
    for (const c of ['All', 'Milk and curd', 'Ghee and butter', 'Paneer and sweets'])
      expect(html).toMatch(new RegExp(`<label for="[^"]+" class="l\\d">${c}</label>`));
    // Each card is in its category's class, which the stylesheet hides when another chip is chosen
    expect(html.match(/<li class="k1">/g)).toHaveLength(3);
    expect(html.match(/<li class="k3">/g)).toHaveLength(2);
    const css = siteCss();
    expect(css).toContain('.f1:checked~.catalog>li:not(.k1)');
    expect(css).toContain('.f8:checked~.catalog>li:not(.k8)');
    expect(css).toContain('.f3:checked~.chips .l3');
  });

  it('shows only stated details, and per-card WhatsApp and call links only with a public number', () => {
    const html = render(site('+919825012345'), { page: 'products' });
    expect(html).toContain('<li>500 ml and 1 litre pouches</li>');
    expect(html).toContain('<p class="cat-tag">Ghee and butter</p>');
    const wa = `https://wa.me/919825012345?text=${encodeURIComponent('Hello Prime Engineering, I would like to know about Cow ghee.')}`;
    expect(html).toContain(`href="${wa.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('Enquire on WhatsApp');
    expect(html).toContain('aria-label="Call to order: Paneer"');
    expect(html).not.toMatch(/₹|price|in stock|bestseller|rating/i);
    // No public number: no actions at all
    const none = render(site(null), { page: 'products' });
    expect(none).not.toContain('wa.me');
    expect(none).not.toContain('Call to order');
    // A landline gets a call link but no WhatsApp
    const landline = render(site('+912652345678'), { page: 'products' });
    expect(landline).not.toContain('wa.me');
    expect(landline).toContain('Call to order');
    // A firm that offers services invites a question, never an order
    const firm = site('+919825012345');
    const advice = render(
      { ...firm, theme: { ...firm.theme, template_key: 'professional' } },
      { page: 'products' },
    );
    expect(advice).toContain('aria-label="Call to ask: Paneer"');
    expect(advice).not.toContain('Call to order');
  });

  it('features a few products on the home page, linking to the page with all of them', () => {
    const html = render(site('+919825012345'));
    expect(html).toContain('catalog fit cols-4 prod featured');
    expect(html).toContain('href="/sites/x/products"');
    expect(html).toContain('See all 7 on Products');
    // The featured row has no filter of its own
    expect(html).not.toContain('type="radio"');
  });

  it('keeps catalogs without categories, and stored ones without the new fields, as before', () => {
    const plain = {
      ...full,
      items: products
        .slice(0, 3)
        .map(({ title, description, fact_ids }) => ({ title, description, fact_ids })),
    };
    const html = render(spec({ pages: [{ ...base.pages[0]!, sections: [hero, plain, contact] }] }));
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain('cat-tag');
    expect(html).not.toContain('class="attrs"');
    expect(html).not.toContain('More on');
  });

  it('refuses a featured row that links nowhere', () => {
    const broken = site(null);
    const home = broken.pages[0]!;
    const result = websiteSpecSchema.safeParse({ ...broken, pages: [home] });
    expect(result.success).toBe(false);
  });
});

describe('products added as typical of the trade', () => {
  const product = (title: string, extra: Record<string, unknown> = {}) => ({
    title,
    description: `${title} for everyday cooking.`,
    fact_ids: ['f1'],
    ...extra,
  });
  const dairy = (items: unknown[], phone: string | null = '+919876543210') => {
    const base = spec({ contact: { phone } });
    const catalog = {
      type: 'catalog' as const,
      heading: 'Milk and milk products',
      intro: null,
      fact_ids: [],
      items,
    };
    return websiteSpecSchema.parse({
      ...base,
      theme: { ...base.theme, template_key: 'agriculture' },
      images: {
        ...base.images,
        p1: { alt: 'Milk' },
        p2: { alt: 'Paneer' },
        p3: { alt: 'Ghee' },
        p4: { alt: 'Lassi' },
      },
      pages: [{ ...base.pages[0]!, sections: [base.pages[0]!.sections[0]!, catalog] }],
    });
  };
  const items = [
    product('Milk', { image_key: 'p1' }),
    product('Paneer', { image_key: 'p2', suggested: true }),
    product('Ghee', { image_key: 'p3', suggested: true }),
    product('Lassi', { image_key: 'p4', suggested: true }),
  ];
  // p4 was never made (failed): its card keeps the icon header among the picture cards
  const assetUrl = (k: string) => (k === 'p4' ? null : `/img/${k}.webp`);

  it('shows pictures on most cards and the icon on a card whose picture is missing', () => {
    const html = render(dairy(items), { assetUrl });
    expect(html.match(/class="pic cat-pic"/g)).toHaveLength(3);
    expect(html).toMatch(/<div class="art art-v\d art-s\d cat-ico cat-pic" aria-hidden="true"><svg/);
    expect(html.match(/<li class="has-pic/g)).toHaveLength(4);
    // Without images the cards are the icon cards they always were
    const off = render(dairy(items), { assetUrl: () => null });
    expect(off).not.toContain('<img');
    expect(off).not.toContain('has-pic');
    expect(off.match(/ cat-ico" aria-hidden="true">/g)).toHaveLength(4);
  });

  it('asks about availability for added products only, and never marks them', () => {
    const html = render(dairy(items), { assetUrl });
    expect(html).toContain('<p class="cat-note">Ask us which of these are available.</p>');
    expect(html).toContain(encodeURIComponent('Hello Prime Engineering, do you have Paneer available?'));
    expect(html).toContain('aria-label="Ask on WhatsApp whether Paneer is available"');
    expect(html).toContain('aria-label="Call to ask: Paneer"');
    // The owner's own product is ordered as before
    expect(html).toContain(encodeURIComponent('Hello Prime Engineering, I would like to know about Milk.'));
    expect(html).toContain('aria-label="Call to order: Milk"');
    expect(html).not.toContain('suggested');
    // A catalog of the owner's own products has no note
    const own = render(dairy([product('Milk'), product('Curd')]));
    expect(own).not.toContain('cat-note');
  });

  it('never shows one lonely product in the band: typical ones join it, under words that claim nothing', () => {
    const base = dairy(items);
    const cta = { type: 'cta' as const, heading: 'Order milk today', text: 'Call us.', fact_ids: [] };
    const s = websiteSpecSchema.parse({
      ...base,
      pages: [{ ...base.pages[0]!, sections: [...base.pages[0]!.sections, cta] }],
    });
    const band = render(s, { assetUrl }).match(/<section[^>]*cta-band.*?<\/section>/s)![0];
    const names = [...band.matchAll(/<li><svg.*?<\/svg><span>(.*?)<\/span>/gs)].map((m) => m[1]);
    expect(names.length === 0 || names.length >= 3).toBe(true);
    if (names.length) expect(band).toContain('>Ask us about</p>');
  });

  it('never shows a group name such as "Milk products" as an offering, also on older websites', () => {
    const base = dairy([product('Milk'), product('Milk products'), product('Curd')], null);
    const cta = { type: 'cta' as const, heading: 'Order milk today', text: 'Visit us.', fact_ids: [] };
    const s = websiteSpecSchema.parse({
      ...base,
      pages: [{ ...base.pages[0]!, sections: [...base.pages[0]!.sections, cta] }],
    });
    const html = render(s);
    // Two products are too few for a list that looks finished: the band shows its copy alone
    expect(html).toContain('cta-solo');
    expect(html).not.toContain('cta-offers n');
    expect(html).not.toContain('class="foot-offers"');
    const three = websiteSpecSchema.parse({
      ...s,
      pages: [
        {
          ...s.pages[0]!,
          sections: s.pages[0]!.sections.map((x) =>
            x.type === 'catalog' ? { ...x, items: [...x.items, product('Ghee')] } : x,
          ),
        },
      ],
    });
    const more = render(three);
    for (const list of [/<ul class="cta-offers.*?<\/ul>/s, /<ul class="foot-offers">.*?<\/ul>/s]) {
      expect(more.match(list)![0]).toContain('Ghee');
      expect(more.match(list)![0]).not.toContain('Milk products');
    }
  });
});

describe('the call-to-action band and product cards of older websites', () => {
  const item = (title: string, extra: object = {}) => ({
    title,
    description: `${title} for homes and workshops.`,
    fact_ids: ['f1'],
    ...extra,
  });
  const typical = (title: string, extra: object = {}) => item(title, { suggested: true, ...extra });
  const products = [
    item('Bolts', { icon: 'settings', category: 'Fasteners' }),
    typical('Washers', { icon: 'settings', category: 'Fasteners' }),
    typical('Pickaxes', { icon: 'leaf', category: 'Garden' }),
    typical('Measuring tapes', { category: 'Hand tools' }),
    typical('Wobblers', { icon: 'leaf', category: 'Hand tools' }),
  ];
  const catalog = (items: object[], more?: string) => ({
    type: 'catalog',
    heading: 'Fasteners and tools',
    intro: null,
    items,
    fact_ids: ['f1'],
    ...(more ? { more } : {}),
  });
  const band = (text: string) => ({ type: 'cta', heading: 'Ask about a size', text, fact_ids: [] });
  const shop = (items: object[], text: string, phone: string | null = null) => {
    const page = (slug: string, sections: object[]) => ({
      slug,
      nav_label: slug,
      seo_title: slug,
      seo_description: slug,
      sections,
    });
    return websiteSpecSchema.parse({
      ...spec(),
      theme: { template_key: 'retail', palette: 'primary', hero_layout: 'split' },
      contact: { phone },
      pages: [
        page('home', [
          spec().pages[0]!.sections[0]!,
          catalog(items.slice(0, 1), 'products'),
          { type: 'industries', heading: 'Who buys', labels: ['Homes'], fact_ids: [] },
          band(text),
        ]),
        page('products', [catalog(items)]),
      ],
    });
  };
  const ctaOf = (html: string) => /<section[^>]*cta-band.*?<\/section>/s.exec(html)![0];

  it('lists the whole range with a button to it, under words that claim nothing', () => {
    const html = ctaOf(render(shop(products, 'Browse every category on our products page.')));
    expect(html).toContain('>Ask us about</p>');
    for (const name of ['Bolts', 'Washers', 'Pickaxes', 'Measuring tapes'])
      expect(html).toContain(`<span>${name}</span>`);
    expect(html).toMatch(/<a class="btn" href="[^"]*products"><span>See all products<\/span>/);
  });

  it('says "What we offer" only over the owner’s own products', () => {
    const own = ['Bolts', 'Nuts', 'Screws', 'Hammers'].map((t) => item(t));
    const html = ctaOf(render(shop([...own, typical('Pickaxes')], 'Visit us.')));
    expect(html).toContain('>What we offer</p>');
    expect(html).not.toContain('Pickaxes');
  });

  it('never shows one or two names: the copy then stands alone, with its button', () => {
    const html = ctaOf(render(shop([item('Bolts'), item('Nuts')], 'Visit us.')));
    expect(html).toContain('cta-solo');
    expect(html).not.toContain('cta-card');
    expect(html).toContain('See all products');
  });

  it('names a product once, also when the stored list has it twice', () => {
    const html = ctaOf(render(shop([typical('Nut bolts'), ...products], 'Visit us.')));
    expect(html).not.toMatch(/<span>Nut bolts<\/span>.*<span>Bolts<\/span>/s);
  });

  it('fills a featured row of one product from the whole list', () => {
    const html = render(shop(products, 'Visit us.'));
    const row = /<ul class="catalog[^"]*featured.*?<\/ul>/s.exec(html)![0];
    expect(row.match(/<h3>/g)).toHaveLength(4);
  });

  it('draws the product a card names, and a neutral box when it knows no drawing', () => {
    const icons = goodsIcons(products as never, shop(products, 'Visit us.'));
    expect(icons).toEqual(['bolt', 'washer', 'pickaxe', 'tape_measure', 'package']);
    expect(goodsIn('Pipe wrench')).toBe('spanner');
    expect(goodsIn('Door lock')).toBe('lock');
    expect(goodsIn('Masala dosa')).toBeNull();
    expect(goodsIn('Rings')).toBe('washer');
    expect(goodsIn('Rings', true)).toBe('ring');
  });

  it('keeps the colours of cards without a photo calm: the accent, not the decoration colours', () => {
    const rule = /\.cat-ico\.art,\.sc-art\.art,\.b-art\.art\{[^}]*\}/.exec(SITE_CSS)![0];
    expect(rule).toContain('--tone:var(--accent)');
    expect(rule).not.toContain('--pop');
  });
});

describe('layouts that stay readable (the browser checks are in qa/layout.spec.ts)', () => {
  const design: Design = {
    palette: 'navy-cyan',
    hero: 'split',
    fonts: 'industrial',
    motif: 'none',
    services: 'bento',
    about: 'left',
    process: 'zigzag',
    faq: 'boxed',
    shape: 'sharp',
  };
  const services = (over: Record<string, unknown> = {}) => {
    const base = spec();
    return render(
      spec({
        design,
        pages: [
          {
            ...base.pages[0]!,
            sections: [
              base.pages[0]!.sections[0]!,
              {
                type: 'services',
                heading: 'Machining',
                intro: 'Turning and CNC work',
                image_key: 'service_1',
                fact_ids: [],
                items: Array.from({ length: 5 }, (_, i) => ({
                  ...item,
                  title: `Item ${i}`,
                  icon: 'settings',
                })),
                ...over,
              },
            ],
          },
        ],
      }),
    );
  };

  it('never puts a bento grid beside a picture: heading and picture go above it', () => {
    const html = services();
    expect(html).toContain('class="media-top"');
    expect(html).not.toContain('class="media"');
    expect(html).toMatch(
      /<ul class="bento fit cols-3"><li class="has-ico b-big"><div class="art art-v1 art-s1 b-art" aria-hidden="true">/,
    );
  });

  it('gives long descriptions wide bento cells only, never a big half-empty one', () => {
    expect(bentoSpans(5)).toEqual(['big', null, null, null, null]);
    for (const n of [5, 9]) {
      const spans = bentoSpans(n, Array(n).fill(250))!;
      expect(spans).not.toContain('big');
      expect(bentoCells(spans) % 4).toBe(0);
    }
    const long = services({
      items: Array.from({ length: 5 }, (_, i) => ({
        ...item,
        title: `Item ${i}`,
        description: 'x '.repeat(120),
      })),
    });
    expect(long).not.toContain('b-big');
  });

  it('lets a marquee glide only when its row is longer than its column, and keeps it still otherwise', () => {
    expect(marqueeClass(['PHP', 'Laravel', 'React'])).toBe('mq-still');
    // Three long labels glide only in a phone-wide column
    expect(marqueeClass(['Lathe shaft turning', 'CNC batch parts', 'Drilling and tapping'])).toBe('mq-24');
    const many = Array.from({ length: 12 }, (_, i) => `Surface grinding of plates ${i}`);
    expect(marqueeClass(many)).toBe('mq-80');
    const css = siteCss();
    // Static: no mask and no second copy; the gliding rules live only inside the motion block
    expect(css).toMatch(/\.marquee\{position:relative;margin-top:2rem;container-type:inline-size\}/);
    expect(css).toContain('.marquee .copy{display:none}');
    const still = without(css, '@media (prefers-reduced-motion:no-preference)');
    expect(still).not.toMatch(/\.(marquee|mq-track)\{[^}]*mask/);
    expect(css).toContain('@container (max-width:80rem){.mq-80 .mq-track{overflow:hidden;');
  });

  it('never hyphenates headings automatically', () => {
    const css = siteCss();
    expect(css).not.toMatch(/hyphens:auto/);
    expect(css).toContain('h1,h2,h3,.eyebrow,.btn{-webkit-hyphens:manual;hyphens:manual}');
  });

  it('sets process steps in rows of at most four', () => {
    const base = spec();
    const html = render(
      spec({
        pages: [
          {
            ...base.pages[0]!,
            sections: [
              base.pages[0]!.sections[0]!,
              {
                type: 'process',
                heading: 'How we work',
                fact_ids: [],
                items: Array.from({ length: 8 }, (_, i) => ({ ...item, title: `Step ${i}` })),
              },
            ],
          },
        ],
      }),
    );
    expect(html).toContain('<ol class="steps cols-4">');
  });
});

describe('colours that suit the trade, and art where a photo is missing', () => {
  it('reads the trade from what the business does', () => {
    expect(industryOf('New cold drinks startup: soft drinks, juices, iced tea and energy drinks')).toBe(
      'drinks',
    );
    expect(industryOf('Dairy selling milk, curd, ghee, paneer and buttermilk')).toBe('dairy');
    expect(industryOf('Steel fabrication and CNC machining works')).toBe('industrial');
    expect(industryOf('Jewellery shop selling gold and diamond necklaces')).toBe('jewellery');
    expect(industryOf('Dental clinic with two doctors')).toBe('clinic');
    expect(industryOf('Tuition classes for school students')).toBe('school');
    expect(industryOf('Wedding decoration and events')).toBe('events');
    expect(industryOf('Farsan and sweets shop')).toBe('food');
    expect(industryOf('Chartered accountant office')).toBeNull();
  });

  it('gives a trade its own colours, best first, whatever palettes the plan asked for', () => {
    const drinks = 'Cold drinks shop: sodas, juices and iced tea';
    // The plan asked for a dark navy look: a drinks shop still gets fresh, bright colours
    const d = chooseDesign('retail', 'b1', [], {
      prefer: { look: 'dark', palettes: ['navy-cyan', 'ocean'] },
      industry: drinks,
    });
    expect(d.palette).toBe('citrus-fizz');
    // Stable for the same business, and a second drinks site of the meeting takes another drinks palette
    expect(chooseDesign('retail', 'b1', [], { prefer: { look: 'dark' }, industry: drinks })).toEqual(
      chooseDesign('retail', 'b1', [], { prefer: { look: 'dark' }, industry: drinks }),
    );
    const second = chooseDesign(
      'retail',
      'b2',
      [{ design: d, template: 'retail', sameMeeting: true, recency: 0 }],
      { industry: drinks },
    );
    expect(INDUSTRY_PALETTES.drinks).toContain(second.palette);
    expect(second.palette).not.toBe(d.palette);
    // A named palette of the trade still wins; an unknown trade keeps the template's palettes
    expect(
      chooseDesign('retail', 'b1', [], { prefer: { palettes: ['lime-aqua'] }, industry: drinks }).palette,
    ).toBe('lime-aqua');
    expect(TEMPLATES.professional.designPalettes).toContain(
      chooseDesign('professional', 'b3', [], { industry: 'Chartered accountant office' }).palette as never,
    );
    // Steel works may be dark: the look counts there
    const steel = chooseDesign('manufacturing', 'b4', [], {
      prefer: { look: 'dark' },
      industry: 'Steel fabrication works',
    });
    expect(steel.palette).toBe('steel-amber');
    for (const list of Object.values(INDUSTRY_PALETTES))
      for (const name of list) expect(PALETTE_COLORS).toHaveProperty(name);
  });

  const mix = (a: string, b: string, share: number) =>
    `#${[1, 3, 5]
      .map((i) =>
        Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  it('draws icons on the art and in badges with enough contrast in every palette', () => {
    const css = siteCss();
    for (const name of Object.keys(PALETTE_COLORS) as (keyof typeof PALETTE_COLORS)[]) {
      const p = PALETTE_COLORS[name];
      const pops = popsOf(name);
      expect(pops).toHaveLength(3);
      expect(css).toMatch(
        new RegExp(`\\.pal-${name}\\{[^}]*--pop1:#[0-9a-f]{6};--pop2:#[0-9a-f]{6};--pop3:#[0-9a-f]{6}`),
      );
      for (const pop of pops) {
        // The art's icon (pop 42% towards near-black) on its white disc; a graphic needs 3:1
        expect
          .soft(contrast(mix(pop, '#111111', 0.42), '#ffffff'), `${name} art icon ${pop}`)
          .toBeGreaterThanOrEqual(3);
        // Icon badges in lists: pop 52% towards the ink, on the page
        expect
          .soft(contrast(mix(pop, p.ink, 0.52), p.bg), `${name} badge icon ${pop}`)
          .toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('draws designed art, never an empty box, where photos are missing, and keeps the CSP', () => {
    const base = spec();
    for (const hero of ['split', 'full', 'framed', 'stacked', 'collage'] as const) {
      const html = render(
        spec({
          design: {
            palette: 'citrus-fizz',
            hero,
            fonts: 'modern',
            motif: 'none',
            services: 'showcase',
            about: 'left',
            process: 'timeline',
            faq: 'boxed',
            shape: 'round',
          },
        }),
        { assetUrl: () => null },
      );
      expect(html, hero).toMatch(
        /<div class="scn scn-[a-z]+ pic pic-none[^"]*" aria-hidden="true"><svg viewBox="0 0 480 340"/,
      );
      expect(html).toContain('class="art-badge"');
      expect(html).toMatch(/class="art art-v1 art-s1 sc-art"/);
      expect(html).not.toMatch(/\sstyle=/);
      expect(html).not.toContain('<img');
      expect(html).not.toContain('illustrative');
      expect(html).toContain('body class="t-manufacturing pal-citrus-fizz');
    }
    // Neighbouring cards turn colours and mirror shapes
    const cards = render(
      spec({
        pages: [
          {
            ...base.pages[0]!,
            sections: [
              base.pages[0]!.sections[0]!,
              {
                type: 'catalog',
                heading: 'Drinks',
                intro: null,
                items: ['Cola', 'Juice', 'Iced tea', 'Water'].map((title) => ({
                  ...item,
                  title,
                  icon: 'droplet' as const,
                })),
                fact_ids: [],
              },
            ],
          },
        ],
      }),
      { assetUrl: () => null },
    );
    expect([...cards.matchAll(/class="art (art-v\d art-s\d) cat-ico"/g)].map((m) => m[1])).toEqual([
      'art-v1 art-s1',
      'art-v2 art-s2',
      'art-v3 art-s3',
      'art-v1 art-s4',
    ]);
    // The art and the turning colours are styled, with gradients rather than one flat colour
    const css = siteCss();
    expect(css).toMatch(/\.art\{[^}]*background:radial-gradient\([^}]*linear-gradient/);
    expect(css).toMatch(/\.art-v2\{--a1:var\(--pop2\)/);
    expect(css).not.toMatch(/\.pic-none::before/);
  });
});

describe('the connected look: icons and lines in place of numbers', () => {
  const base = spec();
  const design: Design = {
    palette: 'navy-cyan',
    hero: 'split',
    fonts: 'grotesk',
    motif: 'none',
    services: 'cards',
    about: 'left',
    process: 'timeline',
    faq: 'boxed',
    shape: 'soft',
  };
  const plain = (title: string) => ({ ...item, title });
  const list = ['Turning', 'Milling', 'Drilling', 'Grinding', 'Boring'].map(plain);
  const sections = [
    base.pages[0]!.sections[0]!,
    { type: 'services', heading: 'Services', intro: null, items: list, image_key: null, fact_ids: [] },
    { type: 'services', heading: 'More work', intro: null, items: list, image_key: null, fact_ids: [] },
    { type: 'products', heading: 'Products', intro: null, items: list, image_key: null, fact_ids: [] },
    { type: 'process', heading: 'How a job runs', items: list, fact_ids: [] },
    { type: 'differentiators', heading: 'Why us', items: list, fact_ids: [] },
    { type: 'industries', heading: 'Who we serve', labels: ['Pump makers', 'Valve makers'], fact_ids: [] },
    { type: 'technologies', heading: 'Machines', labels: ['Lathes', 'Presses'], fact_ids: [] },
    { type: 'faq', heading: 'Questions', items: list, fact_ids: [] },
    { type: 'catalog', heading: 'Parts', intro: null, items: list, fact_ids: [] },
  ] as WebsiteSpec['pages'][number]['sections'];
  const site = (over: Partial<WebsiteSpec> = {}) =>
    spec({ pages: [{ ...base.pages[0]!, sections }], ...over });

  it('numbers no section and no item on any website, in any layout', () => {
    // The stylesheet: no counters but the sample values of the live panels, and no numbered markers
    const css = siteCss().replace(LIVE_CSS, '');
    expect(css).not.toMatch(/counter(?:s|-reset|-increment|-set)?[(:]|decimal/);
    expect(css).not.toMatch(/content:\s*['"][^'"]*\d/);
    // The page: every list drops its markers, and none of its text is a number of ours
    for (const name of [
      'rows',
      'cards',
      'numbered',
      'tiles',
      'bento',
      'showcase',
      'steps',
      'points',
      'points-grid',
    ])
      expect(css, name).toMatch(new RegExp(`\\.${name}\\{[^}]*list-style:none`));
    const designs = [
      undefined,
      ...SERVICE_STYLES.flatMap((services, n) =>
        (['checks', 'grid'] as const).map((points) => ({
          ...design,
          services,
          points,
          process: PROCESS_STYLES[n % PROCESS_STYLES.length]!,
          hero: DESIGN_HEROES[n % DESIGN_HEROES.length]!,
        })),
      ),
    ];
    for (const d of designs) {
      const html = render(site(d ? { design: d } : {}));
      const text = html.replace(/<head>.*<\/head>/, '').replace(/<[^>]+>/g, ' ');
      expect(text, d?.services).not.toMatch(/\d/);
      expect(html).not.toMatch(/ style=/);
    }
  });

  it('marks headings with a hidden icon, so a heading still reads as its own text', () => {
    const html = render(site());
    expect(html.match(/<h2><span class="hm" aria-hidden="true">/g)).toHaveLength(sections.length - 1);
    expect(plainHeadings(html)).toContain('<h2>How a job runs</h2>');
  });

  it('draws a process as an ordered list of icon nodes joined by lines, in every process style', () => {
    for (const process of PROCESS_STYLES) {
      const html = render(site({ design: { ...design, process } }));
      const flow = /<ol class="steps cols-3">.*?<\/ol>/.exec(html)![0];
      expect(flow.match(/<span class="st-node" aria-hidden="true"><svg/g), process).toHaveLength(5);
      expect(flow.match(/<span class="st-flow" aria-hidden="true">/g), process).toHaveLength(5);
    }
  });

  it('gives websites of one trade different heading markers, and the same website always the same look', () => {
    for (const template_key of TEMPLATE_KEYS) {
      const theme = { ...base.theme, template_key };
      const heads = DESIGN_HEROES.map((hero) => polishOf(site({ theme, design: { ...design, hero } })).head);
      expect(new Set(heads).size, template_key).toBe(HEAD_STYLES.length);
      expect(polishOf(site({ theme }))).toEqual(polishOf(site({ theme })));
    }
    // Every finish is in use, and styled
    const plainWords = about('Mehta and Sons', 'Accounts and tax');
    const seen = TEMPLATE_KEYS.flatMap((template_key) =>
      FONT_PAIRS.map((fonts) =>
        polishOf({
          ...plainWords,
          business_name: `Mehta and Sons ${fonts} ${template_key}`,
          theme: { ...base.theme, template_key },
          design: { ...design, fonts },
        }),
      ),
    );
    expect(new Set(seen.map((p) => p.card)).size).toBe(CARD_STYLES.length);
    expect(new Set(seen.map((p) => p.labels)).size).toBe(LABEL_STYLES.length);
    for (const k of HEAD_STYLES) expect(POLISH_CSS).toContain(`.hd-${k} `);
    for (const k of CARD_STYLES) expect(POLISH_CSS).toContain(`.cd-${k} `);
    for (const k of FLOW_STYLES.slice(1)) expect(POLISH_CSS).toContain(`.fl-${k}{`);
  });

  /** A website whose own words describe the business, on the neutral template */
  const about = (business_name: string, summary: string) =>
    site({
      business_name,
      profile: { summary, area: null },
      theme: { template_key: 'general', palette: 'primary', hero_layout: 'split' },
      pages: [
        {
          ...base.pages[0]!,
          sections: [{ ...(sections[0] as object), headline: 'Welcome', subheadline: 'In Surat' } as never],
        },
      ],
    });

  it('reads the trade from what the business says, wholesale and machine shops included', () => {
    expect(tradeOf('Shree Balaji Traders. Wholesale grocery and snacks for shops')).toBe('wholesale');
    expect(tradeOf('Authorised distributor of soft drinks')).toBe('wholesale');
    expect(tradeOf('Stockist of electrical goods')).toBe('wholesale');
    expect(tradeOf('CNC and VMC job work for pump makers')).toBe('machining');
    expect(tradeOf('Steel fabrication and sheet metal')).toBe('industrial');
    expect(tradeOf('Jay Ambe Transport. Goods sent by truck')).toBe('transport');
    // A dairy that mentions wholesale once is still a dairy
    expect(tradeOf('Gokul Dairy. Milk, curd and ghee, retail and wholesale')).toBe('dairy');
    expect(tradeOf('Dental clinic with two doctors')).toBe('clinic');
    expect(tradeOf('Accounts and tax for small firms')).toBeNull();
  });

  it('gives each trade its own icon and movement, and an unknown one a neutral look', () => {
    const look = (name: string, summary: string) => {
      const { icon, flow } = lookOf(about(name, summary));
      return `${icon} ${flow}`;
    };
    expect(look('Balaji Traders', 'Wholesale grocery for shops')).toBe('warehouse crate');
    expect(look('Prime Works', 'CNC turning and VMC milling')).toBe('lathe cutter');
    expect(look('Jay Ambe Transport', 'Goods sent by truck')).toBe('truck road');
    expect(look('Gokul Dairy', 'Milk, curd and ghee')).toBe('droplet drop');
    expect(look('Suvarna', 'Gold and diamond jewellery')).toBe('gem thread');
    expect(look('Sanjivani', 'A dental clinic')).toBe('activity care');
    expect(look('Mehta and Sons', 'Accounts and tax')).toBe('sparkles beam');
  });

  it('picks icons from the words of an entry as its trade means them, and different ones for neighbours', () => {
    const plainSite = about('Mehta and Sons', 'Accounts and tax');
    const of = (s: WebsiteSpec, ...titles: string[]) =>
      iconsFor(
        titles.map((title) => ({ title })),
        s,
      );
    expect(of(plainSite, 'Book by phone', 'Pickup at your door', 'On the road')).toEqual([
      'calendar',
      'truck',
      'route',
    ]);
    expect(of(plainSite, 'Treatment plan', 'Treatment')).toEqual(['clipboard', 'activity']);
    expect(new Set(of(plainSite, 'Aaa', 'Bbb', 'Ccc', 'Ddd')).size).toBe(4);
    // The stages of a wholesale business and of a machine shop
    const wholesale = about('Balaji Traders', 'Wholesale grocery for shops');
    expect(
      of(wholesale, 'Sourced from suppliers', 'Stock in the godown', 'Your order', 'Packing', 'Delivery'),
    ).toEqual(['factory', 'warehouse', 'clipboard', 'package', 'truck']);
    const shop = about('Prime Works', 'CNC turning and VMC milling');
    expect(of(shop, 'Share the drawing', 'CNC turning', 'VMC milling', 'Drilling', 'Inspection')).toEqual([
      'clipboard',
      'lathe',
      'mill',
      'drill',
      'caliper',
    ]);
    // An icon of its own wins, unless it is a vague one and the trade can draw the title itself
    expect(iconsFor([{ title: 'Milk', icon: 'gem' }], plainSite)).toEqual(['gem']);
    expect(iconsFor([{ title: 'Lathe turning', icon: 'settings' }], shop)).toEqual(['lathe']);
    expect(iconsFor([{ title: 'Lathe turning', icon: 'settings' }], plainSite)).toEqual(['settings']);
  });

  it('lays a second list of the same kind out differently from the first', () => {
    const html = render(site({ design: { ...design, services: 'cards' } }));
    expect(html).toContain('<ul class="cards fit');
    expect(html).toContain('<ul class="rows">');
    expect(html).toContain('<ul class="tiles fit');
  });

  it('moves with transform and opacity only', () => {
    for (const [, body] of POLISH_CSS.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^{}]*\})+)\}/g))
      for (const [, rule] of body!.matchAll(/\{([^{}]*)\}/g))
        for (const property of rule!.split(';').filter(Boolean))
          expect(property).toMatch(/^(?:transform|opacity):/);
  });
});

describe('trade scenes', () => {
  const hero = {
    type: 'hero',
    eyebrow: null,
    headline: 'Welcome',
    subheadline: 'In Surat',
    image_key: 'hero_main',
    fact_ids: ['f1'],
  } as never;
  const steps = {
    type: 'process',
    heading: 'How it goes',
    items: [
      { title: 'First', description: 'We start.', fact_ids: ['f1'] },
      { title: 'Then', description: 'We finish.', fact_ids: ['f1'] },
    ],
    fact_ids: ['f1'],
  } as never;
  const ops = (kind: string) =>
    ({
      type: 'ops',
      kind,
      heading: 'How work moves',
      steps: ['Start', 'Work', 'Done'],
      fact_ids: ['f1'],
    }) as never;
  const about = (
    business_name: string,
    summary: string,
    template_key: WebsiteSpec['theme']['template_key'] = 'general',
    rest: WebsiteSpec['pages'][number]['sections'] = [],
  ) => {
    const s = spec();
    return {
      ...s,
      business_name,
      profile: { summary, area: null },
      theme: { ...s.theme, template_key },
      pages: [{ ...s.pages[0]!, sections: [hero, ...rest] }],
    } as WebsiteSpec;
  };
  const businesses: [SceneKey, WebsiteSpec][] = [
    ['machining', about('Prime Works', 'CNC turning and VMC milling job work')],
    ['wholesale', about('Balaji Traders', 'Wholesale grocery for kirana shops', 'retail')],
    ['transport', about('Jay Ambe Transport', 'Goods sent by truck')],
    ['dairy', about('Gokul Dairy', 'Milk, curd and ghee')],
    ['clinic', about('Sanjivani', 'A dental clinic for families')],
    ['shop', about('Umiya Gifts', 'A gift and toy shop', 'retail')],
    ['neutral', about('Mehta and Sons', 'Accounts and tax')],
  ];
  const scenes = (html: string) => [...html.matchAll(/<div class="scn scn-([a-z]+)/g)].map((m) => m[1]);
  /** The scene's own markup, up to the end of its drawing */
  const drawing = (html: string) => {
    const from = html.indexOf('<div class="scn ');
    let depth = 0;
    for (const m of html.slice(from).matchAll(/<(\/?)svg\b/g)) {
      depth += m[1] ? -1 : 1;
      if (!depth) return html.slice(from, from + m.index);
    }
    return '';
  };

  it('shows each trade its own scene, and the neutral one whenever the trade is not certain', () => {
    expect(businesses.map(([key]) => key).sort()).toEqual([...SCENE_KEYS].sort());
    for (const [key, s] of businesses) {
      expect(sceneOf(s), key).toBe(key);
      expect(scenes(render(s, { assetUrl: () => null })), key).toEqual([key]);
    }
    // Known trades without a scene of their own, and words that do not settle it
    for (const s of [
      about('Suvarna Jewellers', 'Gold and diamond jewellery from our showroom', 'retail'),
      about('Shiv Restaurant', 'Gujarati thali and sweets', 'hospitality'),
      about('Om Fabrication', 'Steel gates and sheet metal welding', 'manufacturing'),
      about('Green Farm', 'Seeds and plants', 'agriculture'),
      about('Codenest', 'Billing software for shops and stores', 'technology'),
      about('Vidya Classes', 'Coaching for students', 'education'),
    ])
      expect(sceneOf(s), s.business_name).toBe('neutral');
    // A template alone never decides: these say nothing about the trade it stands for
    for (const key of TEMPLATE_KEYS)
      expect(sceneOf(about('Patel and Co', 'Serving Surat', key)), key).toBe('neutral');
  });

  it('stands once on a page, where no photo is: the hero, else the panel of work, else the steps', () => {
    const s = about('Jay Ambe Transport', 'Goods sent by truck', 'general', [steps, ops('route')]);
    const noPhoto = render(s, { assetUrl: () => null });
    expect(scenes(noPhoto)).toHaveLength(1);
    expect(noPhoto.indexOf('class="scn ')).toBeLessThan(noPhoto.indexOf('How it goes</h2>'));
    expect(noPhoto).toContain('class="ops-route"');

    const photo = render(s, { assetUrl: (k: string) => `/img/${k}` });
    expect(scenes(photo)).toHaveLength(1);
    expect(photo).toContain('<div class="ops-with"><div class="scn scn-transport"');
    // It takes the place of the panel's small drawing, and stays inside the labelled illustration
    expect(photo).not.toContain('class="ops-route"');
    expect(photo).toContain('<span class="ops-tag">Illustration</span>');

    const band = render(about('Jay Ambe Transport', 'Goods sent by truck', 'general', [steps]), {
      assetUrl: (k: string) => `/img/${k}`,
    });
    expect(band).toMatch(/<div class="scn-band"><div class="scn scn-transport"/);
    expect(band).toContain('<span class="ops-tag">Illustration</span>');
    expect(
      scenes(render(about('A', 'Goods sent by truck'), { assetUrl: (k: string) => `/img/${k}` })),
    ).toEqual([]);
  });

  it('is a drawing without words, figures, links or scripts, hidden from screen readers and small', () => {
    for (const [key, s] of businesses) {
      const svg = drawing(render(s, { assetUrl: () => null }));
      expect(svg.length, key).toBeGreaterThan(2000);
      expect(svg.length, key).toBeLessThan(22_000);
      expect(svg, key).toMatch(/^<div class="scn [^>]*aria-hidden="true">/);
      expect(svg.replace(/<[^>]*>/g, '').trim(), key).toBe('');
      expect(svg, key).not.toMatch(/<(?:text|title|image|script|style|a|animate)\b|\sstyle=|href=/);
      const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, key).toBe(ids.length);
      for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids, key).toContain(id);
    }
  });

  it('stands still for reduced motion, and otherwise moves with transform and opacity only', () => {
    const still = SCENE_CSS.replace(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*?\n\}\n?/g, '');
    expect(still).not.toMatch(/animation|transition|@keyframes/);
    const frames = [...SCENE_CSS.matchAll(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})+)\}/g)];
    expect(frames.length).toBeGreaterThan(30);
    for (const [, , body] of frames)
      for (const [, rule] of body!.matchAll(/\{([^{}]*)\}/g))
        for (const property of rule!.split(';').filter(Boolean))
          expect(property).toMatch(/^(?:transform|opacity|animation-timing-function):/);
    // Every movement that is named exists
    const names = new Set(frames.map((m) => m[1]));
    for (const [, name] of SCENE_CSS.matchAll(/animation(?:-name)?:(sc-[\w-]+)/g))
      expect(names).toContain(name);
    expect(siteCss()).toContain(SCENE_CSS);
  });
});
