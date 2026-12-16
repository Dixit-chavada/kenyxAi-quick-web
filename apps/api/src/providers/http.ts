import { ProviderError, providerHttpError } from '../errors.ts';

/** POSTs to a provider and maps every failure to a ProviderError. */
export async function providerFetch(
  provider: string,
  url: string,
  init: RequestInit,
  timeoutMs = 180_000,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    throw new ProviderError(
      'transient',
      timedOut ? `${provider} took too long to answer.` : `${provider} could not be reached.`,
      `${provider} ${timedOut ? 'timeout' : 'network error'}: ${String(err)}`,
    );
  }
  const body = await res.text();
  if (!res.ok) throw providerHttpError(provider, res.status, body);
  try {
    return JSON.parse(body);
  } catch {
    throw new ProviderError(
      'transient',
      `${provider} returned an unreadable response.`,
      `${provider} sent non-JSON: ${body.slice(0, 300)}`,
    );
  }
}

export const blob = (data: Buffer, type: string) => new Blob([new Uint8Array(data)], { type });
