import { LIVE_BYTES_PER_MS } from '@kenyx/shared';

// Cuts the microphone stream into turns. The live model has no voice activity detection, so the
// end of a turn is decided here, at pauses.

const BLOCK_BYTES = 20 * LIVE_BYTES_PER_MS;
/** Anything quieter is silence. About -48 dB, below the level at which the batch path skips audio. */
const SILENCE = 0.004;
const PRE_ROLL_MS = 300;

/** How long a pause must be to end a turn: shorter the longer the turn already is. */
const pauseToEnd = (turnMs: number) => (turnMs < 15_000 ? 600 : turnMs < 25_000 ? 200 : 100);
export const MAX_TURN_MS = 40_000;
/**
 * Silence added after the last audio on Stop. The model hears a word to its end only with some
 * audio after it; without it, the last words of a recording can be missing.
 */
export const STOP_SILENCE_MS = 800;

function loudness(pcm: Buffer): { min: number; max: number } {
  let min = 1;
  let max = 0;
  for (let at = 0; at < pcm.length; at += BLOCK_BYTES) {
    const end = Math.min(at + BLOCK_BYTES, pcm.length);
    let sum = 0;
    for (let i = at; i < end; i += 2) {
      const v = pcm.readInt16LE(i) / 32_768;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / ((end - at) / 2));
    min = Math.min(min, rms);
    max = Math.max(max, rms);
  }
  return { min, max };
}

export interface Turn {
  seq: number;
  /** The turn accounts for the recording from here; the start lies after the silence. */
  coveredFromMs: number;
  startMs: number;
  endMs: number;
  ended: boolean;
  voicedMs: number;
  audio: Buffer[];
}

/**
 * Position, silence and turns of one recording. Quiet speech is never dropped: everything louder
 * than silence belongs to a turn, and the adaptive level only decides where a turn ends.
 */
export class TurnCutter<T extends Turn> {
  /** Audio has been handled up to here. */
  positionMs: number;
  /** Up to here the recording belongs to a turn or was silent. */
  cursorMs: number;
  open: T | null = null;
  private quietMs = 0;
  private noise = 0.004;
  private preRoll: Buffer[] = [];

  constructor(
    startMs: number,
    private readonly create: (turn: Omit<Turn, 'seq'>) => T,
  ) {
    this.positionMs = this.cursorMs = startMs;
  }

  /** Adds audio. What was heard before is skipped; after a jump a new turn begins. */
  push(atMs: number, pcm: Buffer): void {
    const overlap = this.positionMs - atMs;
    if (overlap > 0) {
      pcm = pcm.subarray(overlap * LIVE_BYTES_PER_MS);
      if (!pcm.length) return;
    } else if (overlap < 0) {
      this.end();
      this.positionMs = this.cursorMs = atMs;
      this.preRoll = [];
    }
    const ms = pcm.length / LIVE_BYTES_PER_MS;
    const { min, max } = loudness(pcm);
    this.noise = min < this.noise ? min : Math.min(0.02, this.noise * 1.005 + 1e-6);
    const speaking = max > Math.max(0.006, this.noise * 3);
    this.positionMs += ms;

    if (!this.open) {
      this.preRoll.push(pcm);
      const held = () => this.preRoll.reduce((n, b) => n + b.length, 0) / LIVE_BYTES_PER_MS;
      while (held() > PRE_ROLL_MS + ms) this.preRoll.shift();
      if (max <= SILENCE) return;
      this.open = this.create({
        coveredFromMs: this.cursorMs,
        startMs: this.positionMs - held(),
        endMs: this.positionMs,
        ended: false,
        voicedMs: 0,
        audio: this.preRoll,
      });
      this.preRoll = [];
      this.quietMs = 0;
    } else {
      this.open.audio.push(pcm);
      this.open.endMs = this.positionMs;
    }
    const turn = this.open;
    if (speaking) {
      this.quietMs = 0;
      turn.voicedMs += ms;
    } else this.quietMs += ms;
    const length = turn.endMs - turn.startMs;
    if (length >= MAX_TURN_MS || (turn.voicedMs > 0 && this.quietMs >= pauseToEnd(length))) this.end();
  }

  /** Ends the running turn. */
  end(): void {
    if (this.open) {
      this.open.ended = true;
      this.cursorMs = this.open.endMs;
    }
    this.open = null;
    this.quietMs = 0;
  }
}
