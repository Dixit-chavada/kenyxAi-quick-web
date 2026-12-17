import {
  AI_CHECK_INTERVAL_SECONDS,
  AI_PROVIDERS,
  type AiAccountDto,
  type AiAccountsDto,
  type AiLimitsDto,
  type AiProvider,
  type AiSpendDto,
} from '@kenyx/shared';
import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { classifyAnswer, noteAccount, type Learned } from '../ai-status.ts';
import { AI_PRICES, type Config } from '../config.ts';
import { audit, type Actor, type AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, conflict } from '../errors.ts';

// Settings > AI accounts: the state, limits and spend of the OpenAI and Anthropic accounts the app uses.
// The keys come from the server's .env only: they are never stored, logged or sent to the browser.

const NAMES: Record<AiProvider, string> = { openai: 'OpenAI', anthropic: 'Anthropic' };
const KEY_SETTING: Record<AiProvider, string> = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };
/** What stops when the account does not work, for the banner */
const STOPS: Record<AiProvider, string> = {
  openai: 'Photos and voice to text stop',
  anthropic: 'Website writing stops',
};
const DAY = 86_400_000;
const SPEND_CACHE_MS = 10 * 60_000;
const SPEND_ERROR_CACHE_MS = 60_000;
const TIMEOUT_MS = 20_000;
/** The Messages API version the Anthropic SDK of this app sends */
const ANTHROPIC_VERSION = '2026-10-21';

const keyOf = (c: Config, p: AiProvider) => (p === 'openai' ? c.OPENAI_API_KEY : c.ANTHROPIC_API_KEY);
const adminKeyOf = (c: Config, p: AiProvider) =>
  p === 'openai' ? c.OPENAI_ADMIN_KEY : c.ANTHROPIC_ADMIN_KEY;

/** "sk-…abcd": only the last four characters, and none of a key too short to hide anything. */
export function maskKey(key: string | undefined): string | null {
  if (!key) return null;
  const k = key.trim();
  const start = k.startsWith('sk-') ? 'sk-' : '';
  return k.length < 12 ? `${start}…` : `${start}…${k.slice(-4)}`;
}

/** What the account does in this app, from the server's settings. */
export function usesOf(c: Config, p: AiProvider): string[] {
  if (p === 'openai')
    return [
      'Turning recordings and voice notes into text',
      ...(c.LIVE_STT ? ['Live text while people speak'] : []),
      'Photos for the websites',
    ];
  return [
    'Reading each meeting to find the business details',
    'Writing the websites and the demo software',
    ...(c.LATIN_SCRIPT ? ['Writing Gujarati and Hindi in English letters'] : []),
    ...(c.BUSINESS_RESEARCH ? ['Looking up businesses on the web'] : []),
  ];
}

// ---------- Check now: the cheapest call that still needs a working key and credit ----------

/**
 * OpenAI: one embedding of a one-word text with text-embedding-3-small ($0.02 per million tokens, so
 * about $0.00000002). Listing models would not show missing credit; this is billed, so it does.
 * Anthropic: a one-token answer from Claude Haiku 5.5 (about 10 tokens in, 1 out: about $0.000002).
 */
export async function probe(
  c: Config,
  p: AiProvider,
): Promise<{ status: Learned; note: string; limits: AiLimitsDto | null }> {
  const key = keyOf(c, p);
  if (!key) throw conflict('AI_ACCOUNT_NOT_CONFIGURED', `Add ${KEY_SETTING[p]} to the server's .env file.`);
  const request: [string, RequestInit] =
    p === 'openai'
      ? [
          'https://api.openai.com/v1/embeddings',
          {
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'text-embedding-3-small', input: 'ok' }),
          },
        ]
      : [
          'https://api.anthropic.com/v1/messages',
          {
            headers: {
              'x-api-key': key,
              'anthropic-version': ANTHROPIC_VERSION,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'claude-haiku-5-5',
              max_tokens: 1,
              messages: [{ role: 'user', content: 'Hi' }],
            }),
          },
        ];
  let res: Response;
  try {
    res = await fetch(request[0], { ...request[1], method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { ...classifyAnswer(p, null, ''), limits: null };
  }
  const body = await res.text().catch(() => '');
  return { ...classifyAnswer(p, res.status, body), limits: limitsOf(p, res.headers, Date.now()) };
}

/** "1s", "6m0s", "20ms", "1h2m3.5s": OpenAI's reset times, as milliseconds. */
export function durationMs(v: string): number | null {
  const parts = [...v.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
  if (!parts.length || parts.map((x) => x[0]).join('') !== v.trim()) return null;
  const unit = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 } as const;
  return parts.reduce((sum, [, n, u]) => sum + Number(n) * unit[u as keyof typeof unit], 0);
}

/**
 * The rate limits the provider reported with its answer, in its documented headers, when it sent them.
 * OpenAI: x-ratelimit-{limit,remaining,reset}-{requests,tokens}, resets as durations ("6m0s").
 * Anthropic: anthropic-ratelimit-{requests,tokens}-{limit,remaining,reset}, resets in RFC 3339.
 */
export function limitsOf(p: AiProvider, h: Headers, now: number): AiLimitsDto | null {
  const num = (name: string) => {
    const v = h.get(name);
    return v !== null && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  };
  const reset = (name: string) => {
    const v = h.get(name);
    if (!v) return null;
    const at = p === 'openai' ? (durationMs(v) ?? NaN) + now : Date.parse(v);
    return Number.isFinite(at) ? new Date(at).toISOString() : null;
  };
  const one = (kind: 'requests' | 'tokens') => {
    const [limit, remaining, resetAt] =
      p === 'openai'
        ? [
            num(`x-ratelimit-limit-${kind}`),
            num(`x-ratelimit-remaining-${kind}`),
            reset(`x-ratelimit-reset-${kind}`),
          ]
        : [
            num(`anthropic-ratelimit-${kind}-limit`),
            num(`anthropic-ratelimit-${kind}-remaining`),
            reset(`anthropic-ratelimit-${kind}-reset`),
          ];
    return limit === null && remaining === null ? null : { limit, remaining, resetAt };
  };
  const requests = one('requests');
  const tokens = one('tokens');
  return requests || tokens ? { at: new Date(now).toISOString(), requests, tokens } : null;
}

/** The limits read by the last Check now of each account, in this server process. */
const lastLimits = new Map<AiProvider, AiLimitsDto>();

// ---------- Spend ----------

interface Day {
  /** Start of the UTC day, in ms */
  start: number;
  usd: number;
}

const startOfDay = (ms: number) => ms - (ms % DAY);
function windows(now: number) {
  const d = new Date(now);
  return {
    month: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
    last30: startOfDay(now) - 29 * DAY,
  };
}
const sumFrom = (days: Day[], from: number) =>
  Math.round(days.filter((x) => x.start >= from).reduce((s, x) => s + x.usd, 0) * 100) / 100;

const openAiCosts = z.object({
  data: z.array(
    z.object({
      start_time: z.number(),
      results: z.array(
        z.looseObject({ amount: z.object({ value: z.coerce.number(), currency: z.string() }).nullish() }),
      ),
    }),
  ),
  has_more: z.boolean().nullish(),
  next_page: z.string().nullish(),
});
const anthropicCosts = z.object({
  data: z.array(
    z.object({
      starting_at: z.string(),
      // Cents, as a decimal string ("123.45" is $1.2345)
      results: z.array(z.looseObject({ amount: z.coerce.number(), currency: z.string().nullish() })),
    }),
  ),
  has_more: z.boolean().nullish(),
  next_page: z.string().nullish(),
});

class SpendError extends Error {}

/** Daily spend from the provider's own cost report, from `from` to now. Needs the admin key. */
export async function officialDays(c: Config, p: AiProvider, from: number): Promise<Day[]> {
  const key = adminKeyOf(c, p)!;
  const days: Day[] = [];
  let page: string | null | undefined;
  for (let i = 0; i < 15; i++) {
    const url =
      p === 'openai'
        ? new URL('https://api.openai.com/v1/organization/costs')
        : new URL('https://api.anthropic.com/v1/organizations/cost_report');
    if (p === 'openai') url.searchParams.set('start_time', String(Math.floor(from / 1000)));
    else url.searchParams.set('starting_at', new Date(from).toISOString().replace(/\.\d{3}Z$/, 'Z'));
    url.searchParams.set('bucket_width', '1d');
    url.searchParams.set('limit', '31');
    if (page) url.searchParams.set('page', page);
    const headers: Record<string, string> =
      p === 'openai'
        ? { Authorization: `Bearer ${key}` }
        : { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION };
    let res: Response;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new SpendError(`${NAMES[p]} could not be reached for the spend.`);
    }
    if (res.status === 401 || res.status === 403)
      throw new SpendError(`${NAMES[p]} did not accept the admin key, so the spend is estimated.`);
    if (!res.ok) throw new SpendError(`${NAMES[p]} could not give the spend just now, so it is estimated.`);
    const json: unknown = await res.json().catch(() => null);
    if (p === 'openai') {
      const parsed = openAiCosts.safeParse(json);
      if (!parsed.success) throw new SpendError(`${NAMES[p]} sent the spend in an unknown form.`);
      for (const b of parsed.data.data)
        days.push({
          start: startOfDay(b.start_time * 1000),
          usd: b.results.reduce(
            (s, r) => s + (r.amount && r.amount.currency.toLowerCase() === 'usd' ? r.amount.value : 0),
            0,
          ),
        });
      page = parsed.data.has_more ? parsed.data.next_page : null;
    } else {
      const parsed = anthropicCosts.safeParse(json);
      if (!parsed.success) throw new SpendError(`${NAMES[p]} sent the spend in an unknown form.`);
      for (const b of parsed.data.data)
        days.push({
          start: startOfDay(Date.parse(b.starting_at)),
          usd: b.results.reduce(
            (s, r) => s + ((r.currency ?? 'USD').toUpperCase() === 'USD' ? r.amount / 100 : 0),
            0,
          ),
        });
      page = parsed.data.has_more ? parsed.data.next_page : null;
    }
    if (!page) break;
  }
  return days;
}

interface Spend {
  from: number;
  at: number;
  days?: Day[];
  error?: string;
}
const spendCache = new Map<AiProvider, Spend>();
/** Forgets the cached official spend and the last limits read (for tests). */
export const clearCaches = () => {
  spendCache.clear();
  lastLimits.clear();
};

async function cachedOfficial(c: Config, p: AiProvider, from: number, now: number): Promise<Spend> {
  const hit = spendCache.get(p);
  if (hit && hit.from <= from) {
    const age = now - hit.at;
    if (hit.days && age < SPEND_CACHE_MS) return hit;
    if (hit.error && age < SPEND_ERROR_CACHE_MS) return hit;
  }
  try {
    const days = await officialDays(c, p, from);
    const entry = { from, at: now, days };
    spendCache.set(p, entry);
    return entry;
  } catch (err) {
    const error =
      err instanceof SpendError ? err.message : `${NAMES[p]} could not give the spend, so it is estimated.`;
    const entry = { from, at: now, error };
    spendCache.set(p, entry);
    return entry;
  }
}

/** Price of one usage record, in US dollars, from the list prices in config. */
export function estimateUsd(
  provider: string,
  model: string,
  m: { inputTokens: number; outputTokens: number; images: number; audioSeconds: number },
): number {
  const [inPrice, outPrice] = AI_PRICES.tokens[model] ?? AI_PRICES.tokenFallback[provider] ?? [0, 0];
  const minute = AI_PRICES.audioMinute[model] ?? AI_PRICES.audioMinuteFallback;
  return (
    (m.inputTokens * inPrice + m.outputTokens * outPrice) / 1_000_000 +
    m.images * AI_PRICES.image +
    (m.audioSeconds / 60) * minute
  );
}

/** Daily spend estimated from this app's own usage records, of every organization on this server. */
async function estimatedDays(ctx: AppContext, from: number): Promise<Record<AiProvider, Day[]>> {
  const u = t.providerUsage;
  const day = sql<string>`date_trunc('day', ${u.createdAt} at time zone 'UTC')::text`;
  const rows = await ctx.db.system
    .select({
      provider: u.provider,
      model: u.model,
      day,
      inputTokens: sql<number>`coalesce(sum(${u.inputTokens}), 0)::float8`,
      outputTokens: sql<number>`coalesce(sum(${u.outputTokens}), 0)::float8`,
      images: sql<number>`coalesce(sum(${u.images}), 0)::float8`,
      audioSeconds: sql<number>`coalesce(sum(${u.audioSeconds}), 0)::float8`,
    })
    .from(u)
    .where(and(inArray(u.provider, [...AI_PROVIDERS]), gte(u.createdAt, new Date(from))))
    .groupBy(u.provider, u.model, day);
  const out: Record<AiProvider, Day[]> = { openai: [], anthropic: [] };
  for (const r of rows) {
    const p = r.provider as AiProvider;
    out[p].push({
      start: startOfDay(Date.parse(`${r.day.slice(0, 10)}T00:00:00Z`)),
      usd: estimateUsd(r.provider, r.model, {
        inputTokens: Number(r.inputTokens),
        outputTokens: Number(r.outputTokens),
        images: Number(r.images),
        audioSeconds: Number(r.audioSeconds),
      }),
    });
  }
  return out;
}

// ---------- The page ----------

type Row = typeof t.aiAccounts.$inferSelect;

async function rows(ctx: AppContext): Promise<Map<AiProvider, Row>> {
  const list = await ctx.db.system.select().from(t.aiAccounts);
  const found = new Map(list.map((r) => [r.provider as AiProvider, r]));
  const missing = AI_PROVIDERS.filter((p) => !found.has(p));
  if (missing.length) {
    await ctx.db.system
      .insert(t.aiAccounts)
      .values(missing.map((provider) => ({ provider })))
      .onConflictDoNothing();
    return rows(ctx);
  }
  return found;
}

/** A real problem with the account, for the banner on the admin pages. */
function alertOf(p: AiProvider, status: AiAccountDto['status']): AiAccountDto['alert'] {
  if (status === 'no_credit')
    return { level: 'bad', message: `${NAMES[p]} is out of credit. ${STOPS[p]} until credit is added.` };
  if (status === 'key_invalid')
    return { level: 'bad', message: `${NAMES[p]} did not accept the key. ${STOPS[p]} until it is fixed.` };
  if (status === 'rate_limited')
    return {
      level: 'warn',
      message: `${NAMES[p]} is getting too many requests. Work slows down for a moment and goes on by itself.`,
    };
  return null;
}

export async function accounts(ctx: AppContext, now = Date.now()): Promise<AiAccountsDto> {
  const c = ctx.config;
  const stored = await rows(ctx);
  const w = windows(now);
  const from = Math.min(w.month, w.last30);
  const needEstimate = AI_PROVIDERS.filter((p) => !adminKeyOf(c, p));
  const official = new Map<AiProvider, Spend>();
  await Promise.all(
    AI_PROVIDERS.filter((p) => adminKeyOf(c, p)).map(async (p) => {
      const entry = await cachedOfficial(c, p, from, now);
      official.set(p, entry);
      if (!entry.days) needEstimate.push(p);
    }),
  );
  const estimate = needEstimate.length ? await estimatedDays(ctx, from) : null;

  return {
    accounts: AI_PROVIDERS.map((p): AiAccountDto => {
      const r = stored.get(p)!;
      const key = keyOf(c, p);
      const configured = !!key;
      const o = official.get(p);
      const days = o?.days ?? estimate?.[p] ?? [];
      const spend: AiSpendDto = {
        source: o?.days ? 'official' : 'estimate',
        monthToDate: sumFrom(days, w.month),
        last30Days: sumFrom(days, w.last30),
        asOf: new Date(o?.days ? o.at : now).toISOString(),
      };
      const status = configured ? (r.status as Learned) : 'not_configured';
      const nextCheck = r.lastCheckedAt && r.lastCheckedAt.getTime() + AI_CHECK_INTERVAL_SECONDS * 1000;
      return {
        provider: p,
        name: NAMES[p],
        configured,
        keyHint: maskKey(key),
        status,
        statusNote: configured ? r.statusNote : `Add ${KEY_SETTING[p]} to the server's .env file.`,
        statusAt: configured ? (r.statusAt?.toISOString() ?? null) : null,
        statusFrom: configured ? ((r.statusFrom as 'check' | 'app' | null) ?? null) : null,
        lastCheckedAt: r.lastCheckedAt?.toISOString() ?? null,
        checkAvailableAt: nextCheck && nextCheck > now ? new Date(nextCheck).toISOString() : null,
        limits: configured ? (lastLimits.get(p) ?? null) : null,
        uses: usesOf(c, p),
        hasAdminKey: !!adminKeyOf(c, p),
        spend,
        spendNote: o?.error ?? null,
        alert: configured ? alertOf(p, status) : null,
      };
    }),
  };
}

const accountOf = async (ctx: AppContext, p: AiProvider) =>
  (await accounts(ctx)).accounts.find((a) => a.provider === p)!;

/** Check now: at most once in 30 seconds per account, for everyone together. */
export async function check(ctx: AppContext, actor: Actor, p: AiProvider): Promise<AiAccountDto> {
  if (!keyOf(ctx.config, p))
    throw conflict('AI_ACCOUNT_NOT_CONFIGURED', `Add ${KEY_SETTING[p]} to the server's .env file first.`);
  await rows(ctx);
  const a = t.aiAccounts;
  const claimed = await ctx.db.system
    .update(a)
    .set({ lastCheckedAt: new Date() })
    .where(
      and(
        eq(a.provider, p),
        or(
          isNull(a.lastCheckedAt),
          lt(a.lastCheckedAt, sql`now() - make_interval(secs => ${AI_CHECK_INTERVAL_SECONDS})`),
        ),
      ),
    )
    .returning({ provider: a.provider });
  if (!claimed.length)
    throw new AppError(
      429,
      'CHECK_TOO_SOON',
      `${NAMES[p]} was checked a moment ago. Please wait half a minute before checking again.`,
    );
  const learned = await probe(ctx.config, p);
  if (learned.limits) lastLimits.set(p, learned.limits);
  else lastLimits.delete(p);
  await noteAccount(ctx.db, ctx.log, p, learned, 'check');
  await ctx.db.tenant(actor.tenantId, (tx) =>
    audit(tx, actor.tenantId, actor.userId, 'ai_account.checked', 'ai_account', p, {
      status: learned.status,
    }),
  );
  return accountOf(ctx, p);
}
