import { phoneLabel, type LeadVoiceResult } from '@kenyx/shared';
import { ApiError } from './api.ts';
import { follows } from './follows.ts';
import { heardDigits, isMobile } from './mobileMask.ts';
import { wavBlob, type GateClip, type GateHint } from './speechGate.ts';
import { MicError, Microphone, type MicEnd, type MicFailure } from './voiceNote.ts';

// Quick lead by voice, hands-free: one tap, then people say their name and number one after another, for
// hours. Each thing said near the phone is recognised; when a name and a number are there, they are shown,
// counted down and saved without another touch, while listening goes on. What is doubtful is shown longer
// and saved marked for a check. It ends only when somebody ends it.

/** What was heard, shown before it is saved */
export interface Heard {
  noteId: string;
  name: string;
  phone: string;
  heard: string;
  /** What to look at twice */
  doubt?: ('name' | 'number' | 'parts')[];
}

/** One recognised clip, with when it was said (ms, by the clock) */
export interface Said extends Heard {
  from: number;
  to: number;
}

/** Shown this many seconds, then saved: heard clearly, or with a doubt */
export const CLEAR_S = 5;
export const DOUBT_S = 10;
/** A name and a number said apart belong together only when one follows the other this soon */
export const TOGETHER_MS = 20_000;
/** A number alone is shown after this long without a name */
export const NUMBER_ALONE_MS = 8000;
/** Fewer digits than this are no number, only a few digits */
export const SOME_DIGITS = 7;
/** A name with at least this many digits is worth keeping when nothing more comes */
const FEW_DIGITS = 4;
/** Speech this long without a name or number is somebody talking about something else */
const TALK_MS = 8000;
/** Clips in a row without a name or number: from then on there is a pause after each, longer every time */
export const USELESS_MAX = 5;
const REST_MS = [3000, 6000, 12_000, 20_000, 30_000];
/** A lead waits this long at most for what was said right after it, which may correct it */
const SETTLE_MS = 15_000;
/** Clips kept while the server cannot be reached; past that nobody is asked to speak */
const QUEUE_MAX = 60;
/** Until a clip that did not reach the server is sent again */
const AGAIN_MS = [1500, 4000, 8000, 15_000, 30_000];
/** An answer that takes longer is none: the connection is gone */
const ANSWER_MS = 60_000;
/** The microphone could not be opened again by itself: tried again after this */
const REOPEN_MS = [2000, 5000, 15_000, 30_000];

const digitsOf = (s: Heard) => heardDigits(s.phone);
/** How many digits were heard, also when they are too many for a mobile number */
export const countOf = (s: Heard) => s.phone.replace(/\D/g, '').length;
export const complete = (s: Heard) => isMobile(digitsOf(s));

/** Somebody of the team should look at it: no name, no complete mobile number, or two of something */
export const doubtful = (h: Heard) => !h.name || !complete(h) || !!h.doubt?.length;

export const withDoubt = (h: Heard, ...more: NonNullable<Heard['doubt']>): NonNullable<Heard['doubt']> => [
  ...new Set([...(h.doubt ?? []), ...more]),
];

export interface Decision {
  /** Show this, then save it */
  show?: Said;
  /** Keep this and listen for the other part */
  keep?: Said;
  /** Somebody else's, who said nothing more: saved marked for a check */
  save?: Said;
  /** Notes nobody needs any more */
  drop: string[];
  /** What was said was of no use, and why */
  useless?: 'unclear' | 'no-details' | 'talk';
}

/**
 * What to do with what was just said, given what is kept from before. A name and a number are put together
 * only when each was said without the other and soon after; someone who says both is always taken
 * alone, and digits are never joined. A number is never thrown away.
 */
export function decide(kept: Said | null, now: Said): Decision {
  const before = kept && now.from - kept.to <= TOGETHER_MS ? kept : null;
  /** What was kept does not belong to this: thrown away, unless it has digits that would be lost */
  const apart: Pick<Decision, 'drop' | 'save'> = !kept
    ? { drop: [] }
    : countOf(kept) >= FEW_DIGITS && digitsOf(kept) !== digitsOf(now)
      ? { drop: [], save: kept }
      : { drop: [kept.noteId] };
  const joined = (name: Said, number: Said): Said => ({
    ...number,
    name: name.name,
    heard: [before!.heard, now.heard].filter(Boolean).join(' … '),
    doubt: [...new Set([...(name.doubt ?? []), ...(number.doubt ?? []), 'parts' as const])],
  });
  const number = countOf(now) >= SOME_DIGITS;
  if (now.name && number) return { show: now, ...apart };
  if (number) {
    if (before?.name) return { show: joined(before, now), drop: [before.noteId] };
    // Not a complete mobile number: shown at once, so it can be said again
    if (!complete(now)) return { show: now, ...apart };
    const other = before && digitsOf(before) !== digitsOf(now);
    return { keep: other ? { ...now, doubt: withDoubt(now, 'number') } : now, ...apart };
  }
  if (now.name) {
    if (before && !before.name) return { show: joined(now, before), drop: [now.noteId] };
    return { keep: now, ...apart };
  }
  return {
    ...(before ? { keep: before } : apart),
    drop: [...(before ? [] : apart.drop), now.noteId],
    useless: !now.heard ? 'unclear' : now.to - now.from >= TALK_MS ? 'talk' : 'no-details',
  };
}

export type Notice =
  | { kind: 'unclear' | 'no-details'; heard: string }
  | { kind: 'talk' | 'no-sound' | 'nobody' | 'again' | 'lost'; heard?: undefined };

/** What was heard, on the screen */
export interface Card {
  heard: Heard;
  /** Saved by itself in so many seconds; null: somebody is changing it, and saves it */
  seconds: number | null;
}

export interface VoiceView {
  /** reading: no longer listening, the last words are being recognised */
  state: 'idle' | 'listening' | 'reading';
  /** The microphone is open: before that, what is said is lost */
  ready: boolean;
  /** Listening ended without anybody ending it, and needs a tap to go on */
  interrupted: boolean;
  speaking: boolean;
  capturing: boolean;
  hint: GateHint;
  /** Something said is being recognised */
  recognising: boolean;
  /** Not listening for a moment: too many voice notes in a minute, or much talk nearby */
  waiting: false | 'busy' | 'talk';
  /** What was said cannot be sent now: kept, and sent when the server answers again */
  offline: boolean;
  /** Heard so far, the other part still missing */
  kept: Said | null;
  card: Card | null;
  notice: Notice | null;
  /** For the level display; null while nothing is listened to */
  stream: MediaStream | null;
}
const REST: VoiceView = {
  state: 'idle',
  ready: false,
  interrupted: false,
  speaking: false,
  capturing: false,
  hint: null,
  recognising: false,
  waiting: false,
  offline: false,
  kept: null,
  card: null,
  notice: null,
  stream: null,
};

export interface VoiceLeadActions {
  recognise(audio: Blob, mimeType: string): Promise<LeadVoiceResult>;
  discard(noteId: string): Promise<unknown>;
  /** To be saved. `waits`: not sent before `settle`, since what is being said now may correct it */
  save(heard: Heard, check: boolean, waits: boolean): void;
  settle(noteId: string, check: boolean): void;
  /** Corrected before it was sent */
  withdraw(noteId: string): void;
  /** Voice cannot be used now. `noteId`: the recording the server kept */
  down(why: MicFailure | 'service', noteId: string | null): void;
  /** Voice notes a minute, a little under what the server allows */
  perMinute: number;
}

/** One thing said, ready to be sent */
interface Clip {
  audio: Blob;
  from: number;
  to: number;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
/** No answer within `ms` is no connection. */
export const answered = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise((done, fail) => {
    const t = window.setTimeout(() => fail(new ApiError(0, 'OFFLINE', 'No answer.')), ms);
    work.then(done, fail).finally(() => window.clearTimeout(t));
  });

export class VoiceLead {
  private view = REST;
  private listeners = new Set<() => void>();
  private mic: Microphone | null = null;
  private queue: Clip[] = [];
  private working = false;
  /** Raised when everything before is thrown away: answers that come later are not for this page */
  private round = 0;
  /** Nobody is listened to: somebody changes what is on the screen */
  private held = false;
  private freed: (() => void)[] = [];
  /** Somebody tapped the microphone and did not end it: it is opened again when it was taken away */
  private wanted = false;
  private reopenTimer = 0;
  private keptSince = 0;
  private useless = 0;
  private sent: number[] = [];
  /** Counts down what is on the screen */
  private clock = 0;
  private until = 0;
  /** Was somebody speaking when last looked */
  private spoke = false;
  /** On its way to be saved, unless what is being said now corrects it */
  private settling: Heard | null = null;
  private settleTimer = 0;
  /** Voice failed; the clip it failed on waits in the queue */
  private stuck = false;
  actions: VoiceLeadActions | null = null;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getView = () => this.view;
  private set(patch: Partial<VoiceView>) {
    const next = { ...this.view, ...patch };
    if ((Object.keys(patch) as (keyof VoiceView)[]).every((k) => next[k] === this.view[k])) return;
    this.view = next;
    this.listeners.forEach((l) => l());
  }

  /** Voice failed, and goes on with `wake` */
  get suspended(): boolean {
    return this.stuck;
  }

  /** To be called in a tap. */
  async start(): Promise<void> {
    if (this.mic) return this.resume();
    if (this.view.state !== 'idle') return;
    this.wanted = true;
    this.held = false;
    this.useless = 0;
    document.addEventListener('visibilitychange', this.back);
    window.addEventListener('focus', this.back);
    this.set({ state: 'listening', interrupted: false, notice: null });
    const err = await this.open();
    if (err) {
      this.cancel();
      return this.actions?.down(err.reason, null);
    }
    this.wake();
  }

  /** The reason when it could not be opened; null when it listens, or is no longer wanted */
  private async open(byItself = false): Promise<MicError | null> {
    const mic: Microphone = new Microphone({
      clip: (c) => this.mic === mic && !this.held && this.take(c),
      view: (v) => this.mic === mic && !this.held && this.look(v),
      end: (why) => this.mic === mic && this.ended(why),
    });
    this.mic = mic;
    try {
      await mic.open();
      if (byItself && this.mic === mic && !(await mic.running())) throw new MicError('missing');
      if (this.mic !== mic) return null;
      this.set({ state: 'listening', ready: true, interrupted: false, notice: null });
      if (this.held) mic.pause();
      else this.set({ stream: mic.stream });
      return null;
    } catch (err) {
      mic.close();
      if (this.mic !== mic) return null;
      this.mic = null;
      return err instanceof MicError ? err : new MicError('unsupported');
    }
  }

  /** The microphone was taken away (the page hidden, a call): opened again without a tap, if it can be. */
  private async reopen(attempt = 0): Promise<void> {
    window.clearTimeout(this.reopenTimer);
    if (!this.wanted || this.mic || document.visibilityState === 'hidden') return;
    const err = await this.open(true);
    if (!err || !this.wanted) return;
    this.set({ state: 'idle', interrupted: true });
    const ms = REOPEN_MS[attempt];
    if (err.reason === 'missing' && ms) {
      this.reopenTimer = window.setTimeout(() => void this.reopen(attempt + 1), ms);
    }
  }
  private back = () => {
    if (document.visibilityState !== 'hidden') void this.reopen();
  };

  private end() {
    this.wanted = false;
    window.clearTimeout(this.reopenTimer);
    document.removeEventListener('visibilitychange', this.back);
    window.removeEventListener('focus', this.back);
  }

  /** The person is done: what was said so far is recognised, and the microphone is let go. */
  finish(): void {
    const { mic, view } = this;
    if (!mic || !view.ready) return this.cancel();
    const { hint } = view;
    mic.finish();
    this.end();
    this.release();
    if (this.working || this.queue.length) return this.set({ state: 'reading' });
    this.settle();
    this.conclude(hint === 'dead' ? 'no-sound' : 'nobody');
  }

  /** Stops the microphone and throws away what is not saved yet. A lead whose time was up is saved. */
  cancel(): void {
    this.round++;
    this.queue = [];
    this.working = false;
    this.stuck = false;
    this.settle();
    this.end();
    this.release();
    this.stopClock();
    this.free();
    const { kept, card } = this.view;
    this.drop([kept?.noteId ?? '', card?.heard.noteId ?? '']);
    this.set(REST);
  }

  /** The page is left: what is shown is saved, unless somebody is changing it (that is kept as a draft). */
  leave(): void {
    this.saveShown();
    this.set({ card: null });
    this.cancel();
  }

  /** What was on the screen before the page was loaded again */
  restore(heard: Heard, changed: boolean): void {
    if (!this.view.card && heard.noteId) this.show(heard, changed);
  }

  /** Nobody is listened to, and nothing is saved by itself, until `resume`. */
  hold(): void {
    if (this.held) return;
    // What is being said right now is kept, and looked at afterwards
    this.mic?.finish();
    this.held = true;
    this.stopClock();
    this.mic?.pause();
    this.set({ speaking: false, capturing: false, hint: null, stream: null });
  }

  /** Listening goes on, and what is on the screen is counted down again. */
  resume(): void {
    const { card, waiting } = this.view;
    if (!this.held || card?.seconds === null || this.stuck) return;
    this.held = false;
    this.spoke = false;
    if (card) this.countDown(Math.max(3, card.seconds!));
    if (!waiting) this.hear();
    this.free();
  }
  private hear() {
    if (!this.mic || this.held) return;
    this.mic.resume();
    this.set({ stream: this.mic.stream });
  }

  // ---------- What is on the screen ----------

  /** Somebody changes it: no countdown any more, saved by hand. */
  edit(): void {
    const { card } = this.view;
    if (!card || card.seconds === null) return;
    this.hold();
    this.set({ card: { ...card, seconds: null } });
  }
  /** Save was pressed; `as`: what it was changed to */
  save(as?: Pick<Heard, 'name' | 'phone'> & { check: boolean }): void {
    const { card } = this.view;
    if (!card) return;
    this.commit(as ? { ...card.heard, name: as.name, phone: as.phone } : card.heard, false, as?.check);
    this.resume();
  }
  /** Thrown away, with its recording. */
  discard(): void {
    const { card } = this.view;
    if (!card) return;
    this.stopClock();
    this.drop([card.heard.noteId]);
    this.set({ card: null });
    this.resume();
  }

  /** Shown and counted down; without any digits there is nothing to save, so somebody has to type them. */
  private show({ noteId, name, phone, heard, doubt }: Heard, changed = false) {
    this.useless = 0;
    const { card } = this.view;
    if (card) this.commit(card.heard, false);
    const next: Heard = { noteId, name, phone, heard, ...(doubt?.length && { doubt }) };
    const seconds = changed || !countOf(next) ? null : doubtful(next) ? DOUBT_S : CLEAR_S;
    this.set({
      kept: null,
      notice: null,
      card: { heard: next, seconds },
      ...(!this.wanted && !this.queue.length && { state: 'idle' as const }),
    });
    if (seconds === null) this.hold();
    else if (!this.held) this.countDown(seconds);
  }

  private countDown(seconds: number) {
    this.stopClock();
    this.until = Date.now() + seconds * 1000;
    this.clock = window.setInterval(() => {
      const { card, capturing } = this.view;
      if (!card || card.seconds === null) return this.stopClock();
      const left = Math.ceil((this.until - Date.now()) / 1000);
      if (left <= 0) this.commit(card.heard, capturing || this.working || this.queue.length > 0);
      else if (left !== card.seconds) this.set({ card: { ...card, seconds: left } });
    }, 100);
  }
  private stopClock() {
    window.clearInterval(this.clock);
  }

  /** Gone from the screen and on its way to be saved. `waits`: until what is being said now is known */
  private commit(heard: Heard, waits: boolean, check = doubtful(heard)) {
    this.settle();
    if (this.view.card) {
      this.stopClock();
      this.set({ card: null });
    }
    if (waits) {
      this.settling = heard;
      this.settleTimer = window.setTimeout(() => this.settle(), SETTLE_MS);
    }
    this.actions?.save(heard, check, waits);
  }
  private settle(check = false) {
    window.clearTimeout(this.settleTimer);
    const heard = this.settling;
    this.settling = null;
    if (heard) this.actions?.settle(heard.noteId, check);
  }
  /** Nobody looks any more: what is shown or kept is saved now. */
  private saveShown() {
    const { card, kept } = this.view;
    this.settle();
    if (card && card.seconds !== null) this.commit(card.heard, false);
    if (kept && countOf(kept) >= FEW_DIGITS) {
      this.set({ kept: null });
      this.actions?.save(kept, true, false);
    }
  }

  // ---------- The microphone ----------

  private release() {
    this.mic?.close();
    this.mic = null;
    this.held = false;
    this.spoke = false;
    this.set({ ready: false, speaking: false, capturing: false, hint: null, stream: null });
  }
  private free() {
    for (const f of this.freed.splice(0)) f();
  }

  private drop(notes: string[]) {
    // One that fails goes with the daily sweep
    for (const n of notes.filter(Boolean)) void this.actions?.discard(n).catch(() => undefined);
  }

  private look({ speaking, capturing, hint }: { speaking: boolean; capturing: boolean; hint: GateHint }) {
    if (capturing) this.keptSince = Date.now();
    this.set({ speaking, capturing, hint, ...(speaking && this.view.notice && { notice: null }) });
    const began = capturing && !this.spoke;
    this.spoke = capturing;
    const { kept, card } = this.view;
    // Somebody begins to speak: what is shown makes room for them
    if (began && card && card.seconds !== null) return this.commit(card.heard, true);
    if (capturing || this.working || this.queue.length) return;
    // Nothing came of it (a cough, a knock)
    this.settle();
    if (!kept || card) return;
    const alone = Date.now() - this.keptSince;
    if (!kept.name && alone >= NUMBER_ALONE_MS) this.show(kept);
    else if (kept.name && alone >= TOGETHER_MS) {
      if (countOf(kept) >= FEW_DIGITS) return this.show(kept);
      // A name nobody gave a number for: perhaps it was only called out nearby
      this.drop([kept.noteId]);
      this.set({ kept: null });
    }
  }

  private ended(why: MicEnd) {
    const { held } = this;
    this.release();
    this.held = held;
    // The browser may throw a hidden page away
    if (why === 'hidden') return this.saveShown();
    this.set({ interrupted: true, state: 'idle', notice: { kind: 'lost' } });
    void this.reopen();
  }

  /** Nothing more will be heard: what there is, is shown; otherwise why there is nothing. */
  private conclude(why: NonNullable<Notice>['kind'] | null) {
    const { kept } = this.view;
    if (kept) return this.show(kept);
    const notice = why ? ({ kind: why } as Notice) : this.view.notice;
    this.set({ state: 'idle', recognising: false, waiting: false, offline: false, notice });
  }

  // ---------- What was said ----------

  private take(clip: GateClip) {
    const to = Date.now();
    this.queue.push({ audio: wavBlob(clip.samples), from: to - (clip.endMs - clip.startMs), to });
    void this.work();
  }

  private async work() {
    if (this.working || this.stuck) return;
    this.working = true;
    const { round } = this;
    this.set({ recognising: true });
    while (this.queue.length && round === this.round) {
      const r = await this.recognise(this.queue[0]!, round);
      // Somebody is changing what is on the screen: this comes after it
      while (r && this.held && round === this.round) await new Promise<void>((f) => this.freed.push(f));
      if (round !== this.round) {
        if (r) this.drop([r.noteId]);
        return;
      }
      if (!r) return;
      this.weigh(r, this.queue.shift()!);
      if (this.useless >= USELESS_MAX && this.mic && !this.queue.length) {
        const ms = REST_MS[Math.min(this.useless - USELESS_MAX, REST_MS.length - 1)]!;
        await this.pauseFor(ms, round, 'talk');
      }
    }
    if (round !== this.round) return;
    this.working = false;
    this.keptSince = Date.now();
    this.set({ recognising: false });
    if (!this.view.capturing) this.settle();
    if (!this.wanted && this.view.state === 'reading') this.conclude(null);
  }

  private weigh(r: LeadVoiceResult, clip: Clip) {
    const said: Said = {
      noteId: r.noteId,
      name: r.name ?? '',
      phone: r.phone ? phoneLabel(r.phone) : r.number,
      heard: r.heard,
      ...(r.several?.length && { doubt: r.several }),
      from: clip.from,
      to: clip.to,
    };
    const { card, kept } = this.view;
    const before = card?.heard ?? this.settling;
    if (before && !kept && this.afterLead(before, said)) return;
    this.settle();
    const last = !this.wanted && !this.queue.length;
    // Nothing more is coming: part of a number is better than none, to be completed by typing
    const d: Decision =
      last && !kept && (said.name || said.phone) ? { show: said, drop: [] } : decide(kept, said);
    this.drop(d.drop);
    if (d.save) this.commit(d.save, false, true);
    if (d.show) return this.show(d.show);
    // Room for what is asked for now
    if (d.keep && card) this.commit(card.heard, false);
    this.set({
      kept: d.keep ?? null,
      notice:
        d.useless === 'talk' ? { kind: 'talk' } : d.useless ? { kind: d.useless, heard: said.heard } : null,
    });
    this.useless = d.useless ? this.useless + 1 : 0;
  }

  /** Said right after a lead that is shown, or not sent yet: whether that was all there is to do with it */
  private afterLead(before: Heard, said: Said): boolean {
    const { card } = this.view;
    const f = follows(before, said);
    if (f.as === 'again' || f.as === 'instead') {
      this.useless = 0;
      this.drop([before.noteId, said.noteId].filter((n) => n !== f.heard.noteId));
      if (f.as === 'again' && card) this.set({ card: { ...card, heard: f.heard } });
      else if (f.heard === before) this.settle();
      else {
        if (this.settling) this.actions?.withdraw(before.noteId);
        window.clearTimeout(this.settleTimer);
        this.settling = null;
        this.stopClock();
        this.set({ card: null });
        this.show(f.heard);
      }
      return true;
    }
    if (f.as === 'unsure') {
      if (card) this.commit(before, false, true);
      else this.settle(true);
    }
    if (said.name || countOf(said) >= SOME_DIGITS) return false;
    // "Yes, right", or only "wrong": nothing to keep of it
    this.drop([said.noteId]);
    if (f.as === 'unsure') this.set({ notice: { kind: 'again' } });
    else this.settle();
    return true;
  }

  /**
   * The answer of the server; null when voice is down (said already) or this is no longer wanted. Without
   * a connection it is asked again until it answers, and listening goes on meanwhile.
   */
  private async recognise(clip: Clip, round: number): Promise<LeadVoiceResult | null> {
    for (let attempt = 0; ; attempt++) {
      await this.turn(round);
      if (round !== this.round || !this.actions) return null;
      this.sent.push(Date.now());
      try {
        const r = await answered(this.actions.recognise(clip.audio, 'audio/wav'), ANSWER_MS);
        if (round === this.round) this.set({ offline: false });
        return r;
      } catch (err) {
        if (round !== this.round) return null;
        const e = err instanceof ApiError ? err : null;
        if (e?.code === 'RATE_LIMITED') {
          await this.pauseFor(20_000, round, 'busy');
          continue;
        }
        // This clip only: the next one may be fine
        if (e && ['AUDIO_INVALID', 'BAD_REQUEST', 'TOO_LONG'].includes(e.code)) {
          return { noteId: '', name: null, phone: null, number: '', check: true, heard: '' };
        }
        if (e?.temporary && e.code !== 'VOICE_UNAVAILABLE' && e.code !== 'VOICE_LIMIT') {
          this.set({ offline: true });
          const ms = AGAIN_MS[Math.min(attempt, AGAIN_MS.length - 1)]!;
          if (this.queue.length >= QUEUE_MAX) await this.pauseFor(ms, round, 'busy');
          else await wait(ms);
          continue;
        }
        const note = e?.details?.noteId;
        // Typing instead; the clip is kept until voice works again (`wake`)
        this.saveShown();
        this.stuck = true;
        this.working = false;
        this.hold();
        this.set({ recognising: false, offline: false, ...(!this.mic && { state: 'idle' }) });
        this.actions.down('service', typeof note === 'string' ? note : null);
        return null;
      }
    }
  }

  /** What voice failed on was typed meanwhile. */
  typed(): void {
    if (this.stuck) this.queue.shift();
  }
  /** Voice is tried again, beginning with what it failed on. */
  wake(): void {
    if (!this.stuck) return;
    this.stuck = false;
    this.resume();
    if (this.queue.length) void this.work();
  }

  /** Not more voice notes a minute than the server takes. */
  private async turn(round: number) {
    const max = this.actions?.perMinute ?? 8;
    this.sent = this.sent.filter((t) => t > Date.now() - 60_000);
    if (this.sent.length < max) return;
    await this.pauseFor(this.sent[this.sent.length - max]! + 60_000 - Date.now(), round, 'busy');
  }

  /** Nobody is asked to speak while their words would only wait. */
  private async pauseFor(ms: number, round: number, why: 'busy' | 'talk') {
    // What is being said right now still counts
    this.mic?.finish();
    this.mic?.pause();
    this.spoke = false;
    this.set({ waiting: why, speaking: false, capturing: false, hint: null });
    await wait(ms);
    if (round !== this.round) return;
    this.set({ waiting: false });
    this.hear();
  }
}
