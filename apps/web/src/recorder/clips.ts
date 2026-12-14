export const CLIP_RATE = 16_000;
const MIN_CLIP = 6 * CLIP_RATE;
const MAX_CLIP = 14 * CLIP_RATE;
const PAUSE = 0.35 * CLIP_RATE;

export interface Clip {
  startMs: number;
  endMs: number;
  wav: Blob;
}

const rms = (s: Float32Array) => {
  let sum = 0;
  for (const v of s) sum += v * v;
  return Math.sqrt(sum / (s.length || 1));
};

/**
 * Turns microphone samples into short 16 kHz clips, cut at pauses so words stay whole.
 * Clips without any speech are dropped: engines tend to invent words for silence.
 */
export class ClipCutter {
  private samples: number[] = [];
  private startSample = 0;
  private quiet = 0;
  private voiced = 0;
  private noise = 0.004;
  // Leftover input between blocks, because the input rate is rarely a multiple of 16 kHz.
  private carry: number[] = [];
  private position = 0;

  constructor(
    private readonly inputRate: number,
    private readonly emit: (clip: Clip) => void,
  ) {}

  /** Returns the loudness of the block, for the level display. */
  push(input: Float32Array): number {
    const loudness = rms(input);
    this.noise = loudness < this.noise ? loudness : Math.min(0.02, this.noise * 1.002 + 1e-6);
    const speaking = loudness > Math.max(0.006, this.noise * 3);
    const added = this.resample(input);
    this.quiet = speaking ? 0 : this.quiet + added;
    if (speaking) this.voiced += added;
    const length = this.samples.length;
    if ((length >= MIN_CLIP && this.quiet >= PAUSE) || length >= MAX_CLIP) this.cut();
    return loudness;
  }

  flush(): void {
    if (this.samples.length) this.cut();
  }

  private resample(input: Float32Array): number {
    const ratio = this.inputRate / CLIP_RATE;
    for (const v of input) this.carry.push(v);
    const before = this.samples.length;
    // Averaging over each output sample also filters most of what 16 kHz cannot hold.
    while (this.position + ratio <= this.carry.length) {
      const from = Math.floor(this.position);
      const to = Math.max(from + 1, Math.floor(this.position + ratio));
      let sum = 0;
      for (let i = from; i < to; i++) sum += this.carry[i]!;
      this.samples.push(sum / (to - from));
      this.position += ratio;
    }
    const used = Math.floor(this.position);
    this.carry.splice(0, used);
    this.position -= used;
    return this.samples.length - before;
  }

  private cut(): void {
    const { samples, startSample, voiced } = this;
    this.startSample += samples.length;
    this.samples = [];
    this.quiet = 0;
    this.voiced = 0;
    if (voiced < 0.2 * CLIP_RATE) return;
    const ms = (n: number) => Math.round((n / CLIP_RATE) * 1000);
    this.emit({ startMs: ms(startSample), endMs: ms(startSample + samples.length), wav: wav(samples) });
  }
}

function wav(samples: number[]): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, CLIP_RATE, true);
  view.setUint32(28, CLIP_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}
