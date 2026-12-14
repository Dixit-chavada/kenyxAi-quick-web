import { NOT_ENGLISH } from './checks.ts';
import {
  asciiDigits,
  digitsFromText,
  LIST_FIELDS,
  resolveContact,
  SINGLE_FIELDS,
  type BusinessData,
  type BusinessStage,
  type ExtractedValue,
  type OwnerExtraction,
  type ReviewFlag,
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
  /** The name was not said; businessName is built from facts and must be confirmed by a person. */
  nameProvisional: boolean;
  /**
   * "startup" only when the person clearly plans a business that does not exist yet; "idea" when they
   * plan a digital product (a website, app, game or platform) rather than a shop or service business
   */
  stage: BusinessStage;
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

const squash = (s: string) =>
  asciiDigits(s.normalize('NFC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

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

const title = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => (/^[a-z]/.test(w) ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
/** The place a business is in, as a short name: "Rajkot, near Gondal Chowkdi" gives "Rajkot". */
function areaOf(locations: string[]): string | null {
  for (const loc of locations) {
    const parts = loc
      .split(',')
      .map((p) => p.trim())
      .filter(
        (p) => p && !/\d/.test(p) && !/^(?:near|inside|opposite|opp\.?|behind|next to|beside)\b/i.test(p),
      );
    if (parts.length) return parts.at(-1)!;
  }
  return null;
}

/**
 * A descriptive name made only of facts, for a business whose name was not said: "<Owner> <Trade>",
 * or "<Trade> Services, <Area>" without an owner. Never a brand-like name. Null when there is too
 * little to describe the business.
 */
export function provisionalName(owner: string | null, data: BusinessData): string | null {
  const trade = data.industry?.trim() || data.products_services[0]?.trim() || null;
  if (!trade) return null;
  const tradeName = title(trade.replace(/[.]+$/, '')).slice(0, 60);
  if (owner?.trim()) return `${owner.trim()} ${tradeName}`.slice(0, 120);
  const area = areaOf(data.locations);
  if (!area) return null;
  const servicey = /\b(?:services?|works?|shop|store|centre|center|traders?)\b/i.test(tradeName);
  const described = data.industry?.trim() && !servicey ? `${tradeName} Services` : tradeName;
  return `${described}, ${area}`.slice(0, 120);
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
    const provisional = provisionalName(ownerName, data);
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

  const unique = [...new Map(flags.map((f) => [f.message, f])).values()];
  return {
    ownerName,
    contactOriginal: contact.original,
    contactNormalized: contact.normalized,
    businessName,
    data,
    facts,
    flags: unique,
    // Nothing to build from (no trade, services or description, and no name) is still skipped.
    sufficient: !!(businessName || data.description || data.products_services.length || data.industry),
    nameProvisional,
    stage,
  };
}

/** Can a truthful website be written from this data? */
export function websiteReadiness(name: string | null, data: BusinessData): string | null {
  if (!name?.trim()) return 'Add the business name to generate a website.';
  if (NOT_ENGLISH.test(name)) return 'Write the business name in English letters to generate a website.';
  if (!data.description?.trim() && !data.products_services.length) {
    return 'Add a business description or at least one product or service to generate a website.';
  }
  return null;
}
