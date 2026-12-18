import { describe, expect, it } from 'vitest';
import { Surroundings } from '../src/recorder/surroundings.ts';
import { crowd, over, talk } from './voice.ts';

// The hint "Noisy here. Hold the phone closer" while a meeting is recorded: from loudness alone.

const RATE = 16_000;
const BLOCK = 683;
/** The share of the time the hint is shown */
function shown(sound: Float32Array): number {
  const meter = new Surroundings();
  let on = 0;
  let all = 0;
  for (let i = 0; i + BLOCK <= sound.length; i += BLOCK) {
    let sum = 0;
    for (let j = i; j < i + BLOCK; j++) sum += sound[j]! ** 2;
    all++;
    if (meter.push(Math.sqrt(sum / BLOCK), (BLOCK / RATE) * 1000)) on++;
  }
  return on / all;
}
/** Made once: the same crowd at any loudness */
const CROWD = crowd(21, -30);
/** Two people in turn, the second one softer, with short pauses */
const interview = (surroundings: number) =>
  over(
    CROWD.map((v) => v * 10 ** ((surroundings + 30) / 20)),
    ...Array.from({ length: 4 }, (_, i): [number, Float32Array] => [
      0.5 + i * 5,
      talk(4.2, i % 2 ? -30 : -22, i % 2 ? 210 : 120),
    ]),
  );

describe('the hint to hold the phone closer', () => {
  it('stays away in a quiet room and with an ordinary crowd, also for a softer person', () => {
    expect(shown(interview(-60))).toBe(0);
    expect(shown(interview(-42))).toBe(0);
  });
  it('comes when the surroundings are as loud as the people talking', () => {
    // Ten seconds are listened to first, so it can be there for half of these at most
    expect(shown(interview(-22))).toBeGreaterThan(0.25);
  });
  it('a silent room, or a steady hum, gives none', () => {
    expect(shown(new Float32Array(30 * RATE))).toBe(0);
    expect(shown(Float32Array.from({ length: 30 * RATE }, (_, i) => Math.sin(i / 12) * 0.05))).toBe(0);
  });
});
