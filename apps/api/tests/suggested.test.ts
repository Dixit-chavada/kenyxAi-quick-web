import { suggestedItems, type WebsiteDraft, type WebsitePlan } from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import {
  buildSpec,
  checkDraft,
  MAX_SUGGESTED,
  suggestedWarning,
  suggestionProblems,
  tradeTemplate,
  type CheckContext,
} from '../src/pipeline/checks.ts';

const ctx: CheckContext = {
  businessName: 'A K Computer Service Centre',
  facts: [
    { id: 'f1', field: 'description', value: 'Buys and sells new and old laptops and services computers.' },
    { id: 'f2', field: 'products_services', value: 'New and old laptops' },
    { id: 'f3', field: 'products_services', value: 'PlayStation repair' },
    { id: 'f4', field: 'locations', value: 'Rajkot, near Gondal Chowkdi' },
  ],
  foreignNames: [],
};
const plan: WebsitePlan = {
  template_key: 'retail',
  palette: 'primary',
  hero_layout: 'split',
  site_type: 'one_page',
  purpose: 'sell laptops',
  visual_direction: 'clean',
  omitted_topics: [],
  images: [
    {
      asset_key: 'hero_main',
      purpose: 'hero',
      visual_description: 'a laptop',
      alt_text: 'A laptop on a desk',
      aspect_ratio: '16:9',
      style: 'photo',
    },
  ],
};
type Item = WebsiteDraft['pages'][number]['sections'][number] & { items: unknown[] };
const item = (title: string, description: string, extra: Record<string, unknown> = {}) => ({
  title,
  description,
  fact_ids: ['f2'],
  ...extra,
});
const draft = (sections: unknown[]): WebsiteDraft => ({
  pages: [
    {
      slug: 'home',
      nav_label: 'Home',
      seo_title: 'A K Computer Service Centre',
      seo_description: 'Laptops in Rajkot',
      sections: [
        {
          type: 'hero',
          eyebrow: null,
          headline: 'Laptops and computer repair',
          subheadline: 'New and old laptops',
          image_key: 'hero_main',
          fact_ids: ['f1'],
        },
        ...(sections as Item[]),
      ],
    },
  ],
});
const catalog = (items: unknown[], type = 'catalog') => ({
  type,
  heading: 'Laptops',
  intro: null,
  items,
  fact_ids: ['f2'],
  ...(type === 'catalog' ? {} : { image_key: null }),
});

describe('suggested items', () => {
  it('keeps a general suggestion, marks it and lists it for the reviewer', () => {
    const d = draft([
      catalog([
        item('Student laptops', 'Laptops suited to study and everyday use.', {
          suggested: true,
          icon: 'laptop',
        }),
        item('New and old laptops', 'We buy and sell new and old laptops.', { icon: 'refresh' }),
      ]),
    ]);
    // This draft is deliberately small; only the rules about its size may object to it.
    expect(
      checkDraft(d, ctx).filter((p) => !p.startsWith('site depth') && !/only 2 different products/.test(p)),
    ).toEqual([]);
    const { spec, suggested } = buildSpec(d, plan, ctx, { phone: null });
    const section = spec.pages[0]!.sections[1]!;
    expect(section.type).toBe('catalog');
    if (section.type !== 'catalog') return;
    // The owner's own product comes first, then the one the AI added, whatever order the draft used
    expect(section.items[1]).toMatchObject({ title: 'Student laptops', suggested: true, icon: 'laptop' });
    expect(section.items[0]).not.toHaveProperty('suggested');
    expect(suggested).toEqual(['Student laptops']);
    expect(suggestedItems(spec)).toEqual([{ page: 'home', section: 'Laptops', title: 'Student laptops' }]);
    expect(suggestedWarning(suggested)).toBe(
      'Added by AI, please confirm before approving: “Student laptops”.',
    );
  });

  it.each([
    ['a brand', 'Dell business laptops', 'Laptops for office work.'],
    ['a product name', 'MacBook repairs', 'Repairs for laptops.'],
    ['a price', 'Used laptops', 'Used laptops from ₹ low prices.'],
    ['a number', 'Gaming laptops', 'Laptops with 16 GB memory.'],
    ['a rating', 'Refurbished laptops', 'Rated well by our customers.'],
    ['a warranty', 'Refurbished laptops', 'Every laptop comes with a warranty.'],
    ['a quality claim', 'Genuine accessories', 'Original chargers and bags.'],
    ['years in business', 'Laptop repair', 'Repairs since 2005.'],
  ])('rejects %s in a suggestion', (_label, title, description) => {
    const d = draft([
      catalog([
        item(title, description, { suggested: true }),
        item('New and old laptops', 'We buy and sell laptops.'),
      ]),
    ]);
    expect(checkDraft(d, ctx).some((p) => p.includes(`"${title}"`))).toBe(true);
    const { spec, removed, suggested } = buildSpec(d, plan, ctx, { phone: null });
    expect(suggested).toEqual([]);
    expect(JSON.stringify(spec)).not.toContain(description);
    expect(removed.join()).toMatch(/Removed suggested item/);
  });

  it('drops icon names and image keys that do not exist', () => {
    const d = draft([
      catalog([
        item('New and old laptops', 'We buy and sell new and old laptops.', {
          icon: 'unicorn',
          image_key: 'nope',
        }),
        item('Laptop repair', 'We repair laptops.', { icon: 'wrench', image_key: 'hero_main' }),
      ]),
    ]);
    const section = buildSpec(d, plan, ctx, { phone: null }).spec.pages[0]!.sections[1]!;
    if (section.type !== 'catalog') throw new Error('expected a catalog');
    expect(section.items[0]).not.toHaveProperty('icon');
    expect(section.items[0]).not.toHaveProperty('image_key');
    expect(section.items[1]).toMatchObject({ icon: 'wrench', image_key: 'hero_main' });
  });

  it('allows a brand the owner named himself', () => {
    expect(suggestionProblems('PlayStation controller repair', ctx)).toEqual([]);
    expect(suggestionProblems('Xbox controller repair', ctx)).toEqual([
      'a suggested item names "Xbox", which the owner did not mention',
    ]);
  });

  it('needs a fact the suggestion follows from, and only in offering sections', () => {
    const orphan = draft([
      catalog([item('Accessories', 'Bags, chargers and mice.', { suggested: true, fact_ids: [] })]),
    ]);
    expect(checkDraft(orphan, ctx).join()).toMatch(/cites no fact it expands on/);
    expect(buildSpec(orphan, plan, ctx, { phone: null }).suggested).toEqual([]);

    const inProcess = draft([
      {
        type: 'process',
        heading: 'How it works',
        items: [item('Free pickup', 'We collect your laptop.', { suggested: true })],
        fact_ids: [],
      },
    ]);
    expect(checkDraft(inProcess, ctx).join()).toMatch(/only services, products and catalog/);
    const built = buildSpec(inProcess, plan, ctx, { phone: null });
    expect(built.spec.pages[0]!.sections).toHaveLength(1);
  });

  // Services keep the limit of 8; typical products in a list of goods have a budget of their own
  // (MAX_SUGGESTED_PRODUCTS, see suggested-products.test.ts), so this list is now a services list.
  it('limits the number of suggestions in one website', () => {
    const many = Array.from({ length: MAX_SUGGESTED + 2 }, (_, i) =>
      item(`Laptop repair ${'abcdefghijkl'[i]}`, 'Repairs for everyday laptops.', { suggested: true }),
    );
    expect(checkDraft(draft([catalog(many, 'services')]), ctx).join()).toMatch(/at most 8/);
    expect(buildSpec(draft([catalog(many, 'services')]), plan, ctx, { phone: null }).suggested).toHaveLength(
      MAX_SUGGESTED,
    );
  });

  it('still requires facts for every item that is not marked suggested', () => {
    const d = draft([catalog([item('Gaming laptops', 'Laptops for games.', { fact_ids: [] })], 'services')]);
    expect(checkDraft(d, ctx).join()).toMatch(/"Gaming laptops" cites no valid fact/);
    const { spec, removed } = buildSpec(d, plan, ctx, { phone: null });
    expect(JSON.stringify(spec)).not.toContain('Gaming laptops');
    expect(removed).toContain('Removed an item that cited no fact.');
  });

  it('keeps the usual claim checks for stated items', () => {
    const d = draft([
      catalog([item('New and old laptops', 'The best laptops in Rajkot since 1999.')], 'products'),
    ]);
    expect(checkDraft(d, ctx).join()).toMatch(/unsupported superlative/);
  });

  it('fills the footer profile from the owner’s own description and area', () => {
    const { spec } = buildSpec(draft([]), plan, ctx, { phone: null });
    expect(spec.profile).toEqual({
      summary: 'Buys and sells new and old laptops and services computers.',
      area: 'Rajkot, near Gondal Chowkdi',
    });
    const bare = { ...ctx, facts: ctx.facts.filter((f) => f.field === 'products_services') };
    expect(buildSpec(draft([]), plan, bare, { phone: null }).spec).not.toHaveProperty('profile');
  });
});

describe('template choice', () => {
  const f = (field: string, value: string) => ({ id: field + value.length, field, value });
  it('uses the trade template when the owner clearly names the trade', () => {
    expect(tradeTemplate('retail', ctx.facts)).toBe('electronics');
    expect(tradeTemplate('general', [f('description', 'CNC and VMC job work for pump makers')])).toBe(
      'manufacturing',
    );
    expect(tradeTemplate('general', [f('industry', 'Beauty parlour')])).toBe('beauty');
    expect(tradeTemplate('professional', [f('description', 'Car service and tyres')])).toBe('automotive');
  });
  it('keeps a specific choice, and a shop that only mentions one item', () => {
    expect(tradeTemplate('jewelry', ctx.facts)).toBe('jewelry');
    const grocery = [
      f('description', 'Groceries and household goods'),
      f('products_services', 'Mobile recharge'),
    ];
    expect(tradeTemplate('retail', grocery)).toBe('retail');
  });
});

describe('sections the AI adds to complete a site', () => {
  const added = (type: string, items: unknown[], extra: Record<string, unknown> = {}) => ({
    type,
    heading: type === 'faq' ? 'Questions' : 'How we work',
    intro: null,
    image_key: null,
    items,
    fact_ids: ['f1'],
    suggested: true,
    ...extra,
  });
  const qa = (title: string, description: string) => ({ title, description, fact_ids: [] });

  it('flags an added section, lists it for the reviewer and keeps its text', () => {
    const faq = added('faq', [
      qa('Can you work from a drawing?', 'Share your drawing and we will confirm feasibility and a quote.'),
      qa('Do you take small orders?', 'Tell us what you need and we will confirm what we can take on.'),
    ]);
    const { spec, suggested } = buildSpec(draft([faq]), plan, ctx, { phone: null });
    const section = spec.pages[0]!.sections[1]!;
    expect(section).toMatchObject({ type: 'faq', suggested: true, fact_ids: ['f1'] });
    expect(suggested).toEqual(['section Questions']);
    expect(suggestedItems(spec)).toEqual([{ page: 'home', section: 'Questions', title: 'Questions' }]);
  });

  it.each([
    ['a number', 'We hold tolerances of 0.01 mm on every part.'],
    ['years in business', 'We have served customers for many years.'],
    ['a certification', 'Our work is ISO certified.'],
    ['a machine make', 'Parts are machined on Haas machining centres.'],
    ['a delivery time', 'Most orders are dispatched within two days.'],
    ['a client claim', 'Our clients include pump makers across Gujarat.'],
    ['a price', 'Ask for our low prices on batch work.'],
    ['a rating', 'Rated highly by local companies.'],
    ['a guarantee', 'Every part comes with a guarantee.'],
    ['a quality claim', 'We deliver premium finishes.'],
  ])('removes %s from AI-added text', (_label, sentence) => {
    const section = added('process', [qa('Send a drawing', `Share your drawing with us. ${sentence}`)]);
    expect(checkDraft(draft([section]), ctx).some((p) => p.startsWith('home / process'))).toBe(true);
    const { spec, removed } = buildSpec(draft([section]), plan, ctx, { phone: null });
    expect(JSON.stringify(spec)).not.toContain(sentence);
    expect(JSON.stringify(spec)).toContain('Share your drawing with us.');
    expect(removed.join()).toMatch(/Removed unsupported text/);
  });

  it('keeps what the owner said even when it sounds like a claim', () => {
    const own = {
      ...ctx,
      facts: [...ctx.facts, { id: 'f9', field: 'differentiators', value: 'Fast delivery' }],
    };
    expect(suggestionProblems('We offer fast delivery.', own)).toEqual([]);
  });

  it('refuses an added section that follows from no fact, or of a kind that cannot be added', () => {
    const orphan = added('process', [qa('Send a drawing', 'Share your drawing with us.')], { fact_ids: [] });
    expect(checkDraft(draft([orphan]), ctx).join()).toMatch(/must cite the fact it follows from/);
    expect(buildSpec(draft([orphan]), plan, ctx, { phone: null }).spec.pages[0]!.sections).toHaveLength(1);
    const gallery = {
      type: 'gallery',
      heading: 'Work',
      image_keys: ['hero_main'],
      fact_ids: [],
      suggested: true,
    };
    expect(
      buildSpec(draft([gallery]), plan, ctx, { phone: null }).spec.pages[0]!.sections[1],
    ).not.toHaveProperty('suggested');
  });

  it('asks for a complete site when the draft is thin', () => {
    const problems = checkDraft(draft([]), ctx).filter((p) => p.startsWith('site depth'));
    expect(problems.join('\n')).toMatch(/about section/);
    expect(problems.join('\n')).toMatch(/services or products/);
    expect(problems.join('\n')).toMatch(/at least 4 more/);
    expect(problems.join('\n')).toMatch(/write at least 9/);
    expect(problems.join('\n')).toMatch(/call-to-action band/);
    expect(problems.join('\n')).toMatch(/contact section/);
  });
});
