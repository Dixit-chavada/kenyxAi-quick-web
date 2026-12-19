import { z } from 'zod';

/** One value the AI read out of a transcript section, with the words that support it. */
export const extractedValue = z.object({
  value: z.string(),
  quote: z.string().describe('Exact words copied from the transcript section that support this value'),
  confidence: z.enum(['high', 'medium', 'low']),
});
export type ExtractedValue = z.infer<typeof extractedValue>;

const single = extractedValue.nullable();
const many = z.array(extractedValue);

export const ownerExtractionSchema = z.object({
  owner: z.object({ full_name: single, contact_number: single }),
  business: z.object({
    name: single,
    description: single,
    industry: single,
    products_services: many,
    target_customers: many,
    locations: many,
    service_areas: many,
    business_history: single,
    differentiators: many,
    process_details: many,
    website_preferences: many,
    social_links: many,
    // Only when the person clearly plans to start a business that does not exist yet
    startup: single.default(null),
    // Added later: whether the owner needs software to run the business, and what it should do
    software: single.default(null),
    software_needs: many.default([]),
  }),
  uncertain_statements: z.array(z.object({ quote: z.string(), reason: z.string() })),
  contradictions: z.array(z.string()),
  possibly_multiple_owners: z.boolean(),
});
/** As answered by the AI, or stored before startup detection existed: the startup field may be missing. */
export type OwnerExtraction = z.input<typeof ownerExtractionSchema>;

/** Whether the business exists already, is about to be started, or is an idea for a digital product. */
export type BusinessStage = 'existing' | 'startup' | 'idea';
/** A suggested name for a business that is being started, with the result of a quick search. */
export interface NameSuggestion {
  name: string;
  reason: string;
  /** A business with the same or a very similar name was found in the same trade and region */
  conflict: boolean;
  conflictUrl?: string;
}

export const SINGLE_FIELDS = ['description', 'industry', 'business_history'] as const;
export const LIST_FIELDS = [
  'products_services',
  'target_customers',
  'locations',
  'service_areas',
  'differentiators',
  'process_details',
  'website_preferences',
  'social_links',
] as const;

const list = z.array(z.string().trim().min(1).max(500)).max(40);

/** Validated business data as stored and edited. */
export const businessDataSchema = z.strictObject({
  description: z.string().max(4000).nullable(),
  industry: z.string().max(200).nullable(),
  business_history: z.string().max(2000).nullable(),
  products_services: list,
  target_customers: list,
  locations: list,
  service_areas: list,
  differentiators: list,
  process_details: list,
  website_preferences: list,
  social_links: list,
});
export type BusinessData = z.infer<typeof businessDataSchema>;

/**
 * Stored business data in the current shape. Data from earlier versions may miss a field added
 * later or hold a single text where a list is expected; nothing here throws.
 */
export function businessDataOf(raw: unknown): BusinessData {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const data = {} as BusinessData;
  for (const f of SINGLE_FIELDS) {
    const v = source[f];
    data[f] = typeof v === 'string' ? v : null;
  }
  for (const f of LIST_FIELDS) {
    const v = source[f];
    const items = Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : [];
    data[f] = items.filter((i): i is string => typeof i === 'string');
  }
  return data;
}

const NOT_A_PLACE = /^(?:near|nr\.?|inside|opposite|opp\.?|behind|next to|beside|in front of|at|on)\b/i;
/** Regions too wide to tell two businesses apart; left out when a town is known. */
const WIDE = /^(?:india|gujarat|maharashtra|rajasthan|madhya pradesh|delhi|karnataka|uttar pradesh)$/i;

/**
 * Where a business is, short enough for a list: "Plot 12, Metoda GIDC, Rajkot, Gujarat" gives
 * "Metoda GIDC, Rajkot", and the locations "Metoda GIDC" and "Rajkot" give the same. Parts with
 * numbers (plot and shop numbers) and "near …" directions are left out, and a state only stays
 * when nothing narrower is known. At most two parts; null when no location gives a short place.
 */
export function placeOf(locations: readonly unknown[] | null | undefined): string | null {
  const found: string[] = [];
  for (const loc of locations ?? []) {
    if (typeof loc !== 'string') continue;
    const parts = loc
      .split(/[,\n;]/)
      // A PIN code after the town ("Rajkot - 360002") leaves the town
      .map((p) =>
        p
          .replace(/[\s-]*\b\d{6}\b[\s-]*/g, ' ')
          .trim()
          .replace(/[.\s-]+$/, ''),
      )
      .filter((p) => p && !/\d/.test(p) && !NOT_A_PLACE.test(p) && p.split(/\s+/).length <= 3);
    const narrow = parts.filter((p) => !WIDE.test(p));
    // The end of an address is the town; of one location, at most its last two parts
    found.push(...(narrow.length ? narrow : parts).slice(-2));
  }
  const narrow = found.filter((p) => !WIDE.test(p));
  const unique = [...new Map((narrow.length ? narrow : found).map((p) => [p.toLowerCase(), p])).values()];
  const chosen = unique.slice(0, 2);
  if (!chosen.length) return null;
  const place = chosen.join(', ');
  return place.length <= 60 ? place : chosen[0]!.slice(0, 60);
}

/**
 * A detail a website cannot be made without, asked of the person who ran the meeting only when
 * nothing in the interview gave it. The business name is never one (a name made of facts is used
 * until a person confirms one), and neither is the phone number, the place or anything else.
 */
export interface MissingDetail {
  /** The business data field the answer is saved to */
  field: 'description';
  /** The question, in plain words the business owner may read too */
  question: string;
}

/**
 * What a website needs and the interview did not give: what the business sells, makes or does.
 * Any of a description, a product or service, or a trade is enough. Empty when nothing is missing.
 */
export function missingDetails(
  data: Pick<BusinessData, 'description' | 'industry' | 'products_services'>,
): MissingDetail[] {
  const known =
    !!data.description?.trim() || !!data.industry?.trim() || data.products_services.some((p) => p.trim());
  return known ? [] : [{ field: 'description', question: 'What does the business sell or make?' }];
}

/** What an unclear part is about. `business`: what the business makes, sells or does. */
export type UnclearAbout = 'owner_name' | 'business_name' | 'contact_number' | 'business' | 'passage';

/**
 * A part of the recording that was still not understood after it was transcribed again. A person is
 * asked: they listen to it and correct the text, or leave it as it was heard.
 */
export interface UnclearPart {
  /** Names the part within its business */
  id: string;
  about: UnclearAbout;
  /** What was heard, to correct. Empty when nothing was. */
  heard: string;
  /** What else was heard there */
  choices: string[];
  /** Where it is in the saved recording */
  clip: { recordingId: string; startMs: number; endMs: number } | null;
}

export interface ReviewFlag {
  code: string;
  field?: string;
  message: string;
  /**
   * Set while a person is still asked about it (on the meeting screen). With `hold`, the first website
   * waits for the answer; `quote` is the place in the transcript that an answer corrects.
   */
  ask?: UnclearPart & { hold: boolean; quote: string | null };
}

/** The questions still open among the flags of a business */
export const openQuestions = (flags: readonly ReviewFlag[] | null | undefined) =>
  (Array.isArray(flags) ? flags : []).flatMap((f) => (f?.ask ? [f.ask] : []));

/** What the AI returns when asked for names for a business being started. Conflicts are checked separately. */
export const nameSuggestionsSchema = z.object({
  suggestions: z.array(z.object({ name: z.string(), reason: z.string() })),
});
