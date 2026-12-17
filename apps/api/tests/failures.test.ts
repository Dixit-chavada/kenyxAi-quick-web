import { businessDataOf, isDateTitle, placeOf, softwareInfoOf } from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import { describeError, providerHttpError } from '../src/errors.ts';
import { explainFailure, photosFailure } from '../src/failures.ts';

describe('explainFailure', () => {
  const cases: [string, Parameters<typeof explainFailure>[0], string, string | null][] = [
    [
      'Anthropic without credit',
      {
        code: 'PROVIDER_PERMANENT',
        safe: 'Claude could not process this request.',
        technical:
          'ProviderError: Claude HTTP 400: 400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}\n    at anthropicError (text.ts:15)',
      },
      'The AI service (Claude) has no credit left.',
      'Add credit to the Anthropic account, then try again.',
    ],
    [
      'OpenAI quota used up during a transcription',
      {
        code: 'PROVIDER_TRANSIENT',
        safe: 'OpenAI is temporarily unavailable or busy.',
        technical:
          'OpenAI HTTP 429: {"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}',
        kind: 'TRANSCRIPTION',
      },
      'The transcription service (OpenAI) has no credit left.',
      'Add credit to the OpenAI account, then try again.',
    ],
    [
      'a rate limit',
      { safe: 'Claude is temporarily unavailable or busy.', technical: 'Claude HTTP 429: rate_limit_error' },
      'The AI service (Claude) received too many requests at once.',
      'Wait a few minutes, then try again.',
    ],
    [
      'an overloaded provider',
      { safe: 'Claude is temporarily unavailable or busy.', technical: 'Claude HTTP 529: overloaded_error' },
      'The AI service (Claude) was busy or unavailable.',
      'Wait a few minutes, then try again.',
    ],
    [
      'a timeout',
      {
        safe: 'OpenAI could not be reached.',
        technical: 'OpenAI network error: TimeoutError: The operation was aborted due to timeout',
        kind: 'TRANSCRIPTION',
      },
      'The transcription service (OpenAI) took too long to answer.',
      'Try again.',
    ],
    [
      'no network',
      { safe: 'Claude could not be reached.', technical: 'Error: getaddrinfo ENOTFOUND api.anthropic.com' },
      'The server could not reach the AI service (Claude).',
      'Check the server’s internet connection, then try again.',
    ],
    [
      'a request schema the provider refused',
      {
        safe: 'Claude could not process this request.',
        technical:
          'Claude HTTP 400: 400 {"type":"error","error":{"type":"invalid_request_error","message":"output_config.format.schema: For \'integer\' type, property \'maximum\' is not supported"}}',
      },
      'The AI service (Claude) refused the format of the request.',
      'This needs a fix on the server; trying again will not help. The server log has the details.',
    ],
    [
      'an answer that did not validate',
      { code: 'PROVIDER_TRANSIENT', safe: 'The AI answer did not match the required format.' },
      'The AI service gave an answer that could not be used.',
      'Try again; it usually works the next time.',
    ],
    [
      'a missing key',
      { code: 'TEXT_AI_NOT_CONFIGURED', safe: 'The AI text provider is not set up on the server.' },
      'The AI text provider is not set up on the server.',
      'Ask an administrator to add the API key in the server settings, then try again.',
    ],
    [
      'an unexpected error, whose stack mentions timers',
      {
        code: 'INTERNAL_ERROR',
        safe: 'Something went wrong while processing. You can retry.',
        technical:
          "TypeError: Cannot read properties of undefined (reading 'x')\n    at listOnTimeout (node:internal/timers:581:17)",
      },
      'Something unexpected went wrong on the server.',
      'Try again. If it happens again, the server log has the cause.',
    ],
    [
      'a message of our own',
      { code: 'NO_AUDIO', safe: 'The saved audio is no longer available.' },
      'The saved audio is no longer available.',
      null,
    ],
    ['nothing stored', {}, 'The reason was not recorded.', null],
  ];
  it.each(cases)('%s', (_name, cause, reason, action) => {
    expect(explainFailure(cause)).toEqual({ reason, action });
  });

  it('never repeats a secret or request id from a safe message', () => {
    const f = explainFailure({ safe: 'Failed with key sk-ant-api03-abcdefgh and request_id req_011abcdef' });
    expect(f.reason).not.toMatch(/sk-ant|req_011/);
  });
});

describe('provider errors', () => {
  it('treats an account without credit as something retrying cannot fix', () => {
    const err = providerHttpError('Claude', 400, '{"error":{"message":"Your credit balance is too low"}}');
    expect(describeError(err)).toMatchObject({
      transient: false,
      safe: 'Claude has no credit left. Add credit to the Anthropic account, then try again.',
    });
    expect(
      describeError(providerHttpError('OpenAI', 429, '{"error":{"code":"insufficient_quota"}}')).transient,
    ).toBe(false);
    // Our request schema refused: a fault in the app, stated as such and not retried.
    const schema = describeError(
      providerHttpError(
        'Claude',
        400,
        '{"error":{"message":"output_config.format.schema: maximum is not supported"}}',
      ),
    );
    expect(schema).toMatchObject({ transient: false, safe: expect.stringMatching(/refused the format/) });
    expect(explainFailure({ safe: schema.safe }).reason).toBe(
      'The AI service (Claude) refused the format of the request.',
    );
    // Busy is still retried.
    expect(
      describeError(providerHttpError('OpenAI', 429, '{"error":{"code":"rate_limit_exceeded"}}')).transient,
    ).toBe(true);
  });
});

describe('placeOf', () => {
  it.each([
    [['Rajkot'], 'Rajkot'],
    [['Rajkot, Gujarat'], 'Rajkot'],
    [['Plot 12, Metoda GIDC, Rajkot, Gujarat'], 'Metoda GIDC, Rajkot'],
    [['Near bus stand, Lunawada'], 'Lunawada'],
    [['Shop no. 4, opp. Jalaram temple, Gondal Road, Rajkot - 360002'], 'Gondal Road, Rajkot'],
    [['We supply to every district in the whole state'], null],
    [[], null],
    [[42, 'Surat'], 'Surat'],
    [['Metoda GIDC', 'Rajkot'], 'Metoda GIDC, Rajkot'],
    [['Rajkot', 'Surat', 'Ahmedabad'], 'Rajkot, Surat'],
    [['Gujarat', 'Morbi'], 'Morbi'],
  ])('%j gives %j', (locations, place) => {
    expect(placeOf(locations as unknown[])).toBe(place);
  });
});

describe('isDateTitle', () => {
  it.each([
    ['Meeting, 16 Dec 2026, 3:11 pm', true],
    ['Meeting, 16 Dec 2026, 3:11 pm', true],
    ['Meeting 2026-12-16 09:08', true],
    ['Typed 2026-12-14 09:08', true],
    ['Meeting with Ramesh', false],
    ['Meeting 5 Jan', false],
    ['Mahisagar Dairy visit', false],
  ])('%s', (title, expected) => {
    expect(isDateTitle(title)).toBe(expected);
  });
});

describe('stored documents from earlier versions', () => {
  it('reads a software need of any older shape', () => {
    expect(softwareInfoOf(null)).toBeNull();
    expect(softwareInfoOf({ need: 'both' })).toEqual({
      need: 'both',
      confidence: null,
      evidence: [],
      source: 'ai',
      requirements: null,
    });
    const info = softwareInfoOf({
      need: 'nonsense',
      evidence: ['billing joie', { quote: 'stock', value: 'Stock', confidence: 'high' }],
      requirements: {
        problems: [{ title: 'Manual', detail: 'By hand' }],
        modules: ['Billing'],
        nice_to_have: ['SMS'],
      },
    })!;
    expect(info.need).toBe('website');
    expect(info.evidence.map((e) => e.quote)).toEqual(['billing joie', 'stock']);
    expect(info.requirements).toMatchObject({
      problems: ['Manual: By hand'],
      modules: [{ name: 'Billing', summary: '' }],
      roles: [],
      niceToHave: ['SMS'],
      generatedAt: '',
    });
  });

  it('fills business data fields added later', () => {
    const data = businessDataOf({ description: 'Dairy', locations: 'Lunawada', products_services: null });
    expect(data).toMatchObject({
      description: 'Dairy',
      industry: null,
      locations: ['Lunawada'],
      social_links: [],
    });
  });
});

describe('photos that could not be made', () => {
  it('says plainly when the image service has no credit, whatever the provider called it', () => {
    const plain = {
      reason: 'Photos could not be made: the image service has no credit.',
      action: 'Add credit, then make the photos again.',
    };
    for (const body of [
      '{"error":{"code":"insufficient_quota"}}',
      '{"error":{"type":"credit_balance_exhausted"}}',
      '{"error":{"code":"billing_not_active"}}',
    ]) {
      const safe = providerHttpError('OpenAI Images', 429, body).safeMessage;
      expect(safe).toContain('Add credit to the OpenAI account');
      expect(photosFailure([safe, safe])).toEqual(plain);
    }
    expect(photosFailure([])).toBeNull();
    expect(photosFailure(['OpenAI Images is temporarily unavailable or busy.'])).toEqual({
      reason: 'Photos could not be made: the image service was busy or unavailable.',
      action: 'Wait a few minutes, then make the photos again.',
    });
  });
});
