import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  normalizePhone,
  type WhatsAppMessageDto,
  type WhatsAppSettingsDto,
  type WhatsAppStatus,
} from '@kenyx/shared';
import { and, desc, eq } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, badRequest, notFound } from '../errors.ts';
import {
  codeFor,
  maskPhone,
  WHATSAPP_ERRORS,
  WhatsAppError,
  whatsAppFor,
  webhooksEnabled,
  type WhatsAppErrorCode,
} from '../providers/whatsapp.ts';
import { loadBusiness } from './businesses.ts';
import { shareWebsite } from './websites.ts';

type Row = typeof t.whatsappMessages.$inferSelect;

const dto = (r: Row): WhatsAppMessageDto => {
  const ours = r.errorCode?.split(':')[0] as WhatsAppErrorCode | undefined;
  return {
    id: r.id,
    websiteId: r.websiteId,
    businessId: r.businessId,
    to: r.toNumber,
    status: r.status,
    errorCode: ours ?? null,
    errorMessage: ours ? (WHATSAPP_ERRORS[ours] ?? WHATSAPP_ERRORS.WHATSAPP_FAILED) : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
};

function sender(ctx: AppContext) {
  const wa = whatsAppFor(ctx.config);
  if (!wa) {
    throw new AppError(
      503,
      'WHATSAPP_NOT_CONFIGURED',
      'Sending from the WhatsApp Business number is not set up on the server.',
    );
  }
  return wa;
}

function recipient(ctx: AppContext, to: string): string {
  const phone = normalizePhone(to.trim(), ctx.config.DEFAULT_PHONE_REGION);
  if (!phone) throw badRequest('Enter a valid mobile number, for example 98250 12345.', 'INVALID_PHONE');
  return phone;
}

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || 'there';

/**
 * Sends the template from the organization's number and records the attempt, with the template's
 * name in the audit log. A failure is stored and turned into an AppError with our code and a calm
 * message. `software` sends the template for a website with demo software (four values).
 */
async function deliver(
  ctx: AppContext,
  actor: Actor,
  row: { websiteId: string | null; businessId: string | null; to: string },
  values: string[],
  software = false,
): Promise<WhatsAppMessageDto> {
  const wa = sender(ctx);
  const template = wa.templateFor(software);
  const m = t.whatsappMessages;
  const [created] = await ctx.db.tenant(actor.tenantId, (tx) =>
    tx
      .insert(m)
      .values({
        tenantId: actor.tenantId,
        websiteId: row.websiteId,
        businessId: row.businessId,
        toNumber: row.to,
        createdBy: actor.userId,
      })
      .returning(),
  );
  try {
    const { wamid } = await wa.sendTemplate(row.to, values, template);
    return ctx.db.tenant(actor.tenantId, async (tx) => {
      const [sent] = await tx
        .update(m)
        .set({ wamid, status: 'sent' })
        .where(eq(m.id, created!.id))
        .returning();
      await audit(tx, actor.tenantId, actor.userId, 'website.whatsapp_sent', 'whatsapp_message', sent!.id, {
        website: row.websiteId,
        template,
      });
      return dto(sent!);
    });
  } catch (err) {
    const e = err instanceof WhatsAppError ? err : new WhatsAppError('WHATSAPP_FAILED', null);
    // Only a masked number in logs; never the token, which the provider never puts in errors.
    ctx.log.warn({ to: maskPhone(row.to), code: e.code, metaCode: e.metaCode }, 'whatsapp send failed');
    await ctx.db.tenant(actor.tenantId, async (tx) => {
      await tx
        .update(m)
        .set({ status: 'failed', errorCode: e.metaCode === null ? e.code : `${e.code}:${e.metaCode}` })
        .where(eq(m.id, created!.id));
      await audit(
        tx,
        actor.tenantId,
        actor.userId,
        'website.whatsapp_failed',
        'whatsapp_message',
        created!.id,
        {
          website: row.websiteId,
          code: e.code,
          template,
        },
      );
    });
    throw new AppError(e.status, e.code, e.message, { messageId: created!.id });
  }
}

export interface WebsiteSend extends WhatsAppMessageDto {
  url: string;
  kind: 'published' | 'share';
}

/**
 * The website link to the owner from the organization's number: [owner name, business name, link].
 * When the version the link shows has demo software, the second template is sent instead, with the
 * demo link under the same link as the fourth value, so both stop working together.
 */
export async function sendWebsite(
  ctx: AppContext,
  actor: Actor,
  websiteId: string,
  body: { to: string; ownerName?: string | null },
): Promise<WebsiteSend> {
  sender(ctx);
  const to = recipient(ctx, body.to);
  // Checks that the caller may see the website, and makes or reuses the link.
  const link = await shareWebsite(ctx, actor, websiteId);
  const info = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx
      .select({ businessId: t.businesses.id, name: t.businesses.name, owner: t.businessOwners.fullName })
      .from(t.websites)
      .innerJoin(t.businesses, eq(t.businesses.id, t.websites.businessId))
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .where(eq(t.websites.id, websiteId));
    if (!row) throw notFound('Website');
    return row;
  });
  const values = [firstName(body.ownerName ?? info.owner), info.name ?? 'your business', link.url];
  const sent = link.demoUrl
    ? await deliver(
        ctx,
        actor,
        { websiteId, businessId: info.businessId, to },
        [...values, link.demoUrl],
        true,
      )
    : await deliver(ctx, actor, { websiteId, businessId: info.businessId, to }, values);
  return { ...sent, url: link.url, kind: link.kind };
}

/** A test from the settings, to see that the sender and the template work. */
export async function sendTest(ctx: AppContext, actor: Actor, to: string): Promise<WhatsAppMessageDto> {
  sender(ctx);
  const phone = recipient(ctx, to);
  const names = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx
      .select({ user: t.users.name, org: t.tenants.name })
      .from(t.users)
      .innerJoin(t.tenants, eq(t.tenants.id, t.users.tenantId))
      .where(eq(t.users.id, actor.userId));
    return row;
  });
  return deliver(ctx, actor, { websiteId: null, businessId: null, to: phone }, [
    firstName(names?.user),
    names?.org ?? 'KenyxAI',
    ctx.config.APP_BASE_URL,
  ]);
}

export async function messageDetail(ctx: AppContext, actor: Actor, id: string): Promise<WhatsAppMessageDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx.select().from(t.whatsappMessages).where(eq(t.whatsappMessages.id, id));
    if (!row) throw notFound('Message');
    if (row.businessId) await loadBusiness(tx, actor, row.businessId);
    else if (row.createdBy !== actor.userId && actor.role !== 'ADMIN') throw notFound('Message');
    return dto(row);
  });
}

/** The latest sends for one business, newest first. */
export async function businessMessages(
  ctx: AppContext,
  actor: Actor,
  businessId: string,
): Promise<WhatsAppMessageDto[]> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadBusiness(tx, actor, businessId);
    const m = t.whatsappMessages;
    const rows = await tx
      .select()
      .from(m)
      .where(and(eq(m.tenantId, actor.tenantId), eq(m.businessId, businessId)))
      .orderBy(desc(m.createdAt))
      .limit(10);
    return rows.map(dto);
  });
}

// ---------- Status webhook ----------

/** Meta signs each delivery with the app secret: X-Hub-Signature-256: sha256=<HMAC of the raw body>. */
export function validSignature(secret: string, raw: Buffer, header: string | undefined): boolean {
  const given = /^sha256=([0-9a-f]{64})$/i.exec(header ?? '')?.[1];
  if (!given) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(given, 'hex'));
}

const RANK: Record<WhatsAppStatus, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

interface StatusPayload {
  entry?: {
    changes?: {
      field?: string;
      value?: { statuses?: { id?: string; status?: string; errors?: { code?: number }[] }[] };
    }[];
  }[];
}

/**
 * Applies delivery receipts. Webhooks may repeat or arrive out of order, so a status only moves
 * forward (failed always wins). Returns how many messages changed.
 */
export async function applyStatuses(ctx: AppContext, payload: StatusPayload): Promise<number> {
  let changed = 0;
  const m = t.whatsappMessages;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      for (const s of change.value?.statuses ?? []) {
        const status = s.status as WhatsAppStatus;
        if (!s.id || !(status in RANK) || status === 'queued') continue;
        // Found by WhatsApp's id, whatever the organization: the id itself is the proof.
        const [row] = await ctx.db.system.select().from(m).where(eq(m.wamid, s.id));
        if (!row || row.status === 'failed' || RANK[status] <= RANK[row.status]) continue;
        const metaCode = s.errors?.[0]?.code ?? null;
        await ctx.db.system
          .update(m)
          .set({
            status,
            ...(status === 'failed' && {
              errorCode: metaCode === null ? 'WHATSAPP_FAILED' : `${codeFor(metaCode)}:${metaCode}`,
            }),
          })
          .where(eq(m.id, row.id));
        changed++;
      }
    }
  }
  return changed;
}

/** Whether the WhatsApp Business sender is set up, and its number. Never any secret. */
export async function whatsAppSettings(ctx: AppContext): Promise<WhatsAppSettingsDto> {
  const wa = whatsAppFor(ctx.config);
  return {
    configured: !!wa,
    senderDisplay: wa ? await wa.senderDisplay() : null,
    webhooks: !!wa && webhooksEnabled(ctx.config),
  };
}
