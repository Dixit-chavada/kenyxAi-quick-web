import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { classifyAnswer, learnedFromError } from '../src/ai-status.ts';
import { metered } from '../src/context.ts';
import * as t from '../src/db/schema.ts';
import { providerHttpError } from '../src/errors.ts';
import { clearCaches, durationMs, estimateUsd, limitsOf, maskKey } from '../src/services/ai-accounts.ts';
import { Client, harness, type Harness } from './helpers.ts';

// Settings > AI accounts. No real provider is ever called: every answer below is a stub of fetch,
// shaped like the providers' documented answers.

const OPENAI_KEY = 'sk-proj-0123456789abcdefWXYZ';
const ANTHROPIC_KEY = 'sk-ant-api03-0123456789abcdef9876';

const OPENAI_NO_CREDIT = JSON.stringify({
  error: {
    message: 'You exceeded your current quota, please check your plan and billing details.',
    type: 'insufficient_quota',
    param: null,
    code: 'insufficient_quota',
  },
});
const OPENAI_EXHAUSTED = JSON.stringify({
  error: {
    message: 'Your organization has no prepaid credits remaining.',
    type: 'insufficient_quota',
    param: null,
    code: 'credit_balance_exhausted',
  },
});
const OPENAI_BAD_KEY = JSON.stringify({
  error: {
    message: 'Incorrect API key provided: sk-proj-****WXYZ.',
    type: 'invalid_request_error',
    param: null,
    code: 'invalid_api_key',
  },
});
const OPENAI_RATE = JSON.stringify({
  error: {
    message: 'Rate limit reached for requests per min. Please try again in 1s.',
    type: 'requests',
    param: null,
    code: 'rate_limit_exceeded',
  },
});
const ANTHROPIC_LOW = JSON.stringify({
  type: 'error',
  error: {
    type: 'invalid_request_error',
    message:
      'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
  },
  request_id: 'req_011',
});
const ANTHROPIC_AUTH = JSON.stringify({
  type: 'error',
  error: { type: 'authentication_error', message: 'invalid x-api-key' },
  request_id: 'req_012',
});

const answer = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('reading provider answers', () => {
  it('maps the documented error bodies to a plain status', () => {
    expect(classifyAnswer('openai', 429, OPENAI_NO_CREDIT).status).toBe('no_credit');
    expect(classifyAnswer('openai', 429, OPENAI_EXHAUSTED).status).toBe('no_credit');
    expect(classifyAnswer('openai', 401, OPENAI_BAD_KEY).status).toBe('key_invalid');
    expect(classifyAnswer('openai', 429, OPENAI_RATE).status).toBe('rate_limited');
    expect(classifyAnswer('openai', 200, '{}').status).toBe('working');
    expect(classifyAnswer('anthropic', 400, ANTHROPIC_LOW).status).toBe('no_credit');
    expect(classifyAnswer('anthropic', 401, ANTHROPIC_AUTH).status).toBe('key_invalid');
    expect(classifyAnswer('anthropic', 402, '{"type":"error","error":{"type":"billing_error"}}').status).toBe(
      'no_credit',
    );
    expect(
      classifyAnswer('anthropic', 529, '{"type":"error","error":{"type":"overloaded_error"}}').status,
    ).toBe('unknown');
    expect(classifyAnswer('anthropic', null, '').status).toBe('unknown');
    // The note never repeats the provider's message (it can hold part of the key).
    expect(classifyAnswer('openai', 401, OPENAI_BAD_KEY).note).not.toContain('sk-');
  });

  it('reads the errors the app itself raises', () => {
    expect(
      learnedFromError('openai', providerHttpError('OpenAI Images', 429, OPENAI_NO_CREDIT))?.status,
    ).toBe('no_credit');
    expect(
      learnedFromError('anthropic', providerHttpError('Claude', 400, `400 ${ANTHROPIC_LOW}`))?.status,
    ).toBe('no_credit');
    expect(learnedFromError('openai', providerHttpError('OpenAI', 429, OPENAI_RATE))?.status).toBe(
      'rate_limited',
    );
    // A server error or a timeout says nothing about the account.
    expect(learnedFromError('openai', providerHttpError('OpenAI', 503, 'busy'))).toBeNull();
    expect(learnedFromError('openai', new Error('timeout'))).toBeNull();
  });

  it('masks keys to the last four characters', () => {
    expect(maskKey(OPENAI_KEY)).toBe('sk-…WXYZ');
    expect(maskKey(ANTHROPIC_KEY)).toBe('sk-…9876');
    expect(maskKey('short')).toBe('…');
    expect(maskKey(undefined)).toBeNull();
  });

  it('estimates spend from list prices and works out what is left', () => {
    expect(
      estimateUsd('anthropic', 'claude-opus-5-5', {
        inputTokens: 1_000_000,
        outputTokens: 100_000,
        images: 0,
        audioSeconds: 0,
      }),
    ).toBeCloseTo(6);
    expect(
      estimateUsd('openai', 'gpt-transcribe', {
        inputTokens: 0,
        outputTokens: 0,
        images: 0,
        audioSeconds: 600,
      }),
    ).toBeCloseTo(0.045);
  });

  it('reads the documented rate-limit headers, and only those that were sent', () => {
    expect(durationMs('6m0s')).toBe(360_000);
    expect(durationMs('1s')).toBe(1000);
    expect(durationMs('20ms')).toBe(20);
    expect(durationMs('soon')).toBeNull();
    const now = Date.parse('2026-12-17T10:00:00Z');
    const openai = new Headers({
      'x-ratelimit-limit-requests': '3000',
      'x-ratelimit-remaining-requests': '2999',
      'x-ratelimit-reset-requests': '20ms',
      'x-ratelimit-limit-tokens': '1000000',
      'x-ratelimit-remaining-tokens': '999998',
      'x-ratelimit-reset-tokens': '6m0s',
    });
    expect(limitsOf('openai', openai, now)).toEqual({
      at: '2026-12-17T10:00:00.000Z',
      requests: { limit: 3000, remaining: 2999, resetAt: '2026-12-17T10:00:00.020Z' },
      tokens: { limit: 1_000_000, remaining: 999_998, resetAt: '2026-12-17T10:06:00.000Z' },
    });
    const anthropic = new Headers({
      'anthropic-ratelimit-requests-limit': '50',
      'anthropic-ratelimit-requests-remaining': '49',
      'anthropic-ratelimit-requests-reset': '2026-12-17T10:00:01Z',
    });
    expect(limitsOf('anthropic', anthropic, now)).toEqual({
      at: '2026-12-17T10:00:00.000Z',
      requests: { limit: 50, remaining: 49, resetAt: '2026-12-17T10:00:01.000Z' },
      tokens: null,
    });
    expect(limitsOf('openai', new Headers(), now)).toBeNull();
  });
});

describe('Settings > AI accounts', () => {
  let h: Harness;
  let admin: Client;
  let operator: Client;
  let tenantId: string;

  beforeAll(async () => {
    h = await harness({ OPENAI_API_KEY: OPENAI_KEY, ANTHROPIC_API_KEY: ANTHROPIC_KEY });
    admin = await Client.signUp(h, 'Aia', false);
    operator = await admin.addUser('OPERATOR', 'op.aia@example.com');
    tenantId = (await h.ctx.db.system.select().from(t.tenants))[0]!.id;
  });
  afterAll(() => h.close());
  afterEach(() => {
    vi.restoreAllMocks();
    clearCaches();
  });

  it('is for administrators only', async () => {
    const none = new Client(h);
    expect((await none.fails('GET', '/api/admin/ai-accounts')).status).toBe(401);
    expect((await none.fails('POST', '/api/admin/ai-accounts/openai/check')).status).toBe(401);
    expect((await operator.fails('GET', '/api/admin/ai-accounts')).status).toBe(403);
    expect((await operator.fails('POST', '/api/admin/ai-accounts/openai/check')).status).toBe(403);
  });

  it('shows both accounts with masked keys and calls no provider to do so', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await admin.raw('GET', '/api/admin/ai-accounts');
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(OPENAI_KEY);
    expect(res.body).not.toContain(ANTHROPIC_KEY);
    const { accounts } = res.json();
    expect(accounts.map((a: { provider: string }) => a.provider)).toEqual(['openai', 'anthropic']);
    expect(accounts[0]).toMatchObject({
      configured: true,
      keyHint: 'sk-…WXYZ',
      status: 'unknown',
      hasAdminKey: false,
      spend: { source: 'estimate' },
    });
    expect(accounts[0].uses).toContain('Photos for the websites');
    expect(accounts[1].uses).toContain('Writing the websites and the demo software');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('checks an account with one cheap call, at most once in 30 seconds', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer(429, OPENAI_NO_CREDIT));
    const checked = await admin.ok('POST', '/api/admin/ai-accounts/openai/check');
    expect(checked).toMatchObject({ status: 'no_credit', statusFrom: 'check', alert: { level: 'bad' } });
    expect(checked.lastCheckedAt).toBeTruthy();
    expect(checked.checkAvailableAt).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toBe('https://api.openai.com/v1/embeddings');
    expect(JSON.parse(String(init!.body))).toEqual({ model: 'text-embedding-3-small', input: 'ok' });

    const again = await admin.fails('POST', '/api/admin/ai-accounts/openai/check');
    expect(again).toEqual({ status: 429, code: 'CHECK_TOO_SOON' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // The other account has its own limit.
    fetchSpy.mockResolvedValue(answer(401, ANTHROPIC_AUTH));
    const claude = await admin.ok('POST', '/api/admin/ai-accounts/anthropic/check');
    expect(claude.status).toBe('key_invalid');
    const [aUrl, aInit] = fetchSpy.mock.calls[1]!;
    expect(String(aUrl)).toBe('https://api.anthropic.com/v1/messages');
    expect(JSON.parse(String(aInit!.body))).toMatchObject({ max_tokens: 1 });

    // Audited, without any secret.
    const log = await admin.ok('GET', '/api/admin/audit');
    expect(log.map((a: { action: string }) => a.action)).toContain('ai_account.checked');
    const rows = await h.ctx.db.system.select().from(t.auditLogs);
    expect(JSON.stringify(rows)).not.toMatch(/sk-proj|sk-ant/);
  });

  it('learns from the app’s own calls, without changing them', async () => {
    const provider = { name: 'openai', model: 'gpt-image-2.6-flare' };
    const target = { tenantId, operation: 'generate_image' };
    const failure = providerHttpError('OpenAI Images', 429, OPENAI_EXHAUSTED);
    await h.ctx.db.system.update(t.aiAccounts).set({ status: 'working', statusFrom: null, statusAt: null });
    await expect(
      metered(
        h.ctx,
        provider,
        target,
        () => Promise.reject(failure),
        () => ({ images: 1 }),
      ),
    ).rejects.toBe(failure);
    let [openai] = (await admin.ok('GET', '/api/admin/ai-accounts')).accounts;
    expect(openai).toMatchObject({ status: 'no_credit', statusFrom: 'app' });

    // A change of state is written at once; the same state again at most once a minute.
    const result = await metered(
      h.ctx,
      provider,
      target,
      async () => 'image',
      () => ({ images: 1 }),
    );
    expect(result).toBe('image');
    [openai] = (await admin.ok('GET', '/api/admin/ai-accounts')).accounts;
    expect(openai).toMatchObject({ status: 'working', statusFrom: 'app', alert: null });

    // Other providers (test stand-ins, Gemini) are not AI accounts of the app.
    await metered(
      h.ctx,
      { name: 'fake-text', model: 'x' },
      target,
      () => Promise.reject(failure),
      () => ({}),
    ).catch(() => undefined);
    [openai] = (await admin.ok('GET', '/api/admin/ai-accounts')).accounts;
    expect(openai.status).toBe('working');
  });

  it('reports the rate limits the provider sent with its answer', async () => {
    await h.ctx.db.system.update(t.aiAccounts).set({ lastCheckedAt: null });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"object":"list","data":[]}', {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-ratelimit-limit-requests': '3000',
          'x-ratelimit-remaining-requests': '2999',
          'x-ratelimit-reset-requests': '20ms',
        },
      }),
    );
    const checked = await admin.ok('POST', '/api/admin/ai-accounts/openai/check');
    expect(checked).toMatchObject({
      status: 'working',
      alert: null,
      limits: { requests: { limit: 3000, remaining: 2999 }, tokens: null },
    });
    // Without the headers, nothing is made up.
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer(200, { id: 'msg_1', type: 'message' }));
    const claude = await admin.ok('POST', '/api/admin/ai-accounts/anthropic/check');
    expect(claude).toMatchObject({ status: 'working', limits: null });
  });

  it('estimates spend from the app’s usage, and warns when an account is busy', async () => {
    await h.ctx.db.system.delete(t.providerUsage);
    await h.ctx.db.system.insert(t.providerUsage).values({
      tenantId,
      operation: 'website_content',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      success: true,
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      latencyMs: 1,
    });
    await h.ctx.db.system.update(t.aiAccounts).set({ status: 'rate_limited' });
    const [, anthropic] = (await admin.ok('GET', '/api/admin/ai-accounts')).accounts;
    expect(anthropic.spend).toMatchObject({ source: 'estimate', monthToDate: 6, last30Days: 6 });
    expect(anthropic.alert).toMatchObject({ level: 'warn' });
    expect(anthropic.alert.message).toMatch(/too many requests/);
  });
});

describe('official spend', () => {
  let h: Harness;
  let admin: Client;
  beforeAll(async () => {
    h = await harness({
      OPENAI_API_KEY: OPENAI_KEY,
      OPENAI_ADMIN_KEY: 'sk-admin-0123456789abcdefADMN',
      ANTHROPIC_API_KEY: ANTHROPIC_KEY,
      ANTHROPIC_ADMIN_KEY: 'sk-ant-admin01-0123456789abcdefADMN',
    });
    admin = await Client.signUp(h, 'Spend', false);
  });
  afterAll(() => h.close());
  afterEach(() => {
    vi.restoreAllMocks();
    clearCaches();
  });

  it('reads the providers’ cost reports with the admin keys, and keeps them for a while', async () => {
    const now = Date.now();
    const today = now - (now % 86_400_000);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.openai.com/v1/organization/costs'))
        return answer(200, {
          object: 'page',
          data: [
            {
              object: 'bucket',
              start_time: today / 1000,
              end_time: today / 1000 + 86_400,
              results: [
                {
                  object: 'organization.costs.result',
                  amount: { value: 1.25, currency: 'usd' },
                  line_item: null,
                },
                {
                  object: 'organization.costs.result',
                  amount: { value: 0.5, currency: 'usd' },
                  line_item: null,
                },
              ],
            },
          ],
          has_more: false,
          next_page: null,
        });
      if (url.startsWith('https://api.anthropic.com/v1/organizations/cost_report'))
        return answer(200, {
          data: [
            {
              starting_at: new Date(today).toISOString(),
              ending_at: new Date(today + 86_400_000).toISOString(),
              results: [{ amount: '250.5', currency: 'USD' }],
            },
          ],
          has_more: false,
          next_page: null,
        });
      throw new Error(`unexpected request ${url}`);
    });
    const res = await admin.raw('GET', '/api/admin/ai-accounts');
    expect(res.body).not.toMatch(/sk-admin|sk-ant-admin/);
    const [openai, anthropic] = res.json().accounts;
    expect(openai.spend).toMatchObject({ source: 'official', monthToDate: 1.75, last30Days: 1.75 });
    expect(anthropic.spend).toMatchObject({ source: 'official', monthToDate: 2.51, last30Days: 2.51 });
    expect(openai.hasAdminKey).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const headers = (i: number) => fetchSpy.mock.calls[i]![1]!.headers as Record<string, string>;
    const sent = [headers(0), headers(1)];
    expect(sent).toContainEqual({ Authorization: 'Bearer sk-admin-0123456789abcdefADMN' });
    expect(sent).toContainEqual(
      expect.objectContaining({ 'x-api-key': 'sk-ant-admin01-0123456789abcdefADMN' }),
    );

    await admin.ok('GET', '/api/admin/ai-accounts');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to the estimate when a cost report cannot be read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer(401, OPENAI_BAD_KEY));
    const [openai] = (await admin.ok('GET', '/api/admin/ai-accounts')).accounts;
    expect(openai.spend.source).toBe('estimate');
    expect(openai.spendNote).toMatch(/admin key/);
  });
});

describe('without keys', () => {
  it('says the accounts are not set up and checks nothing', async () => {
    const h = await harness();
    try {
      const admin = await Client.signUp(h, 'Bare', false);
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const { accounts } = await admin.ok('GET', '/api/admin/ai-accounts');
      expect(accounts.map((a: { status: string }) => a.status)).toEqual(['not_configured', 'not_configured']);
      expect(accounts[0]).toMatchObject({ keyHint: null, alert: null });
      expect(await admin.fails('POST', '/api/admin/ai-accounts/openai/check')).toEqual({
        status: 409,
        code: 'AI_ACCOUNT_NOT_CONFIGURED',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      await h.close();
    }
  });
});
