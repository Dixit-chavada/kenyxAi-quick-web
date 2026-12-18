import { phoneLabel, type LeadVoiceResult } from '@kenyx/shared';
import { ApiError } from './api.ts';
import { heardDigits, isMobile } from './mobileMask.ts';
import { wavBlob, type GateClip, type GateHint } from './speechGate.ts';
import { MicError, Microphone, type MicEnd, type MicFailure } from './voiceNote.ts';

// Quick lead by voice, hands-free: one tap, then people say their name and number one after another.
// Each thing said near the phone is recognised; when a name and a number are there, they are shown for
// a person to check, and listening waits until that is done.

/** What was heard, for a person to check before saving */
export interface Heard {
  noteId: string;
  name: string;
  phone: string;
  heard: string;
  /** What to look at twice */
  doubt?: ('name' | 'number' | 'parts')[];
}

/** One recognised clip, with when it was said (ms of this listening) */
export interface Said extends Heard {
  from: number;
  to: number;
}

/** A name and a number said apart belong together only when one follows the other this soon */
export const TOGETHER_MS = 20_000;
/** A number alone is shown after this long without a name */
export const NUMBER_ALONE_MS = 8000;
/** Fewer digits than this are no number, only a few digits */
const SOME_DIGITS = 7;
/** Speech this long without a name or number is somebody talking about something else */
const TALK_MS = 8000;
/** Clips in a row without a name or number, then listening stops: somebody is only talking nearby */
export const USELESS_MAX = 5;

const digitsOf = (s: Said) => heardDigits(s.phone);
/** How many digits were heard, also when they are too many for a mobile number */
const countOf = (s: Said) => s.phone.replace(/\D/g, '').length;
const complete = (s: Said) => isMobile(digitsOf(s));

export interface Decision {
  /** Show this for saving */
  show?: Said;
  /** Keep this and listen for the other part */
  keep?: Said;
  /** Notes nobody needs any more */
  drop: string[];
  /** What was said was of no use, and why */
  useless?: 'unclear' | 'no-details' | 'talk' | 'part-number';
}

/**
 * What to do with what was just said, given what is kept from before. A name and a number are put together
 * only when each was said without the other and soon after; someone who says both is always taken
 * alone, and digits are never joined.
 */
export function decide(kept: Said | null, now: Said): Decision {
  const before = kept && now.from - kept.to <= TOGETHER_MS ? kept : null;
  const drop = kept && !before ? [kept.noteId] : [];
  const also = (s: Said | null) => (s ? [...drop, s.noteId] : drop);
  const digits = countOf(now);
  if (now.name && digits >= SOME_DIGITS) return { show: now, drop: also(before) };
  const joined = (name: Said, number: Said): Said => ({
    ...number,
    name: name.name,
    heard: [before!.heard, now.heard].filter(Boolean).join(' … '),
    doubt: [...new Set([...(name.doubt ?? []), ...(number.doubt ?? []), 'parts' as const])],
  });
  if (complete(now)) {
    if (before?.name) return { show: joined(before, now), drop: also(before) };
    // Another number than the one before, and nobody's name: the last one, to be checked
    const other = before && digitsOf(before) !== digitsOf(now);
    const doubt = other ? [...new Set([...(now.doubt ?? []), 'number' as const])] : now.doubt;
    return { keep: { ...now, doubt }, drop: also(before) };
  }
  if (now.name) {
    if (before && !before.name) return { show: joined(now, before), drop: [...drop, now.noteId] };
    return { keep: now, drop: also(before) };
  }
  return {
    keep: before ?? undefined,
    drop: [...drop, now.noteId],
    useless:
      digits >= SOME_DIGITS
        ? 'part-number'
        : !now.heard
          ? 'unclear'
          : now.to - now.from >= TALK_MS
            ? 'talk'
            : 'no-details',
  };
}

export type Notice =
  | { kind: 'unclear' | 'no-details' | 'part-number'; heard: string }
  | { kind: 'talk' | 'no-sound' | 'nobody' | 'chatter' | MicEnd; heard?: undefined };

export interface VoiceView {
  /** reading: no longer listening, the last words are being recognised */
  state: 'idle' | 'listening' | 'reading';
  /** The microphone is open: before that, what is said is lost */
  ready: boolean;
  speaking: boolean;
  capturing: boolean;
  hint: GateHint;
  /** Something said is being recognised */
  recognising: boolean;
  /** Too many voice notes in a minute: the next one waits a moment */
  waiting: boolean;
  /** Heard so far, the other part still missing */
  kept: Said | null;
  notice: Notice | null;
  /** For the level display; null while nothing is listened to */
  stream: MediaStream | null;
}
const REST: VoiceView = {
  state: 'idle',
  ready: false,
  speaking: false,
  capturing: false,
  hint: null,
  recognising: false,
  waiting: false,
  kept: null,
  notice: null,
  stream: null,
};

export interface VoiceLeadActions {
  recognise(audio: Blob, mimeType: string): Promise<LeadVoiceResult>;
  discard(noteId: string): Promise<unknown>;
  /** For a person to check; listening waits until `resume` */
  show(heard: Heard): void;
  /** Voice cannot be used now. `noteId`: the recording the server kept */
  down(why: MicFailure | 'service' | 'offline', noteId: string | null): void;
  /** Voice notes a minute, a little under what the server allows */
  perMinute: number;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

export class VoiceLead {
  private view = REST;
  private listeners = new Set<() => void>();
  private mic: Microphone | null = null;
  private queue: GateClip[] = [];
  private working = false;
  /** Raised when everything before is thrown away: answers that come later are not for this page */
  private round = 0;
  private held = false;
  private keptSince = 0;
  private useless = 0;
  private sent: number[] = [];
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

  /** Listening goes on after what was heard is saved or thrown away. */
  get live(): boolean {
    return !!this.mic;
  }

  async start(): Promise<void> {
    if (this.mic) return this.resume();
    if (this.view.state !== 'idle') return;
    const mic: Microphone = new Microphone({
      clip: (c) => this.mic === mic && !this.held && this.take(c),
      view: (v) => this.mic === mic && !this.held && this.look(v),
      end: (why) => this.mic === mic && this.ended(why),
    });
    this.mic = mic;
    this.held = false;
    this.useless = 0;
    this.set({ ...REST, state: 'listening' });
    try {
      await mic.open();
      if (this.mic !== mic) return;
      this.set({ ready: true, stream: mic.stream });
    } catch (err) {
      if (this.mic !== mic) return;
      this.cancel();
      this.actions?.down(err instanceof MicError ? err.reason : 'unsupported', null);
    }
  }

  /** The person is done: what was said so far is recognised, and the microphone is let go. */
  finish(): void {
    const { mic, view } = this;
    if (!mic) return;
    if (!view.ready) return this.cancel();
    const { hint } = view;
    mic.finish();
    this.release();
    if (this.working || this.queue.length) return this.set({ state: 'reading' });
    this.conclude(hint === 'dead' ? 'no-sound' : 'nobody');
  }

  /** Stops the microphone and throws away what is not shown yet. */
  cancel(): void {
    this.round++;
    this.queue = [];
    this.working = false;
    this.release();
    if (this.view.kept) this.drop([this.view.kept.noteId]);
    this.set(REST);
  }

  /** Listening waits: what was heard is on the screen. */
  hold(): void {
    this.held = true;
    this.queue = [];
    this.mic?.pause();
    this.set({ speaking: false, capturing: false, hint: null, stream: null });
  }

  /** On to the next person. */
  resume(): void {
    if (!this.mic || !this.held) return;
    this.held = false;
    this.mic.resume();
    this.set({ stream: this.mic.stream });
  }

  clearNotice(): void {
    this.set({ notice: null });
  }

  private release() {
    this.mic?.close();
    this.mic = null;
    this.held = false;
    this.set({ ready: false, speaking: false, capturing: false, hint: null, stream: null });
  }

  private drop(notes: string[]) {
    // One that fails goes with the daily sweep
    for (const n of notes.filter(Boolean)) void this.actions?.discard(n).catch(() => undefined);
  }

  private look({ speaking, capturing, hint }: { speaking: boolean; capturing: boolean; hint: GateHint }) {
    if (capturing) this.keptSince = Date.now();
    this.set({ speaking, capturing, hint, ...(speaking && this.view.notice && { notice: null }) });
    const { kept } = this.view;
    if (!kept || capturing || this.working) return;
    const alone = Date.now() - this.keptSince;
    if (!kept.name && alone >= NUMBER_ALONE_MS) this.show(kept);
    // A name nobody gave a number for: perhaps it was only called out nearby
    else if (kept.name && alone >= TOGETHER_MS) {
      this.drop([kept.noteId]);
      this.set({ kept: null });
    }
  }

  private ended(why: MicEnd) {
    this.release();
    if (this.working || this.queue.length) this.set({ state: 'reading' });
    else this.conclude(why);
  }

  /** Nothing more will be heard: what there is, is shown; otherwise why there is nothing. */
  private conclude(why: NonNullable<Notice>['kind'] | null) {
    const { kept } = this.view;
    if (kept) return this.show(kept);
    const notice = why ? ({ kind: why } as Notice) : this.view.notice;
    this.set({ state: 'idle', recognising: false, waiting: false, notice });
  }

  private show({ noteId, name, phone, heard, doubt }: Said) {
    this.useless = 0;
    this.hold();
    this.set({ kept: null, notice: null, ...(!this.mic && { state: 'idle' }) });
    this.actions?.show({ noteId, name, phone, heard, doubt });
  }

  private take(clip: GateClip) {
    this.queue.push(clip);
    void this.work();
  }

  private async work() {
    if (this.working) return;
    this.working = true;
    const { round } = this;
    this.set({ recognising: true });
    while (this.queue.length && round === this.round) {
      const clip = this.queue.shift()!;
      const r = await this.recognise(clip, round);
      if (round !== this.round) {
        if (r) this.drop([r.noteId]);
        return;
      }
      if (!r) return;
      this.weigh(r, clip);
    }
    if (round !== this.round) return;
    this.working = false;
    this.keptSince = Date.now();
    this.set({ recognising: false });
    if (!this.mic && this.view.state === 'reading') this.conclude(null);
  }

  private weigh(r: LeadVoiceResult, clip: GateClip) {
    const said: Said = {
      noteId: r.noteId,
      name: r.name ?? '',
      phone: r.phone ? phoneLabel(r.phone) : r.number,
      heard: r.heard,
      ...(r.several?.length && { doubt: r.several }),
      from: clip.startMs,
      to: clip.endMs,
    };
    const last = !this.mic && !this.queue.length;
    // Nothing more is coming: part of a number is better than none, to be completed by typing
    const d: Decision =
      last && !this.view.kept && (said.name || said.phone)
        ? { show: said, drop: [] }
        : decide(this.view.kept, said);
    this.drop(d.drop);
    if (d.show) return this.show(d.show);
    this.set({
      kept: d.keep ?? null,
      notice:
        d.useless === 'talk' ? { kind: 'talk' } : d.useless ? { kind: d.useless, heard: said.heard } : null,
    });
    this.useless = d.useless ? this.useless + 1 : 0;
    if (this.useless >= USELESS_MAX && this.mic) {
      this.queue = [];
      this.release();
      this.set({ state: 'idle', notice: { kind: 'chatter' } });
    }
  }

  /** The answer of the server; null when voice is down (said already) or this is no longer wanted. */
  private async recognise(clip: GateClip, round: number): Promise<LeadVoiceResult | null> {
    const audio = wavBlob(clip.samples);
    for (let attempt = 0; ; attempt++) {
      await this.turn(round);
      if (round !== this.round || !this.actions) return null;
      this.sent.push(Date.now());
      try {
        return await this.actions.recognise(audio, 'audio/wav');
      } catch (err) {
        if (round !== this.round) return null;
        const e = err instanceof ApiError ? err : null;
        if (e?.code === 'RATE_LIMITED' && attempt < 3) {
          await this.pauseFor(20_000, round);
          continue;
        }
        if (e?.code === 'OFFLINE' && attempt < 1) {
          await wait(1500);
          continue;
        }
        // This clip only: the next one may be fine
        if (e && ['AUDIO_INVALID', 'BAD_REQUEST', 'TOO_LONG'].includes(e.code)) {
          return { noteId: '', name: null, phone: null, number: '', check: true, heard: '' };
        }
        const note = e?.details?.noteId;
        this.cancel();
        this.actions.down(
          e?.code === 'OFFLINE' ? 'offline' : 'service',
          typeof note === 'string' ? note : null,
        );
        return null;
      }
    }
  }

  /** Not more voice notes a minute than the server takes. */
  private async turn(round: number) {
    const max = this.actions?.perMinute ?? 8;
    this.sent = this.sent.filter((t) => t > Date.now() - 60_000);
    if (this.sent.length < max) return;
    await this.pauseFor(this.sent[this.sent.length - max]! + 60_000 - Date.now(), round);
  }

  /** Nobody is asked to speak while their words would only wait. */
  private async pauseFor(ms: number, round: number) {
    this.mic?.pause();
    this.set({ waiting: true, speaking: false, capturing: false, hint: null });
    await wait(ms);
    if (round !== this.round) return;
    this.set({ waiting: false });
    if (!this.held) this.mic?.resume();
  }
}
