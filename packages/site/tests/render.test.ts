import {
  HERO_LAYOUTS,
  MOCKUP_KINDS,
  OPS_KINDS,
  TEMPLATE_KEYS,
  websiteSpecSchema,
  type Design,
  type MockupKind,
  type WebsiteSpec,
} from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import { bentoCells, bentoSpans, columnsFor } from '../src/layout.ts';
import { isDark } from '../src/templates.ts';
import { LIVE_CSS } from '../src/live.tsx';
import { MOCKUP_CSS } from '../src/mockups.tsx';
import { OPS_CSS } from '../src/ops.tsx';
import {
  chooseDesign,
  PALETTE_COLORS,
  renderSitePage,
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
    expect(html).toMatch(/<span class="cat-ico"><svg[^>]*aria-hidden="true"/);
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
    expect(html).toContain('class="sec cta-band"');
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
