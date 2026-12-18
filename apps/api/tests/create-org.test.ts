import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOrgCommand,
  errorMessage,
  parseCreateOrgArgs,
  PASSWORD_ENV,
  readPassword,
  UsageError,
} from '../src/create-org.ts';
import * as t from '../src/db/schema.ts';
import { Client, harness, type Harness } from './helpers.ts';

let h: Harness | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});

const PASSWORD = 'first admin password';
const input = { org: 'Prime Org', email: 'Owner@Example.com', name: 'Prime Owner', password: PASSWORD };

const count = async () => {
  const db = h!.ctx.db.system;
  return {
    tenants: (await db.select().from(t.tenants)).length,
    users: (await db.select().from(t.users)).length,
  };
};

const failure = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (err) {
    return errorMessage(err);
  }
  throw new Error('expected a failure');
};

describe('npm run create-org', () => {
  it('creates the organization and its administrator, who can sign in, with sign-up closed', async () => {
    h = await harness({ ALLOW_SIGNUP: 'false' });
    const created = await createOrgCommand(h.ctx, input);
    expect(created).toMatchObject({ organization: 'Prime Org', email: 'owner@example.com' });
    expect(await count()).toEqual({ tenants: 1, users: 1 });

    const login = await new Client(h).raw('POST', '/api/auth/login', {
      email: 'owner@example.com',
      password: PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    const admin = Client.fromSetCookie(h, login.headers['set-cookie']);
    expect(await admin.ok('GET', '/api/auth/me')).toMatchObject({
      name: 'Prime Owner',
      role: 'ADMIN',
      organization: 'Prime Org',
    });
    // The administrator adds the team as usual
    await admin.addUser('OPERATOR', 'operator@example.com');

    const [log] = await h.ctx.db.system.select().from(t.auditLogs);
    expect(log).toMatchObject({ action: 'organization.created', metadata: { source: 'cli' } });
    // The password is stored only as a hash
    const [user] = await h.ctx.db.system.select().from(t.users);
    expect(user!.passwordHash).not.toContain(PASSWORD);
  });

  it('refuses an email or an organization that already exists, and creates nothing', async () => {
    h = await harness({ ALLOW_SIGNUP: 'false' });
    await createOrgCommand(h.ctx, input);
    expect(await failure(createOrgCommand(h.ctx, { ...input, org: 'Other Org' }))).toBe(
      'An account with this email already exists.',
    );
    expect(
      await failure(createOrgCommand(h.ctx, { ...input, org: 'prime ORG', email: 'b@example.com' })),
    ).toBe('An organization with this name already exists.');
    expect(await count()).toEqual({ tenants: 1, users: 1 });
  });

  it('checks the fields like the app does, never repeating the password', async () => {
    h = await harness({ ALLOW_SIGNUP: 'false' });
    const short = await failure(createOrgCommand(h.ctx, { ...input, password: 'short-pw' }));
    expect(short).toBe('password: Use at least 10 characters');
    expect(await failure(createOrgCommand(h.ctx, { ...input, email: 'not an email' }))).toMatch(/^email:/);
    expect(await count()).toEqual({ tenants: 0, users: 0 });
  });

  it('reads --org, --email and --name, and refuses a password on the command line', () => {
    expect(parseCreateOrgArgs(['--org', 'A Org', '--email', 'a@example.com', '--name', 'A'])).toEqual({
      org: 'A Org',
      email: 'a@example.com',
      name: 'A',
    });
    expect(parseCreateOrgArgs(['--help'])).toBe('help');
    expect(() => parseCreateOrgArgs(['--org', 'A Org'])).toThrow(/Missing --email, --name/);
    for (const args of [
      ['--password', 'hunter2-secret'],
      ['--password=hunter2-secret'],
      ['-p', 'hunter2-secret'],
    ]) {
      expect(() => parseCreateOrgArgs(['--org', 'A', '--email', 'a@b.co', '--name', 'A', ...args])).toThrow(
        /Never put the password on the command line/,
      );
    }
    // Unknown words are refused without being repeated
    let message = '';
    try {
      parseCreateOrgArgs(['--org', 'A', 'hunter2-secret']);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/Unexpected arguments/);
    expect(message).not.toContain('hunter2');
    // Usage mistakes are shown whole; other failures only by their first line (a failed query lists
    // its parameters after it)
    expect(errorMessage(new UsageError('Missing --org.\nUsage: …'))).toBe('Missing --org.\nUsage: …');
    expect(errorMessage(new Error('Failed query: insert\nparams: secret-hash'))).toBe('Failed query: insert');
  });

  it('takes the password from the environment variable or from piped input', async () => {
    const stdout = { write: () => true } as unknown as NodeJS.WriteStream;
    const piped = (text: string) => Object.assign(Readable.from([text]), { isTTY: false }) as never;
    expect(await readPassword({ [PASSWORD_ENV]: 'from the environment' }, { stdin: piped(''), stdout })).toBe(
      'from the environment',
    );
    expect(await readPassword({}, { stdin: piped('from a pipe\nignored\n'), stdout })).toBe('from a pipe');
    expect(await readPassword({}, { stdin: piped('windows line\r\n'), stdout })).toBe('windows line');
  });
});
