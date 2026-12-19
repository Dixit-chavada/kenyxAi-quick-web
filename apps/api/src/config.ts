import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

const blank = (v: unknown) => (v === '' ? undefined : v);
const str = z.preprocess(blank, z.string().optional());
const int = (d: number) => z.preprocess(blank, z.coerce.number().int().positive().default(d));
const flag = (d: boolean) =>
  z.preprocess(
    blank,
    z
      .enum(['true', 'false'])
      .default(d ? 'true' : 'false')
      .transform((v) => v === 'true'),
  );

const envSchema = z.object({
  APP_ENV: z.preprocess(blank, z.enum(['development', 'test', 'production']).default('development')),
  APP_BASE_URL: z.preprocess(blank, z.url().default('http://localhost:3000')),
  PORT: int(8080),
  HOST: z.preprocess(blank, z.string().default('127.0.0.1')),
  TRUST_PROXY: flag(false),
  DATA_DIR: z.preprocess(blank, z.string().default('./data')),
  DATABASE_URL: str,
  AUTH_SECRET: str,
  /** Read only to recognise production; APP_ENV is the setting. */
  NODE_ENV: str,
  // Public sign-up through the API, for development and tests only. Always off in production, whatever
  // this says (see signupAllowed). The first organization is made with `npm run create-org`.
  ALLOW_SIGNUP: flag(false),

  // OpenAI turns speech into text and makes the images; Claude (Anthropic) writes the websites.
  OPENAI_API_KEY: str,
  ANTHROPIC_API_KEY: str,
  // Optional admin keys, only to read the official spend in Settings > AI accounts (the providers'
  // cost reports). They can manage the whole organization at the provider: keep them in .env only.
  OPENAI_ADMIN_KEY: str,
  ANTHROPIC_ADMIN_KEY: str,
  STT_MODEL: str,
  STT_LANGUAGE: str,
  // Text while people speak, with OpenAI Realtime transcription. On whenever OPENAI_API_KEY is set.
  LIVE_STT: flag(true),
  LIVE_STT_MODEL: str,
  /** Comma-separated language codes, e.g. gu,hi,en */
  LIVE_STT_LANGUAGES: str,
  LIVE_STT_DELAY: z.preprocess(blank, z.enum(['minimal', 'low', 'medium', 'high', 'xhigh']).optional()),
  // The transcript is shown and reviewed in English letters ("Maru naam … chhe"), written by Claude.
  LATIN_SCRIPT: flag(true),
  LATIN_SCRIPT_MODEL: str,
  LATIN_SCRIPT_EFFORT: z.preprocess(blank, z.enum(['low', 'medium', 'high']).default('medium')),
  TEXT_AI_MODEL: str,
  IMAGE_MODEL: str,
  IMAGE_MAX_PER_WEBSITE: int(4),
  // Product photos for catalog cards, made after the copy; 0 turns them off. Each is one more image.
  PRODUCT_IMAGE_MAX: z.preprocess(blank, z.coerce.number().int().min(0).max(16).default(16)),
  // Images made at the same time by one worker process, for all websites together (1-8). Fewer are
  // sent for a while after the image provider answers "too many requests".
  IMAGE_CONCURRENCY: z.preprocess(blank, z.coerce.number().int().min(1).max(8).default(4)),
  // Optional search of public web pages about each business, with Claude. Costs extra.
  BUSINESS_RESEARCH: flag(false),
  BUSINESS_RESEARCH_MODEL: str,

  OBJECT_STORAGE_PROVIDER: z.preprocess(blank, z.enum(['local', 's3']).default('local')),
  OBJECT_STORAGE_ENDPOINT: str,
  OBJECT_STORAGE_REGION: z.preprocess(blank, z.string().default('auto')),
  OBJECT_STORAGE_BUCKET: str,
  OBJECT_STORAGE_ACCESS_KEY: str,
  OBJECT_STORAGE_SECRET_KEY: str,

  RUN_WORKER_IN_API: flag(true),
  JOB_MAX_ATTEMPTS: int(4),
  /** Jobs one worker process runs at the same time (1-16). */
  WORKER_CONCURRENCY: z.preprocess(blank, z.coerce.number().int().min(1).max(16).default(3)),

  // Optional: send the website link from the organization's own WhatsApp Business number through
  // Meta's WhatsApp Cloud API. Without the first three, the app opens WhatsApp (wa.me) instead.
  WHATSAPP_ACCESS_TOKEN: str,
  WHATSAPP_PHONE_NUMBER_ID: z.preprocess(blank, z.string().regex(/^\d+$/).optional()),
  WHATSAPP_TEMPLATE_NAME: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .optional(),
  ),
  /** Sent instead when the website has demo software: four values, the demo link last. Same language. */
  WHATSAPP_TEMPLATE_SOFTWARE_NAME: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .default('kenyx_ai_web_software'),
  ),
  WHATSAPP_TEMPLATE_LANGUAGE: z.preprocess(blank, z.string().default('en')),
  WHATSAPP_API_VERSION: z.preprocess(
    blank,
    z
      .string()
      .regex(/^v\d+\.\d+$/)
      .default('v27.0'),
  ),
  /** Status webhooks: both are needed */
  WHATSAPP_APP_SECRET: str,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: str,
  /** Only for tests against a local stand-in */
  WHATSAPP_GRAPH_URL: z.preprocess(blank, z.url().default('https://graph.facebook.com')),

  DEFAULT_PHONE_REGION: z.preprocess(blank, z.string().length(2).default('IN')),
  RECORDING_MAX_DURATION_SECONDS: int(10_800),
  RECORDING_MAX_SIZE_MB: int(300),
  RECORDING_RETENTION_DAYS: int(30),
  /**
   * Voice notes the Quick lead link may send for transcription in 24 hours, per link (bounds the cost).
   * A full expo day: about a thousand visitors on several phones, two or three notes each.
   */
  QUICK_LEAD_DAILY_VOICE_LIMIT: int(3000),
  /** Days a device that opened the Quick lead link may use /leads/new without signing in */
  QUICK_LEAD_DEVICE_DAYS: int(30),
  TRANSCRIPT_RETENTION_DAYS: int(365),
  FFMPEG_PATH: str,
});

export type Config = z.infer<typeof envSchema> & { AUTH_SECRET: string };

/**
 * List prices in US dollars, used only to estimate spend from this app's own usage records when no
 * admin key is set (Settings > AI accounts says it is an estimate). From the providers' pricing pages,
 * December 2026; a model not listed uses its provider's fallback. Update them when prices change.
 */
export const AI_PRICES = {
  /** Per million tokens: [input, output] */
  tokens: {
    'claude-opus-5-5': [4, 20],
    'claude-sonnet-5-5': [2, 10],
    'claude-sonnet-5': [2, 10],
    'claude-haiku-5-5': [0.1, 0.5],
    'claude-haiku-4-5': [1, 5],
  } as Record<string, readonly [number, number]>,
  tokenFallback: { anthropic: [4, 20], openai: [5, 30] } as Record<string, readonly [number, number]>,
  /** Per minute of audio */
  audioMinute: {
    'gpt-transcribe': 0.0045,
    'gpt-live-transcribe': 0.017,
    'gpt-realtime-whisper': 0.017,
    'whisper-1': 0.006,
  } as Record<string, number>,
  audioMinuteFallback: 0.017,
  /** Per image at high quality (about 6,000 output tokens at $30 per million) */
  image: 0.2,
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    // Names and reasons only. Values may be secrets.
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const c = parsed.data;
  if (c.APP_ENV === 'production') {
    const missing: string[] = [];
    if (!c.DATABASE_URL) missing.push('DATABASE_URL (the embedded database is for development only)');
    if (!c.AUTH_SECRET || c.AUTH_SECRET.length < 32) missing.push('AUTH_SECRET (at least 32 characters)');
    if (!c.APP_BASE_URL.startsWith('https://')) missing.push('APP_BASE_URL (must be https)');
    if (missing.length) throw new Error(`Production configuration is incomplete:\n  ${missing.join('\n  ')}`);
  }
  if (c.OBJECT_STORAGE_PROVIDER === 's3' && !(c.OBJECT_STORAGE_BUCKET && c.OBJECT_STORAGE_ACCESS_KEY)) {
    throw new Error('OBJECT_STORAGE_PROVIDER=s3 needs OBJECT_STORAGE_BUCKET, _ACCESS_KEY and _SECRET_KEY');
  }
  return { ...c, AUTH_SECRET: c.AUTH_SECRET ?? 'development-only-secret-not-for-production' };
}

/** APP_ENV=production, or NODE_ENV=production as a second signal. */
export function isProduction(c: Pick<Config, 'APP_ENV' | 'NODE_ENV'>): boolean {
  return c.APP_ENV === 'production' || c.NODE_ENV === 'production';
}

/**
 * Public sign-up ("Create a new organization") is never open in production, even with
 * ALLOW_SIGNUP=true. Elsewhere ALLOW_SIGNUP turns it on (the test harnesses use it).
 */
export function signupAllowed(c: Pick<Config, 'APP_ENV' | 'NODE_ENV' | 'ALLOW_SIGNUP'>): boolean {
  return c.ALLOW_SIGNUP && !isProduction(c);
}

/** The warning to log once at startup when ALLOW_SIGNUP=true is set in production, where it is ignored. */
export function signupWarning(c: Pick<Config, 'APP_ENV' | 'NODE_ENV' | 'ALLOW_SIGNUP'>): string | null {
  return c.ALLOW_SIGNUP && isProduction(c)
    ? 'ALLOW_SIGNUP=true is ignored in production: public sign-up is always off. Create organizations with `npm run create-org`.'
    : null;
}

/** Finds the nearest .env above the working directory, loads it and returns its folder. */
export function loadEnvFile(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(resolve(dir, '.env'))) {
      process.loadEnvFile(resolve(dir, '.env'));
      return dir;
    }
    if (existsSync(resolve(dir, 'package-lock.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}
