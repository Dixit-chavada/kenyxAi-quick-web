import { createHmac } from 'node:crypto';
import { LIVE_BYTES_PER_MS, LIVE_CLOSE, LIVE_HEADER_BYTES, LIVE_STOP, type LiveMessage } from '@kenyx/shared';
import type { WebSocket } from 'ws';
import type { Actor, AppContext } from '../context.ts';
import { AppError, conflict } from '../errors.ts';
import { LIVE_DEFAULTS, LiveSession, type LiveOptions } from './session.ts';
import { checkLiveTarget, type LiveTarget } from './store.ts';

/** One frame is 100 ms (4.8 KB). Nothing larger than this is accepted. */
export const LIVE_MAX_MESSAGE = 16 * 1024;
const TICK_MS = 5_000;
/** The browser may send what it kept during an interruption faster than real time. */
const BURST_MS = 90_000;
const MAX_EARLY_FRAMES = 1200;

interface Entry {
  session: LiveSession;
  client: string;
  token: string;
  socket: WebSocket | null;
  grace: ReturnType<typeof setTimeout> | undefined;
}
export interface LiveRequest extends LiveTarget {
  /** Chosen by the recorder. The same recorder may reconnect; nobody else may join. */
  client: string;
  token: string;
}

/** All live transcriptions of this process: at most one browser connection per recording. */
export class LiveHub {
  private readonly entries = new Map<string, Entry>();
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly options: LiveOptions;
  private ticks = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly authenticate: (token: string) => Promise<Actor | null>,
    options: Partial<LiveOptions> = {},
  ) {
    this.options = { ...LIVE_DEFAULTS, ...options };
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  /** Everything that can be refused before the connection is accepted. */
  async check(request: LiveRequest): Promise<void> {
    if (!this.ctx.providers.live) {
      throw new AppError(503, 'LIVE_NOT_CONFIGURED', 'Live transcription is not set up on the server.');
    }
    await checkLiveTarget(this.ctx, request);
    if (this.taken(request)) {
      throw conflict('LIVE_TAKEN', 'This recording already has a live connection.');
    }
  }

  private taken({ recordingId, client }: LiveRequest): boolean {
    const entry = this.entries.get(recordingId);
    return !!entry && (entry.client !== client || entry.session.isFinishing);
  }

  accept(socket: WebSocket, request: LiveRequest): void {
    const provider = this.ctx.providers.live;
    if (!provider) return socket.close(LIVE_CLOSE.unavailable);
    if (this.taken(request)) return socket.close(LIVE_CLOSE.taken);
    const { actor, sessionId, recordingId, client, token } = request;

    let entry = this.entries.get(recordingId);
    if (entry) {
      // The recorder came back, perhaps before the old connection was noticed to be dead.
      const old = entry.socket;
      entry.socket = null;
      old?.terminate();
      clearTimeout(entry.grace);
    } else {
      const safetyId = createHmac('sha256', this.ctx.config.AUTH_SECRET).update(actor.userId).digest('hex');
      const target = { actor, sessionId, recordingId };
      const session = new LiveSession(this.ctx, provider, target, safetyId, this.options, (reason) => {
        this.entries.delete(recordingId);
        created.socket?.close(LIVE_CLOSE[reason]);
      });
      const created: Entry = { session, client, token, socket: null, grace: undefined };
      entry = created;
      this.entries.set(recordingId, entry);
    }
    entry.token = token;
    this.serve(entry, socket, recordingId);
  }

  private serve(entry: Entry, socket: WebSocket, recordingId: string): void {
    entry.socket = socket;
    const { session } = entry;
    const started = Date.now();
    const maxMs = (this.ctx.config.RECORDING_MAX_DURATION_SECONDS + 60) * 1000;
    let received = 0;
    let alive = true;
    // Frames that arrive while the meeting is being loaded.
    let early: { ms: number; pcm: Buffer }[] | null = [];
    let stopping = false;
    let refused = false;

    const refuse = () => {
      refused = true;
      socket.close(LIVE_CLOSE.refused);
    };
    const send = (m: LiveMessage) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
    };
    const stop = async () => {
      await this.end(recordingId, entry);
      socket.close(1000);
    };
    const ping = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 10_000);

    socket.on('pong', () => (alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('message', (raw, isBinary) => {
      alive = true;
      if (entry.socket !== socket || stopping || refused) return;
      const data = raw as Buffer;
      if (!isBinary) {
        if (data.toString('utf8') !== LIVE_STOP) return refuse();
        stopping = true;
        if (!early) void stop();
        return;
      }
      const size = data.length - LIVE_HEADER_BYTES;
      if (size <= 0 || size % LIVE_BYTES_PER_MS) return refuse();
      const ms = data.readUInt32LE(0);
      received += size / LIVE_BYTES_PER_MS;
      if (ms > maxMs || received > (Date.now() - started) * 1.1 + BURST_MS) return refuse();
      // Copied, because the socket reuses its buffer, and aligned for reading samples.
      const pcm = Buffer.from(data.subarray(LIVE_HEADER_BYTES));
      if (!early) return session.push(ms, pcm);
      if (early.length >= MAX_EARLY_FRAMES) return refuse();
      early.push({ ms, pcm });
    });
    socket.on('close', () => {
      clearInterval(ping);
      if (entry.socket !== socket) return;
      entry.socket = null;
      session.detach();
      clearTimeout(entry.grace);
      entry.grace = setTimeout(() => void this.end(recordingId, entry), this.options.graceMs);
    });

    session.attach(send).then(
      () => {
        if (entry.socket !== socket) return;
        const waiting = early!;
        early = null;
        for (const { ms, pcm } of waiting) session.push(ms, pcm);
        if (stopping) void stop();
      },
      () => {
        // The recording was closed in the meantime, or the database is not available.
        if (this.entries.get(recordingId) === entry) this.entries.delete(recordingId);
        void session.finish(0);
        socket.close(1011);
      },
    );
  }

  /** Finishes a session and forgets it. Until then nobody else can take the recording over. */
  private async end(recordingId: string, entry: Entry, waitMs?: number): Promise<void> {
    clearTimeout(entry.grace);
    try {
      await entry.session.finish(waitMs);
    } catch (err) {
      this.ctx.log.error({ err: (err as Error).name }, 'could not finish live transcription');
    }
    if (this.entries.get(recordingId) === entry) this.entries.delete(recordingId);
  }

  private tick(): void {
    const checkAccess = ++this.ticks % 6 === 0;
    for (const [recordingId, entry] of this.entries) {
      entry.session.tick();
      if (checkAccess) void this.checkAccess(recordingId, entry);
    }
  }

  /** Access can end while a connection is open: an expired session or a deactivated account. */
  private async checkAccess(recordingId: string, entry: Entry): Promise<void> {
    let actor: Actor | null;
    try {
      actor = await this.authenticate(entry.token);
    } catch {
      return; // the database is briefly away; the next check decides
    }
    const { actor: known } = entry.session.target;
    if (actor?.userId === known.userId && actor.role === known.role) return;
    this.signOut(recordingId, entry);
  }

  private signOut(recordingId: string, entry: Entry): void {
    const { socket } = entry;
    entry.socket = null;
    entry.session.detach();
    socket?.close(LIVE_CLOSE.signedOut);
    void this.end(recordingId, entry);
  }

  /** Called when recordings are cancelled: their live text stops without finishing anything. */
  cancel(recordingIds: string[]): void {
    for (const id of recordingIds) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      clearTimeout(entry.grace);
      entry.session.cancel();
      this.entries.delete(id);
    }
  }

  /** Called on sign-out. What was said before is still finished and stored. */
  signedOut(token: string): void {
    for (const [id, entry] of this.entries) if (entry.token === token) this.signOut(id, entry);
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    await Promise.all([...this.entries].map(([id, entry]) => this.end(id, entry, 3000)));
  }
}
