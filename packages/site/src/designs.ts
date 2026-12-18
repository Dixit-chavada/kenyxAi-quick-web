import {
  DESIGN_HEROES,
  FAQ_STYLES,
  FONT_PAIRS,
  POINT_STYLES,
  PROCESS_STYLES,
  SERVICE_STYLES,
  SHAPES,
  STORY_STYLES,
  type Design,
  type TemplateKey,
} from '@kenyx/shared';
import { MOTIF_KEYS, type MotifKey } from './motifs.tsx';
import { isDark, PALETTE_COLORS, TEMPLATES, type PaletteName } from './templates.ts';

/**
 * Trades whose colours a visitor expects, from words in what the business does. A cold drinks shop
 * should look fresh and fizzy, not like a bank; a steel works strong and industrial. Each lists its
 * palettes best first; light and dark both where the trade suits both.
 */
export const INDUSTRY_PALETTES = {
  drinks: ['citrus-fizz', 'lime-aqua', 'berry-splash', 'night-fizz'],
  food: ['mango-tango', 'citrus-fizz', 'berry-splash', 'terracotta'],
  dairy: ['fresh-cream', 'meadow', 'lime-aqua', 'cream-red'],
  jewellery: ['royal-gold', 'rose-velvet', 'ruby-noir', 'emerald', 'plum'],
  industrial: ['safety-orange', 'steel-amber', 'blueprint', 'white-red'],
  clinic: ['teal-clinic', 'sky', 'sage', 'indigo-care'],
  school: ['crayon', 'sky', 'violet', 'forest'],
  events: ['marigold-fest', 'berry-splash', 'royal-gold', 'mango-tango'],
} as const satisfies Record<string, readonly PaletteName[]>;
export type Industry = keyof typeof INDUSTRY_PALETTES;

/** Words that point to each trade; the trade with the most matches wins, the first one on a tie. */
const INDUSTRY_WORDS: Record<Industry, RegExp> = {
  drinks:
    /\b(?:cold ?drinks?|soft ?drinks?|drinks?|beverages?|sodas?|colas?|juices?|juice centre|iced? tea|mocktails?|sherbets?|shakes?|milkshakes?|smoothies?|energy drinks?|packaged water|mineral water|ice ?creams?|kulfi|gola|soda shop)\b/gi,
  food: /\b(?:restaurants?|caf[eé]s?|food|snacks?|namkeens?|farsan|wafers?|bakery|bakeries|cakes?|sweets?|mithai|sweet shop|caterers?|catering|kitchens?|pizzas?|dhaba|thali|tiffin|chocolates?|biscuits?|khakhra|pickles?|spices?|masala)\b/gi,
  dairy: /\b(?:dairy|dairies|milk|ghee|paneer|curd|dahi|butter|mawa|khoa|cheese)\b/gi,
  jewellery:
    /\b(?:jewell?ers?|jewell?e?ry|jewels?|gold|diamonds?|silver ornaments?|ornaments?|bangles?|necklaces?|sarees?|boutiques?|fashion|garments?|clothing|clothes|textiles?|ethnic wear|bridal wear)\b/gi,
  industrial:
    /\b(?:steel|fabrication|fabricators?|cnc|vmc|machining|machine shop|engineering works?|manufactur\w*|factory|factories|foundry|castings?|forgings?|welding|industrial|sheet metal|lathe|hydraulics?|pumps?|valves?)\b/gi,
  clinic:
    /\b(?:clinics?|hospitals?|doctors?|dental|dentists?|physiotherapy|physio|pharmacy|chemists?|medical|diagnostics?|patholog\w*|health ?care|nursing|ayurved\w*|homeopath\w*)\b/gi,
  school:
    /\b(?:schools?|tuitions?|classes|coaching|academy|academies|education|preschool|play ?school|kindergarten|tutors?|institutes?|students?)\b/gi,
  events:
    /\b(?:weddings?|events?|decorat\w*|mandap|banquets?|party plot|parties|dj|photograph\w*|event planners?|tent house|celebrations?)\b/gi,
};

/** The trade the words describe, or null when none is clear. */
export function industryOf(text: string): Industry | null {
  let best: Industry | null = null;
  let most = 0;
  for (const [key, words] of Object.entries(INDUSTRY_WORDS) as [Industry, RegExp][]) {
    const n = text.match(words)?.length ?? 0;
    if (n > most) [best, most] = [key, n];
  }
  return best;
}

/** What an art-direction brief asked for. Unknown names are ignored. */
export interface Preferences {
  look?: 'dark' | 'light';
  palettes?: readonly string[];
  heroes?: readonly string[];
  fonts?: readonly string[];
  motifs?: readonly string[];
  services?: readonly string[];
}
function cleanPreferences(p: Preferences = {}) {
  const only = <T extends string>(list: readonly string[] | undefined, known: readonly T[]) =>
    (list ?? []).filter((x): x is T => (known as readonly string[]).includes(x)).slice(0, 3);
  return {
    look: p.look,
    palettes: only(p.palettes, Object.keys(PALETTE_COLORS) as PaletteName[]),
    heroes: only(p.heroes, DESIGN_HEROES),
    fonts: only(p.fonts, FONT_PAIRS),
    motifs: (p.motifs ?? [])
      .map((m) => (m === 'none' ? null : m))
      .filter((m): m is MotifKey | null => m === null || (MOTIF_KEYS as readonly string[]).includes(m))
      .slice(0, 2),
    services: only(p.services, SERVICE_STYLES),
  };
}

/** A design already in use, and how close it is to the website being designed. */
export interface UsedDesign {
  design: Design;
  template: TemplateKey;
  /** Owned by another owner of the same meeting */
  sameMeeting: boolean;
  /** 0 for the newest website of the tenant, 1 for the one before, and so on */
  recency: number;
}

/** FNV-1a: a small, stable hash, so the same business gets the same design on every run. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const core = (d: Pick<Design, 'palette' | 'hero' | 'fonts'>) => `${d.palette}|${d.hero}|${d.fonts}`;

/**
 * Chooses the look of one website. Hard rules: never the palette, hero and fonts of a recent website
 * of the tenant, and within one meeting a palette and a hero no other owner has. Among what is left,
 * the design least like the others wins, weighted towards the same meeting, the same industry and
 * recent websites; the seed (the business id) breaks ties, so a re-render is stable.
 */
export function chooseDesign(
  template: TemplateKey,
  seed: string,
  used: UsedDesign[],
  options: {
    avoid?: Design;
    prefer?: Preferences;
    /** What the business does, in words: picks colours that suit the trade (industryOf). */
    industry?: string;
  } = {},
): Design {
  const tpl = TEMPLATES[template];
  const prefer = cleanPreferences(options.prefer);
  const recent = used.filter((u) => u.recency < 20);
  const taken = new Set(recent.map((u) => core(u.design)));
  if (options.avoid) taken.add(core(options.avoid));
  const meeting = used.filter((u) => u.sameMeeting);
  const weight = (u: UsedDesign) =>
    (u.sameMeeting ? 5 : 1) * (u.template === template ? 3 : 1) * (1 / (1 + u.recency * 0.15));

  // A trade with colours of its own (drinks, food, dairy, jewellery, a steel works...) uses its own
  // palettes, best first; the brief's palettes count only among them, and its look only for trades
  // that suit dark and light alike (a dark, cool palette would make a drinks shop look like a bank).
  // Otherwise the template's palettes, narrowed to the brief's look (dark or light) when that leaves
  // some, plus the palettes the brief named from the whole catalogue.
  const trade = options.industry ? industryOf(options.industry) : null;
  const tradeList: readonly PaletteName[] = trade ? INDUSTRY_PALETTES[trade] : [];
  const look = trade && trade !== 'industrial' && trade !== 'jewellery' ? undefined : prefer.look;
  const base: readonly PaletteName[] = trade ? tradeList : tpl.designPalettes;
  const byLook = base.filter((p) => !look || isDark(PALETTE_COLORS[p].bg) === (look === 'dark'));
  const named = trade ? prefer.palettes.filter((p) => tradeList.includes(p)) : prefer.palettes;
  const palettes = [...new Set([...named, ...(byLook.length ? byLook : base)])];
  const candidates = palettes.flatMap((palette) =>
    DESIGN_HEROES.flatMap((hero) => FONT_PAIRS.map((fonts) => ({ palette: palette as string, hero, fonts }))),
  );
  /** A bonus for what the brief asked for, best first; it never overrides the variety rules. */
  const bonus = (list: readonly string[], value: string, top: number) => {
    const at = list.indexOf(value);
    return at < 0 ? 0 : top - at;
  };
  const pick = (rules: ((c: (typeof candidates)[number]) => boolean)[]) => {
    const allowed = candidates.filter((c) => rules.every((rule) => rule(c)));
    let best: (typeof candidates)[number] | null = null;
    let bestScore = Infinity;
    for (const c of allowed) {
      let score = 0;
      for (const u of used) {
        const d = u.design;
        score +=
          weight(u) *
          ((d.palette === c.palette ? 3 : 0) + (d.hero === c.hero ? 3 : 0) + (d.fonts === c.fonts ? 2 : 0));
      }
      score -=
        bonus(named, c.palette, 4) +
        bonus(prefer.heroes, c.hero, 3) +
        bonus(prefer.fonts, c.fonts, 2) +
        bonus(tradeList, c.palette, tradeList.length) / Math.max(1, tradeList.length);
      // A tiny, stable tiebreak from the seed
      score += (hash(`${seed}|${core(c)}`) % 1000) / 100_000;
      if (score < bestScore) [best, bestScore] = [c, score];
    }
    return best;
  };
  const fresh = (c: (typeof candidates)[number]) => !taken.has(core(c));
  const ownPalette = (c: (typeof candidates)[number]) => meeting.every((u) => u.design.palette !== c.palette);
  const ownHero = (c: (typeof candidates)[number]) => meeting.every((u) => u.design.hero !== c.hero);
  // The industry's latest sites: a new one takes another hero than the last four and other fonts than
  // the last two, so neighbours never share a layout or typography.
  const industry = used.filter((u) => u.template === template).sort((a, b) => a.recency - b.recency);
  const newHero = (c: (typeof candidates)[number]) =>
    industry.slice(0, 4).every((u) => u.design.hero !== c.hero);
  const newFonts = (c: (typeof candidates)[number]) =>
    industry.slice(0, 2).every((u) => u.design.fonts !== c.fonts);
  // Heroes and fonts both cycle; their pair must not repeat within the industry's last ten sites.
  const newPair = (c: (typeof candidates)[number]) =>
    industry.slice(0, 10).every((u) => u.design.hero !== c.hero || u.design.fonts !== c.fonts);
  // Relax only when a tenant has used up every combination.
  const chosen =
    pick([fresh, ownPalette, ownHero, newHero, newFonts, newPair]) ??
    pick([fresh, ownPalette, ownHero, newHero, newFonts]) ??
    pick([fresh, ownPalette, ownHero, newHero]) ??
    pick([fresh, ownPalette, ownHero]) ??
    pick([fresh, ownPalette]) ??
    pick([fresh]) ??
    pick([])!;

  /** For each finer choice (layouts of sections), the option least used by similar websites, above all
   * those of the same meeting and industry and the most recent; the seed breaks ties. */
  const least = <T extends string | null>(
    name: string,
    options: readonly T[],
    of: (d: Design) => T,
    wanted: readonly T[] = [],
  ): T => {
    let best = options[0] as T;
    let bestScore = Infinity;
    for (const o of options) {
      let score = wanted.includes(o) ? -2 : 0;
      for (const u of used) if (of(u.design) === o) score += weight(u);
      score += (hash(`${seed}|${name}|${o}`) % 1000) / 100_000;
      if (score < bestScore) [best, bestScore] = [o, score];
    }
    return best;
  };
  const motifs = prefer.motifs.length ? prefer.motifs : tpl.motifs;
  const motif = least('motif', motifs, (d) => (d.motif === 'none' ? null : (d.motif as never)));
  return {
    ...chosen,
    motif: motif ?? 'none',
    services: least('services', SERVICE_STYLES, (d) => d.services, prefer.services),
    about: least('about', ['left', 'right'] as const, (d) => d.about),
    process: least('process', PROCESS_STYLES, (d) => d.process),
    faq: least('faq', FAQ_STYLES, (d) => d.faq),
    shape: least('shape', SHAPES, (d) => d.shape),
    // Layouts of the about section and of the "why us" points, so that two sites with the same
    // sections still look different. Designs made before them count as the first style.
    story: least('story', STORY_STYLES, (d) => d.story ?? 'split'),
    points: least('points', POINT_STYLES, (d) => d.points ?? 'checks'),
  };
}
