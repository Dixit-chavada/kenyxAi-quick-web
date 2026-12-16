import { setTimeout as sleep } from 'node:timers/promises';
import { ProviderError } from './errors.ts';

/** Bounded exponential backoff with full jitter. */
export function backoffMs(attempt: number, baseMs: number, maxMs: number): number {
  return Math.round(Math.random() * Math.min(maxMs, baseMs * 2 ** attempt));
}

/** The provider said too many requests (HTTP 429), as opposed to being down or out of credit. */
export const isRateLimit = (err: unknown): boolean =>
  err instanceof ProviderError && err.kind === 'transient' && /\bHTTP 429\b/.test(err.message);

/**
 * Retries transient provider failures only. Permanent ones surface immediately. With
 * `rateLimitBaseMs`, a rate limit waits at least half of that backoff (it needs time, not luck).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseMs = 800,
  rateLimitBaseMs?: number,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const retryable = err instanceof ProviderError && err.kind === 'transient';
      if (!retryable || attempt >= attempts - 1) throw err;
      const limited = rateLimitBaseMs !== undefined && isRateLimit(err);
      const wait = limited
        ? Math.min(30_000, rateLimitBaseMs * 2 ** attempt) / 2 +
          backoffMs(attempt, rateLimitBaseMs / 2, 15_000)
        : backoffMs(attempt, baseMs, 15_000);
      await sleep(wait);
    }
  }
}

export async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

/**
 * Runs at most `max` calls at once, and fewer after a rate limit: each one halves the number of calls
 * at once (never below one), and every `max` successes in a row give one back.
 */
export class AdaptiveLimit {
  private active = 0;
  private streak = 0;
  private readonly waiting: (() => void)[] = [];
  /** Calls allowed at once right now */
  limit: number;
  /** Most calls that ran at once, for tests and logs */
  peak = 0;

  constructor(readonly max: number) {
    this.limit = Math.max(1, max);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    while (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    this.peak = Math.max(this.peak, this.active);
    try {
      const result = await fn();
      if (this.limit < this.max && ++this.streak >= this.max) {
        this.limit++;
        this.streak = 0;
      }
      return result;
    } catch (err) {
      if (isRateLimit(err)) {
        this.limit = Math.max(1, Math.floor(this.limit / 2));
        this.streak = 0;
      }
      throw err;
    } finally {
      this.active--;
      // Each woken call checks again; those that find no room wait again.
      for (let free = this.limit - this.active; free > 0 && this.waiting.length; free--)
        this.waiting.shift()!();
    }
  }
}
