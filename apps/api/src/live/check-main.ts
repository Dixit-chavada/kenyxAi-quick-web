// Tries live transcription against the real OpenAI API with an audio file, the way the app does it:
// the same adapter, the same turn cutting, audio paced like a microphone. It prints the text as it
// arrives and how long it took, never the key.
//
//   npm run live:check -w @kenyx/api -- path/to/recording.wav [--speed 2]
//
// The key comes from OPENAI_API_KEY in the environment or in the nearest .env file; LIVE_STT_MODEL,
// LIVE_STT_LANGUAGES and LIVE_STT_DELAY apply as in the app.
// Any format ffmpeg reads works. It costs the provider's per-minute price for the length of the file.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { joinTurns, LIVE_BYTES_PER_MS, LIVE_FRAME_MS, LIVE_RATE } from '@kenyx/shared';
import ffmpegStatic from 'ffmpeg-static';
import { loadConfig, loadEnvFile } from '../config.ts';
import { createProviders } from '../providers/index.ts';
import { OpenAiLive } from '../providers/live.ts';
import { writeNumbers } from '../providers/numbers.ts';
import { toLatin } from '../providers/latin.ts';
import { typed } from '../providers/typed.ts';
import { STOP_SILENCE_MS, TurnCutter, type Turn } from './turns.ts';

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : undefined;
};
const speed = Number(option('--speed') ?? 1);
// Only for trying the script against a local stand-in; the key is never sent anywhere else.
const testUrl = option('--local-url');
const file = args.find((a) => !a.startsWith('--'));
if (testUrl && !/^ws:\/\/(127\.0\.0\.1|localhost):\d+\//.test(testUrl)) {
  console.error('--local-url must be a ws://127.0.0.1:<port>/ address.');
  process.exit(2);
}
if (!file || !(speed > 0)) {
  console.error('Usage: npm run live:check -w @kenyx/api -- <audio file> [--speed 2]');
  process.exit(2);
}

loadEnvFile();
const config = loadConfig(process.env);
const configured = createProviders(config).live;
const live =
  configured && testUrl
    ? new OpenAiLive('local-test-key', configured.model, undefined, undefined, testUrl)
    : configured;
if (!live) {
  console.error('Live transcription is not set up: add OPENAI_API_KEY to .env (and leave LIVE_STT on).');
  process.exit(2);
}

function decode(path: string): Promise<Buffer> {
  const ffmpeg = config.FFMPEG_PATH ?? (ffmpegStatic as unknown as string | null);
  if (!ffmpeg) throw new Error('ffmpeg is not available. Set FFMPEG_PATH.');
  readFileSync(path); // a clear error for a missing file
  return new Promise((ok, fail) => {
    const args = ['-hide_banner', '-nostdin', '-i', path, '-ac', '1', '-ar', String(LIVE_RATE)];
    const child = spawn(ffmpeg, [...args, '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1']);
    const out: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? ok(Buffer.concat(out)) : fail(new Error(err))));
  });
}

interface CheckTurn extends Turn {
  sent: number;
  committedAt: number | null;
  item: string | null;
  firstTextAt: number | null;
  text: string;
  final: string | null;
  latin: string | null;
}

const pcm = await decode(file);
const lengthMs = pcm.length / LIVE_BYTES_PER_MS;
const began = Date.now();
const clock = () => `${((Date.now() - began) / 1000).toFixed(2).padStart(7)}s`;
const sec = (ms: number) => (ms / 1000).toFixed(1);
console.log(`model ${live.model}, ${sec(lengthMs)} s of audio, sent at ${speed}x real time`);

const turns: CheckTurn[] = [];
const unbound: CheckTurn[] = [];
const byItem = new Map<string, CheckTurn>();
const early = new Map<string, string>();
const cutter = new TurnCutter<CheckTurn>(0, (t) => {
  const turn = {
    ...t,
    seq: turns.length,
    sent: 0,
    committedAt: null,
    item: null,
    firstTextAt: null,
    text: '',
    final: null,
    latin: null,
  };
  turns.push(turn);
  return turn;
});
let closedReason: string | null = null;
let readyAt: number | null = null;

const writer = testUrl ? null : createProviders(config).latin;
console.log(
  writer
    ? `English letters by ${writer.model}, effort ${config.LATIN_SCRIPT_EFFORT}`
    : 'Not written in English letters (needs ANTHROPIC_API_KEY)',
);
const writings: Promise<void>[] = [];
const writeMs: number[] = [];
const said: string[] = [];

const settle = (turn: CheckTurn, text: string) => {
  turn.final = text;
  const after = turn.committedAt === null ? '' : `, ${Date.now() - turn.committedAt} ms after the turn ended`;
  console.log(
    `${clock()} FINAL   turn ${turn.seq} [${sec(turn.startMs)}-${sec(turn.endMs)} s${after}]: ${text}`,
  );
  console.log(`${clock()} TYPED   turn ${turn.seq} (shown until Claude answers): ${typed(text)}`);
  if (!text) return void (turn.latin = '');
  const context = said.slice(-2);
  said.push(text);
  const started = Date.now();
  const latin = writer
    ? toLatin(writer, text, context)
    : Promise.resolve({ text: writeNumbers(text), written: false });
  writings.push(
    latin.then(
      (r) => {
        turn.latin = r.text;
        if (writer) writeMs.push(Date.now() - started);
        const how = r.written ? `written in ${Date.now() - started} ms` : 'kept as said';
        console.log(`${clock()} SHOWN   turn ${turn.seq} (${how}): ${r.text}`);
      },
      (err: unknown) => {
        turn.latin = text;
        console.log(`${clock()} SHOWN   turn ${turn.seq} failed: ${(err as Error).name}`);
      },
    ),
  );
};
const turnFor = (item: string) => {
  const known = byItem.get(item);
  if (known) return known;
  const taken = new Set(byItem.values());
  const turn = unbound.find((x) => !taken.has(x));
  if (turn) byItem.set(item, turn);
  return turn;
};

const conn = live.connect(
  {
    ready: () => {
      readyAt = Date.now();
      console.log(`${clock()} session ready`);
    },
    committed: (item) => {
      const turn = unbound.shift();
      if (!turn) return;
      for (const [id, x] of byItem) if (x === turn) byItem.delete(id);
      byItem.set(item, turn);
      turn.item = item;
      const text = early.get(item);
      if (text !== undefined) settle(turn, text);
    },
    delta: (item, text) => {
      const turn = turnFor(item);
      if (!turn) return;
      turn.firstTextAt ??= Date.now();
      turn.text += text;
      // As the browser shows it: typed in English letters at once.
      console.log(`${clock()} partial turn ${turn.seq}: ${typed(turn.text.trim())}`);
    },
    completed: (item, text) => {
      const turn = byItem.get(item);
      if (turn?.item === item) settle(turn, text.trim());
      else early.set(item, text.trim());
    },
    failed: (item, ref, reason) => console.log(`${clock()} failed ${item ?? ref ?? ''}: ${reason}`),
    closed: (permanent, reason) => {
      closedReason = reason;
      console.log(`${clock()} connection ended (${permanent ? 'permanent' : 'temporary'}): ${reason}`);
    },
    warn: (reason) => console.log(`${clock()} note: ${reason}`),
  },
  'live-transcribe-check',
);

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
while (readyAt === null && closedReason === null) await wait(20);
if (closedReason !== null) process.exit(1);

/** Sends what the cutter has and commits finished turns, one turn at a time as the app does. */
function pump(): void {
  for (const turn of turns) {
    if (turn.final !== null || turn.committedAt !== null) continue;
    if (!unbound.includes(turn)) unbound.push(turn);
    for (; turn.sent < turn.audio.length; turn.sent++) conn.append(turn.audio[turn.sent]!);
    if (!turn.ended) return;
    conn.commit(`turn_${turn.seq}`);
    turn.committedAt = Date.now();
  }
}

const frameBytes = LIVE_FRAME_MS * LIVE_BYTES_PER_MS;
const startedSending = Date.now();
for (let at = 0; at < pcm.length && closedReason === null; at += frameBytes) {
  const ms = at / LIVE_BYTES_PER_MS;
  cutter.push(ms, pcm.subarray(at, at + frameBytes));
  pump();
  const due = startedSending + (ms + LIVE_FRAME_MS) / speed;
  if (due > Date.now()) await wait(due - Date.now());
}
// As the app does on Stop: a moment of silence, so that the last word is heard to its end.
const tail = Buffer.alloc(STOP_SILENCE_MS * LIVE_BYTES_PER_MS);
cutter.push(cutter.positionMs, tail);
pump();
cutter.end();
pump();
console.log(`${clock()} all audio sent; waiting up to 15 s for the last texts`);
const deadline = Date.now() + 15_000;
while (Date.now() < deadline && closedReason === null && turns.some((t) => t.final === null)) await wait(50);
conn.close();
await Promise.all(writings);

const finished = turns.filter((t) => t.final !== null);
const firstText = turns
  .filter((t) => t.firstTextAt !== null)
  .map((t) => t.firstTextAt! - (startedSending + t.startMs / speed));
console.log('\n--- summary ---');
console.log(
  `turns: ${turns.length}, with final text: ${finished.length}, without: ${turns.length - finished.length}`,
);
if (firstText.length) {
  const avg = firstText.reduce((a, b) => a + b, 0) / firstText.length;
  console.log(`first text of a turn, after its speech began: average ${Math.round(avg)} ms`);
}
if (writeMs.length) {
  const avg = writeMs.reduce((a, b) => a + b, 0) / writeMs.length;
  console.log(
    `English letters after the final text: average ${Math.round(avg)} ms, slowest ${Math.max(...writeMs)} ms`,
  );
}
const transcript = (pick: (t: CheckTurn) => string) =>
  joinTurns(finished.map((t) => ({ startMs: t.startMs, endMs: t.endMs, text: pick(t) })));
console.log('\n--- as said (kept as the original) ---');
console.log(transcript((t) => t.final!));
console.log('\n--- in English letters (shown in the editor) ---');
console.log(transcript((t) => t.latin ?? t.final!));
process.exit(finished.length === turns.length ? 0 : 1);
