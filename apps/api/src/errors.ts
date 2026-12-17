/** An error whose message is safe to show to the person using the app. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const badRequest = (message: string, code = 'INVALID_REQUEST') => new AppError(400, code, message);
export const conflict = (code: string, message: string) => new AppError(409, code, message);

export type ProviderErrorKind = 'transient' | 'permanent' | 'config' | 'refused';

/**
 * A failed call to an external provider. `message` is technical and stays in backend
 * logs; `safeMessage` is what people see.
 */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly safeMessage: string,
    technical: string,
  ) {
    super(technical.slice(0, 2000));
  }
  get code(): string {
    return `PROVIDER_${this.kind.toUpperCase()}`;
  }
}

/** Where credit for a provider is added, as people know it. */
const ACCOUNT: Record<string, string> = {
  Claude: 'Anthropic',
  OpenAI: 'OpenAI',
  'OpenAI Images': 'OpenAI',
  Gemini: 'Google AI',
};

export function providerHttpError(provider: string, status: number, body: string): ProviderError {
  const technical = `${provider} HTTP ${status}: ${body.slice(0, 500)}`;
  // No credit left: trying again cannot help until someone adds credit (Anthropic answers 400,
  // OpenAI 429 with insufficient_quota).
  if (
    status === 402 ||
    /credit balance is too low|insufficient_quota|credit_balance_exhausted|billing_not_active|exceeded your current quota|billing_hard_limit/i.test(
      body,
    )
  ) {
    return new ProviderError(
      'config',
      `${provider} has no credit left. Add credit to the ${ACCOUNT[provider] ?? provider} account, then try again.`,
      technical,
    );
  }
  // The provider refused the shape of our request (its JSON schema): a fault in the app, not the meeting.
  if (status === 400 && /output_config|output_format|response_format|json_schema|\bschema\b/i.test(body)) {
    return new ProviderError(
      'permanent',
      `${provider} refused the format of the request. This needs a fix on the server.`,
      technical,
    );
  }
  if (status === 401 || status === 403) {
    return new ProviderError(
      'config',
      `${provider} rejected the configured credentials. Ask an administrator to check the API key.`,
      technical,
    );
  }
  if (status === 408 || status === 409 || status === 429 || status >= 500) {
    return new ProviderError('transient', `${provider} is temporarily unavailable or busy.`, technical);
  }
  return new ProviderError('permanent', `${provider} could not process this request.`, technical);
}

/** Maps anything thrown during a job to a code, a safe message and a retry decision. */
export function describeError(err: unknown): {
  code: string;
  safe: string;
  technical: string;
  transient: boolean;
} {
  const technical = err instanceof Error ? (err.stack ?? err.message) : String(err);
  if (err instanceof ProviderError) {
    return { code: err.code, safe: err.safeMessage, technical, transient: err.kind === 'transient' };
  }
  if (err instanceof AppError) return { code: err.code, safe: err.message, technical, transient: false };
  return {
    code: 'INTERNAL_ERROR',
    safe: 'Something went wrong while processing. You can retry.',
    technical,
    transient: true,
  };
}
