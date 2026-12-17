// The AI accounts the app pays for (OpenAI and Anthropic), as administrators see them in Settings.

export const AI_PROVIDERS = ['openai', 'anthropic'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/**
 * working: the last answer was fine. no_credit: out of credit or a spending limit was reached.
 * key_invalid: the key was refused. rate_limited: too many requests for a while. unknown: not
 * checked yet, or an answer that says nothing about the account. not_configured: no key on the server.
 */
export const AI_ACCOUNT_STATUSES = [
  'working',
  'no_credit',
  'key_invalid',
  'rate_limited',
  'unknown',
  'not_configured',
] as const;
export type AiAccountStatus = (typeof AI_ACCOUNT_STATUSES)[number];

/** Spend in US dollars. `official` comes from the provider's cost report (needs an admin key). */
export interface AiSpendDto {
  source: 'official' | 'estimate';
  monthToDate: number;
  last30Days: number;
  /** When the figures were read */
  asOf: string;
}

/** One rate limit as the provider reported it with its answer; null parts were not sent. */
export interface AiLimitDto {
  limit: number | null;
  remaining: number | null;
  /** When it is full again */
  resetAt: string | null;
}

/** The rate limits in the headers of the last Check now's answer, only when the provider sent them. */
export interface AiLimitsDto {
  /** When they were read */
  at: string;
  requests: AiLimitDto | null;
  tokens: AiLimitDto | null;
}

export interface AiAccountDto {
  provider: AiProvider;
  /** "OpenAI", "Anthropic" */
  name: string;
  configured: boolean;
  /** The key, masked: "sk-…abcd". Never the key itself */
  keyHint: string | null;
  status: AiAccountStatus;
  /** One line about the status, in plain words */
  statusNote: string | null;
  /** When the status was last learned, from a check or from the app's own work */
  statusAt: string | null;
  statusFrom: 'check' | 'app' | null;
  lastCheckedAt: string | null;
  /** Check now is possible again from this time (at most one check in 30 seconds) */
  checkAvailableAt: string | null;
  limits: AiLimitsDto | null;
  /** What the account is used for in this app, in plain words */
  uses: string[];
  /** An admin key for the provider's cost report is set on the server */
  hasAdminKey: boolean;
  spend: AiSpendDto | null;
  /** Why the official figures could not be shown (the estimate is shown instead) */
  spendNote: string | null;
  /** Out of credit, key not accepted, or too many requests: shown at the top of the admin pages */
  alert: { level: 'bad' | 'warn'; message: string } | null;
}

export interface AiAccountsDto {
  accounts: AiAccountDto[];
}

export const AI_CHECK_INTERVAL_SECONDS = 30;
