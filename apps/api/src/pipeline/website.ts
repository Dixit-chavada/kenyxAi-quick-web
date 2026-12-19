import { randomBytes } from 'node:crypto';
import {
  nameSuggestionsSchema,
  websiteDraftSchema,
  websitePlanSchema,
  websiteSpecSchema,
  type AspectRatio,
  type JobStage,
  type NameSuggestion,
  type WebsiteDraft,
  type WebsitePlan,
  type WebsiteSpec,
} from '@kenyx/shared';
import { chooseDesign, renderSitePage } from '@kenyx/site';
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import sharp from 'sharp';
import type { z } from 'zod';
import { audit, metered } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { AppError, describeError, notFound, ProviderError } from '../errors.ts';
import type { NameCheck } from '../providers/types.ts';
import { AdaptiveLimit, withRetry } from '../retry.ts';
import {
  buildSpec,
  NOT_ENGLISH,
  checkDraft,
  depthProblems,
  missingPhotos,
  normalizePlan,
  productPictures,
  type CheckContext,
} from './checks.ts';
import { completeOffers } from './complete-offers.ts';
import { assertRenders, demoKept, demoWarning, generateDemo, wantsDemo, type DemoOutput } from './demo.ts';
import { refreshDetails } from './details.ts';
import { refreshSoftware } from './software.ts';
import { NAME_NOT_CONFIRMED, nameNotConfirmed, websiteReadiness } from './extraction.ts';
import { offerRule } from './offers.ts';
import { fixDraft, mergeRepair, repairTargets } from './repair.ts';
import { recentDesigns } from '../services/websites.ts';
import { inTenant, setJobStage, type JobRun, type Outcome } from './job.ts';
import {
  CONTENT_PROMPT_VERSION,
  CONTENT_SYSTEM,
  contentUser,
  factsFor,
  IMAGE_PROMPT_VERSION,
  imagePrompt,
  NAMES_SYSTEM,
  namesUser,
  PLAN_PROMPT_VERSION,
  planSystem,
  planUser,
  PRODUCT_IMAGE_PROMPT_VERSION,
  productImagePrompt,
  repairUser,
  sectionRepairUser,
} from './prompts.ts';

type Asset = typeof t.generatedAssets.$inferSelect;
type Business = typeof t.businesses.$inferSelect;

function slugFor(name: string): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'website'}-${randomBytes(3).toString('hex')}`;
}

interface NewVersion {
  spec: WebsiteSpec;
  assets: Record<string, string>;
  dataVersion: number;
  warnings: string[];
  source: 'GENERATED' | 'IMAGE' | 'CONTACT' | 'DEMO';
  jobId: string | null;
}

/** Adds an immutable version and sends the website back to review. */
export async function addVersion(tx: Tx, websiteId: string, v: NewVersion): Promise<number> {
  const [site] = await tx.select().from(t.websites).where(eq(t.websites.id, websiteId)).for('update');
  if (!site) throw notFound('Website');
  const version = site.contentVersion + 1;
  await tx.insert(t.websiteVersions).values({
    tenantId: site.tenantId,
    websiteId,
    version,
    jobId: v.jobId,
    source: v.source,
    websiteSpecification: v.spec,
    assets: v.assets,
    dataVersion: v.dataVersion,
    warnings: v.warnings,
  });
  await tx
    .update(t.websites)
    .set({
      contentVersion: version,
      templateKey: v.spec.theme.template_key,
      demo: !!v.spec.demo_app,
      status: 'AWAITING_REVIEW',
      reviewNote: null,
    })
    .where(eq(t.websites.id, websiteId));
  return version;
}

export async function currentVersion(tx: Tx, websiteId: string) {
  const [row] = await tx
    .select()
    .from(t.websiteVersions)
    .where(eq(t.websiteVersions.websiteId, websiteId))
    .orderBy(desc(t.websiteVersions.version))
    .limit(1);
  return row;
}

async function loadInputs(run: JobRun, businessId: string) {
  return inTenant(run, async (tx) => {
    const [row] = await tx
      .select({ business: t.businesses, owner: t.businessOwners, session: t.meetingSessions })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .innerJoin(t.meetingSessions, eq(t.meetingSessions.id, t.businesses.meetingSessionId))
      .where(and(eq(t.businesses.id, businessId), eq(t.businesses.tenantId, run.job.tenantId)));
    if (!row) throw notFound('Business');
    // Other names are used only to reject text that mentions them, never as input to the AI.
    const others = await tx
      .select({ name: t.businesses.name, owner: t.businessOwners.fullName })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .where(
        and(
          eq(t.businesses.meetingSessionId, row.session.id),
          eq(t.businesses.status, 'ACTIVE'),
          ne(t.businesses.id, businessId),
        ),
      );
    const accepted = await tx
      .select({ field: t.researchSources.fieldKey, claim: t.researchSources.claim })
      .from(t.researchSources)
      .where(
        and(eq(t.researchSources.businessId, businessId), isNotNull(t.researchSources.acceptedByUserId)),
      );
    return {
      ...row,
      accepted,
      foreignNames: others.flatMap((o) => [o.name, o.owner]).filter((n): n is string => !!n),
    };
  });
}

/** The owner's own words behind the facts in use, which say more than the facts do ("we sell only bolts"). */
const ownerQuotes = (run: JobRun, businessId: string): Promise<string[]> =>
  inTenant(run, async (tx) => {
    const rows = await tx
      .select({ quote: t.businessFacts.sourceQuote })
      .from(t.businessFacts)
      .where(and(eq(t.businessFacts.businessId, businessId), isNull(t.businessFacts.supersededAt)));
    return rows.flatMap((r) => (r.quote ? [r.quote] : []));
  });

/**
 * Builds one business's website from that business's data alone. Every step stores its result
 * before the next starts, so a retry continues instead of paying for the same work twice.
 */
export async function generateWebsite(
  run: JobRun,
  businessId: string,
  stage: (s: JobStage) => Promise<void>,
): Promise<string[]> {
  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai) {
    throw new ProviderError(
      'config',
      'The AI text provider is not set up on the server.',
      'no text provider',
    );
  }
  const { business, owner, accepted, foreignNames } = await loadInputs(run, businessId);
  // A business being started, or an idea for a digital product, may have no name yet: it gets
  // suggested names below. Both are new: neither can claim a track record.
  const startup = business.stage !== 'existing';
  const idea = business.stage === 'idea';
  const blocked = websiteReadiness(
    business.name ?? (startup ? 'New business' : null),
    business.structuredData,
  );
  if (blocked) throw new AppError(422, 'NOT_ENOUGH_DATA', blocked);
  let name = business.name ?? '';
  const warnings: string[] = [];
  // The owner never said the name: the website uses a name made of facts until a person confirms one.
  const provisional = business.flags.some((f) => f.code === NAME_NOT_CONFIRMED);

  // A business being started: suggest names once, then check them in the research step.
  let suggestions = business.nameSuggestions;
  const freshNames = startup && !suggestions.length;
  const saidName = startup && !provisional ? business.name : null;
  if (freshNames) {
    await stage('GENERATING_WEBSITE_PROMPTS');
    suggestions = await suggestNames(run, businessId, factsFor(business.structuredData), saidName);
  }

  // Every identifiable business is looked up online. What its own pages state is used at once and
  // listed for the operator, who can remove it; industry notes only shape the plan. A business being
  // started is not looked up (it does not exist yet), only its trade and its suggested names.
  await stage('RESEARCHING_BUSINESSES');
  const found = await researchBusiness(
    run,
    business,
    provisional && !startup ? owner : null,
    startup ? { namesToCheck: freshNames ? suggestions.map((n) => n.name) : [] } : undefined,
  );
  if (found.message) warnings.push(found.message);
  const research = await loadResearch(run, businessId);
  void accepted;

  if (freshNames) {
    for (const check of found.nameChecks) {
      const s = suggestions.find((n) => n.name.toLowerCase() === check.name.toLowerCase());
      if (s && check.conflict) Object.assign(s, { conflict: true, conflictUrl: check.url });
    }
    // The name the person said is used; otherwise the first suggestion nobody else uses.
    const chosen = saidName ?? (suggestions.find((n) => !n.conflict) ?? suggestions[0])?.name ?? name;
    name = chosen;
    const what = idea ? 'This is a business idea' : 'This is a new business';
    const message = saidName
      ? `${what}. We used '${chosen}', the name mentioned in the meeting. Choose or confirm a name before publishing.`
      : `${what}. We suggested '${chosen}'. Choose or confirm a name before publishing.`;
    await inTenant(run, (tx) =>
      tx
        .update(t.businesses)
        .set({
          name,
          nameSuggestions: suggestions,
          flags: [
            ...business.flags.filter((f) => f.code !== NAME_NOT_CONFIRMED),
            { code: NAME_NOT_CONFIRMED, field: 'business_name', message },
          ],
          reviewRequired: true,
        })
        .where(eq(t.businesses.id, businessId)),
    );
  }

  // A name found online for this business replaces the provisional one; it still needs confirming.
  const foundName = provisional && !startup ? research.names[0] : undefined;
  if (foundName && foundName.name !== name) {
    name = foundName.name;
    await inTenant(run, (tx) =>
      tx
        .update(t.businesses)
        .set({
          name,
          flags: [
            ...business.flags.filter((f) => f.code !== NAME_NOT_CONFIRMED),
            nameNotConfirmed(name, foundName.url),
          ],
          reviewRequired: true,
        })
        .where(eq(t.businesses.id, businessId)),
    );
  }

  await stage('GENERATING_WEBSITE_PROMPTS');
  const facts = factsFor(business.structuredData, research.claims);
  const quotes = await ownerQuotes(run, businessId);
  const check: CheckContext = { businessName: name, facts, foreignNames, startup, idea, quotes };
  const offer = offerRule(check);
  const input = {
    businessName: name,
    facts,
    preferences: business.structuredData.website_preferences,
    industry: research.industry,
    stage: business.stage,
  };

  // Work that runs beside the next steps. Whatever happens, the job ends only after it has settled,
  // so nothing keeps writing for a job that already failed, and a retry finds its results stored.
  const pending: Promise<unknown>[] = [];
  const early = <T>(work: Promise<T>): Promise<Settled<T>> => {
    const settled = work.then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    pending.push(settled);
    return settled;
  };
  // Demo software (an admin panel with sample data), only when the owner needs software. It needs
  // only the facts, so it is made while the website is planned and written, and joined at the end.
  const demoRun = wantsDemo(business.software)
    ? early(
        generateDemo(run, {
          businessId,
          businessName: name,
          facts,
          software: business.software!,
          industry: research.industry,
          stage: business.stage,
          dataVersion: business.dataVersion,
        }),
      )
    : null;
  try {
    // Tokens this generation used for the plan and the content, recorded with the version it made
    const spent = { inputTokens: 0, outputTokens: 0, calls: 0 };
    const generate = async <T>(
      task: string,
      system: string,
      user: string,
      schema: z.ZodType<T>,
    ): Promise<T> => {
      const result = await metered(
        ctx,
        ai,
        { tenantId: job.tenantId, operation: task, jobId: job.id, businessId },
        () => withRetry(() => ai.generate({ task, system, user, schema })),
        (r) => ({ usage: r.usage }),
      );
      spent.inputTokens += result.usage.inputTokens;
      spent.outputTokens += result.usage.outputTokens;
      spent.calls++;
      return result.output;
    };
    /** Runs an AI step once per job and stores its prompt and output. */
    const step = async <T>(
      kind: 'PLAN' | 'CONTENT',
      promptVersion: string,
      produce: () => Promise<{ output: T; prompt: string; validation: string[] }>,
    ): Promise<T> => {
      const [saved] = await inTenant(run, (tx) =>
        tx
          .select({ output: t.websitePrompts.output })
          .from(t.websitePrompts)
          .where(
            and(
              eq(t.websitePrompts.jobId, job.id),
              eq(t.websitePrompts.businessId, businessId),
              eq(t.websitePrompts.kind, kind),
            ),
          ),
      );
      if (saved) return saved.output as T;
      const { output, prompt, validation } = await produce();
      await inTenant(run, (tx) =>
        tx
          .insert(t.websitePrompts)
          .values({
            tenantId: job.tenantId,
            businessId,
            jobId: job.id,
            kind,
            promptVersion,
            promptContent: prompt,
            inputDataVersion: business.dataVersion,
            provider: ai.name,
            model: ai.model,
            output,
            validation,
          })
          .onConflictDoNothing(),
      );
      return output;
    };

    await stage('PLANNING_IMAGES');
    const plan = await step<WebsitePlan>('PLAN', PLAN_PROMPT_VERSION, async () => {
      const max = ctx.config.IMAGE_MAX_PER_WEBSITE;
      const system = planSystem(max);
      const user = planUser(input);
      const draft = await generate('website_plan', system, user, websitePlanSchema);
      return { output: normalizePlan(draft, max, check), prompt: `${system}\n\n${user}`, validation: [] };
    });

    const website = await inTenant(run, async (tx) => {
      await tx
        .insert(t.websites)
        .values({ tenantId: job.tenantId, businessId, slug: slugFor(name) })
        .onConflictDoNothing({ target: t.websites.businessId });
      const [row] = await tx.select().from(t.websites).where(eq(t.websites.businessId, businessId));
      return row!;
    });

    // The plan's pictures need only the plan, so they are made while the copy is written.
    let scenesDone = false;
    const scenes = early(
      settleAll(
        plan.images.map((image) =>
          produceAsset(run, {
            websiteId: website.id,
            businessId,
            assetKey: image.asset_key,
            prompt: imagePrompt(image),
            aspectRatio: image.aspect_ratio,
            purpose: image.purpose,
            altText: image.alt_text,
          }),
        ),
      ).finally(() => (scenesDone = true)),
    );

    await stage('GENERATING_WEBSITE_CONTENT');
    const draft = await step<WebsiteDraft>('CONTENT', CONTENT_PROMPT_VERSION, async () => {
      const user = contentUser({ ...input, plan, onlyNamed: offer?.onlyNamed });
      let output: WebsiteDraft = await generate('website_content', CONTENT_SYSTEM, user, websiteDraftSchema);
      const problems = checkDraft(output, check);
      if (problems.length) {
        // What code can fix needs no second call. The rest goes back to the AI once: only the sections
        // it is in when that is safe, otherwise the whole website as before.
        const fixed = fixDraft(output, check, problems);
        output = fixed.draft;
        let repair: 'none' | 'sections' | 'website' = 'none';
        if (fixed.problems.length) {
          const targets = repairTargets(output, fixed.problems);
          const answer =
            targets &&
            (await generate(
              'website_content',
              CONTENT_SYSTEM,
              sectionRepairUser(user, output, fixed.problems, targets),
              websiteDraftSchema,
            ));
          const merged = targets && answer ? mergeRepair(output, answer, targets) : null;
          repair = merged ? 'sections' : 'website';
          output =
            merged ??
            (await generate(
              'website_content',
              CONTENT_SYSTEM,
              repairUser(user, output, fixed.problems),
              websiteDraftSchema,
            ));
        }
        ctx.log.info(
          { jobId: job.id, businessId, problems: problems.length, fixedInCode: fixed.fixed, repair },
          'website content checked',
        );
      }
      return { output, prompt: `${CONTENT_SYSTEM}\n\n${user}`, validation: problems };
    });

    if (!scenesDone) await stage('GENERATING_IMAGES');
    const made = await scenes;
    if (!made.ok) throw made.error;
    const assets: Record<string, string> = {};
    plan.images.forEach((image, i) => {
      const asset = made.value[i]!;
      assets[image.asset_key] = asset.id;
      if (asset.status === 'FAILED') warnings.push(imageWarning(image.asset_key, asset.safeErrorMessage));
    });

    if (!draft.pages.length) {
      throw new ProviderError(
        'permanent',
        'The AI did not produce any website pages. Please retry.',
        'empty draft',
      );
    }
    const phone = owner.contactPublic ? owner.contactNumberNormalized : null;
    // What the AI added is listed to the reviewer from the spec itself (WebsiteDto.suggested).
    const built = buildSpec(draft, plan, check, { phone });
    warnings.push(...built.removed);
    // Every product once and at least ten of them, whatever the copy still lacks after its repair
    const offers = completeOffers(built.spec, check);
    built.spec = offers.spec;
    warnings.push(...offers.warnings);
    if (offers.added.length)
      ctx.log.info({ jobId: job.id, businessId, added: offers.added.length }, 'typical offerings added');

    // A photo for each product card, in one style, made once the products are known. Only with an
    // image provider: without one the cards keep their icons and nothing else changes. A failed photo
    // leaves its card with the icon and never fails the website.
    if (ctx.providers.image) {
      const products = productPictures(built.spec, {
        max: ctx.config.PRODUCT_IMAGE_MAX,
        idea,
        goods: offer?.kind === 'goods',
        taken: plan.images.map((i) => i.asset_key),
      });
      if (products.pictures.length) {
        await stage('GENERATING_IMAGES');
        // At the same time, as many as the image limit allows; listed in the order a visitor meets them.
        const photos = await settleAll(
          products.pictures.map((p) =>
            produceAsset(run, {
              websiteId: website.id,
              businessId,
              assetKey: p.asset_key,
              prompt: productImagePrompt(p),
              aspectRatio: '4:3',
              purpose: `Product: ${p.title}`,
              altText: p.alt,
              promptVersion: PRODUCT_IMAGE_PROMPT_VERSION,
            }),
          ),
        );
        products.pictures.forEach((p, i) => {
          const asset = photos[i]!;
          assets[p.asset_key] = asset.id;
          if (asset.status === 'FAILED') warnings.push(imageWarning(p.asset_key, asset.safeErrorMessage));
        });
        built.spec = products.spec;
      }
    }

    await stage('VALIDATING_WEBSITE');
    // The plan's art direction says what suits the business; the variety rules still decide.
    const prefer = {
      look: plan.look,
      palettes: plan.palettes,
      heroes: plan.heroes,
      fonts: plan.fonts,
      motifs: plan.motifs,
      services: plan.services_style ? [plan.services_style] : [],
    };

    // The demo software started above. Its failure never fails the website: the reviewer is told, and
    // can ask for the demo again.
    let demo: DemoOutput | null = null;
    let demoError: string | null = null;
    if (demoRun) {
      const result = await demoRun;
      if (result.ok) demo = result.value;
      else {
        run.assertOwned();
        demoError = describeError(result.error).safe;
        ctx.log.warn({ err: result.error, jobId: job.id }, 'demo software failed');
      }
    }

    await stage('CREATING_PREVIEWS');
    // The look is chosen in code to differ from the tenant's other websites, above all those of the
    // same meeting and industry. A regeneration takes a fresh design, different from the current one.
    // Websites are generated at the same time (owners of one meeting, other meetings), so the design is
    // chosen and stored in one transaction under a lock per organization: each choice sees the ones
    // made before it. Only database work and code run inside it, no provider call.
    await inTenant(run, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`website-design:${job.tenantId}`}))`);
      const used = await recentDesigns(tx, job.tenantId, businessId, business.meetingSessionId);
      const shown = (await currentVersion(tx, website.id))?.websiteSpecification;
      const current = shown?.design;
      const design = chooseDesign(built.spec.theme.template_key, businessId, used, {
        avoid: current,
        prefer,
        industry: tradeWords(business),
      });
      let spec = websiteSpecSchema.parse({ ...built.spec, design });
      if (demo) {
        try {
          const withDemo = websiteSpecSchema.parse({ ...spec, demo_app: demo.app });
          assertRenders(withDemo);
          spec = withDemo;
        } catch (err) {
          ctx.log.warn({ err, jobId: job.id }, 'demo software could not be drawn');
          demo = null;
          demoError = 'it could not be drawn.';
        }
      }
      if (demoError) {
        // The software people already have does not go away because a new one could not be made.
        const kept = shown?.demo_app;
        if (kept) spec = websiteSpecSchema.parse({ ...spec, demo_app: kept });
        warnings.push(kept ? demoKept(demoError) : demoWarning(demoError));
      }
      ctx.log.info(
        {
          jobId: job.id,
          businessId,
          need: business.software?.need ?? null,
          source: business.software?.source ?? null,
          demo: demo ? 'made' : demoError ? (spec.demo_app ? 'kept' : 'failed') : 'not needed',
          ...(demoError && { reason: demoError }),
        },
        'demo software of the new version',
      );
      // The repair round asked for a complete site; say so if the checks still left it short.
      const short = depthProblems(spec.pages, idea);
      if (short.length)
        warnings.push(
          `The website is shorter than usual: ${short.map((p) => p.replace('site depth: ', '')).join('; ')}.`,
        );
      for (const page of spec.pages)
        renderSitePage({ spec, page: page.slug, basePath: '', assetUrl: () => null });
      const [done] = await tx
        .select({ id: t.websiteVersions.id })
        .from(t.websiteVersions)
        .where(and(eq(t.websiteVersions.websiteId, website.id), eq(t.websiteVersions.jobId, job.id)));
      if (done) return;
      const version = await addVersion(tx, website.id, {
        spec,
        assets,
        dataVersion: business.dataVersion,
        warnings,
        source: 'GENERATED',
        jobId: job.id,
      });
      if (demo) {
        await tx
          .update(t.businesses)
          .set({ software: { ...business.software!, requirements: demo.requirements } })
          .where(eq(t.businesses.id, businessId));
      }
      await audit(tx, job.tenantId, job.createdByUserId, 'website.generated', 'website', website.id, {
        version,
        aiCalls: spent.calls,
        inputTokens: spent.inputTokens,
        outputTokens: spent.outputTokens,
        ...(demo && {
          demoCalls: demo.tokens.calls,
          demoInputTokens: demo.tokens.inputTokens,
          demoOutputTokens: demo.tokens.outputTokens,
        }),
      });
    });
    return warnings;
  } finally {
    await Promise.all(pending);
  }
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** Waits for every promise; then fails with the first failure, if any. */
async function settleAll<T>(list: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(list);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map((r) => (r as PromiseFulfilledResult<T>).value);
}

/** What the business does, in the owner's words, for colours that suit the trade (chooseDesign). */
function tradeWords(business: Business): string {
  const d = business.structuredData;
  return [business.industry, d.industry, d.description, ...d.products_services.slice(0, 12)]
    .filter((s): s is string => !!s)
    .join('. ');
}

const imageWarning = (key: string, reason: string | null) =>
  `Image “${key}” uses a neutral design placeholder. ${reason ?? ''}`.trim();

interface AssetRequest {
  websiteId: string;
  businessId: string;
  assetKey: string;
  prompt: string;
  aspectRatio: string;
  purpose: string;
  altText: string;
  /** The prompt's version, when it is not the plan's scene prompt */
  promptVersion?: string;
}

/**
 * Images made at the same time by this process, per image provider and for all websites together, so
 * that several websites at once do not run into the provider's rate limit.
 */
const imageLimits = new WeakMap<object, AdaptiveLimit>();
function imageLimit(provider: object, max: number): AdaptiveLimit {
  let limit = imageLimits.get(provider);
  if (!limit) imageLimits.set(provider, (limit = new AdaptiveLimit(max)));
  return limit;
}

/** Creates one image at most once per job. A failure is recorded and never blocks the website. */
async function produceAsset(run: JobRun, request: AssetRequest): Promise<Asset> {
  const { ctx, job } = run;
  const provider = ctx.providers.image;
  const row = await inTenant(run, async (tx) => {
    await tx
      .insert(t.generatedAssets)
      .values({
        ...request,
        tenantId: job.tenantId,
        jobId: job.id,
        promptVersion: request.promptVersion ?? IMAGE_PROMPT_VERSION,
      })
      .onConflictDoNothing();
    const [asset] = await tx
      .select()
      .from(t.generatedAssets)
      .where(
        and(
          eq(t.generatedAssets.websiteId, request.websiteId),
          eq(t.generatedAssets.assetKey, request.assetKey),
          eq(t.generatedAssets.jobId, job.id),
        ),
      );
    return asset!;
  });
  if (row.status === 'READY') return row;

  let patch: Partial<Asset>;
  try {
    if (!provider) {
      throw new ProviderError(
        'config',
        'The image provider is not set up on the server.',
        'no image provider',
      );
    }
    const aspectRatio = request.aspectRatio as AspectRatio;
    const { data } = await metered(
      ctx,
      provider,
      {
        tenantId: job.tenantId,
        operation: 'generate_image',
        jobId: job.id,
        businessId: request.businessId,
      },
      () => {
        const limit = imageLimit(provider, ctx.config.IMAGE_CONCURRENCY);
        // A rate limit waits seconds before the next try, and lowers the number of images at once.
        return withRetry(
          () => limit.run(() => provider.generateImage({ prompt: request.prompt, aspectRatio })),
          3,
          800,
          5_000,
        );
      },
      () => ({ images: 1 }),
    );
    // Re-encoding proves it is an image, strips metadata and keeps pages fast.
    const image = await sharp(data)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
      .catch((err: unknown) => {
        throw new ProviderError('permanent', 'The image provider returned an unreadable image.', String(err));
      });
    const storageKey = `${job.tenantId}/websites/${request.websiteId}/${row.id}.webp`;
    await ctx.storage.put(storageKey, image.data, 'image/webp');
    patch = {
      status: 'READY',
      storageKey,
      mimeType: 'image/webp',
      width: image.info.width,
      height: image.info.height,
      provider: provider.name,
      model: provider.model,
      safeErrorMessage: null,
    };
  } catch (err) {
    run.assertOwned();
    ctx.log.warn({ err, jobId: job.id, assetKey: request.assetKey }, 'image generation failed');
    patch = { status: 'FAILED', safeErrorMessage: describeError(err).safe };
  }
  const [saved] = await inTenant(run, (tx) =>
    tx.update(t.generatedAssets).set(patch).where(eq(t.generatedAssets.id, row.id)).returning(),
  );
  return saved!;
}

/** Suffixes a suggested name never carries, whatever the AI wrote. */
const COMPANY_SUFFIX =
  /[\s,]+(?:pvt\.?|private|ltd\.?|limited|llp|inc\.?|co\.?)(?:\s+(?:ltd\.?|limited))?\.?$/iu;

/** Names for a business being started; the name the person said comes first. */
async function suggestNames(
  run: JobRun,
  businessId: string,
  facts: ReturnType<typeof factsFor>,
  saidName: string | null,
): Promise<NameSuggestion[]> {
  const { ctx, job } = run;
  const ai = ctx.providers.text!;
  const result = await metered(
    ctx,
    ai,
    { tenantId: job.tenantId, operation: 'name_suggestions', jobId: job.id, businessId },
    () =>
      withRetry(() =>
        ai.generate({
          task: 'name_suggestions',
          system: NAMES_SYSTEM,
          user: namesUser({ facts, saidName }),
          schema: nameSuggestionsSchema,
        }),
      ),
    (r) => ({ usage: r.usage }),
  );
  const clean = (s: string, max: number) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const named = result.output.suggestions
    .map((s) => ({
      name: clean(s.name, 60).replace(COMPANY_SUFFIX, '').trim(),
      reason: clean(s.reason, 200),
    }))
    .filter((s) => s.name.length >= 2 && !NOT_ENGLISH.test(s.name));
  const list = saidName
    ? [
        { name: saidName, reason: 'Mentioned in the meeting' },
        ...named.filter((n) => n.name.toLowerCase() !== saidName.toLowerCase()),
      ]
    : named;
  const unique = [...new Map(list.map((n) => [n.name.toLowerCase(), n])).values()];
  return unique.slice(0, 5).map((n) => ({ ...n, conflict: false }));
}

/** Industry notes are stored with the findings under these keys; they are never facts. */
const INDUSTRY_KEYS = {
  offerings: 'industry_offerings',
  visitor_needs: 'industry_visitor_needs',
  site_patterns: 'industry_site_patterns',
} as const;

/**
 * Looks the business up online once. Claims tied to this business (two identity signals, a page the
 * search returned, no conflict with the owner, not low confidence) are stored as accepted on behalf of
 * the operator who started the job, so they are used now; the operator can remove any of them.
 */
async function researchBusiness(
  run: JobRun,
  business: Business,
  /** Given when the business name was not said: the owner's name and phone identify it instead. */
  owner: { fullName: string | null; contactNumberNormalized: string | null } | null,
  /** A business being started: only its trade is researched, and its suggested names checked. */
  startup?: { namesToCheck: string[] },
): Promise<{ message: string | null; nameChecks: NameCheck[] }> {
  const none = { message: null, nameChecks: [] };
  const { ctx, job } = run;
  const provider = ctx.providers.research;
  const d = business.structuredData;
  // Without a place, a product or a description, a name alone cannot identify the right business.
  const identifiable =
    (!!business.name || !!startup) &&
    (d.locations.length > 0 || d.products_services.length > 0 || !!d.description);
  if (!provider || !identifiable) return none;
  const existing = await inTenant(run, (tx) =>
    tx
      .select({ id: t.researchSources.id })
      .from(t.researchSources)
      .where(eq(t.researchSources.businessId, business.id))
      .limit(1),
  );
  if (existing.length && !startup?.namesToCheck.length) return none;
  try {
    const query = {
      businessName: owner || startup ? '' : business.name!,
      startup: !!startup,
      namesToCheck: startup?.namesToCheck ?? [],
      ownerName: owner?.fullName ?? null,
      phone: owner?.contactNumberNormalized ?? null,
      industry: business.industry,
      locations: d.locations,
      ownerStatements: [d.description, ...d.products_services, ...d.locations].filter(
        (s): s is string => !!s,
      ),
    };
    const result = await metered(
      ctx,
      provider,
      { tenantId: job.tenantId, operation: 'research', jobId: job.id, businessId: business.id },
      () => withRetry(() => provider.searchBusiness(query), 2),
      (r) => ({ usage: r.usage }),
    );
    const safe = result.claims.filter((c) => /^https?:\/\//i.test(c.url)).slice(0, 20);
    const usable = (c: (typeof safe)[number]) => c.conflict === 'none' && c.confidence !== 'low';
    const notes = Object.entries(INDUSTRY_KEYS).flatMap(([k, fieldKey]) =>
      (result.industry?.[k as keyof typeof INDUSTRY_KEYS] ?? []).map((claim) => ({ fieldKey, claim })),
    );
    const nameChecks = result.nameChecks ?? [];
    if (existing.length) return { message: null, nameChecks };
    if (!safe.length && !notes.length) return { message: null, nameChecks };
    await inTenant(run, (tx) =>
      tx
        .insert(t.researchSources)
        .values([
          ...safe.map((c) => ({
            tenantId: job.tenantId,
            businessId: business.id,
            url: c.url.slice(0, 1000),
            sourceTitle: c.title.slice(0, 300),
            fieldKey: c.field,
            claim: c.claim.slice(0, 500),
            confidence: c.confidence,
            conflictStatus: c.conflict,
            acceptedByUserId: usable(c) ? job.createdByUserId : null,
          })),
          ...notes.map((n) => ({
            tenantId: job.tenantId,
            businessId: business.id,
            url: 'research:industry',
            sourceTitle: 'Notes on the trade (not facts about this business)',
            fieldKey: n.fieldKey,
            claim: n.claim.slice(0, 300),
            confidence: 'medium',
            conflictStatus: 'none',
          })),
        ])
        .onConflictDoNothing(),
    );
    const used = safe.filter(usable).length;
    return {
      message: used
        ? `Found online and used: ${used} fact(s) from public pages about this business. Remove any that are wrong on the business page.`
        : null,
      nameChecks,
    };
  } catch (err) {
    run.assertOwned();
    ctx.log.warn({ err, jobId: job.id }, 'research failed');
    return none; // research is optional
  }
}

/** Accepted findings (facts) and the industry notes, as stored. */
async function loadResearch(run: JobRun, businessId: string) {
  const rows = await inTenant(run, (tx) =>
    tx
      .select({
        field: t.researchSources.fieldKey,
        claim: t.researchSources.claim,
        url: t.researchSources.url,
        accepted: t.researchSources.acceptedByUserId,
      })
      .from(t.researchSources)
      .where(eq(t.researchSources.businessId, businessId)),
  );
  const keys = [...(Object.values(INDUSTRY_KEYS) as string[]), 'business_name'];
  const note = (k: string) => rows.filter((r) => r.field === k).map((r) => r.claim);
  return {
    claims: rows
      .filter((r) => r.accepted && !keys.includes(r.field))
      .map((r) => ({ field: r.field, claim: r.claim, url: r.url })),
    /** Names of the business found online (accepted), for a business whose name was not said */
    names: rows
      .filter((r) => r.accepted && r.field === 'business_name')
      .map((r) => ({ name: r.claim.slice(0, 160), url: r.url })),
    industry: {
      offerings: note(INDUSTRY_KEYS.offerings),
      visitor_needs: note(INDUSTRY_KEYS.visitor_needs),
      site_patterns: note(INDUSTRY_KEYS.site_patterns),
    },
  };
}

/** Whether the website was made from the business data as it is now */
async function isCurrent(tx: Tx, businessId: string, demo: boolean): Promise<boolean> {
  const [row] = await tx
    .select({ website: t.websites.id, data: t.businesses.dataVersion })
    .from(t.websites)
    .innerJoin(t.businesses, eq(t.businesses.id, t.websites.businessId))
    .where(eq(t.websites.businessId, businessId));
  const version = row && (await currentVersion(tx, row.website));
  return !!version && version.dataVersion === row.data && (!demo || !!version.websiteSpecification.demo_app);
}

/** An authorised regeneration of one website. */
export async function runWebsite(run: JobRun): Promise<Outcome> {
  const businessId = run.job.businessId!;
  const refreshed = await refreshDetails(run, businessId);
  // Corrected words that changed no detail need no new website. After a new text one was asked for.
  const enough = await inTenant(run, async (tx) => {
    // A business read before its text asked for software, or before this was understood, gets it now.
    const software = await refreshSoftware(tx, businessId);
    return refreshed === 'words' && (await isCurrent(tx, businessId, wantsDemo(software)));
  });
  if (!enough) await generateWebsite(run, businessId, (s) => setJobStage(run, s));
  await setJobStage(run, 'AWAITING_REVIEW');
  return { status: 'COMPLETED', retry: false };
}

/** Regenerates one image and adds a version that uses it. The old image stays if this fails. */
export async function runImage(run: JobRun): Promise<Outcome> {
  const { job } = run;
  if (!job.assetKey) return runFailedPhotos(run);
  const key = job.assetKey;
  await setJobStage(run, 'GENERATING_IMAGES');
  const { website, version, previous } = await inTenant(run, async (tx) => {
    const [website] = await tx.select().from(t.websites).where(eq(t.websites.businessId, job.businessId!));
    const version = website && (await currentVersion(tx, website.id));
    const id = version?.assets[key];
    if (!website || !version || !id) throw notFound('Image');
    const [previous] = await tx.select().from(t.generatedAssets).where(eq(t.generatedAssets.id, id));
    return { website, version, previous: previous! };
  });
  if (version.jobId !== job.id) {
    const asset = await produceAsset(run, {
      websiteId: website.id,
      businessId: previous.businessId,
      assetKey: key,
      prompt: previous.prompt,
      aspectRatio: previous.aspectRatio,
      purpose: previous.purpose,
      altText: previous.altText,
      promptVersion: previous.promptVersion,
    });
    if (asset.status !== 'READY') {
      const safeError = asset.safeErrorMessage ?? undefined;
      return { status: 'FAILED', retry: false, errorCode: 'IMAGE_FAILED', safeError };
    }
    await inTenant(run, async (tx) => {
      await addVersion(tx, website.id, {
        spec: version.websiteSpecification,
        assets: { ...version.assets, [key]: asset.id },
        dataVersion: version.dataVersion,
        warnings: version.warnings.filter((w) => !w.startsWith(`Image “${key}”`)),
        source: 'IMAGE',
        jobId: job.id,
      });
      await audit(tx, job.tenantId, job.createdByUserId, 'website.image_regenerated', 'website', website.id);
    });
  }
  await setJobStage(run, 'AWAITING_REVIEW');
  return { status: 'COMPLETED', retry: false };
}

/**
 * Makes again every photo of the current version that could not be made (no credit, a busy service),
 * with the prompts they had, makes the photos of products that never got one, and adds one version that uses those that now worked. Nothing else of the
 * website changes; photos that fail again keep their art and their note.
 */
async function runFailedPhotos(run: JobRun): Promise<Outcome> {
  const { ctx, job } = run;
  await setJobStage(run, 'GENERATING_IMAGES');
  const { website, version, failed, idea } = await inTenant(run, async (tx) => {
    const [website] = await tx.select().from(t.websites).where(eq(t.websites.businessId, job.businessId!));
    const version = website && (await currentVersion(tx, website.id));
    if (!website || !version) throw notFound('Website');
    const ids = Object.values(version.assets);
    const failed = ids.length
      ? await tx
          .select()
          .from(t.generatedAssets)
          .where(and(inArray(t.generatedAssets.id, ids), eq(t.generatedAssets.status, 'FAILED')))
      : [];
    const [business] = await tx
      .select({ stage: t.businesses.stage })
      .from(t.businesses)
      .where(eq(t.businesses.id, job.businessId!));
    return { website, version, failed, idea: business?.stage === 'idea' };
  });
  const never = missingPhotos(version.websiteSpecification, {
    max: ctx.config.PRODUCT_IMAGE_MAX,
    idea,
    taken: Object.keys(version.assets),
  });
  if (version.jobId !== job.id && (failed.length || never.pictures.length)) {
    const made = await Promise.all([
      ...failed.map((previous) =>
        produceAsset(run, {
          websiteId: website.id,
          businessId: previous.businessId,
          assetKey: previous.assetKey,
          prompt: previous.prompt,
          aspectRatio: previous.aspectRatio,
          purpose: previous.purpose,
          altText: previous.altText,
          promptVersion: previous.promptVersion,
        }),
      ),
      ...never.pictures.map((p) =>
        produceAsset(run, {
          websiteId: website.id,
          businessId: job.businessId!,
          assetKey: p.asset_key,
          prompt: productImagePrompt(p),
          aspectRatio: '4:3',
          purpose: `Product: ${p.title}`,
          altText: p.alt,
          promptVersion: PRODUCT_IMAGE_PROMPT_VERSION,
        }),
      ),
    ]);
    const ready = made.filter((a) => a.status === 'READY');
    if (!ready.length) {
      const safeError = made[0]?.safeErrorMessage ?? undefined;
      return { status: 'FAILED', retry: false, errorCode: 'IMAGE_FAILED', safeError };
    }
    const keys = new Set(ready.map((a) => a.assetKey));
    // A new photo that failed is stored too, so that it counts as failed and can be made again
    const isNew = new Set(never.pictures.map((p) => p.asset_key));
    const stored = made.filter((a) => a.status === 'READY' || isNew.has(a.assetKey));
    await inTenant(run, async (tx) => {
      await addVersion(tx, website.id, {
        spec: never.spec,
        assets: { ...version.assets, ...Object.fromEntries(stored.map((a) => [a.assetKey, a.id])) },
        dataVersion: version.dataVersion,
        warnings: version.warnings.filter((w) => ![...keys].some((k) => w.startsWith(`Image “${k}”`))),
        source: 'IMAGE',
        jobId: job.id,
      });
      await audit(
        tx,
        job.tenantId,
        job.createdByUserId,
        'website.photos_regenerated',
        'website',
        website.id,
        {
          made: ready.length,
          failed: made.length - ready.length,
        },
      );
    });
  }
  await setJobStage(run, 'AWAITING_REVIEW');
  return { status: 'COMPLETED', retry: false };
}
