import type { BusinessData, OwnerExtraction } from '@kenyx/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { provisionalName, validateExtraction } from '../src/pipeline/extraction.ts';
import type { BusinessResearchInput, BusinessResearchProvider } from '../src/providers/types.ts';
import { Client, harness, type Harness } from './helpers.ts';

const data = (over: Partial<BusinessData> = {}): BusinessData => ({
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
  ...over,
});

describe('a provisional name made only of facts', () => {
  it('uses the owner and the trade, or the trade and the area', () => {
    expect(provisionalName('Ketan Shah', data({ industry: 'digital marketing' }))).toBe(
      'Ketan Shah Digital Marketing',
    );
    expect(
      provisionalName(
        null,
        data({ industry: 'digital marketing', locations: ['Rajkot, near Gondal Chowkdi'] }),
      ),
    ).toBe('Digital Marketing Services, Rajkot');
    expect(
      provisionalName(
        null,
        data({
          products_services: ['Lathe work'],
          locations: ['Inside Kisan Gate, Gate Number 3, Metoda GIDC'],
        }),
      ),
    ).toBe('Lathe Work, Metoda GIDC');
    // Nothing that says what the business does, or nothing to tell it apart: no name
    expect(provisionalName('Ketan Shah', data())).toBeNull();
    expect(provisionalName(null, data({ industry: 'digital marketing' }))).toBeNull();
  });

  it('never adds brand-like words', () => {
    const name = provisionalName('Ketan Shah', data({ industry: 'Digital marketing' }))!;
    expect(name).not.toMatch(/Shree|Solutions|Pvt|Ltd|Enterprises/);
  });

  const text = 'My name is Ketan Shah. We make digital marketing campaigns. We are in Rajkot.';
  const raw = (withName: boolean, withTrade = true): OwnerExtraction => ({
    owner: {
      full_name: { value: 'Ketan Shah', quote: 'My name is Ketan Shah', confidence: 'high' },
      contact_number: null,
    },
    business: {
      name: withName ? { value: 'Shah Media', quote: 'Shah Media', confidence: 'high' } : null,
      description: withTrade
        ? {
            value: 'Makes digital marketing campaigns',
            quote: 'We make digital marketing campaigns',
            confidence: 'high',
          }
        : null,
      industry: withTrade
        ? { value: 'Digital marketing', quote: 'digital marketing campaigns', confidence: 'medium' }
        : null,
      products_services: [],
      target_customers: [],
      locations: [{ value: 'Rajkot', quote: 'We are in Rajkot', confidence: 'high' }],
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

  it('builds a record with a flagged provisional name when the name was not said', () => {
    const r = validateExtraction(raw(false), text, 'IN', true);
    expect(r.sufficient).toBe(true);
    expect(r.nameProvisional).toBe(true);
    expect(r.businessName).toBe('Ketan Shah Digital Marketing');
    expect(r.flags).toContainEqual({
      code: 'NAME_NOT_CONFIRMED',
      field: 'business_name',
      message:
        "Business name was not said. We used 'Ketan Shah Digital Marketing'. Please confirm the real name before publishing.",
    });
  });

  it('keeps skipping a section with nothing to build a website from', () => {
    const r = validateExtraction(raw(false, false), 'My name is Ketan Shah. We are in Rajkot.', 'IN', true);
    expect(r.sufficient).toBe(false);
    expect(r.businessName).toBeNull();
  });
});

describe('a business whose name was not said, end to end', () => {
  let h: Harness;
  afterEach(() => h?.close());
  const owner = 'My name is Ketan Shah. We make digital marketing campaigns. We are in Rajkot.';

  it('gets a website under a provisional name, cannot be approved, and is rebuilt once renamed', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(owner);
    expect(results.cards).toHaveLength(1);
    const card = results.cards[0];
    expect(card.businessName).toBe('Ketan Shah Digital Marketing Campaigns');
    const site = await admin.ok('GET', `/api/websites/${card.website.id}`);
    expect(site.version).toBe(1);
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.reviewRequired).toBe(true);
    expect(business.flags.map((f: { code: string }) => f.code)).toContain('NAME_NOT_CONFIRMED');
    expect((await admin.fails('POST', `/api/websites/${card.website.id}/approve`, { version: 1 })).code).toBe(
      'APPROVAL_BLOCKED',
    );

    await admin.ok('PATCH', `/api/businesses/${card.businessId}`, {
      dataVersion: business.dataVersion,
      name: 'Shah Digital',
    });
    const renamed = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(renamed.flags.map((f: { code: string }) => f.code)).not.toContain('NAME_NOT_CONFIRMED');
    await h.worker().drain();
    const preview = (await admin.raw('GET', `/api/websites/${card.website.id}/preview`)).body;
    expect(preview).toContain('Shah Digital');
  }, 60_000);

  it('uses a name found online for this business, still to be confirmed', async () => {
    const asked: BusinessResearchInput[] = [];
    const research: BusinessResearchProvider = {
      name: 'fake-research',
      model: 'fake',
      async searchBusiness(input) {
        asked.push(input);
        return {
          claims: [
            {
              url: 'https://ketan.example',
              title: 'Ketan Digital Studio',
              field: 'business_name',
              claim: 'Ketan Digital Studio',
              confidence: 'high',
              conflict: 'none',
            },
          ],
          usage: { inputTokens: 1, outputTokens: 1 },
        };
      },
    };
    h = await harness({}, { research });
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(owner);
    // The search ran without a business name, by the owner's name instead
    expect(asked[0]).toMatchObject({ businessName: '', ownerName: 'Ketan Shah' });
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(business.name).toBe('Ketan Digital Studio');
    expect(business.reviewRequired).toBe(true);
    expect(business.flags.find((f: { code: string }) => f.code === 'NAME_NOT_CONFIRMED')?.message).toBe(
      "Business name was not said. We found 'Ketan Digital Studio' online (https://ketan.example). Please confirm the real name before publishing.",
    );
  }, 60_000);
});
