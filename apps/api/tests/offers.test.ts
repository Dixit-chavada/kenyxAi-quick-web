import {
  isProductGroup,
  sameProduct,
  uniqueProducts,
  websiteSpecSchema,
  type WebsiteSpec,
} from '@kenyx/shared';
import { goodsIn } from '@kenyx/site';
import { describe, expect, it } from 'vitest';
import {
  missingPhotos,
  productPictures,
  suggestionProblems,
  type CheckContext,
} from '../src/pipeline/checks.ts';
import { completeOffers } from '../src/pipeline/complete-offers.ts';
import { isFillerHeading, offerProblems, offerRule, saysOnly } from '../src/pipeline/offers.ts';
import type { Fact } from '../src/pipeline/prompts.ts';
import { TRADES } from '../src/pipeline/trade-products.ts';

const ctxOf = (facts: [string, string][], extra: Partial<CheckContext> = {}): CheckContext => ({
  businessName: 'Amba Stores',
  facts: facts.map(([field, value], i): Fact => ({ id: `f${i + 1}`, field, value })),
  foreignNames: [],
  ...extra,
});
const item = (title: string, extra: object = {}) => ({
  title,
  description: `${title} are sold loose. They are used at home.`,
  fact_ids: ['f1'],
  ...extra,
});
const typical = (title: string) => item(title, { suggested: true });
const site = (list: object | null, home: object[] = []): WebsiteSpec =>
  websiteSpecSchema.parse({
    schema_version: 1,
    business_name: 'Amba Stores',
    theme: { template_key: 'retail', palette: 'primary', hero_layout: 'split' },
    contact: { phone: null },
    images: {},
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: 'Amba Stores',
        seo_description: 'Amba Stores',
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            headline: 'Hardware',
            subheadline: 'Hardware',
            image_key: null,
            fact_ids: [],
          },
          ...home,
        ],
      },
      ...(list
        ? [
            {
              slug: 'products',
              nav_label: 'Products',
              seo_title: 'Products',
              seo_description: 'Products',
              sections: [list],
            },
          ]
        : []),
    ],
  });
const catalog = (items: object[], extra: object = {}) => ({
  type: 'catalog',
  heading: 'Fasteners and tools',
  intro: null,
  items,
  fact_ids: ['f1'],
  ...extra,
});
const listed = (spec: WebsiteSpec) =>
  spec.pages.flatMap((p) => p.sections).flatMap((s) => (s.type === 'catalog' && !s.more ? s.items : []));
const hardware: [string, string][] = [
  ['products_services', 'Bolts'],
  ['industry', 'Hardware shop'],
];

describe('the list of typical offerings', () => {
  it('holds only text a website may show without the owner having said it', () => {
    const ctx = ctxOf([['industry', 'Shop']], { businessName: 'Amba' });
    const bad = TRADES.flatMap((t) =>
      t.offers.flatMap((o) =>
        [o.title, o.category, o.description].flatMap((text) =>
          suggestionProblems(text, ctx).map((p) => `${t.key} / ${o.title}: ${p}`),
        ),
      ),
    );
    expect(bad).toEqual([]);
    for (const t of TRADES)
      for (const o of t.offers) {
        expect(o.description, o.title).not.toMatch(/\b(?:our|ours|we)\b/i);
        expect(o.category.length).toBeLessThanOrEqual(40);
      }
  });

  it('has enough different products for every trade, with drawings for nearly all of them', () => {
    for (const t of TRADES) {
      if (t.kind === 'services') {
        expect(t.offers.length, t.key).toBeGreaterThanOrEqual(6);
        continue;
      }
      expect(t.offers.length, t.key).toBeGreaterThanOrEqual(12);
      expect(uniqueProducts(t.offers), t.key).toHaveLength(t.offers.length);
      for (const o of t.offers) {
        expect(isProductGroup(o.title), o.title).toBe(false);
      }
      // The few without one show the neutral box
      expect(t.offers.filter((o) => !goodsIn(o.title)).length, t.key).toBeLessThanOrEqual(4);
    }
  });
});

describe('what a business must list', () => {
  const rule = (facts: [string, string][], extra: Partial<CheckContext> = {}) => {
    const r = offerRule(ctxOf(facts, extra));
    return r && `${r.kind}:${r.trade?.key ?? '-'}${r.onlyNamed ? ':only' : ''}`;
  };
  it('tells shops and makers from service firms', () => {
    expect(rule(hardware)).toBe('goods:hardware');
    expect(rule([['description', 'Wholesale grocery supplier to kirana shops']])).toBe('goods:grocery');
    expect(rule([['description', 'Makes CNC turned parts for pump makers']])).toBe('goods:machining');
    expect(rule([['industry', 'Dairy']])).toBe('goods:dairy');
    expect(rule([['description', 'we make gears and shafts']])).toBe('goods:machining');
    expect(rule([['description', 'Sells cotton sarees and dress materials']])).toBe('goods:clothing');
    expect(rule([['description', 'Family clinic for children and adults']])).toBe('services:clinic');
    expect(rule([['description', 'Mobile phone repair shop']])).toBe('services:repair');
    expect(rule([['description', 'Goods transport and logistics company']])).toBe('services:transport');
    expect(rule([['description', 'Car service garage']])).toBe('services:garage');
    expect(rule([['description', 'Accounting and tax consultants']])).toBeNull();
    expect(rule([['description', 'A marketplace app']], { idea: true })).toBeNull();
  });
  it('hears an owner who sells only certain things', () => {
    for (const only of [
      'We sell only bolts and nuts',
      'Only sells bolts',
      'Bolts, nothing else',
      'Ame fakt bolt vechiye chhiye',
      'અમે ફક્ત બોલ્ટ વેચીએ છીએ',
      'हम सिर्फ बोल्ट बेचते हैं',
    ])
      expect(saysOnly([only]), only).toBe(true);
    for (const not of [
      'Sells bolts',
      'We sell only wholesale',
      'Sells only in Rajkot',
      'We supply only to factories',
      'The only hardware shop in the village',
      'અમે ફક્ત હોલસેલ વેચીએ છીએ',
    ])
      expect(saysOnly([not]), not).toBe(false);
    expect(rule(hardware, { quotes: ['We sell only bolts'] })).toBe('goods:hardware:only');
  });
});

describe('the check the AI gets one repair for', () => {
  const pages = (items: object[], text = 'Tell us the size.') => [
    { slug: 'home', sections: [{ type: 'cta', heading: 'Ask about a size', text }] },
    { slug: 'products', sections: [catalog(items)] },
  ];
  it('asks for ten products, names the place and what is missing', () => {
    const [problem, ...rest] = offerProblems(pages([item('Bolts'), item('Nut bolts')]), ctxOf(hardware));
    expect(rest).toEqual([]);
    expect(problem).toMatch(/^products \/ catalog: only 1 different products; list ten to twelve/);
    expect(problem).toContain('Hammers');
  });
  it('is satisfied by ten, and by an owner who sells only one thing', () => {
    const ten = TRADES[0]!.offers.slice(0, 10).map((o) => typical(o.title));
    expect(offerProblems(pages(ten), ctxOf(hardware))).toEqual([]);
    expect(
      offerProblems(pages([item('Bolts')]), ctxOf(hardware, { quotes: ['We sell only bolts'] })),
    ).toEqual([]);
  });
  it('finds text that sends visitors to a page the website does not have', () => {
    const one = [pages([], 'Browse every category on our products page.')[0]!];
    expect(offerProblems(one, ctxOf([['description', 'Tax consultants']]))).toEqual([
      'home / cta: the text sends visitors to a "products page", which this website does not have',
    ]);
  });
  it('asks a clinic for services, never for goods', () => {
    const services = [{ slug: 'home', sections: [{ type: 'services', items: [item('Fever care')] }] }];
    const [problem] = offerProblems(services, ctxOf([['industry', 'Clinic']]));
    expect(problem).toMatch(/^home \/ services: only 1 services; describe at least 6/);
  });
});

describe('completing the offerings in code', () => {
  it('fills a shop that named one product up to ten, its own first, the rest marked as suggested', () => {
    const { spec, added } = completeOffers(
      site(catalog([item('Bolts'), typical('Nut bolts'), typical('Washers')])),
      ctxOf(hardware),
    );
    const items = listed(spec);
    expect(items).toHaveLength(10);
    expect(items[0]).toMatchObject({ title: 'Bolts' });
    expect(items[0]!.suggested).toBeUndefined();
    expect(items.slice(1).every((i) => i.suggested)).toBe(true);
    expect(uniqueProducts(items)).toHaveLength(10);
    expect(items.map((i) => i.title)).not.toContain('Nut bolts');
    expect(added).toHaveLength(8);
    // The home page shows a full featured row, not one lonely card
    const row = spec.pages[0]!.sections.find((s) => s.type === 'catalog');
    expect(row?.type === 'catalog' && row.more).toBe('products');
    expect(row?.type === 'catalog' && row.items.length).toBe(4);
  });

  it('keeps five named products and adds five typical ones', () => {
    const own = ['Bolts', 'Hammers', 'Door locks', 'Water taps', 'Paint brushes'];
    const { spec } = completeOffers(site(catalog(own.map((t) => item(t)))), ctxOf(hardware));
    const items = listed(spec);
    expect(items.slice(0, 5).map((i) => i.title)).toEqual(own);
    expect(items).toHaveLength(10);
    expect(items.filter((i) => i.suggested)).toHaveLength(5);
  });

  it('keeps all fifteen named products and adds none', () => {
    const own = TRADES.find((t) => t.key === 'grocery')!.offers.map((o) => o.title);
    expect(own).toHaveLength(15);
    const { spec, added } = completeOffers(
      site(catalog([...own.map((t) => item(t)), typical('Jaggery')])),
      ctxOf([['industry', 'Wholesale grocery']]),
    );
    expect(listed(spec).map((i) => i.title)).toEqual(own);
    expect(added).toEqual([]);
  });

  it('lists a product the owner named that the copy forgot', () => {
    const { spec } = completeOffers(
      site(catalog([item('Bolts')])),
      ctxOf([
        ['products_services', 'Bolts, door hinges and cement'],
        ['industry', 'Hardware shop'],
      ]),
    );
    const own = listed(spec).filter((i) => !i.suggested);
    expect(own.map((i) => i.title)).toEqual(['Bolts', 'Door hinges', 'Cement']);
    expect(own[2]!.description).toBe('Cement from Amba Stores.');
  });

  it('never pads an owner who sells only certain things', () => {
    const { spec, added } = completeOffers(
      site(catalog([item('Bolts'), item('Nuts'), typical('Hammers')])),
      ctxOf(
        [
          ['products_services', 'Bolts and nuts'],
          ['industry', 'Hardware shop'],
        ],
        {
          quotes: ['We sell only bolts and nuts'],
        },
      ),
    );
    expect(listed(spec).map((i) => i.title)).toEqual(['Bolts', 'Nuts']);
    expect(added).toEqual([]);
  });

  it('names real categories instead of a filler heading', () => {
    expect(isFillerHeading('Everyday goods from each hardware range')).toBe(true);
    expect(isFillerHeading('Fasteners, hand tools and plumbing')).toBe(false);
    const { spec } = completeOffers(
      site(
        catalog([item('Bolts', { category: 'Fasteners' })], {
          heading: 'Everyday goods from each hardware range',
        }),
      ),
      ctxOf(hardware),
    );
    const list = spec.pages[1]!.sections[0]!;
    expect(list.type === 'catalog' && list.heading).toBe('Fasteners, hand tools and door fittings');
  });

  it('gives a shop whose website lists no goods a catalog, and tells the operator when its trade is unknown', () => {
    const { spec } = completeOffers(site(null), ctxOf(hardware));
    expect(listed(spec)).toHaveLength(10);
    const unknown = completeOffers(
      site(catalog([item('Kites'), item('Thread')])),
      ctxOf([['description', 'Sells kites']]),
    );
    expect(listed(unknown.spec)).toHaveLength(2);
    expect(unknown.warnings[0]).toMatch(/lists 2 products\. Ask the owner/);
  });

  it('completes the services of a clinic, never with goods', () => {
    const services = {
      type: 'services',
      heading: 'Care for the family',
      intro: null,
      image_key: null,
      fact_ids: ['f1'],
      items: [item('General consultation')],
    };
    const { spec } = completeOffers(site(null, [services]), ctxOf([['industry', 'Clinic']]));
    const s = spec.pages[0]!.sections[1]!;
    expect(s.type === 'services' && s.items.length).toBe(6);
    expect(listed(spec)).toEqual([]);
  });

  it('leaves a business alone when its facts do not tell what it offers', () => {
    const before = site(catalog([item('Audit files')]));
    expect(completeOffers(before, ctxOf([['description', 'Tax consultants']])).spec).toBe(before);
  });
});

describe('photos for every product', () => {
  const twelve = catalog(TRADES[0]!.offers.slice(0, 12).map((o) => item(o.title)));
  const builder = {
    ...site(twelve),
    theme: { template_key: 'construction', palette: 'primary', hero_layout: 'split' },
  } as WebsiteSpec;
  it('makes one for each of twelve products, also when a shop has the look of a service trade', () => {
    const options = { max: 16, idea: false, taken: [] };
    expect(productPictures(site(twelve), options).pictures).toHaveLength(12);
    expect(productPictures(builder, options).pictures).toHaveLength(0);
    expect(productPictures(builder, { ...options, goods: true }).pictures).toHaveLength(12);
  });
  it('finds the products an older website left without one and keeps the photos it has', () => {
    const old = productPictures(site(twelve), { max: 8, idea: false, taken: [] }).spec;
    const taken = Object.keys(old.images);
    const { pictures, spec } = missingPhotos(old, { max: 16, idea: false, taken });
    expect(pictures).toHaveLength(4);
    expect(pictures.some((p) => taken.includes(p.asset_key))).toBe(false);
    expect(listed(spec).slice(0, 8)).toEqual(listed(old).slice(0, 8));
    expect(missingPhotos(spec, { max: 16, idea: false, taken: [] }).pictures).toEqual([]);
    expect(missingPhotos(old, { max: 8, idea: false, taken }).pictures).toEqual([]);
  });
});

it('knows when two names are the same product', () => {
  expect(sameProduct('Bolts', 'Nut bolts')).toBe(true);
  expect(sameProduct('Measuring tapes', 'Tape measure')).toBe(true);
  expect(sameProduct('Dahi', 'Curd')).toBe(true);
  expect(sameProduct('Blood pressure checks', 'Blood pressure check-ups')).toBe(true);
  expect(sameProduct('Cow milk', 'Milk cake')).toBe(false);
  expect(sameProduct('PVC pipes', 'PVC hose pipes')).toBe(false);
});
