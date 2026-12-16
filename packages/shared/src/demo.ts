import { z } from 'zod';

/*
 * Demo software: an admin panel with sample data, made when the interview shows the owner needs
 * software (accounts, stock, billing, orders, bookings…). It is rendered as static HTML with no
 * scripts, like the website, and every screen says that its figures are sample data.
 *
 * The AI picks and fills generic building blocks; it never writes markup. Dashboard, Reports and
 * Settings are always there; the business menus between them come from the interview.
 */

/** What the owner needs, as read from the interview. "website" when unsure. */
export const SOFTWARE_NEEDS = ['website', 'software', 'both'] as const;
export type SoftwareNeed = (typeof SOFTWARE_NEEDS)[number];

/** The building blocks the demo renderer draws. Values are only ever appended. */
export const DEMO_BLOCKS = [
  'kpis',
  'line',
  'bar',
  'donut',
  'table',
  'board',
  'kanban',
  'schedule',
  'timeline',
  'progress',
  'details',
  'form',
] as const;
export type DemoBlockKind = (typeof DEMO_BLOCKS)[number];

/** Icons the demo renderer draws for menus. The AI may only pick a key; others fall back in code. */
export const APP_ICON_KEYS = [
  'grid',
  'chart',
  'settings',
  'cart',
  'receipt',
  'wallet',
  'users',
  'user',
  'package',
  'boxes',
  'truck',
  'route',
  'calendar',
  'clock',
  'clipboard',
  'file',
  'wrench',
  'factory',
  'cpu',
  'droplet',
  'leaf',
  'heart',
  'book',
  'graduation',
  'store',
  'tag',
  'star',
  'map_pin',
  'phone',
  'layers',
  'activity',
  'scissors',
  'utensils',
  'car',
  'gem',
  'home',
  'briefcase',
  'check',
] as const;
export type AppIconKey = (typeof APP_ICON_KEYS)[number];

/** Pages every demo has, around the business menus. */
export const DEMO_FIXED_PAGES = ['login', 'dashboard', 'reports', 'settings'] as const;

// ---------- What the AI is asked for (small and flat; checked in code afterwards) ----------

const draftBlock = z.object({
  kind: z.enum(DEMO_BLOCKS),
  title: z.string(),
  columns: z.array(z.string()).describe('Headers, chart labels, stages or days; see the rules per kind'),
  rows: z.array(z.string()).describe('One row per entry, cells separated by " | "'),
});
export type DemoBlockDraft = z.infer<typeof draftBlock>;

export const demoAppDraftSchema = z.object({
  app_name: z.string().describe('Short product name, such as "Mahisagar Dairy Manager"'),
  currency: z.string().describe('Currency symbol, such as ₹'),
  modules: z.array(
    z.object({
      name: z.string().describe('Menu label, one to three words'),
      icon: z.string(),
      summary: z.string(),
      action: z.string().describe('Main button, such as "New order"'),
      blocks: z.array(draftBlock),
    }),
  ),
  dashboard: z.array(draftBlock),
  reports: z.array(draftBlock),
  settings: z.array(z.string()).describe('"Setting | sample value" rows'),
  roles: z.array(z.string()).describe('"Role | what they can do" rows'),
  requirements: z.object({
    problems: z.array(z.string()),
    priorities: z.array(z.string()),
    nice_to_have: z.array(z.string()),
  }),
});
export type DemoAppDraft = z.infer<typeof demoAppDraftSchema>;

// ---------- What may be stored and rendered (strict) ----------

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[<>]|javascript:|data:/i.test(s), 'Markup is not allowed in demo text');
/** A cell may be empty (a table cell with nothing in it). */
const cell = z
  .string()
  .trim()
  .max(120)
  .refine((s) => !/[<>]|javascript:|data:/i.test(s), 'Markup is not allowed in demo text');

export const demoBlockSchema = z.strictObject({
  kind: z.enum(DEMO_BLOCKS),
  title: text(80),
  columns: z.array(cell).max(14),
  rows: z.array(z.array(cell).min(1).max(14)).min(1).max(24),
});
export type DemoBlock = z.infer<typeof demoBlockSchema>;

export const DEMO_SLUG = /^[a-z][a-z0-9-]{0,39}$/;

export const demoAppSchema = z
  .strictObject({
    app_name: text(60),
    currency: z.string().trim().min(1).max(4),
    modules: z
      .array(
        z.strictObject({
          slug: z.string().regex(DEMO_SLUG),
          name: text(40),
          icon: z.enum(APP_ICON_KEYS),
          summary: text(240),
          action: text(40).nullable(),
          blocks: z.array(demoBlockSchema).min(1).max(6),
        }),
      )
      .min(3)
      .max(6),
    dashboard: z.array(demoBlockSchema).min(1).max(8),
    reports: z.array(demoBlockSchema).min(1).max(6),
    settings: z.array(z.strictObject({ label: text(60), value: cell })).max(12),
    roles: z.array(z.strictObject({ role: text(40), access: text(160) })).max(8),
  })
  .superRefine((app, ctx) => {
    const slugs = app.modules.map((m) => m.slug);
    if (new Set(slugs).size !== slugs.length)
      ctx.addIssue({ code: 'custom', message: 'Module slugs repeat' });
    for (const s of slugs)
      if ((DEMO_FIXED_PAGES as readonly string[]).includes(s))
        ctx.addIssue({ code: 'custom', message: `"${s}" is a fixed page` });
  });
export type DemoApp = z.infer<typeof demoAppSchema>;

/**
 * Where a link to the demo software opens: the dashboard, the first page of its menu. The sign-in
 * page before it is decorative and links on to the dashboard.
 */
export const DEMO_ENTRY_PAGE = 'dashboard';

/** The slugs of every page of a demo, in menu order, the decorative sign-in page first. */
export const demoPages = (app: DemoApp): string[] => [
  'login',
  'dashboard',
  ...app.modules.map((m) => m.slug),
  'reports',
  'settings',
];

// ---------- The need, and the requirement document (admin only) ----------

export interface SoftwareEvidence {
  /** What the software should do, in English */
  value: string;
  /** The owner's own words, as in the transcript */
  quote: string;
  confidence: 'high' | 'medium' | 'low';
}
export interface RequirementDoc {
  /** The problem as the owner described it, in English */
  problems: string[];
  /** Proposed modules: the demo's business menus */
  modules: { name: string; summary: string }[];
  /** Users and what they do */
  roles: { role: string; access: string }[];
  priorities: string[];
  niceToHave: string[];
  generatedAt: string;
}
/** Stored on the business. Shown only in the admin panel. */
export interface SoftwareInfo {
  need: SoftwareNeed;
  confidence: 'high' | 'medium' | 'low' | null;
  evidence: SoftwareEvidence[];
  /** "ai" from the interview, "admin" when a person changed it */
  source: 'ai' | 'admin';
  requirements: RequirementDoc | null;
}

// Stored documents can come from earlier versions of the app (fields missing, snake_case keys,
// objects where text is expected). These read any of them into the current shape and never throw.
const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
/** Any value as one line of text: strings as they are, objects by their text values. */
function textOf(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(', ');
  if (isObject(v)) return Object.values(v).map(textOf).filter(Boolean).join(': ');
  return '';
}
const textsOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).map(textOf).filter(Boolean);
const pairsOf = <A extends string, B extends string>(v: unknown, a: A, b: B) =>
  (Array.isArray(v) ? v : []).flatMap((item): Record<A | B, string>[] => {
    if (!isObject(item)) {
      const text = textOf(item);
      return text ? [{ [a]: text, [b]: '' } as Record<A | B, string>] : [];
    }
    const first = textOf(item[a]);
    const second = textOf(item[b]);
    return first || second ? [{ [a]: first, [b]: second } as Record<A | B, string>] : [];
  });
const CONFIDENCE = ['high', 'medium', 'low'] as const;
const confidenceOf = (v: unknown) =>
  (CONFIDENCE as readonly unknown[]).includes(v) ? (v as SoftwareEvidence['confidence']) : null;

/** A stored software need in the current shape, or null when there is none. */
export function softwareInfoOf(raw: unknown): SoftwareInfo | null {
  if (!isObject(raw)) return null;
  const evidence = (Array.isArray(raw.evidence) ? raw.evidence : []).flatMap((e): SoftwareEvidence[] => {
    if (!isObject(e)) {
      const quote = textOf(e);
      return quote ? [{ value: '', quote, confidence: 'medium' }] : [];
    }
    const quote = textOf(e.quote);
    const value = textOf(e.value);
    return quote || value ? [{ value, quote, confidence: confidenceOf(e.confidence) ?? 'medium' }] : [];
  });
  const r = raw.requirements;
  return {
    need: (SOFTWARE_NEEDS as readonly unknown[]).includes(raw.need) ? (raw.need as SoftwareNeed) : 'website',
    confidence: confidenceOf(raw.confidence),
    evidence,
    source: raw.source === 'admin' ? 'admin' : 'ai',
    requirements: isObject(r)
      ? {
          problems: textsOf(r.problems),
          modules: pairsOf(r.modules, 'name', 'summary'),
          roles: pairsOf(r.roles, 'role', 'access'),
          priorities: textsOf(r.priorities),
          niceToHave: textsOf(r.niceToHave ?? r.nice_to_have),
          generatedAt: typeof r.generatedAt === 'string' ? r.generatedAt : '',
        }
      : null,
  };
}

/**
 * Whether the person who ran the meeting should be asked what to make, because the interview
 * hinted at software without saying it clearly. True only while the AI's reading stands (no person
 * has chosen yet) and the owner's own words about software were kept, but the reading either stayed
 * at "website" (every hint was unsure) or is of low confidence. Never when nothing pointed to
 * software, when the need was never read (older businesses), or once a person chose.
 */
export function softwareUnclear(info: SoftwareInfo | null | undefined): boolean {
  if (!info || info.source !== 'ai' || info.evidence.length === 0) return false;
  return info.need === 'website' || info.confidence === 'low';
}

/** The requirement document as Markdown, for download. */
export function requirementsMarkdown(business: string, info: SoftwareInfo): string {
  const r = info.requirements;
  const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- None stated');
  const lines = [
    `# Software requirements: ${business}`,
    '',
    `Need: ${info.need}${info.confidence ? ` (confidence ${info.confidence})` : ''}`,
    '',
    '## The problem, in the owner’s words',
    list(info.evidence.map((e) => `“${e.quote}” (${e.value})`)),
  ];
  if (r) {
    lines.push(
      '',
      '## The problem',
      list(r.problems),
      '',
      '## Proposed modules',
      list(r.modules.map((m) => `${m.name}: ${m.summary}`)),
      '',
      '## Users and roles',
      list(r.roles.map((u) => `${u.role}: ${u.access}`)),
      '',
      '## Priorities',
      list(r.priorities),
      '',
      '## Nice to have',
      list(r.niceToHave),
      '',
      r.generatedAt
        ? `Generated ${r.generatedAt.slice(0, 10)}. The demo software uses sample data only.`
        : 'The demo software uses sample data only.',
    );
  }
  return `${lines.join('\n')}\n`;
}
