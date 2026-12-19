import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { AppError } from './errors.ts';

export interface AudioPiece {
  startMs: number;
  endMs: number;
  data: Buffer;
}
/** A stretch of a recording in seconds */
export interface Span {
  start: number;
  end: number;
}

function run(ffmpeg: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', ...args], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d: string) => (stderr = (stderr + d).slice(-4_000_000)));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
  });
}

const seconds = (h: string, m: string, s: string) => Number(h) * 3600 + Number(m) * 60 + Number(s);

/**
 * Chooses where to cut a long recording. Each cut lands in the last silence that keeps
 * the piece under `max`, so words are not split; only unbroken speech is cut hard.
 */
export function planCuts(duration: number, silences: Span[], max: number): Span[] {
  const pieces: Span[] = [];
  let start = 0;
  while (duration - start > max) {
    const limit = start + max;
    const silence = silences.findLast(
      (s) => (s.start + s.end) / 2 <= limit && (s.start + s.end) / 2 > start + max * 0.3,
    );
    const cut = silence ? (silence.start + silence.end) / 2 : limit;
    pieces.push({ start, end: cut });
    start = cut;
  }
  if (duration - start > 0.05) pieces.push({ start, end: duration });
  return pieces;
}

/** The same for parts of a recording. Cuts never reach outside a part. */
export function planSpans(spans: Span[], silences: Span[], max: number): Span[] {
  return spans.flatMap(({ start, end }) => {
    const shifted = silences.map((s) => ({ start: s.start - start, end: s.end - start }));
    return planCuts(end - start, shifted, max).map((p) => ({ start: p.start + start, end: p.end + start }));
  });
}

const isSilent = (p: Span, silences: Span[]) =>
  silences.some((s) => s.start <= p.start + 0.15 && s.end >= p.end - 0.15);

export class AudioTools {
  constructor(private readonly ffmpeg: string) {}

  static create(configured?: string): AudioTools {
    const path = configured ?? (ffmpegStatic as unknown as string | null);
    if (!path) throw new Error('ffmpeg is not available on this platform. Set FFMPEG_PATH.');
    return new AudioTools(path);
  }

  private async withFile<T>(data: Buffer, fn: (file: string, dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), 'kenyx-audio-'));
    try {
      const file = join(dir, 'input');
      await writeFile(file, data);
      return await fn(file, dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async analyse(file: string): Promise<{ duration: number; silences: Span[] }> {
    const { code, stderr } = await run(this.ffmpeg, [
      '-i',
      file,
      '-vn',
      '-af',
      'silencedetect=noise=-42dB:d=0.4',
      '-f',
      'null',
      '-',
    ]);
    const times = [...stderr.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
    const last = times.at(-1);
    if (code !== 0 || !last) {
      throw new AppError(422, 'AUDIO_UNREADABLE', 'The saved recording could not be read as audio.');
    }
    const duration = seconds(last[1]!, last[2]!, last[3]!);
    const silences: Span[] = [];
    for (const m of stderr.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
      if (m[1] === 'start') silences.push({ start: Math.max(0, Number(m[2])), end: duration });
      else if (silences.length) silences.at(-1)!.end = Number(m[2]);
    }
    return { duration, silences };
  }

  /** Decodes the whole file, which also proves that it really is audio. */
  duration(data: Buffer): Promise<number> {
    return this.withFile(data, async (file) => (await this.analyse(file)).duration);
  }

  /**
   * Short parts of a recording for transcription, in the order asked for. `speed` below 1 slows the
   * speech down without changing its pitch.
   */
  async cut(data: Buffer, parts: (Span & { speed?: number })[]): Promise<Buffer[]> {
    return this.withFile(data, async (file, dir) => {
      const found: Buffer[] = [];
      for (const [i, p] of parts.entries()) {
        const out = join(dir, `part-${i}.flac`);
        const slow = p.speed ? ['-af', `atempo=${p.speed}`] : [];
        await this.write(file, p, [...slow, '-ac', '1', '-ar', '16000'], out);
        found.push(await readFile(out));
      }
      return found;
    });
  }

  /** One part of a recording as MP3, which every browser plays. */
  async clip(data: Buffer, part: Span): Promise<Buffer> {
    return this.withFile(data, async (file, dir) => {
      const out = join(dir, 'clip.mp3');
      await this.write(file, part, ['-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k'], out);
      return readFile(out);
    });
  }

  private async write(file: string, part: Span, format: string[], out: string): Promise<void> {
    const start = Math.max(0, part.start);
    const { code, stderr } = await run(this.ffmpeg, [
      '-ss',
      start.toFixed(3),
      '-t',
      (part.end - start).toFixed(3),
      '-i',
      file,
      '-vn',
      ...format,
      '-y',
      out,
    ]);
    if (code !== 0) throw new Error(`ffmpeg could not cut the recording: ${stderr.slice(-500)}`);
  }

  /**
   * Cuts a recording into pieces a provider accepts and hands them over one at a time.
   * Silent pieces are skipped because STT models invent words for them.
   * With `only`, just those stretches are handed over.
   */
  async forEachPiece(
    data: Buffer,
    maxSeconds: number,
    fn: (index: number, piece: () => Promise<AudioPiece>) => Promise<void>,
    only?: Span[],
  ): Promise<void> {
    await this.withFile(data, async (file, dir) => {
      const { duration, silences } = await this.analyse(file);
      const spans = only?.map((s) => ({ start: s.start, end: Math.min(s.end, duration) }));
      const pieces = spans
        ? planSpans(spans, silences, maxSeconds)
        : planCuts(duration, silences, maxSeconds);
      for (const [index, p] of pieces.entries()) {
        if (isSilent(p, silences)) continue;
        await fn(index, async () => {
          const out = join(dir, `piece-${index}.flac`);
          const { code, stderr } = await run(this.ffmpeg, [
            '-ss',
            p.start.toFixed(3),
            '-t',
            (p.end - p.start).toFixed(3),
            '-i',
            file,
            '-vn',
            '-ac',
            '1',
            '-ar',
            '16000',
            '-y',
            out,
          ]);
          if (code !== 0) throw new Error(`ffmpeg could not cut the recording: ${stderr.slice(-500)}`);
          const piece = await readFile(out);
          await rm(out, { force: true });
          return { startMs: Math.round(p.start * 1000), endMs: Math.round(p.end * 1000), data: piece };
        });
      }
    });
  }
}
