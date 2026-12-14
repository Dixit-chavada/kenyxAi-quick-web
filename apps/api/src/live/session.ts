import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { LIVE_BYTES_PER_MS, type LiveMessage, type LiveTurn } from '@kenyx/shared';
import { recordUsage, type AppContext } from '../context.ts';
import { AppError } from '../errors.ts';
import type { LiveConnection, LiveTranscriptionProvider } from '../providers/types.ts';
import { display } from '../providers/typed.ts';
import { toLatin } from '../providers/latin.ts';
import { backoffMs } from '../retry.ts';
import { loadTurns, storeTurn, type LiveTarget } from './store.ts';
import { STOP_SILENCE_MS, TurnCutter, type Turn } from './turns.ts';

export interface LiveOptions {
  /** How long an unfinished recording waits for its browser to come back. */
  graceMs: number;
  /** How long Stop waits for the last texts. */
  finishMs: number;
  /** A committed turn without a text after this time is left to the batch path. */
  turnTimeoutMs: number;
  /** Audio kept while the provider cannot be reached. */
  maxBacklogMs: number;
  retryBaseMs: number;
  /** Overrides the provider's own renewal age. Used by tests. */
  renewAfterMs?: number;
}
export const LIVE_DEFAULTS: LiveOptions = {
  graceMs: 15_000,
  finishMs: 10_000,
  turnTimeoutMs: 60_000,
  maxBacklogMs: 120_000,
  retryBaseMs: 500,
};
const PARTIAL_EVERY_MS = 100;
const MAX_WAITING_BYTES = 16 * 1024 * 1024;
/** Text is expected for this much speech. Without it the saved recording is asked again. */
const MUST_HAVE_TEXT_MS = 1500;

interface RelayTurn extends Turn {
  link: Link | null;
  sent: number;
  committedAt: number | null;
  text: string;
  itemId: string | null;
  /** Finished text that is being stored */
  storing: boolean;
}

/** One session with the provider. */
interface Link {
  conn: LiveConnection;
  ready: boolean;
  openedAt: number;
  sentMs: number;
  /** Committed or being sent, not yet matched to an item, in commit order */
  unbound: RelayTurn[];
  items: Map<string, RelayTurn>;
  /** Finished texts that arrived before we learned which turn they belong to */
  early: Map<string, string | null>;
  /** Text so far of each item, kept apart in case an item was matched to the wrong turn first */
  texts: Map<string, string>;
  draining: boolean;
}

/**
 * Live transcription of one recording. It outlives single connections: the browser may
 * reconnect, and the session with the provider is replaced before it gets too old. Audio is kept
 * until its text is stored, so a turn is sent again after a failure and stored exactly once.
 */
export class LiveSession {
  readonly id = randomUUID();
  private send: ((m: LiveMessage) => void) | null = null;
  private cutter!: TurnCutter<RelayTurn>;
  private transcriptId = '';
  private nextSeq = 0;
  /** Turns whose text is not stored yet, in spoken order */
  private turns: RelayTurn[] = [];
  private links = new Set<Link>();
  private current: Link | null = null;
  private next: Link | null = null;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private partialTimer: ReturnType<typeof setTimeout> | undefined;
  private changed = new Set<RelayTurn>();
  private waiters: (() => void)[] = [];
  private finishing: Promise<void> | null = null;
  /** Set when live text cannot go on at all */
  private over = false;
  private savedMs = -1;
  private records = new Set<Promise<void>>();
  /** The recording was thrown away: nothing more is written or sent to Claude. */
  private cancelled = false;
  /** What was said in the last turns, for the meaning of the next one */
  private recent: string[] = [];
  readonly loaded: Promise<void>;

  constructor(
    private readonly ctx: AppContext,
    private readonly provider: LiveTranscriptionProvider,
    readonly target: LiveTarget,
    private readonly safetyId: string,
    private readonly options: LiveOptions,
    /** Live text has ended for a reason the browser must know. */
    private readonly onOver: (reason: 'unavailable' | 'recordingClosed') => void,
  ) {
    this.loaded = this.load();
  }

  get isFinishing(): boolean {
    return this.finishing !== null || this.over;
  }

  private async load(): Promise<void> {
    const { transcriptId, nextSeq, turns } = await loadTurns(this.ctx, this.target);
    this.transcriptId = transcriptId;
    this.nextSeq = nextSeq;
    this.cutter = new TurnCutter(Math.max(0, ...turns.map((x) => x.endMs)), (turn) => {
      const created: RelayTurn = {
        ...turn,
        seq: this.nextSeq++,
        link: null,
        sent: 0,
        committedAt: null,
        text: '',
        itemId: null,
        storing: false,
      };
      this.turns.push(created);
      return created;
    });
    if (!this.over) this.connect();
  }

  // ---------- The browser ----------

  /** Connects a browser. It gets everything finished so far, because messages may have been lost. */
  async attach(send: (m: LiveMessage) => void): Promise<void> {
    await this.loaded;
    // Texts that are stored during the query wait until the browser knows where it stands.
    const meanwhile: LiveMessage[] = [];
    this.send = (m) => meanwhile.push(m);
    const { turns } = await loadTurns(this.ctx, this.target);
    this.send = send;
    send({ type: 'ready', session: this.id, resumeMs: this.cutter.positionMs });
    for (const turn of turns) if (turn.text) send({ type: 'final', ...turn });
    for (const turn of this.turns) if (turn.text) this.sendPartial(turn);
    meanwhile.forEach(send);
    this.sendStatus();
    this.savedMs = -1;
    this.reportSaved();
  }

  detach(): void {
    this.send = null;
  }

  push(atMs: number, pcm: Buffer): void {
    if (this.isFinishing) return;
    this.cutter.push(atMs, pcm);
    this.limitBacklog();
    this.pump();
    this.reportSaved();
  }

  /** Called every few seconds. */
  tick(): void {
    const late = Date.now() - this.options.turnTimeoutMs;
    for (const turn of [...this.turns]) {
      if (turn.committedAt !== null && turn.committedAt < late && !turn.storing) this.lose(turn);
    }
    this.renewIfOld();
    // A sign of life, so that the browser notices a dead connection.
    this.sendStatus();
  }

  private sendStatus(): void {
    this.send?.({ type: 'status', state: this.current?.ready ? 'live' : 'reconnecting' });
  }

  // ---------- Connections to the provider ----------

  private connect(): Link {
    const link: Link = {
      conn: null as unknown as LiveConnection,
      ready: false,
      openedAt: Date.now(),
      sentMs: 0,
      unbound: [],
      items: new Map(),
      early: new Map(),
      texts: new Map(),
      draining: false,
    };
    this.links.add(link);
    if (this.current) this.next = link;
    else this.current = link;
    link.conn = this.provider.connect(
      {
        ready: () => {
          link.ready = true;
          this.attempts = 0;
          if (link === this.current) this.send?.({ type: 'status', state: 'live' });
          this.pump();
        },
        committed: (item) => this.bind(link, item),
        delta: (item, text) => {
          link.texts.set(item, (link.texts.get(item) ?? '') + text);
          const turn = this.turnOf(link, item);
          if (!turn || turn.storing) return;
          turn.text = link.texts.get(item)!;
          this.changed.add(turn);
          this.partialTimer ??= setTimeout(() => this.sendPartials(), PARTIAL_EVERY_MS);
        },
        completed: (item, text) => this.settle(link, item, text),
        failed: (item, ref, reason) => {
          this.ctx.log.warn({ reason }, 'live transcription reported an error');
          if (item) return this.settle(link, item, null);
          const refused = ref && link.unbound.find((x) => this.refOf(x) === ref);
          if (!refused) return;
          // No "committed" will follow, so it must not take the answer of the next turn.
          link.unbound = link.unbound.filter((x) => x !== refused);
          this.lose(refused);
        },
        closed: (permanent, reason) => this.dropped(link, permanent, reason),
        warn: (reason) => this.ctx.log.warn({ reason }, 'live transcription'),
      },
      this.safetyId,
    );
    return link;
  }

  private refOf = (turn: RelayTurn) => `turn_${turn.seq}`;

  private dropped(link: Link, permanent: boolean, reason: string): void {
    if (!this.links.has(link)) return;
    this.forget(link);
    if (this.over) return;
    this.ctx.log.warn({ reason, permanent }, 'live transcription connection ended');
    // Its unfinished turns are sent again. Their text so far stays visible until it is replaced.
    for (const turn of this.turns) {
      if (turn.link !== link || turn.storing) continue;
      turn.link = null;
      turn.sent = 0;
      turn.committedAt = null;
      turn.text = '';
      turn.itemId = null;
      this.changed.delete(turn);
    }
    if (link === this.next) {
      this.next = null;
      if (this.current) return;
    } else if (link === this.current) {
      this.current = this.next;
      this.next = null;
    }
    if (permanent && !this.current) {
      this.giveUp('unavailable');
      return;
    }
    if (this.current?.ready) return this.pump();
    this.send?.({ type: 'status', state: 'reconnecting' });
    if (this.current) return;
    const { retryBaseMs } = this.options;
    const wait = retryBaseMs / 2 + backoffMs(this.attempts++, retryBaseMs, 10_000);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      if (!this.over && !this.current) this.connect();
    }, wait);
  }

  /** Closes a connection and records what it used. */
  private forget(link: Link): void {
    if (!this.links.delete(link)) return;
    link.conn.close();
    const seconds = link.sentMs / 1000;
    if (!link.ready || seconds > 0) {
      const { tenantId } = this.target.actor;
      const age = Date.now() - link.openedAt;
      const usage = { tenantId, operation: 'transcribe_live' };
      const record = recordUsage(this.ctx, this.provider, usage, link.ready, age, { audioSeconds: seconds });
      this.records.add(record);
      void record.finally(() => this.records.delete(record));
    }
  }

  private renewIfOld(): void {
    const link = this.current;
    if (!link?.ready || this.next || this.isFinishing) return;
    if (Date.now() - link.openedAt >= (this.options.renewAfterMs ?? this.provider.renewAfterMs)) {
      this.connect();
    }
  }

  // ---------- Audio to the provider ----------

  private pump(): void {
    const inProgress = () =>
      this.turns.find((x) => x.link !== null && x.link === this.current && x.committedAt === null);
    const running = inProgress();
    if (running && this.current?.ready) {
      this.feed(running);
      // Turns never overlap in the provider's buffer, so nothing else is sent before this one ends.
      if (running.committedAt === null) return;
    }
    // Between two turns is the moment to move to the new session: no word is cut or sent twice.
    if (this.next?.ready && !inProgress()) {
      const old = this.current;
      this.current = this.next;
      this.next = null;
      if (old) {
        old.draining = true;
        this.closeIfDrained(old);
      }
    }
    const link = this.current;
    if (!link?.ready) return;
    for (const turn of this.turns) {
      if (turn.link !== null || turn.storing) continue;
      turn.link = link;
      link.unbound.push(turn);
      this.feed(turn);
      if (turn.committedAt === null) return;
    }
  }

  private feed(turn: RelayTurn): void {
    const link = turn.link!;
    for (; turn.sent < turn.audio.length; turn.sent++) {
      const pcm = turn.audio[turn.sent]!;
      link.conn.append(pcm);
      link.sentMs += pcm.length / 48;
    }
    if (turn.ended) {
      link.conn.commit(this.refOf(turn));
      turn.committedAt = Date.now();
    }
    if (link.conn.waitingBytes() > MAX_WAITING_BYTES) {
      setImmediate(() => this.links.has(link) && this.dropped(link, false, 'connection too slow'));
    }
  }

  /** Bounds memory while the provider is away. The saved recording still has the audio. */
  private limitBacklog(): void {
    let held = this.turns.reduce((n, x) => n + (x.endMs - x.startMs), 0);
    for (const turn of [...this.turns]) {
      if (held <= this.options.maxBacklogMs) return;
      if (!turn.ended || turn.storing) continue;
      held -= turn.endMs - turn.startMs;
      this.lose(turn);
    }
  }

  // ---------- Text from the provider ----------

  /** The n-th committed answer belongs to the n-th commit, whatever we assumed from early text. */
  private bind(link: Link, item: string): void {
    const turn = link.unbound.shift();
    if (!turn) return;
    const guessed = link.items.get(item);
    if (guessed !== turn) {
      const displaced: string[] = [];
      for (const [id, other] of link.items) {
        if (other !== turn) continue;
        link.items.delete(id);
        displaced.push(id);
      }
      link.items.set(item, turn);
      // Text of this item was shown under another turn: it moves here.
      this.retext(turn, link.texts.get(item) ?? '');
      if (guessed && !guessed.storing) {
        const own = guessed.itemId ?? [...link.items].find(([, x]) => x === guessed)?.[0];
        this.retext(guessed, (own && link.texts.get(own)) || '');
      }
      // Items that were taken for this turn belong to a later one.
      for (const id of displaced) {
        const later = this.turnOf(link, id);
        if (later && !later.storing) this.retext(later, link.texts.get(id) ?? '');
      }
    }
    turn.itemId = item;
    const early = link.early.get(item);
    if (early !== undefined) {
      link.early.delete(item);
      this.settle(link, item, early);
    }
  }

  private retext(turn: RelayTurn, text: string): void {
    if (turn.text === text) return;
    turn.text = text;
    this.changed.add(turn);
    this.partialTimer ??= setTimeout(() => this.sendPartials(), PARTIAL_EVERY_MS);
  }

  /** Text of a turn being spoken arrives before its commit: it belongs to the first open turn. */
  private turnOf(link: Link, item: string): RelayTurn | undefined {
    const known = link.items.get(item);
    if (known) return known;
    const taken = new Set(link.items.values());
    const turn = link.unbound.find((x) => !taken.has(x));
    if (turn) link.items.set(item, turn);
    return turn;
  }

  private settle(link: Link, item: string, text: string | null): void {
    const turn = link.items.get(item);
    if (!turn || turn.itemId !== item) {
      link.early.set(item, text);
      return;
    }
    link.texts.delete(item);
    if (turn.storing || !this.turns.includes(turn)) return;
    const said = text?.trim() ?? '';
    // Silence is a valid answer for noise, but not for speech.
    const suspicious = !said && (turn.voicedMs >= MUST_HAVE_TEXT_MS || turn.text.trim() !== '');
    if (text === null || suspicious) return this.lose(turn);
    turn.storing = true;
    this.changed.delete(turn);
    // The finished words at once, typed; Claude's careful version replaces them a moment later.
    if (said && this.ctx.providers.latin) {
      turn.text = said;
      this.sendPartial(turn);
    }
    void this.store(turn, said);
  }

  private async store(turn: RelayTurn, text: string): Promise<void> {
    const { seq, startMs, endMs, coveredFromMs, itemId } = turn;
    if (this.cancelled) return;
    const textLatin = await this.latin(text);
    if (this.cancelled) return;
    // Never Indian script in the browser: the instant transliteration when Claude did not answer.
    const final: LiveTurn = { turn: seq, startMs, endMs, text: textLatin ?? this.shown(text) };
    try {
      await this.write({ ...final, text, textLatin, coveredFromMs, itemId });
    } catch (err) {
      const closed = err instanceof AppError;
      if (!closed) this.ctx.log.error({ err: errorName(err) }, 'could not store live text');
      this.lose(turn);
      if (closed) this.giveUp('recordingClosed');
      return;
    }
    this.send?.({ type: 'final', ...final });
    this.remove(turn);
  }

  /**
   * A finished turn in English letters, shown in place of the script it was transcribed in. Null
   * when there is no writer or it failed; the transcription job after Stop tries again.
   */
  private async latin(text: string): Promise<string | null> {
    const writer = this.ctx.providers.latin;
    if (!writer) {
      const written = this.shown(text);
      return written === text ? null : written;
    }
    const context = this.recent.slice();
    this.recent = [...this.recent, text].slice(-2);
    const started = Date.now();
    const target = { tenantId: this.target.actor.tenantId, operation: 'latin_live' };
    try {
      const latin = await toLatin(writer, text, context);
      if (latin.usage.inputTokens) {
        this.track(recordUsage(this.ctx, writer, target, true, Date.now() - started, latin));
      }
      return latin.text;
    } catch (err) {
      this.ctx.log.warn({ err: errorName(err) }, 'could not write live text in English letters');
      this.track(recordUsage(this.ctx, writer, target, false, Date.now() - started, {}));
      return null;
    }
  }

  /** Text as the browser may show it: in English letters unless the organization turned that off */
  private shown = (text: string) => display(this.ctx.config.LATIN_SCRIPT, text);

  private track(record: Promise<void>): void {
    this.records.add(record);
    void record.finally(() => this.records.delete(record));
  }

  private async write(turn: Parameters<typeof storeTurn>[4]): Promise<void> {
    const name = `${this.provider.name}/${this.provider.model}`;
    for (let attempt = 1; ; attempt++) {
      try {
        return await storeTurn(this.ctx, this.target, this.transcriptId, name, turn);
      } catch (err) {
        if (err instanceof AppError || attempt >= 3) throw err;
        await sleep(200 * attempt);
      }
    }
  }

  /** Leaves a turn to the batch path: it is not stored, so it shows up as a gap. */
  private lose(turn: RelayTurn): void {
    if (!this.turns.includes(turn)) return;
    this.send?.({ type: 'lost', turn: turn.seq });
    this.remove(turn);
  }

  private remove(turn: RelayTurn): void {
    this.turns = this.turns.filter((x) => x !== turn);
    this.changed.delete(turn);
    turn.audio = [];
    this.reportSaved();
    if (turn.link?.draining) this.closeIfDrained(turn.link);
    if (!this.turns.length) this.waiters.splice(0).forEach((done) => done());
  }

  private closeIfDrained(link: Link): void {
    if (!this.turns.some((x) => x.link === link)) this.forget(link);
  }

  private sendPartials(): void {
    this.partialTimer = undefined;
    for (const turn of this.changed) this.sendPartial(turn);
    this.changed.clear();
  }

  private sendPartial(turn: RelayTurn): void {
    const { seq, startMs, endMs, text } = turn;
    // Never Indian script in the browser, not even for a moment.
    this.send?.({ type: 'partial', turn: seq, startMs, endMs, text: this.shown(text.trim()) });
  }

  private reportSaved(): void {
    const ms = this.turns[0]?.coveredFromMs ?? this.cutter.positionMs;
    if (this.savedMs >= 0 && ms < this.savedMs + 500) return;
    this.savedMs = ms;
    this.send?.({ type: 'saved', ms });
  }

  // ---------- The end ----------

  /** Ends the last turn, waits a bounded time for its text and closes everything. */
  finish(waitMs = this.options.finishMs): Promise<void> {
    this.finishing ??= this.runFinish(waitMs);
    return this.finishing;
  }

  private async runFinish(waitMs: number): Promise<void> {
    try {
      await this.loaded;
    } catch {
      return this.close();
    }
    if (!this.over) {
      const last = this.cutter.open;
      if (last) {
        // Only for the model, to hear the last word to its end; the recording ends where it ended.
        const end = this.cutter.positionMs;
        this.cutter.push(end, Buffer.alloc(STOP_SILENCE_MS * LIVE_BYTES_PER_MS));
        last.endMs = Math.min(last.endMs, end);
        this.cutter.positionMs = end;
        this.cutter.cursorMs = Math.min(this.cutter.cursorMs, end);
      }
      this.cutter.end();
      this.pump();
      if (this.turns.length) {
        const timeout = new AbortController();
        await Promise.race([
          new Promise<void>((done) => this.waiters.push(done)),
          sleep(waitMs, undefined, { signal: timeout.signal }).catch(() => undefined),
        ]);
        timeout.abort();
      }
      this.sendPartials();
      for (const turn of [...this.turns]) if (!turn.storing) this.lose(turn);
      // The silence at the end is accounted for too, so that nobody transcribes it again.
      const { cursorMs, positionMs } = this.cutter;
      if (positionMs > cursorMs) {
        const silence = { turn: this.nextSeq++, startMs: cursorMs, endMs: positionMs, text: '' };
        await this.write({ ...silence, coveredFromMs: cursorMs, itemId: null }).catch(() => undefined);
      }
    }
    this.send?.({ type: 'finished' });
    this.close();
    await Promise.all(this.records);
  }

  /** The recording was cancelled: everything stops at once, nothing more is sent or stored. */
  cancel(): void {
    this.cancelled = true;
    this.giveUp('recordingClosed');
  }

  private giveUp(reason: 'unavailable' | 'recordingClosed'): void {
    if (this.over) return;
    for (const turn of [...this.turns]) if (!turn.storing) this.lose(turn);
    this.close();
    this.onOver(reason);
  }

  private close(): void {
    this.over = true;
    clearTimeout(this.retry);
    clearTimeout(this.partialTimer);
    this.partialTimer = undefined;
    for (const link of [...this.links]) this.forget(link);
    this.current = this.next = null;
    this.waiters.splice(0).forEach((done) => done());
  }
}

/** Database errors can quote the values of a query, which would be transcript text. */
const errorName = (err: unknown) => (err instanceof Error ? err.name : 'unknown');
