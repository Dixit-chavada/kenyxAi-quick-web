/**
 * How loud the WAV of a voice note is, for the log: the level of its louder parts and its peak, in dB of
 * full scale, and whether it is cut off at the top. 16-bit samples after a plain header, as the page sends it.
 */
export function loudness(wav: Buffer): { level: number; peak: number; clipped: boolean } | null {
  const samples = new Int16Array(
    wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length - (wav.length % 2)),
  );
  if (wav.readUInt16LE(34) !== 16 || samples.length < 320) return null;
  const blocks: number[] = [];
  let peak = 1;
  let cut = 0;
  for (let i = 0; i + 320 <= samples.length; i += 320) {
    let power = 0;
    for (let j = i; j < i + 320; j++) {
      const v = Math.abs(samples[j]!);
      power += v * v;
      if (v > peak) peak = v;
      if (v >= 32_760) cut++;
    }
    blocks.push(power / 320);
  }
  const loud = blocks.sort((a, b) => a - b)[Math.floor(blocks.length * 0.8)]!;
  const db = (v: number) => Math.round(20 * Math.log10(Math.max(v, 1) / 32_768));
  return { level: db(Math.sqrt(loud)), peak: db(peak), clipped: cut > 8 };
}
