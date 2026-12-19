import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { cleanName, LEAD_LIMITS, recognizeMobile, type DeviceLeadDto } from '@kenyx/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, badRequest, notFound } from '../errors.ts';
import { editLead, logSaved, nameInLatin, removeLead, save, type LeadInput, type Saver } from './leads.ts';

// The leads a device saved through the Quick lead link, shown on that device without signing in. The
// answer to a save carries a key to that one lead, which only that device has: it is sealed (AES-GCM,
// from AUTH_SECRET), names the link, and works only while the link does. Nothing is stored for it.
//
// A number somebody saved before must stay a secret, and that lead must stay out of reach. Such a save
// gets a key that looks the same but opens no lead: it only remembers what this device sent. Changing
// or deleting it touches nothing that is stored.

type LinkSaver = Saver & { linkId: string };

const sealed = z.object({
  /** The link */
  l: z.string(),
  /** The row on the device, the same in every answer */
  r: z.string(),
  /** The lead; a made-up one when `g` */
  i: z.string(),
  /** Opens no lead: only what this device sent */
  g: z.boolean(),
  n: z.string(),
  p: z.string(),
  /** Marked for a check when it was sent */
  c: z.boolean(),
  /** When it was given, in seconds */
  t: z.number(),
});
type Sealed = z.infer<typeof sealed>;

const secret = (ctx: AppContext) =>
  createHmac('sha256', ctx.config.AUTH_SECRET).update('quick-lead-device-lead').digest();

function seal(ctx: AppContext, s: Omit<Sealed, 't'>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret(ctx), iv);
  // Always as long, whatever is in it
  const text = JSON.stringify({ ...s, g: s.g, t: Math.floor(Date.now() / 1000) }).padEnd(520);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** What a key of this link holds; null for any other, a changed or an old one */
function unseal(ctx: AppContext, saver: LinkSaver, key: string): Sealed | null {
  try {
    const raw = Buffer.from(key, 'base64url');
    const open = createDecipheriv('aes-256-gcm', secret(ctx), raw.subarray(0, 12), { authTagLength: 16 });
    open.setAuthTag(raw.subarray(12, 28));
    const s = sealed.parse(
      JSON.parse(Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString()),
    );
    const oldest = Date.now() / 1000 - ctx.config.QUICK_LEAD_DEVICE_DAYS * 86_400;
    return s.l === saver.linkId && s.t > oldest ? s : null;
  } catch {
    return null;
  }
}

/** A lead as this device is shown it: what it sent, never that somebody else has the number too */
function shown(ctx: AppContext, s: Omit<Sealed, 't'>): DeviceLeadDto {
  const { n: name, p: heard, c: check } = s;
  const number = recognizeMobile(heard);
  return {
    key: seal(ctx, s),
    id: s.r,
    name,
    phone: number.phone,
    phoneAsHeard: number.heard.slice(0, LEAD_LIMITS.phone),
    phoneCheck: check || number.check,
  };
}

const ghost = (ctx: AppContext, s: Pick<Sealed, 'l' | 'r' | 'n' | 'p' | 'c'>) =>
  shown(ctx, { ...s, i: randomUUID(), g: true });

type Lead = typeof t.leads.$inferSelect;
const real = (ctx: AppContext, saver: LinkSaver, r: string, l: Lead): DeviceLeadDto => {
  // As it was sent, like a number somebody else has. Marked only because of that: not said
  const taken = !l.phone && !recognizeMobile(l.phoneAsHeard).check;
  return shown(ctx, {
    l: saver.linkId,
    r,
    i: l.id,
    g: false,
    n: l.name,
    p: l.phoneAsHeard,
    c: l.phoneCheck && !taken,
  });
};

const own = (saver: LinkSaver) => and(eq(t.leads.tenantId, saver.tenantId), eq(t.leads.viaLink, true));

/**
 * Saves a lead through the link. The answer is only what was sent, tidied, with the key to it: never a
 * lead saved before, not even whether the number was known.
 */
export async function saveViaLink(
  ctx: AppContext,
  saver: LinkSaver,
  input: LeadInput,
  r: string = randomUUID(),
): Promise<DeviceLeadDto> {
  const done = await save(ctx, saver.tenantId, saver, input);
  const { id, duplicate, name, number, check, phone } = done;
  logSaved(ctx, input, done);
  const heard = phone && phone !== number.phone ? phone : number.heard;
  const sent = { l: saver.linkId, r, n: name, p: heard.slice(0, LEAD_LIMITS.phone), c: check };
  return duplicate ? ghost(ctx, sent) : shown(ctx, { ...sent, i: id, g: false });
}

/** An answer for whoever filled the hidden field: nothing is saved, and nothing says so */
export const notSaved = (ctx: AppContext, saver: LinkSaver, input: LeadInput): DeviceLeadDto =>
  ghost(ctx, {
    l: saver.linkId,
    r: randomUUID(),
    n: cleanName(input.name),
    p: input.phone.slice(0, LEAD_LIMITS.phone),
    c: false,
  });

/** The leads these keys open, in their order; one row for a lead, also when it was sent twice. */
export async function listDeviceLeads(
  ctx: AppContext,
  saver: LinkSaver,
  keys: string[],
): Promise<DeviceLeadDto[]> {
  const asked = keys.flatMap((k) => unseal(ctx, saver, k) ?? []);
  const ids = asked.filter((s) => !s.g).map((s) => s.i);
  const found = ids.length
    ? await ctx.db.tenant(saver.tenantId, (tx) =>
        tx
          .select()
          .from(t.leads)
          .where(and(own(saver), inArray(t.leads.id, ids))),
      )
    : [];
  const rows: { dto: DeviceLeadDto; lead: string; ghost: boolean }[] = [];
  for (const s of asked) {
    const lead = found.find((l) => l.id === s.i);
    // Deleted by the team
    if (!s.g && !lead) continue;
    const row = { dto: lead ? real(ctx, saver, s.r, lead) : ghost(ctx, s), lead: s.i, ghost: s.g };
    const digits = (d: DeviceLeadDto) => d.phone ?? d.phoneAsHeard.replace(/\D/g, '');
    const same = rows.findIndex(
      (r) =>
        r.lead === row.lead ||
        // Two leads may have the same incomplete number
        ((!!row.dto.phone || r.ghost || row.ghost) && digits(r.dto) === digits(row.dto)),
    );
    if (same < 0) rows.push(row);
    // Said twice here: the one that opens the lead stays
    else if (rows[same]!.ghost && !row.ghost) rows[same] = row;
  }
  return rows.map((r) => r.dto);
}

async function ownLead(tx: Tx, saver: LinkSaver, id: string): Promise<Lead> {
  const [lead] = await tx
    .select()
    .from(t.leads)
    .where(and(own(saver), eq(t.leads.id, id)))
    .for('update');
  if (!lead) throw notFound('Lead');
  if (lead.status !== 'new' || lead.meetingSessionId) {
    throw new AppError(409, 'LEAD_IN_WORK', 'Our team is already working on this one.');
  }
  return lead;
}

const opened = (ctx: AppContext, saver: LinkSaver, key: string): Sealed => {
  const s = unseal(ctx, saver, key);
  if (!s) throw notFound('Lead');
  return s;
};

/**
 * Corrects a lead this device saved. Where another lead has the new number already, that is not said and
 * that lead is not touched: this one keeps the number as written, marked for the team to check.
 */
export async function editDeviceLead(
  ctx: AppContext,
  saver: LinkSaver,
  key: string,
  change: { name?: string; phone?: string },
): Promise<DeviceLeadDto> {
  const s = opened(ctx, saver, key);
  if (!s.g) {
    const id = await editLead(ctx, saver, (tx) => ownLead(tx, saver, s.i), change, 'mark');
    const [lead] = await ctx.db.tenant(saver.tenantId, (tx) =>
      tx.select().from(t.leads).where(eq(t.leads.id, id)),
    );
    if (!lead) throw notFound('Lead');
    return real(ctx, saver, s.r, lead);
  }
  const name = change.name === undefined ? s.n : await nameInLatin(ctx, saver.tenantId, change.name);
  const number = change.phone === undefined ? null : recognizeMobile(change.phone);
  if (number && number.check) throw badRequest('Enter a 10-digit mobile number', 'PHONE_INVALID');
  // The number was somebody's already; with another one this is a new lead
  if (number?.phone && number.phone !== recognizeMobile(s.p).phone) {
    return saveViaLink(ctx, saver, { name, phone: change.phone!, source: 'typed' }, s.r);
  }
  return ghost(ctx, { ...s, n: name });
}

/** Deletes a lead this device saved, with its voice note. */
export async function deleteDeviceLead(ctx: AppContext, saver: LinkSaver, key: string): Promise<void> {
  const s = opened(ctx, saver, key);
  if (!s.g) await removeLead(ctx, saver, (tx) => ownLead(tx, saver, s.i));
}
