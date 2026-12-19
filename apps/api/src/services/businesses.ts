import {
  businessDataOf,
  LIST_FIELDS,
  missingDetails,
  normalizePhone,
  openQuestions,
  placeOf,
  SINGLE_FIELDS,
  softwareInfoOf,
  softwareUnclear,
  type BusinessData,
  type BusinessDto,
  type BusinessStage,
  type MissingDetail,
  type ReviewFlag,
  type SoftwareInfo,
  type SoftwareNeed,
} from '@kenyx/shared';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { sectionText } from '../pipeline/corrections.ts';
import { nameNotConfirmed, provisionalName, tradeName, websiteReadiness } from '../pipeline/extraction.ts';
import { addVersion, currentVersion } from '../pipeline/website.ts';
import { websiteSummary } from './jobs.ts';
import { deleteAudio, purgeTranscripts, visibleTo } from './sessions.ts';
import { requestDemo, requestGeneration } from './websites.ts';

export async function loadBusiness(tx: Tx, actor: Actor, id: string) {
  const [row] = await tx
    .select({ b: t.businesses, o: t.businessOwners, w: t.websites })
    .from(t.businesses)
    .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
    .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, t.businesses.meetingSessionId))
    .leftJoin(t.websites, eq(t.websites.businessId, t.businesses.id))
    .where(and(eq(t.businesses.id, id), visibleTo(actor)));
  if (!row) throw notFound('Business');
  return row;
}

export async function businessDetail(ctx: AppContext, actor: Actor, id: string): Promise<BusinessDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, o, w } = await loadBusiness(tx, actor, id);
    const facts = await tx
      .select()
      .from(t.businessFacts)
      .where(and(eq(t.businessFacts.businessId, id), isNull(t.businessFacts.supersededAt)))
      .orderBy(asc(t.businessFacts.createdAt));
    const research = await tx.select().from(t.researchSources).where(eq(t.researchSources.businessId, id));
    const [source] = await tx
      .select({ text: t.transcripts.reviewedText, s: t.ownerSections })
      .from(t.ownerSections)
      .innerJoin(t.transcripts, eq(t.transcripts.id, t.ownerSections.transcriptId))
      .where(eq(t.ownerSections.id, o.ownerSectionId));
    const text = source && sectionText(source.text, source.s);
    const [meeting] = await tx
      .select({ title: t.meetingSessions.title })
      .from(t.meetingSessions)
      .where(eq(t.meetingSessions.id, b.meetingSessionId));
    return {
      id: b.id,
      ownerId: o.id,
      sessionId: b.meetingSessionId,
      meetingTitle: meeting?.title ?? null,
      ownerName: o.fullName,
      contactOriginal: o.contactNumberOriginal,
      contactNormalized: o.contactNumberNormalized,
      contactPublic: o.contactPublic,
      name: b.name,
      data: businessDataOf(b.structuredData),
      dataVersion: b.dataVersion,
      reviewRequired: b.reviewRequired,
      flags: b.flags,
      businessStage: b.stage,
      nameSuggestions: b.nameSuggestions,
      facts: facts.map((f) => ({
        id: f.id,
        field: f.fieldKey,
        value: f.fieldValue,
        sourceType: f.sourceType,
        quote: f.sourceQuote,
        confidence: f.confidence,
        verified: !!f.verifiedByUserId,
      })),
      research: research.map((r) => ({
        id: r.id,
        url: r.url,
        title: r.sourceTitle,
        claim: r.claim,
        field: r.fieldKey,
        confidence: r.confidence,
        conflict: r.conflictStatus,
        accepted: !!r.acceptedByUserId,
        retrievedAt: r.retrievedAt.toISOString(),
      })),
      sourceText: text || null,
      website: w ? websiteSummary(w) : null,
      software: softwareInfoOf(b.software),
    };
  });
}

/**
 * A person decides whether the business needs software. Switching to software (or both) makes demo
 * software for the current website, which stays as it is; switching to website only removes the demo
 * from the next version. The evidence from the interview is kept either way.
 *
 * `asked`: the answer to the one question put to the person who ran the meeting when the interview
 * was unclear (see softwareUnclear). Accepted only while that question is open, so it can be answered
 * once and never overrides a choice a person already made.
 */
export async function setSoftwareNeed(
  ctx: AppContext,
  actor: Actor,
  id: string,
  need: SoftwareNeed,
  { asked = false }: { asked?: boolean } = {},
): Promise<{ jobId: string | null }> {
  const queue = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, w } = await loadBusiness(tx, actor, id);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    if (asked) {
      // Locked, so that two answers at the same time cannot both be taken.
      const [row] = await tx
        .select({ software: t.businesses.software })
        .from(t.businesses)
        .where(eq(t.businesses.id, id))
        .for('update');
      if (!softwareUnclear(softwareInfoOf(row?.software))) {
        throw conflict('ALREADY_ANSWERED', 'This has already been decided for this business.');
      }
    }
    const before = b.software;
    const software: SoftwareInfo = {
      need,
      confidence: before?.confidence ?? null,
      evidence: before?.evidence ?? [],
      source: 'admin',
      requirements: before?.requirements ?? null,
    };
    await tx.update(t.businesses).set({ software }).where(eq(t.businesses.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'business.software_need_changed', 'business', id, {
      from: before?.need ?? null,
      to: need,
      ...(asked && { asked: true }),
    });
    const version = w ? await currentVersion(tx, w.id) : undefined;
    if (!w || !version) return false;
    if (need === 'website') {
      if (version.websiteSpecification.demo_app) {
        const { demo_app: _removed, ...spec } = version.websiteSpecification;
        void _removed;
        await addVersion(tx, w.id, {
          spec,
          assets: version.assets,
          dataVersion: version.dataVersion,
          warnings: version.warnings,
          source: 'DEMO',
          jobId: null,
        });
      }
      return false;
    }
    return !version.websiteSpecification.demo_app;
  });
  return { jobId: queue ? await requestDemo(ctx, actor, id) : null };
}

/**
 * The answers to the details a website needs and nobody said in the meeting (see missingDetails),
 * typed by the person who ran it. Only fields that are still missing are taken, and each is stored as
 * a fact typed by that person, never as something heard. A name made of the answer is used when the
 * name was not said either, flagged for confirmation like every such name. The website (and demo
 * software, when the owner needs it) is then made as usual.
 */
export async function addDetails(
  ctx: AppContext,
  actor: Actor,
  id: string,
  values: Partial<Record<MissingDetail['field'], string>>,
): Promise<{ jobId: string | null }> {
  const ready = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, o, w } = await loadBusiness(tx, actor, id);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    // Locked, so that two answers at the same time cannot both be taken.
    const [row] = await tx
      .select({ data: t.businesses.structuredData })
      .from(t.businesses)
      .where(eq(t.businesses.id, id))
      .for('update');
    const before = businessDataOf(row?.data);
    const asked = missingDetails(before);
    if (w || !asked.length) {
      throw conflict('ALREADY_ANSWERED', 'These details have already been added for this business.');
    }
    const data: BusinessData = { ...before };
    const changed: string[] = [];
    for (const { field } of asked) {
      const value = values[field]?.replace(/\s+/g, ' ').trim();
      if (!value) throw badRequest('Answer each question to continue.', 'DETAILS_REQUIRED');
      data[field] = value;
      changed.push(field);
      await recordEdit(tx, actor, id, field, [value]);
    }
    const { name, flags } = nameWhenNone(
      { name: b.name, stage: b.stage, owner: o.fullName },
      data,
      b.flags.filter((f) => !f.field || !changed.includes(f.field)),
    );
    await tx
      .update(t.businesses)
      .set({
        name,
        structuredData: data,
        description: data.description,
        industry: data.industry,
        flags,
        reviewRequired: flags.length > 0,
        dataVersion: b.dataVersion + 1,
      })
      .where(eq(t.businesses.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'business.details_added', 'business', id, {
      fields: changed.join(','),
    });
    // Something else may still be asked first (services/unclear.ts); its answer makes the website.
    const held = openQuestions(flags).some((q) => q.hold);
    return !held && !websiteReadiness(name ?? (b.stage !== 'existing' ? 'New business' : null), data);
  });
  // Without a text provider the details stay saved and the website can be made later.
  if (!ready || !ctx.providers.text) return { jobId: null };
  return { jobId: await requestGeneration(ctx, actor, id, null) };
}

/** A running business without a name gets one made of its facts, flagged until a person confirms it. */
export function nameWhenNone(
  b: { name: string | null; stage: BusinessStage; owner: string | null },
  data: BusinessData,
  flags: ReviewFlag[],
): { name: string | null; flags: ReviewFlag[] } {
  const name = b.name || b.stage !== 'existing' ? null : (provisionalName(b.owner, data) ?? tradeName(data));
  if (!name) return { name: b.name, flags };
  return { name, flags: [...flags.filter((f) => f.field !== 'business_name'), nameNotConfirmed(name)] };
}

export interface BusinessPatch {
  dataVersion: number;
  name?: string | null;
  data?: BusinessData;
  /** The reviewer has checked every warning. */
  confirmReview?: boolean;
}

/** Replaces the recorded facts of one field with what a person entered. */
export async function recordEdit(tx: Tx, actor: Actor, businessId: string, field: string, values: string[]) {
  const f = t.businessFacts;
  await tx
    .update(f)
    .set({ supersededAt: new Date() })
    .where(and(eq(f.businessId, businessId), eq(f.fieldKey, field), isNull(f.supersededAt)));
  if (!values.length) return;
  await tx.insert(f).values(
    values.map((fieldValue) => ({
      tenantId: actor.tenantId,
      businessId,
      fieldKey: field,
      fieldValue,
      sourceType: 'operator_edit' as const,
      sourceReference: `user:${actor.userId}`,
      confidence: 'confirmed',
      verifiedByUserId: actor.userId,
    })),
  );
}

export async function updateBusiness(
  ctx: AppContext,
  actor: Actor,
  id: string,
  patch: BusinessPatch,
): Promise<void> {
  const renamed = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, w } = await loadBusiness(tx, actor, id);
    if (b.dataVersion !== patch.dataVersion) {
      throw conflict(
        'BUSINESS_CHANGED',
        'This business was changed elsewhere. Reload to see the latest data.',
      );
    }
    const name = patch.name === undefined ? b.name : patch.name?.trim() || null;
    const data = patch.data ?? b.structuredData;
    const changed: string[] = [];
    if (name !== b.name) {
      changed.push('business_name');
      await recordEdit(tx, actor, id, 'business_name', name ? [name] : []);
    }
    for (const f of SINGLE_FIELDS) {
      if (data[f] !== b.structuredData[f]) {
        changed.push(f);
        await recordEdit(tx, actor, id, f, data[f] ? [data[f]] : []);
      }
    }
    for (const f of LIST_FIELDS) {
      if (JSON.stringify(data[f]) !== JSON.stringify(b.structuredData[f])) {
        changed.push(f);
        await recordEdit(tx, actor, id, f, data[f]);
      }
    }
    // A corrected field no longer needs its warning; confirming clears the rest.
    const flags: ReviewFlag[] = patch.confirmReview
      ? []
      : b.flags.filter((f) => !f.field || !changed.includes(f.field));
    if (patch.confirmReview) {
      if (!name) throw badRequest('Add the business name before confirming.', 'NAME_REQUIRED');
      await tx
        .update(t.businessFacts)
        .set({ verifiedByUserId: actor.userId })
        .where(and(eq(t.businessFacts.businessId, id), isNull(t.businessFacts.supersededAt)));
      await tx
        .update(t.businessOwners)
        .set({ reviewStatus: 'REVIEWED' })
        .where(eq(t.businessOwners.id, b.businessOwnerId));
    }
    await tx
      .update(t.businesses)
      .set({
        name,
        structuredData: data,
        area: placeOf(data.locations),
        description: data.description,
        industry: data.industry,
        flags,
        reviewRequired: flags.length > 0,
        dataVersion: b.dataVersion + (changed.length ? 1 : 0),
      })
      .where(eq(t.businesses.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'business.updated', 'business', id, {
      fields: changed.join(','),
      confirmed: !!patch.confirmReview,
    });
    // The real name of a business whose name was not said: its website is rebuilt under it.
    return !!w && changed.includes('business_name') && b.flags.some((f) => f.code === 'NAME_NOT_CONFIRMED');
  });
  if (renamed && ctx.providers.text) {
    // A regeneration already running, or a missing provider, leaves the site stale for a manual retry.
    await requestGeneration(ctx, actor, id, null).catch((err: unknown) =>
      ctx.log.warn({ err, businessId: id }, 'regeneration after renaming was not started'),
    );
  }
}

export async function ownerDetail(ctx: AppContext, actor: Actor, id: string) {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { o, b } = await loadByOwner(tx, actor, id);
    return {
      id: o.id,
      businessId: b.id,
      fullName: o.fullName,
      contactOriginal: o.contactNumberOriginal,
      contactNormalized: o.contactNumberNormalized,
      contactPublic: o.contactPublic,
      reviewStatus: o.reviewStatus,
    };
  });
}

async function loadByOwner(tx: Tx, actor: Actor, ownerId: string) {
  const [row] = await tx
    .select({ id: t.businesses.id })
    .from(t.businesses)
    .where(and(eq(t.businesses.businessOwnerId, ownerId), eq(t.businesses.tenantId, actor.tenantId)));
  if (!row) throw notFound('Business owner');
  return loadBusiness(tx, actor, row.id);
}

export interface OwnerPatch {
  fullName?: string | null;
  contactNumber?: string | null;
  contactPublic?: boolean;
}

export async function updateOwner(
  ctx: AppContext,
  actor: Actor,
  ownerId: string,
  patch: OwnerPatch,
): Promise<void> {
  await ctx.db.tenant(actor.tenantId, (tx) => changeOwner(ctx, tx, actor, ownerId, patch));
}

/** The same within a transaction of the caller */
export async function changeOwner(
  ctx: AppContext,
  tx: Tx,
  actor: Actor,
  ownerId: string,
  patch: OwnerPatch,
): Promise<void> {
  const { b, o, w } = await loadByOwner(tx, actor, ownerId);
  const changed: string[] = [];
  let { contactNumberOriginal, contactNumberNormalized } = o;
  if (patch.contactNumber !== undefined) {
    const typed = patch.contactNumber?.trim() || null;
    const normalized = typed ? normalizePhone(typed, ctx.config.DEFAULT_PHONE_REGION) : null;
    if (typed && !normalized) {
      throw badRequest('This is not a valid phone number. Leave it blank if there is none.', 'INVALID_PHONE');
    }
    if (normalized !== contactNumberNormalized || typed === null) {
      contactNumberOriginal = typed;
      contactNumberNormalized = normalized;
    }
    changed.push('contact_number');
  }
  const contactPublic = (patch.contactPublic ?? o.contactPublic) && !!contactNumberNormalized;
  if (patch.contactPublic && !contactNumberNormalized) {
    throw badRequest('There is no valid contact number to show on the website.', 'NO_CONTACT');
  }
  const fullName = patch.fullName === undefined ? o.fullName : patch.fullName?.trim() || null;
  if (fullName !== o.fullName) {
    changed.push('owner_name');
    await recordEdit(tx, actor, b.id, 'owner_name', fullName ? [fullName] : []);
  }
  await tx
    .update(t.businessOwners)
    .set({ fullName, contactNumberOriginal, contactNumberNormalized, contactPublic })
    .where(eq(t.businessOwners.id, ownerId));

  const flags = b.flags.filter((f) => !f.field || !changed.includes(f.field));
  if (flags.length !== b.flags.length) {
    await tx
      .update(t.businesses)
      .set({ flags, reviewRequired: flags.length > 0 })
      .where(eq(t.businesses.id, b.id));
  }

  // Contact details are placed by the server, so changing them needs a new version but no AI.
  const phone = contactPublic ? contactNumberNormalized : null;
  const version = w && (await currentVersion(tx, w.id));
  if (w && version && version.websiteSpecification.contact.phone !== phone) {
    await addVersion(tx, w.id, {
      spec: { ...version.websiteSpecification, contact: { phone } },
      assets: version.assets,
      dataVersion: version.dataVersion,
      warnings: version.warnings,
      source: 'CONTACT',
      jobId: null,
    });
  }
  await audit(tx, actor.tenantId, actor.userId, 'owner.updated', 'business_owner', ownerId, {
    fields: changed.join(','),
    contactPublic,
  });
}

/** Accepts or rejects one public finding. Accepted findings are used from the next generation on. */
export async function decideResearch(
  ctx: AppContext,
  actor: Actor,
  businessId: string,
  sourceId: string,
  accepted: boolean,
): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b } = await loadBusiness(tx, actor, businessId);
    const [source] = await tx
      .update(t.researchSources)
      .set({ acceptedByUserId: accepted ? actor.userId : null })
      .where(and(eq(t.researchSources.id, sourceId), eq(t.researchSources.businessId, businessId)))
      .returning();
    if (!source) throw notFound('Research source');
    const f = t.businessFacts;
    await tx
      .delete(f)
      .where(and(eq(f.businessId, businessId), eq(f.sourceReference, `research:${sourceId}`)));
    if (accepted) {
      await tx.insert(f).values({
        tenantId: actor.tenantId,
        businessId,
        fieldKey: source.fieldKey,
        fieldValue: source.claim,
        sourceType: 'public_research',
        sourceReference: `research:${sourceId}`,
        confidence: source.confidence,
        verifiedByUserId: actor.userId,
      });
    }
    await tx
      .update(t.businesses)
      .set({ dataVersion: b.dataVersion + 1 })
      .where(eq(t.businesses.id, businessId));
    await audit(tx, actor.tenantId, actor.userId, 'research.decided', 'business', businessId, { accepted });
  });
}

/**
 * Deletes a business with its website and images. When it was the meeting's last business,
 * the private audio and transcript are removed too instead of being left behind.
 */
export async function deleteBusiness(
  ctx: AppContext,
  actor: Actor,
  id: string,
): Promise<{ privateRecordsRemoved: boolean }> {
  const { sessionId, files, last } = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, w } = await loadBusiness(tx, actor, id);
    if (w && w.publishedVersion !== null) throw conflict('WEBSITE_PUBLISHED', 'Unpublish the website first.');
    const [active] = await tx
      .select({ id: t.processingJobs.id })
      .from(t.processingJobs)
      .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, t.processingJobs.meetingSessionId))
      .where(and(eq(t.meetingSessions.id, b.meetingSessionId), eq(t.processingJobs.status, 'RUNNING')));
    if (active) throw conflict('MEETING_BUSY', 'Wait until processing has finished.');
    const files = await tx
      .select({ key: t.generatedAssets.storageKey })
      .from(t.generatedAssets)
      .where(eq(t.generatedAssets.businessId, id));
    await tx.delete(t.businessOwners).where(eq(t.businessOwners.id, b.businessOwnerId));
    await audit(tx, actor.tenantId, actor.userId, 'business.deleted', 'business', id);
    const [left] = await tx
      .select({ n: count() })
      .from(t.businesses)
      .where(eq(t.businesses.meetingSessionId, b.meetingSessionId));
    return { sessionId: b.meetingSessionId, files, last: left!.n === 0 };
  });
  for (const f of files) if (f.key) await ctx.storage.delete(f.key);
  if (last) {
    await deleteAudio(ctx, actor, sessionId);
    await ctx.db.tenant(actor.tenantId, async (tx) => {
      const rows = await tx
        .select({ id: t.transcripts.id })
        .from(t.transcripts)
        .where(eq(t.transcripts.meetingSessionId, sessionId));
      await purgeTranscripts(
        tx,
        rows.map((r) => r.id),
      );
    });
  }
  return { privateRecordsRemoved: last };
}
