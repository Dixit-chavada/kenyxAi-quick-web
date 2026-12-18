import { afterEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { loadConfig, signupAllowed, signupWarning } from '../src/config.ts';
import { Client, harness, type Harness } from './helpers.ts';

const account = (label: string) => ({
  organization: `${label} Org`,
  name: `${label} Admin`,
  email: `${label}@example.com`.toLowerCase(),
  password: 'correct horse battery',
});

let h: Harness | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});
const count = async () => {
  const db = h!.ctx.db.system;
  return {
    tenants: (await db.select().from(t.tenants)).length,
    users: (await db.select().from(t.users)).length,
  };
};

describe('public sign-up', () => {
  it('is off unless ALLOW_SIGNUP is true', () => {
    expect(loadConfig({}).ALLOW_SIGNUP).toBe(false);
    expect(loadConfig({ ALLOW_SIGNUP: '' }).ALLOW_SIGNUP).toBe(false);
    expect(loadConfig({ ALLOW_SIGNUP: 'false' }).ALLOW_SIGNUP).toBe(false);
    expect(loadConfig({ ALLOW_SIGNUP: 'true' }).ALLOW_SIGNUP).toBe(true);
  });

  it('when off, answers 403 SIGNUP_DISABLED, creates nothing and says so to the sign-in page', async () => {
    h = await harness({ ALLOW_SIGNUP: 'false' });
    const visitor = new Client(h);
    expect(await visitor.fails('POST', '/api/auth/signup', account('Closed'))).toEqual({
      status: 403,
      code: 'SIGNUP_DISABLED',
    });
    // The same answer whatever is sent
    expect(await visitor.fails('POST', '/api/auth/signup', {})).toEqual({
      status: 403,
      code: 'SIGNUP_DISABLED',
    });
    const res = await visitor.raw('POST', '/api/auth/signup', account('Closed'));
    expect(res.json().error.message).toMatch(/Ask your administrator to add you/);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await count()).toEqual({ tenants: 0, users: 0 });
    expect((await visitor.ok('GET', '/api/features')).signupOpen).toBe(false);
  });

  it('when on, creates the organization and its administrator as before', async () => {
    h = await harness({ ALLOW_SIGNUP: 'true' });
    expect((await new Client(h).ok('GET', '/api/features')).signupOpen).toBe(true);
    const admin = await Client.signUp(h, 'Open', false);
    const me = await admin.ok('GET', '/api/auth/me');
    expect(me).toMatchObject({ email: 'open@example.com', role: 'ADMIN' });
    expect(await count()).toEqual({ tenants: 1, users: 1 });
  });

  it('closing it keeps existing organizations, sign-in and adding people in Team', async () => {
    h = await harness({ ALLOW_SIGNUP: 'true' });
    const admin = await Client.signUp(h, 'Kept', false);
    await admin.addUser('OPERATOR', 'first@example.com');
    h.ctx.config.ALLOW_SIGNUP = false;

    expect((await new Client(h).fails('POST', '/api/auth/signup', account('Late'))).code).toBe(
      'SIGNUP_DISABLED',
    );
    const login = await new Client(h).raw('POST', '/api/auth/login', {
      email: 'kept@example.com',
      password: 'correct horse battery',
    });
    expect(login.statusCode).toBe(200);
    const again = Client.fromSetCookie(h, login.headers['set-cookie']);
    expect((await again.ok('GET', '/api/auth/me')).email).toBe('kept@example.com');
    const operator = await again.addUser('REVIEWER', 'second@example.com');
    expect((await operator.ok('GET', '/api/auth/me')).role).toBe('REVIEWER');
    expect(await count()).toEqual({ tenants: 1, users: 3 });
  });

  it('is always off in production, even with ALLOW_SIGNUP=true, and says so once at startup', () => {
    const prod = {
      APP_ENV: 'production',
      DATABASE_URL: 'postgres://u:p@localhost:5432/kenyx',
      AUTH_SECRET: 'x'.repeat(32),
      APP_BASE_URL: 'https://app.example.com',
    };
    const on = loadConfig({ ...prod, ALLOW_SIGNUP: 'true' });
    expect(on.ALLOW_SIGNUP).toBe(true);
    expect(signupAllowed(on)).toBe(false);
    expect(signupWarning(on)).toMatch(/ALLOW_SIGNUP=true is ignored in production/);
    expect(signupWarning(loadConfig(prod))).toBeNull();
    // NODE_ENV=production counts as production too
    expect(signupAllowed(loadConfig({ NODE_ENV: 'production', ALLOW_SIGNUP: 'true' }))).toBe(false);
    // Elsewhere the setting still works (the test harnesses use it)
    expect(signupAllowed(loadConfig({ APP_ENV: 'test', ALLOW_SIGNUP: 'true' }))).toBe(true);
    expect(signupWarning(loadConfig({ APP_ENV: 'test', ALLOW_SIGNUP: 'true' }))).toBeNull();
  });

  for (const env of [{ APP_ENV: 'production' }, { NODE_ENV: 'production' }] as const) {
    it(`in production (${Object.keys(env)[0]}) the API refuses sign-up with ALLOW_SIGNUP=true`, async () => {
      h = await harness({ ALLOW_SIGNUP: 'true' });
      Object.assign(h.ctx.config, env);
      expect(h.ctx.config.ALLOW_SIGNUP).toBe(true);
      const visitor = new Client(h);
      expect(await visitor.fails('POST', '/api/auth/signup', account('Prod'))).toEqual({
        status: 403,
        code: 'SIGNUP_DISABLED',
      });
      const res = await visitor.raw('POST', '/api/auth/signup', account('Prod'));
      expect(res.headers['set-cookie']).toBeUndefined();
      expect((await visitor.ok('GET', '/api/features')).signupOpen).toBe(false);
      expect(await count()).toEqual({ tenants: 0, users: 0 });
    });
  }
});
