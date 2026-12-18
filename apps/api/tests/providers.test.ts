import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadConfig } from '../src/config.ts';
import { ProviderError } from '../src/errors.ts';
import { createProviders, featureStatus } from '../src/providers/index.ts';
import { GeminiImage, OpenAiImage } from '../src/providers/image.ts';
import { AnthropicResearch } from '../src/providers/research.ts';
import { OpenAiStt } from '../src/providers/stt.ts';
import { AnthropicText, OpenAiText } from '../src/providers/text.ts';
import { AnthropicLatin, keepsFacts, looksUnwritten, needsLatin, toLatin } from '../src/providers/latin.ts';
import { typed } from '../src/providers/typed.ts';
import type { TransliterationProvider } from '../src/providers/types.ts';
import { withRetry } from '../src/retry.ts';

// The real adapters talk to a local server that answers in each provider's documented format.

interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}
let server: Server;
let base: string;
let seen: Seen[] = [];
let answer: (n: number) => { status?: number; type?: string; body: string };

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({ url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString('latin1') });
      const a = answer(seen.length);
      res.writeHead(a.status ?? 200, { 'content-type': a.type ?? 'application/json' }).end(a.body);
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  seen = [];
});

const json = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body) });
const audio = { data: Buffer.from('fLaC'), mimeType: 'audio/webm;codecs=opus', filename: 'a.webm' };
const schema = z.object({ name: z.string() });
const ask = { task: 'demo', system: 'SYSTEM', user: 'USER', schema };

describe('speech-to-text adapters', () => {
  it('OpenAI', async () => {
    answer = () => json({ text: ' નમસ્તે hello ', languages: [{ code: 'gu' }, { code: 'en' }] });
    const r = await new OpenAiStt('key', undefined, undefined, base).transcribe(audio);
    expect(r).toMatchObject({ text: 'નમસ્તે hello', language: 'gu,en' });
    expect(seen[0]).toMatchObject({ url: '/audio/transcriptions', headers: { authorization: 'Bearer key' } });
    expect(seen[0]!.body).toContain('Content-Type: audio/webm\r\n');
    expect(seen[0]!.body).toContain('gpt-transcribe');
    expect(seen[0]!.body).toContain('name="languages[]"');
  });

  it('OpenAI: told what a clip is about, it is given nothing of the meeting', async () => {
    answer = () => json({ text: 'ok' });
    const stt = new OpenAiStt('key', undefined, undefined, base);
    await stt.transcribe(audio);
    expect(seen[0]!.body).toContain('A business interview in Gujarati');
    expect(seen[0]!.body).toContain('name="keywords[]"');
    await stt.transcribe({ ...audio, about: 'One visitor says a name.' });
    expect(seen[1]!.body).toContain('One visitor says a name.');
    expect(seen[1]!.body).not.toMatch(/business interview|keywords|Next Business Owner/);
  });

  it('reports an unexpected answer instead of inventing text', async () => {
    answer = () => json({ something: 'else' });
    await expect(new OpenAiStt('key', undefined, undefined, base).transcribe(audio)).rejects.toMatchObject({
      kind: 'permanent',
    });
  });
});

describe('failure handling', () => {
  const call = () => new OpenAiStt('key', undefined, undefined, base).transcribe(audio);
  it.each([
    [401, 'config'],
    [429, 'transient'],
    [503, 'transient'],
    [400, 'permanent'],
  ])('maps HTTP %i to %s and keeps details private', async (status, kind) => {
    answer = () => json({ error: 'internal detail' }, status);
    const err = (await call().catch((e: unknown) => e)) as ProviderError;
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.kind).toBe(kind);
    expect(err.safeMessage).not.toContain('internal detail');
  });

  it('treats an unreachable server as temporary', async () => {
    const dead = new OpenAiStt('key', undefined, undefined, 'http://127.0.0.1:1');
    await expect(dead.transcribe(audio)).rejects.toMatchObject({ kind: 'transient' });
  });

  it('retries temporary errors only', async () => {
    answer = (n) => (n < 3 ? json({}, 503) : json({ text: 'ok' }));
    expect((await withRetry(call)).text).toBe('ok');
    expect(seen).toHaveLength(3);
    seen = [];
    answer = () => json({}, 401);
    await expect(withRetry(call)).rejects.toMatchObject({ kind: 'config' });
    expect(seen).toHaveLength(1);
  }, 30_000);
});

/** Server-sent events of one Claude message. */
function claude(blocks: object[], stop_reason = 'end_turn', stop_details: object | null = null) {
  const events: object[] = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 0 },
      },
    },
  ];
  blocks.forEach((b, index) => {
    const text = (b as { text?: string }).text;
    events.push({
      type: 'content_block_start',
      index,
      content_block: text === undefined ? b : { type: 'text', text: '' },
    });
    if (text !== undefined)
      events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } });
    events.push({ type: 'content_block_stop', index });
  });
  events.push({
    type: 'message_delta',
    delta: { stop_reason, stop_details, stop_sequence: null },
    usage: { output_tokens: 7 },
  });
  events.push({ type: 'message_stop' });
  const body = events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
  return { type: 'text/event-stream', body };
}

describe('AI text adapters', () => {
  it('Claude: structured output with usage', async () => {
    answer = () => claude([{ type: 'text', text: '{"name":"Prime"}' }]);
    const r = await new AnthropicText('key', undefined, base).generate(ask);
    expect(r).toEqual({ output: { name: 'Prime' }, usage: { inputTokens: 12, outputTokens: 7 } });
    const body = JSON.parse(seen[0]!.body);
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      system: 'SYSTEM',
      stream: true,
      fallbacks: 'default',
    });
    expect(body.output_config.format.type).toBe('json_schema');
    expect(seen[0]!.headers.authorization).toBe('Bearer key');
  });

  it('Claude: refusal, truncation, wrong shape and overload', async () => {
    const ai = new AnthropicText('key', undefined, base);
    answer = () => claude([], 'refusal', { type: 'refusal', category: 'cyber' });
    await expect(ai.generate(ask)).rejects.toMatchObject({ kind: 'refused' });
    answer = () => claude([{ type: 'text', text: '{"na' }], 'max_tokens');
    await expect(ai.generate(ask)).rejects.toMatchObject({ kind: 'permanent' });
    answer = () => claude([{ type: 'text', text: '{"wrong":1}' }]);
    await expect(ai.generate(ask)).rejects.toMatchObject({ kind: 'transient' });
    answer = () => json({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }, 529);
    await expect(ai.generate(ask)).rejects.toMatchObject({ kind: 'transient' });
  });

  it('OpenAI: structured output without storing the content', async () => {
    const content = [{ type: 'output_text', text: '{"name":"Prime"}', annotations: [] }];
    answer = () =>
      json({
        id: 'r1',
        object: 'response',
        status: 'completed',
        output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content }],
        usage: { input_tokens: 3, output_tokens: 4 },
      });
    const r = await new OpenAiText('key', undefined, base).generate(ask);
    expect(r).toEqual({ output: { name: 'Prime' }, usage: { inputTokens: 3, outputTokens: 4 } });
    expect(JSON.parse(seen[0]!.body)).toMatchObject({ store: false, instructions: 'SYSTEM' });
  });

  it('Claude research keeps only claims from pages the search returned', async () => {
    const claim = (url: string, identity_signals: string[]) => ({
      url,
      title: 't',
      field: 'description',
      claim: 'Makes gears',
      confidence: 'high',
      conflict: 'none',
      identity_signals,
    });
    const found = {
      type: 'web_search_result',
      url: 'https://prime.example',
      title: 't',
      encrypted_content: 'x',
      page_age: null,
    };
    const claims = [
      claim('https://prime.example', ['name', 'city']),
      claim('https://prime.example', ['name']),
      claim('https://invented.example', ['name', 'city']),
    ];
    answer = () =>
      claude([
        { type: 'web_search_tool_result', tool_use_id: 's1', content: [found] },
        { type: 'text', text: JSON.stringify({ claims }) },
      ]);
    const r = await new AnthropicResearch('key', undefined, base).searchBusiness({
      businessName: 'Prime',
      industry: null,
      locations: ['Rajkot'],
      ownerStatements: [],
    });
    expect(r.claims).toHaveLength(1);
    expect(r.claims[0]!.url).toBe('https://prime.example');
  });
});

describe('image adapters', () => {
  const input = { prompt: 'a lathe', aspectRatio: '16:9' as const };
  const b64 = Buffer.from('image').toString('base64');
  it('OpenAI', async () => {
    answer = () => json({ data: [{ b64_json: b64 }] });
    expect((await new OpenAiImage('key', undefined, base).generateImage(input)).data.toString()).toBe(
      'image',
    );
    expect(JSON.parse(seen[0]!.body)).toMatchObject({ prompt: 'a lathe', size: '1536x864', n: 1 });
  });
  it('Gemini', async () => {
    answer = () => json({ steps: [{ type: 'model_output', content: [{ type: 'image', data: b64 }] }] });
    expect((await new GeminiImage('key', undefined, base).generateImage(input)).data.toString()).toBe(
      'image',
    );
    expect(seen[0]!.headers['x-goog-api-key']).toBe('key');
  });
  it('fails clearly when no image comes back', async () => {
    answer = () => json({ steps: [{ type: 'model_output', content: [{ type: 'text' }] }] });
    await expect(new GeminiImage('key', undefined, base).generateImage(input)).rejects.toMatchObject({
      kind: 'permanent',
    });
  });
});

describe('provider selection', () => {
  it('leaves a feature off without a key and says what to configure', () => {
    const p = createProviders(loadConfig({ BUSINESS_RESEARCH: 'true' }));
    expect(p).toEqual({ stt: null, live: null, latin: null, text: null, image: null, research: null });
    expect(featureStatus(p.stt, 'Speech-to-text', 'OPENAI_API_KEY').message).toMatch(/OPENAI_API_KEY/);
  });
  it('uses OpenAI for speech and images and Claude for text', () => {
    const p = createProviders(loadConfig({ OPENAI_API_KEY: 'k', ANTHROPIC_API_KEY: 'k' }));
    expect(Object.values(p).map((x) => x?.name ?? null)).toEqual([
      'openai',
      'openai',
      'anthropic',
      'anthropic',
      'openai',
      null,
    ]);
    expect(p.live?.model).toBe('gpt-live-transcribe');
    expect(p.latin?.model).toBe('claude-haiku-5-5');
    expect(createProviders(loadConfig({ ANTHROPIC_API_KEY: 'k', LATIN_SCRIPT: 'false' })).latin).toBeNull();
  });
  it('turns live text off only when asked to', () => {
    const p = createProviders(loadConfig({ OPENAI_API_KEY: 'k', LIVE_STT: 'false' }));
    expect(p.live).toBeNull();
    expect(p.stt?.name).toBe('openai');
  });
  it('searches public pages only when switched on', () => {
    const p = createProviders(loadConfig({ ANTHROPIC_API_KEY: 'k', BUSINESS_RESEARCH: 'true' }));
    expect(p.research?.name).toBe('anthropic');
    expect(p.stt).toBeNull();
  });
});

describe('transcript in English letters', () => {
  const message = (text: string, stop_reason = 'end_turn') =>
    json({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'text', text }],
      stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 40, output_tokens: 9 },
    });
  const gujlish = (text: string) => JSON.stringify({ latin: text });
  const fake = (answers: string[], notes: (string | undefined)[] = []): TransliterationProvider => ({
    name: 'fake',
    model: 'fake',
    toLatin: async (_text, _context, isStrict) => {
      notes.push(isStrict);
      return { text: answers.shift() ?? '', usage: { inputTokens: 1, outputTokens: 1 } };
    },
  });

  it('asks Claude Haiku to transliterate, not translate, with context', async () => {
    answer = () => message(gujlish('Maru naam Ramesh Patel chhe.'));
    const writer = new AnthropicLatin('key', undefined, undefined, base);
    const r = await writer.toLatin('મારું નામ રમેશ પટેલ છે.', ['Tamaru naam shu chhe?']);
    expect(r).toEqual({ text: 'Maru naam Ramesh Patel chhe.', usage: { inputTokens: 40, outputTokens: 9 } });
    const body = JSON.parse(Buffer.from(seen[0]!.body, 'latin1').toString('utf8'));
    expect(body).toMatchObject({
      model: 'claude-haiku-5-5',
      thinking: { type: 'disabled' },
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(body.system).toMatch(/Transliterate, never translate/);
    expect(body.system).toMatch(/banaviye chhiye/);
    expect(body.system).toMatch(/Next Business Owner/);
    expect(body.messages[0].content).toContain('Tamaru naam shu chhe?');
    expect(body.messages[0].content).toContain('રમેશ પટેલ');
  });

  it('sends the stricter instruction and the effort', async () => {
    answer = () => message(gujlish('Ame machines banaviye chhiye.'));
    await new AnthropicLatin('key', undefined, 'low', base).toLatin(
      'બનાવીએ છીએ',
      [],
      'Your previous answer still contained X',
    );
    const body = JSON.parse(Buffer.from(seen[0]!.body, 'latin1').toString('utf8'));
    expect(body.output_config.effort).toBe('low');
    expect(body.system).toMatch(/previous answer still contained/);
  });

  it('reports a refused or broken answer', async () => {
    answer = () => message('', 'refusal');
    const writer = new AnthropicLatin('key', undefined, undefined, base);
    await expect(writer.toLatin('નમસ્તે', [])).rejects.toMatchObject({ kind: 'permanent' });
    answer = () => message('not json');
    await expect(writer.toLatin('નમસ્તે', [])).rejects.toBeInstanceOf(ProviderError);
  });

  it('starts sentences with a capital letter', async () => {
    const r = await toLatin(
      fake(['maru naam Ramesh chhe. ame machines banaviye chhiye.\nnext line']),
      'મારું નામ',
    );
    expect(r.text).toBe('Maru naam Ramesh chhe. Ame machines banaviye chhiye.\nNext line');
  });

  it('notices text that is not the plain typed spelling', () => {
    // What Claude Haiku answered for "I'm a CNC અને VMC machines बनावીએ છીએ" in a real run.
    expect(looksUnwritten("I'm a CNC and VMC machines banavIe chhIe")).toBe(true);
    expect(looksUnwritten('Ame machines બનાવીએ chhiye')).toBe(true);
    expect(looksUnwritten('Mera naam बताओ')).toBe(true);
    expect(looksUnwritten('Mārū nām Ramesh')).toBe(true);
    for (const fine of [
      'Maru naam Ramesh Patel chhe. Mara business nu naam Prime Engineering chhe.',
      'Ame CNC ane VMC machines banaviye chhiye.',
      'Mera naam Amit Shah hai, hum iPhone cases eBay par bechte hai.',
      'Next Business Owner.',
    ])
      expect(looksUnwritten(fine)).toBe(false);
  });

  it('asks again, more strictly, and otherwise keeps what was said', async () => {
    const notes: (string | undefined)[] = [];
    const said = "I'm a CNC અને VMC machines बनावીએ છીએ";
    const writer = fake(
      ["I'm a CNC and VMC machines banavIe chhIe", 'Ame CNC ane VMC machines banaviye chhiye.'],
      notes,
    );
    expect(await toLatin(writer, said)).toMatchObject({
      text: 'Ame CNC ane VMC machines banaviye chhiye.',
      written: true,
    });
    expect(notes[0]).toBeUndefined();
    expect(notes[1]).toMatch(/previous answer still contained/);
    // Still not usable: the instant transliteration, never Indian script.
    expect(await toLatin(fake(['banavIe chhIe', 'બનાવીએ chhiye']), said)).toMatchObject({
      text: typed(said),
      written: false,
    });
  });

  it('asks once more for English spelling of English words, then corrects them itself', async () => {
    const notes: (string | undefined)[] = [];
    const said = 'અમે ગૂગલ અને વેબસાઇટ પર માર્કેટિંગ કરીએ છીએ';
    const first = await toLatin(
      fake(
        [
          'Ame gugal ane vebsait par marketing kariye chhiye',
          'Ame google ane website par marketing kariye chhiye',
        ],
        notes,
      ),
      said,
    );
    expect(first.text).toBe('Ame Google ane website par marketing kariye chhiye');
    expect(notes[1]).toMatch(/gugal → Google, vebsait → website/);
    // Still phonetic after asking: corrected from the word list.
    const second = await toLatin(fake(['Ame gugal ane vebsait par', 'Ame gugal ane vebsait par']), said);
    expect(second).toMatchObject({ text: 'Ame Google ane website par', written: true });
  });

  it('passes English letters through and keeps every number and the marker', async () => {
    expect(needsLatin('Maru naam Ramesh chhe')).toBe(false);
    expect(needsLatin('મારો નંબર 98765 43210 છે')).toBe(true);
    expect(needsLatin('मेरा नाम')).toBe(true);
    const calls = fake([]);
    expect(await toLatin(calls, 'Maro number nav aath saat chha paanch char tran be ek shunya chhe')).toEqual(
      {
        text: 'Maro number 9876543210 chhe',
        written: false,
        usage: { inputTokens: 0, outputTokens: 0 },
      },
    );

    expect(keepsFacts('મારો નંબર ૯૮૭૬૫ ૪૩૨૧૦ છે', 'Maro number 98765-43210 chhe.')).toBe(true);
    const spoken = 'મારો નંબર નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે';
    expect(keepsFacts(spoken, 'Maro number nav aath saat chha paanch char tran be ek shunya chhe')).toBe(
      true,
    );
    expect(keepsFacts(spoken, 'Maro number 9876543210 chhe')).toBe(true);
    expect(keepsFacts(spoken, 'Maro number 987654321 chhe')).toBe(false);
    expect(keepsFacts('નેક્સ્ટ બિઝનેસ ઓનર', 'Next Business Owner')).toBe(true);
    expect(keepsFacts('નેક્સ્ટ બિઝનેસ ઓનર', 'Next owner')).toBe(false);

    // A wrong number is asked again; the second answer keeps it, joined into one number.
    const r = await toLatin(
      fake(['Maro number 1234 chhe.', 'Maro number 98765 43210 chhe.']),
      'મારો નંબર 98765 43210 છે',
    );
    expect(r).toEqual({
      text: 'Maro number 9876543210 chhe.',
      written: true,
      usage: { inputTokens: 2, outputTokens: 2 },
    });
    // A number that looks wrong is asked for exactly as transcribed (here a misheard "છે" became a 6).
    const notes: (string | undefined)[] = [];
    const misheard = 'मारो मोबाइल नंबर નવ આઠ સાત छह पाँच चार तीन બે एक शून्य छह';
    const asHeard = await toLatin(
      fake(['Maro mobile number 9876543210 chhe', 'Maro mobile number 98765432106'], notes),
      misheard,
    );
    expect(asHeard).toMatchObject({ text: 'Maro mobile number 98765432106', written: true });
    expect(notes[1]).toMatch(/exactly as transcribed.*98765432106/);
    expect(asHeard.numbersDiffer).toBeUndefined();
    // Two answers with another number: shown in English letters, with the numbers to check.
    expect(
      await toLatin(fake(['Maro number 1 chhe.', 'Maro number 2 chhe.']), 'મારો નંબર 98765 43210 છે'),
    ).toEqual({
      text: 'Maro number 2 chhe.',
      written: true,
      numbersDiffer: true,
      usage: { inputTokens: 2, outputTokens: 2 },
    });
    // Indian script left as well: the instant transliteration, with the number as heard.
    expect(await toLatin(fake(['Maro number 1 છે.', 'મારો 2']), 'મારો નંબર 98765 43210 છે')).toMatchObject({
      text: 'Maro number 9876543210 chhe',
      written: false,
    });
  });
});
