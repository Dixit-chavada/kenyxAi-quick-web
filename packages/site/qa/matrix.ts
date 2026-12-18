/**
 * The layout QA matrix: websites built to exercise every layout the renderer can produce. Each
 * services style gets its own case, and the other design choices (process, questions, about, points,
 * hero, fonts, shapes, palettes) rotate across the cases so every value appears. Within a case, every
 * list section comes with short and long text, few and many items, and with and without a picture.
 * Real websites saved as fixtures are added as they are. Used by layout.spec.ts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DESIGN_HEROES,
  FAQ_STYLES,
  FONT_PAIRS,
  MOCKUP_KINDS,
  OPS_KINDS,
  POINT_STYLES,
  PROCESS_STYLES,
  SERVICE_STYLES,
  SHAPES,
  STORY_STYLES,
  websiteSpecSchema,
  type Design,
  type IconKey,
  type SiteSection,
  type TemplateKey,
  type WebsiteSpec,
} from '@kenyx/shared';

export interface QaCase {
  /** File-name safe */
  name: string;
  spec: WebsiteSpec;
  /** Every photo missing (not made or failed): the page draws art in their place */
  noImages?: boolean;
}

const SHORT_DESC = 'Turned to your drawing, checked and packed.';
const LONG_DESC =
  'We turn, mill and finish each part to your drawing on our own machines, check every batch against the gauges you name, and pack the parts so they reach your line ready to fit, with the inspection sheet in the box for your records and your next order.';
const SHORT_TITLES = ['Turning', 'Milling', 'Drilling', 'Grinding', 'Threading', 'Boring'];
const LONG_TITLES = [
  'Precision CNC turning of shafts and bushes',
  'Vertical milling of housings and brackets',
  'Deep hole drilling for hydraulic blocks',
  'Cylindrical grinding to tight tolerances',
  'Thread rolling and cutting for fasteners',
  'Line boring of pump and gearbox bodies',
];
const ICONS: IconKey[] = ['settings', 'wrench', 'factory', 'layers', 'package', 'truck', 'zap', 'cpu'];
const SHORT_LABELS = ['CNC', 'VMC', 'Lathes', 'Gauges', 'Drills', 'Saws', 'Presses', 'Welding'];
const LONG_LABELS = [
  'Lathe shaft turning',
  'CNC batch parts',
  'Drilling and tapping',
  'Surface grinding of plates',
  'Gear hobbing and shaping',
  'Heat treatment through partners',
  'Sheet metal bending',
  'Powder coating',
];

type Text = 'short' | 'long' | 'mixed';
const pick = <T>(list: readonly T[], n: number): T => list[n % list.length]!;

function items(count: number, text: Text, icons: boolean) {
  return Array.from({ length: count }, (_, n) => {
    const long = text === 'long' || (text === 'mixed' && n % 2 === 0);
    return {
      title: `${pick(long ? LONG_TITLES : SHORT_TITLES, n)} ${n + 1}`,
      description: long ? LONG_DESC : SHORT_DESC,
      fact_ids: ['f1'],
      ...(icons ? { icon: pick(ICONS, n) } : {}),
    };
  });
}

const hero = (n: number, design: string): SiteSection => ({
  type: 'hero',
  eyebrow: n % 3 === 2 ? null : 'Machine shop in Rajkot',
  headline:
    n % 2
      ? `Precision machined shafts, bushes, flanges and housings for pumps, valves and motors (${design})`
      : n % 4 === 2
        ? // Once broken as "buf-falo" on phones by automatic hyphenation
          `Cow and buffalo milk for Rajkot families (${design})`
        : `Machined parts, ${design}`,
  subheadline:
    'Shrinathji Engineering turns, mills and grinds parts to drawing for pump, valve and motor makers in Rajkot.',
  image_key: n % 4 === 3 ? null : 'hero_main',
  fact_ids: [],
});

/** The list sections of one case; the design decides how they are drawn. */
function listSections(variant: number): SiteSection[] {
  const out: SiteSection[] = [];
  const counts = Array.from({ length: 12 }, (_, i) => i + 1);
  for (const pic of [true, false])
    for (const text of ['short', 'long'] as const)
      for (const n of counts)
        out.push({
          type: 'services',
          heading: `Services ${n} ${text}${pic ? ' with picture' : ''}`,
          intro:
            text === 'long'
              ? 'What we make for pump, valve and motor makers, from one part to a batch.'
              : null,
          items: items(n, text, (n + variant) % 3 !== 0),
          image_key: pic ? 'service_1' : null,
          fact_ids: [],
        });
  for (const n of [2, 3, 5, 8])
    for (const pic of [true, false])
      out.push({
        type: 'products',
        heading: `Products ${n}${pic ? ' with picture' : ''}`,
        intro: null,
        items: items(n, 'mixed', true),
        image_key: pic ? 'service_2' : null,
        fact_ids: [],
      });
  for (const n of [3, 5, 7])
    out.push({
      type: 'services',
      heading: `Services ${n} mixed`,
      intro: null,
      items: items(n, 'mixed', true),
      image_key: n === 5 ? 'service_1' : null,
      fact_ids: [],
    });
  return out;
}

function otherSections(variant: number, phone: boolean): SiteSection[] {
  const out: SiteSection[] = [];
  for (const n of [2, 3, 4, 5, 6, 8])
    for (const text of ['short', 'long'] as const) {
      out.push({
        type: 'process',
        heading: `Process ${n} ${text}`,
        items: items(n, text, false),
        fact_ids: [],
      });
      out.push({
        type: 'differentiators',
        heading: `Why us ${n} ${text}`,
        items: items(n, text, false),
        fact_ids: [],
      });
    }
  out.push({ type: 'differentiators', heading: 'Why us 1', items: items(1, 'long', false), fact_ids: [] });
  for (const n of [3, 7])
    out.push({
      type: 'faq',
      heading: `Questions ${n}`,
      items: items(n, n === 3 ? 'short' : 'long', false),
      fact_ids: [],
    });
  for (const pic of [true, false])
    for (const paragraphs of [1, 3])
      out.push({
        type: 'about',
        heading: `About ${paragraphs}${pic ? ' with picture' : ''}`,
        paragraphs: Array.from({ length: paragraphs }, () => LONG_DESC),
        image_key: pic ? 'about_1' : null,
        fact_ids: [],
      });
  for (const n of [1, 2, 3, 4, 5, 6, 8, 12, 16])
    for (const long of [false, true]) {
      const labels = Array.from(
        { length: n },
        (_, i) => `${pick(long ? LONG_LABELS : SHORT_LABELS, i)} ${i + 1}`,
      );
      out.push({
        type: n % 2 ? 'industries' : 'materials',
        heading: `Labels ${n}${long ? ' long' : ''}`,
        labels,
        fact_ids: [],
      });
    }
  for (const n of [1, 2, 3, 4, 6, 8, 12, 16])
    for (const long of [false, true])
      out.push({
        type: 'technologies',
        heading: `Technologies ${n}${long ? ' long' : ''}`,
        labels: Array.from({ length: n }, (_, i) => `${pick(long ? LONG_LABELS : SHORT_LABELS, i)} ${i + 1}`),
        fact_ids: [],
      });
  for (const n of [1, 3, 4, 8, 16])
    for (const pictures of [true, false])
      out.push({
        type: 'catalog',
        heading: `Catalog ${n}${pictures ? ' pictures' : ''}`,
        intro: n > 3 ? 'Parts we make often, by kind.' : null,
        items: Array.from({ length: n }, (_, i) => ({
          title: `${pick(LONG_TITLES, i)} ${i + 1}`,
          description: i % 2 ? SHORT_DESC : LONG_DESC,
          fact_ids: ['f1'],
          icon: pick(ICONS, i),
          ...(pictures ? { image_key: `product_${(i % 8) + 1}` } : {}),
          ...(n >= 4 ? { category: pick(['Shafts', 'Bushes', 'Flanges'], i) } : {}),
          ...(i % 3 === 0 ? { details: ['EN8 steel', '10 to 300 mm', 'Batch of 50'] } : {}),
          ...(i % 4 === 1 ? { suggested: true as const } : {}),
        })),
        fact_ids: [],
      });
  out.push({
    type: 'cta',
    heading: 'Send us your drawing today',
    text: 'Share the part drawing and the quantity, and we will tell you the price and the date.',
    fact_ids: [],
  });
  for (const n of [1, 2, 3, 5, 8])
    out.push({
      type: 'gallery',
      heading: `Gallery ${n}`,
      image_keys: Array.from({ length: n }, (_, i) => `product_${i + 1}`),
      fact_ids: [],
    });
  out.push({
    type: 'cta',
    heading: 'Need parts machined to drawing for a pump, valve or motor line this month?',
    text: 'Call or visit the workshop in Rajkot with your drawing; we will check it with you and quote the same day.',
    fact_ids: [],
  });
  out.push({
    type: 'ops',
    kind: pick(OPS_KINDS, variant),
    heading: 'How a job moves through the shop',
    steps: ['Drawing', 'Turning', 'Milling', 'Inspection', 'Dispatch'],
    fact_ids: [],
  });
  out.push({
    type: 'mockup',
    kind: pick(MOCKUP_KINDS, variant),
    heading: 'Sample order screen',
    rows: [
      ['Order 101', 'Shaft', '50 pcs'],
      ['Order 102', 'Bush', '200 pcs'],
    ],
    fact_ids: [],
    suggested: true,
  });
  if (phone)
    out.push({
      type: 'contact',
      heading: 'Call the workshop',
      text: 'Talk to us about your part.',
      fact_ids: [],
    });
  return out;
}

const PALETTES = ['navy-cyan', 'steel-amber', 'paper-ink', 'graphite-lime', 'sand-teal', 'white-red'];

/** One case per services style, the other choices rotating so every value appears at least once. */
function designFor(v: number): Design {
  return {
    palette: pick(PALETTES, v),
    hero: pick(DESIGN_HEROES, v),
    fonts: pick(FONT_PAIRS, v),
    motif: v % 2 ? 'none' : 'lathe',
    services: SERVICE_STYLES[v]!,
    about: v % 2 ? 'right' : 'left',
    process: pick(PROCESS_STYLES, v),
    faq: pick(FAQ_STYLES, v),
    shape: pick(SHAPES, v),
    story: pick(STORY_STYLES, v),
    points: pick(POINT_STYLES, v),
  };
}

const IMAGE_KEYS = [
  'hero_main',
  'service_1',
  'service_2',
  'about_1',
  ...Array.from({ length: 8 }, (_, i) => `product_${i + 1}`),
];

/** Splits sections into valid websites: at most 5 pages of at most 16 sections, home first. */
function sitesOf(
  name: string,
  sections: SiteSection[],
  design: Design | undefined,
  phone: boolean,
  v: number,
): QaCase[] {
  const out: QaCase[] = [];
  let rest = [...sections];
  let site = 0;
  while (rest.length) {
    const pages: WebsiteSpec['pages'] = [];
    for (let p = 0; p < 5 && rest.length; p++) {
      const take = p === 0 ? 15 : 16;
      const chunk = rest.slice(0, take);
      rest = rest.slice(take);
      pages.push({
        slug: p === 0 ? 'home' : `page-${p}`,
        nav_label: p === 0 ? 'Home' : `Page ${p}`,
        seo_title: `${name} ${site}`,
        seo_description: 'Layout QA',
        sections: p === 0 ? [hero(v + site, design?.hero ?? 'classic'), ...chunk] : chunk,
      });
    }
    const spec = websiteSpecSchema.parse({
      schema_version: 1,
      business_name: v % 2 ? 'Shrinathji Engineering & Steel Fabrication Works' : 'Shrinathji Engineering',
      theme: {
        template_key: 'manufacturing',
        palette: v % 2 ? 'alternate' : 'primary',
        hero_layout: 'split',
      },
      contact: { phone: phone ? '+919800000001' : null },
      images: Object.fromEntries(IMAGE_KEYS.map((k) => [k, { alt: `Picture ${k}` }])),
      ...(design ? { design } : {}),
      profile: {
        summary: 'Machined parts to drawing for pump, valve and motor makers.',
        area: v % 3 ? 'Metoda GIDC, Rajkot' : null,
      },
      pages,
    });
    out.push({ name: `${name}-${site}`, spec });
    site++;
  }
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));

/** Real websites saved as fixtures (phone numbers replaced), rendered as they are. */
export function fixtureCases(): QaCase[] {
  const dir = join(here, 'fixtures');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({
      name: `fixture-${f.replace(/\.json$/, '')}`,
      spec: websiteSpecSchema.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))),
    }));
}

export function matrixCases(): QaCase[] {
  const cases: QaCase[] = [];
  SERVICE_STYLES.forEach((style, v) => {
    const phone = v % 2 === 0;
    cases.push(
      ...sitesOf(`design-${style}`, [...listSections(v), ...otherSections(v, phone)], designFor(v), phone, v),
    );
  });
  // A website made before designs: the template's own list style and look
  cases.push(
    ...sitesOf(
      'classic',
      [...listSections(0).slice(0, 24), ...otherSections(0, true).slice(0, 16)],
      undefined,
      true,
      0,
    ),
  );
  return cases;
}

/** The palettes made for trades (drinks, food, dairy, jewellery, a steel works, events, schools). */
const TRADE_PALETTES = [
  'citrus-fizz',
  'berry-splash',
  'lime-aqua',
  'mango-tango',
  'night-fizz',
  'fresh-cream',
  'royal-gold',
  'ruby-noir',
  'safety-orange',
  'crayon',
  'marigold-fest',
];

/**
 * Websites whose photos all failed, one per trade palette, the services styles, heroes and other
 * layouts rotating so every one is drawn without photos: each picture becomes art (sections.tsx, Art).
 */
export function noPhotoCases(): QaCase[] {
  return TRADE_PALETTES.map((palette, v) => {
    const design = { ...designFor(v % SERVICE_STYLES.length), palette, hero: pick(DESIGN_HEROES, v) };
    const heading = (s: SiteSection) => ('heading' in s ? s.heading : '');
    const lists = listSections(v);
    const others = otherSections(v, v % 2 === 0);
    const sections = [
      // Featured catalog with categories and photos, a full one, every services style's list
      others.find((s) => s.type === 'catalog' && s.items.length === 4 && heading(s).includes('pictures'))!,
      lists.find((s) => heading(s) === 'Services 6 short with picture')!,
      others.find((s) => s.type === 'industries' && s.labels.length === 5)!,
      others.find((s) => s.type === 'about' && heading(s) === 'About 3 with picture')!,
      lists.find((s) => heading(s) === 'Products 5 with picture')!,
      others.find((s) => s.type === 'cta')!,
      others.find((s) => s.type === 'differentiators' && heading(s) === 'Why us 3 short')!,
      lists.find((s) => heading(s) === 'Services 4 long')!,
      others.find((s) => s.type === 'catalog' && s.items.length === 8 && heading(s).includes('pictures'))!,
      others.find((s) => s.type === 'faq')!,
      ...others.filter((s) => s.type === 'contact'),
    ];
    return sitesOf(`no-photo-${palette}`, sections, design, v % 2 === 0, v).map((c) => ({
      ...c,
      noImages: true,
    }));
  }).flat();
}

/** What each trade scene's business says about itself (scenes.tsx, sceneOf). */
const SCENE_WORDS: Record<string, readonly [name: string, summary: string, template: TemplateKey]> = {
  machining: ['Prime Works', 'CNC turning and VMC milling job work', 'manufacturing'],
  wholesale: ['Balaji Traders', 'Wholesale grocery for kirana shops', 'retail'],
  transport: ['Jay Ambe Transport', 'Goods sent by truck', 'automotive'],
  dairy: ['Gokul Dairy', 'Milk, curd and ghee', 'general'],
  clinic: ['Sanjivani', 'A dental clinic for families', 'healthcare'],
  shop: ['Umiya Gifts', 'A gift and toy shop', 'retail'],
  neutral: ['Mehta and Sons', 'Accounts and tax', 'professional'],
};

/**
 * Every trade scene in every place it can stand: behind a full-bleed hero with a long headline, in the
 * panel of how work moves, and above the steps. A page of its own for each, as a page shows one scene.
 */
export function sceneCases(): QaCase[] {
  return Object.entries(SCENE_WORDS).map(([name, [business_name, summary, template_key]], v) => {
    const f = { fact_ids: [] };
    const page = (slug: string, sections: SiteSection[]) => ({
      slug,
      nav_label: slug,
      seo_title: slug,
      seo_description: 'Layout QA',
      sections,
    });
    const full = (headline: string): SiteSection => ({
      type: 'hero',
      eyebrow: 'Serving the families and businesses of Rajkot district',
      headline,
      subheadline:
        'We answer every call ourselves, explain the work before it starts and keep to what we agreed, for new customers and for those who have come to us for years.',
      image_key: 'hero_main',
      ...f,
    });
    const spec = websiteSpecSchema.parse({
      schema_version: 1,
      business_name,
      theme: { template_key, palette: 'primary', hero_layout: 'full' },
      contact: { phone: '+919800000001' },
      images: { hero_main: { alt: 'Hero' } },
      design: { ...designFor(v % SERVICE_STYLES.length), hero: 'full', fonts: pick(FONT_PAIRS, v) },
      profile: { summary, area: 'Rajkot' },
      pages: [
        page('home', [
          full(
            'Dependable craftsmanship, straightforward communication and neighbourhood responsibility for everyone',
          ),
        ]),
        page('work', [
          {
            type: 'ops',
            kind: pick(OPS_KINDS, v),
            heading: 'How work moves',
            steps: ['Start', 'Work', 'Check', 'Done'],
            ...f,
          },
        ]),
        page('steps', [{ type: 'process', heading: 'Step by step', items: items(4, 'short', false), ...f }]),
      ],
    });
    return { name: `scene-${name}`, spec, noImages: true };
  });
}

export const allCases = (): QaCase[] => [
  ...matrixCases(),
  ...noPhotoCases(),
  ...sceneCases(),
  ...fixtureCases(),
];
