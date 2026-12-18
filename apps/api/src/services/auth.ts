import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Role, UserDto } from '@kenyx/shared';
import { and, eq, gt, lt } from 'drizzle-orm';
import { z } from 'zod';
import { signupAllowed } from '../config.ts';
import { audit, type Actor, type AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, conflict, notFound } from '../errors.ts';

const scrypt = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(
  scryptCb,
);
const PARAMS = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export const SESSION_HOURS = 12;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, 32, PARAMS);
  return `${salt.toString('base64url')}.${hash.toString('base64url')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split('.');
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64url'), 32, PARAMS);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Checked when the email is unknown, so response time does not reveal which emails exist.
const decoyHash = hashPassword(randomBytes(16).toString('hex'));

// Only a keyed hash is stored, so a leaked database does not contain usable sessions.
const tokenHash = (ctx: AppContext, token: string) =>
  createHmac('sha256', ctx.config.AUTH_SECRET).update(token).digest('base64url');

async function startSession(ctx: AppContext, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await ctx.db.system.delete(t.authSessions).where(lt(t.authSessions.expiresAt, new Date()));
  await ctx.db.system.insert(t.authSessions).values({
    tokenHash: tokenHash(ctx, token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_HOURS * 3600_000),
  });
  return token;
}

/** The rules for a person's name, email and password, everywhere accounts are made. */
export const accountFields = {
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
};

export const newAccountSchema = z.object({
  organization: accountFields.name,
  name: accountFields.name,
  email: accountFields.email,
  password: accountFields.password,
});

export type NewAccount = z.infer<typeof newAccountSchema>;

/**
 * Public sign-up is off unless ALLOW_SIGNUP=true outside production; in production it is always off.
 * People are added by an administrator, and organizations with `npm run create-org`.
 */
export function assertSignupOpen(ctx: AppContext): void {
  if (!signupAllowed(ctx.config))
    throw new AppError(
      403,
      'SIGNUP_DISABLED',
      "New organizations can't be created here. Ask your administrator to add you.",
    );
}

/**
 * Creates an organization and its first administrator, with no session. Used by the create-org
 * command and, outside production, by public sign-up. Returns the new ids.
 */
export async function createOrganization(
  ctx: Pick<AppContext, 'db'>,
  input: NewAccount,
  source: 'signup' | 'cli' = 'signup',
): Promise<{ tenantId: string; userId: string }> {
  const passwordHash = await hashPassword(input.password);
  return ctx.db.system.transaction(async (tx) => {
    const [taken] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, input.email));
    if (taken) throw conflict('EMAIL_TAKEN', 'An account with this email already exists.');
    const [tenant] = await tx.insert(t.tenants).values({ name: input.organization }).returning();
    const [user] = await tx
      .insert(t.users)
      .values({ tenantId: tenant!.id, name: input.name, email: input.email, role: 'ADMIN', passwordHash })
      .returning();
    // Sign-up keeps its metadata as before (none); the command says where it came from.
    const metadata: Record<string, string> = source === 'cli' ? { source } : {};
    await audit(tx, tenant!.id, user!.id, 'organization.created', 'tenant', tenant!.id, metadata);
    return { tenantId: tenant!.id, userId: user!.id };
  });
}

/** Public sign-up: creates an organization and its first administrator, and signs them in. */
export async function signUp(ctx: AppContext, input: NewAccount): Promise<string> {
  assertSignupOpen(ctx);
  const { userId } = await createOrganization(ctx, input);
  return startSession(ctx, userId);
}

export async function logIn(ctx: AppContext, email: string, password: string): Promise<string> {
  const [user] = await ctx.db.system.select().from(t.users).where(eq(t.users.email, email));
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoyHash));
  if (!user || !ok || !user.active) {
    throw new AppError(401, 'BAD_CREDENTIALS', 'The email or password is not correct.');
  }
  return startSession(ctx, user.id);
}

export async function logOut(ctx: AppContext, token: string): Promise<void> {
  await ctx.db.system.delete(t.authSessions).where(eq(t.authSessions.tokenHash, tokenHash(ctx, token)));
}

export async function authenticate(
  ctx: AppContext,
  token: string | undefined,
): Promise<{ actor: Actor; user: UserDto } | null> {
  if (!token) return null;
  const [row] = await ctx.db.system
    .select({ user: t.users, organization: t.tenants.name })
    .from(t.authSessions)
    .innerJoin(t.users, eq(t.users.id, t.authSessions.userId))
    .innerJoin(t.tenants, eq(t.tenants.id, t.users.tenantId))
    .where(
      and(
        eq(t.authSessions.tokenHash, tokenHash(ctx, token)),
        gt(t.authSessions.expiresAt, new Date()),
        eq(t.users.active, true),
      ),
    );
  if (!row) return null;
  const { id, name, email, role, tenantId } = row.user;
  return {
    actor: { userId: id, tenantId, role },
    user: { id, name, email, role, organization: row.organization },
  };
}

export async function listUsers(ctx: AppContext, actor: Actor) {
  return ctx.db.tenant(actor.tenantId, (tx) =>
    tx
      .select({
        id: t.users.id,
        name: t.users.name,
        email: t.users.email,
        role: t.users.role,
        active: t.users.active,
      })
      .from(t.users)
      .where(eq(t.users.tenantId, actor.tenantId))
      .orderBy(t.users.createdAt),
  );
}

export async function createUser(
  ctx: AppContext,
  actor: Actor,
  input: { name: string; email: string; password: string; role: Role },
): Promise<string> {
  const { password, ...fields } = input;
  const passwordHash = await hashPassword(password);
  // Emails are unique across tenants, which row-level security would hide.
  const [taken] = await ctx.db.system
    .select({ id: t.users.id })
    .from(t.users)
    .where(eq(t.users.email, input.email));
  if (taken) throw conflict('EMAIL_TAKEN', 'An account with this email already exists.');
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const [user] = await tx
      .insert(t.users)
      .values({ ...fields, passwordHash, tenantId: actor.tenantId })
      .returning({ id: t.users.id });
    await audit(tx, actor.tenantId, actor.userId, 'user.created', 'user', user!.id, { role: input.role });
    return user!.id;
  });
}

export async function updateUser(
  ctx: AppContext,
  actor: Actor,
  id: string,
  patch: { role?: Role; active?: boolean },
): Promise<void> {
  if (id === actor.userId) throw conflict('OWN_ACCOUNT', 'You cannot change your own role or access.');
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [user] = await tx
      .update(t.users)
      .set(patch)
      .where(and(eq(t.users.id, id), eq(t.users.tenantId, actor.tenantId)))
      .returning({ id: t.users.id });
    if (!user) throw notFound('Team member');
    await audit(tx, actor.tenantId, actor.userId, 'user.updated', 'user', id, { ...patch });
  });
  if (patch.active === false) {
    await ctx.db.system.delete(t.authSessions).where(eq(t.authSessions.userId, id));
  }
}
