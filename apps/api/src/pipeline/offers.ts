import { isProductGroup, productParts, sameProduct, uniqueProducts } from '@kenyx/shared';
import type { Fact } from './prompts.ts';
import { TRADES, type Trade } from './trade-products.ts';

/*
 * How many offerings a website must list. A business that sells or makes goods shows at least ten real
 * products: its own first, then typical ones of the trade, marked as suggested. A business that offers
 * services shows at least six services instead, never made-up goods. An owner who said they sell only
 * certain things is never given others.
 */

/** A list of goods shows at least this many different products. */
export const MIN_PRODUCTS = 10;
/** A service firm's website describes at least this many services. */
export const MIN_SERVICES = 6;

export interface OfferRule {
  kind: 'goods' | 'services';
  /** The trade whose typical offerings can fill the list; undefined when none of the known ones fits */
  trade?: Trade;
  /** The owner sells nothing but what they named: typical offerings are never added */
  onlyNamed: boolean;
  /** The owner says they sell or make the goods, not only work on them */
  sells: boolean;
}

/** Words that say goods change hands, or that the business makes them. */
const SELLS =
  /\b(?:sells?|selling|sale of|sales|shops?|stores?|showroom|wholesal\w*|retail\w*|trad(?:er|ers|ing)|deal(?:s|er|ers) in|dealers?|distribut\w+|suppl(?:y|ies|ier|iers)|manufactur\w*|makes?|making|produc(?:es?|er|ers|tion)|exports?|mart|bakery|dairy|restaurants?|caf[eé]|pharmacy|chemists?|medical store|nursery)\b/iu;
/** Selling said outright: a "repair shop" repairs, a garage that "sells tyres" also sells. */
const SELLS_TOO =
  /\b(?:sells?|selling|sale of|sales|wholesal\w*|retail\w*|trad(?:er|ers|ing)|deal(?:s|er|ers) in|dealers?|distribut\w+|suppl(?:y|ies|ier|iers)|manufactur\w*)\b/iu;
const SELLS_WORDS = new RegExp(SELLS.source, 'giu');
/** Work a customer pays for, outside the trades that have a list of their own. */
const SERVES =
  /\b(?:consult\w*|services? (?:firm|provider|company)|agency|lawyers?|advocates?|accountants?|accounting|tax\b|insurance|architects?|interior design\w*|event (?:management|planning|planners?)|photograph\w*|security services?|software|it (?:services?|company)|web (?:design|development)|app development|marketing|printing services?|cleaning services?|construction|contractors?|real estate|travel agenc\w*)\b/iu;

/**
 * "Only", "just", "nothing else" about what is sold, in English, Gujarati or Hindi. "Only wholesale",
 * "only in Rajkot" and "only to shops" limit how or where the business sells, not what.
 */
const NOT_GOODS =
  '(?:wholesale|retail|bulk|cash|online|offline|to|at|in|on|from|for|by|through|with|after|when|if|one|two|three|\\d|local|gujarat|india|orders?|customers?|shops?|families|family|years?|open|closed|sundays?)\\b';
const ONLY = [
  new RegExp(
    `\\b(?:sells?|selling|deals? in|make|makes|making|keeps?|offers?|supply|supplies|have|stock|trade in|manufactures?)\\s+(?:only|just|exclusively|nothing but)\\s+(?!${NOT_GOODS})`,
    'iu',
  ),
  new RegExp(
    `\\b(?:only|just|exclusively)\\s+(?:sells?|deals? in|makes?|keeps?|supply|supplies|manufactures?)\\s+(?!${NOT_GOODS})`,
    'iu',
  ),
  /\b(?:only|just) these (?:products?|items?|things?|goods)\b|\b(?:products?|items?|goods) only\b|\bnothing else\b|\bno other (?:products?|items?|goods)\b|\bonly (?:one|two|three|four|five|\d) (?:products?|items?)\b/iu,
  /\b(?:sirf|fakt|fakat|matra|khali|keval)\s+(?!wholesale|retail|jathabandh|online|cash|rokda)[a-z]+(?:\s+(?:ane|aur|and|&)\s+[a-z]+|\s*,\s*[a-z]+)*\s+(?:j\s+)?(?:vechi\w*|vech\w*|bech\w*|banav\w*|bana\w*|rakh\w*)/iu,
  /(?:ફક્ત|માત્ર)\s+(?!હોલસેલ|જથ્થાબંધ|રિટેલ|ઓનલાઇન)[^.!?।]{0,60}?(?:વેચ|બનાવ|રાખ)|(?:सिर्फ|सिर्फ़|केवल)\s+(?!होलसेल|थोक|रिटेल|ऑनलाइन)[^.!?।]{0,60}?(?:बेच|बना|रख)/u,
];
export const saysOnly = (texts: string[]) => texts.some((t) => ONLY.some((p) => p.test(t)));

const count = (text: string, words: RegExp) => text.match(words)?.length ?? 0;

/**
 * What kind of list this business needs, from the owner's own facts. Null when the facts do not tell:
 * then nothing is enforced and nothing is added.
 */
export function offerRule(ctx: {
  businessName: string;
  facts: Fact[];
  idea?: boolean;
  quotes?: string[];
}): OfferRule | null {
  if (ctx.idea) return null;
  const of = (...fields: string[]) =>
    ctx.facts
      .filter((f) => fields.includes(f.field))
      .map((f) => f.value)
      .join('\n');
  const core = `${ctx.businessName}\n${of('industry', 'description')}`;
  const offered = of('products_services');
  const onlyNamed = saysOnly([
    ...ctx.facts.filter((f) => f.source !== 'web').map((f) => f.value),
    ...(ctx.quotes ?? []),
  ]);
  // The trade is what the business says it is; its list of products decides between two that fit.
  // A maker of "gears and shafts" never says "machining": the products themselves name the trade.
  const products = new Set(
    productParts(`${offered}, ${of('description').replace(SELLS_WORDS, ',')}`.replace(/\n/g, ', ')),
  );
  const ranked = TRADES.map((trade) => ({
    trade,
    score:
      count(core, trade.words) * 3 +
      count(offered, trade.words) +
      (trade.kind === 'goods'
        ? trade.offers.filter((o) => productParts(o.title).some((p) => products.has(p))).length
        : 0),
  })).filter((t) => t.score > 0);
  const best = (kind: Trade['kind']) =>
    ranked
      .filter((t) => t.trade.kind === kind)
      .reduce<(typeof ranked)[number] | null>((top, t) => (!top || t.score > top.score ? t : top), null);
  const work = best('services');
  const things = best('goods');
  // A clinic is never a shop, whatever words describe it
  if (
    work &&
    ['dental', 'clinic'].includes(work.trade.key) &&
    !/\b(?:pharmac|medical store|chemist)/iu.test(core)
  )
    return { kind: 'services', trade: work.trade, onlyNamed, sells: false };
  const sells = (work ? SELLS_TOO : SELLS).test(core);
  if (work && (!sells || !things) && work.score >= (things?.score ?? 0))
    return { kind: 'services', trade: work.trade, onlyNamed, sells };
  if (things && (sells || !SERVES.test(core)))
    return { kind: 'goods', trade: things.trade, onlyNamed, sells };
  if (sells && !SERVES.test(core) && !work) return { kind: 'goods', onlyNamed, sells };
  return null;
}

type AnySection = { type: string; more?: string };
const itemsOf = (s: AnySection) => ('items' in s ? (s.items as { title: string }[]) : []);

/**
 * The full list of the website's goods (or services): the longest one, on a page of its own when there
 * is one, never the featured row taken from it.
 */
export function fullList<T extends AnySection>(
  pages: { slug?: string; sections: T[] }[],
  kind: OfferRule['kind'],
): { page: number; index: number; section: T } | null {
  const found = pages.flatMap((p, page) =>
    p.sections.flatMap((section, index) =>
      (kind === 'services'
        ? section.type === 'services'
        : section.type === 'catalog' || section.type === 'products') && !section.more
        ? [{ page, index, section }]
        : [],
    ),
  );
  return found.reduce<(typeof found)[number] | null>(
    (best, x) =>
      !best ||
      itemsOf(x.section).length > itemsOf(best.section).length ||
      (itemsOf(x.section).length === itemsOf(best.section).length && best.page === 0 && x.page > 0)
        ? x
        : best,
    null,
  );
}

/** Products that count: real ones, each once. */
export const distinctProducts = <T extends { title: string }>(items: T[]): T[] =>
  uniqueProducts(items.filter((i) => !isProductGroup(i.title)));

/** Typical offerings of the trade that the list does not have yet. */
export const missingOffers = (rule: OfferRule, items: { title: string }[]) =>
  (rule.trade?.offers ?? []).filter((o) => !items.some((i) => sameProduct(i.title, o.title)));

/** Text that sends the visitor to a page the website does not have. */
const PAGE_WORDS: [RegExp, RegExp][] = [
  [/\b(?:products?|catalogue?|shop|menu) page\b/iu, /product|catalog|shop|menu|range|collection/],
  [/\bservices? page\b/iu, /service|treatment|work/],
  [/\bgallery page\b/iu, /gallery|work|photos/],
];

/**
 * Too few offerings, or copy that points to a page that does not exist, for the one repair by the AI.
 * The place is named when that list alone can be written again; "site …" asks for the whole website.
 */
export function offerProblems(
  pages: { slug?: string; sections: AnySection[] }[],
  ctx: Parameters<typeof offerRule>[0],
): string[] {
  const problems: string[] = [];
  const slugs = pages.map((p) => p.slug ?? 'home');
  pages.forEach((p, n) =>
    p.sections.forEach((s) => {
      if (s.type !== 'cta' && s.type !== 'contact') return;
      const { heading, text } = s as { heading?: string; text?: string };
      for (const [says, has] of PAGE_WORDS) {
        const said = says.exec(`${heading ?? ''} ${text ?? ''}`)?.[0];
        if (said && !slugs.some((slug) => has.test(slug)))
          problems.push(
            `${slugs[n]} / ${s.type}: the text sends visitors to a "${said}", which this website does not have`,
          );
      }
    }),
  );
  const rule = offerRule(ctx);
  if (!rule || rule.onlyNamed) return problems;
  const full = fullList(pages, rule.kind);
  if (!full) return problems;
  const items = itemsOf(full.section);
  const where = `${slugs[full.page]} / ${full.section.type}`;
  if (rule.kind === 'services') {
    if (items.length < MIN_SERVICES)
      problems.push(
        `${where}: only ${items.length} services; describe at least ${MIN_SERVICES}, the owner's own first, then typical services of this trade as suggested items${examples(rule, items)}`,
      );
    return problems;
  }
  const have = distinctProducts(items).length;
  if (have >= MIN_PRODUCTS) return problems;
  // A long list belongs on a page of its own and is a catalog: only a whole rewrite can move it there
  const inPlace = full.section.type === 'catalog' && (full.page > 0 || pages.length === 1);
  problems.push(
    `${inPlace ? where : 'site products'}: only ${have} different products; list ten to twelve in one catalog${inPlace ? '' : ' on a products page'}, each product once, the owner's own first, then typical products of this trade as suggested items${examples(rule, items)}`,
  );
  return problems;
}

const examples = (rule: OfferRule, items: { title: string }[]) => {
  const names = missingOffers(rule, items)
    .slice(0, MIN_PRODUCTS)
    .map((o) => o.title);
  return names.length ? `, such as ${names.join(', ')}` : '';
};

/**
 * A heading that says only "goods", such as "Everyday goods from each hardware range": nothing in it
 * names a product, so it tells the visitor nothing.
 */
export const isFillerHeading = (heading: string) =>
  /\b(?:each|every|all|various|different|everyday|daily)\b.*\b(?:goods|items|products|ranges?|needs|categor(?:y|ies))\b|\b(?:full|complete|wide|whole|entire) (?:product )?(?:range|list|selection|catalogue?)\b/iu.test(
    heading,
  );

/** A heading made of the list's own categories or first products: "Fasteners, hand tools and plumbing". */
export function namedHeading(items: { title: string; category?: string }[]): string | null {
  const categories = [...new Set(items.flatMap((i) => (i.category ? [i.category.trim()] : [])))];
  const names = (categories.length >= 2 ? categories : items.map((i) => i.title)).filter(
    (n) => !/\b(?:and|&|,)\b/iu.test(n) && n.split(/\s+/).length <= 3,
  );
  if (names.length < 2) return null;
  const [first, ...rest] = names
    .slice(0, 3)
    .map((n, i) => (i && !/^[A-Z]{2}/.test(n) ? n[0]!.toLowerCase() + n.slice(1) : n));
  return `${[first, ...rest.slice(0, -1)].join(', ')} and ${rest.at(-1)}`;
}

/**
 * The owner's own list with every product once. A name that another one already covers goes ("Bolts"
 * beside "Nut bolts"); two that only overlap both stay, because the owner named both.
 */
export function ownOnce<T extends { title: string }>(items: T[]): T[] {
  let left = [...items];
  for (let i = left.length - 1; i >= 0; i--) {
    const others = new Set(left.flatMap((o, n) => (n === i ? [] : productParts(o.title))));
    if (productParts(left[i]!.title).every((p) => others.has(p))) left = left.filter((_, n) => n !== i);
  }
  return left;
}
