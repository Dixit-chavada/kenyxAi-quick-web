import { phoneLabel, type LeadDiscardReason, type LeadVoiceResult } from '@kenyx/shared';
import { ApiError } from './api.ts';
import { follows, sameName } from './follows.ts';
import { formatMobile, heardDigits, isMobile, MOBILE_DIGITS } from './mobileMask.ts';
import { GATE_RATE, wavBlob, type GateClip, type GateHint } from './speechGate.ts';
import { MicError, Microphone, type MicEnd, type MicProblem } from './voiceNote.ts';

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
  /** Written on the card by somebody, never heard */
  note?: string;
}

/** One recognised clip, with when it was said (ms, by the clock) */
export interface Said extends Heard {
  from: number;
  to: number;
  /** Its sound, while the other part is missing */
  audio?: Float32Array;
}

/** Shown this many seconds, then saved: heard clearly, or with a doubt */
export const CLEAR_S = 5;
export const DOUBT_S = 10;
/** A name and a number said apart belong together only when one follows the other this soon */
export const TOGETHER_MS = 20_000;
/** A number without a name, or nearly a number, is shown after this long without the rest */
export const ALONE_MS = 8000;
/** Fewer digits than this are no number, only a few digits */
export const SOME_DIGITS = 7;
/** With at least this many digits something is saved when nothing more comes: with a name, and without */
const FEW_DIGITS = 4;
const MANY_DIGITS = 6;
/** Fewer digits than this, with nothing else, are said in any talk */
const PART_DIGITS = 2;
/** Speech this long without a name or number is somebody talking about something else */
const TALK_MS = 8000;
/** Two parts are recognised again as one sound when it is not longer than this (seconds) */
const BOTH_S = 28;
/** A lead waits this long at most for what was said right after it, which may correct it */
const SETTLE_MS = 15_000;
/** Clips kept while the server cannot be reached; past that nobody is asked to speak */
const QUEUE_MAX = 60;
/** Until a clip that did not reach the server, or that voice failed on, is sent again */
const AGAIN_MS = [1500, 4000, 8000, 15_000, 30_000, 60_000];
/** An answer that takes longer is none: the connection is gone */
const ANSWER_MS = 60_000;
/** The microphone could not be opened again by itself: tried again after this */
const REOPEN_MS = [2000, 5000, 15_000, 30_000];

const digitsOf = (s: Heard) => heardDigits(s.phone);
/** How many digits were heard, also when they are too many for a mobile number */
export const countOf = (s: Heard) => s.phone.replace(/\D/g, '').length;
export const complete = (s: Heard) => isMobile(digitsOf(s));

const rawDigits = (s: Heard) =>
  digitsOf(s).length === MOBILE_DIGITS ? digitsOf(s) : s.phone.replace(/\D/g, '');
/** Worth saving, to be checked, when the rest is never said */
const worth = (s: Heard) => countOf(s) >= (s.name ? FEW_DIGITS : MANY_DIGITS);

/** Two groups of one number, said one after the other; null when they cannot be one number. */
export function joinDigits(a: string, b: string): string | null {
  if (!a || !b) return a || b;
  // Begun again from the first digit
  if (a.length > 2 && b.startsWith(a)) return b;
  const all = a + b;
  // +91 or 0 said in front
  const bare = all.replace(/^(?:0|91)(?=[6-9]\d{9}$)/, '');
  if (bare.length <= MOBILE_DIGITS) return bare;
  // The last group said again before going on
  for (let k = Math.min(a.length, b.length); k > 1; k--) {
    if (a.endsWith(b.slice(0, k)) && all.length - k === MOBILE_DIGITS) return a + b.slice(k);
  }
  return null;
}

/** What was kept and what was said now as one; null when they cannot belong to one person. */
function joined(before: Said, now: Said): Said | null {
  if (before.name && now.name && !sameName(before.name, now.name)) return null;
  if (complete(now) || (!countOf(now) && !now.name)) return null;
  const digits = joinDigits(rawDigits(before), rawDigits(now));
  if (digits === null) return null;
  // The recording with more of the number goes with the lead
  const main = countOf(now) >= countOf(before) ? now : before;
  return {
    ...main,
    name: now.name.length > before.name.length ? now.name : before.name,
    phone: isMobile(digits) ? phoneLabel(`+91${digits}`) : formatMobile(digits),
    heard: [before.heard, now.heard].filter(Boolean).join(' … '),
    doubt: [...new Set([...(before.doubt ?? []), ...(now.doubt ?? []), 'parts' as const])],
    from: before.from,
    to: now.to,
    ...(before.audio && now.audio && { audio: after(before.audio, now.audio) }),
  };
}
/** One sound after the other, with a short pause between */
function after(a: Float32Array, b: Float32Array): Float32Array {
  const gap = GATE_RATE * 0.3;
  const all = new Float32Array(a.length + gap + b.length);
  all.set(a);
  all.set(b, a.length + gap);
  return all;
}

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
 * What to do with what was just said, given what is kept from before. Parts said soon after each other (a
 * name, then a number; a number in groups with long pauses) are put together, and the lead is marked to be
 * checked; someone who says both a name and a number is always taken alone. A number is never thrown away.
 */
export function decide(kept: Said | null, now: Said): Decision {
  const before = kept && now.from - kept.to <= TOGETHER_MS ? kept : null;
  /** What was kept does not belong to this: thrown away, unless it has digits that would be lost */
  const apart: Pick<Decision, 'drop' | 'save'> = !kept
    ? { drop: [] }
    : worth(kept) && digitsOf(kept) !== digitsOf(now)
      ? { drop: [], save: kept }
      : { drop: [kept.noteId] };
  const number = countOf(now) >= SOME_DIGITS;
  if (now.name && number) return { show: now, ...apart };
  const one = before && joined(before, now);
  if (one) {
    const drop = [one.noteId === now.noteId ? before.noteId : now.noteId];
    return one.name && countOf(one) >= MOBILE_DIGITS ? { show: one, drop } : { keep: one, drop };
  }
  if (number) {
    if (before?.name) {
      const heard = [before.heard, now.heard].filter(Boolean).join(' … ');
      const doubt = [...new Set([...(before.doubt ?? []), ...(now.doubt ?? []), 'parts' as const])];
      return { show: { ...now, name: before.name, heard, doubt }, drop: [before.noteId] };
    }
    // Not a complete mobile number: shown at once, so it can be said again
    if (!complete(now)) return { show: now, ...apart };
    const other = before && digitsOf(before) !== digitsOf(now);
    return { keep: other ? { ...now, doubt: withDoubt(now, 'number') } : now, ...apart };
  }
  if (now.name || countOf(now) >= PART_DIGITS) return { keep: now, ...apart };
  return {
    ...(before ? { keep: before } : apart),
    drop: [...(before ? [] : apart.drop), now.noteId],
    useless: !now.heard ? 'unclear' : now.to - now.from >= TALK_MS ? 'talk' : 'no-details',
  };
}

export type Notice =
  | { kind: 'unclear' | 'no-details' | 'talk'; heard: string }
  | { kind: 'no-sound' | 'nobody' | 'again' | 'lost'; heard?: undefined };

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
  /** Not listening for a moment: too much waits to be recognised */
  waiting: boolean;
  /** What was said cannot be sent now: kept, and sent when the server answers again */
  offline: boolean;
  /** Voice does not work at the moment: what is said is kept, and tried again until it does */
  failing: boolean;
  /** Heard so far, the other part still missing */
  kept: Said | null;
  card: Card | null;
  notice: Notice | null;
  /** The microphone could not be opened at a tap; somebody can put it right. `times`: read out again each time */
  problem: { why: MicProblem; times: number } | null;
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
  failing: false,
  kept: null,
  card: null,
  notice: null,
  problem: null,
  stream: null,
};

export interface VoiceLeadActions {
  recognise(audio: Blob, mimeType: string): Promise<LeadVoiceResult>;
  discard(noteId: string, why: LeadDiscardReason): Promise<unknown>;
  /** To be saved. `waits`: not sent before `settle`, since what is being said now may correct it */
  save(heard: Heard, check: boolean, waits: boolean): void;
  settle(noteId: string, check: boolean): void;
  /** Corrected before it was sent */
  withdraw(noteId: string): void;
  /** Voice can never be used in this browser */
  unsupported(): void;
  /** Voice notes a minute, a little under what the server allows */
  perMinute: number;
}

/** One thing said, ready to be sent */
interface Clip {
  samples: Float32Array;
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

const saidIn = (r: LeadVoiceResult, { from, to, samples }: Clip): Said => ({
  noteId: r.noteId,
  name: r.name ?? '',
  phone: r.phone ? phoneLabel(r.phone) : r.number,
  heard: r.heard,
  ...(r.several?.length && { doubt: r.several }),
  from,
  to,
  audio: samples,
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
  private sent: number[] = [];
  /** Counts down what is on the screen */
  private clock = 0;
  private until = 0;
  /** Was somebody speaking when last looked */
  private spoke = false;
  /** On its way to be saved, unless what is being said now corrects it */
  private settling: Heard | null = null;
  private settleTimer = 0;
  private refused = 0;
  /** Times in a row that a clip could not be recognised */
  private failed = 0;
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

  /** To be called in a tap. */
  async start(): Promise<void> {
    if (this.mic) return this.resume();
    if (this.view.state !== 'idle') return;
    this.wanted = true;
    this.held = false;
    document.addEventListener('visibilitychange', this.back);
    window.addEventListener('focus', this.back);
    this.set({ state: 'listening', interrupted: false, notice: null });
    const err = await this.open();
    if (err?.reason === 'unsupported') {
      this.cancel();
      return this.actions?.unsupported();
    }
    if (err) {
      // The page stays as it is, with how to put it right; what waits to be recognised goes on
      this.end();
      return this.set({ state: 'idle', problem: { why: err.reason, times: ++this.refused } });
    }
  }
  /** The microphone may be used again: the next tap works. */
  solved(): void {
    this.set({ problem: null });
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
      this.set({ state: 'listening', ready: true, interrupted: false, notice: null, problem: null });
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
    this.settle();
    this.end();
    this.release();
    this.stopClock();
    this.free();
    const { kept, card } = this.view;
    this.drop([kept?.noteId ?? '', card?.heard.noteId ?? ''], 'cancelled');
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
    if (!this.held || card?.seconds === null) return;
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
  save(as?: Pick<Heard, 'name' | 'phone' | 'note'> & { check: boolean }): void {
    const { card } = this.view;
    if (!card) return;
    const heard = as ? { ...card.heard, name: as.name, phone: as.phone, note: as.note } : card.heard;
    this.commit(heard, false, as?.check);
    this.resume();
  }
  /** Thrown away, with its recording. */
  discard(): void {
    const { card } = this.view;
    if (!card) return;
    this.stopClock();
    this.drop([card.heard.noteId], 'discarded');
    this.set({ card: null });
    this.resume();
  }

  /** Shown and counted down; without any digits there is nothing to save, so somebody has to type them. */
  private show({ noteId, name, phone, heard, doubt }: Heard, changed = false) {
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
    if (kept && worth(kept)) {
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

  private drop(notes: string[], why: LeadDiscardReason) {
    // One that fails goes with the daily sweep
    for (const n of notes.filter(Boolean)) void this.actions?.discard(n, why).catch(() => undefined);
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
    const soon = !kept.name || countOf(kept) >= SOME_DIGITS;
    if (worth(kept) && alone >= (soon ? ALONE_MS : TOGETHER_MS)) this.show(kept);
    else if (alone >= TOGETHER_MS) {
      // A name or a few digits, and the rest was never said: perhaps only called out nearby
      this.drop([kept.noteId], 'half');
      this.keep(null);
    }
  }

  private keep(kept: Said | null) {
    this.mic?.patient(!!kept);
    this.set({ kept });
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
    if (kept?.name || (kept && worth(kept))) return this.show(kept);
    if (kept) {
      this.drop([kept.noteId], 'half');
      this.set({ kept: null });
    }
    const notice = why ? ({ kind: why } as Notice) : this.view.notice;
    this.set({ state: 'idle', recognising: false, waiting: false, offline: false, failing: false, notice });
  }

  // ---------- What was said ----------

  private take(clip: GateClip) {
    const to = Date.now();
    this.queue.push({ samples: clip.samples, from: to - (clip.endMs - clip.startMs), to });
    void this.work();
  }

  private async work() {
    if (this.working) return;
    this.working = true;
    const { round } = this;
    this.set({ recognising: true });
    while (this.queue.length && round === this.round) {
      const clip = this.queue[0]!;
      const answer = await this.recognise(clip.samples, round);
      if (answer === 'later') {
        this.queue.push(this.queue.shift()!);
        continue;
      }
      const r = await this.whenFree(answer, round);
      if (!r) return;
      const said = saidIn(r, clip);
      const whole = await this.asOne(said, round);
      if (round !== this.round) return this.drop([r.noteId], 'cancelled');
      this.queue.shift();
      this.weigh(whole ?? said);
    }
    if (round !== this.round) return;
    this.working = false;
    this.keptSince = Date.now();
    this.set({ recognising: false });
    if (!this.view.capturing) this.settle();
    if (!this.wanted && this.view.state === 'reading') this.conclude(null);
  }

  /** Somebody is changing what is on the screen: this comes after it. null: no longer wanted */
  private async whenFree(r: LeadVoiceResult | null, round: number): Promise<LeadVoiceResult | null> {
    while (r && this.held && round === this.round) await new Promise<void>((f) => this.freed.push(f));
    if (round === this.round) return r;
    if (r) this.drop([r.noteId], 'cancelled');
    return null;
  }

  /**
   * The groups of a number said with long pauses, recognised once more as one sound: a few digits alone
   * are easily misheard. The lead then also has the whole recording. null: what there is, is enough.
   */
  private async asOne(now: Said, round: number): Promise<Said | null> {
    const { kept } = this.view;
    if (!kept || now.from - kept.to > TOGETHER_MS) return null;
    const parts = joined(kept, now);
    if (!parts?.audio || countOf(parts) < MANY_DIGITS || !countOf(kept) || !countOf(now)) return null;
    if (parts.audio.length > BOTH_S * GATE_RATE) return null;
    const answer = await this.recognise(parts.audio, round);
    const r = answer === 'later' ? null : await this.whenFree(answer, round);
    if (!r) return null;
    if (!r.phone && !complete(parts)) {
      this.drop([r.noteId], 'joined');
      return null;
    }
    const whole = saidIn(r, { from: kept.from, to: now.to, samples: parts.audio });
    this.drop([kept.noteId, now.noteId], 'joined');
    this.keep(null);
    // Heard better in parts; the whole recording goes with them all the same
    if (!r.phone) return { ...parts, noteId: r.noteId };
    const other = complete(parts) && digitsOf(parts) !== digitsOf(whole);
    if (whole.name && !other) return whole;
    const doubt = withDoubt(whole, 'parts', ...(other ? (['number'] as const) : []));
    return { ...whole, name: whole.name || parts.name, doubt };
  }

  private weigh(said: Said) {
    const { card, kept } = this.view;
    const before = card?.heard ?? this.settling;
    if (before && !kept && this.afterLead(before, said)) return;
    this.settle();
    const last = !this.wanted && !this.queue.length;
    // Nothing more is coming: part of a number is better than none, to be completed by typing
    const d: Decision =
      last && !kept && (said.name || said.phone) ? { show: said, drop: [] } : decide(kept, said);
    const gone =
      d.useless === 'unclear'
        ? 'unclear'
        : d.useless === 'talk'
          ? 'talk'
          : d.useless
            ? 'no-details'
            : 'joined';
    this.drop(d.drop, gone);
    if (d.save) this.commit(d.save, false, true);
    if (d.show) return this.show(d.show);
    // Room for what is asked for now
    if (d.keep && card) this.commit(card.heard, false);
    this.keep(d.keep ?? null);
    this.set({ notice: d.useless ? { kind: d.useless, heard: said.heard } : null });
  }

  /** Said right after a lead that is shown, or not sent yet: whether that was all there is to do with it */
  private afterLead(before: Heard, said: Said): boolean {
    const { card } = this.view;
    const f = follows(before, said);
    if (f.as === 'again' || f.as === 'instead') {
      this.drop(
        [before.noteId, said.noteId].filter((n) => n !== f.heard.noteId),
        'joined',
      );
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
    if (said.name || countOf(said) >= PART_DIGITS) return false;
    // "Yes, right", or only "wrong": nothing to keep of it
    this.drop([said.noteId], 'no-details');
    if (f.as === 'unsure') this.set({ notice: { kind: 'again' } });
    else this.settle();
    return true;
  }

  /**
   * The answer of the server; null when this is no longer wanted. Without a connection, or while voice does
   * not work, it is asked again until it answers, and listening goes on meanwhile. 'later': others are
   * waiting, and this one may be what voice fails on.
   */
  private async recognise(samples: Float32Array, round: number): Promise<LeadVoiceResult | 'later' | null> {
    for (let attempt = 0; ; attempt++) {
      await this.turn(round);
      if (round !== this.round || !this.actions) return null;
      this.sent.push(Date.now());
      try {
        const r = await answered(this.actions.recognise(wavBlob(samples), 'audio/wav'), ANSWER_MS);
        this.failed = 0;
        if (round === this.round) this.set({ offline: false, failing: false });
        return r;
      } catch (err) {
        if (round !== this.round) return null;
        const e = err instanceof ApiError ? err : null;
        if (e?.code === 'RATE_LIMITED') {
          await this.waitFor(20_000, round);
          continue;
        }
        // This clip only: the next one may be fine
        if (e && ['AUDIO_INVALID', 'BAD_REQUEST', 'TOO_LONG'].includes(e.code)) {
          return { noteId: '', name: null, phone: null, number: '', check: true, heard: '' };
        }
        // The next try makes a recording of its own on the server
        const note = e?.details?.noteId;
        if (typeof note === 'string') this.drop([note], 'failed');
        const offline = !!e?.temporary && e.code !== 'VOICE_UNAVAILABLE' && e.code !== 'VOICE_LIMIT';
        this.set({ offline, failing: !offline });
        await this.waitFor(AGAIN_MS[Math.min(this.failed++, AGAIN_MS.length - 1)]!, round);
        if (!offline && attempt >= 2 && this.queue.length > 1) return 'later';
      }
    }
  }

  /** Not more voice notes a minute than the server takes. */
  private async turn(round: number) {
    const max = this.actions?.perMinute ?? 8;
    this.sent = this.sent.filter((t) => t > Date.now() - 60_000);
    if (this.sent.length < max) return;
    await this.waitFor(this.sent[this.sent.length - max]! + 60_000 - Date.now(), round);
  }

  /** Listening goes on meanwhile, until so much waits that nobody should be asked to speak. */
  private async waitFor(ms: number, round: number) {
    if (this.queue.length < QUEUE_MAX || !this.mic) return wait(ms);
    // What is being said right now still counts
    this.mic?.finish();
    this.mic?.pause();
    this.spoke = false;
    this.set({ waiting: true, speaking: false, capturing: false, hint: null });
    await wait(ms);
    if (round !== this.round) return;
    this.set({ waiting: false });
    this.hear();
  }
}
