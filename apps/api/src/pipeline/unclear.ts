import {
  asciiDigits,
  digitsFromText,
  stripMarkers,
  suggestSections,
  type ExtractedValue,
  type OwnerExtraction,
  type UnclearAbout,
  type UnclearPart,
} from '@kenyx/shared';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Span } from '../audio.ts';
import { metered } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { writeNumbers } from '../providers/numbers.ts';
import { display } from '../providers/typed.ts';
import { mapLimit, withRetry } from '../retry.ts';
import { replaceWords } from './corrections.ts';
import { current, mobilesIn, NEARBY } from './fresh.ts';
import { inTenant, type JobRun } from './job.ts';
import { COMPARE_SYSTEM, compareUser, UNCLEAR_SYSTEM, unclearUser } from './prompts.ts';

// What the transcript probably got wrong about an owner, and matters: their name, number, business
// name and what they do. Beside the extraction, the two transcriptions are compared. Each doubtful place
// is then cut from the saved recording and transcribed twice more. Only when the readings agree is
// the doubt settled; otherwise a person is asked. Nothing is guessed, and every failure asks.

/** Shown to the team on an owner whose website waits for a person */
export const WAITS_FOR_ANSWER =
  'Waiting for an answer: something was not heard clearly. It is asked on the meeting screen.';

/** Places one owner is asked about at most, beside the mobile number */
const MOST = 4;
/** Finding, reading again and comparing may take this long together; then a person is asked. */
const TIME_LIMIT_MS = 75_000;
const READINGS_AT_ONCE = 6;

const unclearSchema = z.object({
  unclear: z.array(
    z.object({
      about: z.enum(['owner_name', 'business_name', 'contact_number', 'business', 'passage']),
      quote: z.string(),
      other: z.string().nullable(),
      from: z.int(),
      to: z.int(),
      near: z.string(),
    }),
  ),
});
type Found = z.infer<typeof unclearSchema>['unclear'][number];

const compareSchema = z.object({
  items: z.array(
    z.object({
      item: z.int(),
      readings: z.array(z.object({ reading: z.string(), words: z.string().nullable() })),
    }),
  ),
});

/** A stored passage of the meeting, live or from the recording */
export interface Heard {
  recordingId: string;
  sequenceNumber: number;
  coveredFromMs: number | null;
  startMs: number;
  endMs: number;
  text: string;
  textLatin: string | null;
  label: string | null;
}

/** Everything recognised in the meeting, recording by recording, in the order it was said. */
export function heardIn(tx: Tx, meetingSessionId: string): Promise<Heard[]> {
  const s = t.transcriptSegments;
  return tx
    .select({
      recordingId: s.recordingId,
      sequenceNumber: s.sequenceNumber,
      coveredFromMs: s.coveredFromMs,
      startMs: s.startMs,
      endMs: s.endMs,
      text: s.text,
      textLatin: s.textLatin,
      label: s.speakerLabel,
    })
    .from(s)
    .innerJoin(t.recordings, eq(t.recordings.id, s.recordingId))
    .where(eq(t.recordings.meetingSessionId, meetingSessionId))
    .orderBy(asc(t.recordings.createdAt), asc(s.startMs), asc(s.sequenceNumber));
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').trim();

/**
 * The passages of one owner's section, found by their first words, and the live text from the same
 * stretch of the recording (without it the passages themselves): `all` of it, which only code compares,
 * and the `lines` with the words of this owner alone, which a model may see.
 */
export function linesOf(
  rows: Heard[],
  section: string,
  latinScript: boolean,
  owner: OwnerPlace,
): { used: Heard[]; lines: Heard[]; all: Heard[] } {
  const text = squash(section);
  const used = current(rows).filter((x) => {
    if (x.label === NEARBY) return false;
    const lead = squash(x.textLatin ?? display(latinScript, x.text))
      .split(' ')
      .slice(0, 8)
      .join(' ');
    return !!lead && text.includes(lead);
  });
  const spans = new Map<string, { from: number; to: number }>();
  for (const x of used) {
    const s = spans.get(x.recordingId);
    spans.set(x.recordingId, {
      from: Math.min(s?.from ?? Infinity, x.startMs),
      to: Math.max(s?.to ?? 0, x.endMs),
    });
  }
  const live = rows.filter((x) => {
    const s = spans.get(x.recordingId);
    return x.coveredFromMs !== null && !!x.text.trim() && !!s && x.startMs < s.to && x.endMs > s.from;
  });
  const all = live.length ? live : used;
  if (owner.count === 1) return { used, lines: all, all };
  const said = rows.filter((x) => x.coveredFromMs !== null && !!x.text.trim());
  const spoken = said.length ? said : current(rows).filter((x) => x.label !== NEARBY);
  return { used, lines: ownLines(spoken, owner), all };
}

/** Which of the meeting's owners, counted from 0. `automatic`: nobody moved the boundaries between them. */
export interface OwnerPlace {
  index: number;
  count: number;
  automatic: boolean;
}

/**
 * The lines, or parts of lines, of one owner. Another owner's words are never among them: when the
 * owners cannot be told apart here like in the transcript, there are none.
 */
function ownLines(rows: Heard[], { index, count, automatic }: OwnerPlace): Heard[] {
  const owners = suggestSections(rows.map((x) => x.text).join('\n'));
  const mine = owners[index];
  if (!automatic || !mine || owners.length !== count) return [];
  let at = 0;
  return rows.flatMap((x) => {
    const from = Math.max(0, mine.start - at);
    const to = Math.min(x.text.length, mine.end - at);
    at += x.text.length + 1;
    const text = from < to ? stripMarkers(x.text.slice(from, to)).trim() : '';
    if (!text) return [];
    const ms = (chars: number) => Math.round(x.startMs + ((x.endMs - x.startMs) * chars) / x.text.length);
    return [{ ...x, text, textLatin: null, startMs: ms(from), endMs: ms(to) }];
  });
}

/** What is asked about, with where it is in the text and in the recording. */
export interface Doubt {
  about: UnclearAbout;
  /** In the text of the section */
  quote: string | null;
  /** What the live text has there */
  other: string | null;
  place: { recordingId: string; startMs: number; endMs: number } | null;
  /** A little more around the place, for a reading of its own */
  around: { startMs: number; endMs: number } | null;
  lines: Heard[];
}

const PAD_MS = 2500;
const SHORTEST_MS = 6000;

/** The place of some words within a line, estimated from their position in its text. */
export function placeIn(line: Heard, at: number, length: number): { startMs: number; endMs: number } {
  const whole = line.text.length || 1;
  const ms = (chars: number) => line.startMs + ((line.endMs - line.startMs) * chars) / whole;
  const missing = Math.max(0, SHORTEST_MS - 2 * PAD_MS - (ms(at + length) - ms(at))) / 2;
  return {
    startMs: Math.round(Math.max(0, line.startMs - 500, ms(at) - PAD_MS - missing)),
    endMs: Math.round(Math.min(line.endMs + 1500, ms(at + length) + PAD_MS + missing)),
  };
}

/** The doubt with its place: `near` are its words in the first of the lines. */
function locate(
  about: UnclearAbout,
  quote: string | null,
  other: string | null,
  lines: Heard[],
  near: string,
) {
  const first = lines[0];
  const last = lines.at(-1);
  const doubt: Doubt = { about, quote, other, place: null, around: null, lines };
  if (!first || !last || first.recordingId !== last.recordingId) return doubt;
  const at = near.trim() ? first.text.lastIndexOf(near.trim()) : -1;
  const within =
    at >= 0 ? placeIn(first, at, near.trim().length) : { startMs: first.startMs, endMs: first.endMs + 500 };
  return {
    ...doubt,
    place: {
      recordingId: first.recordingId,
      startMs: within.startMs,
      endMs:
        last === first ? within.endMs : Math.max(within.endMs, Math.min(last.endMs, last.startMs + 4000)),
    },
    around: { startMs: Math.max(0, first.startMs - 500), endMs: last.endMs + 500 },
  };
}

/**
 * Asks, beside the extraction, which names and statements were probably not understood. Without an
 * answer there are none: the transcript is used as it is, as before.
 */
export async function findUnclear(run: JobRun, section: string, lines: Heard[]): Promise<Found[]> {
  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai || !lines.length) return [];
  try {
    const { output } = await metered(
      ctx,
      ai,
      { tenantId: job.tenantId, operation: 'find_unclear', jobId: job.id },
      () =>
        withRetry(
          () =>
            ai.generate({
              task: 'unclear_parts',
              system: UNCLEAR_SYSTEM,
              user: unclearUser(
                section,
                lines.map((x) => x.text),
              ),
              schema: unclearSchema,
            }),
          2,
        ),
      (r) => ({ usage: r.usage }),
    );
    const once = new Set<UnclearAbout>();
    return output.unclear
      .filter(({ about, quote }) => {
        // Only words that are really there; one question about each name and the number.
        if (!quote.trim() || !section.includes(quote)) return false;
        if (about !== 'passage' && once.has(about)) return false;
        once.add(about);
        return true;
      })
      .slice(0, MOST);
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'unclear parts were not looked for');
    return [];
  }
}

/** Digits without country code or leading zero */
const local = (digits: string) => digits.replace(/^(?:91|0)(?=[6-9]\d{9}$)/, '');
const PART = 4;
/** Whether two numbers share a run of digits long enough to be the same number, heard differently */
const related = (a: string, b: string) => {
  for (let i = 0; i + PART <= a.length; i++) if (b.includes(a.slice(i, i + PART))) return true;
  return false;
};
const digitsIn = (text: string) =>
  (writeNumbers(asciiDigits(text)).match(/\d+(?: +\d+)*/g) ?? []).map((x) => x.replace(/ /g, ''));

/** The whole number a reading has in place of `digits`, or null when it has none. */
export function numberHeard(text: string, digits: string): string | null {
  const whole = mobilesIn(text).filter((n) => related(local(digits), n));
  return whole.length === 1 ? whole[0]! : null;
}

/** The shortest stretch of words of a line that still holds its digits of this number. */
function numberIn(line: Heard, digits: string): { at: number; length: number } | null {
  const longest = (text: string) =>
    Math.max(0, ...digitsIn(text).flatMap((x) => (related(local(digits), x) ? [x.length] : [])));
  const most = longest(line.text);
  if (!most) return null;
  const words = [...line.text.matchAll(/\S+/gu)];
  let from = 0;
  while (from + 1 < words.length && longest(line.text.slice(words[from + 1]!.index)) >= most) from++;
  const start = words[from]!.index;
  let to = words.length - 1;
  const end = (i: number) => words[i]!.index + words[i]![0].length;
  while (to > from && longest(line.text.slice(start, end(to - 1))) >= most) to--;
  return { at: start, length: end(to) - start };
}

/** The number as it is written in the text: its digits, with spaces between them or not. */
export function writtenIn(text: string, digits: string): string | null {
  if (!digits) return null;
  return new RegExp([...digits].join('[ -]*')).exec(text)?.[0] ?? null;
}

/** The doubts as places of the recording. `number`: digits of a contact number that is in doubt. */
export function doubtsOf(
  found: Found[],
  number: string | null,
  section: string,
  lines: Heard[],
  /** Where the number is looked for, by code alone */
  all = lines,
): Doubt[] {
  const doubts = found
    .filter((x) => x.about !== 'contact_number' || !number)
    .map((x) => {
      const from = Math.max(1, Math.min(x.from, lines.length));
      const to = Math.max(from, Math.min(x.to, from + 1, lines.length));
      return locate(x.about, x.quote, x.other, lines.slice(from - 1, to), x.near);
    });
  if (!number) return doubts;
  // Where the live text has most of the number
  const spots = all.flatMap((line) => {
    const spot = numberIn(line, number);
    return spot ? [{ line, ...spot }] : [];
  });
  const best = spots.sort((a, b) => b.length - a.length)[0];
  if (!best) return [locate('contact_number', writtenIn(section, number), null, [], ''), ...doubts];
  // A number said across the end of a line goes on in the next one.
  const { line, at, length } = best;
  const i = all.indexOf(line);
  const digit = (text: string) => digitsFromText(text).digits !== '';
  const before = all[i - 1];
  const after = all[i + 1];
  const words = (x: Heard) => x.text.trim().split(/\s+/u);
  const [place, near] =
    after && !line.text.slice(at + length).trim() && digit(words(after)[0]!)
      ? [[line, after], line.text.slice(at, at + length)]
      : before && !line.text.slice(0, at).trim() && digit(words(before).at(-1)!)
        ? [[before, line], words(before).at(-1)!]
        : [[line], line.text.slice(at, at + length)];
  return [locate('contact_number', writtenIn(section, number), null, place, near), ...doubts];
}

/**
 * A name that the extraction was unsure about, as a place of the recording: where the passage that
 * holds it is.
 */
export function doubtAbout(about: 'owner_name' | 'business_name', quote: string, used: Heard[]): Doubt {
  const line = used.map((x) => ({ ...x, text: x.textLatin ?? x.text })).find((x) => x.text.includes(quote));
  return locate(about, quote, null, line ? [line] : [], quote);
}

/** The same place, read by: the text in use, the live text, and the recording once more, twice. */
export interface Readings {
  used: string | null;
  live: string | null;
  /** The whole stretch again */
  again: string | null;
  /** Only the place itself, slowed down */
  slow: string | null;
}

const plain = (s: string | null) =>
  (s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/**
 * What the readings agree on, or null. The text in use and the readings of the recording come from
 * the same model, which may mishear a word the same way twice. So either the live text, another model,
 * supports it together with a new reading, or all three of the others say it. A tie settles nothing.
 */
export function agreed(r: Readings): string | null {
  const votes = (x: string) => [r.used, r.live, r.again, r.slow].filter((y) => plain(y) === plain(x)).length;
  const same = (a: string | null, b: string) => !!plain(b) && plain(a) === plain(b);
  for (const x of [r.live, r.used]) {
    if (!x || !plain(x)) continue;
    const fresh = [r.again, r.slow].filter((y) => same(y, x)).length;
    const supported = same(r.live, x) ? fresh > 0 : same(r.used, x) && fresh === 2;
    const others = [r.used, r.live, r.again, r.slow].filter((y) => plain(y) && plain(y) !== plain(x));
    if (supported && others.every((y) => votes(y!) < votes(x))) return x;
  }
  return null;
}

const ABOUT: Partial<Record<UnclearAbout, string>> = {
  contact_number:
    'Part of a business interview in Gujarati, Hindi and English. Somebody says their Indian mobile number: ten digits, in groups or one by one. Write every digit that is said, also repeated ones, and nothing that is not said.',
  owner_name:
    'Part of a business interview in Gujarati, Hindi and English. An owner says their own name and the name of their business, which can be unusual names. Write each name exactly as it sounds. Where a word cannot be heard, leave it out; never put a likely word in its place.',
};
ABOUT.business_name = ABOUT.owner_name;
const PLAIN =
  'Part of a business interview in Gujarati, Hindi and English. Write exactly what is said. Where a word cannot be heard, leave it out; never put a likely word in its place.';

/** Transcribes the places again: each stretch as it is, and the place itself slowed down. */
async function readAgain(run: JobRun, doubts: Doubt[], until: Promise<never>) {
  const { ctx, job } = run;
  const stt = ctx.providers.stt;
  const texts = new Map<Doubt, { again: string | null; slow: string | null }>();
  if (!stt) return texts;
  const ids = [...new Set(doubts.flatMap((d) => (d.place ? [d.place.recordingId] : [])))];
  const r = t.recordings;
  for (const id of ids) {
    const [rec] = await inTenant(run, (tx) => tx.select({ key: r.storageKey }).from(r).where(eq(r.id, id)));
    if (!rec?.key) continue;
    const mine = doubts.filter((d) => d.place?.recordingId === id && d.around);
    const wanted = new Map<string, { span: Span & { speed?: number }; about: string }>();
    const key = (d: Doubt, slow: boolean) => {
      const { startMs, endMs } = slow ? d.place! : d.around!;
      const about = ABOUT[d.about] ?? PLAIN;
      const name = `${startMs}-${endMs}-${slow}-${about}`;
      const span = { start: startMs / 1000, end: endMs / 1000, ...(slow && { speed: 0.8 }) };
      wanted.set(name, { span, about });
      return name;
    };
    const keys = mine.map((d) => ({ d, again: key(d, false), slow: key(d, true) }));
    const said = new Map<string, string>();
    const work = async () => {
      const audio = await ctx.storage.get(rec.key!);
      const parts = [...wanted];
      const cuts = await ctx.audio.cut(
        audio,
        parts.map(([, x]) => x.span),
      );
      await mapLimit(
        parts.map(([name, x], i) => ({ name, x, data: cuts[i]! })),
        READINGS_AT_ONCE,
        async ({ name, x, data }) => {
          try {
            const input = { data, mimeType: 'audio/flac', filename: 'part.flac', about: x.about };
            const result = await metered(
              ctx,
              stt,
              { tenantId: job.tenantId, operation: 'transcribe_unclear', jobId: job.id },
              () => withRetry(() => stt.transcribe(input), 2),
              () => ({ audioSeconds: (x.span.end - x.span.start) / (x.span.speed ?? 1) }),
            );
            said.set(name, result.text);
          } catch (err) {
            ctx.log.warn(
              { err: err instanceof Error ? err.name : 'unknown' },
              'an unclear part was not read',
            );
          }
        },
      );
    };
    try {
      await Promise.race([work(), until]);
    } catch (err) {
      ctx.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'unclear parts were not read again');
    }
    for (const x of keys) {
      texts.set(x.d, { again: said.get(x.again) ?? null, slow: said.get(x.slow) ?? null });
    }
  }
  return texts;
}

/** Around the doubtful words in the text in use */
const context = (section: string, quote: string | null) => {
  const at = quote ? section.indexOf(quote) : -1;
  return at < 0 ? '' : section.slice(Math.max(0, at - 160), at + quote!.length + 160);
};

/** What each reading has at each place, in the same spelling where it is the same. */
async function compare(
  run: JobRun,
  section: string,
  doubts: Doubt[],
  texts: Map<Doubt, { again: string | null; slow: string | null }>,
): Promise<Map<Doubt, Readings>> {
  const { ctx, job } = run;
  const ai = ctx.providers.text!;
  const items = doubts.map((d, i) => {
    const again = texts.get(d);
    const live = d.lines
      .filter((x) => x.coveredFromMs !== null)
      .map((x) => x.text)
      .join(' ');
    const readings = { used: context(section, d.quote), live, again: again?.again, slow: again?.slow };
    return {
      item: i + 1,
      about: d.about,
      doubtful: d.quote ?? '',
      readings: Object.fromEntries(Object.entries(readings).filter((x): x is [string, string] => !!x[1])),
    };
  });
  const { output } = await metered(
    ctx,
    ai,
    { tenantId: job.tenantId, operation: 'compare_unclear', jobId: job.id },
    () =>
      withRetry(
        () =>
          ai.generate({
            task: 'compare_unclear',
            system: COMPARE_SYSTEM,
            user: compareUser(items),
            schema: compareSchema,
          }),
        2,
      ),
    (r) => ({ usage: r.usage }),
  );
  const result = new Map<Doubt, Readings>();
  for (const x of output.items) {
    const doubt = doubts[x.item - 1];
    const words = (name: keyof Readings) =>
      // Only of readings that were given: an answer about another one is ignored.
      items[x.item - 1]?.readings[name]
        ? x.readings.find((y) => y.reading === name)?.words?.trim() || null
        : null;
    if (doubt) {
      result.set(doubt, {
        used: words('used'),
        live: words('live'),
        again: words('again'),
        slow: words('slow'),
      });
    }
  }
  return result;
}

export interface Outcome {
  about: UnclearAbout;
  quote: string | null;
  /** The words the readings agree on. Null: a person is asked. */
  settled: string | null;
  /** In use already */
  same: boolean;
  ask: UnclearPart & { hold: boolean; quote: string | null };
}

/** A correction of these words: the new ones, put into the hole when the words stand around one. */
export function corrected(quote: string, to: string, nothingHeard: boolean): string {
  if (/\.{2,}|…/u.test(quote)) return quote.replace(/\.{2,}|…/u, () => to);
  return nothingHeard ? `${quote} ${to}` : to;
}

/**
 * Reads the doubtful places again and settles what the readings agree on. One bounded round: what is
 * not settled in time, or fails, is asked.
 */
export async function settle(
  run: JobRun,
  section: string,
  doubts: Doubt[],
  rows: Heard[],
  known: { contact: string | null; owner_name: string | null; business_name: string | null },
): Promise<Outcome[]> {
  if (!doubts.length) return [];
  const { ctx } = run;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('took too long')), TIME_LIMIT_MS);
  });
  late.catch(() => undefined);
  let texts: Awaited<ReturnType<typeof readAgain>> = new Map();
  let said = new Map<Doubt, Readings>();
  try {
    texts = await readAgain(run, doubts, late);
    const words = doubts.filter((d) => d.about !== 'contact_number');
    if (words.length && ctx.providers.text) {
      said = await Promise.race([compare(run, section, words, texts), late]);
    }
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'unclear parts were not compared');
  } finally {
    clearTimeout(timer);
  }

  let passages = 0;
  return doubts.map((d): Outcome => {
    const id = d.about === 'passage' ? `passage-${++passages}` : d.about;
    const { place } = d;
    const base = { id, about: d.about, clip: place, quote: d.quote, hold: d.about !== 'passage' };
    if (d.about === 'contact_number') return settleNumber(d, rows, texts.get(d), known.contact, base);
    const r = said.get(d);
    const settled = r ? agreed(r) : null;
    // A name as it is shown elsewhere; nothing where the text has a hole.
    const name = d.about === 'owner_name' || d.about === 'business_name' ? known[d.about] : null;
    const heard = r ? (r.used ? (name ?? r.used) : '') : (name ?? d.quote ?? '');
    const choices = r ? [r.used, r.live, r.again, r.slow] : [d.other];
    return {
      about: d.about,
      quote: d.quote,
      settled,
      same: !!settled && plain(settled) === plain(r!.used),
      ask: { ...base, heard, choices: distinct(choices, heard) },
    };
  });
}

const distinct = (list: (string | null)[], but: string) => {
  const found = new Map<string, string>();
  for (const x of list) if (x && plain(x) && plain(x) !== plain(but)) found.set(plain(x), x.trim());
  return [...found.values()].slice(0, 4);
};

/** A phone number is compared digit by digit, never by a model. */
function settleNumber(
  d: Doubt,
  rows: Heard[],
  again: { again: string | null; slow: string | null } | undefined,
  contact: string | null,
  base: Omit<UnclearPart, 'heard' | 'choices'> & { hold: boolean; quote: string | null },
): Outcome {
  const known = digitsFromText(contact ?? '').digits;
  const said = digitsFromText(d.quote ?? '').digits;
  // Another number than the one the details have: which of them is the owner's is for a person to say.
  const another = !!known && !!said && !related(local(said), local(known));
  const digits = another || !known ? said : known;
  const read = (text: string | null | undefined) => (text ? numberHeard(text, digits) : null);
  const join = (some: Heard[]) => some.map((x) => x.text).join(' ');
  // The times of passages are estimated, so a little before and after counts as well.
  const near = rows.filter(
    (x) =>
      d.around &&
      x.recordingId === d.place?.recordingId &&
      x.endMs > d.around.startMs - 15_000 &&
      x.startMs < d.around.endMs + 15_000,
  );
  const readings: Readings = {
    used: read(join(near.filter((x) => x.coveredFromMs === null && x.label !== NEARBY))),
    live: read(join(near.filter((x) => x.coveredFromMs !== null))),
    again: read(again?.again),
    slow: read(again?.slow),
  };
  // Two whole numbers that differ are for a person to decide, however often each was read.
  // The details count too: they hold another one when it was changed while being written in English letters.
  const numbers = new Set([...Object.values(readings), ...mobilesIn(digits)].filter(Boolean));
  const settled = numbers.size === 1 && !another ? agreed(readings) : null;
  const heard = (another ? null : contact?.trim()) ?? d.quote ?? '';
  return {
    about: d.about,
    quote: d.quote,
    settled,
    same: !!settled && settled === local(digits),
    ask: { ...base, heard, choices: distinct(Object.values(readings), local(digits)) },
  };
}

/**
 * What was extracted, with corrected words: the value they are, and every quote that holds them, so
 * that the quotes are still found in the corrected transcript.
 */
export function correctExtraction(
  raw: OwnerExtraction,
  about: 'owner_name' | 'business_name' | 'contact_number',
  from: string | null,
  to: string,
  /** The value itself, when the corrected words are a longer piece of the sentence */
  name = to,
): OwnerExtraction {
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(
      Object.entries(x).map(([k, v]) => [
        k,
        k === 'quote' && typeof v === 'string' && from ? replaceWords(v, from, to) : walk(v),
      ]),
    );
  };
  const next = walk(raw) as OwnerExtraction;
  const value: ExtractedValue = { value: name, quote: name, confidence: 'high' };
  if (about === 'business_name') next.business.name = value;
  else if (about === 'owner_name') next.owner.full_name = value;
  else next.owner.contact_number = value;
  return next;
}
