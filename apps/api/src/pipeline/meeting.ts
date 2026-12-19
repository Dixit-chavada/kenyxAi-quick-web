import {
  digitsFromText,
  normalizeSections,
  placeOf,
  suggestSections,
  type OwnerExtraction,
  type ReviewFlag,
  type UnclearAbout,
} from '@kenyx/shared';
import { and, asc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { audit } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, describeError, ProviderError } from '../errors.ts';
import { mapLimit } from '../retry.ts';
import { getSession, setStatus, sha256 } from '../services/sessions.ts';
import { missingDigits } from '../providers/latin.ts';
import { replaceWords, saveCorrections, sectionText } from './corrections.ts';
import { readOwner } from './details.ts';
import { validateExtraction, websiteReadiness, type OwnerRecord } from './extraction.ts';
import { heardDifferently } from './fresh.ts';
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
import {
  corrected,
  correctExtraction,
  doubtAbout,
  doubtsOf,
  findUnclear,
  heardIn,
  linesOf,
  settle,
  WAITS_FOR_ANSWER,
  writtenIn,
  type Doubt,
  type Heard,
} from './unclear.ts';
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
    guarded((item) => extractOwner(run, item)),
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

const sameWords = (a: string, b: string) =>
  a.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** Names and numbers a person confirmed for an earlier version of this transcript */
async function confirmedBefore(tx: Tx, meetingSessionId: string, transcriptId: string) {
  const before = await tx
    .select({ b: t.businesses, o: t.businessOwners })
    .from(t.businesses)
    .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
    .innerJoin(t.ownerSections, eq(t.ownerSections.id, t.businessOwners.ownerSectionId))
    .where(
      and(
        eq(t.businesses.meetingSessionId, meetingSessionId),
        ne(t.ownerSections.transcriptId, transcriptId),
      ),
    );
  const typed = before.length
    ? await tx
        .select({ field: t.businessFacts.fieldKey, value: t.businessFacts.fieldValue })
        .from(t.businessFacts)
        .where(
          and(
            inArray(
              t.businessFacts.businessId,
              before.map((x) => x.b.id),
            ),
            isNotNull(t.businessFacts.verifiedByUserId),
            isNull(t.businessFacts.supersededAt),
          ),
        )
    : [];
  return [
    ...typed.flatMap(({ field, value }) =>
      field === 'owner_name' || field === 'business_name' ? [{ about: field, value }] : [],
    ),
    // A number without a warning was heard the same twice, or a person dealt with the warning.
    ...before.flatMap(({ b, o }) =>
      o.contactNumberNormalized && !b.flags.some((f) => f.field === 'contact_number')
        ? [{ about: 'contact_number' as const, value: o.contactNumberNormalized }]
        : [],
    ),
  ];
}

/** What is doubtful about this owner: found by comparing the texts, or noticed while reading them. */
function doubtsIn(
  record: OwnerRecord,
  raw: OwnerExtraction,
  found: Awaited<ReturnType<typeof findUnclear>>,
  text: string,
  { used, lines, all }: ReturnType<typeof linesOf>,
  rows: Heard[],
): Doubt[] {
  if (!all.length) return []; // typed, or nothing of the recording in this part
  const { contactOriginal, contactNormalized } = record;
  const digits = contactOriginal ? digitsFromText(contactOriginal).digits : '';
  const lost = used.some(
    (x) =>
      x.textLatin !== null &&
      missingDigits(x.text, x.textLatin).length > 0 &&
      writtenIn(x.textLatin, digits) !== null,
  );
  const doubtful = !!digits && (!contactNormalized || lost || heardDifferently(digits, rows));
  const doubts = doubtsOf(found, doubtful ? digits : null, text, lines, all);
  // A name recorded with low confidence
  const names = { owner_name: raw.owner.full_name, business_name: raw.business.name };
  for (const about of ['owner_name', 'business_name'] as const) {
    const name = names[about];
    const low = record.flags.some((f) => f.code === 'LOW_CONFIDENCE' && f.field === about);
    if (!name || !low || doubts.some((d) => d.about === about)) continue;
    const quote = text.includes(name.value) ? name.value : name.quote;
    if (text.includes(quote)) doubts.push(doubtAbout(about, quote, used));
  }
  return doubts;
}

const FIELD_OF = {
  owner_name: 'owner_name',
  business_name: 'business_name',
  contact_number: 'contact_number',
  business: 'description',
  passage: undefined,
} as const;
const NOT_CLEAR = {
  owner_name: 'The owner’s name was not heard clearly. Please check it.',
  business_name: 'The business name was not heard clearly. Please check it.',
  contact_number: 'The contact number was not heard clearly. Please check it.',
  business: 'What the business does was not heard clearly. Please check it.',
  passage: 'A part was not heard clearly. Please check it.',
} as const;

/** Each question stays with the warning of its field, or brings one of its own. */
export function withQuestions(flags: ReviewFlag[], asks: NonNullable<ReviewFlag['ask']>[]): ReviewFlag[] {
  const all = [...flags];
  for (const ask of asks) {
    const field = FIELD_OF[ask.about];
    const at = all.findIndex((f) => !!field && field !== 'description' && f.field === field && !f.ask);
    if (at >= 0) all[at] = { ...all[at]!, ask };
    else {
      const about = ask.about === 'passage' && ask.quote ? ` “${ask.quote.slice(0, 90)}”` : '';
      all.push({ code: HEARD_TEXT, ...(field && { field }), message: NOT_CLEAR[ask.about] + about, ask });
    }
  }
  return all;
}

/** Reads one owner's section and stores the owner and business in a single transaction. */
async function extractOwner(run: JobRun, item: JobItem): Promise<void> {
  await updateItem(run, item.id, { status: 'RUNNING', errorCode: null, safeErrorMessage: null });
  if (item.businessId) return; // saved by an earlier attempt; only the website is missing

  const { ctx, job } = run;
  if (!ctx.providers.text) {
    throw new ProviderError(
      'config',
      'The AI text provider is not set up on the server.',
      'no text provider',
    );
  }
  await updateItem(run, item.id, { currentStage: 'EXTRACTING_OWNER_DATA' });
  const section = await inTenant(run, async (tx) => {
    const [row] = await tx
      .select({ s: t.ownerSections, tr: t.transcripts })
      .from(t.ownerSections)
      .innerJoin(t.transcripts, eq(t.transcripts.id, t.ownerSections.transcriptId))
      .where(eq(t.ownerSections.id, item.ownerSectionId!));
    const { s, tr } = row!;
    const owners = await tx
      .select({ id: t.ownerSections.id, source: t.ownerSections.boundarySource })
      .from(t.ownerSections)
      .where(and(eq(t.ownerSections.transcriptId, s.transcriptId), eq(t.ownerSections.kind, 'owner')))
      .orderBy(asc(t.ownerSections.sequenceNumber));
    return {
      ...s,
      owner: {
        index: owners.findIndex((x) => x.id === s.id),
        count: owners.length,
        automatic: owners.every((x) => x.source === 'automatic'),
      },
      text: sectionText(tr.reviewedText, s),
      machineText: tr.latinText || tr.originalText,
      rows: await heardIn(tx, job.meetingSessionId),
      confirmed: await confirmedBefore(tx, job.meetingSessionId, s.transcriptId),
    };
  });
  // The only transcript text the model ever sees for this owner.
  let text = section.text;

  const extract = async () => keep(await readOwner(run, text));
  const keep = async (extraction: OwnerExtraction) => {
    await inTenant(run, (tx) =>
      tx
        .update(t.ownerSections)
        .set({ extraction, uncertainStatements: extraction.uncertain_statements })
        .where(eq(t.ownerSections.id, section.id)),
    );
    return extraction;
  };
  const validate = (extraction: OwnerExtraction) =>
    validateExtraction(
      extraction,
      text,
      ctx.config.DEFAULT_PHONE_REGION,
      section.reviewStatus === 'CONFIRMED',
    );

  // What was probably not understood is looked for at the same time.
  const heardLines = linesOf(section.rows, text, ctx.config.LATIN_SCRIPT, section.owner);
  const [first, found] = await Promise.all([
    section.extraction ?? extract(),
    findUnclear(run, text, heardLines.lines),
  ]);
  let raw = first;

  await updateItem(run, item.id, { currentStage: 'VALIDATING_OWNER_DATA' });
  let record = validate(raw);
  // Only doubts about what the machine wrote: what a person typed or confirmed is not questioned.
  const sure = (about: UnclearAbout, value: string | null) =>
    !!value && section.confirmed.some((x) => x.about === about && sameWords(x.value, value));
  const doubts = record.sufficient
    ? doubtsIn(record, raw, found, text, heardLines, section.rows).filter(
        (d) =>
          (!d.quote || section.machineText.includes(d.quote)) &&
          !(d.about === 'contact_number' && sure(d.about, record.contactNormalized)) &&
          !(d.about === 'owner_name' && sure(d.about, record.ownerName)) &&
          !(d.about === 'business_name' && sure(d.about, record.businessName)),
      )
    : [];
  const outcomes = await settle(run, text, doubts, section.rows, {
    contact: record.contactOriginal,
    owner_name: record.ownerName,
    business_name: record.nameProvisional ? null : record.businessName,
  });
  const changes = outcomes.filter((o) => o.settled && !o.same);
  const corrections: t.Correction[] = [];
  let again = false;
  for (const { about, quote, settled, ask } of changes) {
    if (!settled) continue;
    const to = about === 'contact_number' ? settled : corrected(quote ?? '', settled, !ask.heard);
    if (quote) {
      corrections.push({ from: quote, to, by: null });
      text = replaceWords(text, quote, to);
    }
    if (about === 'business' || about === 'passage') again = true;
    else raw = correctExtraction(raw, about, quote, to, settled);
  }
  if (changes.length) {
    // Together, so that a retry never finds the corrected words with the old details.
    await inTenant(run, async (tx) => {
      await saveCorrections(tx, section.id, corrections);
      await tx
        .update(t.ownerSections)
        .set({ extraction: again ? null : raw })
        .where(eq(t.ownerSections.id, section.id));
    });
    if (again) raw = await extract();
    record = validate(raw);
  }
  const asks = outcomes.filter((o) => !o.settled).map((o) => o.ask);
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
      contact: record.contactOriginal,
      settled:
        outcomes.some((o) => o.about === 'contact_number' && o.settled) ||
        sure('contact_number', record.contactNormalized),
      latinScript: ctx.config.LATIN_SCRIPT,
      writer: !!ctx.providers.latin,
    });
    const flags = withQuestions([...record.flags, ...heard], asks);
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
    // What was not heard clearly and the website depends on is asked first (services/unclear.ts).
    const held = asks.some((a) => a.hold);
    const warnings = [
      ...(held ? [WAITS_FOR_ANSWER] : []),
      ...(blocked ? [blocked] : []),
      ...heard.map((f) => f.message),
    ];
    await tx
      .update(t.processingJobItems)
      .set({
        businessId: business!.id,
        ...(warnings.length && { warnings }),
        ...((blocked || held) && { status: 'COMPLETED_WITH_WARNINGS' as const }),
      })
      .where(eq(t.processingJobItems.id, item.id));
    await audit(tx, job.tenantId, job.createdByUserId, 'business.created', 'business', business!.id);
  });
}
