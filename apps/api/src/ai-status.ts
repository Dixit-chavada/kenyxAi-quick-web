import type { AiAccountStatus, AiProvider } from '@kenyx/shared';
import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Database } from './db/index.ts';
import * as t from './db/schema.ts';
import { ProviderError } from './errors.ts';

// What the app learns about its AI accounts (OpenAI, Anthropic) from their answers: out of credit, key
// refused, too many requests, or working. Read by Settings > AI accounts.

export type Learned = Exclude<AiAccountStatus, 'not_configured'>;

const NAMES: Record<AiProvider, string> = { openai: 'OpenAI', anthropic: 'Anthropic' };

/** The account a provider implementation bills, by its `name`; null for others (Gemini, test fakes). */
export function accountOf(providerName: string): AiProvider | null {
  return providerName === 'openai' || providerName === 'anthropic' ? providerName : null;
}

// Out of prepaid credit, billing off, or a spending limit reached: only adding credit or raising the
// limit helps. OpenAI: 429 insufficient_quota / credit_balance_exhausted / *_spend_limit_exceeded.
// Anthropic: 400 "Your credit balance is too low…", 402 billing_error, 429 enforced_spend_limit_reached,
// 400 "You have reached your specified API usage limits".
const NO_CREDIT =
  /credit balance is too low|insufficient_quota|credit_balance_exhausted|billing_not_active|exceeded your current quota|billing_hard_limit|billing_error|spend_limit_exceeded|usage_limit_exceeded|enforced_spend_limit_reached|reached your specified API usage limits/i;
const KEY_REFUSED =
  /invalid_api_key|incorrect api key|authentication_error|invalid x-api-key|invalid authentication/i;

/** Reads a provider's answer. `httpStatus` null: no answer at all (network). */
export function classifyAnswer(
  provider: AiProvider,
  httpStatus: number | null,
  body: string,
): { status: Learned; note: string } {
  const name = NAMES[provider];
  if (httpStatus === null) return { status: 'unknown', note: `${name} could not be reached.` };
  if (httpStatus >= 200 && httpStatus < 300) return { status: 'working', note: 'Answered normally.' };
  if (httpStatus === 402 || NO_CREDIT.test(body))
    return {
      status: 'no_credit',
      note: `Out of credit, or a spending limit was reached. Add credit or raise the limit in the ${name} account.`,
    };
  if (httpStatus === 401 || httpStatus === 403 || KEY_REFUSED.test(body))
    return {
      status: 'key_invalid',
      note: `${name} did not accept the key. Check the key in the server settings.`,
    };
  if (httpStatus === 429)
    return { status: 'rate_limited', note: 'Too many requests for a moment. Work goes on by itself.' };
  if (httpStatus >= 500)
    return { status: 'unknown', note: `${name} had a problem of its own. Try again later.` };
  return { status: 'unknown', note: `${name} gave an unexpected answer.` };
}

/** The account state a failed call shows, or null when it says nothing about the account. */
export function learnedFromError(
  provider: AiProvider,
  err: unknown,
): { status: Learned; note: string } | null {
  if (!(err instanceof ProviderError)) return null;
  const m = /\bHTTP (\d{3})\b/.exec(err.message);
  if (!m) return null;
  const learned = classifyAnswer(provider, Number(m[1]), err.message);
  return learned.status === 'unknown' || learned.status === 'working' ? null : learned;
}

/**
 * Stores what was learned. From the app's own calls the same state is written at most once a minute,
 * so busy work adds no load. Never throws: the work that was done must not be undone by this.
 */
export async function noteAccount(
  db: Database,
  log: { error(obj: object, msg: string): void },
  provider: AiProvider,
  learned: { status: Learned; note: string },
  from: 'app' | 'check',
): Promise<void> {
  const a = t.aiAccounts;
  try {
    await db.system
      .update(a)
      .set({ status: learned.status, statusNote: learned.note, statusFrom: from, statusAt: new Date() })
      .where(
        and(
          eq(a.provider, provider),
          from === 'check'
            ? undefined
            : or(
                ne(a.status, learned.status),
                isNull(a.statusAt),
                lt(a.statusAt, sql`now() - interval '1 minute'`),
              ),
        ),
      );
  } catch (err) {
    log.error({ err, provider }, 'could not record the AI account state');
  }
}

/** For the central usage records: what a call of the app showed about its account. */
export async function noteCall(
  db: Database,
  log: { error(obj: object, msg: string): void },
  providerName: string,
  outcome: { ok: true } | { ok: false; err: unknown },
): Promise<void> {
  const provider = accountOf(providerName);
  if (!provider) return;
  const learned = outcome.ok
    ? { status: 'working' as const, note: 'Answered normally.' }
    : learnedFromError(provider, outcome.err);
  if (learned) await noteAccount(db, log, provider, learned, 'app');
}
