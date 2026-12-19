import { createHash, createHmac, randomUUID } from 'node:crypto';
import {
  DEMO_ENTRY_PAGE,
  demoPages,
  phoneLabel,
  suggestedItems,
  type AssetDto,
  type AuditDto,
  type PublishingDto,
  type PublishingStage,
  type ReviewFlag,
  type ShareLinkDto,
  type UsageDto,
  type WebsiteDto,
  type WebsiteSpec,
} from '@kenyx/shared';
import { renderAppPage, renderSitePage, type UsedDesign } from '@kenyx/site';
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql, sum } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, conflict, notFound } from '../errors.ts';
import { photosFailure, photosNeverMade } from '../failures.ts';
import { missingPhotos } from '../pipeline/checks.ts';
import { wantsDemo } from '../pipeline/demo.ts';
import { HEARD_NUMBER } from '../pipeline/heard.ts';
import { refreshSoftware } from '../pipeline/software.ts';
import { currentVersion } from '../pipeline/website.ts';
import { NAME_NOT_CONFIRMED, websiteReadiness } from '../pipeline/extraction.ts';
import { loadBusiness } from './businesses.ts';
import { websiteSummary } from './jobs.ts';
import { visibleTo } from './sessions.ts';

type Website = typeof t.websites.$inferSelect;

async function loadWebsite(tx: Tx, actor: Actor, id: string, lock = false) {
  const query = tx
    .select({ w: t.websites, b: t.businesses })
    .from(t.websites)
    .innerJoin(t.businesses, eq(t.businesses.id, t.websites.businessId))
    .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, t.businesses.meetingSessionId))
    .where(and(eq(t.websites.id, id), visibleTo(actor)));
  const [row] = await (lock ? query.for('update', { of: t.websites }) : query);
  if (!row) throw notFound('Website');
  return row;
}

const publicUrl = (ctx: AppContext, w: Website) =>
  w.publishedVersion === null ? null : `${ctx.config.APP_BASE_URL.replace(/\/$/, '')}/sites/${w.slug}`;

/** Flags that say the contact number may be wrong. */
const UNSURE_NUMBER = new Set(['CHECK_CONTACT', HEARD_NUMBER]);

/** The owner's number in E.164 for sending them the website, only when nobody is asked to check it. */
function ownerPhone(phone: string | null, flags: ReviewFlag[]): string | null {
  if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) return null;
  return flags.some((f) => UNSURE_NUMBER.has(f.code)) ? null : phone;
}

/** What still stands between the current version and approval. */
async function blockersFor(tx: Tx, w: Website, b: typeof t.businesses.$inferSelect): Promise<string[]> {
  const blockers: string[] = [];
  const version = await currentVersion(tx, w.id);
  if (!version) return ['The website has not been generated yet.'];
  if (b.status !== 'ACTIVE') blockers.push('A newer transcript version replaced this business.');
  if (b.reviewRequired) blockers.push('Check and confirm the business details first.');
  if (version.dataVersion !== b.dataVersion) {
    blockers.push('The business details changed after this version was made. Regenerate the website.');
  }
  const [job] = await tx
    .select({ id: t.processingJobs.id })
    .from(t.processingJobs)
    .where(
      and(eq(t.processingJobs.businessId, b.id), inArray(t.processingJobs.status, ['QUEUED', 'RUNNING'])),
    );
  if (job) blockers.push('The website is being regenerated.');
  return blockers;
}

/**
 * The designs of the tenant's most recent websites (newest first), each with its industry and
 * whether it belongs to the same meeting, so a new website can be made to look different.
 */
export async function recentDesigns(
  tx: Tx,
  tenantId: string,
  exceptBusinessId: string,
  meetingSessionId: string,
  limit = 20,
): Promise<UsedDesign[]> {
  const rows = await tx
    .select({ spec: t.websiteVersions.websiteSpecification, sessionId: t.businesses.meetingSessionId })
    .from(t.websites)
    .innerJoin(
      t.websiteVersions,
      and(
        eq(t.websiteVersions.websiteId, t.websites.id),
        eq(t.websiteVersions.version, t.websites.contentVersion),
      ),
    )
    .innerJoin(t.businesses, eq(t.businesses.id, t.websites.businessId))
    .where(and(eq(t.websites.tenantId, tenantId), ne(t.websites.businessId, exceptBusinessId)))
    .orderBy(desc(t.websiteVersions.createdAt))
    .limit(limit);
  return rows.flatMap((r, recency) =>
    r.spec.design
      ? [
          {
            design: r.spec.design,
            template: r.spec.theme.template_key,
            sameMeeting: r.sessionId === meetingSessionId,
            recency,
          },
        ]
      : [],
  );
}

export async function websiteDetail(ctx: AppContext, actor: Actor, id: string): Promise<WebsiteDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w, b } = await loadWebsite(tx, actor, id);
    const version = await currentVersion(tx, id);
    const assetIds = Object.values(version?.assets ?? {});
    // In the version's order (the plan's pictures, then products as a visitor meets them), however the
    // images were made, side by side or one after another.
    const assets = assetIds.length
      ? (await tx.select().from(t.generatedAssets).where(inArray(t.generatedAssets.id, assetIds))).sort(
          (a, b) => assetIds.indexOf(a.id) - assetIds.indexOf(b.id),
        )
      : [];
    const [job] = await tx
      .select({ id: t.processingJobs.id })
      .from(t.processingJobs)
      .where(
        and(eq(t.processingJobs.businessId, b.id), inArray(t.processingJobs.status, ['QUEUED', 'RUNNING'])),
      );
    const [owner] = await tx
      .select({ phone: t.businessOwners.contactNumberNormalized })
      .from(t.businessOwners)
      .where(eq(t.businessOwners.id, b.businessOwnerId));
    return {
      ...websiteSummary(w),
      ownerPhone: ownerPhone(owner?.phone ?? null, b.flags),
      businessId: b.id,
      businessName: b.name,
      sessionId: b.meetingSessionId,
      templateKey: w.templateKey,
      pages: (version?.websiteSpecification.pages ?? []).map((p) => ({
        slug: p.slug,
        navLabel: p.nav_label,
        seoTitle: p.seo_title,
        seoDescription: p.seo_description,
        sections: p.sections.map((s) => s.type),
      })),
      assets: assets.map((a): AssetDto => ({
        id: a.id,
        key: a.assetKey,
        status: a.status,
        alt: a.altText,
        purpose: a.purpose,
        url: a.status === 'READY' ? `/api/assets/${a.id}` : null,
        error: a.safeErrorMessage,
      })),
      blockers: await blockersFor(tx, w, b),
      photos: (() => {
        const failed = assets.filter((a) => a.status === 'FAILED');
        const missing = version ? photosMissing(ctx, b, version) : 0;
        const why =
          photosFailure(failed.map((a) => a.safeErrorMessage)) ?? (missing ? photosNeverMade(missing) : null);
        return why ? { failed: failed.length, ...(missing ? { missing } : {}), ...why } : null;
      })(),
      warnings: version?.warnings ?? [],
      suggested: version ? suggestedItems(version.websiteSpecification) : [],
      contentStale: !!version && version.dataVersion !== b.dataVersion,
      reviewNote: w.reviewNote,
      approvedAt: w.approvedAt?.toISOString() ?? null,
      publishedAt: w.publishedAt?.toISOString() ?? null,
      publicUrl: publicUrl(ctx, w),
      activeJobId: job?.id ?? null,
    };
  });
}

export async function websiteForBusiness(
  ctx: AppContext,
  actor: Actor,
  businessId: string,
): Promise<WebsiteDto> {
  const id = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w } = await loadBusiness(tx, actor, businessId);
    if (!w) throw notFound('Website');
    return w.id;
  });
  return websiteDetail(ctx, actor, id);
}

/** Queues a new website or a single new image. Only one such job runs per business. */
export async function requestGeneration(
  ctx: AppContext,
  actor: Actor,
  businessId: string,
  assetKey: string | null,
): Promise<string> {
  if (!assetKey && !ctx.providers.text) {
    throw new AppError(503, 'TEXT_AI_NOT_CONFIGURED', 'The AI text provider is not set up on the server.');
  }
  if (assetKey && !ctx.providers.image) {
    throw new AppError(503, 'IMAGE_NOT_CONFIGURED', 'The image provider is not set up on the server.');
  }
  return ctx.db.tenant(actor.tenantId, (tx) => queueGeneration(tx, actor, businessId, assetKey));
}

/** The same within a transaction of the caller, so that an edit and its new website are saved together. */
export async function queueGeneration(
  tx: Tx,
  actor: Actor,
  businessId: string,
  assetKey: string | null,
): Promise<string> {
  const { b, w } = await loadBusiness(tx, actor, businessId);
  // A business being started may have no name yet: it gets suggested names, as in the meeting.
  const blocked = websiteReadiness(
    b.name ?? (b.stage !== 'existing' ? 'New business' : null),
    b.structuredData,
  );
  if (blocked) throw conflict('NOT_ENOUGH_DATA', blocked);
  if (b.status !== 'ACTIVE') throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
  if (assetKey && (!w || !(await currentVersion(tx, w.id))?.assets[assetKey])) throw notFound('Image');
  const j = t.processingJobs;
  const [busy] = await tx
    .select({ id: j.id })
    .from(j)
    .where(
      and(
        inArray(j.status, ['QUEUED', 'RUNNING']),
        or(
          eq(j.businessId, businessId),
          and(eq(j.meetingSessionId, b.meetingSessionId), eq(j.kind, 'MEETING')),
        ),
      ),
    );
  if (busy) throw conflict('ALREADY_GENERATING', 'This website is already being generated.');
  const [job] = await tx
    .insert(j)
    .values({
      tenantId: actor.tenantId,
      kind: assetKey ? 'IMAGE' : 'WEBSITE',
      meetingSessionId: b.meetingSessionId,
      businessId,
      assetKey,
      idempotencyKey: `regenerate:${randomUUID()}`,
      createdByUserId: actor.userId,
    })
    .returning({ id: j.id });
  await audit(tx, actor.tenantId, actor.userId, 'website.regeneration_requested', 'business', businessId, {
    image: assetKey,
  });
  return job!.id;
}

/** Products of this version that never got a photo although they can have one now; 0 without a provider. */
const photosMissing = (
  ctx: AppContext,
  b: { stage: string },
  version: { websiteSpecification: WebsiteSpec; assets: Record<string, string> },
): number =>
  ctx.providers.image
    ? missingPhotos(version.websiteSpecification, {
        max: ctx.config.PRODUCT_IMAGE_MAX,
        idea: b.stage === 'idea',
        taken: Object.keys(version.assets),
      }).pictures.length
    : 0;

/**
 * Queues the photos of the current version that could not be made or never were, all in one job: only the image
 * step runs again, never the content. The website stays as it is until a photo is made.
 */
export async function requestPhotos(ctx: AppContext, actor: Actor, businessId: string): Promise<string> {
  if (!ctx.providers.image) {
    throw new AppError(503, 'IMAGE_NOT_CONFIGURED', 'The image provider is not set up on the server.');
  }
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, w } = await loadBusiness(tx, actor, businessId);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    const version = w && (await currentVersion(tx, w.id));
    const ids = Object.values(version?.assets ?? {});
    const failed = ids.length
      ? await tx
          .select({ id: t.generatedAssets.id })
          .from(t.generatedAssets)
          .where(and(inArray(t.generatedAssets.id, ids), eq(t.generatedAssets.status, 'FAILED')))
      : [];
    const missing = version ? photosMissing(ctx, b, version) : 0;
    if (!failed.length && !missing)
      throw conflict('NO_FAILED_PHOTOS', 'Every photo of this website was made.');
    const j = t.processingJobs;
    const [busy] = await tx
      .select({ id: j.id })
      .from(j)
      .where(
        and(
          inArray(j.status, ['QUEUED', 'RUNNING']),
          or(
            eq(j.businessId, businessId),
            and(eq(j.meetingSessionId, b.meetingSessionId), eq(j.kind, 'MEETING')),
          ),
        ),
      );
    if (busy) throw conflict('ALREADY_GENERATING', 'This website is already being generated.');
    const [job] = await tx
      .insert(j)
      .values({
        tenantId: actor.tenantId,
        kind: 'IMAGE',
        meetingSessionId: b.meetingSessionId,
        businessId,
        assetKey: null,
        idempotencyKey: `photos:${randomUUID()}`,
        createdByUserId: actor.userId,
      })
      .returning({ id: j.id });
    await audit(tx, actor.tenantId, actor.userId, 'website.photos_requested', 'business', businessId, {
      photos: failed.length + missing,
    });
    return job!.id;
  });
}

/**
 * Queues demo software for the current website version, which stays as it is. Only for a business
 * marked as needing software, and only one job per business at a time.
 */
export async function requestDemo(ctx: AppContext, actor: Actor, businessId: string): Promise<string> {
  if (!ctx.providers.text) {
    throw new AppError(503, 'TEXT_AI_NOT_CONFIGURED', 'The AI text provider is not set up on the server.');
  }
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { b, w } = await loadBusiness(tx, actor, businessId);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    if (!wantsDemo(await refreshSoftware(tx, businessId))) {
      throw conflict('NO_SOFTWARE_NEED', 'Mark this business as needing software first.');
    }
    if (!w || !(await currentVersion(tx, w.id))) {
      throw conflict('INVALID_STATE', 'The website has not been generated yet.');
    }
    const j = t.processingJobs;
    const [busy] = await tx
      .select({ id: j.id })
      .from(j)
      .where(
        and(
          inArray(j.status, ['QUEUED', 'RUNNING']),
          or(
            eq(j.businessId, businessId),
            and(eq(j.meetingSessionId, b.meetingSessionId), eq(j.kind, 'MEETING')),
          ),
        ),
      );
    if (busy) throw conflict('ALREADY_GENERATING', 'This website is already being generated.');
    const [job] = await tx
      .insert(j)
      .values({
        tenantId: actor.tenantId,
        kind: 'DEMO',
        meetingSessionId: b.meetingSessionId,
        businessId,
        idempotencyKey: `demo:${randomUUID()}`,
        createdByUserId: actor.userId,
      })
      .returning({ id: j.id });
    await audit(tx, actor.tenantId, actor.userId, 'website.demo_requested', 'business', businessId);
    return job!.id;
  });
}

// ---------- Review and publishing ----------

export async function approveWebsite(
  ctx: AppContext,
  actor: Actor,
  id: string,
  version: number,
): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w, b } = await loadWebsite(tx, actor, id, true);
    if (w.contentVersion !== version) {
      throw conflict('VERSION_CHANGED', 'A newer version exists. Review it before approving.');
    }
    const blockers = await blockersFor(tx, w, b);
    if (blockers.length) throw new AppError(409, 'APPROVAL_BLOCKED', blockers.join(' '), { blockers });
    await tx
      .update(t.websites)
      .set({
        status: w.publishedVersion === version ? 'PUBLISHED' : 'APPROVED',
        approvedVersion: version,
        approvedByUserId: actor.userId,
        approvedAt: new Date(),
        reviewNote: null,
      })
      .where(eq(t.websites.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'website.approved', 'website', id, { version });
  });
}

export async function requestChanges(ctx: AppContext, actor: Actor, id: string, note: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w } = await loadWebsite(tx, actor, id, true);
    if (!w.contentVersion) throw conflict('INVALID_STATE', 'The website has not been generated yet.');
    await tx
      .update(t.websites)
      .set({
        status: 'CHANGES_REQUESTED',
        reviewNote: note,
        // Withdraws approval of this version only. An older published version stays online.
        approvedVersion: w.approvedVersion === w.contentVersion ? null : w.approvedVersion,
      })
      .where(eq(t.websites.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'website.changes_requested', 'website', id);
  });
}

export async function setSlug(ctx: AppContext, actor: Actor, id: string, slug: string): Promise<void> {
  // Slugs are unique across tenants, which row-level security would hide.
  const [taken] = await ctx.db.system
    .select({ id: t.websites.id })
    .from(t.websites)
    .where(eq(t.websites.slug, slug));
  if (taken && taken.id !== id) throw conflict('SLUG_TAKEN', 'This web address is already in use.');
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w } = await loadWebsite(tx, actor, id, true);
    if (w.publishedVersion !== null && w.slug !== slug) {
      throw conflict('WEBSITE_PUBLISHED', 'Unpublish the website before changing its address.');
    }
    await tx.update(t.websites).set({ slug }).where(eq(t.websites.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'website.slug_changed', 'website', id, { slug });
  });
}

/** Puts the approved version online, and nothing else. */
export async function publishWebsite(ctx: AppContext, actor: Actor, id: string): Promise<string> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w, b } = await loadWebsite(tx, actor, id, true);
    if (w.approvedVersion === null || w.approvedVersion !== w.contentVersion) {
      throw conflict('NOT_APPROVED', 'Approve the current version before publishing.');
    }
    const blockers = await blockersFor(tx, w, b);
    if (blockers.length) throw new AppError(409, 'PUBLISHING_BLOCKED', blockers.join(' '), { blockers });
    const published = {
      status: 'PUBLISHED',
      publishedVersion: w.approvedVersion,
      publishedAt: new Date(),
    } as const;
    await tx.update(t.websites).set(published).where(eq(t.websites.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'website.published', 'website', id, {
      version: w.approvedVersion,
    });
    return publicUrl(ctx, { ...w, ...published })!;
  });
}

export async function unpublishWebsite(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w } = await loadWebsite(tx, actor, id, true);
    if (w.publishedVersion === null) throw conflict('NOT_PUBLISHED', 'This website is not published.');
    await tx
      .update(t.websites)
      .set({
        publishedVersion: null,
        publishedAt: null,
        status: w.status === 'PUBLISHED' ? 'UNPUBLISHED' : w.status,
      })
      .where(eq(t.websites.id, id));
    await audit(tx, actor.tenantId, actor.userId, 'website.unpublished', 'website', id);
  });
}

// ---------- Links sent to the owner ----------

/** How long a link to an unpublished version keeps working. */
export const SHARE_DAYS = 7;

/**
 * A share's token is derived from its id with the server secret, so the same link can be sent again
 * while only a hash of it is stored. The id is random and never leaves the server.
 */
const shareToken = (ctx: AppContext, shareId: string) =>
  createHmac('sha256', ctx.config.AUTH_SECRET).update(`website-share:${shareId}`).digest('base64url');
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const SHARE_TOKEN = /^[\w-]{43}$/;

/** The address to send the owner: the public one once published, otherwise a link to this exact version. */
export async function shareWebsite(ctx: AppContext, actor: Actor, id: string): Promise<ShareLinkDto> {
  const base = ctx.config.APP_BASE_URL.replace(/\/$/, '');
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const { w } = await loadWebsite(tx, actor, id, true);
    // The demo software, when the version the link shows has one, opens under the same link.
    const demo = (url: string, spec: WebsiteSpec | undefined) =>
      spec?.demo_app ? { demoUrl: `${url}/app/${DEMO_ENTRY_PAGE}` } : {};
    const published = publicUrl(ctx, w);
    if (published) {
      await audit(tx, actor.tenantId, actor.userId, 'website.shared', 'website', id, { kind: 'published' });
      const [live] = await tx
        .select({ spec: t.websiteVersions.websiteSpecification })
        .from(t.websiteVersions)
        .where(and(eq(t.websiteVersions.websiteId, id), eq(t.websiteVersions.version, w.publishedVersion!)));
      return { url: published, expiresAt: null, kind: 'published', ...demo(published, live?.spec) };
    }
    const version = await currentVersion(tx, id);
    if (!version) throw conflict('INVALID_STATE', 'The website has not been generated yet.');
    const s = t.websiteShares;
    const [open] = await tx
      .select()
      .from(s)
      .where(
        and(
          eq(s.websiteId, id),
          eq(s.version, version.version),
          isNull(s.revokedAt),
          gt(s.expiresAt, sql`now() + interval '1 day'`),
        ),
      )
      .orderBy(desc(s.expiresAt))
      .limit(1);
    let share = open;
    if (!share) {
      const shareId = randomUUID();
      [share] = await tx
        .insert(s)
        .values({
          id: shareId,
          tenantId: actor.tenantId,
          websiteId: id,
          version: version.version,
          tokenHash: tokenHash(shareToken(ctx, shareId)),
          createdBy: actor.userId,
          expiresAt: new Date(Date.now() + SHARE_DAYS * 86_400_000),
        })
        .returning();
    }
    await audit(tx, actor.tenantId, actor.userId, 'website.shared', 'website', id, {
      kind: 'share',
      version: version.version,
      reused: !!open,
    });
    const url = `${base}/s/${shareToken(ctx, share!.id)}`;
    return {
      url,
      expiresAt: share!.expiresAt.toISOString(),
      kind: 'share',
      ...demo(url, version.websiteSpecification),
    };
  });
}

/** Stops every link to this website that still works. */
export async function revokeShares(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  await ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadWebsite(tx, actor, id, true);
    const s = t.websiteShares;
    const revoked = await tx
      .update(s)
      .set({ revokedAt: new Date() })
      .where(and(eq(s.websiteId, id), isNull(s.revokedAt)))
      .returning({ id: s.id });
    await audit(tx, actor.tenantId, actor.userId, 'website.share_revoked', 'website', id, {
      links: revoked.length,
    });
  });
}

/** A share link that no longer works: expired, revoked, or of a website that is gone. */
export class ShareGone extends AppError {
  constructor() {
    super(410, 'SHARE_GONE', 'This link has expired. Ask for a new one.');
  }
}

/** The one lookup by share token, and only the version it was made for. */
async function sharedVersion(ctx: AppContext, token: string) {
  if (!SHARE_TOKEN.test(token)) throw notFound('Link');
  const s = t.websiteShares;
  const [row] = await ctx.db.system
    .select({ share: s, v: t.websiteVersions })
    .from(s)
    .innerJoin(
      t.websiteVersions,
      and(eq(t.websiteVersions.websiteId, s.websiteId), eq(t.websiteVersions.version, s.version)),
    )
    .where(eq(s.tokenHash, tokenHash(token)));
  if (!row) throw notFound('Link');
  if (row.share.revokedAt || row.share.expiresAt <= new Date()) throw new ShareGone();
  return { tenantId: row.share.tenantId, v: row.v };
}

export async function renderShared(ctx: AppContext, token: string, page: string): Promise<string> {
  const { tenantId, v } = await sharedVersion(ctx, token);
  if (!v.websiteSpecification.pages.some((p) => p.slug === page)) throw notFound('Page');
  const ready = await ctx.db.tenant(tenantId, (tx) => readyAssets(tx, v.assets));
  // No public origin: a preview is not to be indexed.
  return renderSitePage({
    spec: v.websiteSpecification,
    page,
    basePath: `/s/${token}`,
    assetUrl: (k) => {
      const asset = v.assets[k];
      return asset && ready.has(asset) ? `/s/${token}/images/${k}/${v.version}.webp` : null;
    },
  });
}

export async function readSharedImage(ctx: AppContext, token: string, assetKey: string): Promise<Buffer> {
  const { tenantId, v } = await sharedVersion(ctx, token);
  const assetId = v.assets[assetKey];
  if (!assetId) throw notFound('Image');
  const key = await ctx.db.tenant(tenantId, async (tx) => {
    const [a] = await tx
      .select({ key: t.generatedAssets.storageKey })
      .from(t.generatedAssets)
      .where(and(eq(t.generatedAssets.id, assetId), eq(t.generatedAssets.status, 'READY')));
    return a?.key;
  });
  if (!key) throw notFound('Image');
  return ctx.storage.get(key);
}

/**
 * The stage of a website on the Publishing page. A website with a version online is online, even
 * while a newer version waits for review; otherwise its current version is approved or not.
 */
export function publishingStage(w: Pick<Website, 'contentVersion' | 'approvedVersion' | 'publishedVersion'>) {
  if (w.publishedVersion !== null) return 'online' as const;
  return w.approvedVersion !== null && w.approvedVersion === w.contentVersion
    ? ('approved' as const)
    : ('review' as const);
}

/** How many rows the Publishing page lists; the counts are always over all of them. */
export const PUBLISHING_LIMIT = 300;

/**
 * Every website generated successfully at least once (a website whose first generation failed or is
 * still running has no version yet), at its latest version. Only current businesses: a business a
 * corrected transcript replaced is left out, unless a version of its website is still online, so
 * that it can still be taken offline here.
 */
export async function listPublishing(ctx: AppContext, actor: Actor): Promise<PublishingDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const w = t.websites;
    const b = t.businesses;
    const where = and(
      visibleTo(actor),
      gt(w.contentVersion, 0),
      or(eq(b.status, 'ACTIVE'), isNotNull(w.publishedVersion)),
    );
    const stage = sql<PublishingStage>`case
      when ${w.publishedVersion} is not null then 'online'
      when ${w.approvedVersion} = ${w.contentVersion} then 'approved'
      else 'review' end`;
    const tally = await tx
      .select({ stage, n: count() })
      .from(w)
      .innerJoin(b, eq(b.id, w.businessId))
      .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, b.meetingSessionId))
      .where(where)
      .groupBy(stage);
    const counts: Record<PublishingStage, number> = { review: 0, approved: 0, online: 0 };
    for (const r of tally) counts[r.stage] = Number(r.n);
    const rows = await tx
      .select({
        w,
        name: b.name,
        sessionId: b.meetingSessionId,
        reviewRequired: b.reviewRequired,
        flags: b.flags,
        owner: t.businessOwners.fullName,
        normalized: t.businessOwners.contactNumberNormalized,
        heard: t.businessOwners.contactNumberOriginal,
        generatedAt: t.websiteVersions.createdAt,
        meetingTitle: t.meetingSessions.title,
        meetingAt: t.meetingSessions.createdAt,
      })
      .from(w)
      .innerJoin(b, eq(b.id, w.businessId))
      .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, b.meetingSessionId))
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, b.businessOwnerId))
      .leftJoin(
        t.websiteVersions,
        and(eq(t.websiteVersions.websiteId, w.id), eq(t.websiteVersions.version, w.contentVersion)),
      )
      .where(where)
      .orderBy(desc(sql`coalesce(${t.websiteVersions.createdAt}, ${w.updatedAt})`), desc(w.id))
      .limit(PUBLISHING_LIMIT);
    return {
      counts,
      rows: rows.map((r) => {
        const flags = Array.isArray(r.flags) ? r.flags : [];
        const normalized = r.normalized?.trim() || null;
        return {
          ...websiteSummary(r.w),
          businessId: r.w.businessId,
          businessName: r.name,
          approvedAt: r.w.approvedAt?.toISOString() ?? null,
          publishedAt: r.w.publishedAt?.toISOString() ?? null,
          publicUrl: publicUrl(ctx, r.w),
          stage: publishingStage(r.w),
          sessionId: r.sessionId,
          meetingTitle: r.meetingTitle,
          meetingAt: r.meetingAt.toISOString(),
          ownerName: r.owner?.trim() || null,
          mobile: normalized ? phoneLabel(normalized) : r.heard?.trim() || null,
          generatedAt: r.generatedAt?.toISOString() ?? null,
          flagCount: r.reviewRequired ? Math.max(1, flags.length) : 0,
          nameUnconfirmed: flags.some((f) => f?.code === NAME_NOT_CONFIRMED),
        };
      }),
    };
  });
}

// ---------- Rendering ----------

async function readyAssets(tx: Tx, assets: Record<string, string>): Promise<Set<string>> {
  const ids = Object.values(assets);
  if (!ids.length) return new Set();
  const rows = await tx
    .select({ id: t.generatedAssets.id })
    .from(t.generatedAssets)
    .where(and(inArray(t.generatedAssets.id, ids), eq(t.generatedAssets.status, 'READY')));
  return new Set(rows.map((r) => r.id));
}

export async function renderPreview(
  ctx: AppContext,
  actor: Actor,
  id: string,
  page: string,
): Promise<string> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadWebsite(tx, actor, id);
    const version = await currentVersion(tx, id);
    if (!version?.websiteSpecification.pages.some((p) => p.slug === page)) throw notFound('Page');
    const ready = await readyAssets(tx, version.assets);
    return renderSitePage({
      spec: version.websiteSpecification,
      page,
      basePath: `/api/websites/${id}/preview`,
      assetUrl: (k) => {
        const asset = version.assets[k];
        return asset && ready.has(asset) ? `/api/assets/${asset}` : null;
      },
    });
  });
}

export async function readAsset(ctx: AppContext, actor: Actor, id: string): Promise<Buffer> {
  const key = await ctx.db.tenant(actor.tenantId, async (tx) => {
    const [a] = await tx
      .select({ websiteId: t.generatedAssets.websiteId, key: t.generatedAssets.storageKey })
      .from(t.generatedAssets)
      .where(and(eq(t.generatedAssets.id, id), eq(t.generatedAssets.tenantId, actor.tenantId)));
    if (!a?.key) throw notFound('Image');
    await loadWebsite(tx, actor, a.websiteId);
    return a.key;
  });
  return ctx.storage.get(key);
}

/** The one public lookup: by slug, and only the exact version that was published. */
async function publishedVersion(ctx: AppContext, slug: string) {
  const [row] = await ctx.db.system
    .select({ tenantId: t.websites.tenantId, v: t.websiteVersions })
    .from(t.websites)
    .innerJoin(
      t.websiteVersions,
      and(
        eq(t.websiteVersions.websiteId, t.websites.id),
        eq(t.websiteVersions.version, t.websites.publishedVersion),
      ),
    )
    .where(eq(t.websites.slug, slug));
  if (!row) throw notFound('Website');
  return row;
}

export async function renderPublished(ctx: AppContext, slug: string, page: string): Promise<string> {
  const { tenantId, v } = await publishedVersion(ctx, slug);
  if (!v.websiteSpecification.pages.some((p) => p.slug === page)) throw notFound('Page');
  const ready = await ctx.db.tenant(tenantId, (tx) => readyAssets(tx, v.assets));
  return renderSitePage({
    spec: v.websiteSpecification,
    page,
    basePath: `/sites/${slug}`,
    publicOrigin: new URL(ctx.config.APP_BASE_URL).origin,
    assetUrl: (k) => {
      const asset = v.assets[k];
      return asset && ready.has(asset) ? `/sites/${slug}/images/${k}/${v.version}.webp` : null;
    },
  });
}

export async function readPublishedImage(ctx: AppContext, slug: string, assetKey: string): Promise<Buffer> {
  const { tenantId, v } = await publishedVersion(ctx, slug);
  const assetId = v.assets[assetKey];
  if (!assetId) throw notFound('Image');
  const key = await ctx.db.tenant(tenantId, async (tx) => {
    const [a] = await tx
      .select({ key: t.generatedAssets.storageKey })
      .from(t.generatedAssets)
      .where(eq(t.generatedAssets.id, assetId));
    return a?.key;
  });
  if (!key) throw notFound('Image');
  return ctx.storage.get(key);
}

// ---------- Demo software ----------

/** One page of a version's demo software; 404 when the version has none or no such page. */
function renderDemo(spec: WebsiteSpec, page: string, basePath: string): string {
  if (!spec.demo_app || !demoPages(spec.demo_app).includes(page)) throw notFound('Page');
  return renderAppPage({ spec, page, basePath });
}

export async function renderAppPreview(
  ctx: AppContext,
  actor: Actor,
  id: string,
  page: string,
): Promise<string> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadWebsite(tx, actor, id);
    const version = await currentVersion(tx, id);
    if (!version) throw notFound('Page');
    return renderDemo(version.websiteSpecification, page, `/api/websites/${id}/preview`);
  });
}

export async function renderAppPublished(ctx: AppContext, slug: string, page: string): Promise<string> {
  const { v } = await publishedVersion(ctx, slug);
  return renderDemo(v.websiteSpecification, page, `/sites/${slug}`);
}

export async function renderAppShared(ctx: AppContext, token: string, page: string): Promise<string> {
  const { v } = await sharedVersion(ctx, token);
  return renderDemo(v.websiteSpecification, page, `/s/${token}`);
}

// ---------- Administration ----------

export async function listAudit(ctx: AppContext, actor: Actor): Promise<AuditDto[]> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    const rows = await tx
      .select({ a: t.auditLogs, actor: t.users.name })
      .from(t.auditLogs)
      .leftJoin(t.users, eq(t.users.id, t.auditLogs.actorUserId))
      .where(eq(t.auditLogs.tenantId, actor.tenantId))
      .orderBy(desc(t.auditLogs.createdAt))
      .limit(200);
    return rows.map(({ a, actor: name }) => ({
      id: a.id,
      action: a.action,
      actor: name,
      resourceType: a.resourceType,
      resourceId: a.resourceId,
      at: a.createdAt.toISOString(),
    }));
  });
}

/** Provider usage over the last 30 days. */
export async function usageSummary(ctx: AppContext, actor: Actor): Promise<UsageDto[]> {
  const u = t.providerUsage;
  return ctx.db.tenant(actor.tenantId, (tx) =>
    tx
      .select({
        provider: u.provider,
        model: u.model,
        operation: u.operation,
        calls: count(),
        failures: sql<number>`(count(*) filter (where not ${u.success}))::int`,
        inputTokens: sum(u.inputTokens).mapWith(Number),
        outputTokens: sum(u.outputTokens).mapWith(Number),
        images: sum(u.images).mapWith(Number),
        audioSeconds: sum(u.audioSeconds).mapWith(Number),
      })
      .from(u)
      .where(and(eq(u.tenantId, actor.tenantId), sql`${u.createdAt} > now() - interval '30 days'`))
      .groupBy(u.provider, u.model, u.operation)
      .orderBy(u.provider, u.operation),
  );
}
