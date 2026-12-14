import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LIVE_BYTES_PER_MS, LIVE_HEADER_BYTES } from '@kenyx/shared';
import { WebSocketServer, type WebSocket } from 'ws';

// A local stand-in for OpenAI's Realtime transcription endpoint, for tests only. It speaks the
// documented events and "hears" words that the tests encode in the audio itself, so a lost,
// repeated or cut word shows up in the text.

const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const BLOCK = 20 * LIVE_BYTES_PER_MS;
const BASE = 3000;

/** Words are constant sample values; `silence` is zero. */
export function speech(parts: ({ word: number; ms?: number } | { silence: number })[]): Buffer {
  return Buffer.concat(
    parts.map((p) => {
      const ms = 'word' in p ? (p.ms ?? 200) : p.silence;
      const out = Buffer.alloc(ms * LIVE_BYTES_PER_MS);
      if ('word' in p) for (let i = 0; i < out.length; i += 2) out.writeInt16LE(BASE + p.word * 10, i);
      return out;
    }),
  );
}
/** `count` words from `first`, then a pause that ends the turn. */
export const phrase = (first: number, count: number, pause = 1000) =>
  speech([...Array.from({ length: count }, (_, i) => ({ word: first + i })), { silence: pause }]);
export const words = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => `w${first + i}`).join(' ');

/** Frames as the browser sends them, from a position in the recording. */
export function frames(pcm: Buffer, fromMs = 0, frameMs = 100): Buffer[] {
  const size = frameMs * LIVE_BYTES_PER_MS;
  return Array.from({ length: Math.ceil(pcm.length / size) }, (_, i) => {
    const head = Buffer.alloc(LIVE_HEADER_BYTES);
    head.writeUInt32LE(fromMs + i * frameMs);
    return Buffer.concat([head, pcm.subarray(i * size, (i + 1) * size)]);
  });
}

interface Conn {
  ws: WebSocket;
  request: IncomingMessage;
  updates: Record<string, unknown>[];
  ready: boolean;
  item: string;
  bytes: number;
  heard: string[];
  value: number;
  run: number;
  sent: number;
  /** The acknowledgement of the latest commit */
  acked: Promise<void>;
}

export class FakeRealtime {
  readonly conns: Conn[] = [];
  commits = 0;
  /** Bytes of audio received over all connections */
  received = 0;
  private items = 0;
  private scripted = 0;

  /** HTTP status instead of a connection */
  refuse: number | null = null;
  refuseHints = false;
  /** Delay of the finished text of the n-th commit, counted over all connections */
  delay: (commit: number) => number = () => 0;
  /** Return "fail" for a failed event, "silent" for no answer, or other text */
  outcome: (commit: number, text: string) => string = (_n, text) => text;
  /** Items that send no text before their final one */
  muted: (item: string) => boolean = () => false;
  /** Delay of the acknowledgement of the n-th commit */
  ackDelay: (commit: number) => number = () => 0;
  /** Any loud sound becomes the next word of this list, for microphones that play a test tone */
  script: string[] | null = null;

  private constructor(private readonly wss: WebSocketServer) {
    wss.on('connection', (ws, request) => this.serve(ws, request));
  }

  static async start(port = 0): Promise<FakeRealtime> {
    const holder: { fake?: FakeRealtime } = {};
    const wss = new WebSocketServer({
      port,
      host: '127.0.0.1',
      verifyClient: (_info: unknown, done: (ok: boolean, code?: number) => void) => {
        const status = holder.fake?.refuse;
        if (status) done(false, status);
        else done(true);
      },
    });
    holder.fake = new FakeRealtime(wss);
    await new Promise<void>((ok) => wss.once('listening', ok));
    return holder.fake;
  }

  get url(): string {
    return `ws://127.0.0.1:${(this.wss.address() as AddressInfo).port}/v1/realtime?intent=transcription`;
  }
  get open(): Conn[] {
    return this.conns.filter((c) => c.ws.readyState === c.ws.OPEN);
  }
  /** Cuts every connection, as a network failure does. */
  drop(): void {
    for (const c of this.conns) c.ws.terminate();
  }
  async close(): Promise<void> {
    this.drop();
    await new Promise((ok) => this.wss.close(ok));
  }

  private nextItem = () => `item_${++this.items}`;

  private serve(ws: WebSocket, request: IncomingMessage): void {
    const c: Conn = {
      ws,
      request,
      updates: [],
      ready: false,
      item: this.nextItem(),
      bytes: 0,
      heard: [],
      value: 0,
      run: 0,
      sent: 0,
      acked: Promise.resolve(),
    };
    this.conns.push(c);
    const send = (type: string, more: object = {}) =>
      ws.readyState === ws.OPEN && ws.send(JSON.stringify({ event_id: 'event_x', type, ...more }));
    const error = (code: string, event_id?: string) =>
      send('error', {
        error: { type: 'invalid_request_error', code, message: 'secret provider detail', event_id },
      });
    send('session.created', { session: { type: 'transcription' } });

    ws.on('message', (raw) => {
      const m = JSON.parse((raw as Buffer).toString());
      if (m.type === 'session.update') {
        c.updates.push(m.session);
        const input = m.session?.audio?.input;
        if (m.session?.type !== 'transcription' || input?.turn_detection !== null)
          return error('bad_session');
        if (input.format?.type !== 'audio/pcm' || input.format.rate !== 24_000) return error('bad_format');
        if (this.refuseHints && input.transcription.languages) return error('invalid_language');
        c.ready = true;
        return send('session.updated', { session: m.session });
      }
      if (!c.ready) return error('not_ready');
      if (m.type === 'input_audio_buffer.append') {
        const pcm = Buffer.from(m.audio, 'base64');
        c.bytes += pcm.length;
        this.received += pcm.length;
        this.hear(c, pcm);
        // The last word may still be going on, so it is held back.
        this.deltas(c, c.heard.length - (c.run ? 1 : 0), send);
        return;
      }
      if (m.type !== 'input_audio_buffer.commit') return error('unknown_event');
      if (c.bytes < 100 * LIVE_BYTES_PER_MS) return error('input_audio_buffer_commit_empty', m.event_id);

      const n = ++this.commits;
      const { item } = c;
      const transcript = this.outcome(n, c.heard.join(' '));
      this.deltas(c, c.heard.length, send);
      const ack = () => void send('input_audio_buffer.committed', { item_id: item, previous_item_id: null });
      // Acknowledgements keep the order of the commits, as on one real connection: each waits for the
      // one before it. Timers computed from the clock did not: on a busy event loop a later commit
      // could find the earlier acknowledgement due but not yet sent, and answer first.
      const ackMs = this.ackDelay(n);
      const acked = (c.acked = c.acked.then(() => (ackMs > 0 ? wait(ackMs) : undefined)).then(ack));
      Object.assign(c, { item: this.nextItem(), bytes: 0, heard: [], value: 0, run: 0, sent: 0 });
      if (transcript === 'silent') return;
      const finish = () =>
        setTimeout(() => {
          const about = { item_id: item, content_index: 0 };
          const name = 'conversation.item.input_audio_transcription';
          if (transcript === 'fail') {
            send(`${name}.failed`, {
              ...about,
              error: { type: 'server_error', code: 'x', message: 'secret' },
            });
          } else send(`${name}.completed`, { ...about, transcript });
        }, this.delay(n));
      void acked.then(finish);
    });
  }

  private hear(c: Conn, pcm: Buffer): void {
    for (let at = 0; at < pcm.length; at += BLOCK) {
      const part = pcm.subarray(at, at + BLOCK);
      let value = part.readInt16LE(0);
      if (this.script) {
        let peak = 0;
        for (let i = 0; i < part.length; i += 2) peak = Math.max(peak, Math.abs(part.readInt16LE(i)));
        value = peak > 1000 ? 1 : 0;
      }
      if (value !== c.value) c.run = 0;
      c.value = value;
      if (!value || ++c.run > 1) continue;
      const { script } = this;
      c.heard.push(script ? script[this.scripted++ % script.length]! : `w${(value - BASE) / 10}`);
    }
  }

  private deltas(c: Conn, upTo: number, send: (type: string, more: object) => unknown): void {
    if (this.muted(c.item)) return;
    for (; c.sent < upTo; c.sent++) {
      const delta = `${c.sent ? ' ' : ''}${c.heard[c.sent]}`;
      send('conversation.item.input_audio_transcription.delta', { item_id: c.item, content_index: 0, delta });
    }
  }
}
