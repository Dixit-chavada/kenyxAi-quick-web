import { NOT_ENGLISH } from './checks.ts';
import { saysManagement, squash } from './management-need.ts';
import {
  asciiDigits,
  digitsFromText,
  LIST_FIELDS,
  missingDetails,
  mobileNumbers,
  phoneLabel,
  resolveContact,
  SINGLE_FIELDS,
  type BusinessData,
  type BusinessStage,
  type ExtractedValue,
  type MissingDetail,
  type OwnerExtraction,
  type ReviewFlag,
  type SoftwareInfo,
  type SoftwareNeed,
} from '@kenyx/shared';

export interface ExtractedFact {
  field: string;
  value: string;
  quote: string;
  confidence: ExtractedValue['confidence'];
}
export interface OwnerRecord {
  ownerName: string | null;
  contactOriginal: string | null;
  contactNormalized: string | null;
  businessName: string | null;
  data: BusinessData;
  facts: ExtractedFact[];
  flags: ReviewFlag[];
  /** False when the section does not describe a business at all. */
  sufficient: boolean;
  /**
   * What a website needs and nothing in this section gave (see missingDetails). Asked of the person
   * who ran the meeting; never a field with any evidence in the section.
   */
  missing: MissingDetail[];
  /** The name was not said; businessName is built from facts and must be confirmed by a person. */
  nameProvisional: boolean;
  /**
   * "startup" only when the person clearly plans a business that does not exist yet; "idea" when they
   * plan a digital product (a website, app, game or platform) rather than a shop or service business
   */
  stage: BusinessStage;
  /** Whether the owner needs software as well as a website, with their own words as evidence. */
  software: SoftwareInfo;
}

const LABELS: Record<string, string> = {
  owner_name: 'owner name',
  business_name: 'business name',
  products_services: 'products and services',
  target_customers: 'target customers',
  service_areas: 'service areas',
  business_history: 'business history',
  process_details: 'process details',
  website_preferences: 'website preferences',
  social_links: 'social links',
};
export const fieldLabel = (f: string) => LABELS[f] ?? f.replaceAll('_', ' ');

/**
 * "Balaji Namkeen and Balaji Wafers and Namkeens": two names joined by "and", "or" or "&" whose parts
 * start with the same word, as when an owner corrects the name while saying it.
 */
/** The flag that blocks approval until a person confirms a business name that was not said. */
export const NAME_NOT_CONFIRMED = 'NAME_NOT_CONFIRMED';
export const nameNotConfirmed = (name: string, foundAt?: string): ReviewFlag => ({
  code: NAME_NOT_CONFIRMED,
  field: 'business_name',
  message: foundAt
    ? `Business name was not said. We found '${name}' online (${foundAt}). Please confirm the real name before publishing.`
    : `Business name was not said. We used '${name}'. Please confirm the real name before publishing.`,
});

const SMALL_WORDS = new Set([
  'and',
  'or',
  'of',
  'for',
  'in',
  'on',
  'the',
  'a',
  'an',
  'to',
  'at',
  'by',
  'with',
]);
/** "digital marketing" gives "Digital Marketing"; acronyms such as CNC and GIDC stay as they are. */
const title = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w, i) => {
      if (/^[A-Z0-9&]{2,}$/.test(w)) return w;
      const lower = w.toLowerCase();
      if (i > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower[0] ? lower[0].toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** The place a business is in, as a short name: "Rajkot, near Gondal Chowkdi" gives "Rajkot". */
function areaOf(locations: string[]): string | null {
  for (const loc of locations) {
    const parts = loc
      .split(',')
      .map((p) => p.trim())
      .filter(
        (p) => p && !/\d/.test(p) && !/^(?:near|inside|opposite|opp\.?|behind|next to|beside)\b/i.test(p),
      );
    // At most two words: "Metoda GIDC", never a whole address
    const area = parts.at(-1);
    if (area && words(area).length <= 2) return title(area);
  }
  return null;
}

/**
 * Trades with a name customers use for such a business: "Rakesh Patel Jewellers" with the owner's name,
 * "Jewellery Studio Rajkot" with the area ("{area}" marks where the area goes when it does not follow
 * the trade, as in "Mahisagar Dairy"). Specific trades come first; the last line catches a shop
 * described only by its range ("about 20 to 25 different products").
 */
const TRADE_NAMES: [RegExp, owner: string, plain: string][] = [
  [/\b(?:jewel\w*|ornaments?|gold\s*smith|goldsmith)\b/i, 'Jewellers', 'Jewellery Studio'],
  [/\b(?:dairy|dairies|milk|ghee|paneer|curd|buttermilk)\b/i, 'Dairy', '{area} Dairy'],
  [
    /\b(?:cnc|vmc|machin\w*|lathe|milling|turning|fabricat\w*|engineering works?|job work|gears?|shafts?)\b/i,
    'Engineering',
    'Engineering Works',
  ],
  [/\b(?:namkeens?|wafers?|farsan|snacks?)\b/i, 'Namkeen', '{area} Namkeen House'],
  [/\b(?:bakery|bakers?|cakes?)\b/i, 'Bakers', '{area} Bakery'],
  [/\b(?:salons?|parlou?rs?|beauty|makeup|make-up|spa)\b/i, 'Beauty Studio', 'Beauty Studio'],
  [/\b(?:garage|car repairs?|car service|vehicle servic\w*|two[- ]wheelers?)\b/i, 'Motors', 'Auto Garage'],
  [/\b(?:laptops?|computers?|mobiles?|cctv|electronics?)\b/i, 'Electronics', 'Electronics'],
  [/\b(?:sarees?|textiles?|garments?|clothing|fabrics?)\b/i, 'Textiles', 'Textiles'],
  [/\b(?:furniture)\b/i, 'Furniture', 'Furniture'],
  [/\b(?:restaurant|cafe|café|catering|tiffin)\b/i, 'Kitchen', 'Kitchen'],
  [/\b(?:products?|shop|store|stores|goods|items|retail\w*|sells?)\b/i, 'Stores', 'General Store'],
];
/** Words a name made of facts never starts with, and text that is a sentence rather than a trade. */
const NOT_A_TRADE = /^(?:about|around|approx\w*|nearly|over|more|less|some|many|all|we|our|i|my|the|a|an)\b/i;

/** A short trade phrase ("digital marketing"), or null for a sentence, a count or a list. */
function shortTrade(text: string | null | undefined): string | null {
  const t = text
    ?.trim()
    .replace(/[.]+$/, '')
    .replace(/\s+(?:services?|business|work)$/i, '');
  if (!t || NOT_A_TRADE.test(t) || /[\d,;:()/]/.test(t)) return null;
  const w = words(t);
  return w.length >= 1 && w.length <= 3 ? title(t) : null;
}

/**
 * A descriptive name made only of facts, for a business whose name was not said: two to four words,
 * never a sentence, a count or a phrase with a comma. "<Owner> <Trade>" when the owner's name is
 * known ("Rakesh Patel Jewellers"), otherwise "<Trade> <Area>" ("Jewellery Studio Rajkot"). Never a
 * brand-like name. Null when there is too little to describe the business; a person confirms it.
 */
export function provisionalName(owner: string | null, data: BusinessData): string | null {
  const trade = tradeOf(data);
  if (!trade) return null;
  const [ownerTrade, plainTrade] = trade;
  // A person's name keeps its own spelling; only a lowercase first letter is raised.
  const person = words(owner?.replace(/[^\p{L}\p{M}\s.'-]/gu, ' ') ?? '')
    .map((w) => (/^\p{Ll}/u.test(w) ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
  const fits = (name: string) => (words(name).length <= 4 ? name : null);
  if (person) return fits(`${person} ${ownerTrade}`) ?? fits(`${words(person)[0]} ${ownerTrade}`);
  const area = areaOf(data.locations);
  if (!area) return null;
  const place = (a: string) =>
    plainTrade.includes('{area}') ? plainTrade.replace('{area}', a) : `${plainTrade} ${a}`;
  return fits(place(area)) ?? fits(place(words(area)[0]!));
}

/** The trade as customers name it, with the owner's name and without: ["Engineering", "Engineering Works"]. */
function tradeOf(data: BusinessData): [owner: string, plain: string] | null {
  const others = [data.description, ...data.products_services].filter((s): s is string => !!s);
  if (!data.industry?.trim() && !others.length) return null;
  const specific = TRADE_NAMES.slice(0, -1);
  const known = (texts: (string | null)[]) =>
    specific.find(([re]) => texts.some((s) => !!s && re.test(s))) ?? null;
  const asPair = (p: string | null) => (p ? ([null, p, p] as const) : null);
  // The industry the owner named wins over a word in the description; the catch-all for shops is last.
  const [, ownerTrade, plainTrade] =
    known([data.industry]) ??
    asPair(shortTrade(data.industry)) ??
    known(others) ??
    asPair(data.products_services.map(shortTrade).find((p) => p) ?? null) ??
    ([data.industry ?? '', ...others].some((s) => TRADE_NAMES.at(-1)![0].test(s))
      ? TRADE_NAMES.at(-1)!
      : [null, null, null]);
  return ownerTrade && plainTrade ? [ownerTrade, plainTrade] : null;
}

/**
 * The last resort for a business whose name, owner and place were all not said: the trade alone
 * ("Engineering Works", "Dairy", "General Store"), so that what the owner told us still becomes a
 * website. Like every name made of facts it is flagged, and a person confirms the real name before
 * the website can be approved. Null when the trade is not known either.
 */
export function tradeName(data: BusinessData): string | null {
  // A short answer typed by a person ("Ice cream") names the trade as well.
  const plain = (tradeOf(data)?.[1] ?? shortTrade(data.description))
    ?.replace('{area}', '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain && words(plain).length <= 4 ? plain : null;
}

export function looksLikeTwoNames(name: string): boolean {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.toLowerCase();
  if (!first || words.length < 4) return false;
  for (let i = 1; i < words.length - 1; i++) {
    if (/^(?:and|or|&)$/i.test(words[i]!) && words[i + 1]!.toLowerCase() === first) return true;
  }
  return false;
}

const RANK = { high: 3, medium: 2, low: 1 } as const;

/**
 * Whether the owner needs software, from the interview. Only words really in this owner's section
 * count, and anything uncertain leaves the need at "website": the website is made either way, and a
 * person can change the need in the admin panel. Nothing here becomes a review flag or a website fact.
 */
export function readSoftwareNeed(
  business: Pick<OwnerExtraction['business'], 'software' | 'software_needs'> & {
    startup?: ExtractedValue | null;
  },
  sectionText: string,
): SoftwareInfo {
  const section = ` ${squash(sectionText)} `;
  const inSection = (v: ExtractedValue | null | undefined): v is ExtractedValue => {
    const quote = v ? squash(v.quote) : '';
    return !!v?.value.trim() && quote.length > 0 && section.includes(quote);
  };
  const clip = (s: string, max: number) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const evidence = (business.software_needs ?? [])
    .filter(inSection)
    .map((v) => ({ value: clip(v.value, 300), quote: clip(v.quote, 500), confidence: v.confidence }));
  const said = inSection(business.software) ? business.software : null;
  if (said && !evidence.some((e) => squash(e.quote) === squash(said.quote))) {
    evidence.unshift({
      value: 'Wants software to run the business',
      quote: clip(said.quote, 500),
      confidence: said.confidence,
    });
  }
  const sure = (c: ExtractedValue['confidence']) => c !== 'low';
  // A sentence that plainly asks for something to manage the business with counts even when the AI
  // missed it or was unsure. Not for a product idea: that person wants a product for others.
  const idea = /\bidea\b/i.test(business.startup?.value ?? '');
  const managing = idea || evidence.some((e) => sure(e.confidence)) ? null : saysManagement(sectionText);
  const unique = [...new Map(evidence.map((e) => [squash(e.quote), e])).values()].slice(0, 12);
  if (managing) {
    unique.unshift({
      value: 'Wants software to manage the business',
      quote: clip(managing, 500),
      confidence: 'medium',
    });
  }
  let need: SoftwareNeed = 'website';
  if (said && sure(said.confidence)) {
    need = /^\s*software\b/i.test(said.value) && !/\bboth\b/i.test(said.value) ? 'software' : 'both';
  } else if (unique.some((e) => sure(e.confidence))) need = 'both';
  const best = [said?.confidence, ...unique.map((e) => e.confidence)]
    .filter((c): c is ExtractedValue['confidence'] => !!c)
    .sort((a, b) => RANK[b] - RANK[a])[0];
  return { need, confidence: best ?? null, evidence: unique, source: 'ai', requirements: null };
}

/**
 * Turns an AI answer into a record that can be trusted. A value survives only if the words
 * it quotes are really in this owner's section, whatever the model claimed.
 */
export function validateExtraction(
  raw: OwnerExtraction,
  sectionText: string,
  region: string,
  boundaryConfirmed: boolean,
): OwnerRecord {
  const flags: ReviewFlag[] = [];
  const facts: ExtractedFact[] = [];
  const section = ` ${squash(sectionText)} `;

  const accept = (field: string, v: ExtractedValue | null): string | null => {
    const value = v?.value.trim();
    if (!v || !value) return null;
    const quote = squash(v.quote);
    if (!quote || !section.includes(quote)) {
      flags.push({
        code: 'UNSUPPORTED',
        field,
        message: `A value for ${fieldLabel(field)} was left out because it could not be found in the transcript.`,
      });
      return null;
    }
    const spokenDigits = digitsFromText(v.quote).digits;
    const unsupported = (asciiDigits(value).match(/\d+/g) ?? []).filter(
      (n) => !quote.includes(n) && !spokenDigits.includes(n),
    );
    if (unsupported.length) {
      flags.push({
        code: 'CHECK_NUMBER',
        field,
        message: `Please check the number ${unsupported.join(', ')} in ${fieldLabel(field)}: “${v.quote}”`,
      });
    } else if (v.confidence === 'low') {
      flags.push({
        code: 'LOW_CONFIDENCE',
        field,
        message: `Please check ${fieldLabel(field)}: “${value}”`,
      });
    }
    facts.push({ field, value, quote: v.quote, confidence: v.confidence });
    return value;
  };

  const { owner, business } = raw;
  // A business that does not exist yet, only when the words for it are in the transcript and clear.
  // Anything less leaves the business as it is treated today ("existing"), with a note to check.
  let stage: BusinessStage = 'existing';
  const plan = business.startup;
  if (plan?.quote && section.includes(squash(plan.quote))) {
    const idea = /\bidea\b/i.test(plan.value);
    if (plan.confidence === 'low') {
      flags.push({
        code: 'LOW_CONFIDENCE',
        field: 'business_stage',
        message: idea
          ? `Please check whether this is an idea for a website or app: “${plan.quote}”`
          : `Please check whether this is a new business that has not started yet: “${plan.quote}”`,
      });
    } else {
      stage = idea ? 'idea' : 'startup';
      facts.push({
        field: 'business_stage',
        value: stage,
        quote: plan.quote,
        confidence: plan.confidence,
      });
    }
  }
  /** A spelling that is not in the transcript, such as a name spoken in Gujarati, needs a human look. */
  const acceptName = (field: string, v: ExtractedValue | null): string | null => {
    const value = accept(field, v);
    if (value && !section.includes(squash(value))) {
      flags.push({
        code: 'CHECK_SPELLING',
        field,
        message: `Please check the English spelling of the ${fieldLabel(field)}: “${value}” (heard as “${v!.quote}”)`,
      });
    }
    return value;
  };
  const ownerName = acceptName('owner_name', owner.full_name);
  let businessName = acceptName('business_name', business.name);
  // A safety net for a self-correction the model joined instead of resolving.
  if (businessName && looksLikeTwoNames(businessName)) {
    flags.push({
      code: 'LOW_CONFIDENCE',
      field: 'business_name',
      message: `Please check the business name: “${businessName}” may combine a name and its correction.`,
    });
  }

  const contact = resolveContact(
    owner.contact_number &&
      (digitsFromText(owner.contact_number.value).digits
        ? owner.contact_number.value
        : owner.contact_number.quote),
    sectionText,
    region,
  );
  if (contact.uncertain)
    flags.push({ code: 'CHECK_CONTACT', field: 'contact_number', message: contact.uncertain });
  else if (contact.original && owner.contact_number?.confidence === 'low') {
    flags.push({
      code: 'CHECK_CONTACT',
      field: 'contact_number',
      message: 'Please confirm the contact number.',
    });
  }
  // Another mobile number in the same part: the owner's second one, a corrected one, or that of somebody
  // talking nearby. Which one is the owner's is for a person to say.
  const others = contact.normalized ? mobileNumbers(sectionText).filter((n) => n !== contact.normalized) : [];
  if (others.length) {
    flags.push({
      code: 'CHECK_CONTACT',
      field: 'contact_number',
      message: `Another mobile number was also heard (${others.map(phoneLabel).join(', ')}). Please check which one is the owner’s.`,
    });
  }

  const data = {} as BusinessData;
  for (const f of SINGLE_FIELDS) data[f] = accept(f, business[f]);
  for (const f of LIST_FIELDS) {
    const values = business[f].map((v) => accept(f, v)).filter((v) => v !== null);
    data[f] = [...new Set(values.map((v) => v.slice(0, 500)))].slice(0, 40);
  }

  const missing = (field: string, message: string) => flags.push({ code: 'MISSING', field, message });
  if (!ownerName) missing('owner_name', 'The owner’s name was not understood.');
  // A business whose name was not said still gets a website, under a name made only of facts; a
  // person must confirm the real name before it can be approved.
  let nameProvisional = false;
  if (!businessName) {
    // Nothing else to name it by: the trade alone, for a business that already runs (one being
    // started gets suggested names when its website is made).
    const provisional = provisionalName(ownerName, data) ?? (stage === 'existing' ? tradeName(data) : null);
    if (provisional) {
      businessName = provisional;
      nameProvisional = true;
      flags.push(nameNotConfirmed(provisional));
    } else {
      missing('business_name', 'The business name was not understood. Add it before generating a website.');
    }
  }
  if (!data.description && !data.products_services.length) {
    missing('description', 'There is not enough information about what the business does.');
  }
  raw.contradictions.forEach((c) => flags.push({ code: 'CONTRADICTION', message: c }));
  if (raw.uncertain_statements.length) {
    flags.push({
      code: 'UNASSIGNED',
      message: `${raw.uncertain_statements.length} statement(s) could not be attributed with confidence and were not used.`,
    });
  }
  if (raw.possibly_multiple_owners) {
    flags.push({
      code: 'MULTIPLE_OWNERS',
      message: 'This section may contain more than one owner. Check the boundary.',
    });
  }
  if (!boundaryConfirmed) {
    flags.push({
      code: 'BOUNDARY',
      message: 'This owner’s section boundary was not confirmed by the operator.',
    });
  }

  const software = readSoftwareNeed(business, sectionText);
  // What the website cannot be made without and nothing in the interview gave. A section that is
  // about a business (its name, its customers, how it works, its history, a plan, or software to
  // run it) is kept and these are asked; only a section with none of that is passed over.
  const needs = missingDetails(data);
  const aboutBusiness =
    !!businessName ||
    stage !== 'existing' ||
    software.evidence.length > 0 ||
    !!data.business_history ||
    [
      data.target_customers,
      data.service_areas,
      data.differentiators,
      data.process_details,
      data.website_preferences,
    ].some((l) => l.length > 0);
  const unique = [...new Map(flags.map((f) => [f.message, f])).values()];
  return {
    ownerName,
    contactOriginal: contact.original,
    contactNormalized: contact.normalized,
    businessName,
    data,
    facts,
    flags: unique,
    // Nothing about a business at all (small talk, a greeting, only a name or a place) is still skipped.
    sufficient: !needs.length || aboutBusiness,
    missing: needs,
    nameProvisional,
    stage,
    software,
  };
}

/** Can a truthful website be written from this data? */
export function websiteReadiness(name: string | null, data: BusinessData): string | null {
  if (!name?.trim()) return 'Add the business name to generate a website.';
  if (NOT_ENGLISH.test(name)) return 'Write the business name in English letters to generate a website.';
  if (missingDetails(data).length) {
    return 'Add a business description or at least one product or service to generate a website.';
  }
  return null;
}
