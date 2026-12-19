import { createHash } from 'node:crypto';
import {
  asciiDigits,
  canTransition,
  joinTurns,
  normalizeSections,
  openQuestions,
  phoneLabel,
  placeOf,
  reviseBlocked,
  sourcesFor,
  suggestSections,
  type MeetingBusiness,
  type MeetingFailure,
  type MeetingsSummaryDto,
  type OwnerSection,
  type Role,
  type SessionDto,
  type SessionStatus,
  type SessionSummary,
  type TranscriptDto,
} from '@kenyx/shared';
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { audit, metered, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, badRequest, conflict, notFound } from '../errors.ts';
import { explainFailure } from '../failures.ts';
import { correctedTranscript } from '../pipeline/corrections.ts';
import { isMachineTyped } from '../providers/latin.ts';
import { writeNumbers } from '../providers/numbers.ts';
import { display } from '../providers/typed.ts';
import { tenantSettings } from './settings.ts';
import { withRetry } from '../retry.ts';

const DAY = 86_400_000;
export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
type Session = typeof t.meetingSessions.$inferSelect;
type Transcript = typeof t.transcripts.$inferSelect;

/** A signed-in person, or a background job acting for its tenant. */
export type Scope = { tenantId: string; userId?: string; role?: Role };

/** Operators work with their own meetings; reviewers and administrators see the whole organization. */
export const visibleTo = (scope: Scope) =>
  and(
    eq(t.meetingSessions.tenantId, scope.tenantId),
    scope.role === 'OPERATOR' ? eq(t.meetingSessions.createdByUserId, scope.userId!) : undefined,
  );

/** Loads a meeting the caller may see, locking it when the caller is about to change it. */
export async function getSession(tx: Tx, scope: Scope, id: string, lock = false): Promise<Session> {
  const query = tx
    .select()
    .from(t.meetingSessions)
    .where(and(eq(t.meetingSessions.id, id), visibleTo(scope)));
  const [session] = await (lock ? query.for('update') : query);
  if (!session) throw notFound('Meeting');
  return session;
}

/** Moves a meeting to a new state, or fails if the state machine does not allow it. */
export async function setStatus(
  tx: Tx,
  session: { id: string; tenantId: string },
  to: SessionStatus,
  extra: Partial<typeof t.meetingSessions.$inferInsert> = {},
): Promise<void> {
  const updated = await tx
    .update(t.meetingSessions)
    .set({ safeErrorMessage: null, autoSubmitBlocked: null, ...extra, status: to })
    .where(
      and(
        eq(t.meetingSessions.id, session.id),
        eq(t.meetingSessions.tenantId, session.tenantId),
        inArray(t.meetingSessions.status, sourcesFor(to)),
      ),
    )
    .returning({ id: t.meetingSessions.id });
  if (!updated.length) {
    throw conflict(
      'INVALID_STATE',
      'This step is not possible right now because the meeting has moved on. Reload the page to see where it stands.',
    );
  }
}

/** Whether a job of this meeting, of any kind, is still queued or running. */
export async function hasRunningJob(tx: Tx, sessionId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: t.processingJobs.id })
    .from(t.processingJobs)
    .where(
      and(
        eq(t.processingJobs.meetingSessionId, sessionId),
        inArray(t.processingJobs.status, ['QUEUED', 'RUNNING']),
      ),
    )
    .limit(1);
  return !!row;
}

export async function latestTranscript(tx: Tx, sessionId: string): Promise<Transcript | undefined> {
  const [row] = await tx
    .select()
    .from(t.transcripts)
    .where(eq(t.transcripts.meetingSessionId, sessionId))
    .orderBy(desc(t.transcripts.version))
    .limit(1);
  return row;
}

async function draftTranscript(tx: Tx, sessionId: string): Promise<Transcript> {
  const transcript = await latestTranscript(tx, sessionId);
  if (!transcript) throw notFound('Transcript');
  if (transcript.status !== 'DRAFT') {
    throw conflict('TRANSCRIPT_LOCKED', 'This transcript was already submitted and can no longer change.');
  }
  return transcript;
}

// ---------- Meetings ----------

export async function createSession(
  ctx: AppContext,
  actor: Actor,
  input: { title?: string },
): Promise<string> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx
      .insert(t.meetingSessions)
      .values({
        tenantId: actor.tenantId,
        createdByUserId: actor.userId,
        title: input.title || `Meeting ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      })
      .returning({ id: t.meetingSessions.id });
    await audit(tx, actor.tenantId, actor.userId, 'meeting.created', 'meeting', row!.id);
    return row!.id;
  });
}

export const TYPED_TEXT = { min: 20, max: 20_000 } as const;

/**
 * A meeting from text typed about the business instead of a recording. The text becomes the
 * transcript, and a TRANSCRIPTION job without a recording finishes it like a spoken one: English
 * letters, owner sections, then the websites or the review. `key` makes a repeated request
 * return the same meeting.
 */
export async function createTypedSession(
  ctx: AppContext,
  actor: Actor,
  input: { text: string; title?: string },
  key?: string,
): Promise<string> {
  const text = input.text.trim();
  if (text.length < TYPED_TEXT.min) {
    throw badRequest(
      `Please write at least ${TYPED_TEXT.min} characters about the business.`,
      'TEXT_TOO_SHORT',
    );
  }
  if (text.length > TYPED_TEXT.max) {
    throw badRequest(
      `Please keep it under ${TYPED_TEXT.max.toLocaleString('en')} characters.`,
      'TEXT_TOO_LONG',
    );
  }
  const find = () =>
    ctx.db.tenant(actor.tenantId, async (tx) => {
      const [row] = await tx
        .select({ id: t.meetingSessions.id })
        .from(t.meetingSessions)
        .where(and(eq(t.meetingSessions.tenantId, actor.tenantId), eq(t.meetingSessions.creationKey, key!)));
      return row?.id;
    });
  if (key) {
    const existing = await find();
    if (existing) return existing;
  }
  try {
    return await ctx.db.tenant(actor.tenantId, async (tx) => {
      const [row] = await tx
        .insert(t.meetingSessions)
        .values({
          tenantId: actor.tenantId,
          createdByUserId: actor.userId,
          title: input.title?.trim() || `Typed ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
          // No recording: straight to finishing the transcript.
          status: 'TRANSCRIPTION_FINALIZATION',
          transcriptVersion: 1,
          creationKey: key ?? null,
        })
        .returning({ id: t.meetingSessions.id });
      const id = row!.id;
      await tx.insert(t.transcripts).values({
        tenantId: actor.tenantId,
        meetingSessionId: id,
        version: 1,
        originalText: text,
        provider: 'typed',
      });
      await tx.insert(t.processingJobs).values({
        tenantId: actor.tenantId,
        kind: 'TRANSCRIPTION',
        meetingSessionId: id,
        idempotencyKey: `typed:${id}`,
        createdByUserId: actor.userId,
      });
      await audit(tx, actor.tenantId, actor.userId, 'meeting.typed_created', 'meeting', id, {
        characters: text.length,
      });
      return id;
    });
  } catch (err) {
    // Two requests with one key at the same moment: the other one created it.
    const existing = key ? await find() : undefined;
    if (existing) return existing;
    throw err;
  }
}

const summaryColumns = {
  id: t.meetingSessions.id,
  title: t.meetingSessions.title,
  status: t.meetingSessions.status,
  createdAt: t.meetingSessions.createdAt,
  createdBy: t.users.name,
  safeErrorMessage: t.meetingSessions.safeErrorMessage,
};

export async function listSessions(
  ctx: AppContext,
  actor: Actor,
  search?: string,
): Promise<SessionSummary[]> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const term = search?.trim() && `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
    // A number is found by its digits however it was written: "98250 12345", "+91-98250-12345".
    const digits = asciiDigits(search ?? '').replace(/\D/g, '');
    const number = digits.length >= 3 ? `%${digits}%` : null;
    const rows = await tx
      .select(summaryColumns)
      .from(t.meetingSessions)
      .innerJoin(t.users, eq(t.users.id, t.meetingSessions.createdByUserId))
      .where(
        and(
          visibleTo(actor),
          // The title, or the name or place of a business heard in the meeting, its owner's name or
          // mobile number
          term
            ? or(
                ilike(t.meetingSessions.title, term),
                sql`exists (select 1 from ${t.businesses} b
                  join ${t.businessOwners} o on o.id = b.business_owner_id
                  where b.meeting_session_id = ${t.meetingSessions.id}
                  and b.status = 'ACTIVE' and (b.name ilike ${term} or b.area ilike ${term}
                  or (b.structured_data->>'locations') ilike ${term} or o.full_name ilike ${term}
                  ${
                    number
                      ? sql`or regexp_replace(o.contact_number_normalized, '[^0-9]', '', 'g') like ${number}
                          or regexp_replace(o.contact_number_original, '[^0-9]', '', 'g') like ${number}`
                      : sql``
                  }))`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(t.meetingSessions.createdAt))
      .limit(100);
    const ids = rows.map((r) => r.id);
    const counts = await ownerCounts(tx, ids);
    const heard = await businessesHeard(tx, ids);
    const failures = await failuresOf(tx, rows);
    const audio = await storedAudio(tx, ids);
    return rows.map(({ safeErrorMessage: _message, ...r }) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      ownerCount: counts.get(r.id) ?? 0,
      businesses: heard.get(r.id) ?? [],
      failure: failures.get(r.id) ?? null,
      audio: audio.get(r.id) ?? [],
    }));
  });
}

/**
 * The recordings of each meeting whose audio is still stored, read from the recordings themselves,
 * so meetings made before the list could play audio have it too: a recording has audio once its
 * upload was completed (its storage key is set) until retention removes it (the key is cleared) or
 * its retention date has passed. None for a typed meeting.
 */
async function storedAudio(
  tx: Tx,
  ids: string[],
): Promise<Map<string, { id: string; durationSeconds: number | null }[]>> {
  const found = new Map<string, { id: string; durationSeconds: number | null }[]>();
  if (!ids.length) return found;
  const r = t.recordings;
  const rows = await tx
    .select({ sessionId: r.meetingSessionId, id: r.id, durationSeconds: r.durationSeconds })
    .from(r)
    .where(
      and(
        inArray(r.meetingSessionId, ids),
        isNotNull(r.storageKey),
        // Past its retention date the audio is as good as gone, even before the sweep removes it.
        sql`(${r.retentionExpiresAt} is null or ${r.retentionExpiresAt} > now())`,
      ),
    )
    .orderBy(asc(r.createdAt));
  for (const { sessionId, ...rec } of rows) found.set(sessionId, [...(found.get(sessionId) ?? []), rec]);
  return found;
}

/** How many meetings are in each state, and the names and websites waiting for a person. */
export async function meetingsSummary(ctx: AppContext, actor: Actor): Promise<MeetingsSummaryDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const m = t.meetingSessions;
    const b = t.businesses;
    const o = t.businessOwners;
    const states = await tx
      .select({ status: m.status, n: count() })
      .from(m)
      .where(visibleTo(actor))
      .groupBy(m.status);
    const names = await tx
      .select({
        businessId: b.id,
        sessionId: b.meetingSessionId,
        businessName: b.name,
        ownerName: o.fullName,
        ...rowFacts,
      })
      .from(b)
      .innerJoin(o, eq(o.id, b.businessOwnerId))
      .innerJoin(m, eq(m.id, b.meetingSessionId))
      .where(
        and(
          visibleTo(actor),
          eq(b.status, 'ACTIVE'),
          sql`exists (select 1 from jsonb_array_elements(${b.flags}) f where f->>'code' = 'NAME_NOT_CONFIRMED')`,
        ),
      )
      .orderBy(desc(b.createdAt))
      .limit(100);
    const websites = await tx
      .select({
        websiteId: t.websites.id,
        businessId: b.id,
        sessionId: b.meetingSessionId,
        status: t.websites.status,
        businessName: b.name,
        ownerName: o.fullName,
        ...rowFacts,
      })
      .from(t.websites)
      .innerJoin(b, eq(b.id, t.websites.businessId))
      .innerJoin(o, eq(o.id, b.businessOwnerId))
      .innerJoin(m, eq(m.id, b.meetingSessionId))
      .where(
        and(
          visibleTo(actor),
          eq(b.status, 'ACTIVE'),
          inArray(t.websites.status, ['AWAITING_REVIEW', 'CHANGES_REQUESTED']),
        ),
      )
      .orderBy(desc(t.websites.updatedAt))
      .limit(100);
    return {
      counts: Object.fromEntries(states.map((r) => [r.status, r.n])),
      names: names.map(withFacts),
      websites: websites.map(withFacts),
    };
  });
}

/** What the Overview rows show of a business beside its name: owner's mobile, place, meeting, checks. */
const rowFacts = {
  normalized: t.businessOwners.contactNumberNormalized,
  heard: t.businessOwners.contactNumberOriginal,
  area: t.businesses.area,
  locations: sql<unknown>`${t.businesses.structuredData}->'locations'`,
  meetingTitle: t.meetingSessions.title,
  meetingAt: t.meetingSessions.createdAt,
  flags: t.businesses.flags,
  reviewRequired: t.businesses.reviewRequired,
};

function withFacts<
  T extends {
    normalized: string | null;
    heard: string | null;
    area: string | null;
    locations: unknown;
    meetingTitle: string;
    meetingAt: Date;
    flags: unknown;
    reviewRequired: boolean;
  },
>(r: T) {
  const { normalized, heard, area, locations, meetingTitle, meetingAt, flags, reviewRequired, ...rest } = r;
  const list = Array.isArray(flags) ? (flags as { code?: string }[]) : [];
  const number = normalized?.trim() || null;
  return {
    ...rest,
    mobile: number ? phoneLabel(number) : heard?.trim() || null,
    area: area ?? placeOf(Array.isArray(locations) ? locations : []),
    meetingTitle,
    meetingAt: meetingAt.toISOString(),
    flagCount: reviewRequired ? Math.max(1, list.length) : 0,
    nameUnconfirmed: list.some((f) => f?.code === 'NAME_NOT_CONFIRMED'),
  };
}

/**
 * The businesses of each meeting with their owners, names, places and mobile numbers, in the order
 * the owners spoke. Only the meeting's current (active) businesses: those a corrected transcript
 * replaced are archived and left out, as in the owner count. Rows of earlier versions are read as
 * they are: a place from the stored locations when `area` is empty, a suggested name when the name
 * itself is empty, and an owner with neither is still listed by owner name and number.
 */
async function businessesHeard(tx: Tx, ids: string[]): Promise<Map<string, MeetingBusiness[]>> {
  const found = new Map<string, MeetingBusiness[]>();
  if (!ids.length) return found;
  const b = t.businesses;
  const o = t.businessOwners;
  const rows = await tx
    .select({
      sessionId: b.meetingSessionId,
      name: b.name,
      suggestions: b.nameSuggestions,
      area: b.area,
      locations: sql<unknown>`${b.structuredData}->'locations'`,
      flags: b.flags,
      owner: o.fullName,
      original: o.contactNumberOriginal,
      normalized: o.contactNumberNormalized,
      made: t.websites.contentVersion,
    })
    .from(b)
    .innerJoin(o, eq(o.id, b.businessOwnerId))
    .innerJoin(t.ownerSections, eq(t.ownerSections.id, o.ownerSectionId))
    .leftJoin(t.websites, eq(t.websites.businessId, b.id))
    .where(and(inArray(b.meetingSessionId, ids), eq(b.status, 'ACTIVE')))
    .orderBy(asc(t.ownerSections.sequenceNumber), asc(b.createdAt));
  for (const r of rows) {
    const flags = Array.isArray(r.flags) ? r.flags : [];
    const said = r.name?.trim() || null;
    const suggested = said
      ? null
      : ((Array.isArray(r.suggestions) ? r.suggestions : []).find((n) => n?.name?.trim())?.name.trim() ??
        null);
    const name = said ?? suggested;
    const owner = r.owner?.trim() || null;
    const normalized = r.normalized?.trim() || null;
    const heard = r.original?.trim() || null;
    const held = !r.made && openQuestions(flags).some((q) => q.hold);
    if (!name && !owner && !normalized && !heard && !held) continue;
    const list = found.get(r.sessionId) ?? [];
    list.push({
      name,
      area: r.area ?? placeOf(Array.isArray(r.locations) ? r.locations : []),
      provisional: !!suggested || flags.some((f) => f?.code === 'NAME_NOT_CONFIRMED'),
      owner,
      mobile: normalized ? phoneLabel(normalized) : heard,
      // Incomplete as heard, or flagged as possibly misheard (the flags the share panel reads)
      mobileUnsure:
        !!(normalized || heard) &&
        (!normalized ||
          flags.some(
            (f) =>
              f?.code === 'CHECK_CONTACT' ||
              (f?.code === 'CHECK_HEARD_NUMBER' && f.field === 'contact_number'),
          )),
      ...(held && { held }),
    });
    found.set(r.sessionId, list);
  }
  return found;
}

/** States in which a meeting carries a reason why it (partly) failed. */
const FAILED_STATES: readonly SessionStatus[] = [
  'RECORDING_FAILED',
  'AUDIO_UPLOAD_FAILED',
  'TRANSCRIPTION_FAILED',
  'PROCESSING_FAILED',
  'PARTIALLY_COMPLETED',
];

/**
 * Why each failed meeting failed, from what its latest transcription or website job stored. Only
 * mapped, plain-English reasons leave this function; technical errors are matched, never returned.
 */
async function failuresOf(
  tx: Tx,
  sessions: { id: string; status: SessionStatus; safeErrorMessage: string | null }[],
): Promise<Map<string, MeetingFailure>> {
  const failed = sessions.filter((s) => FAILED_STATES.includes(s.status));
  const result = new Map<string, MeetingFailure>();
  if (!failed.length) return result;
  const j = t.processingJobs;
  const jobs = await tx
    .select({
      id: j.id,
      sessionId: j.meetingSessionId,
      kind: j.kind,
      code: j.errorCode,
      safe: j.safeErrorMessage,
      technical: j.technicalError,
    })
    .from(j)
    .where(
      and(
        inArray(
          j.meetingSessionId,
          failed.map((s) => s.id),
        ),
        inArray(j.kind, ['TRANSCRIPTION', 'MEETING']),
      ),
    )
    .orderBy(desc(j.createdAt));
  const latest = (sessionId: string, kind: string) =>
    jobs.find((x) => x.sessionId === sessionId && x.kind === kind);
  const meetingJobs = failed.flatMap((s) => latest(s.id, 'MEETING')?.id ?? []);
  const items = meetingJobs.length
    ? await tx
        .select({
          jobId: t.processingJobItems.jobId,
          status: t.processingJobItems.status,
          code: t.processingJobItems.errorCode,
          safe: t.processingJobItems.safeErrorMessage,
        })
        .from(t.processingJobItems)
        .where(inArray(t.processingJobItems.jobId, meetingJobs))
        .orderBy(asc(t.processingJobItems.sequenceNumber))
    : [];
  for (const s of failed) {
    const failure = failureOf(s, latest(s.id, 'TRANSCRIPTION'), latest(s.id, 'MEETING'), items);
    if (failure) result.set(s.id, failure);
  }
  return result;
}

type JobCause = { id: string; code: string | null; safe: string | null; technical: string | null };

function failureOf(
  s: { status: SessionStatus; safeErrorMessage: string | null },
  transcription: JobCause | undefined,
  meeting: JobCause | undefined,
  allItems: { jobId: string; status: string; code: string | null; safe: string | null }[],
): MeetingFailure | null {
  switch (s.status) {
    case 'RECORDING_FAILED':
    case 'AUDIO_UPLOAD_FAILED': {
      const f = explainFailure({ safe: s.safeErrorMessage });
      if (s.safeErrorMessage) return f;
      return {
        reason: s.status === 'RECORDING_FAILED' ? 'The recording failed.' : 'The audio could not be saved.',
        action: 'Record the meeting again, or type what was said.',
      };
    }
    case 'TRANSCRIPTION_FAILED':
      return explainFailure({
        code: transcription?.code,
        safe: transcription?.safe ?? s.safeErrorMessage,
        technical: transcription?.technical,
        kind: 'TRANSCRIPTION',
      });
    case 'PROCESSING_FAILED':
    case 'PARTIALLY_COMPLETED': {
      const items = meeting ? allItems.filter((i) => i.jobId === meeting.id) : [];
      const failedItems = items.filter((i) => i.status === 'FAILED');
      if (failedItems.length) {
        const first = failedItems[0]!;
        const f = explainFailure({ code: first.code, safe: first.safe, kind: 'MEETING' });
        if (failedItems.length === items.length) return f;
        const owners = `${failedItems.length} of ${items.length} owners could not be completed.`;
        return { reason: `${owners} ${f.reason}`, action: f.action };
      }
      if (s.status === 'PARTIALLY_COMPLETED' && !meeting?.technical) return null;
      return explainFailure({
        code: meeting?.code,
        safe: meeting?.safe ?? s.safeErrorMessage,
        technical: meeting?.technical,
        kind: 'MEETING',
      });
    }
    default:
      return null;
  }
}

async function ownerCounts(tx: Tx, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx
    .select({ id: t.businesses.meetingSessionId, n: count() })
    .from(t.businesses)
    .where(and(inArray(t.businesses.meetingSessionId, ids), eq(t.businesses.status, 'ACTIVE')))
    .groupBy(t.businesses.meetingSessionId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function sessionDetail(ctx: AppContext, actor: Actor, id: string): Promise<SessionDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const s = await getSession(tx, actor, id);
    const [creator] = await tx
      .select({ name: t.users.name })
      .from(t.users)
      .where(eq(t.users.id, s.createdByUserId));
    const recordings = await tx
      .select({
        r: t.recordings,
        parts: sql<number>`(select count(*)::int from recording_chunks c where c.recording_id = "recordings"."id")`,
      })
      .from(t.recordings)
      .where(eq(t.recordings.meetingSessionId, id))
      .orderBy(asc(t.recordings.createdAt));
    const transcript = await latestTranscript(tx, id);
    const [job] = await tx
      .select({ id: t.processingJobs.id })
      .from(t.processingJobs)
      .where(and(eq(t.processingJobs.meetingSessionId, id), eq(t.processingJobs.kind, 'MEETING')))
      .orderBy(desc(t.processingJobs.createdAt))
      .limit(1);
    const [transcribing] = await tx
      .select({ stage: t.processingJobs.currentStage })
      .from(t.processingJobs)
      .where(
        and(
          eq(t.processingJobs.meetingSessionId, id),
          eq(t.processingJobs.kind, 'TRANSCRIPTION'),
          inArray(t.processingJobs.status, ['QUEUED', 'RUNNING']),
        ),
      )
      .orderBy(desc(t.processingJobs.createdAt))
      .limit(1);
    return {
      id: s.id,
      title: s.title,
      status: s.status,
      createdAt: s.createdAt.toISOString(),
      createdBy: creator?.name ?? '',
      ownerCount: (await ownerCounts(tx, [id])).get(id) ?? 0,
      consentConfirmed: !!s.consentConfirmedAt,
      submittedAt: s.submittedAt?.toISOString() ?? null,
      errorMessage: s.safeErrorMessage,
      recordings: recordings.map(({ r, parts }) => ({
        id: r.id,
        status: r.uploadStatus,
        durationSeconds: r.durationSeconds,
        sizeBytes: r.sizeBytes,
        receivedParts: parts,
        audioAvailable: !!r.storageKey,
      })),
      transcript: transcript ? await transcriptDto(tx, transcript) : null,
      latestJobId: job?.id ?? null,
      jobRunning: await hasRunningJob(tx, id),
      businesses: (await businessesHeard(tx, [id])).get(id) ?? [],
      failure: (await failuresOf(tx, [s])).get(id) ?? null,
      autoSubmitBlocked: s.autoSubmitBlocked ?? null,
      transcriptionStage: transcribing ? (transcribing.stage ?? 'FINISHING_TRANSCRIPT') : null,
    };
  });
}

/** The text as it reads now: with the words that were put right after it was submitted */
async function withCorrections(tx: Tx, tr: Transcript) {
  if (tr.status !== 'SUBMITTED') return { text: tr.reviewedText, sections: tr.draftSections };
  const parts = await tx.select().from(t.ownerSections).where(eq(t.ownerSections.transcriptId, tr.id));
  return correctedTranscript(tr.reviewedText, tr.draftSections, parts);
}

async function transcriptDto(tx: Tx, tr: Transcript): Promise<TranscriptDto> {
  const segments = await tx
    .select({ s: t.transcriptSegments })
    .from(t.transcriptSegments)
    .innerJoin(t.recordings, eq(t.recordings.id, t.transcriptSegments.recordingId))
    .where(and(eq(t.transcriptSegments.transcriptId, tr.id), ne(t.transcriptSegments.text, '')))
    // Live text before the final pass where both start a recording; never left to the database.
    .orderBy(
      asc(t.recordings.createdAt),
      asc(t.transcriptSegments.sequenceNumber),
      desc(t.transcriptSegments.isInterim),
      asc(t.transcriptSegments.createdAt),
    );
  const { text, sections } = await withCorrections(tx, tr);
  return {
    version: tr.version,
    revision: tr.revision,
    originalText: tr.originalText,
    reviewedText: text,
    liveEdited: tr.liveEdited,
    language: tr.language,
    provider: tr.provider,
    submitted: tr.status !== 'DRAFT',
    sections,
    segments: segments.map(({ s }) => ({
      seq: s.sequenceNumber,
      startMs: s.startMs,
      endMs: s.endMs,
      text: s.text,
      isInterim: s.isInterim && s.coveredFromMs === null,
      speaker: s.speakerLabel,
    })),
  };
}

export async function updateSession(
  ctx: AppContext,
  actor: Actor,
  id: string,
  patch: { title: string },
): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await getSession(tx, actor, id, true);
    await tx.update(t.meetingSessions).set(patch).where(eq(t.meetingSessions.id, id));
  });
}

// ---------- Recording ----------

export async function startRecording(
  ctx: AppContext,
  actor: Actor,
  id: string,
  input: { mimeType: string; consentConfirmed: boolean },
): Promise<string> {
  if (!input.consentConfirmed) {
    throw badRequest('Confirm that everyone agreed to be recorded first.', 'CONSENT_REQUIRED');
  }
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    await setStatus(tx, session, 'RECORDING', {
      startedAt: session.startedAt ?? new Date(),
      consentConfirmedAt: new Date(),
      consentConfirmedBy: actor.userId,
    });
    await tx
      .update(t.recordings)
      .set({ uploadStatus: 'ABANDONED' })
      .where(and(eq(t.recordings.meetingSessionId, id), eq(t.recordings.uploadStatus, 'UPLOADING')));
    const transcript = await latestTranscript(tx, id);
    if (!transcript) {
      await tx.insert(t.transcripts).values({ tenantId: actor.tenantId, meetingSessionId: id, version: 1 });
      await tx.update(t.meetingSessions).set({ transcriptVersion: 1 }).where(eq(t.meetingSessions.id, id));
    } else {
      await draftTranscript(tx, id);
      await tx.update(t.transcripts).set({ liveEdited: false }).where(eq(t.transcripts.id, transcript.id));
    }
    const [rec] = await tx
      .insert(t.recordings)
      .values({ tenantId: actor.tenantId, meetingSessionId: id, mimeType: input.mimeType })
      .returning({ id: t.recordings.id });
    await audit(tx, actor.tenantId, actor.userId, 'recording.started', 'recording', rec!.id, {
      consent: true,
    });
    return rec!.id;
  });
}

async function activeRecording(tx: Tx, sessionId: string, recordingId: string) {
  const [rec] = await tx
    .select()
    .from(t.recordings)
    .where(and(eq(t.recordings.id, recordingId), eq(t.recordings.meetingSessionId, sessionId)));
  if (!rec) throw notFound('Recording');
  if (rec.uploadStatus !== 'UPLOADING') {
    throw conflict('RECORDING_CLOSED', 'This recording is already finished.');
  }
  return rec;
}

/** Stores one audio chunk. Sending the same chunk twice is harmless. */
export async function saveChunk(
  ctx: AppContext,
  actor: Actor,
  sessionId: string,
  input: { recordingId: string; sequence: number; data: Buffer; checksum?: string },
): Promise<void> {
  const { recordingId, sequence, data } = input;
  if (!data.length) throw badRequest('The audio chunk is empty.');
  const checksum = sha256(data);
  if (input.checksum && input.checksum !== checksum) {
    throw badRequest('The audio chunk was damaged during upload.', 'CHECKSUM_MISMATCH');
  }
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await getSession(tx, actor, sessionId);
    const rec = await activeRecording(tx, sessionId, recordingId);
    if (rec.sizeBytes + data.length > ctx.config.RECORDING_MAX_SIZE_MB * 1024 * 1024) {
      throw new AppError(413, 'RECORDING_TOO_LARGE', 'The recording reached the maximum size.');
    }
  });
  const storageKey = `${actor.tenantId}/recordings/${recordingId}/chunks/${String(sequence).padStart(6, '0')}`;
  await ctx.storage.put(storageKey, data, 'application/octet-stream');
  const kept = await ctx.db.tenant(actor.tenantId, async (tx) => {
    // Cancelled while this part was being stored: it must not stay behind.
    const [rec] = await tx
      .select({ status: t.recordings.uploadStatus })
      .from(t.recordings)
      .where(eq(t.recordings.id, recordingId))
      .for('update');
    if (rec?.status !== 'UPLOADING') return false;
    const added = await tx
      .insert(t.recordingChunks)
      .values({
        tenantId: actor.tenantId,
        recordingId,
        sequenceNumber: sequence,
        storageKey,
        sizeBytes: data.length,
        checksum,
      })
      .onConflictDoNothing()
      .returning({ id: t.recordingChunks.id });
    if (added.length) {
      await tx
        .update(t.recordings)
        .set({ sizeBytes: sql`${t.recordings.sizeBytes} + ${data.length}` })
        .where(eq(t.recordings.id, recordingId));
    }
    return true;
  });
  if (!kept) {
    await ctx.storage.delete(storageKey);
    throw conflict('RECORDING_CLOSED', 'This recording is no longer accepting audio.');
  }
}

/** Transcribes a short clip during recording. The result is provisional until the final pass. */
export async function liveSegment(
  ctx: AppContext,
  actor: Actor,
  sessionId: string,
  input: { recordingId: string; sequence: number; startMs: number; endMs: number; data: Buffer },
): Promise<{ text: string }> {
  const stt = ctx.providers.stt;
  if (!stt) throw new AppError(503, 'STT_NOT_CONFIGURED', 'Speech-to-text is not set up on the server.');
  const { recordingId, sequence, startMs, endMs, data } = input;
  if (data.subarray(0, 4).toString('latin1') !== 'RIFF') throw badRequest('Live clips must be WAV audio.');

  const found = await ctx.db.tenant(actor.tenantId, async (tx) => {
    await getSession(tx, actor, sessionId);
    await activeRecording(tx, sessionId, recordingId);
    const transcript = await draftTranscript(tx, sessionId);
    const [existing] = await tx
      .select({ text: t.transcriptSegments.text })
      .from(t.transcriptSegments)
      .where(
        and(
          eq(t.transcriptSegments.recordingId, recordingId),
          eq(t.transcriptSegments.isInterim, true),
          eq(t.transcriptSegments.sequenceNumber, sequence),
        ),
      );
    return { transcriptId: transcript.id, existing };
  });
  if (found.existing) return { text: display(ctx.config.LATIN_SCRIPT, found.existing.text) };

  const result = await metered(
    ctx,
    stt,
    { tenantId: actor.tenantId, operation: 'transcribe_live' },
    () => withRetry(() => stt.transcribe({ data, mimeType: 'audio/wav', filename: 'live.wav' }), 2),
    () => ({ audioSeconds: (endMs - startMs) / 1000 }),
  );
  await ctx.db.tenant(actor.tenantId, (tx) =>
    tx
      .insert(t.transcriptSegments)
      .values({
        tenantId: actor.tenantId,
        transcriptId: found.transcriptId,
        recordingId,
        sequenceNumber: sequence,
        startMs,
        endMs,
        text: result.text,
        isInterim: true,
      })
      .onConflictDoNothing(),
  );
  // Shown in the live box at once: never in Indian script.
  return { text: display(ctx.config.LATIN_SCRIPT, result.text) };
}

export async function stopRecording(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    if (session.status === 'FINALIZING_AUDIO') return;
    await setStatus(tx, session, 'FINALIZING_AUDIO', { stoppedAt: new Date() });
  });
}

/** Joins the chunks, checks that the result is real audio and queues the final transcription. */
export async function completeRecording(
  ctx: AppContext,
  actor: Actor,
  sessionId: string,
  input: { recordingId: string; expectedParts?: number; acceptMissing?: boolean },
): Promise<void> {
  const { recordingId } = input;
  const state = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, sessionId);
    const [done] = await tx
      .select({ id: t.processingJobs.id })
      .from(t.processingJobs)
      .where(
        and(eq(t.processingJobs.recordingId, recordingId), eq(t.processingJobs.meetingSessionId, sessionId)),
      );
    if (done) return null; // a repeated request
    if (session.status !== 'FINALIZING_AUDIO') {
      throw conflict('INVALID_STATE', 'Stop the recording before finishing the upload.');
    }
    const rec = await activeRecording(tx, sessionId, recordingId);
    const chunks = await tx
      .select()
      .from(t.recordingChunks)
      .where(eq(t.recordingChunks.recordingId, recordingId))
      .orderBy(asc(t.recordingChunks.sequenceNumber));
    return { session, rec, chunks };
  });
  if (!state) return;
  const { session, rec, chunks } = state;

  const fail = async (err: AppError): Promise<never> => {
    await ctx.db.tenant(actor.tenantId, async (tx) => {
      await setStatus(tx, session, 'AUDIO_UPLOAD_FAILED', { safeErrorMessage: err.message });
      await tx.update(t.recordings).set({ uploadStatus: 'FAILED' }).where(eq(t.recordings.id, recordingId));
    });
    throw err;
  };

  if (!chunks.length) return fail(new AppError(422, 'NO_AUDIO', 'No audio was received for this recording.'));
  const have = new Set(chunks.map((c) => c.sequenceNumber));
  const total = input.expectedParts ?? Math.max(...have) + 1;
  const missing = Array.from({ length: total }, (_, i) => i).filter((i) => !have.has(i));
  if (missing.length && !input.acceptMissing) {
    throw new AppError(409, 'CHUNKS_MISSING', 'Some audio has not been uploaded yet.', { missing });
  }

  const audio = Buffer.concat(await Promise.all(chunks.map((c) => ctx.storage.get(c.storageKey))));
  let duration: number;
  try {
    duration = await ctx.audio.duration(audio);
  } catch (err) {
    if (err instanceof AppError) return fail(err);
    throw err;
  }
  if (duration > ctx.config.RECORDING_MAX_DURATION_SECONDS + 60) {
    return fail(new AppError(413, 'RECORDING_TOO_LONG', 'The recording is longer than the allowed maximum.'));
  }
  const storageKey = `${actor.tenantId}/recordings/${recordingId}/audio`;
  await ctx.storage.put(storageKey, audio, rec.mimeType);

  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await setStatus(tx, session, 'TRANSCRIPTION_FINALIZATION', {
      safeErrorMessage: missing.length
        ? `${missing.length} audio parts were lost and are not transcribed.`
        : null,
    });
    await tx
      .update(t.recordings)
      .set({
        storageKey,
        sizeBytes: audio.length,
        durationSeconds: duration,
        checksum: sha256(audio),
        uploadStatus: 'SAVED',
        retentionExpiresAt: new Date(Date.now() + ctx.config.RECORDING_RETENTION_DAYS * DAY),
      })
      .where(eq(t.recordings.id, recordingId));
    await tx.delete(t.recordingChunks).where(eq(t.recordingChunks.recordingId, recordingId));
    await tx.insert(t.processingJobs).values({
      tenantId: actor.tenantId,
      kind: 'TRANSCRIPTION',
      meetingSessionId: sessionId,
      recordingId,
      idempotencyKey: `transcription:${recordingId}`,
      createdByUserId: actor.userId,
    });
    await audit(tx, actor.tenantId, actor.userId, 'recording.saved', 'recording', recordingId, {
      seconds: Math.round(duration),
      missingParts: missing.length,
    });
  });
  for (const c of chunks) {
    await ctx.storage.delete(c.storageKey).catch((err: unknown) => {
      ctx.log.warn({ err, key: c.storageKey }, 'could not delete an uploaded chunk');
    });
  }
}

/** Runs the final transcription again after a failure. */
export async function retryTranscription(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    const [rec] = await tx
      .select()
      .from(t.recordings)
      .where(and(eq(t.recordings.meetingSessionId, id), eq(t.recordings.uploadStatus, 'FAILED')))
      .orderBy(desc(t.recordings.createdAt))
      .limit(1);
    if (!rec?.storageKey) throw conflict('NO_AUDIO', 'There is no saved audio to transcribe.');
    await setStatus(tx, session, 'TRANSCRIPTION_FINALIZATION');
    await tx.update(t.recordings).set({ uploadStatus: 'SAVED' }).where(eq(t.recordings.id, rec.id));
    // Recognised pieces are kept; pieces that came back empty are sent again.
    await tx
      .delete(t.transcriptSegments)
      .where(
        and(
          eq(t.transcriptSegments.recordingId, rec.id),
          eq(t.transcriptSegments.isInterim, false),
          eq(t.transcriptSegments.text, ''),
        ),
      );
    await tx
      .update(t.processingJobs)
      .set({ status: 'QUEUED', attempts: 0, runAfter: new Date(), completedAt: null, safeErrorMessage: null })
      .where(eq(t.processingJobs.recordingId, rec.id));
  });
}

/** Lets the operator carry on with live or typed text when transcription cannot finish. */
export async function continueManually(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    if (session.status !== 'TRANSCRIPTION_FAILED') {
      throw conflict('INVALID_STATE', 'This is only possible after transcription has failed.');
    }
    const transcript = await draftTranscript(tx, id);
    if (!transcript.reviewedText) {
      const live = await tx
        .select()
        .from(t.transcriptSegments)
        .where(and(eq(t.transcriptSegments.transcriptId, transcript.id), ne(t.transcriptSegments.text, '')))
        .orderBy(asc(t.transcriptSegments.createdAt));
      const streamed = live.some((s) => s.coveredFromMs !== null);
      const joined = (parts: typeof live) =>
        streamed ? joinTurns(parts) : parts.map((s) => s.text).join('\n');
      const text = joined(live);
      const latin = writeNumbers(
        joined(live.map((s) => ({ ...s, text: s.textLatin ?? display(ctx.config.LATIN_SCRIPT, s.text) }))),
      );
      await tx
        .update(t.transcripts)
        .set({
          originalText: text,
          latinText: latin,
          reviewedText: latin,
          draftSections: suggestSections(latin),
          revision: transcript.revision + 1,
        })
        .where(eq(t.transcripts.id, transcript.id));
    }
    await setStatus(tx, session, 'REVIEW_READY');
    await audit(tx, actor.tenantId, actor.userId, 'transcript.manual', 'meeting', id);
  });
}

export async function readAudio(ctx: AppContext, actor: Actor, recordingId: string) {
  const rec = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [row] = await tx.select().from(t.recordings).where(eq(t.recordings.id, recordingId));
    if (!row?.storageKey) throw notFound('Recording');
    await getSession(tx, actor, row.meetingSessionId);
    await audit(tx, actor.tenantId, actor.userId, 'recording.played', 'recording', recordingId);
    return { key: row.storageKey, mimeType: row.mimeType };
  });
  return { data: await ctx.storage.get(rec.key), mimeType: rec.mimeType };
}

/** The longest part of a recording that is played on its own */
const CLIP_MS = 60_000;

/** One part of a recording, for listening to a place that was not heard clearly. */
export async function readClip(
  ctx: AppContext,
  actor: Actor,
  recordingId: string,
  { from, to }: { from: number; to: number },
): Promise<Buffer> {
  if (to <= from) throw badRequest('This part of the recording does not exist.', 'INVALID_CLIP');
  const { data } = await readAudio(ctx, actor, recordingId);
  return ctx.audio.clip(data, { start: from / 1000, end: Math.min(to, from + CLIP_MS) / 1000 });
}

// ---------- Transcript review ----------

const EDITABLE: SessionStatus[] = [
  'RECORDING',
  'FINALIZING_AUDIO',
  'TRANSCRIPTION_FINALIZATION',
  'TRANSCRIPTION_FAILED',
  'REVIEW_READY',
];

export interface TranscriptEdit {
  revision: number;
  text: string;
  sections: OwnerSection[];
}

/** Saves a draft. `revision` must match, so two open tabs cannot overwrite each other. */
export async function saveTranscript(ctx: AppContext, actor: Actor, id: string, edit: TranscriptEdit) {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    if (!EDITABLE.includes(session.status)) {
      throw conflict('TRANSCRIPT_LOCKED', 'This transcript can no longer be edited.');
    }
    const transcript = await draftTranscript(tx, id);
    if (transcript.revision !== edit.revision) {
      throw conflict(
        'TRANSCRIPT_CHANGED',
        'The transcript was changed elsewhere. Reload to see the latest text.',
      );
    }
    const live = session.status !== 'REVIEW_READY';
    let sections = edit.sections;
    if (live || !sections.length) sections = suggestSections(edit.text);
    else {
      const checked = normalizeSections(edit.text, sections);
      if (checked.error) throw badRequest(checked.error, 'INVALID_SECTIONS');
      sections = checked.sections;
    }
    const revision = transcript.revision + 1;
    await tx
      .update(t.transcripts)
      .set({
        reviewedText: edit.text,
        draftSections: sections,
        revision,
        editedByUserId: actor.userId,
        ...(live && { liveEdited: true }),
      })
      .where(eq(t.transcripts.id, transcript.id));
    return { revision, sections };
  });
}

/** Throws away edits made during recording in favour of the final transcription. */
export async function useFinalTranscript(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    if (session.status !== 'REVIEW_READY')
      throw conflict('INVALID_STATE', 'The transcript is not in review.');
    const tr = await draftTranscript(tx, id);
    await tx
      .update(t.transcripts)
      .set({
        reviewedText: tr.latinText || tr.originalText,
        draftSections: suggestSections(tr.latinText || tr.originalText),
        liveEdited: false,
        revision: tr.revision + 1,
      })
      .where(eq(t.transcripts.id, tr.id));
  });
}

export interface Submission extends TranscriptEdit {
  idempotencyKey: string;
}

/**
 * The only entry point to the AI pipeline. Freezes the reviewed transcript and creates
 * exactly one job in the same transaction.
 */
export async function submitSession(
  ctx: AppContext,
  actor: Actor,
  id: string,
  input: Submission,
  /** Sent on by the server itself after Stop, because the organization does not review first */
  auto = false,
): Promise<{ jobId: string; created: boolean }> {
  const key = `submit:${input.idempotencyKey}`;
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    const [existing] = await tx
      .select()
      .from(t.processingJobs)
      .where(and(eq(t.processingJobs.tenantId, actor.tenantId), eq(t.processingJobs.idempotencyKey, key)));
    if (existing) {
      if (existing.meetingSessionId !== id) {
        throw conflict('IDEMPOTENCY_KEY_REUSED', 'This submission key belongs to another meeting.');
      }
      return { jobId: existing.id, created: false };
    }
    if (!canTransition(session.status, 'SUBMITTED')) {
      const submitted = !!session.submittedAt;
      throw conflict(
        submitted ? 'ALREADY_SUBMITTED' : 'TRANSCRIPT_NOT_READY',
        submitted
          ? 'This meeting was already submitted.'
          : 'Finish recording and transcription before submitting.',
      );
    }
    if (!ctx.providers.text) {
      throw new AppError(
        503,
        'TEXT_AI_NOT_CONFIGURED',
        'The AI text provider is not set up on the server, so nothing was submitted. Your transcript is saved.',
      );
    }
    const transcript = await draftTranscript(tx, id);
    if (transcript.revision !== input.revision) {
      throw conflict(
        'TRANSCRIPT_CHANGED',
        'The transcript was changed elsewhere. Reload to see the latest text.',
      );
    }
    if (!input.text.trim()) throw badRequest('The transcript is empty.', 'EMPTY_TRANSCRIPT');
    const checked = normalizeSections(input.text, input.sections);
    if (checked.error) throw badRequest(checked.error, 'INVALID_SECTIONS');

    await tx
      .update(t.transcripts)
      .set({
        reviewedText: input.text,
        draftSections: checked.sections,
        status: 'SUBMITTED',
        submittedAt: new Date(),
        submittedChecksum: sha256(input.text),
        editedByUserId: actor.userId,
        retentionExpiresAt: new Date(Date.now() + ctx.config.TRANSCRIPT_RETENTION_DAYS * DAY),
      })
      .where(eq(t.transcripts.id, transcript.id));
    await setStatus(tx, session, 'SUBMITTED', {
      submittedAt: new Date(),
    });
    const [job] = await tx
      .insert(t.processingJobs)
      .values({
        tenantId: actor.tenantId,
        kind: 'MEETING',
        meetingSessionId: id,
        transcriptId: transcript.id,
        idempotencyKey: key,
        createdByUserId: actor.userId,
      })
      .returning({ id: t.processingJobs.id });
    const action = auto ? 'meeting.auto_submitted' : 'meeting.submitted';
    await audit(tx, actor.tenantId, actor.userId, action, 'meeting', id, {
      transcriptVersion: transcript.version,
      sections: checked.sections.length,
    });
    return { jobId: job!.id, created: true };
  });
}

const INDIC = /[\u0900-\u097F\u0A80-\u0AFF]/u;

/**
 * After Stop, when the organization does not review first: sends the finished transcript on exactly
 * as submitSession does for a person, once per transcript version. Whatever stops it leaves the
 * meeting in review with the reason, for a person to fix and submit.
 */
export async function autoSubmit(
  ctx: AppContext,
  tenantId: string,
  sessionId: string,
  /** Who stopped the recording; the submission is made in their name. */
  byUserId: string | null,
  /** Typed text has no segments: the caller says whether Claude could write all of it. */
  extra: { unconverted?: boolean } = {},
): Promise<void> {
  const prepared = await ctx.db.tenant(tenantId, async (tx) => {
    if ((await tenantSettings(tx, tenantId)).reviewBeforeGenerate) return null;
    const [session] = await tx
      .select({ status: t.meetingSessions.status })
      .from(t.meetingSessions)
      .where(eq(t.meetingSessions.id, sessionId));
    const transcript = await latestTranscript(tx, sessionId);
    if (session?.status !== 'REVIEW_READY' || transcript?.status !== 'DRAFT') return null;
    const [user] = byUserId
      ? await tx
          .select({ id: t.users.id, role: t.users.role, active: t.users.active })
          .from(t.users)
          .where(eq(t.users.id, byUserId))
      : [];
    // Passages Claude could not write, shown in the instant transliteration only
    const segments = await tx
      .select({ text: t.transcriptSegments.text, latin: t.transcriptSegments.textLatin })
      .from(t.transcriptSegments)
      .where(and(eq(t.transcriptSegments.transcriptId, transcript.id), ne(t.transcriptSegments.text, '')));
    const unconverted = segments.some((x) => isMachineTyped(x.text, x.latin));
    return { transcript, user, unconverted };
  });
  if (!prepared) return;
  const { transcript, user } = prepared;
  const unconverted = prepared.unconverted || !!extra.unconverted;
  const block = (code: string, message: string) =>
    ctx.db.tenant(tenantId, async (tx) => {
      await tx
        .update(t.meetingSessions)
        .set({ autoSubmitBlocked: { code, message } })
        .where(eq(t.meetingSessions.id, sessionId));
    });

  const text = transcript.reviewedText;
  if (!user?.active) {
    return block(
      'SUBMITTER_UNAVAILABLE',
      'The person who recorded this meeting can no longer submit it. Check the transcript and submit it.',
    );
  }
  if (!text.trim()) {
    return block('EMPTY_TRANSCRIPT', 'No words were recognised. Type what was said, then submit.');
  }
  if (ctx.providers.latin && (unconverted || INDIC.test(text))) {
    return block(
      'TEXT_NOT_CONVERTED',
      'Some passages could not be written carefully in English letters. Check them, then submit.',
    );
  }
  // The automatic owner split, with its boundaries accepted.
  const sections = suggestSections(text).map((x) => ({ ...x, confirmed: true }));
  const actor = { userId: user.id, tenantId, role: user.role };
  const input = { revision: transcript.revision, text, sections, idempotencyKey: `auto-${transcript.id}` };
  try {
    await submitSession(ctx, actor, sessionId, input, true);
  } catch (err) {
    if (err instanceof AppError) return block(err.code, err.message);
    ctx.log.error({ err: err instanceof Error ? err.name : 'unknown' }, 'automatic submission failed');
    return block(
      'AUTO_SUBMIT_FAILED',
      'The websites could not be started automatically. Check the transcript and submit it.',
    );
  }
}

/** Opens a new transcript version after processing. The submitted one stays untouched. */
export async function reviseTranscript(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    // The same rule the meeting pages use to offer the button.
    const blocked = reviseBlocked(session.status, await hasRunningJob(tx, id));
    if (blocked) throw conflict('INVALID_STATE', blocked);
    const prev = await latestTranscript(tx, id);
    if (!prev || prev.status !== 'SUBMITTED') {
      throw conflict(
        'INVALID_STATE',
        'There is no submitted transcript to revise. Open the meeting to see its transcript.',
      );
    }
    const version = prev.version + 1;
    const { text, sections } = await withCorrections(tx, prev);
    await setStatus(tx, session, 'REVIEW_READY', { transcriptVersion: version });
    await tx.insert(t.transcripts).values({
      tenantId: actor.tenantId,
      meetingSessionId: id,
      version,
      originalText: prev.originalText,
      latinText: prev.latinText,
      reviewedText: text,
      draftSections: sections,
      language: prev.language,
      provider: prev.provider,
      editedByUserId: actor.userId,
    });
    await audit(tx, actor.tenantId, actor.userId, 'transcript.revised', 'meeting', id, { version });
  });
}

// ---------- Deletion ----------

/** Removes audio files and marks the rows purged. Used by people and by the retention sweep. */
export async function purgeRecordings(
  ctx: AppContext,
  tenantId: string,
  recordings: { id: string; storageKey: string | null }[],
): Promise<void> {
  for (const rec of recordings) {
    const chunks = await ctx.db.tenant(tenantId, (tx) =>
      tx
        .select({ key: t.recordingChunks.storageKey })
        .from(t.recordingChunks)
        .where(eq(t.recordingChunks.recordingId, rec.id)),
    );
    for (const key of [rec.storageKey, ...chunks.map((c) => c.key)]) if (key) await ctx.storage.delete(key);
    await ctx.db.tenant(tenantId, async (tx) => {
      await tx.delete(t.recordingChunks).where(eq(t.recordingChunks.recordingId, rec.id));
      await tx
        .update(t.recordings)
        .set({ storageKey: null, uploadStatus: 'PURGED', checksum: null })
        .where(eq(t.recordings.id, rec.id));
    });
  }
}

/** Blanks transcript text everywhere it is kept, including quotes derived from it. */
export async function purgeTranscripts(tx: Tx, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await tx.delete(t.transcriptSegments).where(inArray(t.transcriptSegments.transcriptId, ids));
  const sections = await tx
    .update(t.ownerSections)
    .set({ extraction: null, uncertainStatements: [], corrections: [] })
    .where(inArray(t.ownerSections.transcriptId, ids))
    .returning({ id: t.ownerSections.id });
  if (sections.length) {
    await tx
      .update(t.businessFacts)
      .set({ sourceQuote: null })
      .where(
        inArray(
          t.businessFacts.businessId,
          tx
            .select({ id: t.businesses.id })
            .from(t.businesses)
            .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
            .where(
              inArray(
                t.businessOwners.ownerSectionId,
                sections.map((s) => s.id),
              ),
            ),
        ),
      );
  }
  await tx
    .update(t.transcripts)
    .set({ status: 'PURGED', originalText: '', reviewedText: '', providerOutput: [], draftSections: [] })
    .where(inArray(t.transcripts.id, ids));
}

/** Permanently deletes a meeting with its audio, transcripts, businesses and websites. */
export async function deleteSession(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  const files = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id, true);
    if (
      ['RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION', 'SUBMITTED', 'PROCESSING'].includes(
        session.status,
      )
    ) {
      throw conflict('MEETING_BUSY', 'Wait until recording or processing has finished.');
    }
    const [live] = await tx
      .select({ id: t.websites.id })
      .from(t.websites)
      .innerJoin(t.businesses, eq(t.businesses.id, t.websites.businessId))
      .where(and(eq(t.businesses.meetingSessionId, id), isNotNull(t.websites.publishedVersion)));
    if (live) throw conflict('WEBSITE_PUBLISHED', 'Unpublish this meeting’s websites first.');
    const recordings = await tx.select().from(t.recordings).where(eq(t.recordings.meetingSessionId, id));
    const assets = await tx
      .select({ key: t.generatedAssets.storageKey })
      .from(t.generatedAssets)
      .innerJoin(t.businesses, eq(t.businesses.id, t.generatedAssets.businessId))
      .where(eq(t.businesses.meetingSessionId, id));
    return { recordings, assets };
  });
  await purgeRecordings(ctx, actor.tenantId, files.recordings);
  for (const a of files.assets) if (a.key) await ctx.storage.delete(a.key);
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await audit(tx, actor.tenantId, actor.userId, 'meeting.deleted', 'meeting', id);
    await tx.delete(t.meetingSessions).where(eq(t.meetingSessions.id, id));
  });
}

/**
 * Throws a recording away before anything was submitted: its audio and draft text are deleted,
 * a transcription job still waiting or running is stopped, and the meeting stays as CANCELLED
 * for the audit trail. Returns the recordings whose live transcription the caller must close.
 * Calling it again changes nothing.
 */
export async function cancelSession(ctx: AppContext, actor: Actor, id: string): Promise<string[]> {
  const recordings = await ctx.db.tenant(actor.tenantId, async (tx) => {
    // Loaded without the operator filter, so that somebody else's meeting is refused, not unknown.
    const session = await getSession(tx, { tenantId: actor.tenantId }, id, true);
    if (actor.role === 'OPERATOR' && session.createdByUserId !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the person who recorded this meeting can cancel it.');
    }
    if (session.status === 'CANCELLED') return null;
    if (!canTransition(session.status, 'CANCELLED')) {
      throw conflict(
        'CANNOT_CANCEL',
        'This meeting was already submitted, so it can no longer be cancelled.',
      );
    }
    const recs = await tx.select().from(t.recordings).where(eq(t.recordings.meetingSessionId, id));
    // No more audio parts and no more live text from now on.
    if (recs.length) {
      await tx
        .update(t.recordings)
        .set({ uploadStatus: 'PURGED' })
        .where(eq(t.recordings.meetingSessionId, id));
    }
    // A waiting or running transcription stops: its worker loses the job at the next step.
    await tx
      .update(t.processingJobs)
      .set({
        status: 'FAILED',
        leaseToken: null,
        leaseUntil: null,
        safeErrorMessage: 'The recording was cancelled.',
        completedAt: new Date(),
      })
      .where(
        and(
          eq(t.processingJobs.meetingSessionId, id),
          eq(t.processingJobs.kind, 'TRANSCRIPTION'),
          inArray(t.processingJobs.status, ['QUEUED', 'RUNNING']),
        ),
      );
    // The draft text goes, with its segments; a submitted version never exists here.
    await tx
      .delete(t.transcripts)
      .where(and(eq(t.transcripts.meetingSessionId, id), eq(t.transcripts.status, 'DRAFT')));
    await setStatus(tx, session, 'CANCELLED', {
      transcriptVersion: 0,
      stoppedAt: session.stoppedAt ?? new Date(),
    });
    await audit(tx, actor.tenantId, actor.userId, 'meeting.cancelled', 'meeting', id, {
      recordings: recs.length,
    });
    return recs;
  });
  if (!recordings) return [];
  await purgeRecordings(ctx, actor.tenantId, recordings);
  return recordings.map((r) => r.id);
}

/** Deletes a meeting's audio while keeping the transcript. */
export async function deleteAudio(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  const recordings = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, id);
    if (['RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION'].includes(session.status)) {
      throw conflict('MEETING_BUSY', 'Wait until transcription has finished.');
    }
    await audit(tx, actor.tenantId, actor.userId, 'recording.deleted', 'meeting', id);
    return tx.select().from(t.recordings).where(eq(t.recordings.meetingSessionId, id));
  });
  await purgeRecordings(ctx, actor.tenantId, recordings);
}
