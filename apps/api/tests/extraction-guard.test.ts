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

describe('other voices around the interview', () => {
  const OWNER = 'Maru naam Paresh Bhatt chhe, number nain et tu faiv ziro nain et tu faiv ziro.';
  const heard = (text: string) => {
    const r = raw('Navkar Plastics', 'Navkar Plastics');
    r.business.products_services = [];
    r.owner.contact_number = {
      value: '9825098250',
      quote: 'nain et tu faiv ziro nain et tu faiv ziro',
      confidence: 'high',
    };
    const record = validateExtraction(r, `${text} Amari company Navkar Plastics.`, 'IN', true);
    return { ...record, contactFlags: record.flags.filter((f) => f.code === 'CHECK_CONTACT') };
  };
  it('reads a number said in English digits with a local spelling', () => {
    expect(heard(OWNER).contactNormalized).toBe('+919825098250');
  });
  it('a second mobile number is for a person to check, and never replaces the owner’s', () => {
    const two = heard(`Number lakho 81285 57306. ${OWNER}`);
    expect(two.contactNormalized).toBe('+919825098250');
    expect(two.contactFlags.map((f) => f.message).join()).toContain('+91 81285 57306');
    // The same number said twice is one number
    expect(
      heard(`98250 98250. ${OWNER}`)
        .contactFlags.map((f) => f.message)
        .join(),
    ).not.toContain('Another');
  });
  it('tells the model whom to listen to', () => {
    expect(EXTRACTION_SYSTEM).toMatch(
      /Never take a name, a number, a business, a product, a place or a need from them/,
    );
    expect(EXTRACTION_SYSTEM).toMatch(/counts like the owner's own words/);
  });
});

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
