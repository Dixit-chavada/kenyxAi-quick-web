import { setTimeout as sleep } from 'node:timers/promises';
import type { OwnerExtraction, WebsiteDraft, WebsiteDto } from '@kenyx/shared';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { checkDraft, textProblems, type CheckContext } from '../src/pipeline/checks.ts';
import { fixDraft, mergeRepair, repairTargets } from '../src/pipeline/repair.ts';
import { AdaptiveLimit, withRetry } from '../src/retry.ts';
import {
  Client,
  fakeDraft,
  fakeExtraction,
  FakeImage,
  harness,
  OWNER_1,
  payload,
  type Harness,
} from './helpers.ts';

type Section = WebsiteDraft['pages'][number]['sections'][number];
type ListSection = Extract<Section, { items: unknown }>;

/** An image provider that takes a while, and records when each call ran and how many ran at once. */
class SlowImage extends FakeImage {
  active = 0;
  peak = 0;
  readonly calls: { prompt: string; start: number; end: number }[] = [];
  constructor(
    private readonly ms: number,
    private readonly t0 = { at: Date.now() },
  ) {
    super();
  }
  override async generateImage(input: { prompt: string }) {
    const start = Date.now() - this.t0.at;
    this.active++;
    this.peak = Math.max(this.peak, this.active);
    try {
      await sleep(this.ms);
      return await super.generateImage(input);
    } finally {
      this.active--;
      this.calls.push({ prompt: input.prompt, start, end: Date.now() - this.t0.at });
    }
  }
}

const rateLimited = () =>
  new ProviderError(
    'transient',
    'OpenAI Images is temporarily unavailable or busy.',
    'OpenAI Images HTTP 429: slow down',
  );

/** The scripted draft with a catalog of six products, four of them added by the AI. */
function withCatalog(user: string): WebsiteDraft {
  const d = fakeDraft(user);
  const sections = d.pages[0]!.sections;
  const anchor = (sections[1] as ListSection).items[0]!.fact_ids;
  sections.splice(3, 0, {
    type: 'catalog',
    heading: 'Parts we turn and mill',
    intro: null,
    image_key: null,
    fact_ids: anchor,
    items: [
      { title: 'Flanges', description: 'Flanges turned to drawing.', fact_ids: anchor },
      { title: 'Shafts', description: 'Shafts turned to drawing.', fact_ids: anchor },
      ...['Bushes', 'Couplings', 'Pulleys', 'Spacers'].map((title) => ({
        title,
        description: `${title} are machined parts used in pumps and motors.`,
        fact_ids: anchor,
        suggested: true,
      })),
    ],
  } as Section);
  return d;
}

const NEED = 'We keep job cards on paper and want software to track every job.';
const SOFTWARE_OWNER = `${OWNER_1} ${NEED}`;
function withNeed(user: string): OwnerExtraction {
  const base = fakeExtraction(payload<string>(user, 'transcript_section'));
  const q = (value: string, quote: string) => ({ value, quote, confidence: 'high' as const });
  return {
    ...base,
    business: {
      ...base.business,
      software: q('both', 'want software to track every job'),
      software_needs: [q('Track every job card', 'We keep job cards on paper')],
    },
  };
}

describe('images and demo software at the same time', () => {
  let h: Harness | undefined;
  afterEach(() => h?.close());

  it('makes the plan pictures while the copy is written', async () => {
    const clock = { at: Date.now() };
    const image = new SlowImage(300, clock);
    h = await harness({}, { image });
    const admin = await Client.signUp(h, 'A');
    const content = { start: 0, end: 0 };
    h.text.intercept = async (task) => {
      if (task !== 'website_content') return undefined;
      content.start = Date.now() - clock.at;
      await sleep(400);
      content.end = Date.now() - clock.at;
      return undefined;
    };
    clock.at = Date.now();
    const { results } = await admin.meeting(OWNER_1);
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.assets.filter((a) => !a.key.startsWith('product_')).map((a) => [a.key, a.status])).toEqual([
      ['hero_main', 'READY'],
      ['service_1', 'READY'],
    ]);
    // Both pictures were made together, and before the copy was finished; product photos need the copy
    const plan = image.calls.filter((c) => !c.prompt.startsWith('A realistic product photograph'));
    expect(plan).toHaveLength(2);
    expect(Math.max(...plan.map((c) => c.start))).toBeLessThan(Math.min(...plan.map((c) => c.end)));
    expect(Math.max(...plan.map((c) => c.end))).toBeLessThan(content.end + 100);
  }, 60_000);

  it('makes product photos at the same time, never more than IMAGE_CONCURRENCY, and a failed one is a warning', async () => {
    const clock = { at: Date.now() };
    const image = new SlowImage(200, clock);
    image.fail = (prompt) => (prompt.includes('photograph of Pulleys') ? new Error('refused') : null);
    h = await harness({ IMAGE_CONCURRENCY: '2' }, { image });
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, user) => (task === 'website_content' ? withCatalog(user) : undefined);
    const { results } = await admin.meeting(OWNER_1);
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.status).toBe('AWAITING_REVIEW');
    const photos = image.calls.filter((c) => c.prompt.startsWith('A realistic product photograph'));
    // The six of the copy, and four typical ones that complete the list
    expect(photos).toHaveLength(10);
    expect(image.peak).toBe(2);
    // Ten photos of 200 ms, two at a time: about 1000 ms, not 2000
    const span = Math.max(...photos.map((p) => p.end)) - Math.min(...photos.map((p) => p.start));
    expect(span).toBeLessThan(1_600);
    const products = site.assets.filter((a) => a.key.startsWith('product_'));
    // In the order a visitor meets them, whatever order they finished in
    expect(products.map((a) => a.key)).toEqual(Array.from({ length: 10 }, (_, n) => `product_${n + 1}`));
    expect(products.filter((a) => a.status === 'FAILED')).toHaveLength(1);
    expect(products.filter((a) => a.status === 'READY')).toHaveLength(9);
    expect(
      site.warnings.filter((w) => /Image “product_\d+” uses a neutral design placeholder/.test(w)),
    ).toHaveLength(1);
  }, 60_000);

  it('waits and sends fewer images at once after a rate limit, then makes them all', async () => {
    const image = new SlowImage(50);
    let limited = 0;
    image.fail = () => (limited++ < 1 ? rateLimited() : null);
    h = await harness({ IMAGE_CONCURRENCY: '4' }, { image });
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, user) => (task === 'website_content' ? withCatalog(user) : undefined);
    const { results } = await admin.meeting(OWNER_1);
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.assets.every((a) => a.status === 'READY')).toBe(true);
    expect(site.warnings.join()).not.toMatch(/placeholder/);
  }, 60_000);

  it('starts the demo software before the copy is written, and joins it in the same version', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    const at: Record<string, number> = {};
    h.text.intercept = async (task, user) => {
      at[`${task}:start`] ??= Date.now();
      if (task === 'owner_extraction') return withNeed(user);
      if (task === 'website_content') {
        await sleep(300);
        at['website_content:end'] = Date.now();
      }
      return undefined;
    };
    const { results } = await admin.meeting(SOFTWARE_OWNER);
    expect(at['demo_app:start']).toBeLessThan(at['website_content:end']!);
    expect(at['demo_app:start']).toBeLessThan(at['website_content:start']!);
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.status).toBe('AWAITING_REVIEW');
    expect(site.version).toBe(1);
    expect(site.demo).toBe(true);
    expect(site.warnings).toEqual([]);
  }, 60_000);

  it('a failed demo never fails the website, even when it fails first', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = async (task, user) => {
      if (task === 'owner_extraction') return withNeed(user);
      if (task === 'demo_app') throw new ProviderError('permanent', 'The AI could not make it.', 'test');
      if (task === 'website_content') await sleep(200);
      return undefined;
    };
    const { results } = await admin.meeting(SOFTWARE_OWNER);
    expect(results.status).toBe('COMPLETED');
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    expect(site.status).toBe('AWAITING_REVIEW');
    expect(site.demo).toBe(false);
    expect(site.warnings.join()).toMatch(
      /The demo software could not be made this time: The AI could not make it/,
    );
  }, 60_000);

  it('a website-only owner gets no demo call', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    await admin.meeting(OWNER_1);
    expect(h.text.requests.map((r) => r.task)).not.toContain('demo_app');
  }, 60_000);
});

describe('the adaptive image limit', () => {
  it('never runs more than its limit, halves after a rate limit and recovers', async () => {
    const limit = new AdaptiveLimit(4);
    let active = 0;
    let peak = 0;
    const job = (ms: number, fail?: Error) =>
      limit.run(async () => {
        active++;
        peak = Math.max(peak, active);
        await sleep(ms);
        active--;
        if (fail) throw fail;
      });
    await Promise.all(Array.from({ length: 10 }, () => job(20)));
    expect(peak).toBe(4);
    await expect(job(5, rateLimited())).rejects.toThrow();
    expect(limit.limit).toBe(2);
    await expect(job(5, rateLimited())).rejects.toThrow();
    expect(limit.limit).toBe(1);
    peak = 0;
    await Promise.all(Array.from({ length: 4 }, () => job(10)));
    expect(peak).toBe(1);
    expect(limit.limit).toBe(2);
    // Other failures change nothing
    await expect(job(5, new Error('refused'))).rejects.toThrow();
    expect(limit.limit).toBe(2);
  });

  it('retries a rate limit after a longer wait than other transient failures', async () => {
    let calls = 0;
    const t0 = Date.now();
    const out = await withRetry(
      async () => {
        if (calls++ === 0) throw rateLimited();
        return 'ok';
      },
      3,
      1,
      200,
    );
    expect(out).toBe('ok');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(95);
  });
});

const CTX: CheckContext = {
  businessName: 'Prime Engineering',
  facts: [
    { id: 'f1', field: 'description', value: 'We make gears and shafts' },
    { id: 'f2', field: 'products_services', value: 'gears' },
    { id: 'f3', field: 'products_services', value: 'shafts' },
    { id: 'f4', field: 'locations', value: 'Rajkot' },
  ],
  foreignNames: [],
};
const facts = (extra: { id: string; field: string; value: string }[] = []) =>
  JSON.stringify([...CTX.facts, ...extra], null, 2);
const user = (extra?: { id: string; field: string; value: string }[]) =>
  `<business_name>\n"Prime Engineering"\n</business_name>\n\n<facts>\n${facts(extra)}\n</facts>`;
const clean = () => fakeDraft(user());
const home = (d: WebsiteDraft) => d.pages[0]!.sections;
const faqOf = (d: WebsiteDraft) => home(d).find((s) => s.type === 'faq') as ListSection;

describe('times of day in the number check', () => {
  const ctx = (value: string): CheckContext => ({
    ...CTX,
    facts: [...CTX.facts, { id: 'f9', field: 'process_details', value }],
  });
  it('accepts a time the facts state in another form', () => {
    expect(
      textProblems(
        'Drop in any time from 6 AM to 10 PM.',
        ctx('Open from six in the morning to ten at night'),
      ),
    ).toEqual([]);
    expect(textProblems('Open 6–10 PM.', ctx('Open from six in the evening to ten at night'))).toEqual([]);
    expect(textProblems('We close at 6 pm.', ctx('Closes at 18:00'))).toEqual([]);
    expect(textProblems('Doors open at 9:30 a.m.', ctx('Opens at half past nine'))).toEqual([]);
    expect(textProblems('Open 7:00 to 21:00 daily.', ctx('Open from 7 AM to 9 PM'))).toEqual([]);
    expect(textProblems('Open until midnight.', ctx('Open until 12 at night'))).toEqual([]);
  });
  it('still rejects a time or a number the facts do not state', () => {
    expect(
      textProblems('Open from 7 AM to 10 PM.', ctx('Open from six in the morning to ten at night')),
    ).toEqual(['number "7" is not in the facts']);
    expect(textProblems('Open 6 AM to 10 PM.', ctx('Open from six in the evening to ten at night'))).toEqual([
      'number "6" is not in the facts',
    ]);
    expect(textProblems('Doors open at 9:45 am.', ctx('Opens at half past nine'))).toEqual([
      'number "9" is not in the facts',
      'number "45" is not in the facts',
    ]);
    // A time in the facts makes no other number true
    expect(textProblems('We deliver 6 litres a day.', ctx('Open from six in the morning'))).toEqual([
      'number "6" is not in the facts',
    ]);
    expect(textProblems('Open 6 AM to 10 PM.', CTX)).toEqual([
      'number "6" is not in the facts',
      'number "10" is not in the facts',
    ]);
  });
});

describe('fixing mechanical problems in code', () => {
  it('starts from a draft the checks pass', () => {
    expect(checkDraft(clean(), CTX)).toEqual([]);
  });

  it('unmarks a question marked as added, and keeps it', () => {
    const d = clean();
    const faq = faqOf(d);
    faq.suggested = false;
    faq.items.forEach((i) => (i.fact_ids = ['f1']));
    faq.items[2]!.suggested = true;
    const problems = checkDraft(d, CTX);
    expect(problems).toEqual([
      'home / faq: "How do I ask for a quote?" is suggested, but only services, products and catalog may hold suggestions',
    ]);
    const fixed = fixDraft(d, CTX, problems);
    expect(fixed.problems).toEqual([]);
    expect(faqOf(fixed.draft).items).toHaveLength(6);
    expect(faqOf(fixed.draft).items[2]!.suggested).toBe(false);
    // The draft it was given is unchanged
    expect(faqOf(d).items[2]!.suggested).toBe(true);
  });

  it('leaves a marked question that cites no fact to the repair round', () => {
    const d = clean();
    const faq = faqOf(d);
    faq.suggested = false;
    faq.items.forEach((i) => (i.fact_ids = ['f1']));
    faq.items[2]!.suggested = true;
    faq.items[2]!.fact_ids = [];
    const fixed = fixDraft(d, CTX);
    expect(fixed.problems.length).toBeGreaterThan(0);
    expect(fixed.fixed).toEqual([]);
  });

  it('removes the later copy of a repeated sentence', () => {
    const d = clean();
    const sentence = 'We work from your drawing or a sample part.';
    const cta = home(d).filter((s) => s.type === 'cta')[1] as Extract<Section, { type: 'cta' | 'contact' }>;
    cta.text = `Tell us the quantity you need. ${sentence}`;
    const problems = checkDraft(d, CTX);
    expect(problems).toEqual([
      `home / about and home / cta repeat the sentence "we work from your drawing or a sample part"; write it once`,
    ]);
    const fixed = fixDraft(d, CTX, problems);
    expect(fixed.problems).toEqual([]);
    const about = home(fixed.draft).find((s) => s.type === 'about') as Extract<Section, { type: 'about' }>;
    expect(about.paragraphs).toContain(sentence);
    expect((home(fixed.draft).filter((s) => s.type === 'cta')[1] as typeof cta).text).toBe(
      'Tell us the quantity you need.',
    );
  });

  it('removes a third call to action, and keeps at most ten questions', () => {
    const d = clean();
    const sections = home(d);
    sections.splice(
      sections.findIndex((s) => s.type === 'industries'),
      0,
      {
        type: 'cta',
        heading: 'Bring us your gear drawings',
        text: 'We will look at them with you.',
        fact_ids: [],
      },
    );
    const faq = faqOf(d);
    for (let i = 0; i < 6; i++)
      faq.items.push({
        ...faq.items[0]!,
        title: `Can you make ${['spur', 'helical', 'bevel', 'worm', 'ring', 'rack'][i]} gears?`,
      });
    const problems = checkDraft(d, CTX);
    expect(problems).toEqual(
      expect.arrayContaining([
        'home: 3 call-to-action bands; keep at most two on a page',
        'site depth: give the questions section 6 to 10 questions',
      ]),
    );
    const fixed = fixDraft(d, CTX, problems);
    expect(fixed.problems).toEqual([]);
    expect(home(fixed.draft).filter((s) => s.type === 'cta')).toHaveLength(2);
    expect(faqOf(fixed.draft).items).toHaveLength(10);
  });

  it('never fixes what needs writing', () => {
    const d = clean();
    const hero = home(d)[0] as Extract<Section, { type: 'hero' }>;
    hero.subheadline = 'We make gears. ISO 9001 certified.';
    const fixed = fixDraft(d, CTX);
    expect(fixed.fixed).toEqual([]);
    expect(fixed.problems).toEqual(checkDraft(d, CTX));
  });
});

describe('repairing only the sections with problems', () => {
  it('finds the section of each problem, and the whole website when a problem is about all of it', () => {
    const d = clean();
    expect(repairTargets(d, ['home / hero: unsupported certification'])).toEqual({
      sections: [{ page: 0, index: 0 }],
      meta: [],
    });
    expect(
      repairTargets(d, [
        'home / services: "gears" cites no valid fact',
        'home / seo: unsupported superlative',
        'home / about and home / faq have the same heading "Questions"; give each its own',
        'site depth: describe "shafts" in three to five sentences',
      ]),
    ).toEqual({
      sections: [
        { page: 0, index: 1 },
        { page: 0, index: 8 },
      ],
      meta: [0],
    });
    expect(
      repairTargets(d, ['home: two "cta" sections sit next to each other; merge or separate them']),
    ).toBeNull();
    expect(repairTargets(d, ['site depth: the home page has 8 sections; give it 10 to 14'])).toBeNull();
    expect(repairTargets(d, ['home / gallery: unsupported award'])).toBeNull();
    expect(repairTargets(d, ['something new the checks may say one day'])).toBeNull();
  });

  it('puts the rewritten sections in place, or gives up when the answer does not fit', () => {
    const d = clean();
    const targets = { sections: [{ page: 0, index: 0 }], meta: [] };
    const hero = { ...(home(d)[0] as object), subheadline: 'Gears and shafts made in Rajkot.' } as Section;
    const page = { ...d.pages[0]!, sections: [hero] };
    const merged = mergeRepair(d, { pages: [page] }, targets)!;
    expect(merged.pages[0]!.sections).toHaveLength(home(d).length);
    expect((merged.pages[0]!.sections[0] as { subheadline: string }).subheadline).toBe(
      'Gears and shafts made in Rajkot.',
    );
    expect(merged.pages[0]!.sections.slice(1)).toEqual(home(d).slice(1));
    // The whole page back is fine too
    expect(
      mergeRepair(d, { pages: [{ ...d.pages[0]!, sections: [hero, ...home(d).slice(1)] }] }, targets),
    ).toEqual(merged);
    // Another type, another number of sections or no page: the whole website is written again
    expect(mergeRepair(d, { pages: [{ ...page, sections: [home(d)[1]!] }] }, targets)).toBeNull();
    expect(mergeRepair(d, { pages: [{ ...page, sections: [hero, hero] }] }, targets)).toBeNull();
    expect(mergeRepair(d, { pages: [] }, targets)).toBeNull();
  });
});

describe('the content step', () => {
  let h: Harness | undefined;
  afterEach(() => h?.close());

  const contentCalls = () => h!.text.requests.filter((r) => r.task === 'website_content');
  const preview = async (admin: Client, results: { cards: { website: { id: string } }[] }) =>
    (await admin.raw('GET', `/api/websites/${results.cards[0]!.website.id}/preview`)).body;

  it('fixes a question marked as added in code, with no second call', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, u) => {
      if (task !== 'website_content') return undefined;
      const d = fakeDraft(u);
      const faq = faqOf(d);
      const first = payload<{ id: string }[]>(u, 'facts')[0]!.id;
      faq.suggested = false;
      faq.items.forEach((i) => (i.fact_ids = [first]));
      faq.items[2]!.suggested = true;
      return d;
    };
    const { results } = await admin.meeting(OWNER_1);
    expect(contentCalls()).toHaveLength(1);
    expect(await preview(admin, results)).toContain('How do I ask for a quote?');
    const [prompt] = await h.ctx.db.system
      .select()
      .from(t.websitePrompts)
      .where(eq(t.websitePrompts.kind, 'CONTENT'));
    // What the checks found is kept with the prompt, as before
    expect(prompt!.validation).toEqual([
      'home / faq: "How do I ask for a quote?" is suggested, but only services, products and catalog may hold suggestions',
    ]);
  }, 60_000);

  it('asks again for only the section with a problem', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, u, n) => {
      if (task !== 'website_content') return undefined;
      const d = fakeDraft(u);
      const hero = home(d)[0] as Extract<Section, { type: 'hero' }>;
      if (n === 1) {
        hero.subheadline = 'We make gears and shafts. ISO 9001 certified.';
        return d;
      }
      hero.subheadline = 'Gears and shafts, made to your drawing.';
      return { pages: [{ ...d.pages[0]!, sections: [hero] }] };
    };
    const { results } = await admin.meeting(OWNER_1);
    const calls = contentCalls();
    expect(calls).toHaveLength(2);
    expect(payload(calls[1]!.user, 'sections_to_rewrite')).toEqual([
      { page: 'home', position: 1, type: 'hero' },
    ]);
    expect(calls[1]!.user).toContain('unsupported certification');
    expect(calls[1]!.user).not.toContain('Return the full website again');
    const html = await preview(admin, results);
    expect(html).toContain('Gears and shafts, made to your drawing.');
    expect(html).toContain('Plan your next batch of parts');
    expect(html.replace(/<[^>]*>/g, ' ')).not.toMatch(/ISO|9001/);
  }, 60_000);

  it('writes the whole website again when the answer does not fit', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, u, n) => {
      if (task !== 'website_content') return undefined;
      const d = fakeDraft(u);
      const hero = home(d)[0] as Extract<Section, { type: 'hero' }>;
      if (n === 1) hero.subheadline = 'We make gears and shafts. ISO 9001 certified.';
      if (n === 2) return { pages: [{ ...d.pages[0]!, sections: [home(d)[1]!] }] };
      return d;
    };
    await admin.meeting(OWNER_1);
    const calls = contentCalls();
    expect(calls).toHaveLength(3);
    expect(calls[2]!.user).toContain('Return the full website again');
  }, 60_000);

  it('writes the whole website again for a problem about the whole website', async () => {
    h = await harness();
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, u) => {
      if (task !== 'website_content') return undefined;
      const d = fakeDraft(u);
      const sections = home(d);
      // Two lists of cards next to each other
      sections.splice(2, 0, { ...(sections[1] as ListSection), heading: 'Gears and shafts in detail' });
      return d;
    };
    await admin.meeting(OWNER_1);
    const calls = contentCalls();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.user).toContain('Return the full website again');
    expect(calls[1]!.user).not.toContain('sections_to_rewrite');
  }, 60_000);

  it('stores each image once per job, also when two run at the same time', async () => {
    h = await harness({}, { image: new SlowImage(100) });
    const admin = await Client.signUp(h, 'A');
    h.text.intercept = (task, u) => (task === 'website_content' ? withCatalog(u) : undefined);
    const { jobId } = await admin.meeting(OWNER_1);
    const rows = await h.ctx.db.system
      .select({ key: t.generatedAssets.assetKey })
      .from(t.generatedAssets)
      .where(and(eq(t.generatedAssets.jobId, jobId)));
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(12); // two of the plan and ten products
  }, 60_000);
});
