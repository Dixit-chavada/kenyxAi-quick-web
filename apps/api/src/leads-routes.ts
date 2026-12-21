import {
  cleanNote,
  LEAD_DISCARD_REASONS,
  LEAD_LIMITS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  type QuickLinkInfoDto,
  type Role,
} from '@kenyx/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Actor, AppContext } from './context.ts';
import { AppError } from './errors.ts';
import * as device from './services/device-leads.ts';
import * as leads from './services/leads.ts';

// Quick lead capture for signed-in team members: the voice note, saving, the list and export. The
// one exception is the organization's Quick lead link (/api/quick/:token): the quick page without
// signing in, which can save leads and nothing else.

const uuid = z.uuid();
const idParams = z.object({ id: uuid });
const limit = (max: number, timeWindow = '1 minute') => ({ config: { rateLimit: { max, timeWindow } } });

const filter = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  search: z.string().max(100).optional(),
  event: z
    .string()
    .max(LEAD_LIMITS.event * 2)
    .optional(),
});
/** The quick page shows only the latest */
const page = filter.extend({ limit: z.coerce.number().int().min(1).max(500).optional() });
/** The text of a note, tidied; blank is null */
const noteText = (max: number) =>
  z
    .string()
    .transform(cleanNote)
    .pipe(z.string().max(max, `Please keep the note under ${max} characters.`))
    .transform((s) => s || null)
    .nullable()
    .optional();
/** A correction: what is left out stays as it is */
const leadChange = {
  name: z
    .string()
    .max(LEAD_LIMITS.name * 2)
    .optional(),
  phone: z
    .string()
    .max(LEAD_LIMITS.phone * 2)
    .optional(),
};
const leadBody = z.strictObject({
  name: z
    .string()
    .max(LEAD_LIMITS.name * 2)
    .default(''),
  phone: z
    .string()
    .trim()
    .min(1, 'Please enter the mobile number.')
    .max(LEAD_LIMITS.phone * 2),
  event: z
    .string()
    .max(LEAD_LIMITS.event * 2)
    .nullable()
    .optional(),
  note: noteText(LEAD_LIMITS.note),
  source: z.enum(LEAD_SOURCES).default('typed'),
  noteId: uuid.nullable().optional(),
  /** Saved by itself after a doubtful voice note: marked for somebody to check */
  check: z.boolean().optional(),
});
const voiceQuery = z.object({
  mimeType: z
    .string()
    .max(100)
    .regex(/^audio\/(webm|ogg|mp4|wav)(;\s*codecs="?[\w.,-]+"?)?$/, 'This audio format is not supported'),
});
/** Why a note is thrown away: for the log only, so anything else is ignored */
const discardQuery = z.object({ why: z.enum(LEAD_DISCARD_REASONS).optional().catch(undefined) });
/** The audio of a voice note, checked before anything is kept */
function voiceAudio(body: unknown): Buffer {
  if (!Buffer.isBuffer(body) || body.length < 100) {
    throw new AppError(400, 'BAD_REQUEST', 'Nothing was recorded. Please try again.');
  }
  if (body.length > 3 * 1024 * 1024) {
    throw new AppError(
      413,
      'TOO_LONG',
      `Please keep the voice note under ${leads.VOICE_MAX_SECONDS} seconds.`,
    );
  }
  return body;
}

/**
 * Requests per link in a window, besides the limit per address: a link handed around cannot be used
 * to flood the organization from many addresses. In memory, per server process.
 */
export class PerKey {
  private readonly seen = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  take(key: string, now = Date.now()) {
    const recent = (this.seen.get(key) ?? []).filter((at) => at > now - this.windowMs);
    if (recent.length >= this.max) {
      this.seen.set(key, recent);
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment.');
    }
    recent.push(now);
    this.seen.set(key, recent);
    if (this.seen.size > 10_000) this.seen.clear();
  }
}

export function leadRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  actorOf: (req: FastifyRequest, ...roles: Role[]) => Promise<Actor>,
) {
  // ---------- The team ----------

  app.get('/api/leads', async (req) => {
    const { limit: max, ...f } = page.parse(req.query);
    return leads.listLeads(ctx, await actorOf(req), f, max);
  });
  app.get('/api/leads/summary', async (req) => leads.leadsSummary(ctx, await actorOf(req)));
  app.get('/api/leads/export.csv', limit(20), async (req, reply) => {
    const csv = await leads.leadsCsv(ctx, await actorOf(req), filter.parse(req.query));
    const day = new Date().toISOString().slice(0, 10);
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="leads-${day}.csv"`)
      .header('cache-control', 'private, no-store')
      .send(csv);
  });
  app.post('/api/leads', limit(120), async (req, reply) => {
    const body = leadBody.parse(req.body);
    const result = await leads.createLead(ctx, await actorOf(req), body);
    return reply.status(result.duplicate ? 200 : 201).send(result);
  });
  // A few seconds of speech, read as a name and number; the page saves them with POST /api/leads. Per
  // address: several phones of the team share the Wi-Fi of an expo.
  app.post('/api/leads/voice', limit(60), async (req) => {
    const actor = await actorOf(req);
    const { mimeType } = voiceQuery.parse(req.query);
    return leads.leadFromVoice(ctx, actor, { data: voiceAudio(req.body), mimeType });
  });
  // A voice note left unsaved (Quick lead closed or Discard): removed at once, audio included.
  app.delete('/api/leads/voice/:noteId', limit(120), async (req) => {
    const { noteId } = z.object({ noteId: uuid }).parse(req.params);
    await leads.discardVoiceNote(ctx, await actorOf(req), noteId, discardQuery.parse(req.query).why);
    return { ok: true };
  });
  // The voice note of a lead: the same access as the lead, never cached.
  app.get('/api/leads/:id/audio', async (req, reply) => {
    const audio = await leads.readLeadAudio(ctx, await actorOf(req), idParams.parse(req.params).id);
    return reply
      .type(audio.mimeType.split(';')[0]!)
      .header('cache-control', 'private, no-store')
      .send(audio.data);
  });
  app.patch('/api/leads/:id', async (req) => {
    const body = z
      .strictObject({
        status: z.enum(LEAD_STATUSES).optional(),
        ...leadChange,
        // As long as notes added one under the other may get
        note: noteText(LEAD_LIMITS.noteTotal),
      })
      .parse(req.body);
    return leads.updateLead(ctx, await actorOf(req), idParams.parse(req.params).id, body);
  });
  app.delete('/api/leads/:id', async (req) => {
    await leads.deleteLead(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/api/leads/:id/interview', limit(30), async (req) =>
    leads.startInterview(ctx, await actorOf(req), idParams.parse(req.params).id),
  );

  // ---------- The Quick lead link, for administrators ----------

  // Wrapped: a bare null is not an answer the web client accepts.
  app.get('/api/leads/quick-link', async (req) => ({
    link: await leads.getQuickLink(ctx, await actorOf(req, 'ADMIN')),
  }));
  // Creates the link, or replaces it with a new one (the old one stops working at once).
  app.post('/api/leads/quick-link', limit(20), async (req) =>
    leads.rotateQuickLink(ctx, await actorOf(req, 'ADMIN')),
  );
  app.delete('/api/leads/quick-link', limit(20), async (req) => {
    await leads.disableQuickLink(ctx, await actorOf(req, 'ADMIN'));
    return { ok: true };
  });

  // ---------- Through the link, without signing in ----------
  // The token is checked on every request. Limits per address (the route) and per link (below). The
  // answers never contain a lead of the organization, only its name. The CSRF rule of the API holds:
  // the page is the application's own, served from its origin. The leads a device saved itself are shown
  // to it, and to nobody else with the same link: each needs the key its save was answered with.
  //
  // A device that opened the link once is remembered (an httpOnly cookie naming the link, signed), and
  // can then use /leads/new without signing in: /api/quick/device/… are the same routes with the cookie
  // instead of the token, the same limits counted together (per address and per link), until the link
  // is rotated or disabled.

  const token = z.object({ token: z.string().max(100) });
  const perLinkSaves = new PerKey(120, 60_000);
  const perLinkVoice = new PerKey(90, 60_000);
  // Per address, for the token and the device routes together (each route also has its own limit). An
  // expo has one Wi-Fi, so one address for every phone: eight phones that each hear four people a
  // minute are 32 voice notes, and a useless one goes with most of them. One page sends at most 12.
  const perAddress = {
    info: new PerKey(60, 60_000),
    voice: new PerKey(60, 60_000),
    saves: new PerKey(60, 60_000),
    discard: new PerKey(60, 60_000),
    own: new PerKey(120, 60_000),
  };
  const perLinkOwn = new PerKey(300, 60_000);
  const noStore = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' };
  const deviceCookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: ctx.config.APP_ENV === 'production',
  };
  const forget = (reply: FastifyReply) => reply.clearCookie(DEVICE_COOKIE, deviceCookie);
  type Opened = Awaited<ReturnType<typeof leads.openQuickLink>>;
  type Opener = (req: FastifyRequest, reply: FastifyReply) => Promise<Opened>;

  const byToken: Opener = async (req) => leads.openQuickLink(ctx, token.parse(req.params).token);
  const byDevice: Opener = async (req, reply) => {
    const value = req.cookies[DEVICE_COOKIE];
    if (!value) throw new AppError(401, 'DEVICE_NOT_REMEMBERED', 'Please sign in.');
    try {
      return await leads.openQuickDevice(ctx, value);
    } catch (err) {
      // Rotated, disabled, expired or not ours: the cookie is of no more use
      if (err instanceof leads.LinkNotActive) forget(reply);
      throw err;
    }
  };

  const quickRoutes = (
    base: string,
    open: Opener,
    onInfo?: (req: FastifyRequest, reply: FastifyReply, o: Opened) => Promise<void>,
  ) => {
    app.get(base, limit(60), async (req, reply): Promise<QuickLinkInfoDto> => {
      perAddress.info.take(req.ip);
      const opened = await open(req, reply);
      await onInfo?.(req, reply, opened);
      reply.headers(noStore);
      return { organization: opened.organization, voice: !!ctx.providers.stt };
    });
    app.post(`${base}/voice`, limit(60), async (req, reply) => {
      perAddress.voice.take(req.ip);
      const { saver } = await open(req, reply);
      perLinkVoice.take(saver.linkId);
      const { mimeType } = voiceQuery.parse(req.query);
      reply.headers(noStore);
      return leads.leadFromVoice(ctx, saver, { data: voiceAudio(req.body), mimeType });
    });
    app.post(`${base}/leads`, limit(60), async (req, reply) => {
      perAddress.saves.take(req.ip);
      const { saver } = await open(req, reply);
      perLinkSaves.take(saver.linkId);
      // `website` is a field no person sees: whatever fills it is not a person, and nothing is saved.
      const { website, ...body } = leadBody
        .extend({ website: z.string().max(200).optional() })
        .parse(req.body);
      reply.headers(noStore).status(201);
      return website ? device.notSaved(ctx, saver, body) : device.saveViaLink(ctx, saver, body);
    });
    // The leads this device saved, by their keys: in the body, so they are in no log
    const key = z.string().min(1).max(2000);
    const own = async (req: FastifyRequest, reply: FastifyReply) => {
      perAddress.own.take(req.ip);
      const { saver } = await open(req, reply);
      perLinkOwn.take(saver.linkId);
      reply.headers(noStore);
      return saver;
    };
    app.post(`${base}/saved`, limit(120), async (req, reply) => {
      const saver = await own(req, reply);
      const { keys } = z.strictObject({ keys: z.array(key).max(50) }).parse(req.body);
      return { leads: await device.listDeviceLeads(ctx, saver, keys) };
    });
    app.patch(`${base}/saved`, limit(60), async (req, reply) => {
      const saver = await own(req, reply);
      const { key: k, ...change } = z.strictObject({ key, ...leadChange }).parse(req.body);
      return device.editDeviceLead(ctx, saver, k, change);
    });
    app.post(`${base}/saved/delete`, limit(60), async (req, reply) => {
      const saver = await own(req, reply);
      await device.deleteDeviceLead(ctx, saver, z.strictObject({ key }).parse(req.body).key);
      return { ok: true };
    });
    app.delete(`${base}/voice/:noteId`, limit(60), async (req, reply) => {
      perAddress.discard.take(req.ip);
      const { saver } = await open(req, reply);
      const { noteId } = z.object({ noteId: uuid }).parse(req.params);
      await leads.discardVoiceNote(ctx, saver, noteId, discardQuery.parse(req.query).why);
      reply.headers(noStore);
      return { ok: true };
    });
  };

  // The device routes first: `device` is never a token (43 characters), and static paths win anyway.
  quickRoutes('/api/quick/device', byDevice);
  // Forget this device: only the cookie goes; the link keeps working elsewhere.
  app.delete('/api/quick/device', limit(30), async (_req, reply) => {
    forget(reply).headers(noStore);
    return { ok: true };
  });
  // Opening the link remembers the device; never for a link that does not work (that throws first).
  quickRoutes('/api/quick/:token', byToken, async (req, reply, { saver }) => {
    const already = leads.deviceLinkId(ctx, req.cookies[DEVICE_COOKIE]) === saver.linkId;
    const { value, maxAge } = leads.deviceCookie(ctx, saver.linkId);
    reply.setCookie(DEVICE_COOKIE, value, { ...deviceCookie, maxAge });
    if (!already) await leads.deviceRemembered(ctx, saver);
  });
}

/** The cookie of a device that opened the Quick lead link */
export const DEVICE_COOKIE = 'kenyx_ql';
