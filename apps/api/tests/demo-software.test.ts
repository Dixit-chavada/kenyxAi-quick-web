import { websiteSpecSchema, type DemoAppDraft, type OwnerExtraction } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { buildDemoApp, normalizeBlock, numberOf } from '../src/pipeline/demo.ts';
import { readSoftwareNeed, validateExtraction } from '../src/pipeline/extraction.ts';
import { DEMO_SYSTEM, EXTRACTION_SYSTEM } from '../src/pipeline/prompts.ts';
import { Client, fakeDemo, fakeExtraction, harness, OWNER_1, payload, type Harness } from './helpers.ts';

const NEED = 'We keep job cards on paper and want software to track every job.';
const SOFTWARE_OWNER = `${OWNER_1} ${NEED}`;
const q = (value: string, quote: string, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  quote,
  confidence,
});

/** The scripted extraction, with the software need the owner stated. */
function withNeed(user: string): OwnerExtraction {
  const text = payload<string>(user, 'transcript_section');
  const base = fakeExtraction(text);
  if (!text.includes(NEED)) return base;
  return {
    ...base,
    business: {
      ...base.business,
      software: q('both', 'want software to track every job'),
      software_needs: [q('Track every job card', 'We keep job cards on paper')],
    },
  };
}

describe('reading the need for software', () => {
  const section = `My business is Prime Engineering. ${NEED} We also want a website.`;
  it('is "both" when the owner asks for software, with their own words', () => {
    const r = readSoftwareNeed(
      {
        software: q('both', 'want software to track every job'),
        software_needs: [q('Track jobs', 'job cards on paper')],
      },
      section,
    );
    expect(r.need).toBe('both');
    expect(r.confidence).toBe('high');
    expect(r.source).toBe('ai');
    expect(r.evidence.map((e) => e.quote)).toEqual([
      'want software to track every job',
      'job cards on paper',
    ]);
  });
  it('is "software" only when the owner wants software and no website', () => {
    const r = readSoftwareNeed({ software: q('software', 'want software to track every job') }, section);
    expect(r.need).toBe('software');
  });
  it('stays "website" when the words are not in the section or the model is unsure', () => {
    expect(readSoftwareNeed({ software: q('both', 'we need an ERP system') }, section).need).toBe('website');
    const unsure = readSoftwareNeed(
      { software: q('both', 'want software to track every job', 'low') },
      section,
    );
    expect(unsure.need).toBe('website');
    // The words are kept, so a person can decide.
    expect(unsure.evidence).toHaveLength(1);
    expect(unsure.confidence).toBe('low');
    expect(readSoftwareNeed({}, section)).toEqual({
      need: 'website',
      confidence: null,
      evidence: [],
      source: 'ai',
      requirements: null,
    });
  });
  it('is "both" from a stated record-keeping problem alone', () => {
    const r = readSoftwareNeed(
      { software: null, software_needs: [q('Track job cards', 'job cards on paper', 'medium')] },
      section,
    );
    expect(r.need).toBe('both');
  });
  it('never adds a review flag or a website fact', () => {
    const raw = fakeExtraction(OWNER_1);
    raw.business.software = q('both', 'my business is prime engineering', 'low');
    const plain = validateExtraction(fakeExtraction(OWNER_1), OWNER_1, 'IN', true);
    const record = validateExtraction(raw, OWNER_1, 'IN', true);
    expect(record.flags).toEqual(plain.flags);
    expect(record.facts).toEqual(plain.facts);
    expect(record.software.need).toBe('website');
  });
  it('is asked for in the extraction prompt, and the demo prompt names the fixed pages', () => {
    expect(EXTRACTION_SYSTEM).toContain('software_needs');
    expect(DEMO_SYSTEM).toContain('Dashboard comes first and Reports and Settings last');
  });
});

describe('checking the demo the AI wrote', () => {
  const draft = (): DemoAppDraft => fakeDemo('<business_name>\n"Prime Engineering"\n</business_name>');
  it('keeps three to six business modules and every block kind', () => {
    const { app, problems } = buildDemoApp(draft(), '₹');
    expect(problems).toEqual([]);
    expect(app!.modules.map((m) => m.slug)).toEqual(['orders', 'machines', 'customers']);
    const kinds = new Set(
      [...app!.dashboard, ...app!.reports, ...app!.modules.flatMap((m) => m.blocks)].map((b) => b.kind),
    );
    expect(kinds.size).toBe(12);
    expect(app!.dashboard[0]!.kind).toBe('kpis');
    expect(app!.modules[1]!.action).toBeNull();
  });
  it('never lets a module repeat Dashboard, Reports or Settings', () => {
    const d = draft();
    d.modules.push({ ...d.modules[0]!, name: 'Reports' }, { ...d.modules[0]!, name: 'Settings' });
    const { app, problems } = buildDemoApp(d, '₹');
    expect(app!.modules).toHaveLength(3);
    expect(problems.join(' ')).toContain('repeats a fixed page');
  });
  it('refuses fewer than three modules', () => {
    const d = draft();
    d.modules = d.modules.slice(0, 2);
    const { app, problems } = buildDemoApp(d, '₹');
    expect(app).toBeNull();
    expect(problems.join(' ')).toContain('give three to six');
  });
  it('makes rows safe and consistent', () => {
    const problems: string[] = [];
    const line = normalizeBlock(
      {
        kind: 'line',
        title: 'Sales <b>',
        columns: ['Jan', 'Feb', 'Mar'],
        rows: ['Sales | ₹ 1,200 | 2.5 L | x'],
      },
      'Dashboard',
      problems,
    )!;
    expect(line.title).toBe('Sales b');
    expect(line.rows).toEqual([['Sales', '1200', '250000', '0']]);
    const kanban = normalizeBlock(
      {
        kind: 'kanban',
        title: 'Jobs',
        columns: ['New', 'Done'],
        rows: ['New | A | x', 'Lost | B | y', 'done | C | z'],
      },
      'Jobs',
      problems,
    )!;
    expect(kanban.rows.map((r) => r[0])).toEqual(['New', 'Done']);
    const form = normalizeBlock(
      {
        kind: 'form',
        title: 'Backup',
        columns: [],
        rows: ['Backup data: daily | javascript:alert(1) | weird'],
      },
      'Settings',
      problems,
    )!;
    expect(JSON.stringify(form)).not.toMatch(/javascript:|data:/);
    expect(form.rows[0]![2]).toBe('text');
    expect(
      normalizeBlock({ kind: 'table', title: 'T', columns: ['Only'], rows: ['a'] }, 'X', problems),
    ).toBeNull();
    expect(problems.join(' ')).toContain('at least two headers');
    expect(
      normalizeBlock({ kind: 'donut', title: 'ગાય', columns: [], rows: ['a | 1', 'b | 2'] }, 'X', problems),
    ).not.toBeNull();
    expect(problems.join(' ')).toContain('English letters only');
  });
  it('reads Indian number forms', () => {
    expect(numberOf('₹ 1,24,500')).toBe(124500);
    expect(numberOf('2.4 L')).toBe(240000);
    expect(numberOf('1.2 Cr')).toBe(12000000);
    expect(numberOf('12k')).toBe(12000);
    expect(numberOf('-3%')).toBe(-3);
    expect(numberOf('none')).toBeNull();
  });
  it('falls back to an icon that fits the menu name', () => {
    const d = draft();
    d.modules[0]!.icon = 'shopping-trolley';
    d.modules[2]!.icon = 'unknown';
    const { app } = buildDemoApp(d, '₹');
    expect(app!.modules[0]!.icon).toBe('cart');
    expect(app!.modules[2]!.icon).toBe('users');
  });
});

describe('demo software with the website', () => {
  let h: Harness;
  let admin: Client;
  beforeEach(async () => {
    h = await harness();
    admin = await Client.signUp(h, 'D');
    h.text.intercept = (task, user) => (task === 'owner_extraction' ? withNeed(user) : undefined);
  });
  afterEach(() => h.close());
  const db = () => h.ctx.db.system;
  const visit = (url: string) => h.app.inject({ method: 'GET', url });
  const tasks = () => h.text.requests.map((r) => r.task);

  it('a website-only interview makes no demo and changes nothing', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const card = results.cards[0];
    expect(tasks()).not.toContain('demo_app');
    expect(card.website.demo).toBe(false);
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.software).toMatchObject({ need: 'website', evidence: [] });
    const [v] = await db().select().from(t.websiteVersions);
    expect(v!.websiteSpecification.demo_app).toBeUndefined();
    expect(
      (await admin.raw('GET', `/api/websites/${card.website.id}/preview/app/dashboard`)).statusCode,
    ).toBe(404);
  });

  it('makes the website and demo software, served to the team, the share link and once published', async () => {
    const { results } = await admin.meeting(SOFTWARE_OWNER);
    const card = results.cards[0];
    expect(tasks().filter((x) => x === 'demo_app')).toHaveLength(1);
    expect(card.website.demo).toBe(true);
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.software.need).toBe('both');
    expect(business.software.requirements.modules.map((m: { name: string }) => m.name)).toEqual([
      'Orders',
      'Machines',
      'Customers',
    ]);
    // The demo prompt gets the owner's own words and the currency.
    const prompt = h.text.requests.find((r) => r.task === 'demo_app')!.user;
    expect(payload<{ evidence: { quote: string }[] }>(prompt, 'software_need').evidence[0]!.quote).toBe(
      'want software to track every job',
    );
    expect(payload<string>(prompt, 'currency')).toBe('₹');

    const id = card.website.id;
    const page = await admin.raw('GET', `/api/websites/${id}/preview/app/dashboard`);
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(page.body).toContain('Demo · sample data');
    expect(page.body).toContain(`href="/api/websites/${id}/preview/app/orders"`);
    expect(page.body).not.toMatch(/<script|style="/);
    for (const p of ['login', 'orders', 'machines', 'customers', 'reports', 'settings'])
      expect((await admin.raw('GET', `/api/websites/${id}/preview/app/${p}`)).statusCode).toBe(200);
    expect((await admin.raw('GET', `/api/websites/${id}/preview/app/nothing`)).statusCode).toBe(404);
    // Signed out: no preview.
    expect((await visit(`/api/websites/${id}/preview/app/dashboard`)).statusCode).toBe(401);
    // The website itself is as it always was.
    const home = await admin.raw('GET', `/api/websites/${id}/preview`);
    expect(home.statusCode).toBe(200);
    expect(home.body).not.toContain('/app/');

    const link = await admin.ok('POST', `/api/websites/${id}/share`);
    const base = new URL(link.url).pathname;
    const shared = await visit(`${base}/app/dashboard`);
    expect(shared.statusCode).toBe(200);
    expect(shared.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(shared.body).toContain(`href="${base}/app/machines"`);
    expect((await visit(`${base}/app/nothing`)).statusCode).toBe(404);

    await admin.ok('POST', `/api/websites/${id}/approve`, { version: 1 });
    await admin.ok('POST', `/api/websites/${id}/publish`);
    const live = await visit(`/sites/${card.website.slug}/app/dashboard`);
    expect(live.statusCode).toBe(200);
    expect(live.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(live.body).toContain('noindex');
    const css = await visit(/href="(\/site-assets\/app\.css\?v=\w+)"/.exec(live.body)![1]!);
    expect(css.statusCode).toBe(200);
    expect(css.headers['cache-control']).toContain('immutable');

    const audit = await db().select().from(t.auditLogs).where(eq(t.auditLogs.action, 'website.generated'));
    expect(audit[0]!.metadata).toMatchObject({ demoCalls: 1, demoInputTokens: 10, demoOutputTokens: 5 });
  });

  it('keeps the website when the demo fails, and says so', async () => {
    h.text.intercept = (task, user) => {
      if (task === 'demo_app')
        throw new ProviderError('permanent', 'The AI answer was too long to finish.', 'x');
      return task === 'owner_extraction' ? withNeed(user) : undefined;
    };
    const { results } = await admin.meeting(SOFTWARE_OWNER);
    const card = results.cards[0];
    expect(card.website.demo).toBe(false);
    const site = await admin.ok('GET', `/api/websites/${card.website.id}`);
    expect(site.warnings.join(' ')).toContain('The demo software could not be made this time');
    expect(site.pages.length).toBeGreaterThan(0);
  });

  it('repairs an unusable first answer once', async () => {
    h.text.intercept = (task, user, n) => {
      if (task === 'demo_app' && n === 1) return { ...fakeDemo(user), modules: [] };
      return task === 'owner_extraction' ? withNeed(user) : undefined;
    };
    const { results } = await admin.meeting(SOFTWARE_OWNER);
    expect(results.cards[0].website.demo).toBe(true);
    expect(tasks().filter((x) => x === 'demo_app')).toHaveLength(2);
    const [prompt] = await db().select().from(t.websitePrompts).where(eq(t.websitePrompts.kind, 'DEMO'));
    expect(prompt!.validation.join(' ')).toContain('give three to six');
  });

  it('lets a reviewer change the need: the demo is added or removed and the website stays', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const card = results.cards[0];
    const id = card.website.id;
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect(
      (await operator.fails('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'both' })).status,
    ).toBe(403);

    const { jobId } = await admin.ok('PATCH', `/api/businesses/${card.businessId}/software`, {
      need: 'software',
    });
    expect(jobId).toEqual(expect.any(String));
    await h.worker().drain();
    expect((await admin.ok('GET', `/api/processing-jobs/${jobId}`)).status).toBe('COMPLETED');
    const versions = await db().select().from(t.websiteVersions).where(eq(t.websiteVersions.websiteId, id));
    expect(versions).toHaveLength(2);
    const [v1, v2] = versions.sort((a, b) => a.version - b.version);
    expect(v2!.source).toBe('DEMO');
    const { demo_app: demo, ...rest } = websiteSpecSchema.parse(v2!.websiteSpecification);
    expect(demo!.modules).toHaveLength(3);
    expect(rest).toEqual(v1!.websiteSpecification);
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.software).toMatchObject({ need: 'software', source: 'admin' });
    expect(business.software.requirements.priorities).toEqual(['Job tracking', 'Machine status']);
    expect((await admin.ok('GET', `/api/websites/${id}`)).demo).toBe(true);

    // Asked again for a demo while one exists: a new demo on request only.
    expect(
      (await admin.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'both' })).jobId,
    ).toBeNull();
    expect((await admin.raw('POST', `/api/businesses/${card.businessId}/demo`)).statusCode).toBe(202);
    await h.worker().drain();

    const off = await admin.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'website' });
    expect(off.jobId).toBeNull();
    const site = await admin.ok('GET', `/api/websites/${id}`);
    expect(site.version).toBe(4);
    expect(site.demo).toBe(false);
    expect((await admin.raw('GET', `/api/websites/${id}/preview/app/dashboard`)).statusCode).toBe(404);
    expect((await admin.fails('POST', `/api/businesses/${card.businessId}/demo`)).code).toBe(
      'NO_SOFTWARE_NEED',
    );
  });
});
