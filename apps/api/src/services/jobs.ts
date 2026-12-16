import {
  businessDataOf,
  JOB_STAGES,
  missingDetails,
  softwareInfoOf,
  softwareUnclear,
  stageProgress,
  stripMarkers,
  type JobDto,
  type JobStage,
  type QueueDto,
  type ResultsDto,
  type WebsiteSummary,
} from '@kenyx/shared';
import { and, asc, count, desc, eq, inArray, min } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { conflict, notFound } from '../errors.ts';
import { explainFailure, failureText } from '../failures.ts';
import { getSession, latestTranscript, setStatus } from './sessions.ts';

/** The first `max` characters of a text, cut after a whole word. */
const clipWords = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;

const stageOrder = (stage: JobStage) => (JOB_STAGES as readonly string[]).indexOf(stage);

async function loadJob(tx: Tx, actor: Actor, id: string, lock = false) {
  const query = tx
    .select()
    .from(t.processingJobs)
    .where(and(eq(t.processingJobs.id, id), eq(t.processingJobs.tenantId, actor.tenantId)));
  const [job] = await (lock ? query.for('update') : query);
  if (!job) throw notFound('Job');
  await getSession(tx, actor, job.meetingSessionId);
  return job;
}

export async function jobDetail(ctx: AppContext, actor: Actor, id: string): Promise<JobDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const job = await loadJob(tx, actor, id);
    const items = await tx
      .select({ item: t.processingJobItems, business: t.businesses.name, owner: t.businessOwners.fullName })
      .from(t.processingJobItems)
      .leftJoin(t.businesses, eq(t.businesses.id, t.processingJobItems.businessId))
      .leftJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .where(eq(t.processingJobItems.jobId, id))
      .orderBy(asc(t.processingJobItems.sequenceNumber));
    // A meeting is only as far along as the owner who is furthest behind.
    const open = items
      .filter((i) => i.item.status === 'PENDING' || i.item.status === 'RUNNING')
      .map((i) => i.item.currentStage ?? 'EXTRACTING_OWNER_DATA');
    const stage: JobStage | null = open.length
      ? open.reduce((a, b) => (stageOrder(a) <= stageOrder(b) ? a : b))
      : job.currentStage;
    return {
      id: job.id,
      kind: job.kind,
      status: job.status,
      stage,
      progress: stageProgress(stage),
      attempts: job.attempts,
      error: plain({ ...job, technical: job.technicalError }),
      canRetry: job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED',
      items: items.map(({ item, business, owner }) => ({
        id: item.id,
        sequence: item.sequenceNumber,
        ownerName: owner,
        businessName: business,
        businessId: item.businessId,
        status: item.status,
        stage: item.currentStage,
        error: plain({ ...item, kind: job.kind }),
        warnings: item.warnings,
      })),
    };
  });
}

/** A stored error as a plain reason with what to do; null when nothing failed. */
const plain = (e: {
  errorCode: string | null;
  safeErrorMessage: string | null;
  technical?: string | null;
  kind: string;
}) =>
  e.safeErrorMessage
    ? failureText(
        explainFailure({ code: e.errorCode, safe: e.safeErrorMessage, technical: e.technical, kind: e.kind }),
      )
    : null;

/** Runs a failed job again. Finished owners and stored results are kept. */
export async function retryJob(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const job = await loadJob(tx, actor, id, true);
    if (job.status !== 'FAILED' && job.status !== 'PARTIALLY_COMPLETED') {
      throw conflict('NOT_RETRYABLE', 'Only a failed job can be retried.');
    }
    if (job.kind === 'TRANSCRIPTION') {
      throw conflict('NOT_RETRYABLE', 'Retry transcription from the meeting page.');
    }
    if (job.kind === 'MEETING') {
      const latest = await latestTranscript(tx, job.meetingSessionId);
      if (latest?.id !== job.transcriptId) {
        throw conflict('SUPERSEDED', 'A newer transcript version replaced this submission.');
      }
      // The meeting shows that it is working again at once, not "failed" until the worker starts.
      const session = await getSession(tx, actor, job.meetingSessionId, true);
      if (session.status !== 'PROCESSING') await setStatus(tx, session, 'PROCESSING');
    }
    await tx
      .update(t.processingJobs)
      .set({ status: 'QUEUED', attempts: 0, runAfter: new Date(), completedAt: null, safeErrorMessage: null })
      .where(eq(t.processingJobs.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'job.retried', 'job', id);
  });
}

export function websiteSummary(w: typeof t.websites.$inferSelect): WebsiteSummary {
  return {
    id: w.id,
    status: w.status,
    slug: w.slug,
    version: w.contentVersion,
    approvedVersion: w.approvedVersion,
    publishedVersion: w.publishedVersion,
    demo: w.demo,
  };
}

export async function sessionResults(ctx: AppContext, actor: Actor, sessionId: string): Promise<ResultsDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const session = await getSession(tx, actor, sessionId);
    const rows = await tx
      .select({ b: t.businesses, o: t.businessOwners, s: t.ownerSections, w: t.websites })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .innerJoin(t.ownerSections, eq(t.ownerSections.id, t.businessOwners.ownerSectionId))
      .leftJoin(t.websites, eq(t.websites.businessId, t.businesses.id))
      .where(and(eq(t.businesses.meetingSessionId, sessionId), eq(t.businesses.status, 'ACTIVE')))
      .orderBy(asc(t.ownerSections.sequenceNumber));
    const [job] = await tx
      .select({ id: t.processingJobs.id, transcriptId: t.processingJobs.transcriptId })
      .from(t.processingJobs)
      .where(and(eq(t.processingJobs.meetingSessionId, sessionId), eq(t.processingJobs.kind, 'MEETING')))
      .orderBy(desc(t.processingJobs.createdAt))
      .limit(1);

    const unassigned: ResultsDto['unassigned'] = [];
    if (job?.transcriptId) {
      const [transcript] = await tx
        .select({ text: t.transcripts.reviewedText })
        .from(t.transcripts)
        .where(eq(t.transcripts.id, job.transcriptId));
      const sections = await tx
        .select()
        .from(t.ownerSections)
        .where(eq(t.ownerSections.transcriptId, job.transcriptId))
        .orderBy(asc(t.ownerSections.sequenceNumber));
      for (const s of sections) {
        if (s.kind === 'unassigned' || s.reviewStatus === 'INSUFFICIENT') {
          const text = stripMarkers(transcript?.text.slice(s.startOffset, s.endOffset) ?? '').trim();
          const reason =
            s.kind === 'unassigned' ? 'Not assigned to an owner' : 'No usable business information';
          if (text) unassigned.push({ text, reason });
        }
        s.uncertainStatements.forEach((u) => unassigned.push({ text: u.quote, reason: u.reason }));
      }
    }
    // Details a website still needs and the interview did not give, asked on the meeting screen,
    // with the start of the owner's own words; and websites being made after they were added.
    const asking = rows.filter(({ b, w }) => !w && missingDetails(businessDataOf(b.structuredData)).length);
    const words = new Map<string, string>();
    for (const { b, s } of asking) {
      const [tr] = await tx
        .select({ text: t.transcripts.reviewedText })
        .from(t.transcripts)
        .where(eq(t.transcripts.id, s.transcriptId));
      const said = stripMarkers(tr?.text.slice(s.startOffset, s.endOffset) ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (said) words.set(b.id, clipWords(said, 220));
    }
    const making = rows.length
      ? await tx
          .select({ businessId: t.processingJobs.businessId })
          .from(t.processingJobs)
          .where(
            and(
              inArray(
                t.processingJobs.businessId,
                rows.map((r) => r.b.id),
              ),
              eq(t.processingJobs.kind, 'WEBSITE'),
              inArray(t.processingJobs.status, ['QUEUED', 'RUNNING']),
            ),
          )
      : [];
    return {
      sessionId,
      title: session.title,
      status: session.status,
      jobId: job?.id ?? null,
      cards: rows.map(({ b, o, w }, i) => ({
        ownerId: o.id,
        businessId: b.id,
        sequence: i + 1,
        ownerName: o.fullName,
        contactNumber: o.contactNumberNormalized ?? o.contactNumberOriginal,
        businessName: b.name,
        industry: b.industry,
        description: b.description,
        reviewRequired: b.reviewRequired,
        flags: b.flags,
        website: w ? websiteSummary(w) : null,
        ...(softwareUnclear(softwareInfoOf(b.software)) && { askSoftware: true }),
        ...(asking.some((r) => r.b.id === b.id) && {
          missing: missingDetails(businessDataOf(b.structuredData)),
          ...(words.has(b.id) && { heard: words.get(b.id) }),
        }),
        ...(making.some((m) => m.businessId === b.id) && { generating: true }),
      })),
      unassigned,
    };
  });
}

/** Queue state of this organization, for administrators. */
export async function queueState(ctx: AppContext, actor: Actor): Promise<QueueDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const j = t.processingJobs;
    const mine = eq(j.tenantId, actor.tenantId);
    const counts = await tx
      .select({ status: j.status, count: count() })
      .from(j)
      .where(mine)
      .groupBy(j.status);
    const [oldest] = await tx
      .select({ at: min(j.createdAt) })
      .from(j)
      .where(and(mine, eq(j.status, 'QUEUED')));
    const failed = await tx
      .select({
        id: j.id,
        kind: j.kind,
        code: j.errorCode,
        safe: j.safeErrorMessage,
        technical: j.technicalError,
        at: j.updatedAt,
        sessionId: j.meetingSessionId,
      })
      .from(j)
      .where(and(mine, inArray(j.status, ['FAILED', 'PARTIALLY_COMPLETED'])))
      .orderBy(desc(j.updatedAt))
      .limit(20);
    return {
      counts,
      oldestQueuedSeconds: oldest?.at ? Math.round((Date.now() - oldest.at.getTime()) / 1000) : null,
      failed: failed.map(({ code, safe, technical, ...f }) => ({
        ...f,
        error: plain({ errorCode: code, safeErrorMessage: safe, technical, kind: f.kind }),
        at: f.at.toISOString(),
      })),
    };
  });
}
