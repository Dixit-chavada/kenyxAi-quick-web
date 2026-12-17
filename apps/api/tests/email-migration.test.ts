import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { Client, harness, OWNER_1, type Harness } from './helpers.ts';

const OLD = 'dixit.openmalo@gmail.com';
const NEW = 'hello@openmalo.com';
const PASSWORD = 'correct horse battery';
const FOLDER = resolve(import.meta.dirname, '../drizzle');
const TAG = '0011_hello_email';

/** Runs the migration's statements again, as the migrator does, on a database that already has it. */
async function rerun(h: Harness) {
  const statements = readFileSync(join(FOLDER, `${TAG}.sql`), 'utf8').split('--> statement-breakpoint');
  await h.ctx.db.system.transaction(async (tx) => {
    for (const s of statements) await tx.execute(sql.raw(s));
  });
}

async function signUp(h: Harness, label: string, email: string) {
  const res = await new Client(h).raw('POST', '/api/auth/signup', {
    organization: `${label} Org`,
    name: `${label} Admin`,
    email,
    password: PASSWORD,
  });
  expect(res.statusCode).toBe(200);
  return Client.fromSetCookie(h, res.headers['set-cookie']);
}

const login = (h: Harness, email: string) =>
  new Client(h).raw('POST', '/api/auth/login', { email, password: PASSWORD });

const snapshot = async (h: Harness) => ({
  users: await h.ctx.db.system.select().from(t.users).orderBy(t.users.id),
  sessions: await h.ctx.db.system.select().from(t.authSessions).orderBy(t.authSessions.tokenHash),
  audit: await h.ctx.db.system.select().from(t.auditLogs).orderBy(t.auditLogs.id),
});

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe('0011: dixit.openmalo@gmail.com becomes hello@openmalo.com', () => {
  it('renames the account, ends its sign-ins and keeps its password and meetings', async () => {
    h = await harness();
    const old = await signUp(h, 'Openmalo', OLD);
    const { id: meetingId } = await old.meeting(OWNER_1);
    const other = await signUp(h, 'Other', 'other@example.com');
    const [before] = await h.ctx.db.system.select().from(t.users).where(eq(t.users.email, OLD));

    await rerun(h);

    const [after] = await h.ctx.db.system.select().from(t.users).where(eq(t.users.id, before!.id));
    expect(after).toMatchObject({
      email: NEW,
      passwordHash: before!.passwordHash,
      role: before!.role,
      tenantId: before!.tenantId,
      name: before!.name,
      active: true,
    });
    // The old browser session is signed out; others stay signed in.
    expect((await old.raw('GET', '/api/auth/me')).statusCode).toBe(401);
    expect((await other.raw('GET', '/api/auth/me')).statusCode).toBe(200);

    expect((await login(h, OLD)).statusCode).toBe(401);
    const res = await login(h, NEW);
    expect(res.statusCode).toBe(200);
    const renamed = Client.fromSetCookie(h, res.headers['set-cookie']);
    expect(await renamed.ok('GET', '/api/auth/me')).toMatchObject({ id: before!.id, email: NEW });
    const meetings = await renamed.ok('GET', '/api/meeting-sessions');
    expect(meetings.map((m: { id: string }) => m.id)).toContain(meetingId);

    const audit = await h.ctx.db.system
      .select()
      .from(t.auditLogs)
      .where(eq(t.auditLogs.resourceId, before!.id));
    const entry = audit.find((a) => a.action === 'user.updated');
    expect(entry).toMatchObject({ tenantId: before!.tenantId, actorUserId: null, resourceType: 'user' });
    expect(JSON.stringify(entry!.metadata)).not.toMatch(/@/);

    // Running it again changes nothing.
    const once = await snapshot(h);
    await rerun(h);
    expect(await snapshot(h)).toEqual(once);
  });

  it('changes nothing when hello@openmalo.com already belongs to someone', async () => {
    h = await harness();
    const old = await signUp(h, 'Openmalo', OLD);
    const taken = await signUp(h, 'Taken', NEW);
    const before = await snapshot(h);

    await rerun(h);

    expect(await snapshot(h)).toEqual(before);
    expect((await old.raw('GET', '/api/auth/me')).statusCode).toBe(200);
    expect((await taken.raw('GET', '/api/auth/me')).statusCode).toBe(200);
    expect((await login(h, OLD)).statusCode).toBe(200);
  });

  it('changes nothing when neither email is there', async () => {
    h = await harness();
    const someone = await signUp(h, 'Someone', 'someone@example.com');
    const before = await snapshot(h);

    await rerun(h);
    await rerun(h);

    expect(await snapshot(h)).toEqual(before);
    expect((await someone.raw('GET', '/api/auth/me')).statusCode).toBe(200);
  });

  it('is applied once by the migrator to a database made before it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kenyx-migrations-'));
    const client = await PGlite.create('memory://');
    const db = drizzle(client, { schema: t, casing: 'snake_case' });
    try {
      // The migrations up to 0010, as an existing database has them.
      cpSync(FOLDER, dir, { recursive: true });
      const journalPath = join(dir, 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
      // Everything before it: later migrations are newer than it, so they are left out too (the
      // migrator only applies migrations newer than the last one applied).
      const at = journal.entries.findIndex((e: { tag: string }) => e.tag === TAG);
      expect(at).toBeGreaterThan(0);
      journal.entries = journal.entries.slice(0, at);
      writeFileSync(journalPath, JSON.stringify(journal));
      await migrate(db, { migrationsFolder: dir });

      const [tenant] = await db.insert(t.tenants).values({ name: 'Openmalo' }).returning();
      const [user] = await db
        .insert(t.users)
        .values({ tenantId: tenant!.id, name: 'Dixit', email: OLD, role: 'ADMIN', passwordHash: 'hash' })
        .returning();
      await db
        .insert(t.authSessions)
        .values({ tokenHash: 'token', userId: user!.id, expiresAt: new Date(Date.now() + 3_600_000) });

      await migrate(db, { migrationsFolder: FOLDER });

      const [after] = await db.select().from(t.users).where(eq(t.users.id, user!.id));
      expect(after).toMatchObject({ email: NEW, passwordHash: 'hash', role: 'ADMIN', tenantId: tenant!.id });
      expect(await db.select().from(t.authSessions)).toEqual([]);
      expect(await db.select().from(t.auditLogs)).toHaveLength(1);

      // A later start does not run it again.
      await db.update(t.users).set({ email: OLD }).where(eq(t.users.id, user!.id));
      await migrate(db, { migrationsFolder: FOLDER });
      expect((await db.select().from(t.users))[0]!.email).toBe(OLD);
    } finally {
      await client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
