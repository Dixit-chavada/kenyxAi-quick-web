import {
  asciiDigits,
  ASSET_KEY,
  imageKeysIn,
  isProductGroup,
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
import { goodsIn } from '@kenyx/site';
import { offerProblems } from './offers.ts';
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
  /** The owner's words the facts came from, read only to see whether they sell nothing else (offers.ts) */
  quotes?: string[];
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
/**
 * At most this many suggested services (and other offerings that are not goods) in one website; a
 * person confirms each of them.
 */
export const MAX_SUGGESTED = 8;
/** At most this many typical products added to the lists of goods of one website. */
export const MAX_SUGGESTED_PRODUCTS = 11;
/** A list of goods is filled with typical products of the trade up to this many items in all. */
export const CATALOG_MAX = 12;
/** An owner who named this many products or more gets no suggested products. */
export const OWNER_PRODUCTS_ENOUGH = 10;
/** A suggested product says what the product is, never that it is this business's own. */
const OWNED = /\b(?:our|ours|we)\b/iu;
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
/** Stock, sales and popularity: nobody can see them from a conversation, so they are never written. */
const STOCK =
  /\b(?:in stock|out of stock|available now|limited stock|few left|selling fast|sold out|best[- ]?sell\w*|hot[- ]selling|top[- ]selling|most popular|customer favou?rites?|fan favou?rites?)\b/iu;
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

/** A time of day: hour 1-12, and the half of the day when it is known. */
interface Clock {
  hour: number;
  minute: number;
  half: 'am' | 'pm' | null;
}
const HOUR_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
const HOUR = `(\\d{1,2}|${Object.keys(HOUR_WORDS).join('|')})`;
const MERIDIEM = '([ap])\\.?\\s?m\\b\\.?';
const hourOf = (s: string) => HOUR_WORDS[s.toLowerCase()] ?? Number(s);
function clock(hour: number, minute: number, half: 'am' | 'pm' | null): Clock | null {
  if (!Number.isInteger(hour) || minute > 59 || hour > 23) return null;
  if (hour > 12) return half === 'am' ? null : { hour: hour % 12, minute, half: 'pm' };
  if (hour === 0) return { hour: 12, minute, half: 'am' };
  return { hour, minute, half };
}
/** Two readings of a clock agree: the same time, unless one of them leaves the half of the day open. */
const sameTime = (a: Clock, b: Clock) =>
  a.minute === b.minute && a.hour % 12 === b.hour % 12 && (!a.half || !b.half || a.half === b.half);

/**
 * Times of day in a text, with where they are. Website text counts "6 AM", "10:30 pm", "18:00" and
 * the "6" of "6–10 PM"; the facts may also say "six in the morning", "10 at night", "9 o'clock",
 * "half past nine", "noon" or "midnight".
 */
function timesIn(text: string, spoken: boolean): { start: number; end: number; clock: Clock }[] {
  const found: { start: number; end: number; clock: Clock }[] = [];
  const scan = (pattern: RegExp, read: (m: RegExpExecArray) => Clock | null, group = 0) => {
    for (const m of text.matchAll(pattern)) {
      const c = read(m as RegExpExecArray);
      if (!c) continue;
      // The whole match, or only its first part when the rest is a time of its own ("6–" of "6–10 PM")
      const start = m.index!;
      found.push({ start, end: start + (group ? m[group]!.length : m[0].length), clock: c });
    }
  };
  const half = (s: string | undefined) => (s ? (s.toLowerCase() === 'a' ? 'am' : 'pm') : null);
  scan(new RegExp(`\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s?${MERIDIEM}`, 'giu'), (m) =>
    clock(Number(m[1]), Number(m[2] ?? 0), half(m[3])),
  );
  scan(/\b(\d{1,2}):(\d{2})\b/gu, (m) => clock(Number(m[1]), Number(m[2]), null));
  // "6–10 PM", "6 to 10 pm": the first hour of a range shares the second one's half of the day
  scan(
    new RegExp(
      `\\b((\\d{1,2})(?:[:.](\\d{2}))?\\s?(?:-|–|—|to|till|until)\\s?)(?=\\d{1,2}(?:[:.]\\d{2})?\\s?${MERIDIEM})`,
      'giu',
    ),
    (m) => clock(Number(m[2]), Number(m[3] ?? 0), null),
    1,
  );
  if (!spoken) return found;
  const parts: Record<string, 'am' | 'pm'> = {
    morning: 'am',
    afternoon: 'pm',
    evening: 'pm',
    night: 'pm',
  };
  scan(
    new RegExp(
      `\\b${HOUR}(?:[:.](\\d{2}))?\\s?(?:o'?clock\\s?)?(?:in the|at|of the)\\s(morning|afternoon|evening|night)\\b`,
      'giu',
    ),
    (m) => {
      const h = hourOf(m[1]!);
      const part = m[3]!.toLowerCase();
      // "12 at night" is midnight, "6 at night" is in the evening
      if (part === 'night' && h === 12) return clock(0, Number(m[2] ?? 0), 'am');
      if (part === 'night' && h < 5) return clock(h, Number(m[2] ?? 0), 'am');
      return clock(h, Number(m[2] ?? 0), parts[part]!);
    },
  );
  scan(new RegExp(`\\b${HOUR}\\s?o'?clock\\b`, 'giu'), (m) => clock(hourOf(m[1]!), 0, null));
  scan(new RegExp(`\\bhalf past ${HOUR}\\b`, 'giu'), (m) => clock(hourOf(m[1]!), 30, null));
  scan(new RegExp(`\\bquarter past ${HOUR}\\b`, 'giu'), (m) => clock(hourOf(m[1]!), 15, null));
  scan(new RegExp(`\\bquarter to ${HOUR}\\b`, 'giu'), (m) =>
    clock(((hourOf(m[1]!) + 10) % 12) + 1, 45, null),
  );
  scan(/\b(?:noon|midday)\b/giu, () => clock(12, 0, 'pm'));
  scan(/\bmidnight\b/giu, () => clock(0, 0, 'am'));
  return found;
}

/** The text without the times of day that the facts also state, in whatever form they state them. */
function withoutStatedTimes(text: string, supported: string): string {
  const times = timesIn(text, false);
  if (!times.length) return text;
  const stated = timesIn(supported, true).map((t) => t.clock);
  // Indices of matches count UTF-16 units, so the text is split the same way
  const chars = text.split('');
  for (const t of times)
    if (stated.some((s) => sameTime(s, t.clock))) for (let i = t.start; i < t.end; i++) chars[i] = ' ';
  return chars.join('');
}

/** Returns what is wrong with one piece of text, or an empty list. */
export function textProblems(text: string, ctx: CheckContext): string[] {
  const supported = supportedText(ctx);
  const problems: string[] = [];
  if (NOT_ENGLISH.test(text)) problems.push('is not written in English');
  if (CONTACT.test(text)) problems.push('contains contact details or a link');
  const known = new Set(numbersIn(supported));
  // "6 AM" is supported by a fact that says "six in the morning"; a time the facts never state is not.
  for (const n of new Set(numbersIn(withoutStatedTimes(asciiDigits(text), asciiDigits(supported)))))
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
  if (unsaid(STOCK)) problems.push('AI-written text claims stock, sales or popularity');
  // A business that has not opened has no track record, whatever else was said.
  if (ctx.startup && TRACK_RECORD.test(text)) problems.push('a new business cannot claim a track record');
  if (ctx.idea && unsaid(AUDIENCE))
    problems.push('a product that has not launched cannot claim users, downloads, rankings or partners');
  // "Hinges for doors and windows" and "apple juice" name no brand
  const names = [...text.matchAll(BRANDS), ...text.matchAll(PRODUCT_NAME)]
    .map((m) => m[0])
    .filter((n) => n !== 'windows' && n !== 'apple');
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
/** A home page long enough to feel complete, short enough to stay an overview. */
export const HOME_SECTIONS = { min: 10, max: 14 } as const;
/** Each further page of a multi-page site, so that none is a stub. */
export const PAGE_MIN_SECTIONS = 4;
/** Most sections a page may hold (the stored limit). */
export const MAX_PAGE_SECTIONS = 16;
export const FAQ_COUNT = { min: 6, max: 10 } as const;
export function depthProblems(pages: { slug?: string; sections: AnySection[] }[], idea = false): string[] {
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
  const home = pages[0]?.sections.length ?? 0;
  if (home < HOME_SECTIONS.min)
    problems.push(
      `site depth: the home page has ${home} sections; give it ${HOME_SECTIONS.min} to ${HOME_SECTIONS.max}`,
    );
  else if (pages.length > 1 && home > HOME_SECTIONS.max)
    problems.push(
      `site depth: the home page has ${home} sections; keep it to ${HOME_SECTIONS.max} and move the rest to the other pages`,
    );
  for (const p of pages.slice(1))
    if (p.sections.length < PAGE_MIN_SECTIONS)
      problems.push(
        `site depth: the "${p.slug ?? ''}" page has ${p.sections.length} sections; give each page at least ${PAGE_MIN_SECTIONS}`,
      );
  const about = all.find((s) => s.type === 'about');
  if (!about || !('paragraphs' in about) || about.paragraphs.length < 2)
    problems.push('site depth: add an about section of two or three paragraphs');
  const offers = all.filter((s) => s.type === 'services' || s.type === 'products');
  if (!offers.length && !all.some((s) => s.type === 'catalog'))
    problems.push('site depth: add a services or products section');
  // A service needs explaining; a product in a listing needs what it is and what it is for
  for (const s of offers)
    if ('items' in s)
      for (const i of s.items)
        if (s.type === 'services' && sentences(i.description) < 3)
          problems.push(`site depth: describe "${i.title}" in three to five sentences`);
        else if (s.type === 'products' && sentences(i.description) < 2)
          problems.push(`site depth: describe "${i.title}" in two to four sentences`);
  const extras = new Set(all.map((s) => s.type).filter((t) => EXTRAS.includes(t)));
  if (extras.size < 4)
    problems.push(
      `site depth: add at least ${4 - extras.size} more of: capabilities or ranges (catalog), industries or customers the business can serve (industries), materials, technologies and tools, how the business works with a customer (differentiators), questions (faq), the real stages of this trade's work (process)`,
    );
  const faq = all.find((s) => s.type === 'faq');
  const range = `${FAQ_COUNT.min} to ${FAQ_COUNT.max}`;
  if (!faq) problems.push(`site depth: add a questions section of ${range} questions`);
  else if ('items' in faq && (faq.items.length < FAQ_COUNT.min || faq.items.length > FAQ_COUNT.max))
    problems.push(`site depth: give the questions section ${range} questions`);
  if (!all.some((s) => s.type === 'cta'))
    problems.push('site depth: add a call-to-action band between sections');
  if (!all.some((s) => s.type === 'contact')) problems.push('site depth: end with a contact section');
  return problems;
}

/*
 * What a careful designer checks in a page plan, as rules: sections that look alike never touch (two
 * card grids, two lists of labels, two dark bands); a page has at most two call-to-action bands and
 * none right under the hero, which already carries the call; the hero headline names what is offered;
 * headings stay short; many products get a page of their own with a few featured on the home page.
 */
const LAYOUTS: Record<string, string> = {
  services: 'cards',
  products: 'cards',
  catalog: 'cards',
  industries: 'labels',
  materials: 'labels',
  technologies: 'labels',
  cta: 'band',
  contact: 'band',
  // Both read as a row of numbered points; side by side they tell the same story twice
  process: 'steps',
  differentiators: 'steps',
};
const layoutOf = (type: string) => LAYOUTS[type] ?? type;
export const HEADLINE_WORDS = 9;
/** Commas and "and"s together: three or more and the headline reads as a product list. */
export const HEADLINE_LIST_JOINS = 3;
export const HEADING_WORDS = 10;
/** More catalog items than this on the home page of a multi-page site get a page of their own. */
export const HOME_PRODUCTS = 6;
/** Sections a multi-page site shows on the home page and on one other page at most. */
const ONCE_BEYOND_HOME = new Set([
  'about',
  'process',
  'differentiators',
  'industries',
  'materials',
  'technologies',
  'faq',
]);
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const OWN_FIELDS = new Set([
  'description',
  'industry',
  'products_services',
  'locations',
  'service_areas',
  'target_customers',
]);

export function designProblems(
  pages: { slug?: string; sections: AnySection[] }[],
  ctx: CheckContext,
): string[] {
  const problems: string[] = [];
  const own = meaningful(
    ctx.facts
      .filter((f) => OWN_FIELDS.has(f.field))
      .map((f) => f.value)
      .join(' '),
  );
  // "curd" names "curds", "machining" names "machine": a shared stem of five letters is enough
  const names = (w: string) =>
    own.has(w) || [...own].some((o) => o.slice(0, 5) === w.slice(0, 5) && w.length >= 4);
  pages.forEach((page, index) => {
    const slug = page.slug ?? (index === 0 ? 'home' : `page ${index + 1}`);
    const list = page.sections;
    list.forEach((s, i) => {
      const next = list[i + 1];
      if (next && s.type !== 'hero') {
        if (s.type === next.type)
          problems.push(`${slug}: two "${s.type}" sections sit next to each other; merge or separate them`);
        else if (layoutOf(s.type) === layoutOf(next.type))
          problems.push(
            `${slug}: "${s.type}" and "${next.type}" look alike and sit next to each other; put a section of another kind between them`,
          );
      }
      if (s.type === 'cta' && list[i - 1]?.type === 'hero')
        problems.push(`${slug}: a call-to-action band right under the hero repeats it; move it further down`);
      if ('heading' in s && wordCount(s.heading) > HEADING_WORDS)
        problems.push(
          `${slug} / ${s.type}: the heading "${s.heading}" is long; keep headings to ${HEADING_WORDS} words`,
        );
    });
    const listings = list.filter((s) => s.type === 'catalog').length;
    if (listings > 1)
      problems.push(
        `${slug}: ${listings} catalogs on one page; list the products once, with stated details such as pack sizes on each product`,
      );
    const bands = list.filter((s) => s.type === 'cta').length;
    if (bands > 2) problems.push(`${slug}: ${bands} call-to-action bands; keep at most two on a page`);
    const hero = list[0];
    if (index === 0 && hero && 'headline' in hero) {
      const h = hero.headline;
      if (wordCount(h) > HEADLINE_WORDS)
        problems.push(
          `home / hero: the headline has ${wordCount(h)} words; keep it to ${HEADLINE_WORDS} at most`,
        );
      // The business name's own "&" or "and" ("Prime & Sons") is not a list of goods
      const name = ctx.businessName.trim().toLowerCase();
      const bare = name ? h.toLowerCase().split(name).join(' ') : h;
      const joins = (bare.match(/,/g)?.length ?? 0) + (bare.match(/\band\b|&/gi)?.length ?? 0);
      if (joins >= HEADLINE_LIST_JOINS)
        problems.push(
          `home / hero: the headline "${h}" reads like a product list; write one short idea naming at most two goods, and move the full range to the subheadline`,
        );
      const named = [...meaningful(h)].some(names);
      if (/^\s*welcome\b/i.test(h) || (own.size > 0 && !named))
        problems.push(
          `home / hero: the headline "${h}" does not say what is offered; write what this business offers and for whom or where, such as "Fresh milk and sweets for Lunawada homes"`,
        );
    }
    if (index === 0 && pages.length > 1)
      for (const s of list)
        if (s.type === 'catalog' && 'items' in s && s.items.length > HOME_PRODUCTS)
          problems.push(
            `home / catalog: ${s.items.length} items is a full catalog; put it on a page of its own and show three or four featured items on the home page`,
          );
  });
  // Many products are a listing a visitor filters, not a long list of service-style cards
  for (const page of pages)
    for (const s of page.sections)
      if (s.type === 'products' && 'items' in s && s.items.length > HOME_PRODUCTS)
        problems.push(
          `${page.slug ?? 'home'} / products: ${s.items.length} products; list them as a catalog with categories and stated details`,
        );
  // A page of its own says something new: the sections that tell the story, the customers, the way of
  // working or the questions appear on one further page at most, never as filler on every page
  const seen = new Map<string, string>();
  for (const page of pages.slice(1))
    for (const type of new Set(page.sections.map((s) => s.type)))
      if (ONCE_BEYOND_HOME.has(type)) {
        const first = seen.get(type);
        if (first)
          problems.push(
            `${page.slug ?? ''}: "${type}" is already on the ${first} page; give this page sections of its own`,
          );
        else seen.set(type, page.slug ?? '');
      }
  // Questions answered once, on the page a visitor looks for them, not repeated as filler on every page
  const faqs = pages.filter((p) => p.sections.some((s) => s.type === 'faq')).length;
  if (faqs > 1)
    problems.push(
      `site: ${faqs} pages have a questions section; keep one questions section of ${FAQ_COUNT.min} to ${FAQ_COUNT.max} questions, and give the other pages sections of their own`,
    );
  return [...new Set(problems)];
}

export function checkDraft(draft: WebsiteDraft, ctx: CheckContext): string[] {
  const ids = new Set(ctx.facts.map((f) => f.id));
  const problems: string[] = [];
  const suggested = new Set<string>();
  const suggestedProducts = new Set<string>();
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
          if ((s.type === 'catalog' || s.type === 'products') && isProductGroup(i.title))
            problems.push(
              `${where} names a group of products, not a product; use it as the category of the real products in it and list those instead`,
            );
          if (!i.suggested) {
            if (!cited) problems.push(`${where} cites no valid fact`);
            continue;
          }
          // The same suggestion shown again (a featured row of the full catalog) counts once.
          (s.type === 'catalog' || s.type === 'products' ? suggestedProducts : suggested).add(
            i.title.trim().toLowerCase(),
          );
          if (!SUGGESTABLE.has(s.type))
            problems.push(
              `${where} is suggested, but only services, products and catalog may hold suggestions`,
            );
          if (!cited) problems.push(`${where} is suggested but cites no fact it expands on`);
          for (const text of [i.title, i.description])
            suggestionProblems(text, ctx).forEach((p) => problems.push(`${where}: ${p}`));
          if ((s.type === 'catalog' || s.type === 'products') && OWNED.test(i.description))
            problems.push(
              `${where}: a suggested product says what it is and what it is used for, never "our" or "we"`,
            );
          if (s.type === 'catalog' && i.details?.length)
            problems.push(`${where}: a suggested product has no details; leave "details" empty`);
        }
      }
    }
  }
  if (suggested.size > MAX_SUGGESTED)
    problems.push(`${suggested.size} suggested items; at most ${MAX_SUGGESTED} are allowed in one website`);
  if (suggestedProducts.size > MAX_SUGGESTED_PRODUCTS)
    problems.push(
      `${suggestedProducts.size} suggested products; at most ${MAX_SUGGESTED_PRODUCTS} are allowed in one website`,
    );
  if (added > MAX_ADDED_SECTIONS)
    problems.push(`${added} added sections; at most ${MAX_ADDED_SECTIONS} are allowed in one website`);
  problems.push(...boilerplateProblems(draft.pages, ctx.idea));
  problems.push(...varietyProblems(draft.pages));
  problems.push(...designProblems(draft.pages, ctx));
  problems.push(...depthProblems(draft.pages, ctx.idea));
  problems.push(...offerProblems(draft.pages, ctx));
  return [...new Set(problems)];
}

/*
 * Copy that would fit any business. A heading or a list of steps is generic when, without the words
 * every business uses (get in touch, confirm, order, receive, products…), nothing is left that names
 * this trade, its goods, its place or its customers.
 */
const GENERIC_WORDS = new Set(
  (
    'you we us our your the a an and or to of for with in on at by it its is are be will can then from ' +
    'get gets touch contact contacts call reach out confirm confirms confirmed confirmation order orders ordered ordering ' +
    'receive receives received deliver delivers delivered delivery handed hand hands over handover packed pack packing ' +
    'ready dispatch dispatched enquiry enquiries inquiry enquire share send tell requirement requirements need needs ' +
    'discuss discussion agree agreed quote quotation start begin done complete completed finish finished final step steps ' +
    'details plan planning review payment pay place placed visit choose select pick product products item items goods ' +
    'service services work job project what which let know book booking meet meeting process support after sales ' +
    'feedback enjoy happy satisfaction help idea ideas time way right first next last make made doorstep'
  ).split(' '),
);
const contentWords = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 1);
/** "You get in touch", "We confirm your order", "Order received": nothing of this trade in it. */
export const isGenericStep = (title: string) => contentWords(title).every((w) => GENERIC_WORDS.has(w));
/** A list of steps that would fit any business: more than half of them are generic. */
export const isBoilerplateProcess = (items: { title: string }[]) =>
  items.length >= 2 && items.filter((i) => isGenericStep(i.title)).length * 2 > items.length;
const GENERIC_HEADINGS = new Set([
  'how we work',
  'how we do it',
  'our process',
  'the process',
  'process',
  'our approach',
  'how it works',
  'working with us',
  'why choose us',
  'why us',
  'why work with us',
  'why buy from us',
  'what we offer',
  'what we do',
  'our services',
  'services',
  'our products',
  'products',
  'our work',
]);
const normalHeading = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** Sections whose heading must name something of this business. */
const NAMED_SECTIONS = new Set(['process', 'differentiators', 'services', 'products', 'catalog']);

/** Headings and steps that would fit any business. An idea's "How it works" is what the prompt asks for. */
export function boilerplateProblems(
  pages: { slug?: string; sections: AnySection[] }[],
  idea = false,
): string[] {
  const problems: string[] = [];
  for (const page of pages)
    for (const s of page.sections) {
      const where = `${page.slug ?? 'home'} / ${s.type}`;
      if (NAMED_SECTIONS.has(s.type) && 'heading' in s) {
        const h = normalHeading(s.heading);
        if (GENERIC_HEADINGS.has(h) && !(idea && h === 'how it works'))
          problems.push(
            `${where}: the heading "${s.heading}" would fit any business; name this business's trade, goods, place or customers in it`,
          );
      }
      if (s.type === 'process' && 'items' in s && isBoilerplateProcess(s.items))
        problems.push(
          `${where}: the steps (${s.items.map((i) => `"${i.title}"`).join(', ')}) would fit any business; write the real stages of this trade's work, or leave the section out`,
        );
    }
  return problems;
}

const STOP = new Set([...GENERIC_WORDS].filter((w) => w.length <= 4));
const meaningful = (text: string) => new Set(contentWords(text).filter((w) => w.length > 2 && !STOP.has(w)));
/** A sentence as the repeat check compares it, or null when it is too short to count as a repeat. */
export const sentenceKey = (sentence: string): string | null => {
  const key = sentence
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return key.split(' ').length >= 6 ? key : null;
};
export const sentencesOf = (s: AnySection) =>
  sectionTexts(s)
    .flatMap((t) => t.split(SENTENCE_BREAK))
    .map(sentenceKey)
    .filter((t) => t !== null);

/**
 * Sections of one site that say the same thing twice: the same heading, the same points in two
 * lists, or the same sentence in two places.
 */
export function varietyProblems(pages: { slug?: string; sections: AnySection[] }[]): string[] {
  const problems: string[] = [];
  const all = pages.flatMap((p) =>
    p.sections
      .filter((s) => s.type !== 'hero')
      .map((s) => ({ s, page: p.slug ?? 'home', where: `${p.slug ?? 'home'} / ${s.type}` })),
  );
  const listing = (s: AnySection) => s.type === 'catalog' || s.type === 'products';
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i]!, all[j]!];
      if ('heading' in a.s && 'heading' in b.s && normalHeading(a.s.heading) === normalHeading(b.s.heading))
        problems.push(`${a.where} and ${b.where} have the same heading "${b.s.heading}"; give each its own`);
      // A few featured products on one page and the full listing on another show the same products
      if (listing(a.s) && listing(b.s) && a.page !== b.page) continue;
      // The home page's overview of the services and the services page name the same services
      const overview = a.s.type === 'services' && b.s.type === 'services' && a.page !== b.page;
      if (!overview && 'items' in a.s && 'items' in b.s && a.s.items.length >= 2 && b.s.items.length >= 2) {
        const x = meaningful(a.s.items.map((t) => t.title).join(' '));
        const y = meaningful(b.s.items.map((t) => t.title).join(' '));
        const shared = [...x].filter((w) => y.has(w)).length;
        if (x.size && y.size && shared / new Set([...x, ...y]).size >= 0.6)
          problems.push(
            `${a.where} and ${b.where} repeat the same points; make each section say something new`,
          );
      }
      const theirs = new Set(sentencesOf(b.s));
      const repeated = sentencesOf(a.s).find((t) => theirs.has(t));
      if (repeated)
        problems.push(`${a.where} and ${b.where} repeat the sentence "${repeated}"; write it once`);
    }
  return [...new Set(problems)];
}

const clip = (s: string, max: number) => {
  const text = s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
};

export const SENTENCE_BREAK = /(?<=[.!?।])\s+/u;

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
  /** The suggested items that are products in a list of goods; they have a budget of their own. */
  const suggestedProducts = new Set<string>();
  /** The other suggested offerings; added sections are counted on their own. */
  const suggestedServices = new Set<string>();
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
          // A list of goods is filled up to a full catalog with typical products, never past it.
          const goods = s.type === 'catalog' || s.type === 'products';
          const real = (i: { title: string }) => !isProductGroup(i.title);
          const ownGoods = s.items.filter((i) => !i.suggested && real(i)).length;
          const room = goods && ownGoods < OWNER_PRODUCTS_ENOUGH ? CATALOG_MAX - ownGoods : 0;
          let addedHere = 0;
          const items = s.items.flatMap((i) => {
            // "Milk products" names a group, not a product: it is a category, never a card of its own.
            if (goods && !real(i)) {
              removed.push(
                `Removed “${clip(i.title, 60)}” as a product: it names a group of products, not one product.`,
              );
              return [];
            }
            const ids = keepIds(i.fact_ids);
            // Unknown icon names and image keys are dropped, never passed on.
            const icon = offers && i.icon && ICONS.has(i.icon) ? (i.icon as IconKey) : null;
            const picture = s.type === 'catalog' ? image(i.image_key || null) : null;
            // A catalog item's category and stated facts (pack sizes, materials), each checked whole
            const category = s.type === 'catalog' && i.category ? whole(i.category, 40) : null;
            // A product the AI added has no stated facts: no pack sizes, weights or prices.
            const details =
              s.type === 'catalog' && !(i.suggested && !wantsAdded)
                ? [...new Set((i.details ?? []).map((d) => whole(d, 60)).filter((d) => d !== null))].slice(
                    0,
                    4,
                  )
                : [];
            const extra = {
              ...(icon ? { icon } : {}),
              ...(picture ? { image_key: picture } : {}),
              ...(category ? { category } : {}),
              ...(details.length ? { details } : {}),
            };
            const title = whole(i.title, 120);
            const description = clean(i.description, 600);
            // In an added section the section carries the flag and the fact it follows from.
            if (wantsAdded)
              return title && description ? [{ title, description, fact_ids: ids, ...extra }] : [];
            if (i.suggested) {
              // The same suggestion shown again (a featured row of the full catalog) is not a new one.
              const again = suggested.includes(clip(i.title, 120));
              // Kept whole or not at all: a suggestion is never trimmed into something else.
              const problems = !offers
                ? ['suggestions are not allowed in this section']
                : !ids.length
                  ? ['it expands on no fact']
                  : goods && addedHere >= room
                    ? ['the list already has enough products']
                    : !again &&
                        (goods
                          ? suggestedProducts.size >= MAX_SUGGESTED_PRODUCTS
                          : suggestedServices.size >= MAX_SUGGESTED)
                      ? ['too many suggestions']
                      : [
                          ...[i.title, i.description].flatMap((t) => suggestionProblems(t, ctx)),
                          ...(goods && OWNED.test(i.description)
                            ? ['a suggested product is described as this business’s own']
                            : []),
                        ];
              if (problems.length) {
                removed.push(
                  `Removed suggested item “${clip(i.title, 60)}” (${[...new Set(problems)].join('; ')}).`,
                );
                return [];
              }
              addedHere++;
              if (!again) {
                suggested.push(clip(i.title, 120));
                (goods ? suggestedProducts : suggestedServices).add(clip(i.title, 120));
              }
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
          // The owner's own products first, then the typical ones the AI added.
          if (goods) {
            const added = (i: object) => 'suggested' in i && !!i.suggested;
            items.sort((a, b) => Number(added(a)) - Number(added(b)));
          }
          // A stepper anyone could have ("You get in touch", "We confirm your order") is left out.
          if (s.type === 'process' && isBoilerplateProcess(items)) {
            removed.push('Removed a list of steps that would fit any business.');
            return null;
          }
          if (s.type === 'catalog')
            return { type: s.type, heading, intro: clean(s.intro, 400), items: items.slice(0, 16), fact_ids };
          return s.type === 'services' || s.type === 'products'
            ? {
                type: s.type,
                heading,
                intro: clean(s.intro, 400),
                items: items.slice(0, 12),
                image_key: image(s.image_key),
                fact_ids,
              }
            : {
                type: s.type,
                heading,
                items: items.slice(0, s.type === 'faq' ? FAQ_COUNT.max : 8),
                fact_ids,
              };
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
      .slice(0, MAX_PAGE_SECTIONS);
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
    featureCatalog(pages);
    if (ctx.idea) screenFirst(pages);
    else {
      const panel = opsSection(pages, plan.template_key, ctx, plannedTypes(plan));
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
  if (sections.length < MAX_PAGE_SECTIONS) return true;
  const list = sections as Built[];
  const i = list.findLastIndex(spare);
  if (i < 0) return false;
  sections.splice(i, 1);
  return true;
};

/** A featured row shows this many items of a catalog that has a page of its own. */
export const FEATURED_ITEMS = 4;
/**
 * Products listed in full on a page of their own also appear on the home page, as a featured row that
 * links to that page: the home page's own short catalog when its items come from the full one, else a
 * few items of the full catalog under its heading, placed early on the page. The owner's own products
 * come first; typical ones the AI added fill the row (its note then asks visitors to check), so that it
 * never shows one or two lonely cards.
 */
export function featureCatalog(pages: { slug: string; sections: unknown[] }[]) {
  const home = pages[0]!.sections as Built[];
  const titles = (s: Built) => ((s.items ?? []) as { title: string }[]).map((i) => i.title.toLowerCase());
  for (const page of pages.slice(1)) {
    const full = (page.sections as Built[]).find((s) => s.type === 'catalog');
    if (!full || titles(full).length <= FEATURED_ITEMS) continue;
    const mine = home.find((s) => s.type === 'catalog');
    if (mine) {
      const all = new Set(titles(full));
      if (titles(mine).length < titles(full).length && titles(mine).every((t) => all.has(t)))
        mine.more = page.slug;
      return;
    }
    // Never a catalog the AI added whole, nor one without a product of the owner's
    const items = full.items as { title: string; suggested?: true; image_key?: string }[];
    if (full.suggested || items.every((i) => i.suggested) || !ensureRoom(home)) return;
    // The owner's own, then those with a picture
    const ranked = [...items].sort(
      (a, b) => Number(!!a.suggested) - Number(!!b.suggested) || Number(!a.image_key) - Number(!b.image_key),
    );
    const row: Built = { ...full, intro: null, items: ranked.slice(0, FEATURED_ITEMS), more: page.slug };
    // Right after the hero and the about section that introduces the business
    const at = home.findIndex((s, i) => i > 0 && s.type !== 'about');
    home.splice(at < 0 ? home.length : at, 0, row);
    return;
  }
}

/** An idea's home page shows a live-looking sample screen near the top, never only on a subpage. */
function screenFirst(pages: { sections: unknown[] }[]) {
  const home = pages[0]!.sections as Built[];
  const at = home.findIndex((s) => s.type === 'mockup');
  if (at >= 0 && at <= 2) return;
  if (at < 0 && home.length >= MAX_PAGE_SECTIONS && !home.some(spare)) return;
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

export const LOGISTICS =
  /\b(?:logistics?|transport(?:ers?|ation)?|courier|cargo|freight|movers|packers|delivery service)\b/iu;
const MACHINING = /\b(?:cnc|vmc|machin\w*|lathe|milling|turning|fabricat\w*|engineering works?|job work)\b/iu;
export const FOOD =
  /\b(?:wafers?|namkeens?|snacks?|bakery|dairy|masala|spices?|food processing|flour|oil mill|farsan)\b/iu;
const OPS_HEADINGS: Record<OpsKind, string> = {
  machining: 'Inside a sample job',
  production: 'How production flows',
  orders: 'How an order moves',
  pipeline: 'How a release ships',
  appointments: 'How booking works',
  route: 'How a delivery moves',
  workflow: 'How the work moves',
};

/**
 * Well-known stages of a few crafts, shown only as an illustration of the trade (tagged so), only
 * when the plan asks for the panel, the owner makes such things and no process section shows steps.
 */
const TRADE_FLOWS: { pattern: RegExp; makes: RegExp; kind: OpsKind; heading: string; steps: string[] }[] = [
  {
    pattern: /\bjewel\w*|\bornaments?\b|\bgoldsmith/iu,
    makes:
      /\b(?:make|makes|made|making|maker|manufactur\w*|craft\w*|custom|to order|design\w*|handmade|karigar)\b/iu,
    kind: 'workflow',
    heading: 'From design to finished piece',
    steps: ['Design', 'Wax model', 'Casting', 'Stone setting', 'Polishing'],
  },
  {
    pattern: /\b(?:wafers?|namkeens?|farsan|chips)\b/iu,
    makes: /\b(?:make|makes|made|making|manufactur\w*|produc\w*|fry|fried)\b/iu,
    kind: 'production',
    heading: 'How a batch is made',
    steps: ['Slicing', 'Frying', 'Seasoning', 'Packing'],
  },
  {
    pattern: /\b(?:garments?|tailor\w*|stitch\w*|blouses?|kurtis?|uniforms?)\b/iu,
    makes: /\b(?:make|makes|made|making|manufactur\w*|stitch\w*|tailor\w*)\b/iu,
    kind: 'production',
    heading: 'From fabric to finished garment',
    steps: ['Measurement', 'Cutting', 'Stitching', 'Finishing'],
  },
  {
    pattern: /\bfurniture\b/iu,
    makes: /\b(?:make|makes|made|making|manufactur\w*|custom|to order)\b/iu,
    kind: 'production',
    heading: 'How a piece is built',
    steps: ['Design', 'Cutting', 'Joinery', 'Finishing'],
  },
  {
    pattern: /\b(?:bakery|cakes?|breads?|cookies)\b/iu,
    makes: /\b(?:bake|bakes|baked|baking|make|makes|made|making)\b/iu,
    kind: 'production',
    heading: 'From oven to counter',
    steps: ['Mixing', 'Baking', 'Decorating', 'Packing'],
  },
];

/** Section types a plan may list, in the form "type: what it covers". */
const PLAN_TYPES = new Set([
  'hero',
  'about',
  'services',
  'products',
  'catalog',
  'process',
  'ops',
  'differentiators',
  'faq',
  'industries',
  'materials',
  'technologies',
  'gallery',
  'cta',
  'contact',
]);
/** "catalog: …", or "page products: catalog: …" for a section on a named page. */
const planType = (entry: string) =>
  /^\s*(?:page\s+[a-z0-9-]+\s*:\s*)?([a-z_]+)\s*:/i.exec(entry)?.[1]?.toLowerCase() ?? '';
/** Sections a plan may list: a full home page and three further pages. */
export const MAX_PLANNED = 40;
/** The section types the plan chose, in order; empty for a plan made before section plans. */
export const plannedTypes = (plan: WebsitePlan): string[] =>
  (plan.sections ?? []).map(planType).filter((t) => PLAN_TYPES.has(t));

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
 * The animated "how work moves" panel, only where it fits the business and only with steps of its
 * own: the machines or services of a machine shop or a clinic, the stages of logistics or a software
 * release, the owner's own described steps, or (when the plan asks for it) the well-known stages of a
 * craft the owner practises, tagged as an illustration of the trade. Never generic order steps, and
 * never beside a process section that already shows the work. Written entirely in code.
 */
export function opsSection(
  pages: { sections: unknown[] }[],
  template: TemplateKey,
  ctx: CheckContext,
  /** The section types the plan chose; empty for a plan made before section plans */
  planned: string[] = [],
): Built | null {
  // A plan that lists its sections decides; without one, the trade decides.
  if (planned.length && !planned.includes('ops')) return null;
  const all = pages.flatMap((p) => p.sections as Built[]);
  const offerSection = all.find(
    (x) => ['services', 'products', 'catalog'].includes(x.type) && Array.isArray(x.items),
  );
  const offerItems = ((offerSection?.items ?? []) as { title: string; suggested?: boolean }[]).filter(
    (i) => !i.suggested,
  );
  const offers = offerItems.map((i) => clip(i.title, 40));
  const hasProcess = all.some((x) => x.type === 'process');
  const kind = opsKind(template, ctx.facts);
  const text = ctx.facts.map((f) => f.value).join('\n');
  // Steps the owner described, short enough to be labels and specific to the trade
  const own = ctx.facts
    .filter(
      (f) => f.field === 'process_details' && f.value.split(/\s+/).length <= 5 && !isGenericStep(f.value),
    )
    .map((f) => clip(f.value.replace(/[.]+$/, ''), 40));
  const panel = (() => {
    switch (kind) {
      case 'machining':
      case 'appointments':
        return offers.length >= 2 ? { kind, steps: offers.slice(0, 3), ids: offerSection?.fact_ids } : null;
      case 'pipeline':
        return { kind, steps: ['Build', 'Test', 'Deploy'] };
      case 'route':
        return { kind, steps: ['Picked up', 'In transit', 'Out for delivery', 'Delivered'] };
      default: {
        if (hasProcess) return null;
        if (own.length >= 3) return { kind, steps: own.slice(0, 5) };
        const flow = planned.includes('ops')
          ? TRADE_FLOWS.find((f) => f.pattern.test(text) && f.makes.test(text))
          : undefined;
        return flow
          ? { kind: flow.kind, steps: flow.steps, heading: flow.heading, trade: true as const }
          : null;
      }
    }
  })();
  if (!panel || new Set(panel.steps).size < 2) return null;
  const ids = ((panel as { ids?: unknown }).ids ?? []) as string[];
  const cited = ids.filter((id) => ctx.facts.some((f) => f.id === id));
  const first = ctx.facts.find((f) => f.field === 'description') ?? ctx.facts[0];
  return {
    type: 'ops',
    kind: panel.kind,
    heading: ('heading' in panel && panel.heading) || OPS_HEADINGS[panel.kind],
    steps: [...new Set(panel.steps)],
    fact_ids: cited.length ? cited : first ? [first.id] : [],
    ...('trade' in panel && panel.trade ? { trade: true } : {}),
  };
}

/** On the home page, after the services (or the about section), where a visitor sees it early. */
function placeOps(sections: unknown[], panel: Built) {
  // Only on a real page, and never at the cost of the business's own content
  if (sections.length < 3 || sections.length >= MAX_PAGE_SECTIONS) return;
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
  // The section plan: known types only, each entry short, in the order given.
  const sections = (plan.sections ?? [])
    .filter((entry) => PLAN_TYPES.has(planType(entry)))
    .map((entry) => clip(entry, 200))
    .slice(0, MAX_PLANNED);
  return {
    ...plan,
    sections,
    // An idea for a digital product is a technology product, whatever trade it is about.
    template_key: ctx.idea ? 'technology' : tradeTemplate(plan.template_key, ctx.facts),
    images: images.slice(0, maxImages),
  };
}

/** Most product pictures made for one website; more products keep the image or icon they have. */
export const PRODUCT_PICTURES_DEFAULT = 16;
/** Trades whose catalog lists goods that a photograph of the product itself shows well. */
const PICTURED = new Set<TemplateKey>([
  'manufacturing',
  'jewelry',
  'hospitality',
  'retail',
  'agriculture',
  'general',
  'electronics',
  'automotive',
]);
export interface ProductPicture {
  asset_key: string;
  title: string;
  category?: string;
  description: string;
  alt: string;
}

/**
 * Gives the products in the website's catalogs a picture each, in one style, made in code after the
 * copy is checked. A product listed twice (a featured row and the full catalog) shares one picture.
 * Only the first `max` different products get one, in the order a visitor meets them. Services firms
 * and product ideas get none: a studio photograph does not show a service. `goods` says the business
 * sells or makes goods whatever its template is (a hardware shop may look like a builder's website).
 */
export function productPictures(
  spec: WebsiteSpec,
  options: {
    max: number;
    idea: boolean;
    taken: Iterable<string>;
    goods?: boolean;
    /** Products that have a photo keep it; only the others get one. For websites made before. */
    keep?: boolean;
  },
): { spec: WebsiteSpec; pictures: ProductPicture[] } {
  if (options.idea || options.max <= 0 || !(options.goods || PICTURED.has(spec.theme.template_key)))
    return { spec, pictures: [] };
  const next = structuredClone(spec);
  const taken = new Set([...options.taken, ...Object.keys(next.images)]);
  const byTitle = new Map<string, string>();
  const pictures: ProductPicture[] = [];
  let n = 0;
  if (options.keep)
    for (const page of next.pages)
      for (const s of page.sections)
        if (s.type === 'catalog')
          for (const i of s.items) if (i.image_key) byTitle.set(i.title.trim().toLowerCase(), i.image_key);
  const kept = new Set(byTitle.values()).size;
  for (const page of next.pages)
    for (const s of page.sections) {
      if (s.type !== 'catalog') continue;
      for (const item of s.items) {
        const title = item.title.trim().toLowerCase();
        let key = byTitle.get(title);
        if (!key) {
          if (kept + pictures.length >= options.max) continue;
          do key = `product_${++n}`;
          while (taken.has(key));
          taken.add(key);
          byTitle.set(title, key);
          const alt = clip(`Illustrative photo of ${item.title}`, 250);
          pictures.push({
            asset_key: key,
            title: item.title,
            ...(item.category ? { category: item.category } : {}),
            description: item.description,
            alt,
          });
          next.images[key] = { alt };
        }
        item.image_key = key;
      }
    }
  return { spec: pictures.length ? websiteSpecSchema.parse(next) : spec, pictures };
}

/**
 * The products of a stored website that never got a photo: it was made when fewer were allowed, or
 * before the image provider was set up. Photos that were tried and failed are not among them.
 */
export function missingPhotos(
  spec: WebsiteSpec,
  options: { max: number; idea: boolean; taken: Iterable<string> },
): { spec: WebsiteSpec; pictures: ProductPicture[] } {
  const items = spec.pages.flatMap((p) => p.sections.flatMap((s) => (s.type === 'catalog' ? s.items : [])));
  const goods = items.length > 0 && items.filter((i) => goodsIn(i.title)).length * 2 > items.length;
  return productPictures(spec, { ...options, goods, keep: true });
}
