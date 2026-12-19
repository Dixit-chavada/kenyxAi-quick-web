import {
  APP_ICON_KEYS,
  DEMO_FIXED_PAGES,
  demoAppDraftSchema,
  demoAppSchema,
  demoPages,
  websiteSpecSchema,
  type AppIconKey,
  type BusinessStage,
  type DemoApp,
  type DemoAppDraft,
  type DemoBlock,
  type DemoBlockDraft,
  type RequirementDoc,
  type SoftwareInfo,
  type WebsiteSpec,
} from '@kenyx/shared';
import { renderAppPage } from '@kenyx/site';
import { and, eq } from 'drizzle-orm';
import { audit, metered } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, notFound, ProviderError } from '../errors.ts';
import { withRetry } from '../retry.ts';
import { NOT_ENGLISH } from './checks.ts';
import { inTenant, setJobStage, type JobRun, type Outcome } from './job.ts';
import {
  DEMO_PROMPT_VERSION,
  DEMO_SYSTEM,
  demoRepairUser,
  demoUser,
  factsFor,
  type Fact,
  type IndustryNotes,
} from './prompts.ts';
import { fillMissing, guideFor, guideForPrompt, missingModules, missingNote } from './trade-modules.ts';
import { addVersion, currentVersion } from './website.ts';

/** Demo software is made only when the owner needs software. */
export const wantsDemo = (software: SoftwareInfo | null | undefined): boolean =>
  software?.need === 'software' || software?.need === 'both';

const CURRENCY: Record<string, string> = { IN: '₹', GB: '£', US: '$', AE: 'AED', EU: '€' };
export const currencyFor = (region: string) => CURRENCY[region.toUpperCase()] ?? '₹';

// ---------- Checking what the AI wrote ----------

/** Plain text that the strict schema accepts: no markup, no script or data addresses. */
const clean = (s: string, max: number) =>
  s
    .replace(/[<>]/g, '')
    .replace(/\b(javascript|data):/gi, '$1 -')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const cells = (row: string, max = 120) => row.split('|').map((c) => clean(c, max));

/** "₹ 1,24,500", "48200", "12.5%", "2.4 L" → a number; null when there is none. */
export function numberOf(s: string | undefined): number | null {
  if (!s) return null;
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(s.replace(/\s+/g, ' '));
  if (!m) return null;
  let n = Number(m[0].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const rest = s
    .slice(m.index + m[0].length)
    .trim()
    .toLowerCase();
  if (/^(?:l|lakh|lac)\b/.test(rest)) n *= 1e5;
  else if (/^(?:cr|crore)\b/.test(rest)) n *= 1e7;
  else if (/^k\b/.test(rest)) n *= 1e3;
  return n;
}

const MIN_ROWS: Record<DemoBlockKind, number> = {
  kpis: 2,
  line: 1,
  bar: 1,
  donut: 2,
  table: 1,
  board: 1,
  kanban: 1,
  schedule: 1,
  timeline: 1,
  progress: 1,
  details: 1,
  form: 1,
};
type DemoBlockKind = DemoBlock['kind'];

/**
 * One block made safe and consistent: rows split into cells, cells cut to the columns, chart values
 * numeric. Null when nothing usable is left; `problems` says why, for the repair round.
 */
export function normalizeBlock(b: DemoBlockDraft, where: string, problems: string[]): DemoBlock | null {
  // Every screen already says its figures are sample data; titles need not.
  const title =
    clean(b.title, 80)
      .replace(/\s*[([]\s*(?:sample|demo)(?:\s+data)?\s*[)\]]/gi, '')
      .replace(/[\s,;:–-]+(?:sample|demo)(?:\s+data)?$/i, '')
      .trim() || 'Overview';
  const label = `${where}: "${title}" (${b.kind})`;
  const columns = b.columns
    .map((c) => clean(c, 60))
    .filter(Boolean)
    .slice(0, 14);
  if ([b.title, ...b.columns, ...b.rows].some((s) => NOT_ENGLISH.test(s))) {
    problems.push(`${label} uses Gujarati or Hindi script; write English letters only`);
  }
  let rows = b.rows
    .map((r) => cells(r))
    .filter((r) => r.some(Boolean) && !r.some((c) => NOT_ENGLISH.test(c)));
  const fail = (why: string) => {
    problems.push(`${label} ${why}`);
    return null;
  };
  switch (b.kind) {
    case 'kpis':
      rows = rows.filter((r) => r.length >= 2 && r[0] && r[1]).slice(0, 4);
      break;
    case 'line':
    case 'bar': {
      if (columns.length < 2) return fail('needs at least two labels in columns');
      rows = rows
        .filter((r) => r.length >= 2 && r[0])
        .slice(0, 2)
        .map((r) => [r[0]!, ...columns.map((_, i) => String(numberOf(r[i + 1]) ?? 0))]);
      if (rows.some((r) => r.slice(1).every((v) => v === '0'))) return fail('has a series with no numbers');
      break;
    }
    case 'donut':
      rows = rows
        .filter((r) => r[0] && (numberOf(r[1]) ?? 0) > 0)
        .slice(0, 6)
        .map((r) => [r[0]!, String(numberOf(r[1]))]);
      break;
    case 'progress':
      rows = rows
        .filter((r) => r[0] && numberOf(r[1]) !== null)
        .slice(0, 6)
        .map((r) => {
          const value = numberOf(r[1])!;
          const target = numberOf(r[2]);
          return [r[0]!, String(value), String(target && target > 0 ? target : Math.max(value, 1))];
        });
      break;
    case 'table':
      if (columns.length < 2) return fail('needs at least two headers in columns');
      rows = rows.slice(0, 12).map((r) => columns.map((_, i) => r[i] ?? ''));
      break;
    case 'kanban': {
      if (columns.length < 2) return fail('needs at least two stages in columns');
      const stage = (s: string) => columns.find((c) => c.toLowerCase() === s.toLowerCase());
      rows = rows.filter((r) => r[1] && stage(r[0] ?? '')).map((r) => [stage(r[0]!)!, r[1]!, r[2] ?? '']);
      rows = rows.slice(0, 14);
      break;
    }
    case 'schedule': {
      if (columns.length < 2) return fail('needs the days in columns');
      const day = (s: string) => columns.find((c) => c.toLowerCase() === s.toLowerCase());
      rows = rows
        .filter((r) => r[2] && day(r[0] ?? ''))
        .slice(0, 14)
        .map((r) => [day(r[0]!)!, r[1] ?? '', r[2]!, r[3] ?? '']);
      break;
    }
    case 'board':
      rows = rows
        .filter((r) => r[0] && r[1])
        .slice(0, 8)
        .map((r) => {
          const pct = numberOf(r[3]);
          return [r[0]!, r[1]!, r[2] ?? '', pct === null ? '' : String(Math.max(0, Math.min(100, pct)))];
        });
      break;
    case 'timeline':
      rows = rows
        .filter((r) => r[1])
        .slice(0, 8)
        .map((r) => [r[0] ?? '', r[1]!, r[2] ?? '']);
      break;
    case 'details':
      rows = rows
        .filter((r) => r[0] && r[1])
        .slice(0, 10)
        .map((r) => [r[0]!, r.slice(1).join(' · ')]);
      break;
    case 'form':
      rows = rows
        .filter((r) => r[0])
        .slice(0, 10)
        .map((r) => [
          r[0]!,
          r[1] ?? '',
          /^(?:text|number|date|select)$/i.test(r[2] ?? '') ? r[2]!.toLowerCase() : 'text',
        ]);
      break;
  }
  if (rows.length < MIN_ROWS[b.kind]) return fail(`has too few usable rows (${rows.length})`);
  // Charts have their labels in columns; the other kinds that need none keep none.
  const keep = ['line', 'bar', 'table', 'kanban', 'schedule'].includes(b.kind);
  return { kind: b.kind, title, columns: keep ? columns : [], rows };
}

const slugify = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

const ICON_WORDS: [RegExp, AppIconKey][] = [
  [/order|sale|cart|purchase/i, 'cart'],
  [/bill|invoice|receipt|quotation|quote|estimate/i, 'receipt'],
  [/payment|fee|account|hisab|ledger|cash|expense|donation|collection/i, 'wallet'],
  [/customer|client|farmer|student|member|patient|donor|supplier|vendor|party|staff|team/i, 'users'],
  [/stock|inventory|product|item|material|feed/i, 'package'],
  [/deliver|dispatch|route|vehicle|transport/i, 'truck'],
  [/schedul|booking|appointment|batch|calendar|attendance|class/i, 'calendar'],
  [/job|task|work|project|repair|order card/i, 'clipboard'],
  [/machine|equipment/i, 'cpu'],
  [/milk|water|yield/i, 'droplet'],
  [/test|exam|course/i, 'graduation'],
];
const iconFor = (icon: string, name: string): AppIconKey => {
  const key = icon
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if ((APP_ICON_KEYS as readonly string[]).includes(key)) return key as AppIconKey;
  return ICON_WORDS.find(([re]) => re.test(name))?.[1] ?? 'layers';
};

/** The words that name a fixed page; a module by that name would duplicate it. */
const FIXED = /^(?:dashboard|home|overview|reports?|analytics|settings?|login|sign in)$/i;

/**
 * Turns the AI's answer into a demo that can be stored and rendered. Problems are listed for one
 * repair round; what is still wrong after it is left out, and too little left throws.
 */
export function buildDemoApp(
  draft: DemoAppDraft,
  currency: string,
): { app: DemoApp | null; problems: string[] } {
  const problems: string[] = [];
  const blocks = (list: DemoBlockDraft[], where: string, max: number) =>
    list
      .map((b) => normalizeBlock(b, where, problems))
      .filter((b): b is DemoBlock => !!b)
      .slice(0, max);

  const used = new Set<string>(DEMO_FIXED_PAGES);
  const modules: DemoApp['modules'] = [];
  for (const m of draft.modules) {
    const name = clean(m.name, 40);
    if (!name) continue;
    if (FIXED.test(name)) {
      problems.push(
        `The module "${name}" repeats a fixed page; Dashboard, Reports and Settings are added by the application`,
      );
      continue;
    }
    let slug = slugify(name) || 'module';
    if (!/^[a-z]/.test(slug)) slug = `m-${slug}`;
    while (used.has(slug)) slug = `${slug}-2`;
    // Key figures lead a page and its form comes after the records it adds to.
    const rank = (b: DemoBlock) => (b.kind === 'kpis' ? 0 : b.kind === 'form' ? 2 : 1);
    const content = blocks(m.blocks, `Module "${name}"`, 6).sort((a, b) => rank(a) - rank(b));
    if (!content.length) {
      problems.push(`The module "${name}" has no usable blocks`);
      continue;
    }
    used.add(slug);
    const summary = clean(m.summary, 240) || `${name} for the business.`;
    const action = clean(m.action, 40);
    modules.push({
      slug,
      name,
      icon: iconFor(m.icon, name),
      summary,
      action: action || null,
      blocks: content,
    });
  }
  if (modules.length < 3 || modules.length > 6) {
    problems.push(`There are ${modules.length} usable modules; give three to six`);
  }
  const dashboard = blocks(draft.dashboard, 'Dashboard', 8);
  if (!dashboard.some((b) => b.kind === 'kpis')) problems.push('The dashboard needs a kpis block first');
  if (!dashboard.some((b) => ['line', 'bar', 'donut'].includes(b.kind)))
    problems.push('The dashboard needs at least one chart');
  // The key figures always lead the dashboard.
  dashboard.sort((a, b) => Number(b.kind === 'kpis') - Number(a.kind === 'kpis'));
  const reports = blocks(draft.reports, 'Reports', 6);
  if (!reports.length) problems.push('The reports page has no usable blocks');
  const pairs = (rows: string[], max: number) =>
    rows
      .map((r) => cells(r))
      .filter((r) => r[0] && r[1] && !r.some((c) => NOT_ENGLISH.test(c)))
      .slice(0, max);
  const settings = pairs(draft.settings, 12).map((r) => ({
    label: r[0]!.slice(0, 60),
    value: r.slice(1).join(' · '),
  }));
  const roles = pairs(draft.roles, 8).map((r) => ({
    role: r[0]!.slice(0, 40),
    access: r.slice(1).join(' · ').slice(0, 160),
  }));

  const candidate = {
    app_name: clean(draft.app_name, 60) || 'Business Manager',
    currency: clean(draft.currency, 4) || currency,
    modules: modules.slice(0, 6),
    dashboard,
    reports,
    settings,
    roles,
  };
  const parsed = demoAppSchema.safeParse(candidate);
  if (!parsed.success) {
    problems.push(...parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`));
    return { app: null, problems };
  }
  return { app: parsed.data, problems };
}

/** The requirement document, from the owner's words and the demo's menus. */
export function requirementsFor(draft: DemoAppDraft, app: DemoApp): RequirementDoc {
  const list = (items: string[], max: number) =>
    items
      .map((s) => clean(s, 300))
      .filter((s) => s && !NOT_ENGLISH.test(s))
      .slice(0, max);
  return {
    problems: list(draft.requirements.problems, 8),
    modules: app.modules.map((m) => ({ name: m.name, summary: m.summary })),
    roles: app.roles,
    priorities: list(draft.requirements.priorities, 6),
    niceToHave: list(draft.requirements.nice_to_have, 6),
    generatedAt: new Date().toISOString(),
  };
}

/** Renders every page once, so a demo that cannot be drawn is never stored. */
export function assertRenders(spec: WebsiteSpec): void {
  if (!spec.demo_app) return;
  for (const page of demoPages(spec.demo_app)) renderAppPage({ spec, page, basePath: '' });
}

// ---------- Making it ----------

export interface DemoInput {
  businessId: string;
  businessName: string;
  facts: Fact[];
  software: SoftwareInfo;
  industry?: IndustryNotes;
  stage: BusinessStage;
  dataVersion: number;
}
export interface DemoOutput {
  app: DemoApp;
  requirements: RequirementDoc;
  tokens: { inputTokens: number; outputTokens: number; calls: number };
}

/**
 * Asks the AI for the demo once per job (stored, so a retry continues), with one repair round.
 * Throws when no usable demo results; the caller decides what that means.
 */
export async function generateDemo(run: JobRun, input: DemoInput): Promise<DemoOutput> {
  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai)
    throw new ProviderError(
      'config',
      'The AI text provider is not set up on the server.',
      'no text provider',
    );
  const tokens = { inputTokens: 0, outputTokens: 0, calls: 0 };
  const currency = currencyFor(ctx.config.DEFAULT_PHONE_REGION);

  const [saved] = await inTenant(run, (tx) =>
    tx
      .select({ output: t.websitePrompts.output })
      .from(t.websitePrompts)
      .where(
        and(
          eq(t.websitePrompts.jobId, job.id),
          eq(t.websitePrompts.businessId, input.businessId),
          eq(t.websitePrompts.kind, 'DEMO'),
        ),
      ),
  );
  if (saved) {
    const s = saved.output as { app: DemoApp; requirements: RequirementDoc };
    return { app: demoAppSchema.parse(s.app), requirements: s.requirements, tokens };
  }

  const ask = async (user: string): Promise<DemoAppDraft> => {
    const result = await metered(
      ctx,
      ai,
      { tenantId: job.tenantId, operation: 'demo_app', jobId: job.id, businessId: input.businessId },
      () =>
        withRetry(() =>
          ai.generate({ task: 'demo_app', system: DEMO_SYSTEM, user, schema: demoAppDraftSchema }),
        ),
      (r) => ({ usage: r.usage }),
    );
    tokens.inputTokens += result.usage.inputTokens;
    tokens.outputTokens += result.usage.outputTokens;
    tokens.calls++;
    return result.output;
  };
  const evidence = input.software.evidence.map((e) => ({ value: e.value, quote: e.quote }));
  const guide = guideFor(input.facts, evidence);
  const user = demoUser({
    businessName: input.businessName,
    facts: input.facts,
    need: { need: input.software.need, evidence },
    usual: guideForPrompt(guide),
    currency,
    industry: input.industry,
    stage: input.stage,
  });
  let draft = await ask(user);
  let built = buildDemoApp(draft, currency);
  const firstProblems = built.problems;
  if (built.problems.length) {
    // A module the trade needs is mentioned when the AI is asked again anyway, never a reason to ask.
    const missing = built.app ? missingModules(built.app, guide).map(missingNote) : [];
    draft = await ask(demoRepairUser(user, draft, [...built.problems, ...missing]));
    built = buildDemoApp(draft, currency);
  }
  // What the trade normally needs and the answer still lacks is added in code while there is room.
  const notes: string[] = [];
  if (built.app) {
    const filled = fillMissing(draft, built.app, guide, input.facts, currency);
    const complete = buildDemoApp(filled.draft, currency);
    if (complete.app) {
      built = complete;
      notes.push(...filled.notes);
    }
  }
  if (!built.app) {
    throw new ProviderError(
      'permanent',
      'The AI did not produce usable demo software.',
      `demo problems: ${built.problems.join('; ').slice(0, 1000)}`,
    );
  }
  const requirements = requirementsFor(draft, built.app);
  const output = { app: built.app, requirements };
  await inTenant(run, (tx) =>
    tx
      .insert(t.websitePrompts)
      .values({
        tenantId: job.tenantId,
        businessId: input.businessId,
        jobId: job.id,
        kind: 'DEMO',
        promptVersion: DEMO_PROMPT_VERSION,
        promptContent: `${DEMO_SYSTEM}\n\n${user}`,
        inputDataVersion: input.dataVersion,
        provider: ai.name,
        model: ai.model,
        output,
        validation: [...firstProblems, ...notes],
      })
      .onConflictDoNothing(),
  );
  return { app: built.app, requirements, tokens };
}

/** A warning for the reviewer when the demo could not be made; the website is kept either way. */
const NOT_MADE = 'The demo software could not be made';
/** Whether a version has no demo because making it failed */
export const demoFailed = (warnings: string[]) => warnings.some((w) => w.startsWith(NOT_MADE));
export const demoKept = (reason: string) =>
  `${NOT_MADE} again: ${reason} The one from the version before is kept.`;
export const demoWarning = (reason: string) =>
  `${NOT_MADE} this time: ${reason} The website is not affected; ask for the demo again from the business page.`;

/**
 * A DEMO job: makes demo software for the current website version and adds a version that has it,
 * keeping the website exactly as it is.
 */
export async function runDemo(run: JobRun): Promise<Outcome> {
  const { ctx, job } = run;
  await setJobStage(run, 'GENERATING_WEBSITE_CONTENT');
  const { business, website, version } = await inTenant(run, async (tx) => {
    const [business] = await tx.select().from(t.businesses).where(eq(t.businesses.id, job.businessId!));
    const [website] = await tx.select().from(t.websites).where(eq(t.websites.businessId, job.businessId!));
    const version = website && (await currentVersion(tx, website.id));
    if (!business || !website || !version) throw notFound('Website');
    return { business, website, version };
  });
  if (!wantsDemo(business.software)) {
    throw new AppError(409, 'NO_SOFTWARE_NEED', 'This business is marked as needing a website only.');
  }
  const accepted = await inTenant(run, (tx) =>
    tx
      .select({
        field: t.researchSources.fieldKey,
        claim: t.researchSources.claim,
        url: t.researchSources.url,
        by: t.researchSources.acceptedByUserId,
      })
      .from(t.researchSources)
      .where(eq(t.researchSources.businessId, business.id)),
  );
  const facts = factsFor(
    business.structuredData,
    accepted.filter((r) => r.by && !r.field.startsWith('industry_') && r.field !== 'business_name'),
  );
  const demo = await generateDemo(run, {
    businessId: business.id,
    businessName: version.websiteSpecification.business_name,
    facts,
    software: business.software!,
    stage: business.stage,
    dataVersion: business.dataVersion,
  });
  await setJobStage(run, 'CREATING_PREVIEWS');
  await inTenant(run, async (tx) => {
    const [done] = await tx
      .select({ id: t.websiteVersions.id })
      .from(t.websiteVersions)
      .where(and(eq(t.websiteVersions.websiteId, website.id), eq(t.websiteVersions.jobId, job.id)));
    if (done) return;
    const spec = websiteSpecSchema.parse({ ...version.websiteSpecification, demo_app: demo.app });
    assertRenders(spec);
    const next = await addVersion(tx, website.id, {
      spec,
      assets: version.assets,
      dataVersion: version.dataVersion,
      warnings: version.warnings.filter((w) => !demoFailed([w])),
      source: 'DEMO',
      jobId: job.id,
    });
    await tx
      .update(t.businesses)
      .set({ software: { ...business.software!, requirements: demo.requirements } })
      .where(eq(t.businesses.id, business.id));
    await audit(tx, job.tenantId, job.createdByUserId, 'website.demo_generated', 'website', website.id, {
      version: next,
      aiCalls: demo.tokens.calls,
      inputTokens: demo.tokens.inputTokens,
      outputTokens: demo.tokens.outputTokens,
    });
  });
  ctx.log.info({ jobId: job.id, businessId: business.id, demo: 'made' }, 'demo software was made');
  await setJobStage(run, 'AWAITING_REVIEW');
  return { status: 'COMPLETED', retry: false };
}
