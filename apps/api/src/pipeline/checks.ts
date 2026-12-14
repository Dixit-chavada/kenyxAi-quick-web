import {
  asciiDigits,
  ASSET_KEY,
  imageKeysIn,
  sectionTexts,
  websiteSpecSchema,
  ICON_KEYS,
  MOCKUP_KINDS,
  type DraftSection,
  type OpsKind,
  type MockupKind,
  type IconKey,
  type SiteSection,
  type TemplateKey,
  type WebsiteDraft,
  type WebsitePlan,
  type WebsiteSpec,
} from '@kenyx/shared';
import type { Fact } from './prompts.ts';

export interface CheckContext {
  businessName: string;
  facts: Fact[];
  /** A business that does not exist yet: it can claim no track record at all */
  startup?: boolean;
  /** An idea for a digital product: no users, ratings, downloads or partners either */
  idea?: boolean;
  /** Names of other owners and businesses from the same meeting. They must never appear here. */
  foreignNames: string[];
}

/**
 * Claims that damage trust when invented. Each is allowed only if the owner's own facts
 * mention the same idea. Deliberately strict: losing a sentence is cheaper than a false claim.
 */
const CLAIMS: { label: string; pattern: RegExp }[] = [
  {
    label: 'certification',
    pattern:
      /certifi|accredit|licen[sc]ed|\bISO\b|\bBIS\b|hallmark|પ્રમાણિત|સર્ટિફ|હોલમાર્ક|प्रमाणित|सर्टिफ|हॉलमार्क/iu,
  },
  { label: 'award', pattern: /award|prize|પુરસ્કાર|એવોર્ડ|पुरस्कार|अवॉर्ड/iu },
  {
    label: 'company history',
    pattern:
      /\bsince\b|established|founded|decades?|generations?|heritage|years? of|\d+\s*\+?\s*years?|વર્ષો|વર્ષ|પેઢી|સ્થાપ|वर्षों|साल|पीढ़ी|स्थाप/iu,
  },
  {
    label: 'testimonial or customer claim',
    pattern:
      /testimonial|trusted by|our clients say|customers (?:love|trust)|thousands? of|hundreds? of|satisfied (?:clients|customers)|happy (?:clients|customers)|હજારો|સંતુષ્ટ ગ્રાહક|हज़ारों|हजारों|संतुष्ट ग्राहक/iu,
  },
  {
    label: 'superlative',
    pattern:
      /\bleading\b|\bbest\b|number one|\bno\.? ?1\b|largest|top-rated|world-class|renowned|award-winning|unmatched|unrivalled|finest|શ્રેષ્ઠ|અગ્રણી|સૌથી|सर्वश्रेष्ठ|अग्रणी|सबसे/iu,
  },
  { label: 'guarantee', pattern: /guarante|warrant|100 ?%|ગેરંટી|ગેરેંટી|વોરંટી|गारंटी|वारंटी/iu },
  {
    label: 'staff or facility',
    pattern:
      /state-of-the-art|cutting-edge|(?:expert|experienced|skilled|qualified|dedicated) (?:team|staff|engineers|craftsmen|technicians|professionals)|અનુભવી|कुशल|अनुभवी/iu,
  },
];
const ICONS = new Set<string>(ICON_KEYS);

/** Sections that may hold items the AI added as typical offerings. */
export const SUGGESTABLE = new Set(['services', 'products', 'catalog']);
/** Sections the AI may add whole, to complete a site when the owner said little. */
export const ADDABLE = new Set([
  'about',
  'services',
  'products',
  'catalog',
  'process',
  'differentiators',
  'faq',
  'industries',
  'materials',
  'technologies',
]);
/** At most this many whole sections added by the AI in one website. */
export const MAX_ADDED_SECTIONS = 7;
/** At most this many suggested items in one website; a person confirms each of them. */
export const MAX_SUGGESTED = 8;
const PRICE =
  /₹|\$|€|£|\brs\.?(?=\s|\d|$)|\binr\b|\brupees?\b|\blakhs?\b|\bcrores?\b|\bpric(?:e|es|ed|ing)\b|\bcosts?\b|\bcheap|\bdiscount|\bfree\b|\bemi\b|\baffordabl|\blowest\b|\bbargain/iu;
// "We review your drawing" is fine; "reviews" and "customer review" are not.
const RATING =
  /\brat(?:ed|ing|ings)\b|\breviews\b|\b(?:customer|client|online|google|star|good|great|positive) reviews?\b|\bstars?\b|\btestimonial/iu;
const QUALITY =
  /\bgenuine\b|\boriginal\b|\bauthori[sz]ed\b|\bofficial\b|\bsame[- ]day\b|\binstant\b|\bquick(?:est)?\b|\bfast(?:est)?\b|\bpremium\b|\bhigh[- ]quality\b|\btop\b|\bexpert/iu;
const DELIVERY =
  /\bon[- ]time\b|\btimely\b|\bturnaround\b|\bnext[- ]day\b|\bexpress\b|\bwithin (?:a |one |two |three |few |\w+ )?(?:hours?|days?|weeks?)\b|\b(?:fast|quick|prompt) (?:delivery|dispatch|service)/iu;
/** What a business that has not opened yet can never say about itself. */
const TRACK_RECORD =
  /\bsince\b|\bestablished\b|\byears? (?:of|in) (?:business|experience|service)\b|\btrusted\b|\breviews?\b|\btestimonials?\b|\bawards?\b|\baward-winning\b|\bour work\b|\bpast (?:projects|work|customers|clients)\b|\b(?:projects|orders) (?:completed|delivered)\b|\b(?:happy|satisfied|loyal|regular) (?:customers|clients)\b|\bour (?:customers|clients) (?:say|love|trust|include)\b|\bhave (?:served|delivered|completed|helped)\b|\b(?:hundreds|thousands) of\b/iu;
/** What a product that does not exist yet can never say: an audience, rankings, downloads, partners. */
const AUDIENCE =
  /\b(?:downloads?|downloaded|installs?|installed)\b|\b(?:users|players|members|subscribers|fans|visitors|readers) (?:love|trust|already|across|every)\b|\b(?:millions?|lakhs?|thousands?|crores?|hundreds?) of\b|\b(?:our|official) (?:partners?|sponsors?)\b|\bpartnered\b|\bin partnership with\b|\bsponsored by\b|\b(?:app|play) store\b|\branked\b|\bchart-topping\b|\bmost popular\b/iu;
/** Real players and leagues have no place in made-up sample screens. */
const REAL_SPORT =
  /\b(?:kohli|tendulkar|dhoni|bumrah|jadeja|pandya|ashwin|babar|stokes|warner|cummins|starc|williamson|rabada|messi|ronaldo|neymar|mbapp[eé]|ipl|bcci|icc|fifa|uefa|premier league)\b/iu;
const EXPERIENCE = /\byears?\b|\blong time\b|\bexperienced?\b|\bveteran\b|\bestablished\b/iu;
const CLIENTS =
  /\b(?:our|the) (?:clients|customers|buyers) include\b|\b(?:clients|customers|companies) (?:such as|like)\b|\bworked with\b|\bsupplier (?:to|for)\b|\bsupplying to\b|\bpartnered with\b|\btrusted\b/iu;
/** Names a suggestion may not bring in: well-known brands, and words shaped like product names. */
const BRANDS =
  /\b(?:haas|mazak|dmg|mori|fanuc|okuma|doosan|makino|hurco|heidenhain|jyoti|lmw|bfw|micromatic|mitsubishi|hitachi|kennametal|sandvik|iscar|mitutoyo|taegutec|apple|iphone|ipad|macbook|imac|dell|hp|hewlett|lenovo|thinkpad|asus|acer|msi|samsung|sony|playstation|xbox|nintendo|microsoft|windows|intel|amd|nvidia|geforce|radeon|lg|epson|canon|xerox|logitech|seagate|sandisk|kingston|toshiba|panasonic|philips|bosch|siemens|whirlpool|godrej|voltas|daikin|havells|bajaj|tata|reliance|jio|airtel|vodafone|realme|xiaomi|redmi|oppo|vivo|oneplus|nokia|motorola|google|pixel|honda|maruti|suzuki|hyundai|toyota|mahindra|yamaha|tvs|tanishq|titan|nike|adidas|puma|amul|nestle|cadbury)\b/giu;
/** iPhone, MacBook, ThinkPad: a capital inside a word marks a product or brand name. */
const PRODUCT_NAME = /\b[A-Za-z]*[a-z][A-Z][A-Za-z]*\b/gu;

/** The websites are in English; any Indian script means something was left untranslated. */
export const NOT_ENGLISH = /[\u0900-\u0DFF]/;
const CONTACT = /[\w.+-]+@[\w-]+\.\w+|https?:|www\.|(?:\+?\d[\s-]?){8,}/iu;
const numbersIn = (s: string) =>
  (asciiDigits(s).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));

const supportedText = (ctx: CheckContext) => [ctx.businessName, ...ctx.facts.map((f) => f.value)].join('\n');

/** Returns what is wrong with one piece of text, or an empty list. */
export function textProblems(text: string, ctx: CheckContext): string[] {
  const supported = supportedText(ctx);
  const problems: string[] = [];
  if (NOT_ENGLISH.test(text)) problems.push('is not written in English');
  if (CONTACT.test(text)) problems.push('contains contact details or a link');
  const known = new Set(numbersIn(supported));
  for (const n of new Set(numbersIn(text)))
    if (!known.has(n)) problems.push(`number "${n}" is not in the facts`);
  for (const c of CLAIMS) {
    if (c.pattern.test(text) && !c.pattern.test(supported)) problems.push(`unsupported ${c.label}`);
  }
  const lower = text.toLowerCase();
  const own = supported.toLowerCase();
  for (const name of ctx.foreignNames) {
    const n = name.trim().toLowerCase();
    if (n.length >= 3 && lower.includes(n) && !own.includes(n))
      problems.push('mentions another business from the meeting');
  }
  return problems;
}

/**
 * A suggested item is not a fact, so it is held to more than the usual checks: no number at all,
 * no brand or product name the owner did not say, no price, rating or quality claim.
 */
export function suggestionProblems(text: string, ctx: CheckContext): string[] {
  const problems = textProblems(text, ctx);
  const own = supportedText(ctx);
  const supported = own.toLowerCase();
  // Each rule gives way only when the owner's own words say the same kind of thing.
  const unsaid = (pattern: RegExp) => pattern.test(text) && !pattern.test(own);
  if (unsaid(PRICE)) problems.push('a suggested item mentions a price or offer');
  if (unsaid(RATING)) problems.push('a suggested item mentions ratings or reviews');
  if (unsaid(QUALITY)) problems.push('a suggested item makes a quality claim');
  if (unsaid(DELIVERY)) problems.push('AI-written text promises a delivery time');
  if (unsaid(CLIENTS)) problems.push('AI-written text names or claims clients');
  if (unsaid(EXPERIENCE)) problems.push('AI-written text claims experience or years');
  // A business that has not opened has no track record, whatever else was said.
  if (ctx.startup && TRACK_RECORD.test(text)) problems.push('a new business cannot claim a track record');
  if (ctx.idea && unsaid(AUDIENCE))
    problems.push('a product that has not launched cannot claim users, downloads, rankings or partners');
  const names = [...text.matchAll(BRANDS), ...text.matchAll(PRODUCT_NAME)].map((m) => m[0]);
  for (const m of new Set(names))
    if (!supported.includes(m.toLowerCase()))
      problems.push(`a suggested item names "${m}", which the owner did not mention`);
  return [...new Set(problems)];
}

/**
 * One cell of a sample screen. Made-up numbers such as scores are expected here, so numbers are not
 * checked against the facts; everything else a sample could pass off as real is.
 */
export function mockupProblems(text: string, ctx: CheckContext): string[] {
  const own = supportedText(ctx);
  const unsaid = (pattern: RegExp) => pattern.test(text) && !pattern.test(own);
  const problems: string[] = [];
  if (NOT_ENGLISH.test(text)) problems.push('is not written in English');
  if (CONTACT.test(text)) problems.push('contains contact details or a link');
  if (unsaid(PRICE)) problems.push('a sample screen shows a price');
  if (unsaid(RATING)) problems.push('a sample screen shows ratings or reviews');
  if (unsaid(CLIENTS) || unsaid(AUDIENCE)) problems.push('a sample screen claims an audience or partners');
  if (unsaid(REAL_SPORT)) problems.push('a sample screen names a real player or league');
  if ([...text.matchAll(BRANDS)].some((m) => !own.toLowerCase().includes(m[0].toLowerCase())))
    problems.push('a sample screen names a brand');
  for (const c of CLAIMS.filter((x) => x.label !== 'company history'))
    if (c.pattern.test(text) && !c.pattern.test(own)) problems.push(`unsupported ${c.label}`);
  const lower = text.toLowerCase();
  for (const name of ctx.foreignNames) {
    const n = name.trim().toLowerCase();
    if (n.length >= 3 && lower.includes(n) && !own.toLowerCase().includes(n))
      problems.push('mentions another business from the meeting');
  }
  return problems;
}

/** "mockup_scores" and the like: a sample screen as the AI writes it. */
export const mockupKind = (type: string): MockupKind | null => {
  const kind = type.startsWith('mockup_') ? type.slice(7) : '';
  return (MOCKUP_KINDS as readonly string[]).includes(kind) ? (kind as MockupKind) : null;
};
/** A row of a sample screen: cells separated by "|". */
export const mockupCells = (row: string) =>
  row
    .split('|')
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 6);
/** At most this many sample screens in one website, and at least this many for an idea. */
export const MAX_MOCKUPS = 3;
export const MIN_MOCKUPS = 2;

/** The warning that lists suggested items for the reviewer. */
export const suggestedWarning = (titles: string[]) =>
  `Added by AI, please confirm before approving: ${titles.map((t) => `“${t}”`).join(', ')}.`;

/** A short list of what makes a site feel complete, whatever the owner said. */
const EXTRAS = ['process', 'catalog', 'industries', 'materials', 'technologies', 'differentiators', 'faq'];
const sentences = (s: string) => s.split(SENTENCE_BREAK).filter((x) => x.trim()).length;
type AnySection = DraftSection | SiteSection;
/** The smallest site worth showing an owner: deep, complete, with a clear next step. */
export const MIN_SECTIONS = 9;
export function depthProblems(pages: { sections: AnySection[] }[], idea = false): string[] {
  const all = pages.flatMap((p) => p.sections);
  const problems: string[] = [];
  if (idea) {
    const screens = all.filter((s) => s.type === 'mockup' || s.type.startsWith('mockup_')).length;
    if (screens < MIN_MOCKUPS)
      problems.push(
        `site depth: add at least ${MIN_MOCKUPS - screens} more sample screen${MIN_MOCKUPS - screens > 1 ? 's' : ''} (mockup_${MOCKUP_KINDS.join(', mockup_')})`,
      );
  }
  if (all.length < MIN_SECTIONS)
    problems.push(`site depth: the website has ${all.length} sections; write at least ${MIN_SECTIONS}`);
  const about = all.find((s) => s.type === 'about');
  if (!about || !('paragraphs' in about) || about.paragraphs.length < 2)
    problems.push('site depth: add an about section of two or three paragraphs');
  const offers = all.filter((s) => s.type === 'services' || s.type === 'products');
  if (!offers.length && !all.some((s) => s.type === 'catalog'))
    problems.push('site depth: add a services or products section');
  for (const s of offers)
    if ('items' in s)
      for (const i of s.items)
        if (sentences(i.description) < 3)
          problems.push(`site depth: describe "${i.title}" in three to five sentences`);
  const extras = new Set(all.map((s) => s.type).filter((t) => EXTRAS.includes(t)));
  if (extras.size < 4)
    problems.push(
      `site depth: add at least ${4 - extras.size} more of: how we work (process), capabilities (catalog), industries we can serve, materials, technologies and tools, why work with us (differentiators), questions (faq)`,
    );
  const faq = all.find((s) => s.type === 'faq');
  if (!faq) problems.push('site depth: add a questions section of six to eight questions');
  else if ('items' in faq && (faq.items.length < 6 || faq.items.length > 8))
    problems.push('site depth: give the questions section six to eight questions');
  if (!all.some((s) => s.type === 'cta'))
    problems.push('site depth: add a call-to-action band between sections');
  if (!all.some((s) => s.type === 'contact')) problems.push('site depth: end with a contact section');
  return problems;
}

export function checkDraft(draft: WebsiteDraft, ctx: CheckContext): string[] {
  const ids = new Set(ctx.facts.map((f) => f.id));
  const problems: string[] = [];
  let suggested = 0;
  let added = 0;
  for (const page of draft.pages) {
    // Everything the AI wrote is held to the strict rules; the owner's own words always pass them.
    const report = (where: string, text: string) =>
      suggestionProblems(text, ctx).forEach((p) => problems.push(`${page.slug} / ${where}: ${p}`));
    report('seo', `${page.seo_title}\n${page.seo_description}`);
    report('nav', page.nav_label);
    for (const s of page.sections) {
      if (mockupKind(s.type)) {
        const where = `${page.slug} / ${s.type}`;
        if (!ctx.idea) problems.push(`${where}: sample screens are only for an idea for a digital product`);
        if ('heading' in s) report(s.type, s.heading);
        if ('labels' in s)
          for (const row of s.labels)
            for (const cell of mockupCells(row))
              mockupProblems(cell, ctx).forEach((p) => problems.push(`${where}: "${cell}": ${p}`));
        continue;
      }
      sectionTexts(s).forEach((text) => report(s.type, text));
      const whole = 'suggested' in s && s.suggested === true;
      if (whole) {
        added++;
        const where = `${page.slug} / ${s.type}`;
        if (!ADDABLE.has(s.type)) problems.push(`${where}: this kind of section cannot be added by AI`);
        const anchored =
          s.fact_ids.some((f) => ids.has(f)) ||
          ('items' in s && s.items.some((i) => i.fact_ids.some((f) => ids.has(f))));
        if (!anchored) problems.push(`${where}: an added section must cite the fact it follows from`);
        continue;
      }
      if ('items' in s) {
        for (const i of s.items) {
          const where = `${page.slug} / ${s.type}: "${i.title}"`;
          const cited = i.fact_ids.some((f) => ids.has(f));
          if (!i.suggested) {
            if (!cited) problems.push(`${where} cites no valid fact`);
            continue;
          }
          suggested++;
          if (!SUGGESTABLE.has(s.type))
            problems.push(
              `${where} is suggested, but only services, products and catalog may hold suggestions`,
            );
          if (!cited) problems.push(`${where} is suggested but cites no fact it expands on`);
          for (const text of [i.title, i.description])
            suggestionProblems(text, ctx).forEach((p) => problems.push(`${where}: ${p}`));
        }
      }
    }
  }
  if (suggested > MAX_SUGGESTED)
    problems.push(`${suggested} suggested items; at most ${MAX_SUGGESTED} are allowed in one website`);
  if (added > MAX_ADDED_SECTIONS)
    problems.push(`${added} added sections; at most ${MAX_ADDED_SECTIONS} are allowed in one website`);
  problems.push(...depthProblems(draft.pages, ctx.idea));
  return [...new Set(problems)];
}

const clip = (s: string, max: number) => {
  const text = s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
};

const SENTENCE_BREAK = /(?<=[.!?।])\s+/u;

const FALLBACK: Record<string, string> = {
  home: 'Home',
  about: 'About',
  services: 'Services',
  products: 'Products',
  catalog: 'What we offer',
  industries: 'Who we serve',
  process: 'How we work',
  differentiators: 'Why work with us',
  faq: 'Questions',
  materials: 'Materials we work with',
  technologies: 'Technologies we work with',
  cta: 'Let us talk',
  gallery: 'Gallery',
  contact: 'Contact',
  contactText: 'Get in touch to discuss what you need.',
};

/**
 * Turns a draft into a spec that is safe to store: whatever is still unsupported after the
 * repair round is removed, lengths are enforced, and the strict schema has the last word.
 */
export function buildSpec(
  draft: WebsiteDraft,
  plan: WebsitePlan,
  ctx: CheckContext,
  options: { phone: string | null },
): { spec: WebsiteSpec; removed: string[]; suggested: string[] } {
  const removed: string[] = [];
  const suggested: string[] = [];
  const words = FALLBACK;
  const lead = ctx.facts.find((f) => !NOT_ENGLISH.test(f.value));
  const factIds = new Set(ctx.facts.map((f) => f.id));
  const images = new Map(plan.images.map((i) => [i.asset_key, i]));
  const keepIds = (ids: string[]) => ids.filter((i) => factIds.has(i));
  const image = (k: string | null) => (k && images.has(k) ? k : null);

  // Everything the AI wrote is held to the strict rules; the owner's own words always pass them.
  /** Keeps the sentences that pass the checks. */
  const clean = (text: string | null, max: number): string | null => {
    if (!text) return null;
    const kept = text.split(SENTENCE_BREAK).filter((sentence) => {
      const problems = suggestionProblems(sentence, ctx);
      if (problems.length) removed.push(`Removed unsupported text (${problems.join('; ')}).`);
      return !problems.length;
    });
    return clip(kept.join(' '), max) || null;
  };
  /** For short strings, where losing half of it makes no sense. */
  const whole = (text: string | null, max: number): string | null => {
    if (!text) return null;
    const problems = suggestionProblems(text, ctx);
    if (!problems.length) return clip(text, max) || null;
    removed.push(`Removed unsupported text (${problems.join('; ')}).`);
    return null;
  };
  let addedSections = 0;
  let screens = 0;
  // A sample screen illustrates the idea itself when it cites nothing more specific.
  const ideaFact = ctx.facts.find((f) => f.field === 'description') ?? ctx.facts[0];

  /** A sample screen: made-up rows, kept only for an idea, always flagged for a person to confirm. */
  const screen = (s: DraftSection, kind: MockupKind): unknown => {
    if (!ctx.idea) {
      removed.push('Removed a sample screen: only an idea for a digital product has one.');
      return null;
    }
    if (screens >= MAX_MOCKUPS || !('labels' in s)) return null;
    const rows = s.labels.flatMap((label) => {
      // A value that changes over time is written "a→b→c"; "->" is accepted and normalised.
      const cells = mockupCells(label).map((c) => clip(c.replace(/\s*(?:->|→)\s*/g, '→'), 80));
      const problems = cells.flatMap((c) => mockupProblems(c, ctx));
      if (problems.length) {
        removed.push(`Removed a sample row (${[...new Set(problems)].join('; ')}).`);
        return [];
      }
      return cells.length ? [cells] : [];
    });
    const enough = kind === 'scores' ? rows.filter((r) => r.length >= 4) : rows;
    if (enough.length < (kind === 'table' || kind === 'dashboard' ? 3 : 2)) return null;
    const heading = whole(s.heading, 120) ?? 'Sample screen';
    const cited = keepIds(s.fact_ids);
    screens++;
    suggested.push(`sample screen ${heading}`);
    return {
      type: 'mockup',
      kind,
      heading,
      rows: enough.slice(0, 8),
      fact_ids: cited.length ? cited : ideaFact ? [ideaFact.id] : [],
      suggested: true,
    };
  };

  const section = (s: DraftSection): unknown => {
    const kind = mockupKind(s.type);
    if (kind) return screen(s, kind);
    let fact_ids = keepIds(s.fact_ids);
    if (s.type === 'hero') {
      return {
        type: s.type,
        eyebrow: whole(s.eyebrow, 80),
        headline: whole(s.headline, 140) ?? clip(ctx.businessName, 140),
        subheadline: clean(s.subheadline, 320) ?? clip(lead?.value ?? ctx.businessName, 320),
        image_key: image(s.image_key),
        fact_ids,
      };
    }
    // A whole section the AI added to complete the site: allowed for some kinds, tied to the fact it
    // follows from, limited in number, and flagged for a person to confirm.
    // Only kinds of section that may be added carry the flag; on others it is ignored.
    const wantsAdded = ADDABLE.has(s.type) && 'suggested' in s && s.suggested === true;
    if (wantsAdded) {
      const anchors = [...fact_ids, ...('items' in s ? s.items.flatMap((i) => keepIds(i.fact_ids)) : [])];
      const why = !anchors.length
        ? 'it follows from no fact'
        : addedSections >= MAX_ADDED_SECTIONS
          ? 'too many added sections'
          : null;
      if (why) {
        removed.push(`Removed an added ${s.type} section (${why}).`);
        return null;
      }
      fact_ids = [...new Set(anchors)];
    }
    const flag = wantsAdded ? { suggested: true as const } : {};
    const heading = whole(s.heading, 120) ?? words[s.type]!;
    const built = ((): Record<string, unknown> | null => {
      switch (s.type) {
        case 'about': {
          const paragraphs = s.paragraphs
            .map((p) => clean(p, 900))
            .filter((p) => p !== null)
            .slice(0, 5);
          return paragraphs.length
            ? { type: s.type, heading, paragraphs, image_key: image(s.image_key), fact_ids }
            : null;
        }
        case 'services':
        case 'products':
        case 'catalog':
        case 'process':
        case 'differentiators':
        case 'faq': {
          const offers = SUGGESTABLE.has(s.type);
          const items = s.items.flatMap((i) => {
            const ids = keepIds(i.fact_ids);
            // Unknown icon names and image keys are dropped, never passed on.
            const icon = offers && i.icon && ICONS.has(i.icon) ? (i.icon as IconKey) : null;
            const picture = s.type === 'catalog' ? image(i.image_key || null) : null;
            const extra = { ...(icon ? { icon } : {}), ...(picture ? { image_key: picture } : {}) };
            const title = whole(i.title, 120);
            const description = clean(i.description, 600);
            // In an added section the section carries the flag and the fact it follows from.
            if (wantsAdded)
              return title && description ? [{ title, description, fact_ids: ids, ...extra }] : [];
            if (i.suggested) {
              // Kept whole or not at all: a suggestion is never trimmed into something else.
              const problems = !offers
                ? ['suggestions are not allowed in this section']
                : !ids.length
                  ? ['it expands on no fact']
                  : suggested.length >= MAX_SUGGESTED
                    ? ['too many suggestions']
                    : [i.title, i.description].flatMap((t) => suggestionProblems(t, ctx));
              if (problems.length) {
                removed.push(
                  `Removed suggested item “${clip(i.title, 60)}” (${[...new Set(problems)].join('; ')}).`,
                );
                return [];
              }
              suggested.push(clip(i.title, 120));
              return [
                {
                  title: clip(i.title, 120),
                  description: clip(i.description, 600),
                  fact_ids: ids,
                  suggested: true,
                  ...extra,
                },
              ];
            }
            if (!ids.length) removed.push('Removed an item that cited no fact.');
            return title && description && ids.length
              ? [{ title, description, fact_ids: ids, ...extra }]
              : [];
          });
          if (!items.length) return null;
          if (s.type === 'catalog')
            return { type: s.type, heading, intro: clean(s.intro, 400), items: items.slice(0, 12), fact_ids };
          return s.type === 'services' || s.type === 'products'
            ? {
                type: s.type,
                heading,
                intro: clean(s.intro, 400),
                items: items.slice(0, 12),
                image_key: image(s.image_key),
                fact_ids,
              }
            : { type: s.type, heading, items: items.slice(0, 8), fact_ids };
        }
        case 'industries':
        case 'materials':
        case 'technologies': {
          const labels = s.labels
            .map((l) => whole(l, 120))
            .filter((l) => l !== null)
            .slice(0, 16);
          return labels.length && fact_ids.length ? { type: s.type, heading, labels, fact_ids } : null;
        }
        case 'gallery': {
          // A business that has not opened has no past work to show.
          if (ctx.startup) {
            removed.push('Removed a gallery: a new business has no past work to show.');
            return null;
          }
          const image_keys = [...new Set(s.image_keys)].filter((k) => images.has(k)).slice(0, 8);
          return image_keys.length ? { type: s.type, heading, image_keys, fact_ids } : null;
        }
        case 'cta':
        case 'contact':
          return { type: s.type, heading, text: clean(s.text, 400) ?? words.contactText, fact_ids };
        default:
          // Sample screens are built above
          return null;
      }
    })();
    if (!built) return null;
    if (wantsAdded) {
      addedSections++;
      suggested.push(`section ${heading}`);
    }
    return { ...built, ...flag };
  };

  const slugs = new Set<string>();
  const pages = draft.pages.slice(0, 5).flatMap((p, index) => {
    let slug =
      index === 0
        ? 'home'
        : p.slug
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^[^a-z]+|-+$/g, '')
            .slice(0, 40);
    if (!slug || slugs.has(slug)) slug = `page-${index + 1}`;
    slugs.add(slug);
    const sections = p.sections
      .map(section)
      .filter((s) => s !== null)
      .slice(0, 12);
    if (index === 0 && (sections[0] as DraftSection | undefined)?.type !== 'hero') {
      sections.unshift({
        type: 'hero',
        eyebrow: null,
        headline: clip(ctx.businessName, 140),
        subheadline: clip(lead?.value ?? ctx.businessName, 320),
        image_key: image('hero_main'),
        fact_ids: lead ? [lead.id] : [],
      });
    }
    if (!sections.length) return [];
    return [
      {
        slug,
        nav_label: whole(p.nav_label, 40) ?? words[slug] ?? words.about!,
        seo_title: whole(p.seo_title, 70) ?? clip(ctx.businessName, 70),
        seo_description: clean(p.seo_description, 170) ?? clip(lead?.value ?? ctx.businessName, 170),
        sections,
      },
    ];
  });

  if (pages[0]) {
    if (ctx.idea) screenFirst(pages);
    else {
      const panel = opsSection(pages, plan.template_key, ctx);
      if (panel) placeOps(pages[0].sections, panel);
    }
  }

  const used = new Set(imageKeysIn(pages.flatMap((p) => p.sections as DraftSection[])));
  // The footer shows the owner's own description and area, never anything written for them.
  const own = (field: string) =>
    ctx.facts.filter((f) => f.field === field && !textProblems(f.value, ctx).length).map((f) => f.value);
  const summary = own('description')
    .map((d) => clean(d, 300))
    .find((d) => d !== null);
  const area = [...new Set(own('locations'))].join(' · ');
  const profile =
    summary || area ? { profile: { summary: summary ?? null, area: area ? clip(area, 160) : null } } : {};
  const spec = websiteSpecSchema.parse({
    schema_version: 1,
    business_name: clip(ctx.businessName, 160),
    theme: { template_key: plan.template_key, palette: plan.palette, hero_layout: plan.hero_layout },
    contact: { phone: options.phone },
    ...profile,
    images: Object.fromEntries(
      [...images]
        .filter(([k]) => used.has(k))
        .map(([k, i]) => [k, { alt: clip(i.alt_text, 250) || clip(i.purpose, 250) }]),
    ),
    pages,
  });
  return { spec, removed: [...new Set(removed)], suggested };
}

type Built = Record<string, unknown> & { type: string };
/** Sections that may make room on a full page; the hero, contact and sample screens stay. */
const spare = (s: Built) => !['hero', 'contact', 'mockup', 'ops'].includes(s.type);
const ensureRoom = (sections: unknown[]) => {
  if (sections.length < 12) return true;
  const list = sections as Built[];
  const i = list.findLastIndex(spare);
  if (i < 0) return false;
  sections.splice(i, 1);
  return true;
};

/** An idea's home page shows a live-looking sample screen near the top, never only on a subpage. */
function screenFirst(pages: { sections: unknown[] }[]) {
  const home = pages[0]!.sections as Built[];
  const at = home.findIndex((s) => s.type === 'mockup');
  if (at >= 0 && at <= 2) return;
  if (at < 0 && home.length >= 12 && !home.some(spare)) return;
  let found: Built | undefined;
  if (at > 2) found = home.splice(at, 1)[0];
  else
    for (const p of pages.slice(1)) {
      const i = (p.sections as Built[]).findIndex((s) => s.type === 'mockup');
      if (i >= 0) {
        found = (p.sections as Built[]).splice(i, 1)[0];
        break;
      }
    }
  if (!found || !ensureRoom(home)) return;
  home.splice(Math.min(1, home.length), 0, found);
  // A page left with nothing on it is dropped
  for (let i = pages.length - 1; i > 0; i--) if (!pages[i]!.sections.length) pages.splice(i, 1);
}

const LOGISTICS =
  /\b(?:logistics?|transport(?:ers?|ation)?|courier|cargo|freight|movers|packers|delivery service)\b/iu;
const MACHINING = /\b(?:cnc|vmc|machin\w*|lathe|milling|turning|fabricat\w*|engineering works?|job work)\b/iu;
const FOOD =
  /\b(?:wafers?|namkeens?|snacks?|bakery|dairy|masala|spices?|food processing|flour|oil mill|farsan)\b/iu;
const OPS_HEADINGS: Record<OpsKind, string> = {
  machining: 'Inside a sample job',
  production: 'How production flows',
  orders: 'How your order moves',
  pipeline: 'How a release ships',
  appointments: 'How booking works',
  route: 'How a delivery moves',
  workflow: 'How your work moves',
};

/** The kind of panel that shows this trade at work. */
export function opsKind(template: TemplateKey, facts: Fact[]): OpsKind {
  const own = facts
    .filter((f) => ['industry', 'description', 'products_services'].includes(f.field))
    .map((f) => f.value)
    .join('\n');
  if (LOGISTICS.test(own)) return 'route';
  if (FOOD.test(own)) return 'production';
  if (template === 'manufacturing') return MACHINING.test(own) ? 'machining' : 'production';
  if (template === 'technology') return 'pipeline';
  if (['retail', 'electronics', 'jewelry'].includes(template)) return 'orders';
  if (['healthcare', 'beauty', 'hospitality'].includes(template)) return 'appointments';
  return 'workflow';
}

/**
 * The animated "how work moves" panel for a business that exists or is being started, labelled with
 * the site's own process steps or services where it has them. Written entirely in code.
 */
export function opsSection(
  pages: { sections: unknown[] }[],
  template: TemplateKey,
  ctx: CheckContext,
): Built | null {
  const all = pages.flatMap((p) => p.sections as Built[]);
  const titles = (types: string[]) => {
    const s = all.find((x) => types.includes(x.type) && Array.isArray(x.items));
    const items = (s?.items ?? []) as { title: string }[];
    return { titles: items.map((i) => clip(i.title, 40)), ids: (s?.fact_ids ?? []) as string[] };
  };
  const process = titles(['process']);
  const offers = titles(['services', 'products', 'catalog']);
  const kind = opsKind(template, ctx.facts);
  const said = (re: RegExp) => ctx.facts.some((f) => re.test(f.value));
  const pick = (list: string[], min: number, max: number, fallback: string[]) =>
    list.length >= min ? list.slice(0, max) : fallback;
  const steps = ((): string[] => {
    switch (kind) {
      case 'machining':
        return pick(offers.titles, 2, 3, ['Machine A', 'Machine B', 'Machine C']);
      case 'production':
        return pick(process.titles, 3, 5, [
          'Raw material',
          'Processing',
          'Quality check',
          'Packing',
          'Dispatch',
        ]);
      case 'orders':
        return said(/deliver|home delivery|courier|ship/i)
          ? ['Order received', 'Packed', 'Out for delivery', 'Delivered']
          : ['Order received', 'Packed', 'Ready', 'Handed over'];
      case 'pipeline':
        return ['Build', 'Test', 'Deploy'];
      case 'appointments':
        return pick(offers.titles, 2, 3, ['Appointment', 'Visit']);
      case 'route':
        return ['Picked up', 'In transit', 'Out for delivery', 'Delivered'];
      case 'workflow':
        return pick(
          process.titles,
          2,
          5,
          pick(offers.titles, 2, 4, ['Enquiry', 'Discussion', 'Work', 'Handover']),
        );
    }
  })();
  const ids = [...new Set([...process.ids, ...offers.ids])].filter((id) =>
    ctx.facts.some((f) => f.id === id),
  );
  const first = ctx.facts.find((f) => f.field === 'description') ?? ctx.facts[0];
  return {
    type: 'ops',
    kind,
    heading: OPS_HEADINGS[kind],
    steps,
    fact_ids: ids.length ? ids : first ? [first.id] : [],
  };
}

/** On the home page, after the services (or the about section), where a visitor sees it early. */
function placeOps(sections: unknown[], panel: Built) {
  // Only on a real page, and never at the cost of the business's own content
  if (sections.length < 3 || sections.length >= 12) return;
  const list = sections as Built[];
  let at = list.findIndex((s) => ['services', 'products', 'catalog'].includes(s.type));
  if (at < 0) at = list.findIndex((s) => s.type === 'about');
  sections.splice(at < 0 ? Math.min(1, list.length) : at + 1, 0, panel);
}

/**
 * Trades whose look is unmistakable. When the plan picked a generic template but the owner's own
 * words clearly name one of these trades, the trade's template is used instead.
 */
const TRADES: [TemplateKey, RegExp][] = [
  [
    'technology',
    /\b(?:software|it services?|it outsourcing|outsourcing|app development|web development|mobile apps?|saas|digital agency|ai integration|it company)\b/iu,
  ],
  [
    'electronics',
    /\b(?:computers?|laptops?|mobiles?|mobile phones?|smartphones?|electronics?|cctv|printers?|tablets?|playstations?|game consoles?|projectors?|it services?|networking)\b/iu,
  ],
  [
    'manufacturing',
    /\b(?:cnc|vmc|lathes?|machining|machined|fabrication|engineering works|machine shop|castings?|forgings?)\b/iu,
  ],
  [
    'automotive',
    /\b(?:garage|car repairs?|car service|bike repairs?|two[- ]wheelers?|motorcycles?|automobiles?|auto parts|tyres?|vehicle servic\w*)\b/iu,
  ],
  [
    'beauty',
    /\b(?:salons?|beauty|parlou?rs?|spas?|makeup|make-up|bridal|haircuts?|hair styling|nail art|mehndi)\b/iu,
  ],
];
const GENERIC = new Set<TemplateKey>(['general', 'retail', 'professional', 'electronics']);

/** The trade template the facts point to, when the plan chose a generic one. */
export function tradeTemplate(chosen: TemplateKey, facts: Fact[]): TemplateKey {
  if (!GENERIC.has(chosen)) return chosen;
  const core = facts.filter((f) => f.field === 'industry' || f.field === 'description').map((f) => f.value);
  const offers = facts.filter((f) => f.field === 'products_services').map((f) => f.value);
  for (const [template, pattern] of TRADES) {
    // The trade must be the business itself, not one item among many.
    const said = core.some((t) => pattern.test(t)) || offers.filter((t) => pattern.test(t)).length >= 2;
    if (said) return template;
  }
  return chosen;
}

/** Enforces stable keys, the configured maximum and a hero image. */
export function normalizePlan(plan: WebsitePlan, maxImages: number, ctx: CheckContext): WebsitePlan {
  const seen = new Set<string>();
  const images: WebsitePlan['images'] = [];
  for (const i of plan.images) {
    const asset_key = i.asset_key
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 40);
    if (!ASSET_KEY.test(asset_key) || seen.has(asset_key)) continue;
    seen.add(asset_key);
    const alt = textProblems(i.alt_text, ctx).length ? '' : clip(i.alt_text, 250);
    images.push({ ...i, asset_key, alt_text: alt || 'Illustrative image' });
  }
  const hero = images.findIndex((i) => i.asset_key === 'hero_main');
  if (hero > 0) images.unshift(...images.splice(hero, 1));
  if (hero === -1) {
    images.unshift({
      asset_key: 'hero_main',
      purpose: 'homepage hero',
      visual_description: `A typical scene from this trade: ${plan.visual_direction}`,
      alt_text: 'Illustrative image',
      aspect_ratio: '16:9',
      style: 'realistic commercial photography',
    });
  }
  return {
    ...plan,
    // An idea for a digital product is a technology product, whatever trade it is about.
    template_key: ctx.idea ? 'technology' : tradeTemplate(plan.template_key, ctx.facts),
    images: images.slice(0, maxImages),
  };
}
