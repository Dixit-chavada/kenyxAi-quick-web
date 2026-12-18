import { joinTurns, suggestSections } from '@kenyx/shared';
import { and, asc, eq, gte, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { AudioPiece, Span } from '../audio.ts';
import { metered } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, ProviderError } from '../errors.ts';
import { writeNumbers } from '../providers/numbers.ts';
import { isMachineTyped, missingDigits, needsLatin, toLatin } from '../providers/latin.ts';
import { display } from '../providers/typed.ts';
import { mapLimit, withRetry } from '../retry.ts';
import { autoSubmit, getSession, latestTranscript, setStatus } from '../services/sessions.ts';
import {
  current as currentRows,
  FRESH_FROM,
  HEARD_DIFFERENTLY,
  heardDifferently,
  MAYBE_NEARBY,
  mobilesIn,
  NEARBY,
  settleNumbers,
  transcribeAgain,
} from './fresh.ts';
import { inTenant, setJobStage, type JobRun, type Outcome } from './job.ts';

// Segment numbers are grouped by piece so a resumed job can skip finished pieces.
const PER_PIECE = 10_000;

/** Shorter holes come from rounding and from the recorder starting a moment before the live text. */
const MIN_GAP_MS = 500;

/** The stretches of a recording that live transcription does not account for, in seconds. */
export function uncovered(covered: { fromMs: number; toMs: number }[], durationSeconds: number): Span[] {
  const gaps: Span[] = [];
  let reached = 0;
  const end = { fromMs: durationSeconds * 1000, toMs: Infinity };
  for (const c of [...covered].sort((a, b) => a.fromMs - b.fromMs).concat(end)) {
    if (c.fromMs - reached >= MIN_GAP_MS) gaps.push({ start: reached / 1000, end: c.fromMs / 1000 });
    reached = Math.max(reached, c.toMs);
  }
  return gaps;
}

/**
 * Prepares the transcript after the operator pressed Stop. The saved recording is transcribed once more
 * and replaces the live text where it is better (fresh.ts). Where it is not, finished live text stays
 * and only its gaps are transcribed. Without live text the whole recording is.
 */
export async function runTranscription(run: JobRun): Promise<Outcome> {
  const { ctx, job } = run;
  // Run again after the transcript was already sent on (by the server itself): nothing left to do.
  const sent = await inTenant(run, async (tx) => {
    const latest = await latestTranscript(tx, job.meetingSessionId);
    return latest !== undefined && latest !== null && latest.status !== 'DRAFT';
  });
  if (sent) return { status: 'COMPLETED', retry: false };
  await setJobStage(run, 'FINISHING_TRANSCRIPT');
  if (!job.recordingId) return finishTypedText(run);
  const { rec, transcript, done, live } = await inTenant(run, async (tx) => {
    const [rec] = await tx.select().from(t.recordings).where(eq(t.recordings.id, job.recordingId!));
    const transcript = await latestTranscript(tx, job.meetingSessionId);
    if (!rec?.storageKey || !transcript) {
      throw new AppError(422, 'NO_AUDIO', 'The saved audio is no longer available.');
    }
    await tx.update(t.recordings).set({ uploadStatus: 'TRANSCRIBING' }).where(eq(t.recordings.id, rec.id));
    const done = await tx
      .select({ n: t.transcriptSegments.sequenceNumber })
      .from(t.transcriptSegments)
      .where(and(eq(t.transcriptSegments.recordingId, rec.id), eq(t.transcriptSegments.isInterim, false)));
    const live = await tx
      .select({
        fromMs: sql<number>`${t.transcriptSegments.coveredFromMs}`,
        toMs: t.transcriptSegments.endMs,
        text: t.transcriptSegments.text,
      })
      .from(t.transcriptSegments)
      .where(
        and(eq(t.transcriptSegments.recordingId, rec.id), isNotNull(t.transcriptSegments.coveredFromMs)),
      );
    return { rec, live, transcript, done };
  });

  // Live transcription that heard nothing at all is not trusted: the whole recording is checked.
  const streamed = live.some((x) => x.text);
  // A repeated job keeps what it has: with other stretches, the numbers of its gaps would change.
  if (streamed && !done.length) await transcribeAgain(run, rec, transcript, live);
  const again = streamed ? await freshStretches(run, rec.id) : [];
  const donePieces = new Set(done.filter((d) => d.n < FRESH_FROM).map((d) => Math.floor(d.n / PER_PIECE)));
  const gaps = streamed ? uncovered([...live, ...again], rec.durationSeconds ?? 0) : undefined;
  const unfilled = !!gaps?.length && !ctx.providers.stt;
  if (!gaps || (gaps.length && !unfilled)) await transcribeAudio(run, rec, transcript, donePieces, gaps);
  const unwritten = await writeSegments(run, rec.id, again.length > 0);

  await inTenant(run, async (tx) => {
    const session = await getSession(tx, { tenantId: job.tenantId }, job.meetingSessionId, true);
    const stored = await tx
      .select({
        recordingId: t.transcriptSegments.recordingId,
        sequenceNumber: t.transcriptSegments.sequenceNumber,
        coveredFromMs: t.transcriptSegments.coveredFromMs,
        label: t.transcriptSegments.speakerLabel,
        text: t.transcriptSegments.text,
        textLatin: t.transcriptSegments.textLatin,
        startMs: t.transcriptSegments.startMs,
        endMs: t.transcriptSegments.endMs,
        isInterim: t.transcriptSegments.isInterim,
      })
      .from(t.transcriptSegments)
      .where(
        and(
          eq(t.transcriptSegments.recordingId, rec.id),
          streamed
            ? or(eq(t.transcriptSegments.isInterim, false), isNotNull(t.transcriptSegments.coveredFromMs))
            : eq(t.transcriptSegments.isInterim, false),
          ne(t.transcriptSegments.text, ''),
        ),
      )
      .orderBy(asc(t.transcriptSegments.sequenceNumber));
    const everyone = currentRows(stored);
    // People nearby stay in the original text only.
    const segments = everyone.filter((s) => s.label !== NEARBY);
    const left = everyone.length - segments.length;
    if (!segments.length) {
      throw new AppError(
        422,
        'NO_SPEECH',
        'No speech was recognised in the recording. You can type the transcript or record again.',
      );
    }
    const current = (await latestTranscript(tx, session.id))!;
    // What was said stays the original; the text in English letters is what the operator reviews.
    const joined = (parts: { startMs: number; endMs: number; text: string }[]) =>
      streamed ? joinTurns(parts) : parts.map((s) => s.text).join('\n');
    const said = joined(everyone);
    // Numbers again over the whole text: a phone number read out with pauses spans several turns.
    const inLatin = (rows: typeof stored) =>
      writeNumbers(
        joined(rows.map((s) => ({ ...s, text: s.textLatin ?? display(ctx.config.LATIN_SCRIPT, s.text) }))),
      );
    const numbers = again.length
      ? settleNumbers(inLatin(segments), inLatin(stored.filter((s) => s.coveredFromMs !== null)))
      : { text: inLatin(segments), open: false };
    const latin = numbers.text;
    const join = (base: string, added: string) => (base.trim() ? `${base.trimEnd()}\n${added}` : added);
    // Text the operator corrected while recording is kept; they can switch to the final text.
    const reviewedText = current.liveEdited ? current.reviewedText : join(current.reviewedText, latin);
    await tx
      .update(t.transcripts)
      .set({
        originalText: join(current.originalText, said),
        latinText: join(current.latinText || current.originalText, latin),
        reviewedText,
        draftSections: suggestSections(reviewedText),
        revision: current.revision + 1,
      })
      .where(eq(t.transcripts.id, current.id));
    await tx.update(t.recordings).set({ uploadStatus: 'TRANSCRIBED' }).where(eq(t.recordings.id, rec.id));
    // Keeps a warning about lost audio parts visible during review.
    const notes = [session.safeErrorMessage];
    if (unfilled)
      notes.push('Live text was interrupted, so some passages may be missing. The audio is saved.');
    if (unwritten)
      notes.push(
        'Some passages could not be written carefully in English letters and are shown as typed by machine.',
      );
    if (
      numbers.open ||
      segments.some((s) => s.textLatin !== null && missingDigits(s.text, s.textLatin).length)
    ) {
      notes.push('Please check the numbers: speech recognition may have misheard some of them.');
    }
    if (again.length && mobilesIn(reviewedText).some((x) => heardDifferently(x, stored))) {
      notes.push(HEARD_DIFFERENTLY);
    }
    if (left && !current.liveEdited) {
      notes.push('Talk of people nearby was left out. It is still in the original text.');
    }
    const maybe = segments.filter((s) => s.label === MAYBE_NEARBY).map((s) => s.textLatin ?? s.text);
    if (maybe.length) {
      const shown = maybe.map((x) => `“${x.length > 90 ? `${x.slice(0, 87).trimEnd()}…` : x}”`);
      notes.push(`This may be from people nearby, please check: ${shown.slice(0, 3).join(', ')}.`);
    }
    const filled = (s: (typeof segments)[number]) => !s.isInterim && s.sequenceNumber < FRESH_FROM;
    if (streamed && current.liveEdited && segments.some(filled)) {
      notes.push(
        'Live text was interrupted. The missing passages are in the final transcription, but not in your corrected text.',
      );
    }
    await setStatus(tx, session, 'REVIEW_READY', {
      safeErrorMessage: notes.filter(Boolean).join(' ') || null,
    });
  });
  // Unless the organization reviews first, the websites are started now. It never fails this job:
  // whatever stops it leaves the meeting in review with the reason.
  try {
    await autoSubmit(ctx, job.tenantId, job.meetingSessionId, job.createdByUserId);
  } catch (err) {
    ctx.log.error({ err: err instanceof Error ? err.name : 'unknown' }, 'automatic submission failed');
  }
  return { status: 'COMPLETED', retry: false };
}

/** What the second transcription accounts for. */
function freshStretches(run: JobRun, recordingId: string): Promise<{ fromMs: number; toMs: number }[]> {
  const s = t.transcriptSegments;
  return inTenant(run, (tx) =>
    tx
      .select({ fromMs: s.startMs, toMs: s.endMs })
      .from(s)
      .where(and(eq(s.recordingId, recordingId), gte(s.sequenceNumber, FRESH_FROM))),
  );
}

/** Sends the recording, or just its gaps, to the batch provider and stores each piece. */
async function transcribeAudio(
  run: JobRun,
  rec: typeof t.recordings.$inferSelect,
  transcript: typeof t.transcripts.$inferSelect,
  donePieces: Set<number>,
  gaps: Span[] | undefined,
): Promise<void> {
  const { ctx, job } = run;
  const stt = ctx.providers.stt;
  if (!stt) {
    throw new ProviderError(
      'config',
      'Speech-to-text is not set up on the server. Your audio is saved.',
      'STT provider missing',
    );
  }
  const name = `${stt.name}/${stt.model}`;
  const transcribe = async (index: number, load: () => Promise<AudioPiece>) => {
    if (donePieces.has(index)) return;
    const piece = await load();
    const result = await metered(
      ctx,
      stt,
      { tenantId: job.tenantId, operation: 'transcribe_final', jobId: job.id },
      () =>
        withRetry(() =>
          stt.transcribe({ data: piece.data, mimeType: 'audio/flac', filename: `part-${index}.flac` }),
        ),
      () => ({ audioSeconds: (piece.endMs - piece.startMs) / 1000 }),
    );
    const parts = result.parts.length
      ? result.parts.map((p) => ({
          ...p,
          startMs: p.startMs + piece.startMs,
          endMs: p.endMs + piece.startMs,
        }))
      : [
          {
            startMs: piece.startMs,
            endMs: piece.endMs,
            text: result.text,
            speaker: null,
            confidence: null,
          },
        ];
    const output = JSON.stringify([{ recordingId: rec.id, piece: index, raw: result.raw }]);
    // Text and progress are saved together, so a restart never repeats or loses a piece.
    await inTenant(run, async (tx) => {
      await tx
        .insert(t.transcriptSegments)
        .values(
          parts.map((p, i) => ({
            tenantId: job.tenantId,
            transcriptId: transcript.id,
            recordingId: rec.id,
            sequenceNumber: index * PER_PIECE + i,
            startMs: p.startMs,
            endMs: p.endMs,
            text: p.text,
            speakerLabel: p.speaker,
            confidence: p.confidence,
            isInterim: false,
          })),
        )
        .onConflictDoNothing();
      await tx
        .update(t.transcripts)
        .set({
          provider: [...new Set([...(gaps ? (transcript.provider ?? '').split(', ') : []), name])]
            .filter(Boolean)
            .join(', '),
          ...(result.language && { language: result.language }),
          providerOutput: sql`${t.transcripts.providerOutput} || ${output}::jsonb`,
        })
        .where(eq(t.transcripts.id, transcript.id));
    });
  };
  const audio = await ctx.storage.get(rec.storageKey!);
  await ctx.audio.forEachPiece(audio, stt.maxSecondsPerRequest, transcribe, gaps);
}

/**
 * Writes every passage of the recording that is not yet in English letters: the batch text, and
 * live turns that could not be written. Returns how many stay as they were said.
 */
async function writeSegments(run: JobRun, recordingId: string, again: boolean): Promise<number> {
  const { ctx, job } = run;
  const writer = ctx.providers.latin;
  if (!writer) return 0;
  const s = t.transcriptSegments;
  const stored = await inTenant(run, (tx) =>
    tx
      .select({
        id: s.id,
        text: s.text,
        textLatin: s.textLatin,
        recordingId: s.recordingId,
        sequenceNumber: s.sequenceNumber,
        coveredFromMs: s.coveredFromMs,
        startMs: s.startMs,
        endMs: s.endMs,
        label: s.speakerLabel,
      })
      .from(s)
      .where(and(eq(s.recordingId, recordingId), ne(s.text, '')))
      .orderBy(asc(s.startMs)),
  );
  // Only what is shown: not what people nearby said, nor live text that was replaced.
  const rows = currentRows(stored).filter((x) => x.label !== NEARBY);
  const open = [...rows.entries()].filter(([, row]) => row.textLatin === null);
  if (open.length) await setJobStage(run, 'CONVERTING_SCRIPT');
  let failed = 0;
  // After a second transcription the whole meeting is written at once: several passages at a time.
  await mapLimit(open, again ? 4 : 1, async ([i, row]) => {
    const context = rows.slice(Math.max(0, i - 2), i).map((x) => x.textLatin ?? x.text);
    let latin: string;
    try {
      latin = (
        await metered(
          ctx,
          writer,
          { tenantId: job.tenantId, operation: 'latin_final', jobId: job.id },
          () => withRetry(() => toLatin(writer, row.text, context)),
          (r) => ({ usage: r.usage }),
        )
      ).text;
    } catch {
      // Shown in the instant transliteration; a later run of the job tries again.
      failed++;
      return;
    }
    // Claude gave up: the instant transliteration was stored, and the review says so.
    if (isMachineTyped(row.text, latin)) failed++;
    row.textLatin = latin;
    await inTenant(run, (tx) => tx.update(s).set({ textLatin: latin }).where(eq(s.id, row.id)));
  });
  return failed;
}

/**
 * A meeting from typed text: the text is the original as written. It gets the same treatment as
 * a spoken transcript: English letters, numbers as digits, owner sections, then the websites or
 * the review.
 */
async function finishTypedText(run: JobRun): Promise<Outcome> {
  const { ctx, job } = run;
  const transcript = await inTenant(run, async (tx) => (await latestTranscript(tx, job.meetingSessionId))!);
  const said = transcript.originalText;
  const writer = ctx.providers.latin;
  // One paragraph at a time, each with the two before it as context, like turns of a recording.
  const paragraphs = said
    .split(/\n+/u)
    .map((p) => p.trim())
    .filter(Boolean);
  const written: string[] = [];
  let unconverted = 0;
  let announced = false;
  for (const [i, paragraph] of paragraphs.entries()) {
    if (!writer || !ctx.config.LATIN_SCRIPT || !needsLatin(paragraph)) {
      written.push(display(ctx.config.LATIN_SCRIPT, paragraph));
      continue;
    }
    if (!announced) {
      await setJobStage(run, 'CONVERTING_SCRIPT');
      announced = true;
    }
    const context = paragraphs.slice(Math.max(0, i - 2), i);
    try {
      const result = await metered(
        ctx,
        writer,
        { tenantId: job.tenantId, operation: 'latin_final', jobId: job.id },
        () => withRetry(() => toLatin(writer, paragraph, context)),
        (r) => ({ usage: r.usage }),
      );
      if (isMachineTyped(paragraph, result.text)) unconverted++;
      written.push(result.text);
    } catch {
      unconverted++;
      written.push(display(true, paragraph));
    }
  }
  const latin = writeNumbers(written.join('\n'));

  await inTenant(run, async (tx) => {
    const session = await getSession(tx, { tenantId: job.tenantId }, job.meetingSessionId, true);
    await tx
      .update(t.transcripts)
      .set({
        latinText: latin,
        reviewedText: latin,
        draftSections: suggestSections(latin),
        revision: transcript.revision + 1,
      })
      .where(eq(t.transcripts.id, transcript.id));
    await setStatus(tx, session, 'REVIEW_READY', {
      safeErrorMessage: unconverted
        ? 'Some passages could not be written carefully in English letters and are shown as typed by machine.'
        : null,
    });
  });
  try {
    await autoSubmit(ctx, job.tenantId, job.meetingSessionId, job.createdByUserId, {
      unconverted: unconverted > 0,
    });
  } catch (err) {
    ctx.log.error({ err: err instanceof Error ? err.name : 'unknown' }, 'automatic submission failed');
  }
  return { status: 'COMPLETED', retry: false };
}
