import type { LiveTurn } from '@kenyx/shared';
import { and, eq, isNotNull, max, sql } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { conflict, notFound } from '../errors.ts';
import { display } from '../providers/typed.ts';
import { getSession, latestTranscript } from '../services/sessions.ts';

// What live transcription reads and writes. Every call runs inside the tenant of the operator.

export interface LiveTarget {
  actor: Actor;
  sessionId: string;
  recordingId: string;
}

/** The recording, if this person may see the meeting and audio is still being accepted. */
async function openRecording(tx: Tx, { actor, sessionId, recordingId }: LiveTarget) {
  await getSession(tx, actor, sessionId);
  // Locked, so that a turn is either stored before the recording is closed or not at all.
  const [rec] = await tx
    .select({ status: t.recordings.uploadStatus })
    .from(t.recordings)
    .where(and(eq(t.recordings.id, recordingId), eq(t.recordings.meetingSessionId, sessionId)))
    .for('update');
  if (!rec) throw notFound('Recording');
  if (rec.status !== 'UPLOADING') {
    throw conflict('RECORDING_CLOSED', 'This recording is already finished.');
  }
  const transcript = await latestTranscript(tx, sessionId);
  if (transcript?.status !== 'DRAFT') {
    throw conflict('TRANSCRIPT_LOCKED', 'This transcript can no longer change.');
  }
  return transcript;
}

/** Fails unless the meeting belongs to this person and is being recorded right now. */
export async function checkLiveTarget(ctx: AppContext, target: LiveTarget): Promise<void> {
  await ctx.db.tenant(target.actor.tenantId, async (tx) => {
    await openRecording(tx, target);
    const session = await getSession(tx, target.actor, target.sessionId);
    if (session.status !== 'RECORDING') {
      throw conflict('INVALID_STATE', 'This meeting is not being recorded.');
    }
  });
}

/** Finished turns of the recording, for a browser that comes back. */
export async function loadTurns(
  ctx: AppContext,
  target: LiveTarget,
): Promise<{ transcriptId: string; nextSeq: number; turns: LiveTurn[] }> {
  return ctx.db.tenant(target.actor.tenantId, async (tx) => {
    const transcript = await openRecording(tx, target);
    const s = t.transcriptSegments;
    const mine = and(eq(s.recordingId, target.recordingId), eq(s.isInterim, true));
    const [last] = await tx
      .select({ seq: max(s.sequenceNumber) })
      .from(s)
      .where(mine);
    const rows = await tx
      .select({
        turn: s.sequenceNumber,
        startMs: s.startMs,
        endMs: s.endMs,
        text: s.text,
        latin: s.textLatin,
      })
      .from(s)
      .where(and(mine, isNotNull(s.coveredFromMs)))
      .orderBy(s.startMs);
    // The browser gets English letters only: Claude's version, or else the instant one.
    const turns = rows.map(({ latin, ...x }) => ({
      ...x,
      text: latin ?? display(ctx.config.LATIN_SCRIPT, x.text),
    }));
    return { transcriptId: transcript.id, nextSeq: (last?.seq ?? -1) + 1, turns };
  });
}

export interface StoredTurn extends LiveTurn {
  coveredFromMs: number;
  itemId: string | null;
  /** `text` is what was said; this is it in English letters, if written */
  textLatin?: string | null;
}

/** Stores a finished turn once. An empty text records that this stretch was silent. */
export async function storeTurn(
  ctx: AppContext,
  target: LiveTarget,
  transcriptId: string,
  provider: string,
  turn: StoredTurn,
): Promise<void> {
  await ctx.db.tenant(target.actor.tenantId, async (tx) => {
    await openRecording(tx, target);
    await tx
      .insert(t.transcriptSegments)
      .values({
        tenantId: target.actor.tenantId,
        transcriptId,
        recordingId: target.recordingId,
        sequenceNumber: turn.turn,
        coveredFromMs: turn.coveredFromMs,
        startMs: turn.startMs,
        endMs: turn.endMs,
        text: turn.text,
        providerItemId: turn.itemId,
        textLatin: turn.textLatin ?? null,
        isInterim: true,
      })
      .onConflictDoNothing();
    await tx
      .update(t.transcripts)
      .set({ provider })
      .where(
        and(eq(t.transcripts.id, transcriptId), sql`${t.transcripts.provider} is distinct from ${provider}`),
      );
  });
}
