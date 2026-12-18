import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { LIVE_BYTES_PER_MS, LIVE_CLOSE, LIVE_STOP, type LiveMessage } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { typed } from '../src/providers/typed.ts';
import { LiveSession, type LiveOptions } from '../src/live/session.ts';
import { TurnCutter, type Turn } from '../src/live/turns.ts';
import { uncovered } from '../src/pipeline/transcription.ts';
import { OpenAiLive } from '../src/providers/live.ts';
import { buildServer } from '../src/server.ts';
import { FakeRealtime, frames, phrase, speech, words } from './fake-realtime.ts';
import { Client, harness, webmAudio, type Harness } from './helpers.ts';

// The real server and the real OpenAI adapter, talking to a local stand-in for OpenAI.

const KEY = 'sk-test-live-key';
let fake: FakeRealtime;
let h: Harness;
let base: string;
let admin: Client;
let logged: unknown[];
/** The periodic check that otherwise runs every five seconds. */
let tick: () => void;

async function listen(options: Partial<LiveOptions> = {}) {
  await h.app.close();
  const live = { retryBaseMs: 10, graceMs: 300, finishMs: 1500, ...options };
  h.app = await buildServer(h.ctx, { logger: false, live });
  await h.app.listen({ port: 0, host: '127.0.0.1' });
  base = `ws://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;
}
const cookieOf = (c: Client) => (c as unknown as { cookie: string }).cookie;

beforeEach(async () => {
  const sessions = new Set<LiveSession>();
  const push = LiveSession.prototype.push;
  vi.spyOn(LiveSession.prototype, 'push').mockImplementation(function (this: LiveSession, ms, pcm) {
    sessions.add(this);
    push.call(this, ms, pcm);
  });
  tick = () => sessions.forEach((s) => s.tick());

  fake = await FakeRealtime.start();
  h = await harness({}, { live: new OpenAiLive(KEY, undefined, undefined, undefined, fake.url) });
  logged = [];
  const note = (...a: unknown[]) => void logged.push(a);
  h.ctx.log = { info: note, warn: note, error: note };
  admin = await Client.signUp(h, 'Live');
  await listen();
});
afterEach(async () => {
  await h.close();
  await fake.close();
  vi.restoreAllMocks();
});

/** What the recorder does, without a browser. */
class Browser {
  readonly messages: LiveMessage[] = [];
  closed: number | null = null;
  /** "accepted", or the HTTP status of the refusal */
  readonly answer: Promise<string>;
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => this.messages.push(JSON.parse(d.toString())));
    ws.on('close', (code) => (this.closed = code));
    this.answer = new Promise((ok) => {
      ws.on('open', () => ok('accepted'));
      ws.on('unexpected-response', (_q, res) => {
        ok(String(res.statusCode));
        ws.terminate();
      });
      ws.on('error', (e) => ok(e.message));
    });
  }
  of<T extends LiveMessage['type']>(type: T) {
    return this.messages.filter((m) => m.type === type) as Extract<LiveMessage, { type: T }>[];
  }
  send(pcm: Buffer, fromMs = 0) {
    for (const f of frames(pcm, fromMs)) this.ws.send(f);
  }
  async until(check: () => unknown) {
    await vi.waitFor(() => expect(check()).toBeTruthy(), { timeout: 10_000, interval: 10 });
  }
  finals = () => this.of('final').map((m) => m.text);
  async stop() {
    this.ws.send(LIVE_STOP);
    await this.until(() => this.closed !== null);
  }
}

interface Meeting {
  path: string;
  recordingId: string;
  client: string;
}
async function start(): Promise<Meeting> {
  const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
  const path = `/api/meeting-sessions/${id}`;
  const started = await admin.ok('POST', `${path}/start`, {
    mimeType: 'audio/webm',
    consentConfirmed: true,
  });
  expect(started.live).toBe('stream');
  return { path, recordingId: started.recordingId, client: randomUUID() };
}
function connect(m: Meeting, o: { as?: Client; origin?: string | null } = {}) {
  const origin = o.origin === undefined ? 'http://localhost:3000' : o.origin;
  const url = `${base}${m.path}/live?recordingId=${m.recordingId}&client=${m.client}`;
  const headers = { cookie: cookieOf(o.as ?? admin), ...(origin && { origin }) };
  return new Browser(new WebSocket(url, { headers }));
}
async function join(m: Meeting) {
  const b = connect(m);
  await b.until(() => b.of('status').some((s) => s.state === 'live'));
  return b;
}
const stored = (m: Meeting) =>
  h.ctx.db.system
    .select()
    .from(t.transcriptSegments)
    .where(eq(t.transcriptSegments.recordingId, m.recordingId))
    .orderBy(t.transcriptSegments.startMs);
const storedText = async (m: Meeting) => (await stored(m)).map((r) => r.text).filter(Boolean);
/** Uploads the eight-second recording and opens the review. */
async function review(m: Meeting) {
  const upload = `${m.path}/recordings/upload-part?recordingId=${m.recordingId}&sequence=0`;
  await admin.ok('POST', upload, webmAudio());
  await admin.ok('POST', `${m.path}/stop`);
  await admin.ok('POST', `${m.path}/recordings/complete`, { recordingId: m.recordingId });
  await h.worker().drain();
  return admin.ok('GET', m.path);
}
const flat = (text: string) => text.replace(/\s+/g, ' ');
const INDIC = /[\u0900-\u097F\u0A80-\u0AFF]/u;

describe('text while people speak', () => {
  it('grows before the turn ends, becomes final once, and stays without a better second text', async () => {
    const m = await start();
    const b = await join(m);
    b.send(speech([{ word: 1 }, { word: 2 }, { word: 3 }]));
    await b.until(() => b.of('partial').at(-1)?.text === 'w1 w2');
    expect(fake.commits).toBe(0); // still speaking
    expect(b.finals()).toEqual([]);

    b.send(Buffer.concat([speech([{ word: 4 }, { silence: 1000 }]), phrase(10, 3)]), 600);
    await b.until(() => b.finals().length === 2);
    expect(b.finals()).toEqual([words(1, 4), words(10, 3)]);
    for (const p of b.of('partial')) expect([words(1, 4), words(10, 3)].join('|')).toContain(p.text);

    // The rest of the eight seconds is silent, then Stop.
    b.send(speech([{ silence: 4600 }]), 3400);
    await b.stop();
    expect(b.of('finished')).toHaveLength(1);
    expect(b.closed).toBe(1000);
    const s = await review(m);
    expect(s.status).toBe('REVIEW_READY');
    expect(flat(s.transcript.originalText)).toBe(`${words(1, 4)} ${words(10, 3)}`);
    expect(s.transcript.reviewedText).toBe(s.transcript.originalText);
    expect(s.transcript.provider).toBe('openai/gpt-live-transcribe');
    // Asked once for the whole recording; the empty answer changes nothing.
    expect(h.stt.calls).toHaveLength(1);
    // The submit gate: nothing but transcription has run.
    expect(h.text.requests).toHaveLength(0);
    expect(h.image.prompts).toHaveLength(0);
  });

  it('configures the session as documented and keeps the key and raw errors on the server', async () => {
    fake.outcome = () => 'fail';
    const b = await join(await start());
    const [c] = fake.conns;
    expect(c!.request.url).toBe('/v1/realtime?intent=transcription');
    expect(c!.request.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(c!.request.headers['openai-safety-identifier']).toMatch(/^[0-9a-f]{64}$/);
    const transcription = {
      model: 'gpt-live-transcribe',
      languages: ['gu', 'hi', 'en'],
      keywords: ['Next Business Owner'],
      prompt: expect.any(String),
    };
    const input = { format: { type: 'audio/pcm', rate: 24000 }, transcription, turn_detection: null };
    expect(c!.updates).toEqual([{ type: 'transcription', audio: { input } }]);

    b.send(phrase(1, 2));
    await b.until(() => b.of('lost').length);
    for (const secret of [KEY, 'secret', 'w1']) expect(JSON.stringify(logged)).not.toContain(secret);
    for (const secret of [KEY, 'secret']) expect(JSON.stringify(b.messages)).not.toContain(secret);
  });

  it('works without hints when the provider refuses one of them', async () => {
    fake.refuseHints = true;
    const b = await join(await start());
    b.send(phrase(1, 2));
    await b.until(() => b.finals().length === 1);
    expect(fake.conns).toHaveLength(1);
    expect(fake.conns[0]!.updates).toHaveLength(2);
  });

  it('puts finals that arrive out of order in spoken order', async () => {
    fake.delay = (n) => (n === 1 ? 300 : 0);
    const m = await start();
    const b = await join(m);
    b.send(Buffer.concat([phrase(1, 2), phrase(5, 2), phrase(9, 2)]));
    await b.until(() => b.finals().length === 3);
    expect(b.finals()).toEqual(['w5 w6', 'w9 w10', 'w1 w2']);
    await b.stop();
    h.stt.text = '';
    const s = await review(m);
    expect(flat(s.transcript.originalText)).toBe('w1 w2 w5 w6 w9 w10');
  });

  it('moves text to the right turn when it arrived before the previous turn was acknowledged', async () => {
    // The first turn sends no partial text and its commit is acknowledged late, so the text of the
    // second turn arrives while the first is still waiting for its item.
    // The third turn is acknowledged late as well, so two later turns wait behind it.
    fake.muted = (item) => item === 'item_1' || item === 'item_3';
    fake.ackDelay = (n) => (n === 1 ? 300 : n === 3 ? 150 : 0);
    const b = await join(await start());
    b.send(Buffer.concat([phrase(1, 2), phrase(5, 2), phrase(9, 2), phrase(13, 2)]));
    await b.until(() => b.finals().length === 4);
    const finals = b.of('final').sort((x, y) => x.turn - y.turn);
    expect(finals.map((f) => [f.turn, f.text])).toEqual([
      [0, 'w1 w2'],
      [1, 'w5 w6'],
      [2, 'w9 w10'],
      [3, 'w13 w14'],
    ]);
    // Whatever was shown under the first turn was replaced by its own final text.
    const first = b.messages.filter((x) => 'turn' in x && x.turn === 0);
    expect(first.at(-1)).toMatchObject({ type: 'final', text: 'w1 w2' });
    const second = b.messages.filter((x) => 'turn' in x && x.turn === 1);
    expect(second.at(-1)).toMatchObject({ type: 'final', text: 'w5 w6' });
  });

  it('keeps a long conversation complete, in order and without repeats', async () => {
    const real = Date.now;
    let ahead = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => real() + ahead);
    const m = await start();
    const b = await join(m);
    const turns = 300; // ten minutes
    for (let i = 0; i < turns; i++) {
      b.send(phrase(i * 5, 5), i * 2000);
      if (i % 20 === 19) {
        await b.until(() => b.finals().length === i + 1);
        ahead += 40_000;
      }
    }
    expect(b.finals().join(' ')).toBe(words(0, turns * 5));
    await b.stop();
    expect((await storedText(m)).join(' ')).toBe(words(0, turns * 5));
  });

  it('moves to a new provider session without losing, cutting or repeating a word', async () => {
    await listen({ renewAfterMs: 0 });
    const b = await join(await start());
    // The session is replaced again and again, always while somebody is in mid-sentence.
    for (let i = 0; i < 8; i++) {
      const at = i * 2200;
      b.send(speech([{ word: i * 6 }, { word: i * 6 + 1 }, { word: i * 6 + 2 }]), at);
      await b.until(() => b.of('partial').some((p) => p.text.includes(`w${i * 6 + 1}`)));
      tick();
      await b.until(() => fake.conns.length === i + 2 && fake.conns.at(-1)!.ready);
      b.send(phrase(i * 6 + 3, 3), at + 600);
      await b.until(() => b.finals().length === i + 1);
    }
    expect(b.finals().join(' ')).toBe(words(0, 48));
    await b.until(() => fake.open.length === 1); // the old sessions are closed
  });
});

describe('transcript in English letters', () => {
  // What the stand-in for OpenAI "hears" for each turn, and how the stand-in writer types it.
  const SAID = [
    'મારું નામ રમેશ પટેલ છે. મારો નંબર નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે.',
    'નેક્સ્ટ બિઝનેસ ઓનર',
    'અમે પચીસ વર્ષથી Prime Engineering ચલાવીએ છીએ.',
  ];
  const LATIN: Record<string, string> = {
    [SAID[0]!]:
      'Maru naam Ramesh Patel chhe. Maro number nav aath saat chha paanch char tran be ek shunya chhe.',
    [SAID[1]!]: 'Next Business Owner.',
    [SAID[2]!]: 'Ame 25 varsh thi Prime Engineering chalaviye chhiye.',
  };
  let calls: { text: string; context: string[] }[];
  let failing: Set<string>;
  beforeEach(() => {
    calls = [];
    failing = new Set();
    fake.outcome = (n) => SAID[n - 1] ?? '';
    h.ctx.providers.latin = {
      name: 'fake-latin',
      model: 'fake',
      toLatin: async (text, context) => {
        calls.push({ text, context });
        if (failing.has(text)) throw new ProviderError('transient', 'down', 'down');
        return { text: LATIN[text] ?? '', usage: { inputTokens: 10, outputTokens: 5 } };
      },
    };
  });
  const speak = (b: Browser) => {
    b.send(Buffer.concat([phrase(1, 3), phrase(10, 3), phrase(20, 3)]));
    b.send(speech([{ silence: 3200 }]), 4800);
  };

  it('shows what was said in English letters and keeps the original script', async () => {
    const m = await start();
    const b = await join(m);
    speak(b);
    await b.until(() => b.finals().length === 3);
    // The editor gets the typed spelling, with the name, the phone number and the marker intact.
    expect(b.finals()).toEqual([
      'Maru naam Ramesh Patel chhe. Maro number 9876543210 chhe.',
      'Next Business Owner.',
      'Ame 25 varsh thi Prime Engineering chalaviye chhiye.',
    ]);
    // Each passage is written with the passages before it as context.
    expect(calls.map((c) => c.context.length)).toEqual([0, 1, 2]);
    await b.stop();

    const s = await review(m);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.transcript.originalText).toBe(SAID.join('\n'));
    expect(s.transcript.reviewedText).toBe(b.finals().join('\n'));
    // The marker still splits the owners.
    expect(s.transcript.sections).toHaveLength(2);
    const [tr] = await h.ctx.db.system
      .select()
      .from(t.transcripts)
      .where(eq(t.transcripts.meetingSessionId, s.id));
    expect(tr!.latinText).toBe(s.transcript.reviewedText);
    // Writing the text out is not website generation: nothing else ran before Submit.
    expect(h.text.requests).toHaveLength(0);
    expect(h.image.prompts).toHaveLength(0);
  });

  it('shows the instant transliteration when writing fails, and writes it after Stop', async () => {
    failing.add(SAID[2]!);
    const m = await start();
    const b = await join(m);
    speak(b);
    await b.until(() => b.finals().length === 3);
    expect(b.finals()[2]).toBe(typed(SAID[2]!));
    expect(b.finals()[2]).toBe('Ame pachis varsh thi Prime Engineering chalaviye chhiye.');
    await b.stop();
    failing.clear();
    const s = await review(m);
    expect(s.transcript.reviewedText).toContain('Ame 25 varsh thi Prime Engineering chalaviye chhiye.');
    expect(s.transcript.originalText).toContain(SAID[2]);
    expect(s.errorMessage ?? '').not.toMatch(/could not be written/);
  });

  it('says so when a passage cannot be written at all', async () => {
    failing.add(SAID[2]!);
    const m = await start();
    const b = await join(m);
    speak(b);
    await b.until(() => b.finals().length === 3);
    await b.stop();
    const s = await review(m);
    expect(s.transcript.reviewedText).toContain(typed(SAID[2]!));
    expect(s.transcript.reviewedText).not.toMatch(INDIC);
    expect(s.transcript.originalText).toContain(SAID[2]);
    expect(s.errorMessage).toMatch(/could not be written carefully in English letters/);
  });

  it('shows a number that differs from what was heard, and asks the operator to check it', async () => {
    const correct = LATIN[SAID[0]!]!;
    LATIN[SAID[0]!] = 'Maru naam Ramesh Patel chhe. Maro number 9876543211 chhe.';
    try {
      const m = await start();
      const b = await join(m);
      speak(b);
      await b.until(() => b.finals().length === 3);
      expect(b.of('final').find((f) => f.turn === 0)?.text).toBe(
        'Maru naam Ramesh Patel chhe. Maro number 9876543211 chhe.',
      );
      // Asked twice, the second time with the number as heard.
      expect(calls.filter((c) => c.text === SAID[0])).toHaveLength(2);
      await b.stop();
      const s = await review(m);
      expect(s.errorMessage).toMatch(/check the numbers/);
      expect(s.transcript.originalText).toContain('નવ આઠ સાત');
    } finally {
      LATIN[SAID[0]!] = correct;
    }
  });

  it('never sends Indian script to the browser, from the first word on', async () => {
    // The stand-in hears every sound as the next Gujarati word, partials included.
    fake.script = ['મારું', 'નામ', 'રમેશ', 'પટેલ', 'છે.', 'અમે', 'મશીન', 'બનાવીએ', 'છીએ.'];
    fake.outcome = (_n, text) => text;
    let slow: () => void = () => undefined;
    h.ctx.providers.latin = {
      name: 'fake-latin',
      model: 'fake',
      // Claude answers only when the test lets it, so the instant version is seen first.
      toLatin: (text) =>
        new Promise((ok) => {
          slow = () => ok({ text: `Careful: ${typed(text)}`, usage: { inputTokens: 1, outputTokens: 1 } });
        }),
    };
    const m = await start();
    const b = await join(m);
    // Five sounds with short gaps: five words of one turn.
    const sounds = [1, 2, 3, 4, 5].flatMap((w) => [{ word: w }, { silence: 100 }]);
    b.send(speech([...sounds, { silence: 1000 }]));
    await b.until(() => b.of('partial').some((p) => p.text.includes('chhe')));
    slow();
    await b.until(() => b.finals().length === 1);
    const texts = b.messages.flatMap((x) => ('text' in x ? [x.text] : []));
    expect(texts.length).toBeGreaterThanOrEqual(2);
    for (const text of texts) expect(text).not.toMatch(INDIC);
    // The instant version came first, then Claude's replaced it for the same turn.
    expect(b.of('partial').at(-1)).toMatchObject({ turn: 0, text: 'Maru naam ramesh patel chhe.' });
    expect(b.of('final')[0]).toMatchObject({ turn: 0, text: 'Careful: Maru naam ramesh patel chhe.' });
    await b.stop();
    expect((await stored(m)).find((r) => r.text)!.text).toBe('મારું નામ રમેશ પટેલ છે.');
  });

  it('lets the model hear the last word after Stop', async () => {
    fake.outcome = (_n, text) => text;
    const m = await start();
    const b = await join(m);
    // Speech right up to Stop, without a pause after it.
    b.send(speech([{ word: 1 }, { word: 2 }, { word: 3 }]));
    await b.until(() => fake.received >= 600 * LIVE_BYTES_PER_MS);
    await b.stop();
    // 600 ms of speech, then 800 ms of silence for the model only.
    expect(fake.received).toBe(1400 * LIVE_BYTES_PER_MS);
    expect(b.finals()).toEqual(['w1 w2 w3']);
    const rows = await stored(m);
    // The silence went to the model only: the stored turn ends where the audio ended.
    expect(Math.max(...rows.map((r) => r.endMs))).toBe(600);
  });
});

describe('cancel', () => {
  it('stops live text at once and throws away the audio and the text', async () => {
    const m = await start();
    const b = await join(m);
    const upload = `${m.path}/recordings/upload-part?recordingId=${m.recordingId}&sequence=0`;
    await admin.ok('POST', upload, webmAudio());
    b.send(phrase(1, 3));
    await b.until(() => b.finals().length === 1);
    expect(await storedText(m)).toEqual([words(1, 3)]);

    expect(await admin.ok('POST', `${m.path}/cancel`)).toEqual({ ok: true });
    // The browser is told to stop for good; the provider session is closed.
    await b.until(() => b.closed === LIVE_CLOSE.recordingClosed);
    await b.until(() => fake.open.length === 0);
    const received = fake.received;
    // Nothing more is accepted or stored.
    const again = await admin.raw('POST', upload.replace('sequence=0', 'sequence=1'), webmAudio());
    expect(again.statusCode).toBe(409);
    expect(await stored(m)).toEqual([]);
    expect(fake.received).toBe(received);
    const [rec] = await h.ctx.db.system.select().from(t.recordings).where(eq(t.recordings.id, m.recordingId));
    expect(rec).toMatchObject({ uploadStatus: 'PURGED', storageKey: null });
    expect(
      await h.ctx.db.system
        .select()
        .from(t.recordingChunks)
        .where(eq(t.recordingChunks.recordingId, m.recordingId)),
    ).toEqual([]);
    const s = await admin.ok('GET', m.path);
    expect(s).toMatchObject({ status: 'CANCELLED', transcript: null });
    // A new connection is refused.
    const late = connect(m);
    expect(await late.answer).not.toBe('accepted');
    // Calling it again is fine.
    expect(await admin.ok('POST', `${m.path}/cancel`)).toEqual({ ok: true });
  });
});

describe('interruptions', () => {
  it('sends unfinished speech again when the provider connection drops', async () => {
    const b = await join(await start());
    b.send(phrase(1, 3));
    await b.until(() => b.finals().length === 1);
    b.send(speech([{ word: 10 }, { word: 11 }, { word: 12 }]), 1600);
    await b.until(() => b.of('partial').some((p) => p.text.includes('w11')));
    fake.drop();
    await b.until(() => b.of('status').some((s) => s.state === 'reconnecting'));
    b.send(speech([{ word: 13 }, { silence: 1000 }]), 2200);
    await b.until(() => b.finals().length === 2);
    expect(b.finals()).toEqual([words(1, 3), words(10, 4)]);
    expect(fake.conns.length).toBeGreaterThan(1);
  });

  it('continues after the browser connection drops, without loss or repeats', async () => {
    fake.delay = () => 100;
    const m = await start();
    const first = await join(m);
    const pcm = Buffer.concat([phrase(1, 3), phrase(5, 3)]);
    first.send(pcm);
    await first.until(() => first.of('partial').some((p) => p.text.includes('w5')));
    first.ws.terminate();

    const b = await join(m);
    expect(b.of('ready')[0]!.resumeMs).toBeGreaterThan(0);
    // The recorder repeats whatever was not confirmed as saved, here everything.
    b.send(pcm);
    b.send(phrase(9, 3), pcm.length / 48);
    await b.until(() => new Set(b.finals()).size === 3);
    await b.stop();
    expect(await storedText(m)).toEqual([words(1, 3), words(5, 3), words(9, 3)]);
  });

  it('continues from the database when the server was restarted', async () => {
    const m = await start();
    const first = await join(m);
    first.send(phrase(1, 3));
    await first.until(() => first.finals().length === 1);
    await listen();
    const b = await join(m);
    expect(b.finals()).toEqual([words(1, 3)]);
    expect(b.of('ready')[0]!.session).not.toBe(first.of('ready')[0]!.session);
    b.send(Buffer.concat([phrase(1, 3), phrase(5, 3)]));
    await b.until(() => b.finals().length === 2);
    expect(await storedText(m)).toEqual([words(1, 3), words(5, 3)]);
  });

  it('keeps finished text and the last words when the tab is closed', async () => {
    const m = await start();
    const b = await join(m);
    b.send(Buffer.concat([phrase(1, 3), speech([{ word: 7 }, { word: 8 }])]));
    await b.until(() => b.finals().length === 1);
    b.ws.terminate();
    await vi.waitFor(async () => expect(await storedText(m)).toEqual(['w1 w2 w3', 'w7 w8']), 5000);
    await vi.waitFor(() => expect(fake.open).toHaveLength(0));
  });

  it('fills only the gap from the saved recording', async () => {
    const m = await start();
    const b = await join(m);
    b.send(phrase(1, 3)); // 0 to 1.6 seconds
    await b.until(() => b.finals().length === 1);
    // Nothing reaches the server between 1.6 and 5.4 seconds.
    b.send(Buffer.concat([phrase(20, 3), speech([{ silence: 1000 }])]), 5400);
    await b.until(() => b.finals().length === 2);
    await b.stop();
    // The whole recording first: far less than was heard live, so only the gap is taken.
    h.stt.text = (call) => (call === 1 ? 'one.' : 'from the recording.');
    const s = await review(m);
    expect(h.stt.calls).toHaveLength(2);
    expect(flat(s.transcript.originalText)).toBe(`${words(1, 3)} from the recording. ${words(20, 3)}`);
    expect(s.transcript.provider).toBe('openai/gpt-live-transcribe, fake-stt/fake-1');
  });

  it('leaves failed and unanswered turns to the saved recording', async () => {
    await listen({ finishMs: 300 });
    fake.outcome = (n, text) => (n === 2 ? 'fail' : n === 3 ? 'silent' : text);
    const m = await start();
    const b = await join(m);
    b.send(Buffer.concat([phrase(1, 3), phrase(5, 3), phrase(9, 3), speech([{ silence: 3200 }])]));
    await b.until(() => b.of('lost').length === 1);
    await b.stop();
    expect(b.of('lost')).toHaveLength(2);
    h.stt.text = 'filled.';
    const s = await review(m);
    expect(h.stt.calls).toHaveLength(2);
    expect(flat(s.transcript.originalText)).toBe(`${words(1, 3)} filled.`);
  });

  it('does not accept an empty text for real speech', async () => {
    fake.outcome = () => '';
    const b = await join(await start());
    b.send(phrase(1, 3));
    await b.until(() => b.of('lost').length === 1);
  });

  it('uses the whole recording when live transcription never worked', async () => {
    fake.refuse = 401;
    const m = await start();
    const b = connect(m);
    await b.until(() => b.closed !== null);
    expect(b.closed).toBe(LIVE_CLOSE.unavailable);
    h.stt.text = 'the whole recording';
    expect((await review(m)).transcript.originalText).toBe('the whole recording');
  });

  it('says so when a gap cannot be filled', async () => {
    const m = await start();
    const b = await join(m);
    b.send(phrase(1, 3));
    await b.stop();
    h.ctx.providers.stt = null;
    const s = await review(m);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.transcript.originalText).toBe(words(1, 3));
    expect(s.errorMessage).toMatch(/some passages may be missing/);
  });

  it('keeps corrections made while recording and says when a gap was filled', async () => {
    const m = await start();
    const b = await join(m);
    b.send(phrase(1, 3));
    await b.until(() => b.finals().length === 1);
    await admin.ok('PATCH', `${m.path}/transcript`, { revision: 0, text: 'Corrected', sections: [] });
    await b.stop();
    h.stt.text = 'the rest';
    const s = await review(m);
    expect(s.transcript.reviewedText).toBe('Corrected');
    expect(s.transcript.originalText).toContain(words(1, 3));
    expect(s.transcript.originalText).toContain('the rest');
    expect(s.errorMessage).toMatch(/interrupted/);
  });
});

describe('stop', () => {
  it('waits for the text of the last words', async () => {
    fake.delay = () => 300;
    const m = await start();
    const b = await join(m);
    b.send(speech([{ word: 1 }, { word: 2 }]));
    await b.stop();
    expect(b.finals()).toEqual(['w1 w2']);
    expect(b.messages.at(-1)).toEqual({ type: 'finished' });
    expect(await storedText(m)).toEqual(['w1 w2']);
  });

  it('gives up after a bounded time', async () => {
    await listen({ finishMs: 200 });
    fake.outcome = () => 'silent';
    const b = await join(await start());
    b.send(phrase(1, 2));
    const began = Date.now();
    await b.stop();
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('stores nothing more once the recording is closed', async () => {
    fake.delay = () => 1000;
    const m = await start();
    const b = await join(m);
    b.send(phrase(1, 2));
    await b.until(() => fake.commits === 1);
    h.stt.text = 'whole';
    expect((await review(m)).transcript.originalText).toBe('whole');
    await b.until(() => b.closed !== null);
    expect(b.closed).toBe(LIVE_CLOSE.recordingClosed);
    expect((await stored(m)).filter((r) => r.isInterim)).toHaveLength(0);
  });

  it('records the minutes used', async () => {
    const b = await join(await start());
    b.send(phrase(1, 5));
    await b.stop();
    const usage = async () => (await admin.ok('GET', '/api/admin/usage'))[0];
    const row = await usage();
    expect(row).toMatchObject({ operation: 'transcribe_live', model: 'gpt-live-transcribe', calls: 1 });
    expect(row.audioSeconds).toBeGreaterThan(1);
    expect(row.audioSeconds).toBeLessThan(2.1);
  });
});

describe('who may connect', () => {
  it('refuses other origins, strangers and other organizations', async () => {
    const m = await start();
    expect(await connect(m, { origin: 'https://evil.example' }).answer).toBe('403');
    expect(await connect(m, { origin: null }).answer).toBe('403');
    expect(await connect(m, { as: new Client(h) }).answer).toBe('401');
    expect(await connect(m, { as: await Client.signUp(h, 'Other') }).answer).toBe('404');
    const colleague = await admin.addUser('OPERATOR', 'op@example.com');
    expect(await connect(m, { as: colleague }).answer).toBe('404');
    expect(fake.conns).toHaveLength(0);
  });

  it('refuses a second connection but lets the same recorder return', async () => {
    const m = await start();
    const b = await join(m);
    expect(await connect({ ...m, client: randomUUID() }).answer).toBe('409');
    expect(b.closed).toBeNull();
    const again = await join(m);
    await b.until(() => b.closed !== null);
    expect(again.closed).toBeNull();
    expect(fake.conns).toHaveLength(1);
  });

  it('refuses a meeting that is not being recorded', async () => {
    const m = await start();
    expect(await connect({ ...m, recordingId: randomUUID() }).answer).toBe('404');
    await admin.ok('POST', `${m.path}/stop`);
    expect(await connect(m).answer).toBe('409');
  });

  it.each([
    ['a large message', () => Buffer.alloc(20_000)],
    ['a broken frame', () => Buffer.alloc(7)],
    ['an unknown text', () => '{"type":"other"}'],
    ['a position beyond the limit', () => frames(speech([{ word: 1 }]), 4_000_000_000)[0]!],
  ])('closes on %s', async (_name, message) => {
    const b = await join(await start());
    b.ws.send(message());
    await b.until(() => b.closed !== null);
    expect([LIVE_CLOSE.refused, 1009]).toContain(b.closed);
  });

  it('closes on far more audio than time has passed', async () => {
    const b = await join(await start());
    b.send(speech([{ silence: 100_000 }]));
    await b.until(() => b.closed !== null);
    expect(b.closed).toBe(LIVE_CLOSE.refused);
  });

  it('closes on sign-out and still stores what was said', async () => {
    const m = await start();
    const b = await join(m);
    b.send(speech([{ word: 1 }, { word: 2 }]));
    await b.until(() => b.of('partial').length);
    await admin.ok('POST', '/api/auth/logout');
    await b.until(() => b.closed !== null);
    expect(b.closed).toBe(LIVE_CLOSE.signedOut);
    await vi.waitFor(async () => expect(await storedText(m)).toEqual(['w1 w2']), 5000);
    expect(await connect(m).answer).toBe('401');
  });
});

describe('cutting turns', () => {
  const cut = (pcm: Buffer) => {
    const turns: Turn[] = [];
    const cutter = new TurnCutter<Turn>(0, (x) => {
      const turn = { ...x, seq: turns.length };
      turns.push(turn);
      return turn;
    });
    for (const f of frames(pcm)) cutter.push(f.readUInt32LE(0), f.subarray(4));
    return { cutter, turns };
  };

  it('keeps every sound and skips only silence', () => {
    const { turns, cutter } = cut(
      Buffer.concat([speech([{ silence: 5000 }]), phrase(1, 2, 2000), phrase(5, 1, 700)]),
    );
    expect(turns.map((x) => [x.coveredFromMs, x.startMs, x.endMs])).toEqual([
      [0, 4700, 6000],
      [6000, 7100, 8200],
    ]);
    expect(cutter.cursorMs).toBe(8200);
  });

  it('limits a turn without a pause and drops nothing between turns', () => {
    const { turns } = cut(speech([{ word: 1, ms: 90_000 }]));
    expect(turns).toHaveLength(3);
    expect(turns[1]!.startMs).toBe(turns[0]!.endMs);
    expect(turns.reduce((n, x) => n + Buffer.concat(x.audio).length, 0)).toBe(90_000 * 48);
  });

  it('finds what live text does not account for', () => {
    const span = (fromMs: number, toMs: number) => ({ fromMs, toMs });
    expect(uncovered([span(0, 4000), span(4000, 9900)], 10)).toEqual([]);
    expect(uncovered([span(6000, 8000), span(200, 3000)], 10)).toEqual([
      { start: 3, end: 6 },
      { start: 8, end: 10 },
    ]);
    expect(uncovered([], 2)).toEqual([{ start: 0, end: 2 }]);
  });
});
