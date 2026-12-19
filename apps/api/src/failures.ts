import type { MeetingFailure } from '@kenyx/shared';

/**
 * Why something failed, in plain words for the team, and what they can do about it.
 *
 * The input is what a failed job stored: our own code, our own safe message and, when there is one,
 * the technical error (backend only). The technical error is only matched against known patterns;
 * none of its text ever reaches the answer, so keys, request ids and stack traces stay in the server.
 */
export interface Cause {
  code?: string | null;
  safe?: string | null;
  technical?: string | null;
  /** The job that failed: a transcription names the transcription service rather than "the AI". */
  kind?: string | null;
}

interface Service {
  /** "The AI service (Claude)" */
  name: string;
  /** Where credit and keys are managed */
  account: string | null;
}

function serviceOf(text: string, kind?: string | null): Service {
  // Claude writes text, also during a transcription (English letters); OpenAI there means speech-to-text.
  if (/\b(?:claude|anthropic)\b/i.test(text))
    return { name: 'The AI service (Claude)', account: 'Anthropic' };
  if (kind === 'IMAGE')
    return {
      name: 'The image service',
      account: /\bgemini\b/i.test(text) ? 'Google AI' : /\bopenai\b/i.test(text) ? 'OpenAI' : null,
    };
  const what = kind === 'TRANSCRIPTION' ? 'The transcription service' : 'The AI service';
  if (/\bopenai\b/i.test(text)) return { name: `${what} (OpenAI)`, account: 'OpenAI' };
  if (/\bimage provider\b/i.test(text)) return { name: 'The image service', account: null };
  return { name: what, account: null };
}

const account = (s: Service) => (s.account ? `the ${s.account} account` : 'the account at the provider');
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Known causes, most specific first. `test` sees the code, the safe message and the technical error. */
const RULES: {
  test: RegExp;
  /** Only the technical error and the code, never the safe message, can show it */
  technicalOnly?: boolean;
  explain: (s: Service, safe: string | null) => MeetingFailure;
}[] = [
  {
    test: /\brecording was cancelled\b/i,
    explain: () => ({ reason: 'The recording was cancelled.', action: null }),
  },
  {
    test: /credit balance is too low|insufficient_quota|credit_balance_exhausted|billing_not_active|exceeded your current quota|billing_hard_limit|no credit left|\bHTTP 402\b|payment required/i,
    explain: (s) => ({
      reason: `${s.name} has no credit left.`,
      action: `Add credit to ${account(s)}, then try again.`,
    }),
  },
  {
    test: /rejected the configured credentials|invalid x-api-key|invalid_api_key|incorrect api key|authentication_error|permission_error|\bHTTP 40[13]\b/i,
    explain: (s) => ({
      reason: `${s.name} did not accept the API key.`,
      action: 'Ask an administrator to check the API key in the server settings, then try again.',
    }),
  },
  {
    test: /not set up on the server|provider missing|_NOT_CONFIGURED\b/i,
    explain: (_s, safe) => ({
      reason: safe && /not set up/i.test(safe) ? safe : 'A service this needs is not set up on the server.',
      action: 'Ask an administrator to add the API key in the server settings, then try again.',
    }),
  },
  {
    // The provider refused the shape of our request: a fault in the app, not in the meeting.
    test: /(?:HTTP 400|invalid_request_error)[\s\S]*(?:schema|output_config|output_format|response_format|json_schema)|refused the format of the request/i,
    explain: (s) => ({
      reason: `${s.name} refused the format of the request.`,
      action: 'This needs a fix on the server; trying again will not help. The server log has the details.',
    }),
  },
  {
    test: /rate_limit|rate limit|too many requests|\bHTTP 429\b/i,
    explain: (s) => ({
      reason: `${s.name} received too many requests at once.`,
      action: 'Wait a few minutes, then try again.',
    }),
  },
  {
    test: /took too long|timed? ?out|timeout|ETIMEDOUT/i,
    explain: (s) => ({ reason: `${s.name} took too long to answer.`, action: 'Try again.' }),
  },
  {
    test: /overloaded|temporarily unavailable or busy|\bHTTP 5\d\d\b/i,
    explain: (s) => ({
      reason: `${s.name} was busy or unavailable.`,
      action: 'Wait a few minutes, then try again.',
    }),
  },
  {
    test: /could not be reached|ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|network error|fetch failed|socket hang up/i,
    explain: (s) => ({
      reason: `The server could not reach ${lower(s.name)}.`,
      action: 'Check the server’s internet connection, then try again.',
    }),
  },
  {
    test: /declined this content|\brefusal\b/i,
    explain: () => ({
      reason: 'The AI declined to work with this text.',
      action: 'Check the transcript for anything that should not be there, then try again.',
    }),
  },
  {
    test: /too long to finish|max_tokens|max_output_tokens/i,
    explain: () => ({
      reason: 'The AI answer was too long to finish.',
      action: 'Split the meeting so that each owner has a shorter part, then try again.',
    }),
  },
  {
    test: /did not match the required format|unreadable answer|unusable answer|unexpected response|unreadable response|did not return an image|unreadable image/i,
    explain: (s) => ({
      reason: `${s.name} gave an answer that could not be used.`,
      action: 'Try again; it usually works the next time.',
    }),
  },
  {
    test: /ffmpeg/i,
    technicalOnly: true,
    explain: () => ({
      reason: 'The recording could not be prepared for transcription.',
      action: 'Ask an administrator to check that the server can process audio (ffmpeg), then try again.',
    }),
  },
  {
    test: /TOO_MANY_ATTEMPTS/,
    technicalOnly: true,
    explain: () => ({
      reason: 'Processing stopped unexpectedly several times.',
      action: 'Try again. If it stops again, the server log has the cause.',
    }),
  },
  {
    test: /could not process this request/i,
    explain: (s) => ({
      reason: `${s.name} refused the request.`,
      action: `Check ${account(s)} (credit and limits), then try again. The server log has the exact cause.`,
    }),
  },
  {
    test: /INTERNAL_ERROR|something went wrong while processing/i,
    explain: () => ({
      reason: 'Something unexpected went wrong on the server.',
      action: 'Try again. If it happens again, the server log has the cause.',
    }),
  },
];

/** Removes anything that could be a secret or an identifier, should one ever reach a safe message. */
export function scrub(text: string): string {
  return text
    .split('\n')[0]!
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{6,}/g, '[hidden]')
    .replace(/\b(?:req|msg|chatcmpl|resp)_[A-Za-z0-9]{6,}/g, '[hidden]')
    .replace(/\brequest[ _-]?id\b\S*\s*\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export function explainFailure(cause: Cause): MeetingFailure {
  const safe = cause.safe?.trim() ? scrub(cause.safe) : null;
  // Stack frames name files and timers ("listOnTimeout"), not the cause: only the messages count.
  const technical = (cause.technical ?? '')
    .split('\n')
    .filter((line) => !/^\s*at\s/.test(line))
    .join('\n');
  const inner = `${cause.code ?? ''}\n${technical}`;
  const all = `${inner}\n${safe ?? ''}`;
  const service = serviceOf(all, cause.kind);
  for (const rule of RULES) {
    if (rule.test.test(rule.technicalOnly ? inner : all)) return rule.explain(service, safe);
  }
  return { reason: safe ?? 'The reason was not recorded.', action: null };
}

/** Said when photos failed because the image service has no credit. */
export const PHOTOS_NO_CREDIT: MeetingFailure = {
  reason: 'Photos could not be made: the image service has no credit.',
  action: 'Add credit, then make the photos again.',
};

/**
 * Why a website's photos could not be made, from the safe messages its failed images stored, or null
 * when none failed. No credit is said plainly; any other cause is the first one found.
 */
export function photosFailure(errors: (string | null)[]): MeetingFailure | null {
  if (!errors.length) return null;
  const causes = errors.map((e) => explainFailure({ safe: e, kind: 'IMAGE' }));
  if (causes.some((c) => /no credit/i.test(c.reason))) return PHOTOS_NO_CREDIT;
  const first = causes[0]!;
  return {
    reason: `Photos could not be made: ${lower(first.reason).replace(/\.$/, '')}.`,
    action: first.action
      ? first.action.replace(/try again\.?$/i, 'make the photos again.')
      : 'Make the photos again.',
  };
}

/** Products without a photo that nothing went wrong with: the website was made when fewer were allowed. */
export const photosNeverMade = (count: number): MeetingFailure => ({
  reason: `${count} product${count === 1 ? ' has' : 's have'} no photo yet.`,
  action: 'Nothing failed: this website was made before every product got a photo.',
});

/** One line: the reason and what to do. */
export const failureText = (f: MeetingFailure) => (f.action ? `${f.reason} ${f.action}` : f.reason);
