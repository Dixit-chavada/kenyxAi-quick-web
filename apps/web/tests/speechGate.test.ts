import { describe, expect, it } from 'vitest';
import {
  CLIP_MAX_MS,
  GATE_RATE,
  SpeechGate,
  wavBlob,
  type GateClip,
  type GateHint,
} from '../src/lib/speechGate.ts';
import { crowd, over, phrase, talk } from './voice.ts';

// Who is close to the phone, in made-up sound: the numbers are dB of full scale.

const NEAR = -26;
function listen(sound: Float32Array, rate = GATE_RATE) {
  const clips: GateClip[] = [];
  const hints = new Set<GateHint>();
  const gate = new SpeechGate(rate, (c) => clips.push(c));
  for (let i = 0; i < sound.length; i += 2048) {
    gate.push(sound.subarray(i, i + 2048));
    if (gate.hint) hints.add(gate.hint);
  }
  return { gate, clips, hints, spans: clips.map((c) => [c.startMs / 1000, c.endMs / 1000] as const) };
}
/** The clip holds all of what was said from `from` to `to` seconds, and little else */
const holds = (span: readonly [number, number] | undefined, from: number, to: number) => {
  expect(span).toBeDefined();
  expect(span![0]).toBeLessThanOrEqual(from);
  expect(span![0]).toBeGreaterThan(from - 0.8);
  expect(span![1]).toBeGreaterThanOrEqual(to - 0.15);
  expect(span![1]).toBeLessThan(to + 0.9);
};

describe('who is speaking close to the phone', () => {
  it('in a quiet room: from before the first syllable to after the last', () => {
    const { spans } = listen(over(crowd(8, -70), [2, talk(3, NEAR)]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 2, 5);
  });

  it('when someone speaks the moment the microphone opens', () => {
    const { spans } = listen(over(crowd(7, -55), [0.1, phrase(NEAR, 150, [1.2, 0.4], [2, 0])]));
    expect(spans).toHaveLength(1);
    expect(spans[0]![0]).toBeLessThanOrEqual(0.1);
  });

  it.each([-60, -45, -35, -28])('a steady crowd alone at %i dB is never a clip', (level) => {
    expect(listen(crowd(40, level)).clips).toHaveLength(0);
  });

  it('silence and noise without a voice are never a clip; a dead microphone is told apart', () => {
    const noise = Float32Array.from({ length: GATE_RATE * 10 }, () => (Math.random() - 0.5) * 0.2);
    expect(listen(noise).clips).toHaveLength(0);
    const dead = listen(new Float32Array(GATE_RATE * 5));
    expect(dead.clips).toHaveLength(0);
    expect([...dead.hints]).toEqual(['dead']);
  });

  it('a knock on the table is not a clip', () => {
    const knock = Float32Array.from(
      { length: GATE_RATE / 5 },
      (_, i) => (Math.random() - 0.5) * Math.exp(-i / 400),
    );
    expect(listen(over(crowd(8, -50), [2, knock], [4, knock])).clips).toHaveLength(0);
  });

  it('someone talking further away does not start a clip, and the hint says to come closer', () => {
    const { clips, hints } = listen(over(crowd(8, -60), [2, talk(4, -51)]));
    expect(clips).toHaveLength(0);
    expect([...hints]).toEqual(['closer']);
  });

  it('near speech over a crowd, only a little louder than it', () => {
    const { spans } = listen(over(crowd(10, NEAR - 12), [3, talk(4, NEAR)]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 3, 7);
  });

  it('pauses between the groups of digits do not cut a number', () => {
    const number = phrase(NEAR, 130, [1.2, 0.9], [0.9, 1.2], [0.8, 1.3], [1, 0]);
    const { spans } = listen(over(crowd(12, NEAR - 16), [2, number]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 2, 2 + number.length / GATE_RATE);
  });

  it('a soft voice close to the phone is heard', () => {
    const { spans } = listen(over(crowd(8, -58), [2, talk(3, -37)]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 2, 5);
  });

  it.each([-42, -46, -50])('on a laptop or a microphone set low (%i dB), from the first word', (level) => {
    const { spans } = listen(over(crowd(9, -72), [2, talk(4, level)]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 2, 6);
  });

  it('waits longer for the rest after a few words, and while a part is missing', () => {
    // "Mahesh Chavda" … two seconds … "my number is": one clip
    const few = over(crowd(12, -58), [1, talk(1.2, NEAR)], [4.2, talk(2, NEAR)]);
    expect(listen(few).spans).toHaveLength(1);
    // After somebody said enough for a name and a number, the same pause ends the clip …
    const long = over(crowd(16, -58), [1, talk(5, NEAR)], [8, talk(5, NEAR)]);
    expect(listen(long).spans).toHaveLength(2);
    // … unless part of it is known to be missing
    const clips: GateClip[] = [];
    const gate = new SpeechGate(GATE_RATE, (c) => clips.push(c));
    gate.patient = true;
    gate.push(long);
    expect(clips).toHaveLength(1);
  });

  it('talk further away neither lengthens a clip nor becomes the next one', () => {
    const sound = over(crowd(16, NEAR - 26), [1, talk(3, NEAR)], [4.5, talk(8, NEAR - 15, 190)]);
    const { spans } = listen(sound);
    expect(spans).toHaveLength(1);
    holds(spans[0], 1, 4);
  });

  it('somebody further away who talked before is left out', () => {
    const { spans } = listen(
      over(crowd(12, NEAR - 26), [0.5, talk(4, NEAR - 15, 200)], [4.6, talk(3, NEAR)]),
    );
    holds(spans.at(-1), 4.6, 7.6);
  });

  it('turns down what others say in the pauses of the person speaking', () => {
    const other = talk(1, NEAR - 14, 210);
    const sound = over(crowd(9, -70), [1, phrase(NEAR, 120, [1.5, 1.3], [1.5, 0])], [2.65, other]);
    const { clips } = listen(sound);
    expect(clips).toHaveLength(1);
    const { samples, startMs } = clips[0]!;
    const loud = (from: number, to: number) => {
      const part = samples.slice(
        ((from * 1000 - startMs) / 1000) * GATE_RATE,
        ((to * 1000 - startMs) / 1000) * GATE_RATE,
      );
      return 10 * Math.log10(part.reduce((s, v) => s + v * v, 0) / part.length);
    };
    expect(loud(1.2, 2.2) - loud(2.95, 3.3)).toBeGreaterThan(25);
  });

  it('people one after another are a clip each', () => {
    const sound = over(
      crowd(20, NEAR - 14),
      [1, talk(3, NEAR, 120)],
      [7, talk(2.5, NEAR + 3, 210)],
      [13, talk(3, NEAR - 3, 160)],
    );
    const { spans } = listen(sound);
    expect(spans).toHaveLength(3);
    holds(spans[0], 1, 4);
    holds(spans[1], 7, 9.5);
    holds(spans[2], 13, 16);
  });

  it('two people close to the phone at once are one clip: no software can tell whose it is', () => {
    const { spans } = listen(over(crowd(9, -50), [1, talk(3, NEAR, 120)], [3, talk(3, NEAR, 220)]));
    expect(spans).toHaveLength(1);
    holds(spans[0], 1, 6);
  });

  it('ends a clip that does not stop, and works the same at 48 kHz', () => {
    const { clips } = listen(over(crowd(26, -60), [1, talk(24, NEAR)]));
    expect(clips[0]!.endMs - clips[0]!.startMs).toBeLessThanOrEqual(CLIP_MAX_MS + 100);
    const slow = over(crowd(7, -55), [2, talk(2, NEAR)]);
    const fast = Float32Array.from({ length: slow.length * 3 }, (_, i) => slow[Math.floor(i / 3)]!);
    const { spans } = listen(fast, 48_000);
    expect(spans).toHaveLength(1);
    holds(spans[0], 2, 4);
  });

  it('finish gives what was said so far; reset forgets it', () => {
    const clips: GateClip[] = [];
    const gate = new SpeechGate(GATE_RATE, (c) => clips.push(c));
    gate.push(over(crowd(3, -55), [1, talk(2, NEAR)]));
    expect(gate.speaking).toBe(true);
    gate.reset();
    gate.finish();
    expect(clips).toHaveLength(0);
    gate.push(over(crowd(3, -55), [1, talk(2, NEAR)]));
    gate.finish();
    expect(clips).toHaveLength(1);
    expect(gate.capturing).toBe(false);
  });

  it('is a WAV of 16-bit samples, small enough for the server', async () => {
    const wav = wavBlob(new Float32Array(GATE_RATE * 22));
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + GATE_RATE * 22 * 2);
    expect(wav.size).toBeLessThan(3 * 1024 * 1024);
  });
});
