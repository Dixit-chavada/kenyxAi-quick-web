import { asciiDigits, findMarkers } from '@kenyx/shared';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Span } from '../audio.ts';
import { metered } from '../context.ts';
import { writeNumbers } from '../providers/numbers.ts';
import * as t from '../db/schema.ts';
import { withRetry } from '../retry.ts';
import { inTenant, type JobRun } from './job.ts';
import { NEARBY_SYSTEM, nearbyUser } from './prompts.ts';

// After Stop, the whole saved recording is transcribed once more and people nearby are separated from
// the interview. Live text decides while people still speak and is cut where somebody pauses; where
// many people talk there are no pauses, so it breaks words and writes Gujarati as Hindi or English.
// Everything here may fail: a stretch without a better text keeps its live text.

/** Sequence numbers from here on belong to this pass; below are gaps and recordings without live text. */
export const FRESH_FROM = 10_000_000;
const PIECE_SECONDS = 300;
const AT_ONCE = 3;
/** Longest text of one stored passage, so that each is quickly written in English letters */
const PASSAGE_CHARS = 400;
const SEPARATE_MS = 45_000;
/** The whole pass: a minute, and longer for long recordings. Pieces not ready by then keep live text. */
const timeLimit = (seconds: number) => Math.min(300_000, 60_000 + seconds * 100);

/** What a passage of this pass is: left out of the text, or only pointed out */
export const NEARBY = 'nearby';
export const MAYBE_NEARBY = 'maybe_nearby';

interface Stretch {
  startMs: number;
  endMs: number;
}
export interface LiveStretch {
  fromMs: number;
  toMs: number;
  text: string;
}

/** Pieces of at most `max` seconds that end where a live turn ends, so that no turn lies in two of them. */
export function freshSpans(
  live: { fromMs: number; toMs: number }[],
  duration: number,
  max = PIECE_SECONDS,
): Span[] {
  const spans: Span[] = [];
  let start = 0;
  let last = 0;
  const ends = live.map((x) => x.toMs / 1000).filter((x) => x < duration);
  for (const end of [...ends.sort((a, b) => a - b), duration]) {
    if (end - start > max && last > start) {
      spans.push({ start, end: last });
      start = last;
    }
    last = Math.max(last, end);
  }
  if (duration > start) spans.push({ start, end: duration });
  return spans;
}

const inside = (x: Stretch, at: number) => at >= x.startMs && at < x.endMs;
const middle = (x: { fromMs: number; toMs: number }) => (x.fromMs + x.toMs) / 2;

/** Words, with each digit counted as one: "nine zero nine nine" is as much as "9099". */
const amount = (text: string) =>
  asciiDigits(text)
    .replace(/\d/g, ' $& ')
    .split(/\s+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * Whether the new text of a stretch may replace the live text. Speech recognition sometimes leaves out
 * or invents passages; live text heard the same audio on its own, so it shows when that happened.
 */
export function replaces(fresh: string, live: LiveStretch[], wholeStretchLive: boolean): boolean {
  if (!fresh.trim()) return false;
  const heard = live.map((x) => x.text).join(' ');
  const before = amount(heard);
  const now = amount(fresh);
  if (wholeStretchLive && now > before * 1.6 + 10) return false;
  if (now < before * 0.7) return false;
  // "Next Business Owner" divides the owners: it must never get lost.
  return findMarkers(fresh).length >= findMarkers(heard).length;
}

export const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?।])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);

const nearbySchema = z.object({
  interviewed: z.string().describe('Who is interviewed and their business, in a few words'),
  nearby: z.array(
    z.object({
      from: z.int().describe('First line'),
      to: z.int().describe('Last line'),
      kind: z.enum(['other_business', 'announcement', 'other_talk']),
      certainty: z.enum(['clear', 'unsure']),
    }),
  ),
});

interface Line {
  text: string;
  label: typeof NEARBY | typeof MAYBE_NEARBY | null;
}

/** Marks the lines of people nearby. An answer that would leave out most of the meeting is only a hint. */
export function markNearby(lines: Line[], found: z.infer<typeof nearbySchema>['nearby']): void {
  const marks = new Map<Line, Line['label']>();
  for (const { from, to, certainty } of found) {
    for (const line of lines.slice(Math.max(0, from - 1), Math.max(0, to))) {
      if (findMarkers(line.text).length) continue;
      const unsure = certainty === 'unsure' || marks.get(line) === MAYBE_NEARBY;
      marks.set(line, unsure ? MAYBE_NEARBY : NEARBY);
    }
  }
  const total = lines.reduce((n, x) => n + amount(x.text), 0);
  const out = [...marks].reduce((n, [x, label]) => n + (label === NEARBY ? amount(x.text) : 0), 0);
  for (const [line, label] of marks) line.label = out > total * 0.7 ? MAYBE_NEARBY : label;
}

/** Asks Claude which lines are of people nearby. Without an answer in time, all of them stay. */
async function separate(run: JobRun, lines: Line[]): Promise<void> {
  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai || lines.length < 2) return;
  let timer: NodeJS.Timeout | undefined;
  try {
    const answer = metered(
      ctx,
      ai,
      { tenantId: job.tenantId, operation: 'separate_voices', jobId: job.id },
      () =>
        withRetry(
          () =>
            ai.generate({
              task: 'people_nearby',
              system: NEARBY_SYSTEM,
              user: nearbyUser(lines.map((x) => x.text)),
              schema: nearbySchema,
            }),
          2,
        ),
      (r) => ({ usage: r.usage }),
    );
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new Error('took too long')), SEPARATE_MS);
    });
    markNearby(lines, (await Promise.race([answer, late])).output.nearby);
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'people nearby were not separated');
  } finally {
    clearTimeout(timer);
  }
}

/** One stretch as passages to store: neighbours of the same kind together, with estimated times. */
export function passages(piece: Stretch, lines: Line[]): (Stretch & Line)[] {
  const groups: Line[] = [];
  for (const line of lines) {
    const last = groups.at(-1);
    const fits = last && last.label === line.label && last.text.length + line.text.length < PASSAGE_CHARS;
    if (fits) last.text += ` ${line.text}`;
    else groups.push({ ...line });
  }
  const chars = groups.reduce((n, x) => n + x.text.length, 0);
  let said = 0;
  const at = () => Math.round(piece.startMs + ((piece.endMs - piece.startMs) * said) / chars);
  return groups.map((x) => {
    const startMs = at();
    said += x.text.length;
    return { ...x, startMs, endMs: at() };
  });
}

/**
 * Transcribes the recording again and stores what is better than the live text. Everything else is
 * left as it was, also when nothing of this works.
 */
export async function transcribeAgain(
  run: JobRun,
  rec: typeof t.recordings.$inferSelect,
  transcript: typeof t.transcripts.$inferSelect,
  live: LiveStretch[],
): Promise<void> {
  const { ctx, job } = run;
  const stt = ctx.providers.stt;
  const duration = rec.durationSeconds ?? 0;
  if (!stt || !duration) return;
  const max = Math.min(PIECE_SECONDS, stt.maxSecondsPerRequest);
  const done: (Stretch & { lines: Line[]; raw: unknown })[] = [];
  const running = new Set<Promise<void>>();
  let over = false;

  const transcribe = async ({ data, startMs, endMs }: Stretch & { data: Buffer }) => {
    const part = { data, mimeType: 'audio/flac', filename: `again-${startMs}.flac` };
    const result = await metered(
      ctx,
      stt,
      { tenantId: job.tenantId, operation: 'transcribe_final', jobId: job.id },
      () => withRetry(() => stt.transcribe(part), 2),
      () => ({ audioSeconds: (endMs - startMs) / 1000 }),
    );
    if (over) return;
    const here = live.filter((x) => inside({ startMs, endMs }, middle(x)));
    const covered = here.reduce((n, x) => n + x.toMs - x.fromMs, 0) > (endMs - startMs) * 0.9;
    if (!replaces(result.text, here, covered)) {
      return ctx.log.info({ startMs, endMs }, 'live text kept: the second transcription differs too much');
    }
    const lines = sentences(result.text).map((text): Line => ({ text, label: null }));
    done.push({ startMs, endMs, lines, raw: result.raw });
  };

  const all = async () => {
    const audio = await ctx.storage.get(rec.storageKey!);
    const each = async (_index: number, load: () => Promise<Stretch & { data: Buffer }>) => {
      while (running.size >= AT_ONCE) await Promise.race(running);
      if (over) return;
      const call: Promise<void> = transcribe(await load())
        .catch((err: unknown) =>
          ctx.log.warn(
            { err: err instanceof Error ? err.name : 'unknown' },
            'a stretch was not transcribed again',
          ),
        )
        .finally(() => running.delete(call));
      running.add(call);
    };
    await ctx.audio.forEachPiece(audio, max, each, freshSpans(live, duration, max));
    await Promise.all(running);
  };
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    all().catch((err: unknown) =>
      ctx.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'second transcription failed'),
    ),
    new Promise<void>((ok) => (timer = setTimeout(ok, timeLimit(duration)))),
  ]);
  clearTimeout(timer);
  over = true;
  if (!done.length) return;
  done.sort((a, b) => a.startMs - b.startMs);

  // Live text that stays is read along in its place, so that the whole conversation is understood.
  const kept = live.filter((x) => x.text && !done.some((d) => inside(d, middle(x))));
  const story = [
    ...done.map((d) => ({ at: d.startMs, lines: d.lines })),
    ...kept.map((x) => ({
      at: x.fromMs,
      lines: sentences(x.text).map((text): Line => ({ text, label: null })),
    })),
  ].sort((a, b) => a.at - b.at);
  await separate(
    run,
    story.flatMap((x) => x.lines),
  );

  const rows = done.flatMap((d) => passages(d, d.lines));
  const name = `${stt.name}/${stt.model}`;
  const output = done.map((d) => ({ recordingId: rec.id, fromMs: d.startMs, toMs: d.endMs, raw: d.raw }));
  await inTenant(run, async (tx) => {
    await tx
      .insert(t.transcriptSegments)
      .values(
        rows.map((x, i) => ({
          tenantId: job.tenantId,
          transcriptId: transcript.id,
          recordingId: rec.id,
          sequenceNumber: FRESH_FROM + i,
          startMs: x.startMs,
          endMs: x.endMs,
          text: x.text,
          speakerLabel: x.label,
          isInterim: false,
        })),
      )
      .onConflictDoNothing();
    const providers = new Set([...(transcript.provider ?? '').split(', '), name].filter(Boolean));
    await tx
      .update(t.transcripts)
      .set({
        provider: [...providers].join(', '),
        providerOutput: sql`${t.transcripts.providerOutput} || ${JSON.stringify(output)}::jsonb`,
      })
      .where(eq(t.transcripts.id, transcript.id));
  });
}

type Stored = Stretch & { recordingId: string; sequenceNumber: number; coveredFromMs: number | null };

/** The passages that make up the transcript: live text gives way where the second transcription is. */
export function current<T extends Stored>(rows: T[]): T[] {
  const fresh = rows.filter((x) => x.sequenceNumber >= FRESH_FROM);
  if (!fresh.length) return rows;
  return rows.filter(
    (x) =>
      x.sequenceNumber >= FRESH_FROM ||
      !fresh.some(
        (f) => f.recordingId === x.recordingId && inside(f, ((x.coveredFromMs ?? x.startMs) + x.endMs) / 2),
      ),
  );
}

const MOBILE = /^(?:91|0)?([6-9]\d{9})$/;
const within = (short: string, long: string) => {
  let i = 0;
  for (const c of long) if (c === short[i]) i++;
  return i === short.length;
};

/**
 * Speech recognition drops a repeated digit now and then ("double three"). When a mobile number of the
 * text lacks digits or has too many, and the live text heard exactly one whole number that fits, that is
 * taken. It is never taken silently: `heardDifferently` finds it, and a person must confirm it.
 * `open`: a number stays incomplete.
 */
export function settleNumbers(text: string, liveText: string): { text: string; open: boolean } {
  const runs = liveText.replace(/(\d) (?=\d)/g, '$1').match(/\d+/g) ?? [];
  const whole = [...new Set(runs.flatMap((d) => MOBILE.exec(d)?.[1] ?? []))];
  let open = false;
  const settled = text.replace(/\d[\d ]{6,}\d/g, (run) => {
    if (run.split(/ +/).some((x) => MOBILE.test(x))) return run;
    const d = run.replace(/ /g, '');
    if (d.length < 8 || d.length > 12 || MOBILE.test(d)) return run;
    const fit = whole.filter((w) => (d.length < 10 ? within(d, w) : within(w, d)));
    if (fit.length === 1) return fit[0]!;
    open = true;
    return run;
  });
  return { text: settled, open };
}

export const HEARD_DIFFERENTLY = 'The number was heard differently twice. Please check it.';

/** A number without country code or leading zero, if it is a mobile number */
const mobile = (digits: string) => MOBILE.exec(digits)?.[1];

/** Each run of digits of a text with everything it may say: "8128 557 306 50" holds 8128557306 as well. */
function digitRuns(text: string): Set<string>[] {
  return (writeNumbers(asciiDigits(text)).match(/\d+(?: +\d+)*/g) ?? []).map((run) => {
    const parts = run.split(/ +/);
    const says = new Set<string>();
    parts.forEach((_, from) =>
      parts.slice(from).forEach((_part, n) => {
        const digits = parts.slice(from, from + n + 1).join('');
        says.add(mobile(digits) ?? digits);
      }),
    );
    return says;
  });
}

/** The mobile numbers a text contains, as ten digits */
export const mobilesIn = (text: string): string[] => [
  ...new Set(digitRuns(text).flatMap((run) => [...run].filter((d) => mobile(d)))),
];

/** Fewer digits than this are not part of a phone number. */
const PHONE_PART = 4;

/**
 * Whether the live text and the second transcription, which heard the same sound, disagree about this
 * number: only the live text has it whole, or the live text has another number, or parts of one, that
 * the second transcription does not know. A number that only a person typed is in neither, and fine.
 */
export function heardDifferently(
  number: string,
  rows: (Stored & { text: string; textLatin: string | null })[],
): boolean {
  const wanted = mobile(number.replace(/\D/g, ''));
  if (!wanted) return false;
  const ordered = [...rows].sort((a, b) => a.startMs - b.startMs);
  // As said and as written in English letters: either may have the number whole.
  const runsOf = (some: typeof rows) =>
    [some.map((x) => x.text), some.map((x) => x.textLatin ?? '')].flatMap((x) => digitRuns(x.join(' ')));
  const used = new Set(current(ordered));
  const again = runsOf(ordered.filter((x) => x.sequenceNumber >= FRESH_FROM));
  const only = runsOf(ordered.filter((x) => used.has(x) && x.sequenceNumber < FRESH_FROM));
  const before = runsOf(ordered.filter((x) => !used.has(x)));
  const has = (runs: Set<string>[]) => runs.some((run) => run.has(wanted));
  if (!has(again)) return has(before) && !has(only);
  if (has(before)) return false;
  return before.some((run) => {
    const longest = [...run].reduce((a, b) => (b.length > a.length ? b : a));
    return (
      longest.length >= PHONE_PART &&
      !again.some((other) => [...run].some((d) => d.length >= PHONE_PART && other.has(d)))
    );
  });
}
