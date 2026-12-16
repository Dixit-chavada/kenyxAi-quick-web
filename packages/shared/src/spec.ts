import { z } from 'zod';
import { demoAppSchema } from './demo.ts';

export const TEMPLATE_KEYS = [
  'manufacturing',
  'jewelry',
  'healthcare',
  'hospitality',
  'professional',
  'retail',
  'construction',
  'education',
  'agriculture',
  'general',
  // Added later; keys are only ever appended so stored websites keep rendering.
  'electronics',
  'automotive',
  'beauty',
  'technology',
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export const PALETTES = ['primary', 'alternate'] as const;
export type Palette = (typeof PALETTES)[number];
export const HERO_LAYOUTS = ['split', 'full', 'framed'] as const;
export type HeroLayout = (typeof HERO_LAYOUTS)[number];
export const ASPECT_RATIOS = ['16:9', '4:3', '1:1', '3:4'] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
/** Icons the site renderer draws. The AI may only pick a key. */
export const ICON_KEYS = [
  'laptop',
  'monitor',
  'smartphone',
  'cpu',
  'hard_drive',
  'printer',
  'wifi',
  'headphones',
  'gamepad',
  'projector',
  'camera',
  'wrench',
  'refresh',
  'settings',
  'zap',
  'package',
  'truck',
  'shopping_bag',
  'factory',
  'building',
  'home',
  'layers',
  'droplet',
  'leaf',
  'sun',
  'utensils',
  'coffee',
  'scissors',
  'shirt',
  'gem',
  'heart',
  'activity',
  'book',
  'graduation',
  'briefcase',
  'file',
  'users',
  'message',
  'car',
  'map_pin',
  'sparkles',
] as const;
export type IconKey = (typeof ICON_KEYS)[number];

/*
 * A website's look, chosen in code (never by the AI) so that sites of one tenant, one meeting and
 * one industry differ. Optional: websites made before it keep the template's own look.
 */
export const DESIGN_HEROES = ['split', 'full', 'framed', 'stacked', 'collage'] as const;
export const FONT_PAIRS = ['grotesk', 'serif', 'industrial', 'editorial', 'modern'] as const;
// Values are only ever appended, so stored designs keep rendering.
export const SERVICE_STYLES = ['rows', 'cards', 'numbered', 'tiles', 'bento', 'showcase'] as const;
export const PROCESS_STYLES = ['timeline', 'cards', 'list', 'zigzag', 'band'] as const;
/** The about section: text beside its heading or picture, a pull quote, or a highlighted panel. */
export const STORY_STYLES = ['split', 'quote', 'panel'] as const;
/** The "why us" points: a checklist, or a grid of numbered cards. */
export const POINT_STYLES = ['checks', 'grid'] as const;
export const FAQ_STYLES = ['boxed', 'lines'] as const;
export const SHAPES = ['sharp', 'soft', 'round'] as const;
/** Illustrative product screens drawn in HTML and CSS for a digital product idea; always tagged "Sample". */
export const MOCKUP_KINDS = [
  'scores',
  'fixtures',
  'table',
  'games',
  'listings',
  'dashboard',
  'articles',
] as const;
export type MockupKind = (typeof MOCKUP_KINDS)[number];
/**
 * Animated "how work moves" panels for businesses, chosen and labelled in code from the trade and the
 * site's own process or services; always tagged "Illustration" and never showing real figures.
 */
export const OPS_KINDS = [
  'machining',
  'production',
  'orders',
  'pipeline',
  'appointments',
  'route',
  'workflow',
] as const;
export type OpsKind = (typeof OPS_KINDS)[number];
/** In a sample screen, one cell may show a value changing over time: "182/4→186/4→192/5". */
export const SEQUENCE_MARK = '→';
const designName = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/);
export const designSchema = z.strictObject({
  /** A palette name from the site's catalogue; an unknown name falls back to the template palette. */
  palette: designName,
  hero: z.enum(DESIGN_HEROES),
  fonts: z.enum(FONT_PAIRS),
  /** A motif name, or "none" for texture only. */
  motif: designName,
  services: z.enum(SERVICE_STYLES),
  about: z.enum(['left', 'right']),
  process: z.enum(PROCESS_STYLES),
  faq: z.enum(FAQ_STYLES),
  shape: z.enum(SHAPES),
  /** Added later; designs made before them render as "split" and "checks". */
  story: z.enum(STORY_STYLES).optional(),
  points: z.enum(POINT_STYLES).optional(),
});
export type Design = z.infer<typeof designSchema>;

// ---------- What the AI is asked for (kept loose; limits are enforced below) ----------

const factIds = z.array(z.string()).describe('Supporting fact ids');
/*
 * The draft schema is compiled into a grammar the model must follow, and that grammar has a size
 * limit. So it stays flat: no optional fields, no long enums, one item shape for every list.
 * Icons, image keys and every limit are checked in code after the response (pipeline/checks.ts).
 */
const imageKey = z.string().nullable().describe('asset_key or null');
const draftItem = z.object({
  title: z.string(),
  description: z.string(),
  fact_ids: factIds,
  suggested: z.boolean().default(false).describe('true for an offering you added'),
  icon: z.string().default('').describe('icon name or ""'),
  image_key: z.string().default('').describe('catalog: asset_key or ""'),
  category: z.string().default('').describe('catalog: its category or ""'),
  details: z.array(z.string()).default([]).describe('catalog: stated facts such as pack sizes'),
});

/** A whole section written by the AI to complete the site, not taken from the owner's words. */
const draftAdded = z.boolean().default(false).describe('true for a section you added');

export const draftSectionSchema = z.union([
  z.object({
    type: z.literal('hero'),
    eyebrow: z.string().nullable(),
    headline: z.string(),
    subheadline: z.string(),
    image_key: imageKey,
    fact_ids: factIds,
  }),
  z.object({
    type: z.literal('about'),
    heading: z.string(),
    paragraphs: z.array(z.string()),
    image_key: imageKey,
    fact_ids: factIds,
    suggested: draftAdded,
  }),
  // Every list of items shares one shape; intro and image_key are null where a type has none.
  z.object({
    type: z.enum(['services', 'products', 'catalog', 'process', 'differentiators', 'faq']),
    heading: z.string(),
    intro: z.string().nullable(),
    items: z.array(draftItem),
    image_key: imageKey,
    fact_ids: factIds,
    suggested: draftAdded,
  }),
  z.object({
    // A sample screen of a digital product is a mockup_<kind>; each label is one row, cells split by "|"
    type: z.enum([
      'industries',
      'materials',
      'technologies',
      ...MOCKUP_KINDS.map((k) => `mockup_${k}` as `mockup_${MockupKind}`),
    ]),
    heading: z.string(),
    labels: z.array(z.string()),
    fact_ids: factIds,
    suggested: draftAdded,
  }),
  z.object({
    type: z.literal('gallery'),
    heading: z.string(),
    image_keys: z.array(z.string()),
    fact_ids: factIds,
  }),
  // A closing contact section, or a call-to-action band between sections
  z.object({ type: z.enum(['contact', 'cta']), heading: z.string(), text: z.string(), fact_ids: factIds }),
]);
/** As written by the AI, or stored from an earlier prompt version: new fields may be missing. */
export type DraftSection = z.input<typeof draftSectionSchema>;

export const websiteDraftSchema = z.object({
  pages: z.array(
    z.object({
      slug: z.string().describe('"home" for the first page, otherwise a short lowercase slug'),
      nav_label: z.string(),
      seo_title: z.string(),
      seo_description: z.string(),
      sections: z.array(draftSectionSchema),
    }),
  ),
});
export type WebsiteDraft = z.input<typeof websiteDraftSchema>;

export const websitePlanSchema = z.object({
  template_key: z.enum(TEMPLATE_KEYS),
  palette: z.enum(PALETTES),
  hero_layout: z.enum(HERO_LAYOUTS),
  site_type: z.enum(['one_page', 'multi_page']),
  purpose: z.string(),
  visual_direction: z.string(),
  // Art direction. Names are checked in code; the code chooses the final design from them.
  positioning: z.string().default('').describe('How the business should come across, in one sentence'),
  audience: z.string().default('').describe('Who the website is for'),
  mood: z.string().default('').describe('The feel of the website in a few words'),
  look: z.enum(['dark', 'light']).default('light'),
  palettes: z.array(z.string()).default([]).describe('Up to three palette names, best first'),
  heroes: z.array(z.string()).default([]).describe('Up to three hero layouts, best first'),
  fonts: z.array(z.string()).default([]).describe('Up to two font pairs, best first'),
  motifs: z.array(z.string()).default([]).describe('Up to two motif names, or "none"'),
  services_style: z.string().default('').describe('One services style'),
  sections: z
    .array(z.string())
    .default([])
    .describe('The sections of this website in order, each "type: what it covers for this business"'),
  omitted_topics: z.array(z.string()).describe('Topics to leave out because no fact supports them'),
  images: z.array(
    z.object({
      asset_key: z.string().describe('hero_main for the hero, then service_1, service_2, about_1 and so on'),
      purpose: z.string(),
      visual_description: z.string(),
      alt_text: z.string(),
      aspect_ratio: z.enum(ASPECT_RATIOS),
      style: z.string(),
    }),
  ),
});
/** As planned, or stored before art direction existed: those fields may be missing. */
export type WebsitePlan = z.input<typeof websitePlanSchema>;

// ---------- What may be stored and rendered (strict) ----------

const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[<>]|javascript:|data:/i.test(s), 'Markup is not allowed in website text');
export const ASSET_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const key = z.string().regex(ASSET_KEY);
const ids = z.array(z.string().max(60)).max(60);
const item = z.strictObject({
  title: plain(120),
  description: plain(600),
  fact_ids: ids,
  /** Added by the AI as a typical offering that fits what the owner said; a person confirms it. */
  suggested: z.literal(true).optional(),
  icon: z.enum(ICON_KEYS).optional(),
});

/** Set on a whole section the AI added to complete the site; a person confirms it. */
const added = z.literal(true).optional();

export const sectionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('hero'),
    eyebrow: plain(80).nullable(),
    headline: plain(140),
    subheadline: plain(320),
    image_key: key.nullable(),
    fact_ids: ids,
  }),
  z.strictObject({
    type: z.literal('about'),
    heading: plain(120),
    paragraphs: z.array(plain(900)).min(1).max(5),
    image_key: key.nullable(),
    fact_ids: ids,
    suggested: added,
  }),
  z.strictObject({
    type: z.enum(['services', 'products']),
    heading: plain(120),
    intro: plain(400).nullable(),
    items: z.array(item).min(1).max(12),
    image_key: key.nullable(),
    fact_ids: ids,
    suggested: added,
  }),
  z.strictObject({
    type: z.enum(['process', 'differentiators', 'faq']),
    heading: plain(120),
    items: z.array(item).min(1).max(10),
    fact_ids: ids,
    suggested: added,
  }),
  z.strictObject({
    type: z.literal('catalog'),
    heading: plain(120),
    intro: plain(400).nullable(),
    items: z
      .array(
        item.extend({
          image_key: key.optional(),
          /** Added later: the category a visitor can filter by, and facts such as pack sizes. */
          category: plain(40).optional(),
          details: z.array(plain(60)).min(1).max(4).optional(),
        }),
      )
      .min(1)
      .max(16),
    fact_ids: ids,
    suggested: added,
    /** A featured row of a catalog shown in full on this page of the site. */
    more: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,39}$/)
      .optional(),
  }),
  z.strictObject({
    type: z.enum(['industries', 'materials', 'technologies']),
    heading: plain(120),
    labels: z.array(plain(120)).min(1).max(16),
    fact_ids: ids,
    suggested: added,
  }),
  z.strictObject({
    type: z.literal('mockup'),
    kind: z.enum(MOCKUP_KINDS),
    heading: plain(120),
    /** Clearly fictional sample rows; each row is a few short cells */
    rows: z
      .array(z.array(plain(80)).min(1).max(6))
      .min(1)
      .max(8),
    fact_ids: ids,
    suggested: added,
  }),
  z.strictObject({
    type: z.literal('ops'),
    kind: z.enum(OPS_KINDS),
    heading: plain(120),
    /** The stages or items the panel animates, from the site's own process or services */
    steps: z.array(plain(60)).min(2).max(6),
    fact_ids: ids,
    /** The steps show how the trade typically works, not this business's own record. */
    trade: z.literal(true).optional(),
  }),
  z.strictObject({
    type: z.literal('gallery'),
    heading: plain(120),
    image_keys: z.array(key).min(1).max(8),
    fact_ids: ids,
  }),
  z.strictObject({
    type: z.enum(['contact', 'cta']),
    heading: plain(120),
    text: plain(400),
    fact_ids: ids,
  }),
]);
export type SiteSection = z.infer<typeof sectionSchema>;

export const pageSchema = z.strictObject({
  slug: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  nav_label: plain(40),
  seo_title: plain(70),
  seo_description: plain(170),
  sections: z.array(sectionSchema).min(1).max(16),
});

export const websiteSpecSchema = z
  .strictObject({
    schema_version: z.literal(1),
    business_name: plain(160),
    theme: z.strictObject({
      template_key: z.enum(TEMPLATE_KEYS),
      palette: z.enum(PALETTES),
      hero_layout: z.enum(HERO_LAYOUTS),
    }),
    /** Set by the server from reviewed data, never by the AI. */
    contact: z.strictObject({
      phone: z
        .string()
        .regex(/^\+\d{7,15}$/)
        .nullable(),
    }),
    images: z.record(key, z.strictObject({ alt: plain(250) })),
    /** Optional, added later: the look chosen for this website. */
    design: designSchema.optional(),
    /** Optional, added later: the owner's own description and area, for the footer. */
    profile: z.strictObject({ summary: plain(300).nullable(), area: plain(160).nullable() }).optional(),
    /** Optional, added later: demo software with sample data, when the owner needs software. */
    demo_app: demoAppSchema.optional(),
    pages: z.array(pageSchema).min(1).max(5),
  })
  .superRefine((spec, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (spec.pages[0]?.slug !== 'home') fail('The first page must be "home"');
    if (new Set(spec.pages.map((p) => p.slug)).size !== spec.pages.length) fail('Page slugs must be unique');
    if (spec.pages[0]?.sections[0]?.type !== 'hero') fail('The home page must start with a hero');
    const slugs = new Set(spec.pages.map((p) => p.slug));
    for (const p of spec.pages)
      for (const s of p.sections)
        if (s.type === 'catalog' && s.more && (s.more === p.slug || !slugs.has(s.more)))
          fail(`A featured catalog must link to another page of the site, not "${s.more}"`);
    for (const used of imageKeysIn(spec.pages.flatMap((p) => p.sections))) {
      if (!spec.images[used]) fail(`Unknown image "${used}"`);
    }
  });
export type WebsiteSpec = z.infer<typeof websiteSpecSchema>;

export function imageKeysIn(sections: (SiteSection | DraftSection)[]): string[] {
  return sections.flatMap((s) => [
    ...('image_keys' in s ? s.image_keys : 'image_key' in s && s.image_key ? [s.image_key] : []),
    ...('items' in s
      ? s.items.flatMap((i) =>
          'image_key' in i && typeof i.image_key === 'string' && i.image_key ? [i.image_key] : [],
        )
      : []),
  ]);
}

/**
 * A name for a group of products, not a product: "Milk products", "Dairy items", "Electrical goods",
 * "All types of jewellery", "Various sweets". It may name a category, never a product card or an
 * offering on its own.
 */
const PRODUCT_GROUP =
  /\b(?:products|items|goods|varieties)$|^(?:all|various|different|many|assorted|other)\s+(?:types?|kinds?|sorts?|varieties|ranges?)\s+of\b|^(?:various|assorted|other)\s+\w|\b(?:types?|kinds?|range) of (?:products|items|goods)\b/iu;
/** A whole trade's goods named in one or two words: a category too, never one product. */
const BARE_GROUP =
  /^(?:sweets|mithai|spare parts|dairy|groceries|grocery|jewell?ery|electricals?|electronics|hardware|stationery|garments|clothing|furniture|cosmetics)$/iu;
export const isProductGroup = (title: string): boolean => {
  const t = title.trim().replace(/[.!]+$/, '');
  return PRODUCT_GROUP.test(t) || BARE_GROUP.test(t);
};

/**
 * What the AI added to complete the site: whole sections (listed once, by heading) and single
 * items in sections taken from the owner's words. A person must confirm them before approving.
 */
export function suggestedItems(spec: WebsiteSpec): { page: string; section: string; title: string }[] {
  return spec.pages.flatMap((p) =>
    p.sections.flatMap((s) => {
      if (!('heading' in s)) return [];
      if ('suggested' in s && s.suggested) return [{ page: p.slug, section: s.heading, title: s.heading }];
      return 'items' in s
        ? s.items
            .filter((i) => i.suggested)
            .map((i) => ({ page: p.slug, section: s.heading, title: i.title }))
        : [];
    }),
  );
}

/** Every piece of visitor-facing copy in a section, for content checks. */
export function sectionTexts(s: SiteSection | DraftSection): string[] {
  const out: (string | null)[] = [];
  if ('headline' in s) out.push(s.eyebrow, s.headline, s.subheadline);
  if ('heading' in s) out.push(s.heading);
  if ('paragraphs' in s) out.push(...s.paragraphs);
  if ('intro' in s) out.push(s.intro);
  if ('items' in s)
    out.push(
      ...s.items.flatMap((i) => [
        i.title,
        i.description,
        ...('category' in i && i.category ? [i.category] : []),
        ...('details' in i && i.details ? i.details : []),
      ]),
    );
  if ('labels' in s) out.push(...s.labels);
  if ('rows' in s) out.push(...s.rows.flat());
  if ('steps' in s) out.push(...s.steps);
  if ('text' in s) out.push(s.text);
  return out.filter((t): t is string => !!t);
}
