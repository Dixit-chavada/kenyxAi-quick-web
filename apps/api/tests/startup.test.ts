import { afterEach, describe, expect, it } from 'vitest';
import { buildSpec, checkDraft, suggestionProblems, type CheckContext } from '../src/pipeline/checks.ts';
import type { BusinessResearchInput, BusinessResearchProvider } from '../src/providers/types.ts';
import { Client, fakePlan, harness, OWNER_1, type Harness } from './helpers.ts';

const STARTUP =
  'My name is Rahul Shah. We plan to start a juice cafe for college students. We make juices and smoothies. We are in Rajkot.';

let h: Harness;
let open = false;
afterEach(async () => {
  if (open) await h.close();
  open = false;
});
const start = async (...args: Parameters<typeof harness>) => {
  h = await harness(...args);
  open = true;
  return h;
};

/** Research for a business being started: trade notes, and a conflict for the first suggested name. */
const research = (asked: BusinessResearchInput[]): BusinessResearchProvider => ({
  name: 'fake-research',
  model: 'fake',
  async searchBusiness(input) {
    asked.push(input);
    return {
      claims: [],
      industry: { offerings: ['Fresh juices'], visitor_needs: ['Menu'], site_patterns: ['Bright photos'] },
      nameChecks: (input.namesToCheck ?? []).map((name) =>
        name === 'Fresh Sip Rajkot'
          ? { name, conflict: true, url: 'https://freshsip.example' }
          : { name, conflict: false, url: '' },
      ),
      usage: { inputTokens: 1, outputTokens: 1 },
    };
  },
});

describe('a meeting about a business that already exists', () => {
  it('behaves as before: no stage change, no names, the same flags and sections', async () => {
    await start();
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(OWNER_1);
    const card = results.cards[0];
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business).toMatchObject({
      name: 'Prime Engineering',
      businessStage: 'existing',
      nameSuggestions: [],
    });
    expect(business.flags.map((f: { code: string }) => f.code)).not.toContain('NAME_NOT_CONFIRMED');
    // The same AI requests as today: one extraction, one plan, one content; no names
    const tasks = h.text.requests.map((r) => r.task);
    expect(tasks.filter((t) => t === 'owner_extraction')).toHaveLength(1);
    expect(tasks).not.toContain('name_suggestions');
    const extraction = h.text.requests.find((r) => r.task === 'owner_extraction')!;
    expect(extraction.user).toMatch(/^<transcript_section>/);
    const site = await admin.ok('GET', `/api/websites/${card.website.id}`);
    // No "how work moves" panel: gears and shafts name no machines, process or stages to show, and
    // generic stages ("Raw material, Processing, Quality check…") are no longer made up for a trade.
    // A maker of gears and shafts lists at least ten products; the copy had no list, so code added one.
    expect(site.pages[0].sections).toEqual([
      'hero',
      'catalog',
      'services',
      'about',
      'process',
      'cta',
      'differentiators',
      'industries',
      'cta',
      'faq',
      'contact',
    ]);
  }, 60_000);
});

describe('a business that is being started', () => {
  it('is detected, gets checked name suggestions, the first free name, and stays blocked', async () => {
    const asked: BusinessResearchInput[] = [];
    await start({}, { research: research(asked) });
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(STARTUP);
    const card = results.cards[0];
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.businessStage).toBe('startup');
    // The business itself is not looked up; its suggested names are checked
    expect(asked[0]).toMatchObject({ businessName: '', startup: true });
    expect(asked[0]!.namesToCheck).toEqual(['Fresh Sip Rajkot', 'Juice Junction', 'Campus Smoothies']);
    expect(business.nameSuggestions).toEqual([
      {
        name: 'Fresh Sip Rajkot',
        reason: 'Says what it offers and where',
        conflict: true,
        conflictUrl: 'https://freshsip.example',
      },
      { name: 'Juice Junction', reason: 'Easy to say', conflict: false },
      { name: 'Campus Smoothies', reason: 'For students', conflict: false },
    ]);
    expect(business.name).toBe('Juice Junction');
    expect(business.reviewRequired).toBe(true);
    expect(business.flags.find((f: { code: string }) => f.code === 'NAME_NOT_CONFIRMED')?.message).toBe(
      "This is a new business. We suggested 'Juice Junction'. Choose or confirm a name before publishing.",
    );
    expect((await admin.fails('POST', `/api/websites/${card.website.id}/approve`, { version: 1 })).code).toBe(
      'APPROVAL_BLOCKED',
    );
    // The plan and the content are told the business is starting
    const content = h.text.requests.find((r) => r.task === 'website_content')!;
    expect(content.user).toMatch(/<business_stage>\s*"startup"/);
  }, 60_000);

  it('clears the flag, keeps the suggestions and rebuilds the site when a name is chosen', async () => {
    await start({}, { research: research([]) });
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(STARTUP);
    const id = results.cards[0].businessId;
    const before = await admin.ok('GET', `/api/businesses/${id}`);
    await admin.ok('PATCH', `/api/businesses/${id}`, {
      dataVersion: before.dataVersion,
      name: 'Campus Smoothies',
    });
    await h.worker().drain();
    const after = await admin.ok('GET', `/api/businesses/${id}`);
    expect(after.name).toBe('Campus Smoothies');
    expect(after.flags.map((f: { code: string }) => f.code)).not.toContain('NAME_NOT_CONFIRMED');
    expect(after.nameSuggestions).toEqual(before.nameSuggestions);
    const preview = (await admin.raw('GET', `/api/websites/${results.cards[0].website.id}/preview`)).body;
    expect(preview).toContain('Campus Smoothies');
  }, 60_000);

  it('keeps suggestions within the tenant', async () => {
    await start({}, { research: research([]) });
    const admin = await Client.signUp(h, 'A');
    const other = await Client.signUp(h, 'B');
    const { results } = await admin.meeting(STARTUP);
    const failure = await other.fails('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(failure.code).toMatch(/NOT_FOUND/);
  }, 60_000);
});

describe('what a new business may not claim', () => {
  const ctx: CheckContext = {
    businessName: 'Juice Junction',
    facts: [{ id: 'f1', field: 'description', value: 'Plans a juice cafe for college students in Rajkot' }],
    foreignNames: [],
    startup: true,
  };
  it.each([
    'Serving fresh juice since 2010.',
    'Trusted by students across the city.',
    'Our happy customers keep coming back.',
    'Read our reviews.',
    'We have served hundreds of students.',
    'An award-winning menu.',
    'Our customers say it is the best.',
  ])('rejects "%s"', (text) => {
    expect(suggestionProblems(text, ctx).length).toBeGreaterThan(0);
  });
  it('allows a launch invitation', () => {
    expect(suggestionProblems('Be among our first customers.', ctx)).toEqual([]);
    expect(suggestionProblems('Get in touch before we open.', ctx)).toEqual([]);
  });
  it('shows no gallery of past work', () => {
    const draft = {
      pages: [
        {
          slug: 'home',
          nav_label: 'Home',
          seo_title: 'Juice Junction',
          seo_description: 'Juice cafe',
          sections: [
            {
              type: 'hero' as const,
              eyebrow: null,
              headline: 'Fresh juice',
              subheadline: 'Opening in Rajkot',
              image_key: 'hero_main',
              fact_ids: ['f1'],
            },
            { type: 'gallery' as const, heading: 'Our work', image_keys: ['hero_main'], fact_ids: [] },
          ],
        },
      ],
    };
    const { spec, removed } = buildSpec(draft, fakePlan(), ctx, { phone: null });
    expect(spec.pages[0]!.sections.map((s) => s.type)).toEqual(['hero']);
    expect(removed.join()).toMatch(/no past work/);
    expect(checkDraft(draft, ctx).join()).toMatch(/track record/);
  });
});
