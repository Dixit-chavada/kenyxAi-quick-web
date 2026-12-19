/** @jsxRuntime automatic */
import { ICON_KEYS, type AppIconKey, type IconKey, type TemplateKey, type WebsiteSpec } from '@kenyx/shared';
import type { ReactNode } from 'react';
import { AppIcon } from './app-icons.tsx';
import { industryOf, type Industry } from './designs.ts';
import { GOODS, type GoodsKey } from './goods.tsx';
import { Icon } from './icons.tsx';
import { TEMPLATES } from './templates.ts';

/*
 * What an owner's trade looks like on the website: its icon, the icons its work is shown with, what
 * travels along the connecting lines, and which heading markers and card finishes suit it. The trade is
 * read from the website's own words, so an owner sees their own line of work; a business whose trade is
 * not recognised gets its template's look and neutral icons. Decoration only: no words and no claims.
 */

// ---------- Icons ----------

/** Machine shop and warehouse drawings that the shared icon sets do not have, on the same 24px grid. */
const DRAWN = {
  /** A chuck holding a stepped shaft, with the tool below it */
  lathe: (
    <>
      <rect x="2" y="4" width="5" height="12" rx="1" />
      <path d="M7 7h7v6H7M14 8.5h7v3h-7M16 21v-5l-2-2M2 21h20" />
    </>
  ),
  /** A spindle and cutter over a block on the table */
  mill: (
    <>
      <path d="M8 2h8v5H8zM10 7v3h4V7M11 10v4M13 10v4" />
      <path d="M4 14h5v2h6v-2h5v5H4zM2 22h20" />
    </>
  ),
  drill: (
    <>
      <path d="M8 2h8v4l-2 2h-4L8 6zM10 8v6l2 3 2-3V8M10 11l4-1.5M10 14l4-1.5" />
      <path d="M3 18h5M16 18h5M3 22h18" />
    </>
  ),
  /** A vernier caliper around a part */
  caliper: (
    <>
      <path d="M2 4h20v4H2zM4 8v7l3-3V8M12 8v4l3 3V8M6 4v2M9 4v2M15 4v2M18 4v2" />
      <circle cx="9.5" cy="18" r="3" />
    </>
  ),
  warehouse: (
    <>
      <path d="M2 21V8l10-5 10 5v13M2 21h20" />
      <path d="M6 21v-9h12v9M6 16.5h12M12 16.5V21" />
    </>
  ),
} satisfies Record<string, ReactNode>;
type DrawnKey = keyof typeof DRAWN;
/** Icons of the demo panel's set that the website set has no drawing for */
type ExtraKey = Extract<
  AppIconKey,
  | 'boxes'
  | 'calendar'
  | 'check'
  | 'clipboard'
  | 'clock'
  | 'grid'
  | 'phone'
  | 'receipt'
  | 'route'
  | 'store'
  | 'wallet'
>;
export type GlyphKey = IconKey | DrawnKey | ExtraKey | GoodsKey | 'shield';

const isIcon = (name: GlyphKey): name is IconKey => (ICON_KEYS as readonly string[]).includes(name);

/** A decorative icon of any of the sets, hidden from assistive technology. */
export function Glyph({ name }: { name: GlyphKey }) {
  if (isIcon(name)) return <Icon name={name} />;
  if (!(name in DRAWN) && !(name in GOODS)) return <AppIcon name={name as ExtraKey | 'shield'} />;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name in DRAWN ? DRAWN[name as DrawnKey] : GOODS[name as GoodsKey]}
    </svg>
  );
}

// ---------- Looks ----------

/** Heading markers: a wired node, a solid tile, a centred seal, a signal tag, a full-width rail. */
export const HEAD_STYLES = ['node', 'tile', 'seal', 'tag', 'rail'] as const;
/** Card finishes: a corner glow, a wire running from the icon, a solid edge, corner brackets. */
export const CARD_STYLES = ['glow', 'wire', 'edge', 'frame'] as const;
/**
 * What travels along the lines: a beam of light, a vehicle on a road, a drop, a block on a belt, a bead
 * on a thread, a crate on rollers, a cutter along a centre line, a plus for care, a ball on dots.
 */
export const FLOW_STYLES = [
  'beam',
  'road',
  'drop',
  'belt',
  'thread',
  'crate',
  'cutter',
  'care',
  'dots',
] as const;
export type Head = (typeof HEAD_STYLES)[number];
export type Card = (typeof CARD_STYLES)[number];
export type Flow = (typeof FLOW_STYLES)[number];
export type Heads = readonly [Head, Head, Head, Head, Head];

export interface Look {
  icon: GlyphKey;
  flow: Flow;
  /**
   * Heading markers in the order of DESIGN_HEROES. chooseDesign keeps the heroes of one meeting and of
   * an industry's latest websites apart, so their heading markers differ as well.
   */
  heads: Heads;
  cards: readonly Card[];
  /** Icons of the trade for entries whose own words name nothing that can be drawn */
  spare: readonly GlyphKey[];
  /** What words mean in this trade, before their everyday meaning (polish.tsx, SUBJECTS) */
  words?: readonly [GlyphKey, string][];
}

export type Trade = Industry | 'machining' | 'transport' | 'wholesale';

const TRADES: Record<Trade, Look> = {
  machining: {
    icon: 'lathe',
    flow: 'cutter',
    heads: ['rail', 'tile', 'node', 'tag', 'seal'],
    cards: ['frame', 'wire', 'edge'],
    spare: ['lathe', 'mill', 'caliper', 'drill', 'settings', 'factory'],
    words: [
      ['lathe', 'lathe* turning turned shaft* bush* cnc'],
      ['mill', 'vmc hmc mill* face facing slot* housing* 3d'],
      ['drill', 'drill* tap tapping tapped bore* boring thread* ream*'],
      ['caliper', 'inspect* measur* toleran* gauge* quality check* precision accura*'],
      ['clipboard', 'drawing* sample* sketch* quot*'],
      ['settings', 'gear* machin* job* setup program*'],
    ],
  },
  wholesale: {
    icon: 'warehouse',
    flow: 'crate',
    heads: ['node', 'rail', 'tile', 'seal', 'tag'],
    cards: ['edge', 'wire', 'glow'],
    spare: ['boxes', 'warehouse', 'clipboard', 'truck', 'store', 'receipt'],
    words: [
      ['store', 'retail* shop shops shopkeeper* store stores kirana supermarket* outlet* counter*'],
      ['factory', 'supplier* manufactur* brand brands mill mills company companies source* sourced sourcing'],
      ['warehouse', 'godown* warehouse* stock* storage inventory'],
      ['clipboard', 'order* list lists requirement* enquir* minimum'],
      ['boxes', 'bulk carton* case cases box boxes crate* quantit* wholesale lot lots range'],
      ['package', 'pack* parcel* dispatch* sort* load*'],
      ['receipt', 'bill* invoice* gst credit payment* rate rates price* pricing margin*'],
      ['truck', 'deliver* transport* supply supplied route*'],
    ],
  },
  transport: {
    icon: 'truck',
    flow: 'road',
    heads: ['tile', 'tag', 'rail', 'node', 'seal'],
    cards: ['edge', 'wire'],
    spare: ['truck', 'route', 'map_pin', 'package', 'clipboard', 'phone'],
  },
  industrial: {
    icon: 'factory',
    flow: 'belt',
    heads: ['tile', 'rail', 'tag', 'node', 'seal'],
    cards: ['edge', 'frame', 'wire'],
    spare: ['factory', 'settings', 'layers', 'wrench', 'package', 'clipboard'],
  },
  dairy: {
    icon: 'droplet',
    flow: 'drop',
    heads: ['node', 'tag', 'seal', 'tile', 'rail'],
    cards: ['glow', 'edge'],
    spare: ['droplet', 'leaf', 'home', 'sun', 'package', 'utensils'],
  },
  drinks: {
    icon: 'droplet',
    flow: 'drop',
    heads: ['tag', 'tile', 'node', 'seal', 'rail'],
    cards: ['glow', 'wire'],
    spare: ['droplet', 'sun', 'sparkles', 'leaf', 'store', 'package'],
  },
  food: {
    icon: 'utensils',
    flow: 'dots',
    heads: ['seal', 'tag', 'rail', 'tile', 'node'],
    cards: ['frame', 'glow', 'edge'],
    spare: ['utensils', 'coffee', 'leaf', 'sun', 'heart', 'store'],
  },
  jewellery: {
    icon: 'gem',
    flow: 'thread',
    heads: ['seal', 'rail', 'tag', 'node', 'tile'],
    cards: ['frame', 'glow'],
    spare: ['gem', 'sparkles', 'heart', 'sun', 'users', 'shopping_bag'],
  },
  clinic: {
    icon: 'activity',
    flow: 'care',
    heads: ['tag', 'seal', 'tile', 'rail', 'node'],
    cards: ['glow', 'wire', 'edge'],
    spare: ['activity', 'heart', 'shield', 'users', 'calendar', 'clipboard'],
  },
  school: {
    icon: 'graduation',
    flow: 'dots',
    heads: ['tile', 'tag', 'node', 'seal', 'rail'],
    cards: ['glow', 'edge', 'wire'],
    spare: ['graduation', 'book', 'users', 'sparkles', 'calendar', 'sun'],
  },
  events: {
    icon: 'sparkles',
    flow: 'dots',
    heads: ['seal', 'tile', 'tag', 'rail', 'node'],
    cards: ['glow', 'frame'],
    spare: ['sparkles', 'camera', 'heart', 'calendar', 'users', 'sun'],
  },
};

const NEUTRAL: readonly GlyphKey[] = ['sparkles', 'layers', 'zap', 'refresh', 'grid', 'settings'];
/** The look of a trade no words name, from the website's template. */
const BY_TEMPLATE: Record<TemplateKey, Omit<Look, 'icon' | 'spare'> & { spare?: readonly GlyphKey[] }> = {
  manufacturing: {
    flow: 'belt',
    heads: ['rail', 'tile', 'node', 'tag', 'seal'],
    cards: ['edge', 'frame', 'wire'],
  },
  jewelry: { flow: 'thread', heads: ['seal', 'rail', 'tag', 'node', 'tile'], cards: ['frame', 'glow'] },
  healthcare: {
    flow: 'care',
    heads: ['tag', 'seal', 'tile', 'rail', 'node'],
    cards: ['glow', 'wire', 'edge'],
    spare: ['activity', 'heart', 'shield', 'users', 'calendar', 'clipboard'],
  },
  hospitality: {
    flow: 'thread',
    heads: ['seal', 'tag', 'rail', 'tile', 'node'],
    cards: ['frame', 'glow', 'edge'],
    spare: ['coffee', 'sun', 'heart', 'home', 'map_pin', 'users'],
  },
  professional: {
    flow: 'beam',
    heads: ['rail', 'node', 'seal', 'tag', 'tile'],
    cards: ['edge', 'frame', 'wire'],
    spare: ['briefcase', 'clipboard', 'file', 'users', 'calendar', 'message'],
  },
  retail: {
    flow: 'dots',
    heads: ['tile', 'tag', 'seal', 'node', 'rail'],
    cards: ['glow', 'edge', 'wire'],
    spare: ['shopping_bag', 'store', 'package', 'heart', 'sparkles', 'grid'],
  },
  construction: {
    flow: 'belt',
    heads: ['tile', 'rail', 'node', 'seal', 'tag'],
    cards: ['edge', 'frame'],
    spare: ['building', 'home', 'layers', 'wrench', 'clipboard', 'truck'],
  },
  education: {
    flow: 'dots',
    heads: ['tag', 'tile', 'node', 'seal', 'rail'],
    cards: ['glow', 'edge', 'wire'],
    spare: ['graduation', 'book', 'users', 'sparkles', 'calendar', 'sun'],
  },
  agriculture: {
    flow: 'drop',
    heads: ['node', 'seal', 'tag', 'tile', 'rail'],
    cards: ['glow', 'edge', 'frame'],
    spare: ['leaf', 'sun', 'droplet', 'package', 'truck', 'store'],
  },
  general: { flow: 'beam', heads: ['node', 'tag', 'rail', 'seal', 'tile'], cards: ['wire', 'glow', 'edge'] },
  electronics: {
    flow: 'beam',
    heads: ['node', 'rail', 'tag', 'tile', 'seal'],
    cards: ['wire', 'glow', 'frame'],
    spare: ['cpu', 'zap', 'monitor', 'wifi', 'wrench', 'smartphone'],
  },
  automotive: {
    flow: 'road',
    heads: ['tile', 'node', 'rail', 'tag', 'seal'],
    cards: ['edge', 'wire', 'frame'],
    spare: ['car', 'wrench', 'settings', 'refresh', 'shield', 'zap'],
  },
  technology: {
    flow: 'beam',
    heads: ['tag', 'node', 'tile', 'rail', 'seal'],
    cards: ['wire', 'glow', 'frame'],
    spare: ['layers', 'cpu', 'zap', 'monitor', 'grid', 'refresh'],
  },
  beauty: {
    flow: 'thread',
    heads: ['seal', 'node', 'tag', 'rail', 'tile'],
    cards: ['glow', 'frame'],
    spare: ['sparkles', 'scissors', 'heart', 'sun', 'leaf', 'droplet'],
  },
};

// ---------- Which trade ----------

const MACHINING =
  /\b(?:cnc|vmc|hmc|machining|machine ?shop|machined|lathes?|turning|milling|job ?work|precision (?:parts|components|engineering))\b/gi;
const TRANSPORT =
  /\b(?:transport(?:ers?|ation)?|logistics|couriers?|cargo|freight|trucks?|tempos?|packers|movers|fleet|travels|taxis?|cabs?)\b/gi;
const WHOLESALE =
  /\b(?:whole ?sale(?:rs?)?|distributors?|distribution|distributorship|stockists?|super ?stockists?|bulk (?:supply|supplier|orders?|buyers?)|suppliers? to (?:shops|retailers)|traders|trading (?:co|company|firm))\b/gi;
const count = (text: string, words: RegExp) => text.match(words)?.length ?? 0;

/** What the website says the business is and does, in its own words. */
export function wordsOf(spec: WebsiteSpec): string {
  const hero = spec.pages[0]!.sections[0]!;
  return [
    spec.business_name,
    spec.profile?.summary,
    ...(hero.type === 'hero' ? [hero.eyebrow, hero.headline, hero.subheadline] : []),
  ]
    .filter(Boolean)
    .join('. ');
}

/**
 * The trade a text describes, or null. Selling wholesale says more about how a business works than what
 * the goods are ("wholesale snacks and biscuits" is a warehouse, not a kitchen), but a shop that makes
 * or sells one thing and mentions wholesale once among many words about it stays that shop.
 */
export function tradeOf(text: string): Trade | null {
  const industry = industryOf(text);
  const wholesale = count(text, WHOLESALE);
  const transport = count(text, TRANSPORT);
  if (transport >= 2 && transport > wholesale) return 'transport';
  if (wholesale && (wholesale >= 2 || !industry || industry === 'food' || industry === 'drinks'))
    return 'wholesale';
  if (count(text, MACHINING) && (!industry || industry === 'industrial')) return 'machining';
  return industry;
}

export function lookOf(spec: WebsiteSpec): Look {
  const trade = tradeOf(wordsOf(spec));
  if (trade) return TRADES[trade];
  const key = spec.theme.template_key;
  return { icon: TEMPLATES[key].icon, spare: NEUTRAL, ...BY_TEMPLATE[key] };
}
