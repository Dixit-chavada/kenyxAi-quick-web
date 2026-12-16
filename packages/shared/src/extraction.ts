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

export interface ReviewFlag {
  code: string;
  field?: string;
  message: string;
}

/** What the AI returns when asked for names for a business being started. Conflicts are checked separately. */
export const nameSuggestionsSchema = z.object({
  suggestions: z.array(z.object({ name: z.string(), reason: z.string() })),
});
