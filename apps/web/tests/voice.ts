import { GATE_RATE } from '../src/lib/speechGate.ts';

// Made-up sound for the tests: voices (a pitch with harmonics, in syllables) and a crowd of them.

let seed = 1;
/** The same "random" sound on every run */
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const gain = (db: number) => 10 ** (db / 20);

/** One period of a voice, with its harmonics */
const WAVE = Float32Array.from({ length: 4096 }, (_, i) => {
  let v = 0;
  for (let h = 1; h <= 12; h++) v += Math.sin((2 * Math.PI * h * i) / 4096) / h ** 0.8;
  return v;
});

/** Someone speaking for `seconds`, at about `level` dB of full scale, syllable after syllable. */
export function talk(seconds: number, level: number, pitch = 140): Float32Array {
  const out = new Float32Array(Math.round(seconds * GATE_RATE));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / GATE_RATE;
    phase += (pitch * (1 + 0.06 * Math.sin(2 * Math.PI * 2.3 * t))) / GATE_RATE;
    const v = WAVE[Math.floor((phase % 1) * 4096)]!;
    const syllable = Math.max(0.05, Math.sin(Math.PI * ((t * 4.2) % 1))) ** 0.6;
    out[i] = v * syllable * gain(level) * 1.31;
  }
  return out;
}

/** Many people talking at once, none of them close. */
export function crowd(seconds: number, level: number, voices = 14): Float32Array {
  const out = new Float32Array(Math.round(seconds * GATE_RATE));
  seed = 4242;
  for (let k = 0; k < voices; k++) {
    const one = talk(seconds + 1, level - 11, 95 + random() * 140);
    const shift = Math.floor(random() * GATE_RATE);
    for (let i = 0; i < out.length; i++) out[i]! += one[i + shift]!;
  }
  for (let i = 0; i < out.length; i++) out[i]! += (random() - 0.5) * gain(level - 12);
  return out;
}

/** A sound laid over a longer one, from `at` seconds */
export function over(bed: Float32Array, ...parts: [at: number, sound: Float32Array][]): Float32Array {
  const out = bed.slice();
  for (const [at, sound] of parts) {
    const from = Math.round(at * GATE_RATE);
    for (let i = 0; i < sound.length && from + i < out.length; i++) out[from + i]! += sound[i]!;
  }
  return out;
}

/** Words with pauses between them, in seconds: [how long said, how long silent after] */
export function phrase(level: number, pitch: number, ...groups: [said: number, pause: number][]) {
  const all = new Float32Array(Math.round(groups.reduce((n, [a, b]) => n + a + b, 0) * GATE_RATE));
  let at = 0;
  for (const [said, pause] of groups) {
    all.set(
      talk(said, level, pitch).subarray(0, all.length - Math.round(at * GATE_RATE)),
      Math.round(at * GATE_RATE),
    );
    at += said + pause;
  }
  return all;
}
