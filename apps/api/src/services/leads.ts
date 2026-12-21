import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  addNote,
  asciiDigits,
  cleanName,
  hasIndianScript,
  LEAD_LIMITS,
  LEAD_STATUSES,
  mobileNumbers,
  phoneLabel,
  recognizeMobile,
  type LeadDiscardReason,
  type LeadDto,
  type LeadSaveResult,
  type LeadSource,
  type LeadStatus,
  type LeadsSummaryDto,
  type LeadVoiceResult,
  type QuickLeadLinkDto,
} from '@kenyx/shared';
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { audit, metered, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, badRequest, conflict, notFound } from '../errors.ts';
import { toLatin } from '../providers/latin.ts';
import { typed } from '../providers/typed.ts';
import { withRetry } from '../retry.ts';
import { loudness } from './wav-level.ts';

// Quick lead capture: a business owner's name and mobile number, saved in seconds when every
// recorder is busy. Audit entries never contain the name, the number or the note.

type Lead = typeof t.leads.$inferSelect;

/** Operators work with the leads they saved; reviewers and administrators see the whole organization. */
const visibleTo = (actor: Actor) =>
  and(
    eq(t.leads.tenantId, actor.tenantId),
    actor.role === 'OPERATOR' ? eq(t.leads.createdBy, actor.userId) : undefined,
  );

const columns = {
  lead: t.leads,
  createdBy: t.users.name,
  meetingId: t.meetingSessions.id,
  audioKey: t.leadVoiceNotes.storageKey,
  audioMs: t.leadVoiceNotes.durationMs,
  heard: t.leadVoiceNotes.heardText,
};
type Row = {
  lead: Lead;
  createdBy: string | null;
  meetingId: string | null;
  audioKey: string | null;
  audioMs: number | null;
  heard: string | null;
};

const toDto = ({ lead: l, createdBy, meetingId, audioKey, audioMs, heard }: Row): LeadDto => ({
  id: l.id,
  name: l.name,
  phone: l.phone,
  phoneAsHeard: l.phoneAsHeard,
  phoneCheck: l.phoneCheck,
  event: l.event,
  note: l.note,
  source: l.source,
  status: l.status,
  createdBy,
  meetingId,
  audio: audioKey ? { durationSeconds: audioMs === null ? null : Math.round(audioMs / 100) / 10 } : null,
  heard: heard || null,
  viaLink: l.viaLink,
  createdAt: l.createdAt.toISOString(),
});

const withNames = (tx: Tx) =>
  tx
    .select(columns)
    .from(t.leads)
    .leftJoin(t.users, eq(t.users.id, t.leads.createdBy))
    .leftJoin(t.meetingSessions, eq(t.meetingSessions.id, t.leads.meetingSessionId))
    .leftJoin(t.leadVoiceNotes, eq(t.leadVoiceNotes.id, t.leads.voiceNoteId));

async function loadDto(tx: Tx, id: string): Promise<LeadDto> {
  const [row] = await withNames(tx).where(eq(t.leads.id, id));
  if (!row) throw notFound('Lead');
  return toDto(row);
}

async function visibleLead(tx: Tx, actor: Actor, id: string): Promise<Lead> {
  const [lead] = await tx
    .select()
    .from(t.leads)
    .where(and(eq(t.leads.id, id), visibleTo(actor)))
    .for('update');
  if (!lead) throw notFound('Lead');
  return lead;
}

/** Waits for `work` at most `ms`; afterwards the answer is null and the work is left to finish. */
const within = <T>(ms: number, work: Promise<T>): Promise<T | null> =>
  Promise.race([work.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), ms))]);

/**
 * The name in English letters. One in Gujarati or Devanagari script is transliterated by the same
 * service as transcripts, when it is set up and answers quickly; otherwise it is kept as written.
 */
export async function nameInLatin(ctx: AppContext, tenantId: string, input: string): Promise<string> {
  const name = cleanName(input);
  const latin = ctx.providers.latin;
  if (!name || !hasIndianScript(name) || !latin) return name;
  const written = await within(
    6000,
    metered(
      ctx,
      latin,
      { tenantId, operation: 'lead_name' },
      () => toLatin(latin, name),
      (r) => ({ usage: r.usage }),
    ),
  );
  const clean = written?.written ? cleanName(written.text) : '';
  return clean && !hasIndianScript(clean) ? clean : name;
}

/** Who saves: a signed-in person, or the organization's Quick lead link (no person) */
export interface Saver {
  tenantId: string;
  userId: string | null;
  linkId?: string | null;
}

export interface LeadInput {
  name: string;
  phone: string;
  event?: string | null;
  /** Tidied (cleanNote); null or left out: none */
  note?: string | null;
  source: LeadSource;
  /** The voice note it was said in, from POST /api/leads/voice */
  noteId?: string | null;
  /** Heard with a doubt (two numbers, no name, said in parts): somebody should check it */
  check?: boolean;
}

/**
 * Saves a lead, or finds the one saved before with the same number: a number is never saved twice
 * in an organization. A lead found again gets the name if it had none, and the new note under its own.
 *
 * The quick page saves by itself and sends a lead again when no answer came: a voice note makes one
 * lead, however often it arrives.
 */
export async function save(
  ctx: AppContext,
  tenantId: string,
  who: Saver,
  input: LeadInput,
): Promise<{
  id: string;
  duplicate: boolean;
  name: string;
  number: ReturnType<typeof recognizeMobile>;
  /** The number it was saved with: the other one of two, when the first was known */
  phone: string | null;
  check: boolean;
}> {
  const viaLink = !!who.linkId;
  const number = recognizeMobile(input.phone.slice(0, LEAD_LIMITS.phone * 2));
  if (!number.heard) throw badRequest('Please enter the mobile number.', 'PHONE_REQUIRED');
  const name = await nameInLatin(ctx, tenantId, input.name.slice(0, LEAD_LIMITS.name * 2));
  const event = input.event?.replace(/\s+/g, ' ').trim().slice(0, LEAD_LIMITS.event) || null;
  const check = number.check || !!input.check;
  return ctx.db.tenant(tenantId, async (tx) => {
    // Only a note this person (or this link) recorded, whose audio is still kept
    const [note] = input.noteId
      ? await tx
          .select({ id: t.leadVoiceNotes.id, heard: t.leadVoiceNotes.heardText })
          .from(t.leadVoiceNotes)
          .where(
            and(
              eq(t.leadVoiceNotes.id, input.noteId),
              eq(t.leadVoiceNotes.tenantId, tenantId),
              recordedBy(who),
              isNotNull(t.leadVoiceNotes.storageKey),
            ),
          )
          // The same note sent twice at once: the second waits for the first
          .for('update')
      : [];
    const known = note ? await savedWith(tx, tenantId, note.id) : undefined;
    if (known) {
      await writeUnder(tx, known.id, input.note);
      // Through the link, only the lead made of this note is its own; one that only took the note is not
      const own = !viaLink || (await madeOf(tx, tenantId, known.id, note!.id));
      return { id: known.id, duplicate: !own, name, number, phone: own ? known.phone : number.phone, check };
    }
    if (!number.phone && input.source === 'voice') {
      const again = await sameDigitsToday(tx, tenantId, who, name, number.heard);
      if (again) {
        await writeUnder(tx, again, input.note);
        return { id: again, duplicate: true, name, number, phone: null, check };
      }
    }
    const insert = async (phone: string | null) => {
      const [row] = await tx
        .insert(t.leads)
        .values({
          tenantId,
          name,
          phone,
          phoneAsHeard: (phone === number.phone ? number.heard : phone!).slice(0, LEAD_LIMITS.phone),
          phoneCheck: check,
          event,
          note: input.note || null,
          source: input.source,
          createdBy: who.userId,
          viaLink,
          voiceNoteId: note?.id ?? null,
        })
        .onConflictDoNothing({ target: [t.leads.tenantId, t.leads.phone], where: sql`phone is not null` })
        .returning({ id: t.leads.id, phone: t.leads.phone });
      return row;
    };
    let row = await insert(number.phone);
    // Two numbers were heard and the first is known: the other one must not be lost
    if (!row && check && note) {
      for (const other of mobileNumbers(note.heard)) {
        if (!row && other !== number.phone) row = await insert(other);
      }
    }
    if (row) {
      await audit(tx, tenantId, who.userId, 'lead.created', 'lead', row.id, {
        source: input.source,
        phoneCheck: check,
        ...(viaLink && { viaLink }),
        ...(note && { note: note.id }),
      });
      return { id: row.id, duplicate: false, name, number, phone: row.phone, check };
    }
    const [existing] = await tx
      .select()
      .from(t.leads)
      .where(and(eq(t.leads.tenantId, tenantId), eq(t.leads.phone, number.phone!)))
      .for('update');
    if (!existing) throw new AppError(409, 'LEAD_CONFLICT', 'Please try again.');
    // Saved before: it gets the name and the voice note if it had none, and what was written about it. A
    // voice note it does not take is removed by the retention sweep.
    const written = addNote(existing.note, input.note ?? null);
    const fill = {
      ...(written !== existing.note && { note: written }),
      ...(!existing.name && name && { name }),
      ...(!existing.voiceNoteId && note && { voiceNoteId: note.id }),
    };
    if (Object.keys(fill).length) await tx.update(t.leads).set(fill).where(eq(t.leads.id, existing.id));
    await audit(tx, tenantId, who.userId, 'lead.saved_again', 'lead', existing.id, {
      source: input.source,
      ...(viaLink && { viaLink }),
    });
    return { id: existing.id, duplicate: true, name, number, phone: number.phone, check };
  });
}

/** Adds what was written about a lead that is saved already; sent again, it is not there twice. */
async function writeUnder(tx: Tx, id: string, note: string | null | undefined) {
  if (!note) return;
  const [lead] = await tx
    .select({ note: t.leads.note })
    .from(t.leads)
    .where(eq(t.leads.id, id))
    .for('update');
  const written = lead && addNote(lead.note, note);
  if (lead && written !== lead.note)
    await tx.update(t.leads).set({ note: written }).where(eq(t.leads.id, id));
}

/** The lead this voice note was saved with */
async function savedWith(tx: Tx, tenantId: string, noteId: string) {
  const [lead] = await tx
    .select({ id: t.leads.id, phone: t.leads.phone })
    .from(t.leads)
    .where(and(eq(t.leads.tenantId, tenantId), eq(t.leads.voiceNoteId, noteId)))
    .limit(1);
  return lead;
}

/** Whether saving this voice note made the lead; otherwise the lead was there before and took the note */
async function madeOf(tx: Tx, tenantId: string, leadId: string, noteId: string): Promise<boolean> {
  const a = t.auditLogs;
  const [made] = await tx
    .select({ id: a.id })
    .from(a)
    .where(
      and(
        eq(a.tenantId, tenantId),
        eq(a.action, 'lead.created'),
        eq(a.resourceId, leadId),
        sql`${a.metadata}->>'note' = ${noteId}`,
      ),
    )
    .limit(1);
  return !!made;
}

/**
 * Somebody whose number could not be recognised says the same again: the same digits from the same phone
 * or link within a day, and not another person's name. There is no number to tell them by otherwise.
 */
async function sameDigitsToday(tx: Tx, tenantId: string, who: Saver, name: string, heard: string) {
  const digits = asciiDigits(heard).replace(/\D/g, '');
  if (digits.length < 7) return undefined;
  const [lead] = await tx
    .select({ id: t.leads.id })
    .from(t.leads)
    .where(
      and(
        eq(t.leads.tenantId, tenantId),
        isNull(t.leads.phone),
        eq(t.leads.source, 'voice'),
        who.userId ? eq(t.leads.createdBy, who.userId) : isNull(t.leads.createdBy),
        gte(t.leads.createdAt, new Date(Date.now() - DAY)),
        sql`regexp_replace(${t.leads.phoneAsHeard}, '[^0-9]', '', 'g') = ${digits}`,
        or(eq(t.leads.name, ''), sql`lower(${t.leads.name}) = ${name.toLowerCase()}`),
      ),
    )
    .limit(1);
  return lead?.id;
}

/** One line for each lead made of a voice note, and for each note (below): never a name, digits or words. */
export function logSaved(ctx: AppContext, input: LeadInput, r: { duplicate: boolean; check: boolean }) {
  if (!input.noteId) return;
  ctx.log.info(
    { note: input.noteId, outcome: r.duplicate ? 'saved before' : 'saved', check: r.check },
    'quick lead: voice note saved',
  );
}

export async function createLead(ctx: AppContext, actor: Actor, input: LeadInput): Promise<LeadSaveResult> {
  const r = await save(ctx, actor.tenantId, actor, input);
  const { id, duplicate } = r;
  logSaved(ctx, input, r);
  const lead = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [seen] = await tx
      .select({ id: t.leads.id })
      .from(t.leads)
      .where(and(eq(t.leads.id, id), visibleTo(actor)));
    const dto = await loadDto(tx, id);
    // Somebody else's lead: what was written about it is not for whoever knows the number
    return seen ? dto : { ...dto, note: null };
  });
  return { lead, duplicate };
}

/** A voice note this person recorded, or, through the link, one the link recorded */
const recordedBy = (who: Saver) =>
  who.linkId
    ? and(eq(t.leadVoiceNotes.linkId, who.linkId), isNull(t.leadVoiceNotes.createdBy))
    : who.userId
      ? eq(t.leadVoiceNotes.createdBy, who.userId)
      : sql`false`;

// ---------- The Quick lead link: the quick page without signing in ----------

/**
 * The token is derived from the link's random seed with the server secret, so administrators can copy
 * the same link again while only a hash of it is stored. 43 characters, 256 bits.
 */
const linkToken = (ctx: AppContext, seed: string) =>
  createHmac('sha256', ctx.config.AUTH_SECRET).update(`quick-lead-link:${seed}`).digest('base64url');
const linkHash = (token: string) => createHash('sha256').update(token).digest('hex');
const LINK_TOKEN = /^[\w-]{43}$/;

/** A link that does not work, for whatever reason: only that is said. */
export class LinkNotActive extends AppError {
  constructor(status: 404 | 410 = 404) {
    super(status, 'LINK_NOT_ACTIVE', 'This link is no longer active.');
  }
}

const linkDto = (ctx: AppContext, l: typeof t.quickLeadLinks.$inferSelect): QuickLeadLinkDto => ({
  url: `${ctx.config.APP_BASE_URL.replace(/\/$/, '')}/q/${linkToken(ctx, l.seed)}`,
  createdAt: l.createdAt.toISOString(),
});

const activeLink = (tx: Tx, tenantId: string) =>
  tx
    .select()
    .from(t.quickLeadLinks)
    .where(and(eq(t.quickLeadLinks.tenantId, tenantId), isNull(t.quickLeadLinks.revokedAt)))
    .orderBy(desc(t.quickLeadLinks.createdAt))
    .limit(1);

/** The organization's working Quick lead link, if there is one. */
export async function getQuickLink(ctx: AppContext, actor: Actor): Promise<QuickLeadLinkDto | null> {
  const [link] = await ctx.db.tenant(actor.tenantId, (tx) => activeLink(tx, actor.tenantId));
  return link ? linkDto(ctx, link) : null;
}

/** A new link; the one before, if any, stops working at once (rotate). */
export async function rotateQuickLink(ctx: AppContext, actor: Actor): Promise<QuickLeadLinkDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const l = t.quickLeadLinks;
    const revoked = await tx
      .update(l)
      .set({ revokedAt: new Date() })
      .where(and(eq(l.tenantId, actor.tenantId), isNull(l.revokedAt)))
      .returning({ id: l.id });
    const seed = randomBytes(32).toString('hex');
    const [link] = await tx
      .insert(l)
      .values({
        tenantId: actor.tenantId,
        seed,
        tokenHash: linkHash(linkToken(ctx, seed)),
        createdBy: actor.userId,
      })
      .returning();
    await audit(
      tx,
      actor.tenantId,
      actor.userId,
      revoked.length ? 'lead_link.rotated' : 'lead_link.created',
      'quick_lead_link',
      link!.id,
    );
    return linkDto(ctx, link!);
  });
}

/** Stops the link; leads saved through it stay. */
export async function disableQuickLink(ctx: AppContext, actor: Actor): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const l = t.quickLeadLinks;
    const revoked = await tx
      .update(l)
      .set({ revokedAt: new Date() })
      .where(and(eq(l.tenantId, actor.tenantId), isNull(l.revokedAt)))
      .returning({ id: l.id });
    await audit(
      tx,
      actor.tenantId,
      actor.userId,
      'lead_link.disabled',
      'quick_lead_link',
      revoked[0]?.id ?? null,
      {
        links: revoked.length,
      },
    );
  });
}

/** The one lookup by link token, on every request made through it. */
export async function openQuickLink(
  ctx: AppContext,
  token: string,
): Promise<{ saver: Saver & { linkId: string }; organization: string }> {
  if (!LINK_TOKEN.test(token)) throw new LinkNotActive();
  const [row] = await ctx.db.system
    .select({ link: t.quickLeadLinks, organization: t.tenants.name })
    .from(t.quickLeadLinks)
    .innerJoin(t.tenants, eq(t.tenants.id, t.quickLeadLinks.tenantId))
    .where(eq(t.quickLeadLinks.tokenHash, linkHash(token)));
  if (!row) throw new LinkNotActive();
  if (row.link.revokedAt) throw new LinkNotActive(410);
  return {
    saver: { tenantId: row.link.tenantId, userId: null, linkId: row.link.id },
    organization: row.organization,
  };
}

// ---------- A device that opened the link: /leads/new without signing in ----------

/**
 * The device cookie names the link, not the token: `v1.<link id>.<expires, unix seconds>.<signature>`,
 * signed with the server secret. It is httpOnly, so the page's scripts never see it. The link is looked
 * up on every request, so rotating or disabling it makes every remembered device stop at once.
 */
const DEVICE_VALUE = /^v1\.([0-9a-f-]{36})\.(\d{1,12})\.([\w-]{43})$/;
const deviceSignature = (ctx: AppContext, linkId: string, expires: number) =>
  createHmac('sha256', ctx.config.AUTH_SECRET)
    .update(`quick-lead-device:${linkId}:${expires}`)
    .digest('base64url');

/** The value of the device cookie for a link, and how long it lasts (seconds). */
export function deviceCookie(ctx: AppContext, linkId: string, now = Date.now()) {
  const maxAge = ctx.config.QUICK_LEAD_DEVICE_DAYS * 86_400;
  const expires = Math.floor(now / 1000) + maxAge;
  return { value: `v1.${linkId}.${expires}.${deviceSignature(ctx, linkId, expires)}`, maxAge };
}

/** The link a device cookie names, when the signature is right and it has not expired; no lookup. */
export function deviceLinkId(ctx: AppContext, value: string | undefined, now = Date.now()): string | null {
  const m = value ? DEVICE_VALUE.exec(value) : null;
  if (!m) return null;
  const [, linkId, expires, signature] = m as unknown as [string, string, string, string];
  const expected = Buffer.from(deviceSignature(ctx, linkId, Number(expires)));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(expires) * 1000 > now ? linkId : null;
}

/** The same as openQuickLink, for a remembered device: the link must still be the working one. */
export async function openQuickDevice(
  ctx: AppContext,
  value: string | undefined,
): Promise<{ saver: Saver & { linkId: string }; organization: string }> {
  const linkId = deviceLinkId(ctx, value);
  if (!linkId) throw new LinkNotActive();
  const [row] = await ctx.db.system
    .select({ link: t.quickLeadLinks, organization: t.tenants.name })
    .from(t.quickLeadLinks)
    .innerJoin(t.tenants, eq(t.tenants.id, t.quickLeadLinks.tenantId))
    .where(eq(t.quickLeadLinks.id, linkId));
  if (!row) throw new LinkNotActive();
  if (row.link.revokedAt) throw new LinkNotActive(410);
  return {
    saver: { tenantId: row.link.tenantId, userId: null, linkId: row.link.id },
    organization: row.organization,
  };
}

/** A device remembered for the link: in the audit trail, naming the link only. */
export async function deviceRemembered(ctx: AppContext, saver: Saver & { linkId: string }) {
  await ctx.db.tenant(saver.tenantId, (tx) =>
    audit(tx, saver.tenantId, null, 'quick_link.device_remembered', 'quick_lead_link', saver.linkId),
  );
}

/** Voice through the link is bounded per day, so a shared link cannot run up the speech-to-text bill. */
async function withinDailyVoiceLimit(ctx: AppContext, tenantId: string, linkId: string) {
  const a = t.auditLogs;
  const [used] = await ctx.db.tenant(tenantId, (tx) =>
    tx
      .select({ n: count() })
      .from(a)
      .where(
        and(
          eq(a.tenantId, tenantId),
          eq(a.action, 'lead.voice_recorded'),
          eq(a.resourceType, 'quick_lead_link'),
          eq(a.resourceId, linkId),
          gte(a.createdAt, new Date(Date.now() - DAY)),
        ),
      ),
  );
  if ((used?.n ?? 0) >= ctx.config.QUICK_LEAD_DAILY_VOICE_LIMIT) {
    throw new AppError(429, 'VOICE_LIMIT', 'Voice is not available right now, please type.');
  }
}

export interface LeadFilter {
  status?: LeadStatus;
  search?: string;
  event?: string;
}

function filtered(actor: Actor, f: LeadFilter) {
  const term = f.search?.trim() && `%${f.search.trim().replace(/[\\%_]/g, '\\$&')}%`;
  // A number is found by its digits however it was written: "98765 43210", "+91-98765-43210".
  const digits = asciiDigits(f.search ?? '').replace(/\D/g, '');
  const number = digits.length >= 3 ? `%${digits}%` : null;
  return and(
    visibleTo(actor),
    f.status ? eq(t.leads.status, f.status) : undefined,
    f.event ? eq(t.leads.event, f.event) : undefined,
    term
      ? or(
          ilike(t.leads.name, term),
          ilike(t.leads.event, term),
          ilike(t.leads.note, term),
          number ? sql`regexp_replace(${t.leads.phone}, '[^0-9]', '', 'g') like ${number}` : undefined,
          number ? sql`regexp_replace(${t.leads.phoneAsHeard}, '[^0-9]', '', 'g') like ${number}` : undefined,
        )
      : undefined,
  );
}

export async function listLeads(ctx: AppContext, actor: Actor, f: LeadFilter, max = 500): Promise<LeadDto[]> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const rows = await withNames(tx).where(filtered(actor, f)).orderBy(desc(t.leads.createdAt)).limit(max);
    return rows.map(toDto);
  });
}

export async function leadsSummary(ctx: AppContext, actor: Actor): Promise<LeadsSummaryDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const byStatus = await tx
      .select({ status: t.leads.status, n: count() })
      .from(t.leads)
      .where(visibleTo(actor))
      .groupBy(t.leads.status);
    const counts = { new: 0, contacted: 0, interviewed: 0, all: 0 } as LeadsSummaryDto['counts'];
    for (const r of byStatus) {
      if (LEAD_STATUSES.includes(r.status)) counts[r.status] = r.n;
      counts.all += r.n;
    }
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const [today] = await tx
      .select({ n: count() })
      .from(t.leads)
      .where(and(visibleTo(actor), gte(t.leads.createdAt, midnight)));
    const events = await tx
      .select({ event: t.leads.event, last: sql<string>`max(${t.leads.createdAt})` })
      .from(t.leads)
      .where(and(visibleTo(actor), isNotNull(t.leads.event)))
      .groupBy(t.leads.event)
      .orderBy(desc(sql`max(${t.leads.createdAt})`))
      .limit(50);
    return { counts, today: today?.n ?? 0, events: events.map((e) => e.event!) };
  });
}

export interface LeadChange {
  name?: string;
  phone?: string;
}

const numberTaken = () => new AppError(409, 'PHONE_TAKEN', 'This number is already saved with another lead.');

/**
 * Corrects the name or the number of a lead somebody may change (`find` locks it, or throws). A number
 * written by a person is a complete mobile number, and takes the mark to check it away. When another lead
 * has it: 'refuse', or 'mark' to keep it as written, marked, without saying so.
 */
export async function editLead(
  ctx: AppContext,
  who: Saver,
  find: (tx: Tx) => Promise<Lead>,
  change: LeadChange,
  taken: 'refuse' | 'mark',
): Promise<string> {
  const number = change.phone === undefined ? null : recognizeMobile(change.phone);
  if (number && (!number.phone || number.check)) {
    throw badRequest('Enter a 10-digit mobile number', 'PHONE_INVALID');
  }
  const name =
    change.name === undefined
      ? undefined
      : await nameInLatin(ctx, who.tenantId, change.name.slice(0, LEAD_LIMITS.name * 2));
  const edit = () =>
    ctx.db.tenant(who.tenantId, async (tx) => {
      const lead = await find(tx);
      const set: Partial<typeof t.leads.$inferInsert> = {};
      if (name !== undefined && name !== lead.name) set.name = name;
      if (number && number.phone !== (lead.phone ?? recognizeMobile(lead.phoneAsHeard).phone)) {
        const [other] = await tx
          .select({ id: t.leads.id })
          .from(t.leads)
          .where(and(eq(t.leads.tenantId, who.tenantId), eq(t.leads.phone, number.phone!)));
        if (other && taken === 'refuse') throw numberTaken();
        set.phone = other ? null : number.phone;
        set.phoneAsHeard = number.heard.slice(0, LEAD_LIMITS.phone);
        set.phoneCheck = !!other;
      }
      if (!Object.keys(set).length) return lead.id;
      await tx.update(t.leads).set(set).where(eq(t.leads.id, lead.id));
      await audit(tx, who.tenantId, who.userId, 'lead.edited', 'lead', lead.id, {
        name: set.name !== undefined,
        number: set.phoneAsHeard !== undefined,
        ...(who.linkId && { viaLink: true }),
      });
      return lead.id;
    });
  try {
    return await edit();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Somebody saved the number at the same moment: now it is seen
    return edit();
  }
}

const isUniqueViolation = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  ((err as { code?: unknown }).code === '23505' || isUniqueViolation((err as { cause?: unknown }).cause));

export async function updateLead(
  ctx: AppContext,
  actor: Actor,
  id: string,
  change: LeadChange & { status?: LeadStatus; note?: string | null },
): Promise<LeadDto> {
  if (change.name !== undefined || change.phone !== undefined) {
    await editLead(ctx, actor, (tx) => visibleLead(tx, actor, id), change, 'refuse');
  }
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const lead = await visibleLead(tx, actor, id);
    if (change.note !== undefined && change.note !== lead.note) {
      await tx.update(t.leads).set({ note: change.note }).where(eq(t.leads.id, id));
      await audit(tx, actor.tenantId, actor.userId, 'lead.edited', 'lead', id, { noteChanged: true });
    }
    if (change.status && lead.status !== change.status) {
      await tx.update(t.leads).set({ status: change.status }).where(eq(t.leads.id, id));
      await audit(tx, actor.tenantId, actor.userId, 'lead.status_changed', 'lead', id, {
        from: lead.status,
        to: change.status,
      });
    }
    return loadDto(tx, id);
  });
}

/** Deletes a lead and its voice note, audio included. */
export const deleteLead = (ctx: AppContext, actor: Actor, id: string): Promise<void> =>
  removeLead(ctx, actor, (tx) => visibleLead(tx, actor, id));

/** The same for a lead somebody may delete: `find` locks it, or throws. */
export async function removeLead(
  ctx: AppContext,
  who: Saver,
  find: (tx: Tx) => Promise<Lead>,
): Promise<void> {
  const key = await ctx.db.tenant(who.tenantId, async (tx) => {
    const lead = await find(tx);
    const { id } = lead;
    await tx.delete(t.leads).where(eq(t.leads.id, id));
    let storageKey: string | null = null;
    if (lead.voiceNoteId) {
      const [note] = await tx
        .delete(t.leadVoiceNotes)
        .where(eq(t.leadVoiceNotes.id, lead.voiceNoteId))
        .returning({ key: t.leadVoiceNotes.storageKey });
      storageKey = note?.key ?? null;
    }
    await audit(tx, who.tenantId, who.userId, 'lead.deleted', 'lead', id, {
      audio: !!storageKey,
      ...(who.linkId && { viaLink: true }),
    });
    return storageKey;
  });
  if (key) await ctx.storage.delete(key);
}

/**
 * Discards a voice note that was never saved with a lead, audio included: the person closed Quick
 * lead or pressed Discard. Only the person who recorded it may; a note kept with a lead stays.
 */
export async function discardVoiceNote(
  ctx: AppContext,
  actor: Saver,
  noteId: string,
  why?: LeadDiscardReason,
): Promise<void> {
  const n = t.leadVoiceNotes;
  const key = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [note] = await tx
      .select({ createdBy: n.createdBy, linkId: n.linkId, key: n.storageKey })
      .from(n)
      .where(and(eq(n.id, noteId), eq(n.tenantId, actor.tenantId)))
      .for('update');
    if (!note) throw notFound('Recording');
    // Through the link: only the link's own notes, and nothing is said about any other
    if (actor.linkId && (note.linkId !== actor.linkId || note.createdBy !== null))
      throw notFound('Recording');
    if (!actor.linkId && note.createdBy !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the person who recorded this voice note can discard it.');
    }
    const [linked] = await tx
      .select({ id: t.leads.id })
      .from(t.leads)
      .where(and(eq(t.leads.tenantId, actor.tenantId), eq(t.leads.voiceNoteId, noteId)))
      .limit(1);
    if (linked) throw conflict('NOTE_SAVED', 'This voice note is saved with a lead.');
    await tx.delete(n).where(eq(n.id, noteId));
    await audit(tx, actor.tenantId, actor.userId, 'lead.voice_discarded', 'lead_voice_note', noteId, {
      audio: !!note.key,
      ...(why && { why }),
      ...(actor.linkId && { viaLink: true }),
    });
    return note.key;
  });
  ctx.log.info({ note: noteId, why: why ?? 'not said' }, 'quick lead: voice note deleted, not saved');
  if (key) await ctx.storage.delete(key);
}

/** The voice note of a lead the person may see; the play is noted in the audit trail. */
export async function readLeadAudio(ctx: AppContext, actor: Actor, id: string) {
  const note = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx
      .select({ key: t.leadVoiceNotes.storageKey, mimeType: t.leadVoiceNotes.mimeType })
      .from(t.leads)
      .innerJoin(t.leadVoiceNotes, eq(t.leadVoiceNotes.id, t.leads.voiceNoteId))
      .where(and(eq(t.leads.id, id), visibleTo(actor)));
    if (!row?.key) throw notFound('Recording');
    await audit(tx, actor.tenantId, actor.userId, 'lead.audio_played', 'lead', id);
    return row;
  });
  return { data: await ctx.storage.get(note.key!), mimeType: note.mimeType };
}

const DAY = 86_400_000;

/**
 * Deletes voice notes whose retention period is over (the lead stays, without audio), and notes
 * never saved as a lead after a day. Run by the worker's retention sweep.
 */
export async function sweepVoiceNotes(ctx: AppContext, now = new Date()): Promise<number> {
  const n = t.leadVoiceNotes;
  const { system } = ctx.db;
  const expired = await system
    .select({ id: n.id, key: n.storageKey })
    .from(n)
    .where(and(lt(n.expiresAt, now), isNotNull(n.storageKey)))
    .limit(500);
  for (const note of expired) {
    await ctx.storage.delete(note.key!);
    await system.update(n).set({ storageKey: null }).where(eq(n.id, note.id));
  }
  const unsaved = await system
    .select({ id: n.id, key: n.storageKey })
    .from(n)
    .where(
      and(
        lt(n.createdAt, new Date(now.getTime() - DAY)),
        sql`not exists (select 1 from leads l where l.voice_note_id = ${n.id})`,
      ),
    )
    .limit(500);
  for (const note of unsaved) {
    if (note.key) await ctx.storage.delete(note.key);
    await system.delete(n).where(eq(n.id, note.id));
  }
  return expired.length + unsaved.length;
}

/**
 * A meeting for interviewing the owner of a lead, titled with their name and number, so the
 * recorder shows who it is for. A lead whose meeting still exists opens that meeting again.
 */
export async function startInterview(
  ctx: AppContext,
  actor: Actor,
  id: string,
): Promise<{ meetingId: string }> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const lead = await visibleLead(tx, actor, id);
    if (lead.meetingSessionId) {
      const [meeting] = await tx
        .select({ id: t.meetingSessions.id })
        .from(t.meetingSessions)
        .where(
          and(
            eq(t.meetingSessions.id, lead.meetingSessionId),
            eq(t.meetingSessions.tenantId, actor.tenantId),
            actor.role === 'OPERATOR' ? eq(t.meetingSessions.createdByUserId, actor.userId) : undefined,
          ),
        );
      if (meeting) return { meetingId: meeting.id };
    }
    const number = lead.phone ? phoneLabel(lead.phone) : lead.phoneAsHeard;
    const title = [lead.name || 'Business owner', number].filter(Boolean).join(' · ').slice(0, 160);
    const [meeting] = await tx
      .insert(t.meetingSessions)
      .values({ tenantId: actor.tenantId, createdByUserId: actor.userId, title })
      .returning({ id: t.meetingSessions.id });
    await tx
      .update(t.leads)
      .set({ status: 'interviewed', meetingSessionId: meeting!.id })
      .where(eq(t.leads.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'meeting.created', 'meeting', meeting!.id, {
      from: 'lead',
    });
    await audit(tx, actor.tenantId, actor.userId, 'lead.interview_started', 'lead', id);
    return { meetingId: meeting!.id };
  });
}

// ---------- CSV ----------

/** A spreadsheet must not run a cell as a formula; "+91…" numbers stay numbers. */
function cell(value: string): string {
  const safe = /^[=@\t\r]/.test(value) || /^[+-](?!\d)/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Free text is never a number: whatever a spreadsheet may take for a formula starts with an apostrophe. */
const textCell = (value: string) => cell(/^[=+\-@＝＋－＠]/.test(value) ? `'${value}` : value);

export async function leadsCsv(ctx: AppContext, actor: Actor, f: LeadFilter): Promise<string> {
  const rows = await listLeads(ctx, actor, f, 10_000);
  const header = [
    'Name',
    'Mobile',
    'Mobile as typed',
    'Check number',
    'Event',
    'Source',
    'Status',
    'Saved by',
    'Saved at',
    'Note',
  ];
  const lines = rows.map((l) => {
    const cells = [
      l.name,
      l.phone ?? '',
      l.phoneAsHeard,
      l.phoneCheck ? 'yes' : 'no',
      l.event ?? '',
      l.source,
      l.status,
      l.createdBy ?? '',
      l.createdAt,
    ].map(cell);
    return [...cells, textCell(l.note ?? '')].join(',');
  });
  await ctx.db.tenant(actor.tenantId, (tx) =>
    audit(tx, actor.tenantId, actor.userId, 'lead.exported', 'lead', null, { rows: rows.length }),
  );
  // The byte order mark makes spreadsheet programs read Gujarati and Hindi names correctly.
  return `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n`;
}

// ---------- Voice ----------

/** Said when speech-to-text is missing or fails. `noteId`: the audio was kept and goes with the lead. */
const VOICE_UNAVAILABLE = (noteId?: string) =>
  new AppError(
    503,
    'VOICE_UNAVAILABLE',
    'Voice is not available right now, please type.',
    noteId ? { noteId } : undefined,
  );

/** The longest voice note accepted, in seconds (the page ends one at 22) */
export const VOICE_MAX_SECONDS = 30;

/** Told to speech-to-text instead of the description of a meeting */
const VOICE_ABOUT =
  'One visitor at a busy trade fair says their own name and ten-digit Indian mobile number, in Gujarati, Hindi or English, often mixed. Other people may be talking in the background.';

const NAME_SYSTEM = `You read a short voice note. In it, a person at a crowded trade fair says a name and a mobile number, to be called back: a visitor giving their own, or a team member saying a visitor's. The speech is Gujarati, Hindi, English or a mix, transcribed automatically. Words of other people talking nearby may be mixed in.
Take the name of the person whose details are being given: said with "my name is", "maru naam", "mera naam", "I am", or right before or after the mobile number. Ignore people who are only talked about, called or greeted in the chatter around it.
Set several to true only when two or more different people each give their own name or number in the note; then return the name that belongs to the first mobile number. Otherwise set it to false.
Return the person's name in English letters, spelled the way it is commonly written in India (for example "Ramesh Patel"), in Title Case.
Only a person's name: never a business name ("company name is Shiv Industries" gives none), a place or a number. A note that only describes a business, or is ordinary talk, has no name to return. Never guess. If no person's name is said, return null.`;
const nameAnswer = z.object({ name: z.string().nullable(), several: z.boolean().optional() });

/** Words around a name that are not part of it */
const NOT_NAME =
  /^(che|chhe|chu|chhu|hai|hu|hun|main|mai|and|ane|aur|number|mobile|phone|no|is|my|maru|maro|mera|mere|naam|nam|name|mane|mujhe|kehte|kahte|bolte|call|me|this|i|am|ji|sir|ok|okay|hello|namaste|haan)$/i;

/** A name with one of these words is a business, not a person */
const BUSINESS =
  /\b(?:industr(?:y|ies)|enterprises?|traders|trading|company|corporation|pvt|ltd|limited|llp|engineering|textiles?|jewellers|electronics|agency|agencies|stores?|mart|solutions|technologies|infotech)\b/i;

/**
 * The name when the model cannot be asked: after "my name is", "maru naam", "mera naam", "naam",
 * "I am"; or the one to three words said before the number ("Ramesh Patel 98765 43210").
 */
export function nameByPattern(latin: string): string | null {
  const text = latin
    .replace(/[^\p{L}\p{M}\d\s]/gu, ' ')
    // "Company name is …", "dukan nu naam …": the name of a business
    .replace(
      /\b(?:company|business|firm|shop|factory|store|dukan|dukaan)\s*(?:nu|ka|no|ni|ki|s)?\s+(?:name|naam|nam)\b.*/i,
      ' ',
    );
  const take = (words: string[]) => {
    const kept: string[] = [];
    for (const w of words) {
      if (/\d/.test(w) || NOT_NAME.test(w) || recognizeMobile(w).digits) break;
      kept.push(w);
      if (kept.length === 3) break;
    }
    const name = cleanName(kept.join(' '));
    return name && !BUSINESS.test(name) ? name : null;
  };
  const after = /\b(?:name\s+is|naam|nam|name|i\s+am|hu|main)\s+(.*)$/i.exec(text);
  if (after) {
    const found = take(after[1]!.trim().split(/\s+/));
    if (found) return found;
  }
  const before = text.split(/\s+/).filter(Boolean);
  const first = before.findIndex((w) => /\d/.test(w) || recognizeMobile(w).digits);
  const lead = first < 0 ? before : before.slice(0, first);
  return lead.length >= 1 && lead.length <= 3 && lead.every((w) => !NOT_NAME.test(w)) ? take(lead) : null;
}

/** "98765 4321" for digits heard that are not a complete number */
const grouped = (digits: string) => (digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits);

const AUDIO_FILES: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/wav': 'wav',
};

/** Speech-to-text may repeat its own instructions for a clip without clear words: nobody said that. */
const ABOUT_WORDS = new Set(VOICE_ABOUT.toLowerCase().match(/\p{L}+/gu));
const isEcho = (transcript: string) => {
  const words = transcript.toLowerCase().match(/\p{L}+/gu) ?? [];
  const told = words.filter((w) => ABOUT_WORDS.has(w)).length;
  return words.length >= 8 && !/\d/.test(transcript) && told >= words.length * 0.9;
};

/**
 * A voice note heard as a name and a number, to fill the form for a person to confirm. The audio is
 * kept privately (like meeting recordings) and goes with the lead when it is saved; the lead itself
 * is never saved here. Without speech-to-text, or when it fails, says only that voice is not
 * available, and the audio is kept for the lead the person types.
 */
export async function leadFromVoice(
  ctx: AppContext,
  actor: Saver,
  audio: { data: Buffer; mimeType: string },
): Promise<LeadVoiceResult> {
  if (actor.linkId) await withinDailyVoiceLimit(ctx, actor.tenantId, actor.linkId);
  let seconds: number;
  try {
    seconds = await ctx.audio.duration(audio.data);
  } catch {
    throw badRequest('The voice note could not be read. Please try again.', 'AUDIO_INVALID');
  }
  if (seconds > VOICE_MAX_SECONDS + 2) {
    throw new AppError(413, 'TOO_LONG', `Please keep the voice note under ${VOICE_MAX_SECONDS} seconds.`);
  }
  const noteId = randomUUID();
  const storageKey = `${actor.tenantId}/lead-notes/${noteId}`;
  await ctx.storage.put(storageKey, audio.data, audio.mimeType);
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await tx.insert(t.leadVoiceNotes).values({
      id: noteId,
      tenantId: actor.tenantId,
      createdBy: actor.userId,
      linkId: actor.linkId ?? null,
      storageKey,
      mimeType: audio.mimeType,
      durationMs: Math.round(seconds * 1000),
      expiresAt: new Date(Date.now() + ctx.config.RECORDING_RETENTION_DAYS * DAY),
    });
    // Through the link, the entry names the link: its notes of the last day are counted from these.
    await audit(
      tx,
      actor.tenantId,
      actor.userId,
      'lead.voice_recorded',
      actor.linkId ? 'quick_lead_link' : 'lead_voice_note',
      actor.linkId ?? noteId,
      { seconds: Math.round(seconds), ...(actor.linkId && { note: noteId }) },
    );
  });

  const about = {
    note: noteId,
    seconds: Math.round(seconds * 10) / 10,
    ...(audio.mimeType.startsWith('audio/wav') && loudness(audio.data)),
  };
  const stt = ctx.providers.stt;
  if (!stt) {
    ctx.log.info({ ...about, outcome: 'no speech-to-text set up' }, 'quick lead: voice note');
    throw VOICE_UNAVAILABLE(noteId);
  }
  const kind = audio.mimeType.split(';')[0]!;
  let transcript: string;
  try {
    const result = await metered(
      ctx,
      stt,
      { tenantId: actor.tenantId, operation: 'transcribe_lead' },
      () =>
        // Once more when it was only busy: the person is standing there
        withRetry(
          () =>
            stt.transcribe({
              data: audio.data,
              mimeType: audio.mimeType,
              filename: `lead.${AUDIO_FILES[kind] ?? 'webm'}`,
              about: VOICE_ABOUT,
            }),
          2,
        ),
      () => ({ audioSeconds: seconds }),
    );
    transcript = isEcho(result.text) ? '' : result.text.trim();
  } catch (err) {
    ctx.log.warn({ err }, 'voice lead could not be transcribed');
    ctx.log.info({ ...about, outcome: 'speech-to-text failed' }, 'quick lead: voice note');
    throw VOICE_UNAVAILABLE(noteId);
  }
  const latin = typed(transcript);
  // Read from what was said, and again from the same in English letters ("નવ" → "nav" is read both ways).
  const said = recognizeMobile(transcript);
  // Ten digits or more that are no mobile number stay as they are: reading again must not shorten them.
  const number = said.phone || said.digits.length >= 10 ? said : recognizeMobile(latin);
  const best = number.phone || number.digits.length >= said.digits.length ? number : said;

  let name: string | null = null;
  let asked = false;
  const several: ('name' | 'number')[] = best.phone && best.check ? ['number'] : [];
  const text = ctx.providers.text;
  if (text && transcript) {
    const answer = await within(
      12_000,
      metered(
        ctx,
        text,
        { tenantId: actor.tenantId, operation: 'lead_name' },
        () =>
          text.generate({
            task: 'lead_name',
            system: NAME_SYSTEM,
            user: `<voice_note>\n${transcript.slice(0, 2000)}\n</voice_note>`,
            schema: nameAnswer,
          }),
        (r) => ({ usage: r.usage }),
      ),
    );
    asked = !!answer;
    const given = answer?.output.name?.trim();
    if (given && answer?.output.several) several.push('name');
    if (given) name = (await nameInLatin(ctx, actor.tenantId, given)) || null;
    if (name && hasIndianScript(name)) name = cleanName(typed(name)) || null;
  }
  if (name && BUSINESS.test(name)) name = null;
  // Only when the model could not be asked: when it found no name, a few words are not one
  if (!asked) name = nameByPattern(latin);
  const heard = latin.slice(0, 300);
  await ctx.db.tenant(actor.tenantId, (tx) =>
    tx.update(t.leadVoiceNotes).set({ heardText: heard }).where(eq(t.leadVoiceNotes.id, noteId)),
  );
  ctx.log.info(
    {
      ...about,
      characters: transcript.length,
      digits: best.digits.length,
      name: !!name,
      outcome: !transcript
        ? 'nothing heard'
        : best.phone
          ? name
            ? 'name and number'
            : 'number, waiting for the name'
          : best.digits.length > 1
            ? 'some digits, waiting for the rest'
            : name
              ? 'name, waiting for the number'
              : seconds >= 8
                ? 'talk'
                : 'no name or number',
    },
    'quick lead: voice note',
  );
  return {
    noteId,
    name,
    phone: best.phone,
    number: best.phone ? '' : grouped(best.digits),
    check: best.check,
    heard,
    ...(several.length && { several }),
  };
}
