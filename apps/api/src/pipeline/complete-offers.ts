import {
  isProductGroup,
  productParts,
  sameProduct,
  websiteSpecSchema,
  type SiteSection,
  type WebsiteSpec,
} from '@kenyx/shared';
import { goodsIn } from '@kenyx/site';
import {
  CATALOG_MAX,
  FEATURED_ITEMS,
  featureCatalog,
  MAX_PAGE_SECTIONS,
  MAX_SUGGESTED,
  MAX_SUGGESTED_PRODUCTS,
  suggestionProblems,
  type CheckContext,
} from './checks.ts';
import {
  fullList,
  isFillerHeading,
  MIN_PRODUCTS,
  MIN_SERVICES,
  missingOffers,
  namedHeading,
  offerRule,
  ownOnce,
  type OfferRule,
} from './offers.ts';

/*
 * The last word on a website's offerings, in code, after the copy was written, checked and repaired
 * once: every product once, in one full catalog, and at least ten of them. Whatever is still missing
 * comes from the list of the trade (trade-products.ts), marked as suggested like the AI's own additions.
 */

type Catalog = Extract<SiteSection, { type: 'catalog' }>;
type Item = Catalog['items'][number];
type Cards = Extract<SiteSection, { type: 'services' | 'products' }>;

/** The most items a stored catalog holds. */
const STORED_MAX = 16;
const isGoods = (s: SiteSection): s is Catalog | Cards => s.type === 'catalog' || s.type === 'products';
const OFFER_FIELDS = ['products_services', 'industry', 'description'];
/** A name that is work, not a thing: never added as a product. */
const WORK =
  /\b(?:services?|repairs?|repairing|delivery|work|orders?|installation|supply|sales?|making|only)\b/iu;

export function completeOffers(
  spec: WebsiteSpec,
  ctx: CheckContext,
): { spec: WebsiteSpec; added: string[]; warnings: string[] } {
  const rule = offerRule(ctx);
  if (!rule) return { spec, added: [], warnings: [] };
  const next = structuredClone(spec);
  const anchor =
    OFFER_FIELDS.flatMap((field) => ctx.facts.filter((f) => f.field === field))[0] ?? ctx.facts[0];
  if (!anchor) return { spec, added: [], warnings: [] };
  const done =
    rule.kind === 'goods'
      ? completeGoods(next, rule, ctx, anchor.id)
      : completeServices(next, rule, ctx, anchor.id);
  return { spec: websiteSpecSchema.parse(next), ...done };
}

/** The products the owner's facts name one by one ("Bolts, nuts and hinges"), as far as code can tell. */
function namedInFacts(ctx: CheckContext): { title: string; fact: string }[] {
  return ctx.facts
    .filter((f) => f.field === 'products_services')
    .flatMap((f) =>
      f.value
        .split(/,|;|\n|\band\b|&/iu)
        .map((part) => part.replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, ''))
        .filter(
          (t) =>
            t.length > 2 &&
            t.split(' ').length <= 3 &&
            !WORK.test(t) &&
            !isProductGroup(t) &&
            goodsIn(t) !== null &&
            !suggestionProblems(t, ctx).length,
        )
        .map((t) => ({ title: t[0]!.toUpperCase() + t.slice(1), fact: f.id })),
    );
}

function completeGoods(spec: WebsiteSpec, rule: OfferRule, ctx: CheckContext, fact: string) {
  const added: string[] = [];
  const warnings: string[] = [];
  let full = fullList(spec.pages, 'goods');
  if (!full) {
    // A business that only works on other people's goods describes its work instead; for a trade without
    // a list there would be a handful of cards
    const services = spec.pages.some((p) => p.sections.some((s) => s.type === 'services'));
    if ((services && !rule.sells) || rule.onlyNamed || !rule.trade) return { added, warnings };
    full = addCatalog(spec, fact);
    if (!full) return { added, warnings };
  }
  const { page, index } = full;
  const stored = full.section as Catalog | Cards;
  /** A list the AI added whole carries the mark itself; its items are typical ones like any other. */
  const suggestedList = !!stored.suggested;
  const all: Item[] = stored.items;
  let own = suggestedList ? [] : ownOnce(all.filter((i) => !i.suggested));
  const typical = suggestedList ? [...all] : all.filter((i) => i.suggested);

  const others = spec.pages.flatMap((p) =>
    p.sections.flatMap((s) =>
      isGoods(s) && (s as SiteSection) !== stored && !s.suggested ? (s.items as Item[]) : [],
    ),
  );
  const missing = (title: string) => {
    const have = new Set(own.flatMap((i) => productParts(i.title)));
    return productParts(title).some((p) => !have.has(p)) && !own.some((i) => sameProduct(i.title, title));
  };
  if (!suggestedList) {
    // The owner's products that only another list has, and those that no list has
    for (const i of others) if (!i.suggested && missing(i.title)) own.push({ ...i });
    for (const n of namedInFacts(ctx)) {
      if (own.length >= STORED_MAX || !missing(n.title)) continue;
      const known = [...typical, ...(rule.trade?.offers ?? [])].find((o) => sameProduct(o.title, n.title));
      const description = known?.description ?? `${n.title} from ${ctx.businessName}.`;
      own.push({
        title: n.title,
        description,
        ...(known?.category ? { category: known.category } : {}),
        fact_ids: [n.fact],
      });
    }
    own = own.slice(0, STORED_MAX);
  }

  const items: Item[] = [...own];
  const room = () =>
    items.length < CATALOG_MAX &&
    items.length - own.length < MAX_SUGGESTED_PRODUCTS &&
    own.length < MIN_PRODUCTS;
  const fresh = (title: string) => !items.some((i) => sameProduct(i.title, title));
  if (!(rule.onlyNamed && own.length))
    for (const i of typical) if (fresh(i.title) && (suggestedList || room())) items.push(i);
  if (!rule.onlyNamed)
    for (const o of missingOffers(rule, items)) {
      if (items.length >= MIN_PRODUCTS || (!suggestedList && !room())) break;
      if ([o.title, o.description].some((t) => suggestionProblems(t, ctx).length)) continue;
      items.push({
        title: o.title,
        description: o.description,
        category: o.category,
        fact_ids: [fact],
        ...(suggestedList ? {} : { suggested: true as const }),
      });
      added.push(o.title);
    }
  if (!items.length) {
    spec.pages[page]!.sections.splice(index, 1);
    return { added, warnings };
  }
  if (items.length < MIN_PRODUCTS && !rule.onlyNamed)
    warnings.push(
      `The website lists ${items.length} product${items.length > 1 ? 's' : ''}. Ask the owner what else they sell, add it to the business details and make the website again.`,
    );

  const heading = (isFillerHeading(stored.heading) && namedHeading(items)) || stored.heading;
  const { image_key: _picture, ...rest } = stored as typeof stored & { image_key?: string | null };
  const list: SiteSection =
    stored.type === 'catalog' || items.length > 6
      ? { ...rest, type: 'catalog', heading, items: items.slice(0, STORED_MAX) }
      : { ...stored, heading, items: items.slice(0, 12) };
  spec.pages[page]!.sections[index] = list;
  if (list.type === 'catalog') featureAgain(spec, page, list);
  return { added, warnings };
}

/** Featured rows show products of the full catalog as it is now, at least as many as one row holds. */
function featureAgain(spec: WebsiteSpec, page: number, list: Catalog) {
  const slug = spec.pages[page]!.slug;
  for (const p of spec.pages)
    for (const s of p.sections) {
      if (s.type !== 'catalog' || s.more !== slug) continue;
      const kept = s.items.flatMap((i) => list.items.find((x) => sameProduct(x.title, i.title)) ?? []);
      s.items = [...new Set([...kept, ...list.items])].slice(0, FEATURED_ITEMS);
      if (s.suggested && !list.suggested) delete s.suggested;
      if (isFillerHeading(s.heading)) s.heading = namedHeading(s.items) ?? s.heading;
    }
  if (page > 0) featureCatalog(spec.pages);
}

/** A place for the catalog of a business that sells goods but whose website lists none. */
function addCatalog(spec: WebsiteSpec, fact: string) {
  const at = spec.pages.findIndex((p, n) => n > 0 && /product|catalog|shop|menu|range/.test(p.slug));
  const page = at < 0 ? 0 : at;
  const sections = spec.pages[page]!.sections;
  if (sections.length >= MAX_PAGE_SECTIONS) return null;
  const after = sections.findIndex((s, i) => i > 0 && s.type !== 'about');
  const index = page === 0 ? (after < 0 ? sections.length : after) : 0;
  const section: Catalog = {
    type: 'catalog',
    heading: 'Everyday goods from every range',
    intro: null,
    items: [],
    fact_ids: [fact],
  };
  sections.splice(index, 0, section);
  return { page, index, section };
}

function completeServices(spec: WebsiteSpec, rule: OfferRule, ctx: CheckContext, fact: string) {
  const added: string[] = [];
  const full = fullList(spec.pages, 'services');
  if (!full || rule.onlyNamed) return { added, warnings: [] };
  const section = full.section as Cards;
  const given = spec.pages
    .flatMap((p) => p.sections)
    .flatMap((s) => (s.type === 'services' ? s.items.filter((i) => i.suggested) : [])).length;
  for (const o of missingOffers(rule, section.items)) {
    if (section.items.length >= MIN_SERVICES || given + added.length >= MAX_SUGGESTED) break;
    if ([o.title, o.description].some((t) => suggestionProblems(t, ctx).length)) continue;
    section.items.push({
      title: o.title,
      description: o.description,
      fact_ids: [fact],
      ...(section.suggested ? {} : { suggested: true as const }),
    });
    added.push(o.title);
  }
  return { added, warnings: [] };
}
