import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import {
  ASSET_KEY,
  businessDataSchema,
  ROLES,
  type FeaturesDto,
  type TypedMeetingResponse,
  type Role,
  type UserDto,
} from '@kenyx/shared';
import { SITE_ASSETS, SITE_CSS, SITE_CSS_VERSION } from '@kenyx/site';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor, AppContext } from './context.ts';
import { AppError } from './errors.ts';
import { LIVE_MAX_MESSAGE, LiveHub, type LiveRequest } from './live/hub.ts';
import type { LiveOptions } from './live/session.ts';
import { featureStatus } from './providers/index.ts';
import * as auth from './services/auth.ts';
import * as businesses from './services/businesses.ts';
import * as jobs from './services/jobs.ts';
import * as sessions from './services/sessions.ts';
import * as settings from './services/settings.ts';
import * as websites from './services/websites.ts';

const COOKIE = 'kenyx_session';
const require = createRequire(import.meta.url);

const uuid = z.uuid();
const idParams = z.object({ id: uuid });
const name = z.string().trim().min(1).max(160);
const email = z.string().trim().toLowerCase().pipe(z.email().max(200));
const password = z.string().min(10, 'Use at least 10 characters').max(200);
const index = z.coerce.number().int().min(0).max(100_000);
const sections = z
  .array(
    z.object({
      start: z.number().int(),
      end: z.number().int(),
      kind: z.enum(['owner', 'unassigned']),
      confirmed: z.boolean(),
      source: z.enum(['automatic', 'operator']),
      confidence: z.number().min(0).max(1),
      warnings: z.array(z.string().max(60)).max(10),
    }),
  )
  .max(200);
const transcriptEdit = z.object({
  revision: z.number().int().min(0),
  // Control characters other than tab and newline have no place in a transcript.
  text: z
    .string()
    .max(1_000_000)
    .refine((s) => !/(?![\t\r\n])\p{Cc}/u.test(s), 'The text contains control characters'),
  sections,
});

export interface ServerOptions {
  webRoot?: string;
  logger?: boolean;
  live?: Partial<LiveOptions>;
}

export async function buildServer(ctx: AppContext, options: ServerOptions = {}) {
  const { config } = ctx;
  const production = config.APP_ENV === 'production';
  const app = Fastify({
    logger: options.logger === false ? false : { level: 'info', redact: ['req.headers.cookie'] },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 4 * 1024 * 1024,
  });
  const allowedOrigins = new Set([new URL(config.APP_BASE_URL).origin]);
  if (!production) {
    for (const host of ['localhost', '127.0.0.1']) allowedOrigins.add(`http://${host}:${config.PORT}`);
  }

  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: LIVE_MAX_MESSAGE, perMessageDeflate: false } });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'"],
        frameAncestors: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: production ? [] : null,
      },
    },
    hsts: production,
  });
  await app.register(rateLimit, {
    max: 600,
    timeWindow: '1 minute',
    errorResponseBuilder: () => new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment.'),
  });
  const limit = (max: number, timeWindow = '1 minute') => ({ config: { rateLimit: { max, timeWindow } } });

  const asBuffer = (_req: FastifyRequest, body: Buffer, done: (err: null, body: Buffer) => void) =>
    done(null, body);
  app.addContentTypeParser(
    ['application/octet-stream', 'audio/wav'],
    { parseAs: 'buffer', bodyLimit: 12 * 1024 * 1024 },
    asBuffer,
  );

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply
        .status(err.status)
        .send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      const where = issue?.path.join('.');
      const message = `${where ? `${where}: ` : ''}${issue?.message ?? 'Invalid request'}`;
      return reply.status(400).send({ error: { code: 'INVALID_REQUEST', message } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      const message = status === 413 ? 'The upload is too large.' : 'The request could not be understood.';
      return reply.status(status).send({ error: { code: 'BAD_REQUEST', message } });
    }
    req.log.error({ err }, 'request failed');
    ctx.log.error({ err, url: req.url }, 'request failed');
    return reply
      .status(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } });
  });

  // ---------- Authentication, authorization and CSRF ----------

  const identities = new WeakMap<FastifyRequest, { actor: Actor; user: UserDto }>();

  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/') || req.method === 'GET' || req.method === 'HEAD') return;
    // A cross-site page can neither set this header nor present our origin.
    const { origin } = req.headers;
    const foreign = origin !== undefined && !allowedOrigins.has(origin);
    if (foreign || req.headers['x-kenyx-request'] !== '1') {
      throw new AppError(403, 'CSRF', 'This request did not come from the application.');
    }
  });

  /** Requires sign-in and one of the given roles (any role when none is given). */
  const actorOf = async (req: FastifyRequest, ...roles: Role[]): Promise<Actor> => {
    const identity = identities.get(req) ?? (await auth.authenticate(ctx, req.cookies[COOKIE]));
    if (!identity) throw new AppError(401, 'NOT_SIGNED_IN', 'Please sign in.');
    identities.set(req, identity);
    if (roles.length && !roles.includes(identity.actor.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this.');
    }
    return identity.actor;
  };
  const live = new LiveHub(
    ctx,
    async (token) => (await auth.authenticate(ctx, token))?.actor ?? null,
    options.live,
  );
  app.addHook('preClose', () => live.close());

  const signIn = (reply: FastifyReply, token: string) =>
    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: production,
      maxAge: auth.SESSION_HOURS * 3600,
    });

  app.post('/api/auth/signup', limit(10, '1 hour'), async (req, reply) => {
    const body = z.object({ organization: name, name, email, password }).parse(req.body);
    signIn(reply, await auth.signUp(ctx, body));
    return { ok: true };
  });
  app.post('/api/auth/login', limit(10), async (req, reply) => {
    const body = z.object({ email, password: z.string().max(200) }).parse(req.body);
    signIn(reply, await auth.logIn(ctx, body.email, body.password));
    return { ok: true };
  });
  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) {
      await auth.logOut(ctx, token);
      live.signedOut(token);
    }
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get('/api/auth/me', async (req) => {
    await actorOf(req);
    return identities.get(req)!.user;
  });

  app.get('/api/health', async () => {
    await ctx.db.system.execute(sql`select 1`);
    return { ok: true };
  });
  app.get('/api/features', async (): Promise<FeaturesDto> => {
    const { stt, live: liveStt, text, image, research } = ctx.providers;
    return {
      stt: featureStatus(stt, 'Speech-to-text', 'OPENAI_API_KEY'),
      live: featureStatus(liveStt, 'Live transcription', 'OPENAI_API_KEY'),
      text: featureStatus(text, 'AI text processing', 'ANTHROPIC_API_KEY'),
      image: featureStatus(image, 'Image generation', 'OPENAI_API_KEY'),
      research: featureStatus(research, 'Public research', 'BUSINESS_RESEARCH=true and ANTHROPIC_API_KEY'),
      signupOpen: config.ALLOW_SIGNUP,
      limits: {
        maxDurationSeconds: config.RECORDING_MAX_DURATION_SECONDS,
        maxSizeMb: config.RECORDING_MAX_SIZE_MB,
        recordingRetentionDays: config.RECORDING_RETENTION_DAYS,
        transcriptRetentionDays: config.TRANSCRIPT_RETENTION_DAYS,
      },
    };
  });

  // ---------- Organization settings ----------

  app.get('/api/settings', async (req) => settings.getSettings(ctx, await actorOf(req)));
  app.patch('/api/settings', async (req) => {
    const body = z.strictObject({ reviewBeforeGenerate: z.boolean() }).parse(req.body);
    return settings.updateSettings(ctx, await actorOf(req, 'ADMIN'), body);
  });

  // ---------- Meeting sessions ----------

  app.get('/api/meeting-sessions', async (req) => {
    const { search } = z.object({ search: z.string().max(100).optional() }).parse(req.query);
    return sessions.listSessions(ctx, await actorOf(req), search);
  });
  app.post('/api/meeting-sessions/typed', limit(30), async (req, reply) => {
    const body = z
      .object({ text: z.string().max(100_000), title: z.string().trim().max(200).optional() })
      .parse(req.body);
    const key = z
      .string()
      .regex(/^[\w-]{16,80}$/)
      .optional()
      .parse(req.headers['idempotency-key']);
    const id = await sessions.createTypedSession(ctx, await actorOf(req), body, key);
    return reply.status(201).send({ id } satisfies TypedMeetingResponse);
  });
  app.post('/api/meeting-sessions', async (req) => {
    const body = z.object({ title: z.string().trim().max(160).optional() }).parse(req.body ?? {});
    const actor = await actorOf(req);
    return sessions.sessionDetail(ctx, actor, await sessions.createSession(ctx, actor, body));
  });
  app.get('/api/meeting-sessions/:id', async (req) =>
    sessions.sessionDetail(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.patch('/api/meeting-sessions/:id', async (req) => {
    const body = z.strictObject({ title: name }).parse(req.body);
    await sessions.updateSession(ctx, await actorOf(req), idParams.parse(req.params).id, body);
    return { ok: true };
  });
  app.delete('/api/meeting-sessions/:id', async (req) => {
    await sessions.deleteSession(ctx, await actorOf(req, 'ADMIN'), idParams.parse(req.params).id);
    return { ok: true };
  });

  // ---------- Recording ----------

  app.post('/api/meeting-sessions/:id/start', limit(30), async (req) => {
    const body = z
      .object({
        mimeType: z
          .string()
          .max(100)
          .regex(/^audio\/(webm|ogg|mp4)(;\s*codecs="?[\w.,-]+"?)?$/, 'This audio format is not supported'),
        consentConfirmed: z.boolean(),
      })
      .parse(req.body);
    const recordingId = await sessions.startRecording(
      ctx,
      await actorOf(req),
      idParams.parse(req.params).id,
      body,
    );
    const { live: streaming, stt } = ctx.providers;
    return { recordingId, live: streaming ? 'stream' : stt ? 'clips' : 'none' };
  });
  app.post('/api/meeting-sessions/:id/recordings/upload-part', limit(300), async (req) => {
    const q = z.object({ recordingId: uuid, sequence: index }).parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw new AppError(415, 'BAD_REQUEST', 'Expected audio data.');
    const checksum = z.string().max(64).optional().parse(req.headers['x-checksum']);
    await sessions.saveChunk(ctx, await actorOf(req), idParams.parse(req.params).id, {
      ...q,
      data: req.body,
      checksum,
    });
    return { ok: true };
  });
  app.post('/api/meeting-sessions/:id/live-segments', limit(60), async (req) => {
    const ms = z.coerce.number().int().min(0).max(86_400_000);
    const q = z
      .object({ recordingId: uuid, sequence: index, startMs: ms, endMs: ms })
      .refine(
        (v) => v.endMs > v.startMs && v.endMs - v.startMs <= 30_000,
        'Live clips must be under 30 seconds',
      )
      .parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw new AppError(415, 'BAD_REQUEST', 'Expected audio data.');
    return sessions.liveSegment(ctx, await actorOf(req), idParams.parse(req.params).id, {
      ...q,
      data: req.body,
    });
  });
  // Live transcription. Everything is checked before the connection is accepted.
  const liveRequests = new WeakMap<FastifyRequest, LiveRequest>();
  app.get(
    '/api/meeting-sessions/:id/live',
    {
      ...limit(60),
      websocket: true,
      preValidation: async (req) => {
        // Browsers send cookies with WebSocket requests from any site, so the origin must be ours.
        const { origin } = req.headers;
        if (!origin || !allowedOrigins.has(origin)) {
          throw new AppError(403, 'CSRF', 'This request did not come from the application.');
        }
        const actor = await actorOf(req);
        const q = z.object({ recordingId: uuid, client: uuid }).parse(req.query);
        const request = {
          ...q,
          actor,
          sessionId: idParams.parse(req.params).id,
          token: req.cookies[COOKIE]!,
        };
        await live.check(request);
        liveRequests.set(req, request);
      },
    },
    (socket, req) => live.accept(socket, liveRequests.get(req)!),
  );
  app.post('/api/meeting-sessions/:id/cancel', limit(30), async (req) => {
    const recordings = await sessions.cancelSession(ctx, await actorOf(req), idParams.parse(req.params).id);
    live.cancel(recordings);
    return { ok: true };
  });
  app.post('/api/meeting-sessions/:id/stop', async (req) => {
    await sessions.stopRecording(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/api/meeting-sessions/:id/recordings/complete', limit(30), async (req) => {
    const body = z
      .object({
        recordingId: uuid,
        expectedParts: z.number().int().min(1).max(100_000).optional(),
        acceptMissing: z.boolean().optional(),
      })
      .parse(req.body);
    await sessions.completeRecording(ctx, await actorOf(req), idParams.parse(req.params).id, body);
    return { ok: true };
  });
  app.get('/api/recordings/:id/audio', async (req, reply) => {
    const audio = await sessions.readAudio(ctx, await actorOf(req), idParams.parse(req.params).id);
    return reply.type(audio.mimeType).header('cache-control', 'private, no-store').send(audio.data);
  });
  app.delete('/api/meeting-sessions/:id/recordings', async (req) => {
    await sessions.deleteAudio(ctx, await actorOf(req, 'ADMIN'), idParams.parse(req.params).id);
    return { ok: true };
  });

  // ---------- Transcript ----------

  app.post('/api/meeting-sessions/:id/transcription', limit(10), async (req) => {
    await sessions.retryTranscription(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/api/meeting-sessions/:id/transcript/manual', async (req) => {
    await sessions.continueManually(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/api/meeting-sessions/:id/transcript', async (req) => {
    const s = await sessions.sessionDetail(ctx, await actorOf(req), idParams.parse(req.params).id);
    if (!s.transcript) throw new AppError(404, 'NOT_FOUND', 'Transcript not found.');
    return s.transcript;
  });
  app.patch('/api/meeting-sessions/:id/transcript', async (req) =>
    sessions.saveTranscript(
      ctx,
      await actorOf(req),
      idParams.parse(req.params).id,
      transcriptEdit.parse(req.body),
    ),
  );
  app.post('/api/meeting-sessions/:id/transcript/use-final', async (req) => {
    await sessions.useFinalTranscript(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/api/meeting-sessions/:id/revise', async (req) => {
    await sessions.reviseTranscript(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });

  // ---------- Submission and processing ----------

  app.post('/api/meeting-sessions/:id/submit', limit(10), async (req, reply) => {
    const body = transcriptEdit
      .extend({
        reviewConfirmed: z.literal(true, 'Confirm that you reviewed the transcript'),
      })
      .parse(req.body);
    const idempotencyKey = z
      .string('An Idempotency-Key header is required')
      .regex(/^[\w-]{16,80}$/)
      .parse(req.headers['idempotency-key']);
    const result = await sessions.submitSession(ctx, await actorOf(req), idParams.parse(req.params).id, {
      ...body,
      idempotencyKey,
    });
    return reply.status(result.created ? 202 : 200).send({ jobId: result.jobId });
  });
  app.get('/api/processing-jobs/:id', async (req) =>
    jobs.jobDetail(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.post('/api/processing-jobs/:id/retry', limit(10), async (req) => {
    await jobs.retryJob(ctx, await actorOf(req), idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/api/meeting-sessions/:id/results', async (req) =>
    jobs.sessionResults(ctx, await actorOf(req), idParams.parse(req.params).id),
  );

  // ---------- Owner and business review ----------

  app.get('/api/business-owners/:id', async (req) =>
    businesses.ownerDetail(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.patch('/api/business-owners/:id', async (req) => {
    const body = z
      .strictObject({
        fullName: z.string().max(160).nullable().optional(),
        contactNumber: z.string().max(40).nullable().optional(),
        contactPublic: z.boolean().optional(),
      })
      .parse(req.body);
    await businesses.updateOwner(ctx, await actorOf(req), idParams.parse(req.params).id, body);
    return { ok: true };
  });
  app.get('/api/businesses/:id', async (req) =>
    businesses.businessDetail(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.patch('/api/businesses/:id', async (req) => {
    const body = z
      .strictObject({
        dataVersion: z.number().int(),
        name: z.string().max(160).nullable().optional(),
        data: businessDataSchema.optional(),
        confirmReview: z.boolean().optional(),
      })
      .parse(req.body);
    await businesses.updateBusiness(ctx, await actorOf(req), idParams.parse(req.params).id, body);
    return { ok: true };
  });
  app.delete('/api/businesses/:id', async (req) =>
    businesses.deleteBusiness(ctx, await actorOf(req, 'ADMIN'), idParams.parse(req.params).id),
  );
  app.post('/api/businesses/:id/research/:sourceId', async (req) => {
    const params = z.object({ id: uuid, sourceId: uuid }).parse(req.params);
    const { accepted } = z.object({ accepted: z.boolean() }).parse(req.body);
    await businesses.decideResearch(ctx, await actorOf(req), params.id, params.sourceId, accepted);
    return { ok: true };
  });

  // ---------- Websites ----------

  app.get('/api/businesses/:id/website', async (req) =>
    websites.websiteForBusiness(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.post('/api/businesses/:id/website/generate', limit(10), async (req, reply) => {
    const { assetKey } = z
      .object({ assetKey: z.string().regex(ASSET_KEY).nullable().default(null) })
      .parse(req.body ?? {});
    const actor = await actorOf(req);
    const jobId = await websites.requestGeneration(ctx, actor, idParams.parse(req.params).id, assetKey);
    return reply.status(202).send({ jobId });
  });
  app.get('/api/websites/:id', async (req) =>
    websites.websiteDetail(ctx, await actorOf(req), idParams.parse(req.params).id),
  );
  app.patch('/api/websites/:id', async (req) => {
    const { slug } = z
      .object({
        slug: z
          .string()
          .regex(
            /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/,
            'Use 3 to 60 lowercase letters, numbers and hyphens',
          ),
      })
      .parse(req.body);
    const actor = await actorOf(req, 'ADMIN', 'REVIEWER');
    await websites.setSlug(ctx, actor, idParams.parse(req.params).id, slug);
    return { ok: true };
  });
  app.post('/api/websites/:id/approve', async (req) => {
    const { version } = z.object({ version: z.number().int() }).parse(req.body);
    const actor = await actorOf(req, 'ADMIN', 'REVIEWER');
    await websites.approveWebsite(ctx, actor, idParams.parse(req.params).id, version);
    return { ok: true };
  });
  app.post('/api/websites/:id/request-changes', async (req) => {
    const { note } = z.object({ note: z.string().trim().min(1).max(2000) }).parse(req.body);
    await websites.requestChanges(ctx, await actorOf(req), idParams.parse(req.params).id, note);
    return { ok: true };
  });
  app.post('/api/websites/:id/publish', limit(20), async (req) => {
    const actor = await actorOf(req, 'ADMIN', 'REVIEWER');
    return { url: await websites.publishWebsite(ctx, actor, idParams.parse(req.params).id) };
  });
  app.post('/api/websites/:id/unpublish', limit(20), async (req) => {
    const actor = await actorOf(req, 'ADMIN', 'REVIEWER');
    await websites.unpublishWebsite(ctx, actor, idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/api/publishing', async (req) => websites.listPublishing(ctx, await actorOf(req)));
  app.get('/api/assets/:id', async (req, reply) => {
    const data = await websites.readAsset(ctx, await actorOf(req), idParams.parse(req.params).id);
    return reply.type('image/webp').header('cache-control', 'private, max-age=3600').send(data);
  });

  // ---------- Rendered websites ----------

  // Generated sites need no scripts, so the browser is told to run none.
  const sendSite = (reply: FastifyReply, html: string) =>
    reply
      .type('text/html; charset=utf-8')
      .header(
        'content-security-policy',
        "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      )
      .send(html);
  const pageParam = z.object({ page: z.string().max(40).default('home') });

  for (const path of ['/api/websites/:id/preview', '/api/websites/:id/preview/:page']) {
    app.get(path, async (req, reply) => {
      const { id, page } = idParams.extend(pageParam.shape).parse(req.params);
      reply.header('cache-control', 'private, no-store');
      return sendSite(reply, await websites.renderPreview(ctx, await actorOf(req), id, page));
    });
  }
  const slugParam = z.object({ slug: z.string().max(80) });
  for (const path of ['/sites/:slug', '/sites/:slug/:page']) {
    app.get(path, async (req, reply) => {
      const { slug, page } = slugParam.extend(pageParam.shape).parse(req.params);
      reply.header('cache-control', 'public, max-age=60');
      return sendSite(reply, await websites.renderPublished(ctx, slug, page));
    });
  }
  app.get('/sites/:slug/images/:key/:file', async (req, reply) => {
    const { slug, key } = slugParam.extend({ key: z.string().regex(ASSET_KEY) }).parse(req.params);
    const data = await websites.readPublishedImage(ctx, slug, key);
    return reply.type('image/webp').header('cache-control', 'public, max-age=3600').send(data);
  });

  // Pages link site.css?v=<hash of this CSS>: that exact version may be cached for good. Other
  // requests (old pages, no version) get the current file with a short lifetime.
  app.get(`${SITE_ASSETS}/site.css`, async (req, reply) => {
    const { v } = req.query as { v?: unknown };
    const cache =
      v === SITE_CSS_VERSION ? 'public, max-age=31536000, immutable' : 'public, max-age=300, must-revalidate';
    return reply.type('text/css; charset=utf-8').header('cache-control', cache).send(SITE_CSS);
  });
  const fonts = ['anek-latin', 'fraunces', 'bricolage-grotesque'];
  for (const font of fonts) {
    await app.register(fastifyStatic, {
      root: dirname(require.resolve(`@fontsource-variable/${font}/index.css`)),
      prefix: `${SITE_ASSETS}/fonts/${font}/`,
      decorateReply: false,
      index: false,
      maxAge: '30d',
      allowedPath: (p) => p === '/index.css' || p.startsWith('/files/'),
    });
  }

  // ---------- Administration ----------

  app.get('/api/admin/users', async (req) => auth.listUsers(ctx, await actorOf(req, 'ADMIN')));
  app.post('/api/admin/users', async (req) => {
    const body = z.object({ name, email, password, role: z.enum(ROLES) }).parse(req.body);
    return { id: await auth.createUser(ctx, await actorOf(req, 'ADMIN'), body) };
  });
  app.patch('/api/admin/users/:id', async (req) => {
    const body = z
      .strictObject({ role: z.enum(ROLES).optional(), active: z.boolean().optional() })
      .refine((b) => Object.keys(b).length > 0, 'Nothing to change')
      .parse(req.body);
    await auth.updateUser(ctx, await actorOf(req, 'ADMIN'), idParams.parse(req.params).id, body);
    return { ok: true };
  });
  app.get('/api/admin/queue', async (req) => jobs.queueState(ctx, await actorOf(req, 'ADMIN')));
  app.get('/api/admin/usage', async (req) => websites.usageSummary(ctx, await actorOf(req, 'ADMIN')));
  app.get('/api/admin/audit', async (req) => websites.listAudit(ctx, await actorOf(req, 'ADMIN')));

  // ---------- The web application ----------

  const webRoot = options.webRoot && resolve(options.webRoot);
  const indexFile = webRoot && resolve(webRoot, 'index.html');
  const page = indexFile && existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : null;
  if (page) {
    await app.register(fastifyStatic, { root: webRoot, decorateReply: false, wildcard: false, index: false });
  }
  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !/^\/(api|sites|site-assets|assets)(\/|$)/.test(req.url);
    if (page && isPage)
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(page);
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
  });
  return app;
}
