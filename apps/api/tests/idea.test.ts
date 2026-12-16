import type { OwnerExtraction, WebsiteDraft } from '@kenyx/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSpec,
  checkDraft,
  mockupProblems,
  opsKind,
  suggestionProblems,
  type CheckContext,
} from '../src/pipeline/checks.ts';
import type { BusinessResearchInput, BusinessResearchProvider } from '../src/providers/types.ts';
import { Client, fakeExtraction, fakePlan, harness, payload, type Harness } from './helpers.ts';

/** The real failing example: typed Gujarati in English letters, a cricket score and games website. */
const CRICKET = 'mare cricket score ane ane lagati website ane games ne lagti website create karvi chhe';

let h: Harness;
let open = false;
afterEach(async () => {
  if (open) await h.close();
  open = false;
});

const q = (value: string, quote: string) => ({ value, quote, confidence: 'high' as const });
/** What the extraction prompt asks for this text: an idea, with its parts as products. */
const ideaExtraction = (): OwnerExtraction => {
  const empty = fakeExtraction('');
  return {
    ...empty,
    business: {
      ...empty.business,
      description: q(
        'A website for live cricket scores and online games',
        'cricket score ane ane lagati website',
      ),
      industry: q('Sports and gaming website', 'cricket score'),
      products_services: [
        q('Live cricket scores', 'cricket score'),
        q('Online games', 'games ne lagti website'),
      ],
      startup: q('idea', 'website create karvi chhe'),
    },
  };
};

type Fact = { id: string; field: string; value: string };
const items = (titles: string[], id: string) =>
  titles.map((title) => ({
    title,
    description: `${title} is planned for the website. It is being built for cricket fans. It will be simple to use on a phone.`,
    fact_ids: [id],
  }));

/** A product launch site as the content prompt asks for, with three sample screens. */
function ideaDraft(user: string): WebsiteDraft {
  const name = payload<string>(user, 'business_name');
  const facts = payload<Fact[]>(user, 'facts');
  const id = (field: string) => facts.find((f) => f.field === field)!.id;
  const about = id('description');
  return {
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: name,
        seo_description: 'Cricket scores and games in one place, coming soon.',
        sections: [
          {
            type: 'hero',
            eyebrow: 'Coming soon',
            headline: 'Cricket scores and games in one place',
            subheadline: 'A website for live cricket scores and online games.',
            image_key: 'hero_main',
            fact_ids: [about],
          },
          {
            type: 'about',
            heading: 'What we are building',
            paragraphs: ['A website for cricket fans.', 'Scores and games will sit side by side.'],
            image_key: null,
            fact_ids: [about],
          },
          {
            type: 'services',
            heading: 'Features',
            intro: null,
            image_key: null,
            items: [
              ...items(['Live cricket scores'], id('products_services')),
              ...items(['Online games'], facts.filter((f) => f.field === 'products_services')[1]!.id),
            ],
            fact_ids: [],
          },
          {
            type: 'mockup_scores',
            heading: 'Live match centre',
            labels: [
              'Team A | 182/4 | Team B | 176/9 | Live · 18.2 overs',
              'Strikers XI | 201/6 | Royals XI | 154/10 | Strikers XI won by 47 runs',
              'India | 96/2 | Australia | Yet to bat | Live · 11.4 overs',
            ],
            fact_ids: [about],
            suggested: false,
          },
          {
            type: 'mockup_games',
            heading: 'Games to play',
            labels: [
              'Score Predictor | Guess the final score before the match | Play',
              'Cricket Quiz | Ten questions on the rules of the game | Start',
              'Over Challenge | Pick the runs in the next over | Play',
            ],
            fact_ids: [about],
            suggested: false,
          },
          {
            type: 'mockup_table',
            heading: 'Points table',
            labels: [
              'Team | P | W | L | Pts',
              'Team A | 6 | 5 | 1 | 10',
              'Team B | 6 | 4 | 2 | 8',
              'Team C | 6 | 2 | 4 | 4',
            ],
            fact_ids: [about],
            suggested: false,
          },
          {
            type: 'process',
            heading: 'How it works',
            intro: null,
            image_key: null,
            items: [
              {
                title: 'Open the website',
                description: 'No sign-up is needed to follow a match.',
                fact_ids: [],
              },
              {
                title: 'Follow the score',
                description: 'Pick a match and follow it ball by ball.',
                fact_ids: [],
              },
              { title: 'Play a game', description: 'Try a game between overs.', fact_ids: [] },
            ],
            fact_ids: [about],
            suggested: true,
          },
          {
            type: 'industries',
            heading: 'Made for',
            labels: ['Cricket fans', 'Casual gamers'],
            fact_ids: [about],
            suggested: true,
          },
          // The band sits between sections, never right beside the contact band
          {
            type: 'cta',
            heading: 'Be the first to know',
            text: 'Get in touch before we launch.',
            fact_ids: [],
          },
          {
            type: 'faq',
            heading: 'Questions',
            intro: null,
            image_key: null,
            items: [
              'When will it open?',
              'Will it work on a phone?',
              'Which matches will it cover?',
              'What games will there be?',
              'How can I advertise?',
              'How do I hear about the launch?',
            ].map((title) => ({
              title,
              description: 'Get in touch and we will tell you as soon as we know.',
              fact_ids: [],
            })),
            fact_ids: [about],
            suggested: true,
          },
          {
            type: 'differentiators',
            heading: 'Advertise with us',
            intro: null,
            image_key: null,
            items: [
              {
                title: 'Reach cricket fans',
                description:
                  'Advertisers can show their message to cricket fans. Get in touch to talk about it.',
                fact_ids: [],
              },
            ],
            fact_ids: [about],
            suggested: true,
          },
          {
            type: 'contact',
            heading: 'Talk to us',
            text: 'Tell us what you would like to see.',
            fact_ids: [],
          },
        ],
      },
    ],
  };
}

/** Research for an idea: trade notes, and a conflict for one suggested name. */
const research = (asked: BusinessResearchInput[]): BusinessResearchProvider => ({
  name: 'fake-research',
  model: 'fake',
  async searchBusiness(input) {
    asked.push(input);
    return {
      claims: [],
      industry: {
        offerings: ['Live scores'],
        visitor_needs: ['Fast updates'],
        site_patterns: ['Score cards'],
      },
      nameChecks: (input.namesToCheck ?? []).map((name) =>
        name === 'CricPulse'
          ? { name, conflict: true, url: 'https://cricpulse.example' }
          : { name, conflict: false, url: '' },
      ),
      usage: { inputTokens: 1, outputTokens: 1 },
    };
  },
});

describe('an idea for a digital product', () => {
  it('becomes a product launch site with names and sample screens', async () => {
    const asked: BusinessResearchInput[] = [];
    h = await harness({}, { research: research(asked) });
    open = true;
    h.text.intercept = (task, user) =>
      task === 'owner_extraction'
        ? ideaExtraction()
        : task === 'name_suggestions'
          ? {
              suggestions: [
                { name: 'CricPulse', reason: 'Short and about cricket' },
                { name: 'Boundary Live', reason: 'Says live scores' },
                { name: 'Over Arena', reason: 'Scores and games' },
              ],
            }
          : task === 'website_content'
            ? ideaDraft(user)
            : undefined;
    const admin = await Client.signUp(h, 'A');
    const { results } = await admin.meeting(CRICKET);
    const card = results.cards[0];
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.businessStage).toBe('idea');
    // Names are suggested and checked, as for a business being started
    expect(asked[0]).toMatchObject({ businessName: '', startup: true });
    expect(asked[0]!.namesToCheck).toEqual(['CricPulse', 'Boundary Live', 'Over Arena']);
    expect(business.name).toBe('Boundary Live');
    expect(business.flags.find((f: { code: string }) => f.code === 'NAME_NOT_CONFIRMED')?.message).toBe(
      "This is a business idea. We suggested 'Boundary Live'. Choose or confirm a name before publishing.",
    );
    expect((await admin.fails('POST', `/api/websites/${card.website.id}/approve`, { version: 1 })).code).toBe(
      'APPROVAL_BLOCKED',
    );
    // The plan and the content are told it is an idea; the draft passed the checks without repair
    const content = h.text.requests.filter((r) => r.task === 'website_content');
    expect(content).toHaveLength(1);
    expect(content[0]!.user).toMatch(/<business_stage>\s*"idea"/);
    expect(h.text.requests.find((r) => r.task === 'website_plan')!.user).toMatch(/<business_stage>\s*"idea"/);

    const site = await admin.ok('GET', `/api/websites/${card.website.id}`);
    expect(site.pages[0].sections.filter((s: string) => s === 'mockup')).toHaveLength(3);
    // A live-looking sample screen right after the hero, and no business operations panel
    expect(site.pages[0].sections[1]).toBe('mockup');
    expect(site.pages[0].sections).not.toContain('ops');
    // Every sample screen is listed for the reviewer to confirm
    expect(site.suggested.map((s: { title: string }) => s.title)).toEqual(
      expect.arrayContaining(['Live match centre', 'Games to play', 'Points table']),
    );
    const html = (await admin.raw('GET', `/api/websites/${card.website.id}/preview`)).body as string;
    expect(html.match(/class="mk-tag">Sample</g)).toHaveLength(3);
    expect(html).toContain('class="mk-live">Live<');
    expect(html).toContain('<th scope="col">Pts</th>');
    expect(html).toContain('class="mk-btn">Play<');
    expect(html).toContain('Teams and scores are made up.');
    expect(html).not.toMatch(/downloads|ratings|trusted by|partners/i);
    // A technology product, whatever its subject
    expect(html).toMatch(/<body class="t-technology /);
  }, 60_000);
});

describe('what an idea may not claim', () => {
  const ctx: CheckContext = {
    businessName: 'Boundary Live',
    facts: [{ id: 'f1', field: 'description', value: 'A website for live cricket scores and online games' }],
    foreignNames: [],
    startup: true,
    idea: true,
  };
  it.each([
    'Downloaded by fans across India.',
    'Join thousands of players today.',
    'Loved by our official partners.',
    'Sponsored by a leading brand.',
    'Rated highly on the Play Store.',
    'Trusted by cricket fans.',
    'Fans across the country already use it.',
  ])('rejects "%s"', (text) => {
    expect(suggestionProblems(text, ctx).length).toBeGreaterThan(0);
  });
  it('allows a launch invitation and an invitation to advertisers', () => {
    expect(suggestionProblems('Be the first to know when we launch.', ctx)).toEqual([]);
    expect(suggestionProblems('Get in touch to advertise with us.', ctx)).toEqual([]);
  });
  it.each(['Virat Kohli', '₹49 per month', 'IPL', '4.8 stars', 'Samsung Cup', 'call 98250 33445'])(
    'keeps "%s" out of a sample screen',
    (cell) => {
      expect(mockupProblems(cell, ctx).length).toBeGreaterThan(0);
    },
  );
  it('allows made-up sample scores', () => {
    for (const cell of ['Team A', '182/4', 'Live · 18.2 overs', 'India', 'Strikers XI won by 47 runs'])
      expect(mockupProblems(cell, ctx)).toEqual([]);
  });
});

describe('sample screens elsewhere', () => {
  const draft: WebsiteDraft = {
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: 'Prime Engineering',
        seo_description: 'Gears',
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            headline: 'Gears',
            subheadline: 'We make gears',
            image_key: 'hero_main',
            fact_ids: ['f1'],
          },
          {
            type: 'mockup_dashboard',
            heading: 'Orders',
            labels: ['Orders | 120 | +4%', 'Parts | 80', 'Machines | 6'],
            fact_ids: ['f1'],
          },
        ],
      },
    ],
  };
  const ctx: CheckContext = {
    businessName: 'Prime Engineering',
    facts: [{ id: 'f1', field: 'description', value: 'We make gears' }],
    foreignNames: [],
  };
  it('are never kept for a business that exists or is being started', () => {
    for (const c of [ctx, { ...ctx, startup: true }]) {
      expect(checkDraft(draft, c).join()).toMatch(/sample screens are only for an idea/);
      const { spec, removed } = buildSpec(draft, fakePlan(), c, { phone: null });
      expect(spec.pages[0]!.sections.map((s) => s.type)).toEqual(['hero']);
      expect(removed.join()).toMatch(/sample screen/);
    }
  });
  it('are kept for an idea, flagged, with made-up rows split into cells', () => {
    const { spec } = buildSpec(draft, fakePlan(), { ...ctx, startup: true, idea: true }, { phone: null });
    expect(spec.pages[0]!.sections[1]).toEqual({
      type: 'mockup',
      kind: 'dashboard',
      heading: 'Orders',
      rows: [
        ['Orders', '120', '+4%'],
        ['Parts', '80'],
        ['Machines', '6'],
      ],
      fact_ids: ['f1'],
      suggested: true,
    });
  });
});

describe('the animated "how work moves" panel', () => {
  const fact = (value: string, field = 'description') => ({ id: 'f1', field, value });
  it.each([
    ['manufacturing', 'Lathe, milling, CNC and VMC job work', 'machining'],
    ['manufacturing', 'Makes potato wafers and namkeen', 'production'],
    ['general', 'Transport and courier service between Rajkot and Surat', 'route'],
    ['retail', 'A grocery shop', 'orders'],
    ['electronics', 'Sells and repairs laptops', 'orders'],
    ['technology', 'Software development and IT outsourcing', 'pipeline'],
    ['beauty', 'A beauty parlour', 'appointments'],
    ['healthcare', 'A dental clinic', 'appointments'],
    ['professional', 'Chartered accountants', 'workflow'],
  ] as const)('shows %s "%s" as %s', (template, text, kind) => {
    expect(opsKind(template, [fact(text)])).toBe(kind);
  });

  const ctx: CheckContext = {
    businessName: 'Shrinathji Engineering',
    facts: [
      fact('Lathe, milling, CNC and VMC work'),
      { id: 'f2', field: 'products_services', value: 'CNC turning' },
    ],
    foreignNames: [],
  };
  const site = (extra: WebsiteDraft['pages'][number]['sections'] = []): WebsiteDraft => ({
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: 'Shrinathji Engineering',
        seo_description: 'Lathe, milling, CNC and VMC work',
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            headline: 'Lathe, milling, CNC and VMC work',
            subheadline: 'Lathe, milling, CNC and VMC work',
            image_key: 'hero_main',
            fact_ids: ['f1'],
          },
          {
            type: 'services',
            heading: 'Services',
            intro: null,
            image_key: null,
            items: [
              { title: 'CNC turning', description: 'CNC turning to your drawing.', fact_ids: ['f2'] },
              { title: 'VMC milling', description: 'VMC milling to your drawing.', fact_ids: ['f1'] },
            ],
            fact_ids: ['f1'],
          },
          ...extra,
          { type: 'contact', heading: 'Talk to us', text: 'Tell us what you need.', fact_ids: [] },
        ],
      },
    ],
  });
  const plan = { ...fakePlan(), template_key: 'manufacturing' as const };

  it('follows the services on the home page, labelled with them, cited, and written in code', () => {
    const { spec } = buildSpec(site(), plan, ctx, { phone: null });
    const types = spec.pages[0]!.sections.map((s) => s.type);
    expect(types).toEqual(['hero', 'services', 'ops', 'contact']);
    expect(spec.pages[0]!.sections[2]).toEqual({
      type: 'ops',
      kind: 'machining',
      heading: 'Inside a sample job',
      steps: ['CNC turning', 'VMC milling'],
      fact_ids: ['f1'],
    });
  });

  // Replaced behaviour: the panel used to repeat the process steps (or made up "Enquiry, Discussion,
  // Work, Handover"); now a process section that shows the work is enough, and nothing is made up.
  it('leaves a general workflow to its process section, and is never added to an idea', () => {
    const process = {
      type: 'process' as const,
      heading: 'How we work',
      intro: null,
      image_key: null,
      items: ['Review your books', 'Plan the filing', 'File the returns'].map((title) => ({
        title,
        description: `${title}.`,
        fact_ids: [],
      })),
      fact_ids: ['f1'],
      suggested: true,
    };
    const general = { ...ctx, facts: [fact('Consulting'), ...ctx.facts.slice(1)] };
    const { spec } = buildSpec(site([process]), { ...plan, template_key: 'professional' }, general, {
      phone: null,
    });
    expect(spec.pages[0]!.sections.map((s) => s.type)).toContain('process');
    expect(spec.pages[0]!.sections.map((s) => s.type)).not.toContain('ops');
    const idea = buildSpec(site([process]), plan, { ...ctx, startup: true, idea: true }, { phone: null });
    expect(idea.spec.pages[0]!.sections.map((s) => s.type)).not.toContain('ops');
  });

  it("moves an idea's first sample screen to the home page, right after the hero", () => {
    const draft: WebsiteDraft = {
      pages: [
        site().pages[0]!,
        {
          slug: 'features',
          nav_label: 'Features',
          seo_title: 'Features',
          seo_description: 'Features',
          sections: [
            {
              type: 'mockup_dashboard',
              heading: 'Your day at a glance',
              labels: ['Jobs | 3->5->8 | +2', 'Parts | 80', 'Machines | 6'],
              fact_ids: ['f1'],
              suggested: false,
            },
          ],
        },
      ],
    };
    const { spec } = buildSpec(draft, plan, { ...ctx, startup: true, idea: true }, { phone: null });
    expect(spec.pages[0]!.sections[1]).toMatchObject({
      type: 'mockup',
      rows: [
        ['Jobs', '3→5→8', '+2'],
        ['Parts', '80'],
        ['Machines', '6'],
      ],
    });
  });
});
