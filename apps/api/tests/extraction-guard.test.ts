import type { OwnerExtraction } from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import { looksLikeTwoNames, validateExtraction } from '../src/pipeline/extraction.ts';
import { EXTRACTION_SYSTEM } from '../src/pipeline/prompts.ts';

const TEXT =
  'Mari company nu naam Balaji Namkeen na na Balaji Wafers and Namkeens chhe. Ame wafers ane namkeen banaviye chhiye.';

const raw = (
  name: string,
  quote: string,
  confidence: 'high' | 'medium' | 'low' = 'high',
): OwnerExtraction => ({
  owner: { full_name: null, contact_number: null },
  business: {
    name: { value: name, quote, confidence },
    description: null,
    industry: null,
    products_services: [
      { value: 'Wafers and namkeen', quote: 'Ame wafers ane namkeen banaviye chhiye', confidence: 'high' },
    ],
    target_customers: [],
    locations: [],
    service_areas: [],
    business_history: null,
    differentiators: [],
    process_details: [],
    website_preferences: [],
    social_links: [],
  },
  uncertain_statements: [],
  contradictions: [],
  possibly_multiple_owners: false,
});
const nameFlags = (r: ReturnType<typeof validateExtraction>) =>
  r.flags.filter((f) => f.field === 'business_name');

describe('a business name the owner corrected while speaking', () => {
  it('recognises two names joined into one', () => {
    expect(looksLikeTwoNames('Balaji Namkeen and Balaji Wafers and Namkeens')).toBe(true);
    expect(looksLikeTwoNames('Shree Traders or Shree Trading Company')).toBe(true);
    expect(looksLikeTwoNames('Patel & Patel Engineering')).toBe(true);
    expect(looksLikeTwoNames('Balaji Wafers and Namkeens')).toBe(false);
    expect(looksLikeTwoNames('Mehta and Associates')).toBe(false);
    expect(looksLikeTwoNames('Shiv CNC Works')).toBe(false);
  });

  it('flags a joined name for a person to check, and keeps a corrected one as it is', () => {
    const joined = validateExtraction(
      raw('Balaji Namkeen and Balaji Wafers and Namkeens', 'Balaji Namkeen na na Balaji Wafers and Namkeens'),
      TEXT,
      'IN',
      true,
    );
    expect(joined.businessName).toBe('Balaji Namkeen and Balaji Wafers and Namkeens');
    expect(nameFlags(joined).map((f) => f.code)).toContain('LOW_CONFIDENCE');

    const corrected = validateExtraction(
      raw('Balaji Wafers and Namkeens', 'Balaji Wafers and Namkeens'),
      TEXT,
      'IN',
      true,
    );
    expect(corrected.businessName).toBe('Balaji Wafers and Namkeens');
    expect(nameFlags(corrected)).toEqual([]);
  });

  it('asks the model to take the corrected version and never join alternatives', () => {
    expect(EXTRACTION_SYSTEM).toMatch(/final, corrected version and never join alternatives/);
    expect(EXTRACTION_SYSTEM).toMatch(/later one with confidence "low"/);
  });
});
