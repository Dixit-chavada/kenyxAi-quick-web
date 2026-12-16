import { websiteSpecSchema, type WebsiteDraft } from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import {
  buildSpec,
  checkDraft,
  depthProblems,
  designProblems,
  FEATURED_ITEMS,
  featureCatalog,
  suggestionProblems,
  varietyProblems,
  type CheckContext,
} from '../src/pipeline/checks.ts';
import { CONTENT_SYSTEM, planSystem } from '../src/pipeline/prompts.ts';
import { fakePlan } from './helpers.ts';

type Section = WebsiteDraft['pages'][number]['sections'][number];
type Page = WebsiteDraft['pages'][number];
const facts: CheckContext['facts'] = [
  {
    id: 'f1',
    field: 'products_services',
    value: 'Cow milk, buffalo milk, dahi, chaas, paneer, ghee, butter, lassi',
  },
  { id: 'f2', field: 'locations', value: 'Lunawada' },
  { id: 'f3', field: 'description', value: 'Ghee comes in 500 g and 1 kg tins' },
];
const ctx: CheckContext = { businessName: 'Mahisagar Dairy', facts, foreignNames: [] };
const hero = (headline = 'Fresh milk, dahi and ghee for homes in Lunawada'): Section => ({
  type: 'hero',
  eyebrow: null,
  headline,
  subheadline: 'Made fresh every morning.',
  image_key: 'hero_main',
  fact_ids: ['f1'],
});
const item = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  description: `${title} from our dairy. Made fresh each morning. Delivered to homes nearby.`,
  fact_ids: ['f1'],
  ...extra,
});
const PRODUCTS = ['Cow milk', 'Buffalo milk', 'Dahi', 'Chaas', 'Paneer', 'Ghee', 'Butter', 'Lassi'];
const catalog = (titles = PRODUCTS, extra: Record<string, unknown> = {}): Section =>
  ({
    type: 'catalog',
    heading: 'Milk, dahi and ghee we make',
    intro: null,
    image_key: null,
    items: titles.map((t, n) =>
      item(t, {
        category: n < 4 ? 'Milk and curd' : 'Ghee and paneer',
        ...(t === 'Ghee' ? { details: ['500 g and 1 kg tins'] } : {}),
      }),
    ),
    fact_ids: ['f1'],
    ...extra,
  }) as Section;
const labels = (type: string, heading: string): Section =>
  ({ type, heading, labels: ['Homes', 'Tea stalls'], fact_ids: ['f1'], suggested: true }) as Section;
const cta = (heading = 'Order fresh milk today'): Section => ({
  type: 'cta',
  heading,
  text: 'Call us to start.',
  fact_ids: [],
});
const faq = (): Section =>
  ({
    type: 'faq',
    heading: 'Questions about our milk',
    intro: null,
    image_key: null,
    items: ['Which milk?', 'Which sizes?', 'Where do you deliver?', 'When?', 'How to start?', 'Paneer?'].map(
      (t) => ({ title: t, description: 'Tell us what you need and we will confirm.', fact_ids: [] }),
    ),
    fact_ids: ['f1'],
    suggested: true,
  }) as Section;
const contact: Section = {
  type: 'contact',
  heading: 'Order from our dairy',
  text: 'Get in touch.',
  fact_ids: [],
};
const page = (slug: string, sections: Section[]): Page => ({
  slug,
  nav_label: slug === 'home' ? 'Home' : 'Products',
  seo_title: 'Mahisagar Dairy',
  seo_description: 'Fresh milk in Lunawada',
  sections,
});

describe('design rules a senior web designer would check', () => {
  it('flags look-alike neighbours, a band under the hero, too many bands and a generic headline', () => {
    const problems = designProblems(
      [
        page('home', [
          hero('Welcome to quality you can trust'),
          cta(),
          catalog(PRODUCTS.slice(0, 3)),
          { ...catalog(PRODUCTS.slice(3, 5)), type: 'services' } as Section,
          labels('industries', 'Homes and stalls we serve'),
          labels('materials', 'Milk we use'),
          cta('Call us'),
          faq(),
          cta('Call again'),
          contact,
        ]),
      ],
      ctx,
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('home: a call-to-action band right under the hero'),
        expect.stringContaining('"catalog" and "services" look alike'),
        expect.stringContaining('"industries" and "materials" look alike'),
        expect.stringContaining('home: 3 call-to-action bands'),
        expect.stringContaining(
          'home / hero: the headline "Welcome to quality you can trust" does not say what is offered',
        ),
      ]),
    );
  });

  it('accepts a varied page whose headline names the goods and place', () => {
    const problems = designProblems(
      [
        page('home', [
          hero(),
          catalog(PRODUCTS.slice(0, 4)),
          labels('industries', 'Homes we deliver to'),
          cta(),
          faq(),
          contact,
        ]),
      ],
      ctx,
    );
    expect(problems).toEqual([]);
  });

  it('keeps the full catalog off a multi-page home page, and questions on one page only', () => {
    const problems = designProblems(
      [page('home', [hero(), catalog(), faq(), contact]), page('products', [catalog(), faq(), contact])],
      ctx,
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('home / catalog: 8 items is a full catalog'),
        expect.stringContaining('site: 2 pages have a questions section'),
      ]),
    );
  });

  it('keeps further pages from repeating each other’s sections, and many products out of service cards', () => {
    const about = {
      type: 'about',
      heading: 'Our dairy',
      paragraphs: ['A.', 'B.'],
      image_key: null,
      fact_ids: ['f1'],
    } as Section;
    const problems = designProblems(
      [
        page('home', [hero(), about, contact]),
        page('products', [
          { ...catalog(), type: 'products' } as Section,
          labels('industries', 'Homes we serve'),
          about,
          contact,
        ]),
        page('delivery', [labels('industries', 'Where we deliver'), cta(), about, contact]),
      ],
      ctx,
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        'products / products: 8 products; list them as a catalog with categories and stated details',
        'delivery: "about" is already on the products page; give this page sections of its own',
        'delivery: "industries" is already on the products page; give this page sections of its own',
      ]),
    );
    // The home page and one further page may share a section: an overview and its full page
    expect(problems.join()).not.toContain('products: "about"');
  });

  it('keeps the way of working and the stages of the work apart', () => {
    const points = (type: string, heading: string) =>
      ({
        type,
        heading,
        intro: null,
        image_key: null,
        items: [item('Morning milk'), item('Slow ghee')],
        fact_ids: ['f1'],
      }) as Section;
    const problems = designProblems(
      [
        page('home', [
          hero(),
          points('differentiators', 'How we work with you'),
          points('process', 'A day at the dairy'),
          contact,
        ]),
      ],
      ctx,
    );
    expect(problems.join()).toContain('"differentiators" and "process" look alike');
  });

  it('lists products once on a page', () => {
    const problems = designProblems(
      [
        page('home', [
          hero(),
          catalog(),
          cta(),
          catalog(['Milk pouches', 'Ghee tins'], { heading: 'Pack sizes' }),
          contact,
        ]),
      ],
      ctx,
    );
    expect(problems).toContain(
      'home: 2 catalogs on one page; list the products once, with stated details such as pack sizes on each product',
    );
  });

  it('lets a featured row and the full listing show the same products', () => {
    const draft = [
      page('home', [hero(), catalog(PRODUCTS.slice(0, 4), { heading: 'Fresh this morning' })]),
      page('products', [catalog()]),
    ];
    expect(varietyProblems(draft)).toEqual([]);
    // So do the home page's overview of the services and the services page
    const services = (heading: string, line: string) =>
      ({
        ...catalog(PRODUCTS.slice(0, 3)),
        type: 'services',
        heading,
        items: PRODUCTS.slice(0, 3).map((t) => item(t, { description: `${t} ${line}` })),
      }) as Section;
    const both = [
      page('home', [hero(), services('What we make', 'in short.')]),
      page('services', [services('Everything we make', 'in full detail here.')]),
    ];
    expect(varietyProblems(both)).toEqual([]);
  });

  it('asks for a long home page and full subpages', () => {
    const short = depthProblems([
      page('home', [hero(), catalog(), faq(), contact]),
      page('products', [catalog(), contact]),
    ]);
    expect(short).toEqual(
      expect.arrayContaining([
        expect.stringContaining('the home page has 4 sections; give it 10 to 14'),
        expect.stringContaining('the "products" page has 2 sections; give each page at least 4'),
      ]),
    );
  });

  it('keeps the hero headline short and one idea, never a product list', () => {
    const heroProblems = (headline: string, c: CheckContext = ctx) =>
      designProblems([page('home', [hero(headline), contact])], c).filter((p) => p.startsWith('home / hero'));
    expect(heroProblems('Fresh cow and buffalo milk, curd and sweets in Rajkot')).toEqual([
      'home / hero: the headline has 10 words; keep it to 9 at most',
      'home / hero: the headline "Fresh cow and buffalo milk, curd and sweets in Rajkot" reads like a product list; write one short idea naming at most two goods, and move the full range to the subheadline',
    ]);
    // Short, but still a list
    expect(heroProblems('Milk, curd, ghee and sweets in Rajkot')).toEqual([
      expect.stringContaining('reads like a product list'),
    ]);
    expect(heroProblems('Fresh milk and sweets for Lunawada homes')).toEqual([]);
    expect(
      heroProblems('Fresh milk, dahi and ghee delivered to homes across Lunawada every morning'),
    ).toEqual([expect.stringContaining('the headline has 12 words; keep it to 9 at most')]);
    // An "&" or "and" in the business name is not a list of goods
    const prime = { ...ctx, businessName: 'Prime & Sons' };
    expect(heroProblems('Prime & Sons: fresh milk, ghee and paneer', prime)).toEqual([]);
    expect(heroProblems('Prime & Sons: milk, curd, ghee and sweets', prime)).toEqual([
      expect.stringContaining('reads like a product list'),
    ]);
  });

  it('is part of the content checks, so the repair round fixes it', () => {
    const draft: WebsiteDraft = { pages: [page('home', [hero('Welcome to our world'), cta(), contact])] };
    expect(checkDraft(draft, ctx).some((p) => p.includes('does not say what is offered'))).toBe(true);
  });
});

describe('product listings', () => {
  it('never lets added text claim stock, sales or popularity', () => {
    for (const text of ['Our bestseller ghee', 'In stock now', 'A customer favourite', 'Most popular paneer'])
      expect(suggestionProblems(text, ctx), text).toContain(
        'AI-written text claims stock, sales or popularity',
      );
    expect(suggestionProblems('Paneer for sabzi and snacks', ctx)).toEqual([]);
  });

  it('keeps categories and stated details on catalog items', () => {
    const draft: WebsiteDraft = { pages: [page('home', [hero(), catalog(PRODUCTS.slice(0, 6)), contact])] };
    const { spec } = buildSpec(draft, fakePlan(), ctx, { phone: null });
    const built = spec.pages[0]!.sections.find((s) => s.type === 'catalog');
    expect(built?.type).toBe('catalog');
    if (built?.type !== 'catalog') return;
    expect(built.items.map((i) => i.category)).toEqual([
      'Milk and curd',
      'Milk and curd',
      'Milk and curd',
      'Milk and curd',
      'Ghee and paneer',
      'Ghee and paneer',
    ]);
    expect(built.items.find((i) => i.title === 'Ghee')?.details).toEqual(['500 g and 1 kg tins']);
    expect(built.items.find((i) => i.title === 'Dahi')).not.toHaveProperty('details');
  });

  it('features the first products of a catalog page on the home page, linking to it', () => {
    const pages = [
      page('home', [
        hero(),
        {
          type: 'about',
          heading: 'Our dairy',
          paragraphs: ['A', 'B'],
          image_key: null,
          fact_ids: ['f1'],
        } as Section,
        faq(),
        contact,
      ]),
      page('products', [catalog(), contact]),
    ];
    featureCatalog(pages);
    const home = pages[0]!.sections;
    expect(home.map((s) => s.type)).toEqual(['hero', 'about', 'catalog', 'faq', 'contact']);
    const row = home[2] as Section & { items: unknown[]; more?: string };
    expect(row.items).toHaveLength(FEATURED_ITEMS);
    expect(row.more).toBe('products');
  });

  it('builds a valid spec with a featured row linking to the products page', () => {
    const draft: WebsiteDraft = {
      pages: [
        page('home', [hero(), catalog(PRODUCTS.slice(0, 4)), faq(), contact]),
        page('products', [catalog(), contact]),
      ],
    };
    const { spec } = buildSpec(draft, { ...fakePlan(), site_type: 'multi_page' }, ctx, { phone: null });
    expect(() => websiteSpecSchema.parse(spec)).not.toThrow();
    const row = spec.pages[0]!.sections.find((s) => s.type === 'catalog');
    expect(row?.type === 'catalog' && row.more).toBe('products');
  });

  it('asks the AI for product listings and designer rules, never prices or stock', () => {
    expect(CONTENT_SYSTEM).toContain('"category"');
    expect(CONTENT_SYSTEM).toContain('Never a price, an offer, stock, availability, a rating');
    expect(CONTENT_SYSTEM).toContain('One questions section (faq) on the whole site');
    expect(planSystem(4)).toContain('with a products page that lists them all');
    expect(planSystem(4)).toContain('ten to fourteen sections');
  });
});
