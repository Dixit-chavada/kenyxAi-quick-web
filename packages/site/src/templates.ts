import type { IconKey, Palette, TemplateKey } from '@kenyx/shared';
import type { MotifKey } from './motifs.tsx';

interface Colors {
  /** Page background */
  bg: string;
  /** Raised or alternating areas */
  surface: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  /** Text on the accent colour */
  onAccent: string;
  /** Closing band and footer */
  deep: string;
  onDeep: string;
}
const c = (
  bg: string,
  surface: string,
  ink: string,
  muted: string,
  line: string,
  accent: string,
  onAccent: string,
  deep: string,
  onDeep: string,
): Colors => ({ bg, surface, ink, muted, line, accent, onAccent, deep, onDeep });

/**
 * Every palette by name. A template's two classic palettes keep their colours, so websites made
 * before designs existed look as they did. Designs pick from a template's longer list.
 */
export const PALETTE_COLORS = {
  'steel-amber': c(
    '#0f1620',
    '#16202c',
    '#e8eef3',
    '#9eabb8',
    '#26364a',
    '#f59e0b',
    '#1a1204',
    '#090e15',
    '#e8eef3',
  ),
  blueprint: c(
    '#f5f7f9',
    '#e5ebf0',
    '#101a24',
    '#4d5b68',
    '#c6d1db',
    '#1d5c8f',
    '#ffffff',
    '#0d1c2a',
    '#edf3f7',
  ),
  'rose-velvet': c(
    '#fbf7f8',
    '#f1e6ea',
    '#2b1119',
    '#6d4d57',
    '#dcc6cd',
    '#8a1f43',
    '#ffffff',
    '#34101d',
    '#fbeef2',
  ),
  emerald: c(
    '#f5f8f6',
    '#e3ede8',
    '#0d231c',
    '#4a615a',
    '#c0d2ca',
    '#0f5f49',
    '#ffffff',
    '#0b2a21',
    '#e8f4ef',
  ),
  'teal-clinic': c(
    '#f6fafa',
    '#e2f0f0',
    '#0c2b30',
    '#476469',
    '#c3dcdd',
    '#0b7078',
    '#ffffff',
    '#0a363b',
    '#e6f5f5',
  ),
  'indigo-care': c(
    '#f7f8fd',
    '#e6eaf8',
    '#151f45',
    '#525c82',
    '#c9d0ea',
    '#3149b5',
    '#ffffff',
    '#172254',
    '#e9edfb',
  ),
  terracotta: c(
    '#fbf8f1',
    '#f1e9d6',
    '#26190d',
    '#6a5842',
    '#dccfb3',
    '#a3360f',
    '#ffffff',
    '#2c1a0e',
    '#f8efdf',
  ),
  olive: c('#f6f8f0', '#e5ebd6', '#1a2410', '#56634a', '#cbd5b7', '#4b6b12', '#ffffff', '#1d2a12', '#f0f5e4'),
  'navy-ink': c(
    '#f8f9fb',
    '#e8ebf2',
    '#111a2e',
    '#505a70',
    '#cbd2e0',
    '#1f3fa8',
    '#ffffff',
    '#101a33',
    '#e9edf8',
  ),
  oxblood: c(
    '#f8f8f8',
    '#eaeaea',
    '#1a1a1a',
    '#5a5a5a',
    '#d0d0d0',
    '#8c2f1b',
    '#ffffff',
    '#1c1c1c',
    '#f0f0f0',
  ),
  'cream-red': c(
    '#fffdf5',
    '#fff1c2',
    '#201a05',
    '#635a3c',
    '#e8dba8',
    '#b3261e',
    '#ffffff',
    '#2a1509',
    '#fff3d6',
  ),
  violet: c(
    '#f8f6ff',
    '#e8e1ff',
    '#1d1240',
    '#5b5180',
    '#d1c6f2',
    '#5a2bc4',
    '#ffffff',
    '#211149',
    '#efe9ff',
  ),
  'concrete-orange': c(
    '#f6f6f5',
    '#e7e6e3',
    '#1b1a17',
    '#5b5850',
    '#cecbc3',
    '#a84300',
    '#ffffff',
    '#1b1a17',
    '#f5f3ec',
  ),
  'steel-blue': c(
    '#f4f7fa',
    '#e0e8ef',
    '#0f2233',
    '#4b5f70',
    '#c2d0dc',
    '#0b5fa5',
    '#ffffff',
    '#0d2438',
    '#e6f0f8',
  ),
  sky: c('#f7faff', '#dfeaff', '#0f1f45', '#4c5c82', '#c2d3f2', '#1a56d6', '#ffffff', '#102457', '#e8f0ff'),
  forest: c(
    '#fbf9f4',
    '#e5f2e7',
    '#16301d',
    '#516a57',
    '#c5dcc9',
    '#1d7a3c',
    '#ffffff',
    '#143520',
    '#e9f6ec',
  ),
  meadow: c(
    '#f8faf2',
    '#e6edd3',
    '#1b2612',
    '#57664a',
    '#ccd8b4',
    '#3f7014',
    '#ffffff',
    '#1c2c10',
    '#eff6e2',
  ),
  harvest: c(
    '#fbf9f3',
    '#f0e6d0',
    '#2a1f10',
    '#6b5b41',
    '#dccda9',
    '#9a4f0a',
    '#ffffff',
    '#2c1f0e',
    '#f8f0de',
  ),
  ocean: c('#f8f9fa', '#e6ebee', '#13212a', '#505f69', '#cad4da', '#0e5a7a', '#ffffff', '#102a37', '#e7f1f6'),
  plum: c('#faf8f9', '#eee6ec', '#25141f', '#665362', '#d8cad3', '#85265f', '#ffffff', '#2b1524', '#f6eaf2'),
  'navy-cyan': c(
    '#0c1324',
    '#131c31',
    '#e6eef9',
    '#9aabc4',
    '#22304a',
    '#22d3ee',
    '#03141a',
    '#070c18',
    '#e6eef9',
  ),
  'electric-light': c(
    '#f5f8fc',
    '#e5ecf6',
    '#0b1526',
    '#4a5a72',
    '#c8d4e6',
    '#0b5fc4',
    '#ffffff',
    '#081324',
    '#e6eef9',
  ),
  'black-yellow': c(
    '#131519',
    '#1b1e24',
    '#ececef',
    '#a6aab4',
    '#2e323b',
    '#facc15',
    '#1a1500',
    '#0b0c0f',
    '#ececef',
  ),
  'garage-red': c(
    '#f6f6f4',
    '#e8e8e4',
    '#17181b',
    '#55585f',
    '#cfd0cb',
    '#b42318',
    '#ffffff',
    '#17181b',
    '#f4f4f2',
  ),
  blush: c('#fbf6f4', '#f3e7e3', '#2a1a1d', '#6e5458', '#e3cfca', '#a3375a', '#ffffff', '#2b1620', '#fbeef1'),
  sage: c('#f6f7f2', '#e7ebdf', '#1d241a', '#586150', '#cdd5c0', '#4d6b3c', '#ffffff', '#1e2a1a', '#eef3e8'),
  // Added for designs
  'graphite-lime': c(
    '#141712',
    '#1c2019',
    '#eef2e6',
    '#a7af9a',
    '#2b3126',
    '#a3e635',
    '#121a04',
    '#0c0e0b',
    '#eef2e6',
  ),
  'sand-teal': c(
    '#f8f5ef',
    '#ece5d8',
    '#1d2422',
    '#545d58',
    '#d8cfbe',
    '#0f766e',
    '#ffffff',
    '#13302d',
    '#eaf5f3',
  ),
  'white-red': c(
    '#ffffff',
    '#f1f2f4',
    '#111418',
    '#50565f',
    '#d9dce1',
    '#c8102e',
    '#ffffff',
    '#111418',
    '#f1f2f4',
  ),
  'midnight-violet': c(
    '#141126',
    '#1c1834',
    '#ece9fb',
    '#a8a2c6',
    '#2e2850',
    '#a78bfa',
    '#150b33',
    '#0c0a18',
    '#ece9fb',
  ),
  'charcoal-coral': c(
    '#161616',
    '#1f1f1f',
    '#f2efed',
    '#aca49f',
    '#33302f',
    '#fb7a5a',
    '#2a0d05',
    '#0d0d0d',
    '#f2efed',
  ),
  'paper-ink': c(
    '#fafaf7',
    '#eeeee8',
    '#14161c',
    '#55585f',
    '#d8d8d0',
    '#2b4acb',
    '#ffffff',
    '#14161c',
    '#f2f2ee',
  ),
  // Deep indigo for software and IT: dark, never black
  'deep-indigo': c(
    '#12142b',
    '#1b1e3d',
    '#eceefe',
    '#a9add6',
    '#2c3062',
    '#8b9cff',
    '#0b0d24',
    '#0b0c20',
    '#eceefe',
  ),
  // Dark options for the warm and natural trades: deep colours, never black
  'deep-teal': c(
    '#0d1f22',
    '#142a2e',
    '#e6f4f3',
    '#9dbcbc',
    '#24403f',
    '#2dd4bf',
    '#04201c',
    '#081517',
    '#e6f4f3',
  ),
  'forest-night': c(
    '#121a12',
    '#1a241a',
    '#edf3e4',
    '#a6b597',
    '#2a3a29',
    '#a3d45a',
    '#142006',
    '#0b110b',
    '#edf3e4',
  ),
  'plum-noir': c(
    '#1c1220',
    '#261a2b',
    '#f6eaf2',
    '#c3a9bb',
    '#3a2a40',
    '#f0a6c8',
    '#2a0c1d',
    '#130b16',
    '#f6eaf2',
  ),
  // For digital products: an energetic sports green and a playful games violet, deep and never black
  'pitch-night': c(
    '#0f2119',
    '#162c22',
    '#eaf6ef',
    '#a2c2b1',
    '#25412f',
    '#d4f53c',
    '#14200a',
    '#0a1711',
    '#eaf6ef',
  ),
  arcade: c(
    '#1b1236',
    '#251a47',
    '#f4efff',
    '#bcafe0',
    '#3a2d66',
    '#ffd23f',
    '#2a1a00',
    '#120b26',
    '#f4efff',
  ),
  // Industry palettes: bright, fresh and festive colour combinations for trades that sell colour and
  // taste (drinks, food, sweets, dairy, jewellery, events, schools) and a strong industrial one. Each
  // brings its own three decoration colours (POPS below).
  'citrus-fizz': c(
    '#fffaf2',
    '#ffedd5',
    '#22140a',
    '#6b4a2e',
    '#f6d3ad',
    '#c2410c',
    '#ffffff',
    '#4a1206',
    '#fff1e6',
  ),
  'berry-splash': c(
    '#fff7fa',
    '#ffe4ee',
    '#2a0b18',
    '#6d4255',
    '#f2c4d6',
    '#be123c',
    '#ffffff',
    '#46091f',
    '#ffeef4',
  ),
  'lime-aqua': c(
    '#f3fdf8',
    '#d8f6ea',
    '#062a22',
    '#3d5f56',
    '#b2e5d3',
    '#047857',
    '#ffffff',
    '#053b33',
    '#e7fbf3',
  ),
  'mango-tango': c(
    '#fffbeb',
    '#fef0c7',
    '#2b1a02',
    '#6a5226',
    '#f1da98',
    '#b45309',
    '#ffffff',
    '#3d1a03',
    '#fff6dc',
  ),
  'night-fizz': c(
    '#1b1033',
    '#251845',
    '#f7f1ff',
    '#bcafd8',
    '#36265e',
    '#ff8a3d',
    '#2a0d00',
    '#0e0720',
    '#f7f1ff',
  ),
  'fresh-cream': c(
    '#fffdf5',
    '#eef6e4',
    '#13240f',
    '#4b5e45',
    '#d1e4c3',
    '#2e7a31',
    '#ffffff',
    '#173a1b',
    '#f1f9ea',
  ),
  'royal-gold': c(
    '#fcf9f3',
    '#f1e8d8',
    '#1d1430',
    '#5c536e',
    '#ded0b8',
    '#6d28d9',
    '#ffffff',
    '#1e1240',
    '#f4effd',
  ),
  'ruby-noir': c(
    '#22111b',
    '#2e1825',
    '#fbeef3',
    '#cfaebc',
    '#43233a',
    '#f2b84b',
    '#2a1700',
    '#170a12',
    '#fbeef3',
  ),
  'safety-orange': c(
    '#f4f6f8',
    '#e2e7ed',
    '#121a24',
    '#485564',
    '#c8d1db',
    '#c2410c',
    '#ffffff',
    '#17212d',
    '#eef2f6',
  ),
  crayon: c(
    '#fbfaff',
    '#e9efff',
    '#14183a',
    '#4b5176',
    '#cbd5f4',
    '#2557d6',
    '#ffffff',
    '#1a1f5c',
    '#eef1ff',
  ),
  'marigold-fest': c(
    '#fffaf2',
    '#ffe9cf',
    '#2a0f0a',
    '#6b463a',
    '#f0cdab',
    '#a3123a',
    '#ffffff',
    '#3f0a1c',
    '#fff0e6',
  ),
} satisfies Record<string, Colors>;
export type PaletteName = keyof typeof PALETTE_COLORS;

type Pops = readonly [string, string, string];
/**
 * Three decoration colours per palette, for what is drawn instead of a missing photo, icon badges and
 * tinted sections: never for text. The industry palettes have hand-picked sets; the others get the
 * accent and two neighbours on the colour wheel (popsOf).
 */
const POPS: Partial<Record<PaletteName, Pops>> = {
  'citrus-fizz': ['#f97316', '#e11d48', '#84cc16'],
  'berry-splash': ['#e11d48', '#f59e0b', '#8b5cf6'],
  'lime-aqua': ['#10b981', '#06b6d4', '#facc15'],
  'mango-tango': ['#f59e0b', '#ef4444', '#16a34a'],
  'night-fizz': ['#ff8a3d', '#22d3ee', '#f472b6'],
  'fresh-cream': ['#6bbf59', '#f2c14e', '#5bb6d6'],
  'royal-gold': ['#7c3aed', '#d4a017', '#0f9d8a'],
  'ruby-noir': ['#f2b84b', '#e0457b', '#2fb9a5'],
  'safety-orange': ['#f97316', '#64748b', '#facc15'],
  crayon: ['#3b82f6', '#f59e0b', '#ef4444'],
  'marigold-fest': ['#f59e0b', '#db2777', '#f97316'],
  'teal-clinic': ['#14b8a6', '#38bdf8', '#86efac'],
  'steel-amber': ['#f59e0b', '#38bdf8', '#94a3b8'],
  meadow: ['#65a30d', '#facc15', '#38bdf8'],
};

function hsl(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[0, 8, 4]
    .map((n) =>
      Math.round(f(n) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** A palette's three decoration colours: its own set, or its accent and two lively neighbours. */
export function popsOf(name: PaletteName): Pops {
  const own = POPS[name];
  if (own) return own;
  const [h, s] = hsl(PALETTE_COLORS[name].accent);
  const sat = Math.max(s, 0.55);
  // A grey accent (oxblood's neighbours, paper) still gets colourful neighbours
  return [hex(h, sat, 0.5), hex((h + 38) % 360, sat, 0.55), hex((h + 200) % 360, sat * 0.85, 0.55)];
}

interface Template {
  font: 'anek' | 'fraunces' | 'bricolage';
  weight: number;
  radius: string;
  /** How a list of services is set by default: ruled rows, or cards */
  list: 'rows' | 'cards';
  /** Industry character beyond colour: the hero texture, eyebrow case and button shape */
  look: { pattern: keyof typeof PATTERNS; caps: boolean; pill: boolean };
  /** Shown on the hero's floating chip and on catalog cards without an icon of their own */
  icon: IconKey;
  /** Line art of the trade drawn behind the hero and closing band, or null for texture only */
  motif: MotifKey | null;
  /** The two classic palettes, used by websites without a design */
  palettes: Record<Palette, PaletteName>;
  /** Palettes a design for this industry may use: dark and light, all clearly different */
  designPalettes: PaletteName[];
  /** Motifs a design for this industry may use; null is texture only */
  motifs: (MotifKey | null)[];
}

/**
 * Decorative textures behind the hero and the closing band. Gradients only: the site's
 * Content-Security-Policy allows no data: images. --pc is a faint line colour, --pd a stronger one
 * for small marks; both are set for light and dark areas in styles.ts.
 */
const PATTERNS = {
  /** Engineering drawing grid */
  grid: 'linear-gradient(var(--pc) 1px,transparent 1px) 0 0/48px 48px,linear-gradient(90deg,var(--pc) 1px,transparent 1px) 0 0/48px 48px',
  /** Fine diamond lattice */
  lattice:
    'repeating-linear-gradient(45deg,var(--pc) 0 1px,transparent 1px 34px),repeating-linear-gradient(-45deg,var(--pc) 0 1px,transparent 1px 34px)',
  dots: 'radial-gradient(circle,var(--pd) 1.2px,transparent 1.8px) 0 0/22px 22px',
  /** Rising arcs, like a horizon */
  arcs: 'repeating-radial-gradient(circle at 50% 115%,transparent 0 38px,var(--pc) 38px 39px)',
  /** Page columns of a document */
  columns:
    'linear-gradient(90deg,var(--pd) 1px,transparent 1px) 0 0/96px 100%,linear-gradient(var(--pc) 1px,transparent 1px) 0 0/100% 32px',
  confetti:
    'radial-gradient(circle,var(--pd) 2px,transparent 2.5px) 0 0/34px 34px,radial-gradient(circle,var(--pc) 1.5px,transparent 2px) 17px 17px/34px 34px',
  /** Site hoarding stripes */
  diagonal: 'repeating-linear-gradient(-45deg,var(--pc) 0 1px,transparent 1px 22px)',
  /** Field contour lines */
  contours: 'repeating-radial-gradient(ellipse at 78% 30%,transparent 0 26px,var(--pc) 26px 27px)',
} as const;

/** Approved design categories. The AI may only pick a key; every value here is ours. */
export const TEMPLATES: Record<TemplateKey, Template> = {
  manufacturing: {
    font: 'anek',
    weight: 700,
    radius: '2px',
    list: 'rows',
    look: { pattern: 'grid', caps: true, pill: false },
    icon: 'factory',
    motif: 'machine',
    palettes: { primary: 'steel-amber', alternate: 'blueprint' },
    designPalettes: [
      'steel-amber',
      'blueprint',
      'navy-cyan',
      'white-red',
      'graphite-lime',
      'sand-teal',
      'safety-orange',
    ],
    motifs: ['machine', 'lathe', 'blueprint', 'gears', null],
  },
  jewelry: {
    font: 'fraunces',
    weight: 400,
    radius: '0px',
    list: 'cards',
    look: { pattern: 'lattice', caps: true, pill: false },
    icon: 'gem',
    motif: null,
    palettes: { primary: 'rose-velvet', alternate: 'emerald' },
    designPalettes: [
      'rose-velvet',
      'emerald',
      'midnight-violet',
      'paper-ink',
      'blush',
      'royal-gold',
      'ruby-noir',
    ],
    motifs: [null, 'petals'],
  },
  healthcare: {
    font: 'anek',
    weight: 600,
    radius: '14px',
    list: 'cards',
    look: { pattern: 'dots', caps: false, pill: true },
    icon: 'activity',
    motif: 'ecg',
    palettes: { primary: 'teal-clinic', alternate: 'indigo-care' },
    designPalettes: ['teal-clinic', 'indigo-care', 'sky', 'sage', 'paper-ink', 'deep-teal'],
    motifs: ['ecg', 'network', null],
  },
  hospitality: {
    font: 'fraunces',
    weight: 600,
    radius: '4px',
    list: 'rows',
    look: { pattern: 'arcs', caps: false, pill: false },
    icon: 'utensils',
    motif: null,
    palettes: { primary: 'terracotta', alternate: 'olive' },
    designPalettes: ['terracotta', 'olive', 'sand-teal', 'charcoal-coral', 'blush', 'mango-tango'],
    motifs: [null, 'petals'],
  },
  professional: {
    font: 'anek',
    weight: 600,
    radius: '4px',
    list: 'rows',
    look: { pattern: 'columns', caps: true, pill: false },
    icon: 'briefcase',
    motif: 'network',
    palettes: { primary: 'navy-ink', alternate: 'oxblood' },
    designPalettes: ['navy-ink', 'oxblood', 'paper-ink', 'sand-teal', 'midnight-violet'],
    motifs: ['network', 'blueprint', null],
  },
  retail: {
    font: 'bricolage',
    weight: 700,
    radius: '10px',
    list: 'cards',
    look: { pattern: 'confetti', caps: false, pill: true },
    icon: 'shopping_bag',
    motif: null,
    palettes: { primary: 'cream-red', alternate: 'violet' },
    designPalettes: ['cream-red', 'violet', 'charcoal-coral', 'sky', 'sand-teal'],
    motifs: [null, 'network'],
  },
  construction: {
    font: 'anek',
    weight: 800,
    radius: '0px',
    list: 'rows',
    look: { pattern: 'diagonal', caps: true, pill: false },
    icon: 'building',
    motif: 'frame',
    palettes: { primary: 'concrete-orange', alternate: 'steel-blue' },
    designPalettes: ['concrete-orange', 'steel-blue', 'sand-teal', 'black-yellow', 'white-red'],
    motifs: ['frame', 'blueprint', null],
  },
  education: {
    font: 'bricolage',
    weight: 600,
    radius: '16px',
    list: 'cards',
    look: { pattern: 'dots', caps: false, pill: true },
    icon: 'graduation',
    motif: null,
    palettes: { primary: 'sky', alternate: 'forest' },
    designPalettes: ['sky', 'forest', 'violet', 'sand-teal', 'indigo-care', 'deep-indigo', 'crayon'],
    motifs: [null, 'network'],
  },
  agriculture: {
    font: 'bricolage',
    weight: 600,
    radius: '6px',
    list: 'rows',
    look: { pattern: 'contours', caps: false, pill: true },
    icon: 'leaf',
    motif: null,
    palettes: { primary: 'meadow', alternate: 'harvest' },
    designPalettes: ['meadow', 'harvest', 'olive', 'sand-teal', 'forest', 'forest-night'],
    motifs: [null, 'petals'],
  },
  general: {
    font: 'bricolage',
    weight: 600,
    radius: '8px',
    list: 'cards',
    look: { pattern: 'grid', caps: false, pill: true },
    icon: 'sparkles',
    motif: null,
    palettes: { primary: 'ocean', alternate: 'plum' },
    designPalettes: ['ocean', 'plum', 'paper-ink', 'sand-teal', 'graphite-lime', 'charcoal-coral'],
    motifs: [null, 'network'],
  },
  electronics: {
    font: 'bricolage',
    weight: 600,
    radius: '12px',
    list: 'cards',
    look: { pattern: 'grid', caps: true, pill: true },
    icon: 'cpu',
    motif: 'circuit',
    palettes: { primary: 'navy-cyan', alternate: 'electric-light' },
    designPalettes: [
      'navy-cyan',
      'electric-light',
      'midnight-violet',
      'graphite-lime',
      'paper-ink',
      'charcoal-coral',
    ],
    motifs: ['circuit', 'signal', 'network'],
  },
  automotive: {
    font: 'anek',
    weight: 800,
    radius: '6px',
    list: 'rows',
    look: { pattern: 'diagonal', caps: true, pill: false },
    icon: 'car',
    motif: 'gears',
    palettes: { primary: 'black-yellow', alternate: 'garage-red' },
    designPalettes: ['black-yellow', 'garage-red', 'charcoal-coral', 'steel-amber', 'white-red'],
    motifs: ['gears', 'blueprint', null],
  },
  technology: {
    font: 'bricolage',
    weight: 700,
    radius: '14px',
    list: 'cards',
    look: { pattern: 'grid', caps: true, pill: true },
    icon: 'layers',
    motif: 'terminal',
    palettes: { primary: 'deep-indigo', alternate: 'electric-light' },
    designPalettes: [
      'deep-indigo',
      'navy-cyan',
      'midnight-violet',
      'graphite-lime',
      'electric-light',
      'paper-ink',
    ],
    motifs: ['terminal', 'network', 'circuit', 'signal'],
  },
  beauty: {
    font: 'fraunces',
    weight: 500,
    radius: '18px',
    list: 'cards',
    look: { pattern: 'arcs', caps: true, pill: true },
    icon: 'sparkles',
    motif: 'petals',
    palettes: { primary: 'blush', alternate: 'sage' },
    designPalettes: ['blush', 'sage', 'rose-velvet', 'emerald', 'terracotta', 'plum-noir'],
    motifs: ['petals', null],
  },
};

const FONTS = {
  anek: `'Anek Latin Variable', system-ui, sans-serif`,
  fraunces: `'Fraunces Variable', Georgia, serif`,
  bricolage: `'Bricolage Grotesque Variable', system-ui, sans-serif`,
};
/** Heading and body pairs for designs; all three typefaces are self-hosted and always loaded. */
const FONT_PAIRS = {
  grotesk: { display: FONTS.bricolage, body: FONTS.anek, weight: 700, track: '-.035em' },
  serif: { display: FONTS.fraunces, body: FONTS.anek, weight: 600, track: '-.015em' },
  industrial: { display: FONTS.anek, body: FONTS.anek, weight: 800, track: '-.03em' },
  editorial: { display: FONTS.fraunces, body: FONTS.bricolage, weight: 400, track: '-.02em' },
  modern: { display: FONTS.bricolage, body: FONTS.bricolage, weight: 600, track: '-.025em' },
};
const SHAPES = {
  sharp: { radius: '2px', btn: '2px', badge: '2px' },
  soft: { radius: '10px', btn: '10px', badge: '50%' },
  round: { radius: '18px', btn: '999px', badge: '50%' },
};

const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
/** A palette with a dark page needs lighter gradients and dark form controls. */
export const isDark = (bg: string) =>
  0.2126 * channel(bg, 1) + 0.7152 * channel(bg, 3) + 0.0722 * channel(bg, 5) < 0.3;
const DARK =
  'color-scheme:dark;--accent-2:color-mix(in oklab,var(--accent) 70%,#fff);--accent-ink:color-mix(in oklab,var(--accent) 80%,#fff);--gl:color-mix(in srgb,var(--ink) 7%,transparent);' +
  '--depth-a:10%;--depth-b:6%;--card-edge:50%;--card-1:color-mix(in srgb,var(--surface) 92%,#fff 4%);--card-2:color-mix(in srgb,var(--surface) 70%,transparent);--card-shadow:0 20px 50px -30px #000;';

/**
 * Theme CSS, kept small: one rule per palette (shared by every template that uses it), one per
 * template for its character, and one per font pair and shape. A design combines them with classes.
 */
export function themeCss(): string {
  const legacy = new Map<string, string[]>();
  for (const [key, tpl] of Object.entries(TEMPLATES))
    for (const [palette, name] of Object.entries(tpl.palettes))
      legacy.set(name, [...(legacy.get(name) ?? []), `.t-${key}.p-${palette}`]);
  const palettes = Object.entries(PALETTE_COLORS).map(([name, p]) => {
    const selectors = [...(legacy.get(name) ?? []), `.pal-${name}`].join(',');
    return `${selectors}{${isDark(p.bg) ? DARK : ''}--bg:${p.bg};--surface:${p.surface};--ink:${p.ink};--muted:${p.muted};--line:${p.line};--accent:${p.accent};--on-accent:${p.onAccent};--deep:${p.deep};--on-deep:${p.onDeep};${popsOf(
      name as PaletteName,
    )
      .map((c, i) => `--pop${i + 1}:${c}`)
      .join(';')}}`;
  });
  const templates = Object.entries(TEMPLATES).flatMap(([key, tpl]) => {
    const { pattern, caps, pill } = tpl.look;
    const soft = parseFloat(tpl.radius) >= 8;
    return [
      `.t-${key}{--radius:${tpl.radius};--display:${FONTS[tpl.font]};--weight:${tpl.weight};--btn-radius:${pill ? '999px' : tpl.radius};--badge-radius:${soft ? '50%' : tpl.radius};--caps:${caps ? 'uppercase' : 'none'};--caps-track:${caps ? '.14em' : '0'};--h-track:${tpl.font === 'fraunces' ? '-.01em' : '-.03em'}}`,
      `.t-${key} .fx-grid{background:${PATTERNS[pattern]}}`,
    ];
  });
  const fonts = Object.entries(FONT_PAIRS).map(
    ([k, f]) => `.f-${k}{--display:${f.display};--body:${f.body};--weight:${f.weight};--h-track:${f.track}}`,
  );
  const shapes = Object.entries(SHAPES).map(
    ([k, s]) => `.sh-${k}{--radius:${s.radius};--btn-radius:${s.btn};--badge-radius:${s.badge}}`,
  );
  return [...palettes, ...templates, ...fonts, ...shapes].join('\n');
}
