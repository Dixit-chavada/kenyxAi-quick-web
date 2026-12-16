import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { softwareUnclear, type OwnerExtraction, type SoftwareInfo } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import * as t from '../src/db/schema.ts';
import { Client, fakeExtraction, harness, OWNER_1, payload, type Harness } from './helpers.ts';

// A local stand-in for Meta's Graph API, as in whatsapp.test.ts. No real Meta or AI calls.
interface Seen {
  path: string;
  body: { template?: { name: string; components: { parameters: { text: string }[] }[] } } | null;
}
let graph: Server;
let graphUrl: string;
let seen: Seen[] = [];
let answer: (req: Seen) => { status: number; body: unknown } = () => ({ status: 500, body: {} });
let wamids = 0;
const accepted = () => ({ status: 200, body: { messages: [{ id: `wamid.SW${++wamids}` }] } });

const read = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => done(data));
  });

beforeAll(async () => {
  graph = createServer(async (req, res) => {
    const text = await read(req);
    const r: Seen = { path: req.url!, body: text ? JSON.parse(text) : null };
    seen.push(r);
    const { status, body } = answer(r);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((done) => graph.listen(0, '127.0.0.1', done));
  graphUrl = `http://127.0.0.1:${(graph.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => graph.close(() => done())));

const env = () => ({
  WHATSAPP_ACCESS_TOKEN: 'EAAG-test-token',
  WHATSAPP_PHONE_NUMBER_ID: '1234567890',
  WHATSAPP_TEMPLATE_NAME: 'kenyx_ai_web',
  WHATSAPP_GRAPH_URL: graphUrl,
});
const template = (r: Seen) => r.body!.template!.name;
const params = (r: Seen) => r.body!.template!.components[0]!.parameters.map((p) => p.text);

describe('the template setting', () => {
  it('defaults to kenyx_ai_web_software and can be changed', () => {
    expect(loadConfig({ APP_ENV: 'test' }).WHATSAPP_TEMPLATE_SOFTWARE_NAME).toBe('kenyx_ai_web_software');
    expect(
      loadConfig({ APP_ENV: 'test', WHATSAPP_TEMPLATE_SOFTWARE_NAME: '' }).WHATSAPP_TEMPLATE_SOFTWARE_NAME,
    ).toBe('kenyx_ai_web_software');
    expect(
      loadConfig({ APP_ENV: 'test', WHATSAPP_TEMPLATE_SOFTWARE_NAME: 'site_and_app' })
        .WHATSAPP_TEMPLATE_SOFTWARE_NAME,
    ).toBe('site_and_app');
    expect(() => loadConfig({ APP_ENV: 'test', WHATSAPP_TEMPLATE_SOFTWARE_NAME: 'Not Valid' })).toThrow();
  });
});

let h: Harness | null = null;
let admin: Client;
afterEach(async () => {
  await h?.close();
  h = null;
});
const db = () => h!.ctx.db.system;
const audits = async (action: string) =>
  (await db().select().from(t.auditLogs).where(eq(t.auditLogs.action, action))).map((a) => a.metadata);

/** A website, then demo software for it through the reviewer's software need. */
async function withDemo() {
  const { results } = await admin.meeting(OWNER_1);
  const card = results.cards[0];
  await admin.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'both' });
  await h!.worker().drain();
  expect((await admin.ok('GET', `/api/websites/${card.website.id}`)).demo).toBe(true);
  return card;
}

describe('choosing the WhatsApp template', () => {
  beforeEach(async () => {
    seen = [];
    answer = accepted;
    h = await harness(env());
    admin = await Client.signUp(h, 'A');
  });

  it('sends a website without demo software exactly as before: first template, three values', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const id = results.cards[0].website.id;
    const link = await admin.ok('POST', `/api/websites/${id}/share`);
    expect(Object.keys(link).sort()).toEqual(['expiresAt', 'kind', 'url']);
    const sent = await admin.ok('POST', `/api/websites/${id}/whatsapp`, { to: '98250 12345' });
    expect(seen).toHaveLength(1);
    expect(template(seen[0]!)).toBe('kenyx_ai_web');
    expect(params(seen[0]!)).toEqual(['Rahul', 'Prime Engineering', sent.url]);
    expect(await audits('website.whatsapp_sent')).toEqual([{ website: id, template: 'kenyx_ai_web' }]);
  });

  it('sends the second template with the website and demo links when there is demo software', async () => {
    const card = await withDemo();
    const id = card.website.id;
    const link = await admin.ok('POST', `/api/websites/${id}/share`);
    expect(link.kind).toBe('share');
    expect(link.demoUrl).toBe(`${link.url}/app/dashboard`);
    // The demo opens under the same link, without sign-in.
    const page = await h!.app.inject({ method: 'GET', url: new URL(link.demoUrl).pathname });
    expect(page.statusCode).toBe(200);

    const sent = await admin.ok('POST', `/api/websites/${id}/whatsapp`, { to: '98250 12345' });
    expect(sent.url).toBe(link.url);
    expect(seen).toHaveLength(1);
    expect(template(seen[0]!)).toBe('kenyx_ai_web_software');
    expect(params(seen[0]!)).toEqual(['Rahul', 'Prime Engineering', link.url, `${link.url}/app/dashboard`]);
    expect(await audits('website.whatsapp_sent')).toEqual([
      { website: id, template: 'kenyx_ai_web_software' },
    ]);

    // Once published: the public address and its demo.
    await admin.ok('POST', `/api/websites/${id}/approve`, { version: 2 });
    await admin.ok('POST', `/api/websites/${id}/publish`);
    const live = await admin.ok('POST', `/api/websites/${id}/share`);
    expect(live).toEqual({
      url: `http://localhost:3000/sites/${card.website.slug}`,
      expiresAt: null,
      kind: 'published',
      demoUrl: `http://localhost:3000/sites/${card.website.slug}/app/dashboard`,
    });
    await admin.ok('POST', `/api/websites/${id}/whatsapp`, { to: '98250 12345' });
    expect(params(seen[1]!)).toEqual(['Rahul', 'Prime Engineering', live.url, live.demoUrl]);
  });

  it('uses the configured name for the second template', async () => {
    await h!.close();
    h = await harness({ ...env(), WHATSAPP_TEMPLATE_SOFTWARE_NAME: 'site_and_app' });
    admin = await Client.signUp(h, 'A');
    const card = await withDemo();
    await admin.ok('POST', `/api/websites/${card.website.id}/whatsapp`, { to: '98250 12345' });
    expect(template(seen[0]!)).toBe('site_and_app');
  });

  it('says the template is not approved when the second one is missing, and the first still works', async () => {
    // Meta: 132001, template name does not exist in the translation, only for the second template.
    answer = (r) =>
      template(r) === 'kenyx_ai_web_software'
        ? { status: 404, body: { error: { message: 'internal detail', code: 132001 } } }
        : accepted();
    const card = await withDemo();
    const res = await admin.raw('POST', `/api/websites/${card.website.id}/whatsapp`, { to: '98250 12345' });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toMatchObject({
      code: 'WHATSAPP_TEMPLATE',
      message: 'The WhatsApp message template is not approved yet or does not match. Ask an administrator.',
    });
    const [row] = await db().select().from(t.whatsappMessages);
    expect(row).toMatchObject({ status: 'failed', errorCode: 'WHATSAPP_TEMPLATE:132001' });
    expect(await audits('website.whatsapp_failed')).toEqual([
      { website: card.website.id, code: 'WHATSAPP_TEMPLATE', template: 'kenyx_ai_web_software' },
    ]);
    // The wa.me way still has both links.
    expect((await admin.ok('POST', `/api/websites/${card.website.id}/share`)).demoUrl).toMatch(
      /\/app\/dashboard$/,
    );

    const other = await admin.meeting(OWNER_1.replace('Prime Engineering', 'Shree Gears'));
    await admin.ok('POST', `/api/websites/${other.results.cards[0].website.id}/whatsapp`, {
      to: '98250 12345',
    });
    expect(template(seen.at(-1)!)).toBe('kenyx_ai_web');
  });
});

// ---------- Asking when the interview was unclear ----------

const HINT = 'Hisab is kept in a notebook.';
const q = (value: string, quote: string, confidence: 'high' | 'medium' | 'low') => ({
  value,
  quote,
  confidence,
});
/** The scripted extraction, with a software hint of the given confidence when the owner said HINT. */
const extraction =
  (confidence: 'high' | 'medium' | 'low') =>
  (task: string, user: string): OwnerExtraction | undefined => {
    if (task !== 'owner_extraction') return undefined;
    const text = payload<string>(user, 'transcript_section');
    const base = fakeExtraction(text);
    if (!text.includes(HINT)) return base;
    return {
      ...base,
      business: { ...base.business, software_needs: [q('Keep accounts', 'kept in a notebook', confidence)] },
    };
  };

describe('the rule for "unclear"', () => {
  const info = (over: Partial<SoftwareInfo>): SoftwareInfo => ({
    need: 'website',
    confidence: 'low',
    evidence: [{ value: 'Keep accounts', quote: 'kept in a notebook', confidence: 'low' }],
    source: 'ai',
    requirements: null,
    ...over,
  });
  it('asks only when the interview hinted at software without saying it clearly', () => {
    expect(softwareUnclear(info({}))).toBe(true);
    expect(softwareUnclear(info({ need: 'both', confidence: 'low' }))).toBe(true);
    // Clear either way, never read, or already decided by a person: not asked.
    expect(softwareUnclear(info({ need: 'both', confidence: 'high' }))).toBe(false);
    expect(softwareUnclear(info({ need: 'both', confidence: 'medium' }))).toBe(false);
    expect(softwareUnclear(info({ evidence: [], confidence: null }))).toBe(false);
    expect(softwareUnclear(info({ source: 'admin' }))).toBe(false);
    expect(softwareUnclear(null)).toBe(false);
    expect(softwareUnclear(undefined)).toBe(false);
  });
});

describe('the question to whoever ran the meeting', () => {
  let operator: Client;
  beforeEach(async () => {
    seen = [];
    h = await harness();
    admin = await Client.signUp(h, 'Q');
    operator = await admin.addUser('OPERATOR', 'op@example.com');
    h!.text.intercept = extraction('low');
  });
  const choose = (c: Client, id: string, need: string) =>
    c.raw('POST', `/api/businesses/${id}/software-choice`, { need });

  it('is flagged only for an unclear interview, and the operator may answer it once', async () => {
    const plain = await operator.meeting(OWNER_1);
    expect(plain.results.cards[0]).not.toHaveProperty('askSoftware');
    expect((await choose(operator, plain.results.cards[0].businessId, 'both')).statusCode).toBe(409);

    const { results } = await operator.meeting(`${OWNER_1} ${HINT}`);
    const card = results.cards[0];
    expect(card.askSoftware).toBe(true);
    expect(card.website.demo).toBe(false);
    expect(h!.text.requests.map((r) => r.task)).not.toContain('demo_app');

    // Only the two answers, and only from someone who may see the business.
    expect((await choose(operator, card.businessId, 'software')).statusCode).toBe(400);
    const stranger = await admin.addUser('OPERATOR', 'other@example.com');
    expect((await choose(stranger, card.businessId, 'both')).statusCode).toBe(404);
    expect(
      (
        await new Client(h!).fails('POST', `/api/businesses/${card.businessId}/software-choice`, {
          need: 'both',
        })
      ).status,
    ).toBe(401);
    // The reviewer-only route stays reviewer-only.
    expect(
      (await operator.fails('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'both' })).status,
    ).toBe(403);

    const res = await choose(operator, card.businessId, 'both');
    expect(res.statusCode).toBe(200);
    const { jobId } = res.json();
    expect(jobId).toEqual(expect.any(String));
    await h!.worker().drain();
    expect((await operator.ok('GET', `/api/processing-jobs/${jobId}`)).status).toBe('COMPLETED');

    const after = await operator.ok('GET', `/api/meeting-sessions/${results.sessionId}/results`);
    expect(after.cards[0]).not.toHaveProperty('askSoftware');
    expect(after.cards[0].website.demo).toBe(true);
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.software).toMatchObject({ need: 'both', source: 'admin' });
    expect(business.software.evidence).toHaveLength(1);
    expect((await admin.ok('GET', `/api/websites/${card.website.id}`)).demo).toBe(true);
    // Answered: never asked again, and a second answer is refused.
    expect((await choose(operator, card.businessId, 'website')).json().error.code).toBe('ALREADY_ANSWERED');
    expect(await audits('business.software_need_changed')).toEqual([
      { from: 'website', to: 'both', asked: true },
    ]);
    // An administrator can still change it later.
    await admin.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'website' });
    expect((await admin.ok('GET', `/api/websites/${card.website.id}`)).demo).toBe(false);
  });

  it('keeps the website only, with nothing made, when that is the answer', async () => {
    const { results } = await operator.meeting(`${OWNER_1} ${HINT}`);
    const card = results.cards[0];
    const res = await choose(operator, card.businessId, 'website');
    expect(res.json()).toEqual({ jobId: null });
    const business = await admin.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.software).toMatchObject({ need: 'website', source: 'admin' });
    expect((await admin.ok('GET', `/api/websites/${card.website.id}`)).version).toBe(1);
    expect(h!.text.requests.map((r) => r.task)).not.toContain('demo_app');
    expect((await choose(admin, card.businessId, 'both')).statusCode).toBe(409);
  });

  it('is not asked when the interview was clear: the demo is made automatically, as before', async () => {
    h!.text.intercept = extraction('high');
    const { results } = await operator.meeting(`${OWNER_1} ${HINT}`);
    expect(results.cards[0]).not.toHaveProperty('askSoftware');
    expect(results.cards[0].website.demo).toBe(true);
  });
});
