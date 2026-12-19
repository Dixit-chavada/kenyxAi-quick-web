import { isProductGroup, type WebsiteDraft, type WebsiteDto, type WebsiteSpec } from '@kenyx/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSpec,
  CATALOG_MAX,
  checkDraft,
  MAX_SUGGESTED_PRODUCTS,
  OWNER_PRODUCTS_ENOUGH,
  productPictures,
  type CheckContext,
} from '../src/pipeline/checks.ts';
import { CONTENT_SYSTEM, productImagePrompt } from '../src/pipeline/prompts.ts';
import { Client, fakeDraft, fakePlan, harness, OWNER_1, type Harness } from './helpers.ts';

type Section = WebsiteDraft['pages'][number]['sections'][number];
type CatalogItem = Extract<
  WebsiteSpec['pages'][number]['sections'][number],
  { type: 'catalog' }
>['items'][number];

// An owner who said only "milk and milk products"
const facts: CheckContext['facts'] = [
  { id: 'f1', field: 'products_services', value: 'Milk' },
  { id: 'f2', field: 'products_services', value: 'Milk products' },
  { id: 'f3', field: 'locations', value: 'Lunawada' },
];
const ctx: CheckContext = { businessName: 'Shree Dairy', facts, foreignNames: [] };
const hero: Section = {
  type: 'hero',
  eyebrow: null,
  headline: 'Milk and milk products in Lunawada',
  subheadline: 'Milk for homes in Lunawada.',
  image_key: 'hero_main',
  fact_ids: ['f1'],
};
const own = (title: string, fact: string) => ({
  title,
  description: `${title} for homes in Lunawada.`,
  fact_ids: [fact],
  category: 'Milk',
});
const typical = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  description: `${title} is a dairy product used in everyday Indian cooking.`,
  fact_ids: ['f2'],
  suggested: true,
  category: 'Milk products',
  ...extra,
});
// Typical products of a Gujarat dairy, milk sweets included
const TYPICAL = [
  'Ghee',
  'Dahi',
  'Butter',
  'Chaas',
  'Lassi',
  'Shrikhand',
  'Basundi',
  'Peda',
  'Rabdi',
  'Kalakand',
];
const catalog = (items: unknown[], heading = 'Milk and milk products'): Section =>
  ({ type: 'catalog', heading, intro: null, image_key: null, items, fact_ids: ['f1'] }) as Section;
const draft = (...sections: Section[]): WebsiteDraft => ({
  pages: [
    {
      slug: 'home',
      nav_label: 'Home',
      seo_title: 'Shree Dairy',
      seo_description: 'Milk and milk products in Lunawada',
      sections: [hero, ...sections],
    },
  ],
});
const catalogOf = (spec: WebsiteSpec, page = 0) =>
  spec.pages[page]!.sections.find((s) => s.type === 'catalog') as { items: CatalogItem[] } | undefined;
const build = (d: WebsiteDraft) => buildSpec(d, fakePlan(), ctx, { phone: null });

describe('typical products added when the owner names few', () => {
  it('asks for real products in tidy categories, the owner’s first, never a group as a product', () => {
    expect(CONTENT_SYSTEM).toMatch(/is not a product: never make it an item of its own/);
    expect(CONTENT_SYSTEM).toMatch(/ten to twelve different products in all; never fewer than ten/);
    expect(CONTENT_SYSTEM).toMatch(/shrikhand, basundi, peda/);
    expect(CONTENT_SYSTEM).toMatch(/The owner's own products come first/);
    expect(CONTENT_SYSTEM).toMatch(/ten or more products, add none/);
    expect(CONTENT_SYSTEM).toMatch(/"details" list is always empty/);
  });

  it('turns "milk and milk products" into Milk first, then typical dairy products and sweets, flagged', () => {
    // The AI put a suggestion first, gave it a pack size and made the group a card: all corrected in code.
    const items = [
      typical('Paneer', { details: ['200 g packs'] }),
      own('Milk', 'f1'),
      own('Milk products', 'f2'),
      ...TYPICAL.map((t) => typical(t)),
      typical('Milk cake'),
    ];
    const { spec, removed } = build(draft(catalog(items)));
    const list = catalogOf(spec)!.items;
    expect(list).toHaveLength(CATALOG_MAX);
    expect(list.map((i) => i.title)).toEqual(['Milk', 'Paneer', ...TYPICAL]);
    expect(list[0]!.suggested).toBeUndefined();
    expect(list.slice(1).every((i) => i.suggested === true)).toBe(true);
    // "Milk products" is a group: never a card, but the category of the products in it
    expect(list.some((i) => /milk products/i.test(i.title))).toBe(false);
    expect(list[1]!.category).toBe('Milk products');
    expect(removed.join()).toMatch(/Removed “Milk products” as a product: it names a group/);
    // No pack size, price or stock on a product the owner never named
    expect(list.find((i) => i.title === 'Paneer')!.details).toBeUndefined();
    expect(removed.join()).toMatch(
      /Removed suggested item “Milk cake” \(the list already has enough products\)/,
    );
  });

  it('knows a group of products from a product', () => {
    for (const group of [
      'Milk products',
      'Dairy items',
      'Electrical items',
      'Electrical goods',
      'All types of jewellery',
      'All kinds of sweets',
      'Various sweets',
      'Different types of spare parts',
      'Bakery items.',
      'Sweets',
      'Spare parts',
      'Jewellery',
    ])
      expect(isProductGroup(group), group).toBe(true);
    for (const product of [
      'Milk',
      'Paneer',
      'Kaju katli',
      'Brake pads',
      'Gold rings',
      'All purpose flour',
      'Lassi',
    ])
      expect(isProductGroup(product), product).toBe(false);
  });

  it('asks the writer to list the real products instead of a group, and drops a group card', () => {
    const d = draft(catalog([own('Milk', 'f1'), own('Milk products', 'f2')]));
    expect(checkDraft(d, ctx).join()).toMatch(
      /"Milk products" names a group of products, not a product; use it as the category/,
    );
    const products = draft({
      type: 'products',
      heading: 'Milk and more',
      intro: null,
      image_key: null,
      fact_ids: ['f1'],
      items: [own('Milk', 'f1'), own('Dairy items', 'f2'), own('Curd', 'f1')],
    } as Section);
    const { spec } = build(products);
    const list = (spec.pages[0]!.sections.find((s) => s.type === 'products') as { items: CatalogItem[] })
      .items;
    expect(list.map((i) => i.title)).toEqual(['Milk', 'Curd']);
  });

  it('adds nothing to an owner who named ten or more products', () => {
    const many = Array.from(
      { length: OWNER_PRODUCTS_ENOUGH },
      (_, n) => `Product ${String.fromCharCode(65 + n)}`,
    );
    const items = [...many.map((t) => own(t, 'f1')), typical('Paneer'), typical('Ghee')];
    const { spec, removed } = build(draft(catalog(items)));
    const list = catalogOf(spec)!.items;
    expect(list).toHaveLength(OWNER_PRODUCTS_ENOUGH);
    expect(list.some((i) => i.suggested)).toBe(false);
    expect(removed.join()).toMatch(/“Paneer” \(the list already has enough products\)/);
  });

  it('never keeps a price, stock or "our" on a suggested product, and the checker asks to fix them', () => {
    const items = [
      own('Milk', 'f1'),
      typical('Paneer', { description: 'Fresh paneer for Rs 80.' }),
      typical('Ghee', { description: 'Ghee, in stock now.' }),
      typical('Butter', { description: 'Our white butter, churned every morning.' }),
      typical('Dahi', { details: ['500 g cups'] }),
      typical('Chaas'),
    ];
    const d = draft(catalog(items));
    const { spec } = build(d);
    expect(catalogOf(spec)!.items.map((i) => i.title)).toEqual(['Milk', 'Dahi', 'Chaas']);
    const problems = checkDraft(d, ctx).join('\n');
    expect(problems).toMatch(/"Paneer": a suggested item mentions a price/);
    expect(problems).toMatch(/"Ghee": AI-written text claims stock/);
    expect(problems).toMatch(/"Butter": a suggested product says what it is and what it is used for/);
    expect(problems).toMatch(/"Dahi": a suggested product has no details/);
  });

  it('counts a suggestion shown again in a featured row once, within the products budget', () => {
    const titles = TYPICAL.slice(0, 9);
    const full = catalog([own('Milk', 'f1'), own('Curd', 'f2'), ...titles.map((t) => typical(t))]);
    const featured = catalog(
      [own('Milk', 'f1'), ...titles.slice(0, 3).map((t) => typical(t))],
      'Milk, dahi and ghee',
    );
    const d: WebsiteDraft = {
      pages: [
        { ...draft(featured).pages[0]! },
        {
          slug: 'products',
          nav_label: 'Products',
          seo_title: 'Products',
          seo_description: 'Products',
          sections: [full],
        },
      ],
    };
    expect(checkDraft(d, ctx).join()).not.toMatch(/at most/);
    const { spec } = build(d);
    expect(catalogOf(spec, 1)!.items.filter((i) => i.suggested)).toHaveLength(titles.length);
    expect(catalogOf(spec, 0)!.items.filter((i) => i.suggested)).toHaveLength(3);
    // More different suggested products than the budget are reported
    const over = draft(catalog([...TYPICAL, 'Paneer', 'Mawa'].map((t) => typical(t))));
    expect(checkDraft(over, ctx).join()).toMatch(
      new RegExp(`12 suggested products; at most ${MAX_SUGGESTED_PRODUCTS}`),
    );
  });
});

describe('product pictures', () => {
  const dairy = () => {
    const { spec } = build(
      draft(catalog([own('Milk', 'f1'), ...TYPICAL.slice(0, 8).map((t) => typical(t))])),
    );
    return { ...spec, theme: { ...spec.theme, template_key: 'agriculture' as const } };
  };

  it('gives each product a picture in one style, up to the cap, sharing one per product', () => {
    const spec = dairy();
    const { spec: out, pictures } = productPictures(spec, { max: 8, idea: false, taken: ['product_1'] });
    expect(pictures).toHaveLength(8);
    // A plan image already called product_1 is never overwritten
    expect(pictures.map((p) => p.asset_key)).not.toContain('product_1');
    const list = catalogOf(out)!.items;
    expect(list.slice(0, 8).every((i) => i.image_key?.startsWith('product_'))).toBe(true);
    // The ninth product keeps what it had: the cap is never passed
    expect(list[8]!.image_key).toBeUndefined();
    expect(out.images[pictures[0]!.asset_key]).toEqual({ alt: 'Illustrative photo of Milk' });
    // The same product in another catalog shares the picture
    const twice = { ...spec, pages: [spec.pages[0]!, { ...spec.pages[0]!, slug: 'products' }] };
    const shared = productPictures(twice, { max: 8, idea: false, taken: [] });
    expect(shared.pictures).toHaveLength(8);
    expect(catalogOf(shared.spec, 1)!.items[0]!.image_key).toBe(
      catalogOf(shared.spec, 0)!.items[0]!.image_key,
    );
    // The input is not changed
    expect(catalogOf(spec)!.items[0]!.image_key).toBeUndefined();
  });

  it('makes none for services firms, product ideas or a cap of 0', () => {
    const spec = dairy();
    const beauty = { ...spec, theme: { ...spec.theme, template_key: 'beauty' as const } };
    expect(productPictures(beauty, { max: 8, idea: false, taken: [] }).pictures).toEqual([]);
    expect(productPictures(spec, { max: 8, idea: true, taken: [] }).pictures).toEqual([]);
    expect(productPictures(spec, { max: 0, idea: false, taken: [] }).pictures).toEqual([]);
  });

  it('asks for a plain product photograph with no text, brand or people', () => {
    const prompt = productImagePrompt({
      title: 'Paneer',
      category: 'Milk products',
      description: 'Paneer is a fresh cheese. It is used in curries.',
    });
    expect(prompt).toMatch(/^A realistic product photograph of Paneer \(Milk products\)/);
    expect(prompt).toContain('Paneer is a fresh cheese.');
    expect(prompt).not.toContain('used in curries');
    expect(prompt).toMatch(/same setting and light/);
    expect(prompt).toMatch(/No text, letters, numbers, labels, logos, brand names, price tags/);
    expect(prompt).toMatch(/No people/);
  });
});

describe('product pictures in a generated website', () => {
  let h: Harness | undefined;
  afterEach(() => h?.close());

  const withCatalog = (task: string, user: string) => {
    if (task !== 'website_content') return undefined;
    const d = fakeDraft(user);
    const sections = d.pages[0]!.sections;
    const anchor = (sections[1] as { items: { fact_ids: string[] }[] }).items[0]!.fact_ids;
    const items = [
      { title: 'Flanges', description: 'Flanges turned to drawing.', fact_ids: anchor },
      { title: 'Shafts', description: 'Shafts turned to drawing.', fact_ids: anchor },
      ...['Bushes', 'Couplings', 'Pulleys', 'Spacers'].map((t) => ({
        title: t,
        description: `${t} are machined parts used in pumps and motors.`,
        fact_ids: anchor,
        suggested: true,
      })),
    ];
    sections.splice(3, 0, {
      type: 'catalog',
      heading: 'Parts we turn and mill',
      intro: null,
      image_key: null,
      items,
      fact_ids: anchor,
    } as Section);
    return d;
  };

  it('makes one photo per product after the copy, and a failed one leaves its card an icon', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = withCatalog;
    h.image.fail = (prompt) => (prompt.includes('photograph of Pulleys') ? new Error('refused') : null);
    const { results } = await admin.meeting(OWNER_1);
    const id = results.cards[0].website.id;
    const site = (await admin.ok('GET', `/api/websites/${id}`)) as WebsiteDto;
    expect(site.status).toBe('AWAITING_REVIEW');
    const product = h.image.prompts.filter((p) => p.startsWith('A realistic product photograph'));
    // The six of the copy, and four typical ones that complete the list
    expect(product).toHaveLength(10);
    expect(site.assets.filter((a) => a.key.startsWith('product_'))).toHaveLength(10);
    expect(site.warnings.join()).toMatch(/Image “product_\d+” uses a neutral design placeholder/);
    // The AI's products are listed for the reviewer
    expect(site.suggested.map((s) => s.title)).toEqual(
      expect.arrayContaining(['Bushes', 'Couplings', 'Pulleys', 'Spacers']),
    );
    const html = (await admin.raw('GET', `/api/websites/${id}/preview`)).body;
    expect(html.match(/class="pic cat-pic"/g)).toHaveLength(9);
    expect(html).toMatch(/ cat-ico cat-pic" aria-hidden="true">/);
    expect(html).toContain('Ask us which of these are available.');
  }, 60_000);

  it('makes the photos an older website never got, without writing anything again', async () => {
    // Made when a website got at most three product photos
    h = await harness({ PRODUCT_IMAGE_MAX: '3' });
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = withCatalog;
    const { results } = await admin.meeting(OWNER_1);
    const { businessId, website } = results.cards[0];
    const read = async () => (await admin.ok('GET', `/api/websites/${website.id}`)) as WebsiteDto;
    expect((await read()).photos).toBeNull();
    h.ctx.config.PRODUCT_IMAGE_MAX = 16;
    expect((await read()).photos).toMatchObject({ failed: 0, missing: 7 });
    const before = { images: h.image.prompts.length, text: h.text.requests.length };
    await admin.ok('POST', `/api/businesses/${businessId}/website/photos`);
    await h.worker().drain();
    const site = await read();
    expect(site.version).toBe(2);
    expect(site.photos).toBeNull();
    expect(h.image.prompts.length - before.images).toBe(7);
    expect(h.text.requests.length).toBe(before.text);
    expect(site.assets.filter((a) => a.key.startsWith('product_') && a.status === 'READY')).toHaveLength(10);
    const html = (await admin.raw('GET', `/api/websites/${website.id}/preview`)).body;
    expect(html.match(/class="pic cat-pic"/g)).toHaveLength(10);
  }, 60_000);

  it('makes no product photo and no new warning without an image provider', async () => {
    h = await harness({}, { image: null });
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = withCatalog;
    const { results } = await admin.meeting(OWNER_1);
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.status).toBe('AWAITING_REVIEW');
    expect(site.assets.some((a) => a.key.startsWith('product_'))).toBe(false);
    expect(site.warnings.join()).not.toMatch(/product_/);
  }, 60_000);
});
