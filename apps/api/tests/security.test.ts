import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { loadConfig } from '../src/config.ts';
import { signUp } from '../src/services/auth.ts';
import { Client, harness, OWNER_1, OWNER_2, type Harness } from './helpers.ts';

let h: Harness;
let a: Client;
let b: Client;
let ids: Record<'session' | 'job' | 'owner' | 'business' | 'website' | 'asset' | 'recording', string>;
let tenantB: string;

beforeAll(async () => {
  h = await harness();
  a = await Client.signUp(h, 'A');
  b = await Client.signUp(h, 'B');
  const mine = await a.meeting(OWNER_1);
  await b.meeting(OWNER_2);
  const card = mine.results.cards[0];
  const site = await a.ok('GET', `/api/websites/${card.website.id}`);
  const session = await a.ok('GET', `/api/meeting-sessions/${mine.id}`);
  ids = {
    session: mine.id,
    job: mine.jobId,
    owner: card.ownerId,
    business: card.businessId,
    website: card.website.id,
    asset: site.assets[0].id,
    recording: session.recordings[0].id,
  };
  tenantB = (await h.ctx.db.system.select().from(t.tenants)).find((x) => x.name === 'B Org')!.id;
});
afterAll(() => h.close());

describe('tenant isolation', () => {
  it('hides every kind of record of another organization, also from its administrator', async () => {
    const i = ids;
    const requests: [method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', `/api/meeting-sessions/${i.session}`],
      ['PATCH', `/api/meeting-sessions/${i.session}`, { title: 'x' }],
      ['DELETE', `/api/meeting-sessions/${i.session}`],
      [
        'POST',
        `/api/meeting-sessions/${i.session}/start`,
        { mimeType: 'audio/webm', consentConfirmed: true },
      ],
      ['POST', `/api/meeting-sessions/${i.session}/stop`],
      ['GET', `/api/meeting-sessions/${i.session}/transcript`],
      ['PATCH', `/api/meeting-sessions/${i.session}/transcript`, { revision: 0, text: 'x', sections: [] }],
      ['POST', `/api/meeting-sessions/${i.session}/revise`],
      ['GET', `/api/meeting-sessions/${i.session}/results`],
      ['DELETE', `/api/meeting-sessions/${i.session}/recordings`],
      ['GET', `/api/recordings/${i.recording}/audio`],
      ['GET', `/api/processing-jobs/${i.job}`],
      ['POST', `/api/processing-jobs/${i.job}/retry`],
      ['GET', `/api/business-owners/${i.owner}`],
      ['PATCH', `/api/business-owners/${i.owner}`, { fullName: 'x' }],
      ['GET', `/api/businesses/${i.business}`],
      ['PATCH', `/api/businesses/${i.business}`, { dataVersion: 1, name: 'x' }],
      ['DELETE', `/api/businesses/${i.business}`],
      ['POST', `/api/businesses/${i.business}/website/generate`, {}],
      ['GET', `/api/businesses/${i.business}/website`],
      ['GET', `/api/websites/${i.website}`],
      ['GET', `/api/websites/${i.website}/preview`],
      ['PATCH', `/api/websites/${i.website}`, { slug: 'stolen' }],
      ['POST', `/api/websites/${i.website}/approve`, { version: 1 }],
      ['POST', `/api/websites/${i.website}/request-changes`, { note: 'x' }],
      ['POST', `/api/websites/${i.website}/publish`],
      ['POST', `/api/websites/${i.website}/unpublish`],
      ['GET', `/api/assets/${i.asset}`],
    ];
    for (const [method, url, body] of requests) {
      expect.soft((await b.raw(method, url, body)).statusCode, `${method} ${url}`).toBe(404);
    }
    expect((await a.ok('GET', `/api/businesses/${i.business}`)).name).toBe('Prime Engineering');
  });

  it('lists only the own organization', async () => {
    expect(await b.ok('GET', '/api/meeting-sessions')).toHaveLength(1);
    expect(await b.ok('GET', '/api/admin/users')).toHaveLength(1);
    const audit = JSON.stringify(await b.ok('GET', '/api/admin/audit'));
    expect(audit).not.toContain(ids.session);
  });

  it('is enforced by the database for queries that forget the tenant filter', async () => {
    await h.ctx.db
      .tenant(tenantB, async (tx) => {
        const tables = await tx.execute<{ table_name: string }>(
          sql`select table_name from information_schema.columns where column_name = 'tenant_id' and table_schema = 'public'`,
        );
        expect(tables.rows.length).toBeGreaterThan(12);
        for (const { table_name } of tables.rows) {
          const other = await tx.execute(
            sql`select 1 from ${sql.identifier(table_name)} where tenant_id <> ${tenantB}::uuid`,
          );
          expect.soft(other.rows, table_name).toHaveLength(0);
        }
        expect((await tx.select().from(t.businesses)).map((x) => x.name)).toEqual(['ABC Industries']);
        const stolen = await tx
          .update(t.businesses)
          .set({ name: 'x' })
          .returning({ name: t.businesses.name });
        expect(stolen).toHaveLength(1);
        tx.rollback();
      })
      .catch((e) => {
        if (!/rollback/i.test(String(e))) throw e;
      });
  });

  it('refuses a write into another tenant and any change to the audit trail', async () => {
    const tenantA = (await h.ctx.db.system.select().from(t.tenants)).find((x) => x.name === 'A Org')!.id;
    await expect(
      h.ctx.db.tenant(tenantB, (tx) =>
        tx.insert(t.auditLogs).values({ tenantId: tenantA, action: 'x', resourceType: 'x' }),
      ),
    ).rejects.toThrow();
    await expect(h.ctx.db.tenant(tenantB, (tx) => tx.delete(t.auditLogs))).rejects.toThrow();
  });
});

describe('sign-in and request protection', () => {
  it('rejects anonymous access to every API route', async () => {
    const anonymous = new Client(h);
    for (const url of [
      '/api/meeting-sessions',
      `/api/meeting-sessions/${ids.session}`,
      `/api/websites/${ids.website}/preview`,
      `/api/assets/${ids.asset}`,
      `/api/recordings/${ids.recording}/audio`,
      '/api/publishing',
      '/api/admin/queue',
    ]) {
      expect.soft((await anonymous.raw('GET', url)).statusCode, url).toBe(401);
    }
  });

  it('rejects cross-site requests', async () => {
    const evil = { origin: 'https://evil.example' };
    expect((await a.fails('POST', '/api/meeting-sessions', {}, evil)).code).toBe('CSRF');
    expect((await a.fails('POST', '/api/meeting-sessions', {}, { 'x-kenyx-request': '' })).code).toBe('CSRF');
  });

  it('uses a protected cookie and ends the session on sign-out', async () => {
    const res = await new Client(h).raw('POST', '/api/auth/login', {
      email: 'b@example.com',
      password: 'correct horse battery',
    });
    expect(res.headers['set-cookie']).toMatch(/HttpOnly/);
    expect(res.headers['set-cookie']).toMatch(/SameSite=Lax/);
    const c = Client.fromSetCookie(h, res.headers['set-cookie']);
    await c.ok('GET', '/api/auth/me');
    await c.ok('POST', '/api/auth/logout');
    expect((await c.raw('GET', '/api/auth/me')).statusCode).toBe(401);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const c = new Client(h);
    const wrong = await c.raw('POST', '/api/auth/login', { email: 'a@example.com', password: 'wrong' });
    const unknown = await c.raw('POST', '/api/auth/login', {
      email: 'nobody@example.com',
      password: 'wrong',
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.body).toBe(unknown.body);
  });

  it('cuts off a disabled user at once', async () => {
    const operator = await a.addUser('OPERATOR', 'leaver@example.com');
    const me = await operator.ok('GET', '/api/auth/me');
    await a.ok('PATCH', `/api/admin/users/${me.id}`, { active: false });
    expect((await operator.raw('GET', '/api/auth/me')).statusCode).toBe(401);
  });

  it('validates input and never echoes internals', async () => {
    expect((await a.fails('GET', '/api/meeting-sessions/not-a-uuid')).status).toBe(400);
    const bad = await a.raw('PATCH', `/api/businesses/${ids.business}`, { dataVersion: 1, tenantId: 'x' });
    expect(bad.statusCode).toBe(400);
    const long = await a.fails('PATCH', `/api/websites/${ids.website}`, { slug: '../../etc' });
    expect(long.status).toBe(400);
    expect((await h.app.inject('/site-assets/fonts/fraunces/..%2f..%2fpackage.json')).statusCode).not.toBe(
      200,
    );
    expect((await h.app.inject('/site-assets/fonts/fraunces/package.json')).statusCode).toBe(404);
  });

  it('never returns prompts or provider output through the API', async () => {
    const [request] = h.text.requests;
    const bodies = await Promise.all(
      [
        `/api/meeting-sessions/${ids.session}`,
        `/api/meeting-sessions/${ids.session}/results`,
        `/api/processing-jobs/${ids.job}`,
        `/api/businesses/${ids.business}`,
        `/api/websites/${ids.website}`,
        '/api/features',
      ].map(async (u) => (await a.raw('GET', u)).body),
    );
    for (const body of bodies) {
      expect(body).not.toContain(request!.system.slice(0, 60));
      expect(body).not.toMatch(/providerOutput|prompt|storageKey|technical/i);
    }
  });

  it('limits sign-in attempts', async () => {
    const c = new Client(h);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push(
        (await c.raw('POST', '/api/auth/login', { email: 'a@example.com', password: 'wrong' })).statusCode,
      );
    }
    expect(codes.at(-1)).toBe(429);
  });
});

describe('configuration', () => {
  it('refuses to start in production with development settings', () => {
    expect(() => loadConfig({ APP_ENV: 'production' })).toThrow(/DATABASE_URL[\s\S]*AUTH_SECRET[\s\S]*https/);
  });
  it('names the bad setting without printing its value', () => {
    expect(() => loadConfig({ IMAGE_MAX_PER_WEBSITE: 'sk-secret-value' })).toThrow(/IMAGE_MAX_PER_WEBSITE/);
    expect(() => loadConfig({ IMAGE_MAX_PER_WEBSITE: 'sk-secret-value' })).not.toThrow(/sk-secret-value/);
  });
  it('can close public sign-up', async () => {
    const closed = { ...h.ctx, config: { ...h.ctx.config, ALLOW_SIGNUP: false } };
    const account = { organization: 'x', name: 'x', email: 'x@example.com', password: 'x'.repeat(12) };
    await expect(signUp(closed, account)).rejects.toThrow(/can't be created here/);
  });
});
