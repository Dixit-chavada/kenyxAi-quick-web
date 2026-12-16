import {
  normalizeSections,
  ownerExtractionSchema,
  placeOf,
  stripMarkers,
  suggestSections,
} from '@kenyx/shared';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { audit, metered } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, describeError, ProviderError } from '../errors.ts';
import { mapLimit, withRetry } from '../retry.ts';
import { getSession, setStatus, sha256 } from '../services/sessions.ts';
import { validateExtraction, websiteReadiness } from './extraction.ts';
import { HEARD_NUMBER, HEARD_TEXT, heardConcerns } from './heard.ts';
import {
  inTenant,
  openItems,
  setJobStage,
  updateItem,
  type JobItem,
  type JobRun,
  type Outcome,
} from './job.ts';
import { EXTRACTION_SYSTEM, extractionUser } from './prompts.ts';
import { generateWebsite } from './website.ts';

const OWNERS_AT_ONCE = 2;

/** The warnings about misheard passages that are still open on a business, kept on its job item. */
const heardWarnings = (run: JobRun, businessId: string) =>
  inTenant(run, async (tx) => {
    const [b] = await tx
      .select({ flags: t.businesses.flags })
      .from(t.businesses)
      .where(eq(t.businesses.id, businessId));
    return (b?.flags ?? [])
      .filter((f) => f.code === HEARD_NUMBER || f.code === HEARD_TEXT)
      .map((f) => f.message);
  });

/** Everything that happens after Submit & Generate Websites. Safe to run again at any point. */
export async function runMeeting(run: JobRun): Promise<Outcome> {
  const { job } = run;

  // Stage 1: the submission itself
  const transcript = await inTenant(run, async (tx) => {
    const session = await getSession(tx, { tenantId: job.tenantId }, job.meetingSessionId, true);
    if (session.status !== 'PROCESSING') await setStatus(tx, session, 'PROCESSING');
    await tx
      .update(t.processingJobs)
      .set({ currentStage: 'VALIDATING_SUBMISSION' })
      .where(eq(t.processingJobs.id, job.id));
    const [tr] = await tx.select().from(t.transcripts).where(eq(t.transcripts.id, job.transcriptId!));
    if (!tr || tr.status !== 'SUBMITTED' || sha256(tr.reviewedText) !== tr.submittedChecksum) {
      throw new AppError(422, 'TRANSCRIPT_INVALID', 'The submitted transcript is no longer available.');
    }
    return tr;
  });

  // Stage 2: owner sections, with operator boundaries taking priority over suggestions
  await setJobStage(run, 'SEGMENTING_TRANSCRIPT');
  await saveSections(run, transcript);

  let transient = false;
  const guarded = (fn: (item: JobItem) => Promise<void>) => async (item: JobItem) => {
    try {
      await fn(item);
    } catch (err) {
      run.assertOwned();
      const e = describeError(err);
      transient ||= e.transient;
      run.ctx.log.error({ err, jobId: job.id, itemId: item.id }, 'owner processing failed');
      await updateItem(run, item.id, { status: 'FAILED', errorCode: e.code, safeErrorMessage: e.safe });
    }
  };

  // Stages 3-5 for every owner first, so that later stages know all names in the meeting.
  await setJobStage(run, 'EXTRACTING_OWNER_DATA');
  await mapLimit(
    await openItems(run),
    OWNERS_AT_ONCE,
    guarded((item) => extractOwner(run, item, transcript.reviewedText)),
  );
  await archiveEarlierVersions(run, transcript.id);

  // Stages 6-12: one independent website per business
  await setJobStage(run, 'GENERATING_WEBSITE_PROMPTS');
  const ready = (await openItems(run)).filter((i) => i.businessId && i.status !== 'FAILED');
  await mapLimit(
    ready,
    OWNERS_AT_ONCE,
    guarded(async (item) => {
      const warnings = [
        ...(await heardWarnings(run, item.businessId!)),
        ...(await generateWebsite(run, item.businessId!, (currentStage) =>
          updateItem(run, item.id, { currentStage }),
        )),
      ];
      await updateItem(run, item.id, {
        status: warnings.length ? 'COMPLETED_WITH_WARNINGS' : 'COMPLETED',
        currentStage: 'AWAITING_REVIEW',
        warnings,
      });
    }),
  );

  const items = await inTenant(run, (tx) =>
    tx.select().from(t.processingJobItems).where(eq(t.processingJobItems.jobId, job.id)),
  );
  const failed = items.filter((i) => i.status === 'FAILED');
  if (!failed.length) {
    await setJobStage(run, 'AWAITING_REVIEW');
    return { status: 'COMPLETED', retry: false };
  }
  const partial = failed.length < items.length;
  return {
    status: partial ? 'PARTIALLY_COMPLETED' : 'FAILED',
    retry: transient,
    errorCode: failed[0]!.errorCode ?? undefined,
    safeError: partial
      ? `${failed.length} of ${items.length} owners could not be completed. The others are ready.`
      : (failed[0]!.safeErrorMessage ?? undefined),
  };
}

async function saveSections(run: JobRun, transcript: typeof t.transcripts.$inferSelect): Promise<void> {
  const { job } = run;
  const text = transcript.reviewedText;
  const base = transcript.draftSections.length ? transcript.draftSections : suggestSections(text);
  const { sections, error } = normalizeSections(text, base);
  if (error) throw new AppError(422, 'SEGMENTATION_FAILED', error);

  await inTenant(run, async (tx) => {
    const rows = await tx
      .insert(t.ownerSections)
      .values(
        sections.map((s, i) => ({
          tenantId: job.tenantId,
          meetingSessionId: job.meetingSessionId,
          transcriptId: transcript.id,
          sequenceNumber: i + 1,
          startOffset: s.start,
          endOffset: s.end,
          kind: s.kind,
          boundarySource: s.source,
          reviewStatus: s.confirmed ? ('CONFIRMED' as const) : ('UNCONFIRMED' as const),
          confidence: s.confidence,
          warnings: s.warnings,
        })),
      )
      .onConflictDoNothing()
      .returning();
    const owners = rows.filter((r) => r.kind === 'owner');
    if (!owners.length) return; // already segmented by an earlier attempt
    await tx.insert(t.processingJobItems).values(
      owners.map((s, i) => ({
        tenantId: job.tenantId,
        jobId: job.id,
        ownerSectionId: s.id,
        sequenceNumber: i + 1,
      })),
    );
  });
}

/** A corrected transcript replaces the businesses made from the version before it. */
async function archiveEarlierVersions(run: JobRun, transcriptId: string): Promise<void> {
  await inTenant(run, async (tx) => {
    const old = await tx
      .select({ id: t.businesses.id })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .innerJoin(t.ownerSections, eq(t.ownerSections.id, t.businessOwners.ownerSectionId))
      .where(
        and(
          eq(t.businesses.meetingSessionId, run.job.meetingSessionId),
          eq(t.businesses.status, 'ACTIVE'),
          ne(t.ownerSections.transcriptId, transcriptId),
        ),
      );
    if (!old.length) return;
    await tx
      .update(t.businesses)
      .set({ status: 'ARCHIVED' })
      .where(
        inArray(
          t.businesses.id,
          old.map((b) => b.id),
        ),
      );
  });
}

/** Reads one owner's section and stores the owner and business in a single transaction. */
async function extractOwner(run: JobRun, item: JobItem, fullText: string): Promise<void> {
  await updateItem(run, item.id, { status: 'RUNNING', errorCode: null, safeErrorMessage: null });
  if (item.businessId) return; // saved by an earlier attempt; only the website is missing

  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai) {
    throw new ProviderError(
      'config',
      'The AI text provider is not set up on the server.',
      'no text provider',
    );
  }
  await updateItem(run, item.id, { currentStage: 'EXTRACTING_OWNER_DATA' });
  const section = await inTenant(run, async (tx) => {
    const [s] = await tx.select().from(t.ownerSections).where(eq(t.ownerSections.id, item.ownerSectionId!));
    return s!;
  });
  // The only transcript text the model ever sees for this owner.
  const text = stripMarkers(fullText.slice(section.startOffset, section.endOffset)).trim();

  let raw = section.extraction;
  if (!raw) {
    const result = await metered(
      ctx,
      ai,
      { tenantId: job.tenantId, operation: 'extract_owner', jobId: job.id },
      () =>
        withRetry(() =>
          ai.generate({
            task: 'owner_extraction',
            system: EXTRACTION_SYSTEM,
            user: extractionUser(text),
            schema: ownerExtractionSchema,
          }),
        ),
      (r) => ({ usage: r.usage }),
    );
    raw = result.output;
    const extraction = raw;
    await inTenant(run, (tx) =>
      tx
        .update(t.ownerSections)
        .set({ extraction, uncertainStatements: extraction.uncertain_statements })
        .where(eq(t.ownerSections.id, section.id)),
    );
  }

  await updateItem(run, item.id, { currentStage: 'VALIDATING_OWNER_DATA' });
  const record = validateExtraction(
    raw,
    text,
    ctx.config.DEFAULT_PHONE_REGION,
    section.reviewStatus === 'CONFIRMED',
  );
  if (!record.sufficient) {
    await inTenant(run, (tx) =>
      tx
        .update(t.ownerSections)
        .set({ reviewStatus: 'INSUFFICIENT' })
        .where(eq(t.ownerSections.id, section.id)),
    );
    await updateItem(run, item.id, {
      status: 'SKIPPED',
      warnings: ['This section has no usable business information, so no record was created.'],
    });
    return;
  }

  await updateItem(run, item.id, { currentStage: 'SAVING_BUSINESSES' });
  await inTenant(run, async (tx) => {
    // What recognition may have misheard in this part blocks approval until a person confirms it.
    const heard = await heardConcerns(tx, job.meetingSessionId, text, {
      hasContact: !!record.contactOriginal,
      latinScript: ctx.config.LATIN_SCRIPT,
      writer: !!ctx.providers.latin,
    });
    const flags = [...record.flags, ...heard];
    const [owner] = await tx
      .insert(t.businessOwners)
      .values({
        tenantId: job.tenantId,
        meetingSessionId: job.meetingSessionId,
        ownerSectionId: section.id,
        fullName: record.ownerName,
        contactNumberOriginal: record.contactOriginal,
        contactNumberNormalized: record.contactNormalized,
      })
      .returning({ id: t.businessOwners.id });
    const [business] = await tx
      .insert(t.businesses)
      .values({
        tenantId: job.tenantId,
        businessOwnerId: owner!.id,
        meetingSessionId: job.meetingSessionId,
        name: record.businessName,
        description: record.data.description,
        industry: record.data.industry,
        structuredData: record.data,
        area: placeOf(record.data.locations),
        stage: record.stage,
        software: record.software,
        reviewRequired: flags.length > 0,
        flags,
      })
      .returning({ id: t.businesses.id });
    if (record.facts.length) {
      await tx.insert(t.businessFacts).values(
        record.facts.map((f) => ({
          tenantId: job.tenantId,
          businessId: business!.id,
          fieldKey: f.field,
          fieldValue: f.value,
          sourceType: 'owner_transcript' as const,
          sourceReference: `owner_section:${section.id}`,
          sourceQuote: f.quote,
          confidence: f.confidence,
        })),
      );
    }
    // A business being started, or an idea, gets suggested names when its website is made.
    // Details nobody said are asked of the person who ran the meeting (the results show the
    // questions); the website is made once they are added. Until then no website job runs for it.
    const blocked = record.missing.length
      ? `Waiting for details that were not said: ${record.missing.map((m) => m.question).join(' ')} They are asked on the meeting screen.`
      : websiteReadiness(
          record.businessName ?? (record.stage !== 'existing' ? 'New business' : null),
          record.data,
        );
    // Shown on the item at once; a website is still made, which keeps them (heardWarnings).
    const warnings = [...(blocked ? [blocked] : []), ...heard.map((f) => f.message)];
    await tx
      .update(t.processingJobItems)
      .set({
        businessId: business!.id,
        ...(warnings.length && { warnings }),
        ...(blocked && { status: 'COMPLETED_WITH_WARNINGS' as const }),
      })
      .where(eq(t.processingJobItems.id, item.id));
    await audit(tx, job.tenantId, job.createdByUserId, 'business.created', 'business', business!.id);
  });
}
