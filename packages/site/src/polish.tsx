/** @jsxRuntime automatic */
import { DESIGN_HEROES, HERO_LAYOUTS, type IconKey, type SiteSection, type WebsiteSpec } from '@kenyx/shared';
import { hash } from './designs.ts';
import { goodsIn } from './goods.tsx';
import { Glyph, lookOf, type Card, type Flow, type GlyphKey, type Head, type Look } from './trades.tsx';

/*
 * The "connected" look of a website: how its section headings are marked, how its cards are finished,
 * how its label lists are laid out, and how the light moves along its lines. Nothing here is numbered,
 * and nothing says anything about the business: markers, lines and pulses are decoration, hidden from
 * assistive technology.
 *
 * The choice is made while rendering, from what a website already stores (its template, its design and
 * its words), so websites made before this look get it too and the same website always looks the same.
 */

/** Label lists: tiles, names wired to a spine, or a large ruled list. */
export const LABEL_STYLES = ['tiles', 'hub', 'list'] as const;

type Labels = (typeof LABEL_STYLES)[number];
export interface Polish {
  head: Head;
  card: Card;
  labels: Labels;
  flow: Flow;
}

export function polishOf(spec: WebsiteSpec): Polish {
  const { hero_layout, palette } = spec.theme;
  const d = spec.design;
  const hero = d ? DESIGN_HEROES.indexOf(d.hero) : HERO_LAYOUTS.indexOf(hero_layout);
  const { heads, cards, flow } = lookOf(spec);
  const seed = `${spec.business_name}|${d ? `${d.fonts}|${d.palette}` : palette}`;
  return {
    head: heads[Math.max(0, hero) % 5]!,
    card: cards[hash(`${seed}|card`) % cards.length]!,
    labels: LABEL_STYLES[hash(`${seed}|labels`) % LABEL_STYLES.length]!,
    flow,
  };
}
export const polishClass = (spec: WebsiteSpec): string => {
  const p = polishOf(spec);
  return `hd-${p.head} cd-${p.card} lb-${p.labels} fl-${p.flow}`;
};

// ---------- Icons chosen from words ----------

/** The icon for a subject, and words that name it. Whole words, or a stem followed by "*". */
const SUBJECTS: [GlyphKey, string][] = [
  ['phone', 'call phone ring'],
  [
    'message',
    'whatsapp message* enquir* inquir* consult* discuss* talk chat question* ask discovery speak listen*',
  ],
  ['calendar', 'book booking* appointment* calendar schedul* date daily monthly weekly'],
  ['clock', 'evening morning hour* time timing timely punctual quick quickly fast turnaround open overnight'],
  [
    'truck',
    'truck truckload deliver* transport* dispatch* shipping shipped pickup collect collected collection loading logistics',
  ],
  ['route', 'road route* trip* travel* journey'],
  ['package', 'pack* parcel* stock consignment load wholesale* supply'],
  ['check', 'inspect* quality check* test tested testing approv* verif* follow finish* measured'],
  ['shield', 'safe safety steril* hygien* clean* protect* secure security warranty guarantee* genuine pure'],
  ['wallet', 'pric* cost* quot* payment* billing rate rates gst account* tax taxes loan*'],
  [
    'clipboard',
    'weigh* order* receipt* invoice* plan plans planning report* document* drawing* paper explain* written audit*',
  ],
  [
    'droplet',
    'milk* curd dahi chaas lassi ghee water juice* oil oils drink* paint* buttermilk cream cleaning',
  ],
  ['coffee', 'tea coffee cafe*'],
  [
    'utensils',
    'food restaurant* eateries kitchen* cook* sweet* snack* cater* meal* paneer butter mawa spice*',
  ],
  ['leaf', 'farm* crop* seed* organic natural plant* fertili* garden* herbal fresh'],
  ['gem', 'gem* gold silver diamond* jewel* ring rings bangle* stone* bridal crown*'],
  ['shirt', 'cloth* textile* fabric fabrics garment* saree* shirt* uniform* fashion'],
  ['scissors', 'hair* salon cut cutting tailor* stitch* trim*'],
  [
    'activity',
    'health* medical clinic* hospital* doctor* patient* dental teeth tooth root therap* treatment* filling*',
  ],
  ['heart', 'care gentle love wedding* engagement* comfort* trust* friendly'],
  ['graduation', 'school* student* training class classes course* college* coaching learn*'],
  ['home', 'home homes homemade house* hostel* furniture'],
  [
    'users',
    'families family team crew staff people children adults customer* citizens mothers partner* generation*',
  ],
  ['store', 'shop* store* retail* counter* showroom* market* stall* makers'],
  ['map_pin', 'local near nearby area town* city here neighbour* neighbor* location site'],
  ['wrench', 'repair* fix fixes fixing maintenance mend* service servicing fitting install*'],
  [
    'settings',
    'machin* cnc vmc turning milling drilling grinding gear* lathe* boring threading automat* process* engineer*',
  ],
  ['factory', 'factory factories manufactur* production foundry casting pump* valve* motor*'],
  ['building', 'build* construct* office* project* banquet* hotel*'],
  ['car', 'car cars vehicle* driver* auto* bike*'],
  ['monitor', 'software app apps website* screen* digital online web'],
  ['headphones', 'support help*'],
  ['cpu', 'data control system* electronic* chip*'],
  ['zap', 'power energy electric* launch start* instant speed'],
  ['refresh', 'exchange return* renew* again recycl* repeat'],
  [
    'layers',
    'range choice variety together layer* material* steel metal alumin* brass copper iron wood* sheet* plate* bridge* model',
  ],
  ['sparkles', 'design* custom* polish* special* festival* gift* occasion* event* decorat*'],
  ['camera', 'photo* video* camera'],
];
type Rules = readonly (readonly [GlyphKey, RegExp])[];
const compile = (subjects: readonly (readonly [GlyphKey, string])[]): Rules =>
  subjects.map(([icon, words]) => [
    icon,
    new RegExp(`\\b(?:${words.replaceAll('*', '\\w*').split(' ').join('|')})\\b`, 'i'),
  ]);
const EVERYDAY = compile(SUBJECTS);
const compiled = new Map<Look['words'], Rules>();
/** A trade's own words, compiled once. */
function tradeRules({ words }: Look): Rules {
  if (!words) return [];
  let rules = compiled.get(words);
  if (!rules) compiled.set(words, (rules = compile(words)));
  return rules;
}
const find = (rules: Rules, text: string): GlyphKey[] =>
  rules
    .flatMap(([icon, words]) => {
      const at = text.search(words);
      return at < 0 ? [] : [{ icon, at }];
    })
    .sort((a, b) => a.at - b.at)
    .map((x) => x.icon);
/** Icons the words of a text speak of: the trade's meaning first, then in the order of the text. */
const iconsIn = (text: string, look: Look): GlyphKey[] => [
  ...new Set([...find(tradeRules(look), text), ...find(EVERYDAY, text)]),
];

/** Stored icons that say little: a trade's own drawing of the same thing takes their place. */
const VAGUE = new Set<IconKey>([
  'settings',
  'package',
  'layers',
  'sparkles',
  'factory',
  'zap',
  'refresh',
  'file',
  'wrench',
]);

/**
 * An icon for every entry of a list: its own, else one its title or description speaks of, else one of
 * the trade. A vague icon gives way when the trade has a drawing for the title ("Lathe turning" shows a
 * lathe). Labels that name nothing drawable show what kind of list it is (`kind`). An icon already used in the list is taken again only when there is nothing better.
 */
export function iconsFor(
  items: { title: string; description?: string; icon?: IconKey }[],
  spec: WebsiteSpec,
  kind?: SiteSection['type'],
): GlyphKey[] {
  const look = lookOf(spec);
  const own = items.map(({ icon, title }) => {
    if (!icon || !VAGUE.has(icon)) return icon;
    return find(tradeRules(look), title)[0] ?? icon;
  });
  const used = new Set<GlyphKey>(own.filter((k) => k !== undefined));
  const titles = items.map((i, n) => (own[n] ? [] : iconsIn(i.title, look)));
  // "Treatment plan" beside "Treatment": the title with a choice leaves the shared icon to the other
  const only = new Set(titles.filter((t) => t.length === 1).map((t) => t[0]!));
  return items.map((i, n) => {
    if (own[n]) return own[n];
    const title = titles[n]!;
    const icon =
      title.find((k) => title.length > 1 && !only.has(k) && !used.has(k)) ??
      [...title, ...iconsIn(i.description ?? '', look)].find((k) => !used.has(k)) ??
      title[0] ??
      (kind && BY_KIND[kind]) ??
      look.spare.find((k) => !used.has(k)) ??
      look.spare[n % look.spare.length]!;
    used.add(icon);
    return icon;
  });
}

/** Shown for a product no drawing is sure to fit: it says "a product" and nothing wrong. */
export const NEUTRAL_PRODUCT: GlyphKey = 'package';

/**
 * An icon for every entry of a list of goods: the drawing of the product it names.
 * The stored icon was picked from a short list that has no washer or pickaxe, so it counts only when the
 * product's own name speaks of the same thing; a product nothing names gets the neutral box. A catalog
 * that mostly lists work rather than goods ("CNC turning") keeps the icons of the trade.
 */
export function goodsIcons(
  items: { title: string; description?: string; icon?: IconKey; category?: string }[],
  spec: WebsiteSpec,
): GlyphKey[] {
  const jeweller = spec.theme.template_key === 'jewelry';
  const named = items.map((i) => goodsIn(i.title, jeweller));
  if (named.filter(Boolean).length * 2 < items.length) return iconsFor(items, spec);
  const look = lookOf(spec);
  return items.map((i, n) => {
    if (named[n]) return named[n];
    const drawn = find(tradeRules(look), i.title)[0];
    if (drawn) return drawn;
    if (i.icon && !VAGUE.has(i.icon) && iconsIn(i.title, look).includes(i.icon)) return i.icon;
    return spec.theme.template_key === 'hospitality' ? 'utensils' : NEUTRAL_PRODUCT;
  });
}

/** The icon that stands for a business: its first item's, unless the trade has a better one than that. */
export function subjectOf(spec: WebsiteSpec): GlyphKey {
  for (const page of spec.pages)
    for (const s of page.sections)
      if (s.type === 'catalog' || s.type === 'products') {
        // What the first product is, from its name rather than from the icon stored with it
        if (s.items.some((i) => i.icon))
          for (const k of goodsIcons(s.items, spec))
            if (k !== NEUTRAL_PRODUCT && !VAGUE.has(k as IconKey)) return k;
      } else if ('items' in s)
        for (const i of s.items) if (i.icon) return VAGUE.has(i.icon) ? lookOf(spec).icon : i.icon;
  return lookOf(spec).icon;
}

/** Headings whose subject is worth showing. Others show the kind of section, and the story, the process
 * and the panel of how work moves show the trade. */
const BY_SUBJECT = new Set<SiteSection['type']>(['services', 'products', 'catalog']);
const BY_KIND: Partial<Record<SiteSection['type'], GlyphKey>> = {
  differentiators: 'check',
  faq: 'message',
  industries: 'users',
  materials: 'layers',
  technologies: 'cpu',
  mockup: 'monitor',
  gallery: 'camera',
};

/**
 * A section heading with its marker: an icon for the section and a line, styled per website (hd-*).
 * The marker sits inside the heading so it keeps the heading's place in every layout; it is hidden
 * from assistive technology, so the heading still reads as its text alone.
 */
export function Heading({
  type,
  text,
  spec,
}: {
  type: SiteSection['type'];
  text: string;
  spec: WebsiteSpec;
}) {
  const icon =
    (BY_SUBJECT.has(type) ? iconsIn(text, lookOf(spec))[0] : BY_KIND[type]) ??
    (type === 'process' || type === 'ops' ? lookOf(spec).icon : subjectOf(spec));
  return (
    <h2>
      <span className="hm" aria-hidden="true">
        <span className="hm-i">
          <Glyph name={icon} />
        </span>
        <span className="hm-l">
          <i />
          <i />
          <i />
        </span>
      </span>
      {text}
    </h2>
  );
}
