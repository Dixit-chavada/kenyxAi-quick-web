// Finds the person speaking close to the phone in a crowd, in plain microphone samples, and cuts out
// what they said. Everything here runs in the page: what is not near speech is never sent anywhere.
//
// Every 20 ms: how loud it is, and whether it sounds like a voice (a pitch). The loudness of the
// surroundings is measured all the time (a low percentile of the last seconds); only a voice clearly above
// it, for long enough, opens a clip. While someone speaks, only sound near their own loudness keeps the
// clip open, so talk further away neither starts nor lengthens one.

export const GATE_RATE = 16_000;
const FRAME = 320;
const FRAME_MS = 20;
const frames = (ms: number) => Math.round(ms / FRAME_MS);

/** The loudness of the surroundings is taken from this long before now */
const FLOOR_WINDOW = frames(8000);
/** A near voice is at least this much louder than the surroundings (dB) */
const MARGIN = 7;
/** This loud (dB of full scale) is always loud enough, if it is above the surroundings */
const NEAR_LEVEL = -40;
/**
 * A laptop's microphone, or one that is set low, gives even the person in front of it much less than that.
 * Where it is quiet around them, a voice this much above the surroundings is enough, down to the lowest level.
 */
const CLEAR = 14;
const LOWEST_LEVEL = -56;
/** After someone was heard, a voice this much quieter than theirs is someone further away (dB) */
const FURTHER = 11;
/** … for this long: the phone may have moved on by then */
const REMEMBER = frames(45_000);
/** Syllables of one person differ at most this much (dB) */
const OWN_RANGE = 10.5;
/** Opens when this much of the last 300 ms is loud enough, and this much of it has a pitch */
const OPEN_WINDOW = 15;
const OPEN_LOUD = 8;
const OPEN_VOICED = 5;
/** A pause this long ends a clip: longer than the pauses between the groups of a number */
export const PAUSE_MS = 1600;
/** … and this long when something is still missing: a name and ten digits are not said in SHORT */
export const LONG_PAUSE_MS = 2400;
const SHORT = frames(4000);
/** Kept before the first and after the last sound, so no syllable is cut */
const BEFORE = frames(320);
const AFTER = frames(280);
/** How far back the beginning is looked for when a clip opens */
const LOOK_BACK = frames(2500);
/** A pause inside which earlier sound still belongs to the same words */
const JOIN = frames(500);
/** The longest clip; the server takes 30 seconds */
export const CLIP_MAX_MS = 22_000;
/** Less voice than this is a cough or a knock, not a name */
const LEAST_VOICE = frames(260);
/** Between words, what is further away is turned down to this */
const DUCK = 0.12;

/** What the person holding the phone should know */
export type GateHint = 'dead' | 'closer' | null;

export interface GateClip {
  /** 16 kHz mono, from just before the first word to just after the last */
  samples: Float32Array;
  /** When it began and ended, in ms of the audio pushed so far */
  startMs: number;
  endMs: number;
}

interface Frame {
  samples: Float32Array;
  level: number;
  voiced: boolean;
}

const db = (power: number) => 10 * Math.log10(power + 1e-12);
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? -120;
};

export class SpeechGate {
  /** The frames that may still be part of a clip */
  private kept: Frame[] = [];
  /** The number of the first one kept, counted from the start */
  private first = 0;
  private count = 0;
  private levels: number[] = [];
  private floor = -120;
  private open: {
    from: number;
    lastNear: number;
    near: number[];
    speaker: number;
    keep: number;
    /** The surroundings when it opened: a person speaking without a pause is not the surroundings */
    floor: number;
  } | null = null;
  private heardLevel: { level: number; at: number } | null = null;
  private lastVoice = 0;
  /** Part of a name and number was said: the rest is waited for longer */
  patient = false;
  private carry = new Float32Array(0);
  private position = 0;
  private pending = new Float32Array(FRAME);
  private filled = 0;
  private hp = { x: 0, y: 0 };
  private history = new Float32Array(FRAME * 2);

  constructor(
    private readonly inputRate: number,
    private readonly emit: (clip: GateClip) => void,
  ) {}

  /** Someone close is speaking now */
  get speaking(): boolean {
    return !!this.open && this.count - this.open.lastNear < frames(400);
  }
  /** A clip is open: the person may go on after a pause */
  get capturing(): boolean {
    return !!this.open;
  }
  /** Milliseconds since somebody close last spoke */
  get silentMs(): number {
    return (this.count - this.lastVoice) * FRAME_MS;
  }
  /** How loud the surroundings are, dB of full scale */
  get crowdLevel(): number {
    return this.floor;
  }

  get hint(): GateHint {
    const recent = this.kept.slice(-frames(2500));
    if (recent.length < frames(2500) || this.open) return null;
    if (recent.every((f) => f.level < -95)) return 'dead';
    // The end of what somebody close just said is not a faint voice
    if (this.lastVoice && this.silentMs < 3000) return null;
    // A voice is there, but not clearly above the surroundings
    const faint = recent.filter((f) => f.voiced && f.level > Math.max(this.floor + 3, -58)).length;
    return faint >= frames(600) ? 'closer' : null;
  }

  /** Forgets what was heard so far, but not how loud the surroundings are. */
  reset(): void {
    this.kept = [];
    this.first = this.count;
    this.open = null;
    this.lastVoice = this.count;
    this.filled = 0;
  }

  push(input: Float32Array): void {
    const ratio = this.inputRate / GATE_RATE;
    const all = new Float32Array(this.carry.length + input.length);
    all.set(this.carry);
    all.set(input, this.carry.length);
    // Averaging over each output sample also filters most of what 16 kHz cannot hold
    while (this.position + ratio <= all.length) {
      const from = Math.floor(this.position);
      const to = Math.max(from + 1, Math.floor(this.position + ratio));
      let sum = 0;
      for (let i = from; i < to; i++) sum += all[i]!;
      this.pending[this.filled++] = sum / (to - from);
      this.position += ratio;
      if (this.filled === FRAME) {
        this.filled = 0;
        this.frame(this.pending.slice());
      }
    }
    const used = Math.floor(this.position);
    this.carry = all.slice(used);
    this.position -= used;
  }

  /** The person says they have finished: what was said so far becomes a clip at once. */
  finish(): void {
    if (this.open) this.close();
  }

  private frame(samples: Float32Array): void {
    // Without the rumble under a voice (handling the phone, air conditioning)
    let power = 0;
    const { history, hp } = this;
    history.copyWithin(0, FRAME);
    for (let i = 0; i < FRAME; i++) {
      const x = samples[i]!;
      hp.y = 0.95 * (hp.y + x - hp.x);
      hp.x = x;
      history[FRAME + i] = hp.y;
      power += hp.y * hp.y;
    }
    const level = db(power / FRAME);
    const f: Frame = { samples, level, voiced: level > -65 && pitched(history) };
    this.kept.push(f);
    this.count++;
    this.levels.push(level);
    if (this.levels.length > FLOOR_WINDOW) this.levels.shift();
    // Lower at first, when most of what was measured may already be the person speaking
    if (this.count % 5 === 0 || this.levels.length < 10) {
      this.floor = percentile(this.levels, this.levels.length < frames(2000) ? 0.12 : 0.25);
    }
    if (this.open) this.follow(f);
    else this.listen();
    const oldest = this.open ? this.open.from : this.count - LOOK_BACK - BEFORE;
    if (oldest > this.first) {
      this.kept.splice(0, oldest - this.first);
      this.first = oldest;
    }
  }

  /** The level of somebody close in these surroundings, however loud others were before */
  private near(floor: number): number {
    return Math.min(NEAR_LEVEL, Math.max(floor + CLEAR, LOWEST_LEVEL));
  }

  /** How loud a near voice must be right now */
  private needed(floor = this.floor): number {
    const before = this.heardLevel;
    const further = before && this.count - before.at < REMEMBER ? before.level - FURTHER : -120;
    return Math.max(floor + MARGIN, this.near(floor), further);
  }

  private listen(): void {
    if (this.count < OPEN_WINDOW || this.kept.length < OPEN_WINDOW) return;
    const needed = this.needed();
    const recent = this.kept.slice(-OPEN_WINDOW);
    if (recent.filter((f) => f.level >= needed).length < OPEN_LOUD) return;
    if (recent.filter((f) => f.level >= needed && f.voiced).length < OPEN_VOICED) return;
    // Back to where these words began: the first sound is softer than what opened the clip
    const softer = Math.max(needed - 5, this.floor + 4);
    let begin = this.kept.length - 1;
    for (let i = begin; i >= 0 && begin - i <= JOIN; i--) if (this.kept[i]!.level >= softer) begin = i;
    const near = this.kept.slice(begin).filter((f) => f.level >= needed);
    this.open = {
      from: this.first + Math.max(0, begin - BEFORE),
      lastNear: this.count,
      near: near.map((f) => f.level),
      speaker: percentile(
        near.map((f) => f.level),
        0.8,
      ),
      keep: softer,
      floor: this.floor,
    };
    this.lastVoice = this.count;
  }

  private follow(f: Frame): void {
    const open = this.open!;
    open.keep = Math.max(
      Math.min(this.floor, open.floor + 6) + 4,
      open.speaker - OWN_RANGE,
      this.near(open.floor) - 6,
    );
    if (f.level >= open.keep) {
      open.near.push(f.level);
      if (open.near.length % 10 === 0) open.speaker = percentile(open.near, 0.8);
      // A single loud moment (a clap, a knock) does not go on with the clip
      if (this.kept.slice(-8).filter((k) => k.level >= open.keep).length >= 4) {
        open.lastNear = this.count;
        this.lastVoice = this.count;
      }
    }
    const length = this.count - open.from;
    const pause = this.patient || open.lastNear - open.from < SHORT ? LONG_PAUSE_MS : PAUSE_MS;
    if ((this.count - open.lastNear) * FRAME_MS >= pause || length * FRAME_MS >= CLIP_MAX_MS) this.close();
  }

  private close(): void {
    const open = this.open!;
    const floor = Math.min(this.floor, open.floor + 6);
    this.open = null;
    // Now that it is known how loud this person is: from their first word to their last. Somebody
    // further away who was heard before they began is left out.
    const all = this.kept.slice(0);
    const near = all.map((f) => f.level >= open.keep);
    const sure = (i: number) => near.slice(Math.max(0, i - 4), i + 5).filter(Boolean).length >= 4;
    const begins = near.findIndex((n, i) => n && sure(i));
    if (begins < 0) return;
    const ends = near.findLastIndex((n, i) => n && sure(i));
    const from = Math.max(0, begins - BEFORE);
    const to = Math.min(all.length, ends + 1 + AFTER);
    const clip = all.slice(from, to);
    const loud = near.slice(from, to);
    const voice = clip.filter((f, i) => loud[i] && f.voiced).length;
    // Judged as a whole: how much was said, and how close it was (its peaks alone may have opened it)
    const level = percentile(
      clip.filter((f) => f.voiced).map((f) => f.level),
      0.75,
    );
    if (voice < LEAST_VOICE || level < this.needed(floor)) return;
    this.heardLevel = { level, at: this.count };
    this.emit({
      samples: clean(clip, loud),
      startMs: (this.first + from) * FRAME_MS,
      endMs: (this.first + to) * FRAME_MS,
    });
  }
}

/** A voice has a pitch (75–400 Hz): the sound repeats itself that often. 40 ms at half the rate. */
function pitched(x: Float32Array): boolean {
  const n = x.length / 2;
  const y = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    y[i] = (x[2 * i]! + x[2 * i + 1]!) / 2;
    energy += y[i]! * y[i]!;
  }
  if (energy < 1e-9) return false;
  for (let lag = 20; lag <= 106; lag++) {
    let same = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i + lag < n; i++) {
      same += y[i]! * y[i + lag]!;
      a += y[i]! * y[i]!;
      b += y[i + lag]! * y[i + lag]!;
    }
    if (same > 0.5 * Math.sqrt(a * b)) return true;
  }
  return false;
}

/** The near speech as it was, what is between it turned down, all at an even loudness. */
function clean(clip: Frame[], loud: boolean[]): Float32Array {
  const around = frames(220);
  const gains = clip.map((_, i) => {
    for (let j = Math.max(0, i - around); j <= Math.min(clip.length - 1, i + around); j++)
      if (loud[j]) return 1;
    return DUCK;
  });
  const speech = percentile(
    clip.filter((_, i) => loud[i]).map((f) => f.level),
    0.8,
  );
  const out = new Float32Array(clip.length * FRAME);
  let peak = 1e-6;
  let gain = gains[0] ?? 1;
  clip.forEach((f, i) => {
    for (let k = 0; k < FRAME; k++) {
      gain += (gains[i]! - gain) * 0.004;
      const v = f.samples[k]! * gain;
      out[i * FRAME + k] = v;
      peak = Math.max(peak, Math.abs(v));
    }
  });
  const even = Math.min(10 ** ((-18 - speech) / 20), 0.95 / peak, 16);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * even;
  return out;
}

/** 16-bit mono WAV, which every browser can make alike and every service reads */
export function wavBlob(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, GATE_RATE, true);
  view.setUint32(28, GATE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}
