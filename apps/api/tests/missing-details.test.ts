import { missingDetails, type OwnerExtraction } from '@kenyx/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tradeName, validateExtraction } from '../src/pipeline/extraction.ts';
import { EXTRACTION_PROMPT_VERSION, EXTRACTION_SYSTEM } from '../src/pipeline/prompts.ts';
import { Client, fakeExtraction, harness, payload, type Harness } from './helpers.ts';

/** The user's own test: workers, deliveries and attendance, and software; no name, trade or place. */
const FAMILY =
  'Contact number 9361023 1. And mera family chhe jemaa work kare chhe ane mare ek website banavi chhe jemaa workar ma pan ek record maintain chhe ane amari delivery ma new product tame purchase kari shako ema pan ek record maintain chhe ane kon kyare aave chhe, kon ketlu mare chhe Ye software';

const q = (value: string, quote: string, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  quote,
  confidence,
});
const empty = () => fakeExtraction('');

/** The worst case for FAMILY: only the software need and the number were read, nothing about the trade. */
const familyNoTrade = (): OwnerExtraction => {
  const e = empty();
  return {
    ...e,
    owner: { full_name: null, contact_number: q('9361023 1', 'Contact number 9361023 1', 'low') },
    business: {
      ...e.business,
      software: q('both', 'mare ek website banavi chhe'),
      software_needs: [
        q('Keep a record of each worker', 'workar ma pan ek record maintain chhe'),
        q('Record who comes when and how much each is paid', 'kon kyare aave chhe, kon ketlu mare chhe'),
      ],
    },
  };
};
/** FAMILY as the extraction prompt is asked to read it: what the words show, with the words that show it. */
const familyInferred = (): OwnerExtraction => {
  const e = familyNoTrade();
  return {
    ...e,
    business: {
      ...e.business,
      description: q(
        'Sells and delivers products to customers',
        'amari delivery ma new product tame purchase kari shako',
        'medium',
      ),
    },
  };
};

describe('what a website needs', () => {
  it('is what the business sells, makes or does: any description, product or trade is enough', () => {
    const none = { description: null, industry: null, products_services: [] };
    expect(missingDetails(none)).toEqual([
      { field: 'description', question: 'What does the business sell or make?' },
    ]);
    expect(missingDetails({ ...none, industry: 'Dairy' })).toEqual([]);
    expect(missingDetails({ ...none, products_services: ['Gears'] })).toEqual([]);
    expect(missingDetails({ ...none, description: 'Makes gears' })).toEqual([]);
  });

  it('extract-v9 asks the model to read the trade from clues, never to invent names or numbers', () => {
    expect(EXTRACTION_PROMPT_VERSION).toBe('extract-v9');
    expect(EXTRACTION_SYSTEM).toMatch(/use every such clue/);
    expect(EXTRACTION_SYSTEM).toMatch(
      /Never invent a business name, a product name, a number, a place or a price/,
    );
  });
});

describe('a section about a business whose trade was not said', () => {
  it('the user’s transcript is kept, not passed over, and only what it sells is asked', () => {
    const r = validateExtraction(familyNoTrade(), FAMILY, 'IN', true);
    expect(r.sufficient).toBe(true);
    // Exactly the one missing detail: not the name, not the phone number, not the place
    expect(r.missing).toEqual([{ field: 'description', question: 'What does the business sell or make?' }]);
    // The incomplete number stays a flag to check, as before
    expect(r.flags.map((f) => f.code)).toContain('CHECK_CONTACT');
    expect(r.software.need).toBe('both');
  });

  it('asks nothing when the words show what the business does, and names it by its trade', () => {
    const r = validateExtraction(familyInferred(), FAMILY, 'IN', true);
    expect(r.sufficient).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.data.description).toBe('Sells and delivers products to customers');
    // No name, owner or place was said: the trade alone, flagged until a person confirms the name
    expect(r.businessName).toBe('General Store');
    expect(r.nameProvisional).toBe(true);
    expect(r.flags.map((f) => f.code)).toContain('NAME_NOT_CONFIRMED');
  });

  it('reads the trade from clues such as milk collection or CNC machines, and asks nothing', () => {
    const milk = 'Savare kheduto dudh bharavva aave chhe, ane amare dar das divase hisab karvo pade chhe.';
    const dairy = empty();
    dairy.business.industry = q('Milk collection centre', 'kheduto dudh bharavva aave chhe', 'medium');
    dairy.business.software_needs = [q('Calculate farmer payments every ten days', 'dar das divase hisab')];
    const d = validateExtraction(dairy, milk, 'IN', true);
    expect(d).toMatchObject({ sufficient: true, missing: [], businessName: 'Dairy', nameProvisional: true });

    const cnc = 'Amara CNC machine par job work aave chhe. Kon operator kyare aave chhe e record joie.';
    const shop = empty();
    shop.business.description = q(
      'Does CNC machining job work',
      'CNC machine par job work aave chhe',
      'medium',
    );
    const c = validateExtraction(shop, cnc, 'IN', true);
    expect(c).toMatchObject({ sufficient: true, missing: [], businessName: 'Engineering Works' });
  });

  it('a value whose words are not in the section is still left out, and then asked', () => {
    const made = familyNoTrade();
    made.business.description = q('Sells groceries', 'we sell groceries in Rajkot', 'high');
    const r = validateExtraction(made, FAMILY, 'IN', true);
    expect(r.data.description).toBeNull();
    expect(r.missing.map((m) => m.field)).toEqual(['description']);
  });

  it('still passes over a section with no business at all', () => {
    const r = validateExtraction(
      fakeExtraction('Thank you all, goodbye now.'),
      'Thank you all, goodbye now.',
      'IN',
      true,
    );
    expect(r.sufficient).toBe(false);
    // A name and a place alone are not about a business either (as before)
    const named = empty();
    named.owner.full_name = q('Ketan Shah', 'My name is Ketan Shah');
    named.business.locations = [q('Rajkot', 'We are in Rajkot')];
    expect(validateExtraction(named, 'My name is Ketan Shah. We are in Rajkot.', 'IN', true).sufficient).toBe(
      false,
    );
  });

  it('names a business by its trade alone only when nothing else names it', () => {
    const blank = {
      description: null,
      industry: null,
      business_history: null,
      products_services: [],
      target_customers: [],
      locations: [],
      service_areas: [],
      differentiators: [],
      process_details: [],
      website_preferences: [],
      social_links: [],
    };
    expect(tradeName(blank)).toBeNull();
    expect(tradeName({ ...blank, industry: 'Dairy' })).toBe('Dairy');
    expect(tradeName({ ...blank, description: 'Ice cream' })).toBe('Ice Cream');
    expect(tradeName({ ...blank, products_services: ['Gold jewellery'] })).toBe('Jewellery Studio');
  });
});

describe('asking the person who ran the meeting', () => {
  let h: Harness;
  let admin: Client;
  beforeEach(async () => {
    h = await harness();
    admin = await Client.signUp(h, 'D');
    h.text.intercept = (task, user) =>
      task === 'owner_extraction' && payload<string>(user, 'transcript_section').includes('workar')
        ? familyNoTrade()
        : undefined;
  });
  afterEach(() => h?.close());

  it('keeps the owner waiting for details, saves the answer as typed by a person, then makes the website and demo', async () => {
    const { id, jobId, results } = await admin.meeting(FAMILY);
    expect(results.status).toBe('COMPLETED');
    expect(results.cards).toHaveLength(1);
    const card = results.cards[0];
    expect(card.website).toBeNull();
    expect(card.missing).toEqual([
      { field: 'description', question: 'What does the business sell or make?' },
    ]);
    expect(card.heard).toMatch(/^Contact number 9361023 1\. And mera family/);
    expect(card.heard.length).toBeLessThanOrEqual(221);
    const job = await admin.ok('GET', `/api/processing-jobs/${jobId}`);
    expect(job.status).toBe('COMPLETED');
    expect(job.items[0].status).toBe('COMPLETED_WITH_WARNINGS');
    expect(job.items[0].warnings.join(' ')).toMatch(/What does the business sell or make\?/);

    // The number was not heard whole either, which is asked first. Left as heard, the rest is still asked.
    expect(card).toMatchObject({ held: true, unclear: [{ about: 'contact_number', heard: '9361023 1' }] });
    expect(await admin.ok('POST', `/api/businesses/${card.businessId}/unclear`, {})).toEqual({ jobId: null });

    // Closing the question changes nothing: the results still ask, and nothing was made.
    const again = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(again.cards[0].missing).toHaveLength(1);

    // Only the missing details are taken, and an empty answer is refused.
    expect(
      (await admin.fails('POST', `/api/businesses/${card.businessId}/details`, { name: 'X' })).status,
    ).toBe(400);
    expect((await admin.fails('POST', `/api/businesses/${card.businessId}/details`, {})).code).toBe(
      'DETAILS_REQUIRED',
    );

    const res = await admin.raw('POST', `/api/businesses/${card.businessId}/details`, {
      description: 'Sells groceries and household items',
    });
    expect(res.statusCode).toBe(202);
    const { jobId: siteJob } = res.json();
    expect(siteJob).toBeTruthy();
    const waiting = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(waiting.cards[0]).toMatchObject({ generating: true });
    expect(waiting.cards[0].missing).toBeUndefined();
    await h.worker().drain();

    const done = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(done.cards[0].website).toMatchObject({ version: 1, demo: true });
    expect(done.cards[0].generating).toBeUndefined();
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.data.description).toBe('Sells groceries and household items');
    expect(business.name).toBe('General Store');
    expect(business.flags.map((f: { code: string }) => f.code)).toContain('NAME_NOT_CONFIRMED');
    expect(business.flags.some((f: { field?: string }) => f.field === 'description')).toBe(false);
    expect(business.facts).toContainEqual(
      expect.objectContaining({
        field: 'description',
        value: 'Sells groceries and household items',
        sourceType: 'operator_edit',
        quote: null,
      }),
    );

    // Answered once: asking again is refused.
    expect(
      (await admin.fails('POST', `/api/businesses/${card.businessId}/details`, { description: 'Other' }))
        .code,
    ).toBe('ALREADY_ANSWERED');
  });

  it('an operator answers for their own meeting', async () => {
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    const { results } = await operator.meeting(FAMILY);
    const { businessId } = results.cards[0];
    const res = await operator.raw('POST', `/api/businesses/${businessId}/details`, {
      description: 'Ice cream',
    });
    // Saved, but the number that was not heard whole is still to be checked; that makes the website.
    expect(res.json()).toEqual({ jobId: null });
    const { jobId } = await operator.ok('POST', `/api/businesses/${businessId}/unclear`, {});
    expect(jobId).toBeTruthy();
    await h.worker().drain();
    const done = await operator.ok('GET', `/api/meeting-sessions/${results.sessionId}/results`);
    expect(done.cards[0]).toMatchObject({ businessName: 'Ice Cream', website: { version: 1 } });
  });

  it('passes over a meeting with no business at all, as before', async () => {
    const { jobId, results } = await admin.meeting('Thank you all, goodbye now. See you next week.');
    expect(results.cards).toEqual([]);
    expect((await admin.ok('GET', `/api/processing-jobs/${jobId}`)).items[0].status).toBe('SKIPPED');
  });
});
