/** @jsxRuntime automatic */
import type { SiteSection, WebsiteSpec } from '@kenyx/shared';
import type { ComponentType, ReactNode } from 'react';
import { Icon } from './icons.tsx';
import { goodsIn } from './goods.tsx';
import { bentoSpans, columnsFor, marqueeClass } from './layout.ts';
import { MockupScreen } from './mockups.tsx';
import { MOTIF_KEYS, Motif, type MotifKey } from './motifs.tsx';
import {
  ADVISES,
  filledRow,
  fullOffers,
  pointsToOffers,
  shownCategories,
  shownOffers,
  type FullOffers,
  type Shown,
} from './offers.ts';
import { OpsPanel } from './ops.tsx';
import { goodsIcons, Heading, iconsFor, subjectOf } from './polish.tsx';
import { TEMPLATES } from './templates.ts';
import { Scene } from './scenes.tsx';
import { Glyph, type GlyphKey } from './trades.tsx';

export interface SiteContext {
  spec: WebsiteSpec;
  assetUrl: (key: string) => string | null;
  /** The address of another page of the site; set by the page renderer. */
  href?: (slug: string) => string;
  /** The slug of the page being drawn, and its visible sections; set by the page renderer. */
  page?: string;
  sections?: readonly SiteSection[];
  /** Where the business's offerings are listed, for the hero's second button; set by the page renderer. */
  offers?: { href: string; label: string } | null;
  /** The one section of the page that shows the trade scene (sceneSection); set by the page renderer. */
  scene?: SiteSection | null;
}

/**
 * Where a page shows the drawn scene of the trade: in its hero when there is no photo for it, else in
 * its panel of how work moves, else above its steps. Once per page, and never over a photo.
 */
export function sceneSection(sections: readonly SiteSection[], site: SiteContext): SiteSection | null {
  return (
    sections.find((s) => s.type === 'hero' && !(s.image_key && site.assetUrl(s.image_key))) ??
    sections.find((s) => s.type === 'ops') ??
    sections.find((s) => s.type === 'process') ??
    null
  );
}

/** The scene with this website's sign and icons, placed by `className`. */
const sceneFor = (site: SiteContext, className: string) => (
  <Scene spec={site.spec} icon={signatureIcon(site)} icons={siteIcons(site)} className={className} />
);
/** The section shape whose type covers T (several types can share one shape). */
type SectionOf<T extends SiteSection['type']> = SiteSection extends infer S
  ? S extends { type: infer U }
    ? [T] extends [U]
      ? S
      : never
    : never
  : never;
type Props<T extends SiteSection['type']> = {
  section: SectionOf<T>;
  site: SiteContext;
  id: string;
  alternate: boolean;
  /** How many sections of the same type come before this one on the page */
  order?: number;
};

/** A headline longer than this is set smaller, so that it never fills the whole first screen. */
export const LONG_HEADLINE = 70;

/** Small round shapes of the art, as [cx, cy, r]: rising bubbles, the same in every variant. */
const BUBBLES: [number, number, number][] = [
  [62, 70, 9],
  [92, 118, 5],
  [118, 52, 4],
  [300, 250, 7],
  [338, 214, 4],
  [270, 58, 5],
  [356, 120, 10],
  [40, 196, 6],
];

/**
 * Drawn where a photo is missing (not made, failed, or never planned): the palette's three decoration
 * colours in a gradient with layered shapes, bubbles and dots, and the item's icon large on a light
 * disc. `n` turns the colours and mirrors the shapes, so neighbouring cards differ. Decoration only:
 * it says nothing about photos and is hidden from assistive technology. Inline SVG and classes only,
 * so the site's Content-Security-Policy (no inline styles, no data: images) holds.
 */
export function Art({
  icon,
  n = 0,
  className = '',
  extra = [],
}: {
  icon: GlyphKey;
  n?: number;
  className?: string;
  /** Further icons of the business, floating as chips (the hero) */
  extra?: GlyphKey[];
}) {
  return (
    <div className={`art art-v${(n % 3) + 1} art-s${(n % 4) + 1} ${className}`.trim()} aria-hidden="true">
      <svg
        className="art-shapes"
        viewBox="0 0 400 300"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <circle className="a-blob" cx="335" cy="30" r="125" />
        <circle className="a-blob2" cx="30" cy="290" r="105" />
        <path className="a-wave" d="M0 228C70 190 150 262 232 222S352 172 400 204V300H0Z" />
        <path className="a-wave2" d="M0 252C90 220 170 282 260 246S360 214 400 236V300H0Z" />
        <circle className="a-ring" cx="312" cy="226" r="44" />
        <circle className="a-ring a-ring2" cx="78" cy="64" r="30" />
        {BUBBLES.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} className="a-bubble" cx={cx} cy={cy} r={r} />
        ))}
      </svg>
      <span className="art-badge">
        <Glyph name={icon} />
      </span>
      {extra.slice(0, 3).map((k, i) => (
        <span key={`${k}-${i}`} className={`art-chip art-chip-${i + 1}`}>
          <Glyph name={k} />
        </span>
      ))}
    </div>
  );
}

/** Icons of a list: goods show the product itself, everything else what its words speak of. */
const listIcons = (
  items: Parameters<typeof goodsIcons>[0],
  spec: WebsiteSpec,
  type: SiteSection['type'],
): GlyphKey[] =>
  type === 'catalog' || type === 'products' ? goodsIcons(items, spec) : iconsFor(items, spec);

/** Every different icon of the business's items, in order, for the hero's art. */
function siteIcons(site: SiteContext): GlyphKey[] {
  const out = new Set<GlyphKey>();
  for (const page of site.spec.pages)
    for (const s of page.sections)
      if ('items' in s && s.items.some((i) => i.icon))
        for (const k of listIcons(s.items, site.spec, s.type)) out.add(k);
  return [...out];
}

/** A missing image becomes art in the site's colours (Art), never a broken picture or an empty box. */
function Picture({
  site,
  name,
  className = '',
  eager = false,
}: {
  site: SiteContext;
  name: string;
  className?: string;
  eager?: boolean;
}) {
  const url = site.assetUrl(name);
  if (!url) {
    const icon = signatureIcon(site);
    const extra = siteIcons(site).filter((k) => k !== icon);
    return <Art icon={icon} extra={extra} className={`pic pic-none art-hero ${className}`} />;
  }
  return (
    <div className={`pic ${className}`}>
      <img
        src={url}
        alt={site.spec.images[name]?.alt ?? ''}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
      />
    </div>
  );
}

/**
 * Decoration only: a slowly drifting texture, soft light and a scanning line, drawn by CSS behind
 * the text. It carries no content and is hidden from assistive technology.
 */
/** The design's motif, else the template's; "none" or an unknown name means texture only. */
function motifOf(site: SiteContext): MotifKey | null {
  const chosen = site.spec.design?.motif;
  if (chosen === undefined) return TEMPLATES[site.spec.theme.template_key].motif;
  return (MOTIF_KEYS as readonly string[]).includes(chosen) ? (chosen as MotifKey) : null;
}

export function Backdrop({ site }: { site: SiteContext }) {
  return (
    <div className="fx" aria-hidden="true">
      <div className="fx-grid" />
      <Motif name={motifOf(site)} />
      <div className="fx-glow" />
      <div className="fx-glow fx-glow-2" />
      <div className="fx-scan" />
    </div>
  );
}

export function PhoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"
      />
    </svg>
  );
}

function CallButton({ site }: { site: SiteContext }) {
  const { phone } = site.spec.contact;
  if (!phone) return null;
  // Calling is the one primary action of every page: every call button looks the same.
  return (
    <a className="btn" href={`tel:${phone}`}>
      <PhoneIcon />
      <span>Call {phone}</span>
    </a>
  );
}

function Frame({
  id,
  alternate,
  kind,
  children,
}: {
  id: string;
  alternate: boolean;
  kind: SiteSection['type'];
  children: ReactNode;
  order?: number;
}) {
  return (
    <section id={id} className={`sec sec-${kind}${alternate ? ' alt' : ''}`}>
      <div className="wrap">{children}</div>
    </section>
  );
}

function HeroSection({ section: s, site, id }: Props<'hero'>) {
  // Pictures of the site other than the hero's own, for the tilted deck and the collage.
  const others = Object.keys(site.spec.images).filter((k) => k !== s.image_key && site.assetUrl(k));
  const wanted = site.spec.design?.hero ?? site.spec.theme.hero_layout;
  // A collage needs pictures; without them it is a split hero.
  const layout = wanted === 'collage' && !others.length ? 'split' : wanted;
  const copy = (
    <div className="copy">
      {s.eyebrow ? (
        <p className="eyebrow">
          <Glyph name={signatureIcon(site)} />
          {s.eyebrow}
        </p>
      ) : (
        <span className="rule" aria-hidden="true" />
      )}
      <h1 className={s.headline.length > LONG_HEADLINE ? 'long' : undefined}>
        <Accented text={s.headline} />
      </h1>
      <p className="sub">{s.subheadline}</p>
      {/* The way to the offerings: secondary beside a call button, the main action without one */}
      {site.offers ? (
        <div className="acts">
          <CallButton site={site} />
          <a className={site.spec.contact.phone ? 'btn btn-line' : 'btn'} href={site.offers.href}>
            <span>{site.offers.label}</span>
          </a>
        </div>
      ) : (
        <CallButton site={site} />
      )}
    </div>
  );
  const scene = site.scene === s;
  const main = (className = '') =>
    scene ? (
      sceneFor(site, `pic pic-none ${className}`.trim())
    ) : (
      <Picture site={site} name={s.image_key ?? ''} className={className} eager />
    );
  const picture = main();
  // Other pictures of the site, tilted behind the main one for depth. Decoration: empty alt text.
  const deck = others.slice(0, 2);
  if (layout === 'stacked') {
    return (
      <section id={id} className="hero hero-stacked">
        <Backdrop site={site} />
        <div className="wrap">{copy}</div>
        <div className="band">{picture}</div>
      </section>
    );
  }
  if (layout === 'collage') {
    return (
      <section id={id} className="hero hero-collage">
        <Backdrop site={site} />
        <div className="wrap">
          {copy}
          <div className={`collage collage-${Math.min(others.length, 2) + 1}`}>
            {main('c1')}
            {others.slice(0, 2).map((k, i) => (
              <Picture key={k} site={site} name={k} className={`c${i + 2}`} />
            ))}
            <span className="deco chip chip-icon" aria-hidden="true">
              <Glyph name={signatureIcon(site)} />
            </span>
          </div>
        </div>
      </section>
    );
  }
  if (layout === 'full') {
    return (
      <section id={id} className="hero hero-full">
        {picture}
        <Backdrop site={site} />
        <div className="wrap">{copy}</div>
      </section>
    );
  }
  return (
    <section id={id} className={`hero hero-${layout}`}>
      <Backdrop site={site} />
      <div className="wrap">
        {copy}
        <div className="stage">
          {deck.length ? (
            deck.map((k, i) => (
              <div key={k} className={`deco deck deck-${i + 1}`} aria-hidden="true">
                <img src={site.assetUrl(k)!} alt="" loading="lazy" />
              </div>
            ))
          ) : (
            <span className="deco deco-plate" aria-hidden="true" />
          )}
          <span className="deco deco-dots" aria-hidden="true" />
          <span className="deco deco-ring" aria-hidden="true" />
          <div className="halo">{picture}</div>
          <span className="deco chip chip-icon" aria-hidden="true">
            <Glyph name={signatureIcon(site)} />
          </span>
          <span className="deco chip chip-lines" aria-hidden="true">
            <span className="pulse" />
            <i />
            <i />
            <i />
          </span>
        </div>
      </div>
    </section>
  );
}

/** Sets the last word of a heading in the accent gradient. The text itself is unchanged. */
export function Accented({ text }: { text: string }) {
  const cut = text.trimEnd().lastIndexOf(' ');
  if (cut < 1) return <span className="hl">{text}</span>;
  return (
    <>
      {text.slice(0, cut + 1)}
      <span className="hl">{text.slice(cut + 1)}</span>
    </>
  );
}

/** The icon that stands for this business: its own work's, else its trade's (polish.tsx). */
export const signatureIcon = (site: SiteContext): GlyphKey => subjectOf(site.spec);

/** Title and description of one item, with its icon badge. */
function ItemBody({ item, icon }: { item: { title: string; description: string }; icon: GlyphKey }) {
  return (
    <>
      <span className="ico">
        <Glyph name={icon} />
      </span>
      <h3>{item.title}</h3>
      <p>{item.description}</p>
    </>
  );
}

/** Optional images inside sections are left out when not available; only the hero keeps a panel. */
const available = (site: SiteContext, key: string | null): key is string => !!key && !!site.assetUrl(key);

/** The picture sits right when the design says so; without a design, alternating sections mirror. */
const aboutRight = (site: SiteContext, alternate: boolean) =>
  site.spec.design ? site.spec.design.about === 'right' : alternate;

function AboutSection({ section: s, site, ...frame }: Props<'about'>) {
  const image = available(site, s.image_key);
  const story = site.spec.design?.story ?? 'split';
  const picture = image ? <Picture site={site} name={s.image_key!} /> : null;
  const paragraphs = (list: string[]) => list.map((p) => <p key={p}>{p}</p>);
  // A pull quote: the first paragraph set large, the rest beside it or below.
  if (story === 'quote') {
    const [first, ...rest] = s.paragraphs;
    if (image)
      return (
        <Frame {...frame} kind="about">
          <div className={`two two-pic story-quote${aboutRight(site, frame.alternate) ? ' flip' : ''}`}>
            {picture}
            <div className="prose">
              <Heading type="about" text={s.heading} spec={site.spec} />
              <p className="pull">{first}</p>
              {paragraphs(rest)}
            </div>
          </div>
        </Frame>
      );
    return (
      <Frame {...frame} kind="about">
        <div className={`story-quote${rest.length ? '' : ' solo'}`}>
          <Heading type="about" text={s.heading} spec={site.spec} />
          <p className="pull">{first}</p>
          {rest.length > 0 && <div className="prose">{paragraphs(rest)}</div>}
        </div>
      </Frame>
    );
  }
  // A highlighted panel, with the picture inside it.
  if (story === 'panel')
    return (
      <Frame {...frame} kind="about">
        {image ? (
          <div className="story-panel has-pic">
            <div className="prose">
              <Heading type="about" text={s.heading} spec={site.spec} />
              {paragraphs(s.paragraphs)}
            </div>
            {picture}
          </div>
        ) : (
          <div className="story-panel">
            <Heading type="about" text={s.heading} spec={site.spec} />
            <div className="prose">{paragraphs(s.paragraphs)}</div>
          </div>
        )}
      </Frame>
    );
  return (
    <Frame {...frame} kind="about">
      <div className={image ? `two two-pic${aboutRight(site, frame.alternate) ? ' flip' : ''}` : 'two'}>
        {image ? (
          <>
            <Picture site={site} name={s.image_key!} />
            <div className="prose">
              <Heading type="about" text={s.heading} spec={site.spec} />
              {s.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </>
        ) : (
          <>
            <Heading type="about" text={s.heading} spec={site.spec} />
            <div className="prose">
              {s.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </>
        )}
      </div>
    </Frame>
  );
}

function ItemsSection({
  section: s,
  site,
  list,
  ...frame
}: Props<'services' | 'products'> & { list: ListStyle }) {
  // Bento only where its pattern fills every row exactly; otherwise an even, centred grid. Long
  // descriptions get a pattern of wide cells only: a big cell beside them would stand half empty.
  const spans =
    list === 'bento'
      ? bentoSpans(
          s.items.length,
          s.items.map((i) => i.description.length),
        )
      : null;
  const style = list === 'bento' && !spans ? 'tiles' : list;
  const grid = style === 'cards' || style === 'tiles' || style === 'bento' || style === 'showcase';
  // Descriptions of very different lengths: beside a picture, where two cards share half the page, a
  // short card would stand mostly empty next to a long one, so each card gets its own row there.
  const lengths = s.items.map((i) => i.description.length);
  const uneven =
    Math.max(...lengths) > 160 && Math.max(...lengths) > 2.5 * Math.min(...lengths) ? ' uneven' : '';
  // Large cards, each with an illustrated header that carries its icon (decoration only)
  const icons = listIcons(s.items, site.spec, s.type);
  const items =
    style === 'showcase' ? (
      <ul className={`showcase fit cols-${columnsFor(s.items.length)}${uneven}`}>
        {s.items.map((i, n) => (
          <li key={i.title}>
            <Art icon={icons[n]!} n={n} className="sc-art" />
            <div className="sc-body">
              <h3>{i.title}</h3>
              <p>{i.description}</p>
            </div>
          </li>
        ))}
      </ul>
    ) : (
      <ul className={grid ? `${style} fit cols-${columnsFor(s.items.length)}${uneven}` : style}>
        {s.items.map((i, n) => (
          <li key={i.title} className={spans?.[n] ? `has-ico b-${spans[n]}` : 'has-ico'}>
            {/* The big bento cell leads with a large drawing of its icon, so it is never a tall empty box */}
            {spans?.[n] === 'big' && <Art icon={icons[n]!} n={n} className="b-art" />}
            <ItemBody item={i} icon={icons[n]!} />
          </li>
        ))}
      </ul>
    );
  // A bento grid needs the whole width: beside a picture its four columns would be slivers. The
  // heading and the picture share a row above it instead.
  if (available(site, s.image_key) && style === 'bento') {
    return (
      <Frame {...frame} kind={s.type}>
        <div className={frame.alternate ? 'media-top flip' : 'media-top'}>
          <div className="media-copy">
            <Heading type={s.type} text={s.heading} spec={site.spec} />
            {s.intro && <p className="lead">{s.intro}</p>}
          </div>
          <Picture site={site} name={s.image_key} className="media-pic" />
        </div>
        {items}
      </Frame>
    );
  }
  // With an image, text and picture sit side by side; alternating sections mirror the layout.
  if (available(site, s.image_key)) {
    return (
      <Frame {...frame} kind={s.type}>
        <div className={frame.alternate ? 'media flip' : 'media'}>
          <div className="media-side">
            <Heading type={s.type} text={s.heading} spec={site.spec} />
            {s.intro && <p className="lead">{s.intro}</p>}
            <Picture site={site} name={s.image_key} className="media-pic" />
          </div>
          {items}
        </div>
      </Frame>
    );
  }
  return (
    <Frame {...frame} kind={s.type}>
      <div className="sec-head">
        <Heading type={s.type} text={s.heading} spec={site.spec} />
        {s.intro && <p className="lead">{s.intro}</p>}
      </div>
      {items}
    </Frame>
  );
}

/** An Indian mobile number, the only kind a WhatsApp enquiry link is offered for. */
export const WHATSAPP_NUMBER = /^\+91[6-9]\d{9}$/;
/** Templates whose catalog lists goods to buy, so a card's call link says "Call to order". */
const SELLS = new Set(['retail', 'jewelry', 'electronics', 'agriculture', 'general']);
/** At most this many categories become filter chips; the static stylesheet has rules for them. */
export const MAX_CATEGORIES = 8;
type CatalogItem = SectionOf<'catalog'>['items'][number];

/** The categories a visitor can filter by: at least two, each named on at least one item. */
export function catalogCategories(items: CatalogItem[]): string[] {
  const seen = new Map<string, string>();
  for (const i of items) {
    const c = i.category?.trim();
    if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  }
  const list = [...seen.values()];
  return list.length >= 2 && list.length <= MAX_CATEGORIES && items.length >= 4 ? list : [];
}

/**
 * Enquire on WhatsApp (Indian mobiles only) and call, with the product named in both. A product the AI
 * added as typical of the trade is asked about, never ordered: the visitor asks whether it is available.
 */
function CardActions({ site, item, order }: { site: SiteContext; item: CatalogItem; order: boolean }) {
  const { phone } = site.spec.contact;
  if (!phone) return null;
  const message = item.suggested
    ? `Hello ${site.spec.business_name}, do you have ${item.title} available?`
    : `Hello ${site.spec.business_name}, I would like to know about ${item.title}.`;
  const call = order && !item.suggested ? 'Call to order' : 'Call to ask';
  return (
    <p className="cat-act">
      {WHATSAPP_NUMBER.test(phone) && (
        <a
          className="act act-wa"
          href={`https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={
            item.suggested
              ? `Ask on WhatsApp whether ${item.title} is available`
              : `Enquire on WhatsApp about ${item.title}`
          }
        >
          <Icon name="message" />
          <span>Enquire on WhatsApp</span>
        </a>
      )}
      <a className="act" href={`tel:${phone}`} aria-label={`${call}: ${item.title}`}>
        <PhoneIcon />
        <span>{call}</span>
      </a>
    </p>
  );
}

/**
 * Goods, parts or services as cards, each with its picture or an icon, its category and the facts
 * stated about it, and a way to ask about it. With several categories, chips filter the cards: radio
 * buttons and CSS only, no script. A featured row shows a few cards and links to the page with all.
 */
function CatalogSection({ section: stored, site, id, ...frame }: Props<'catalog'>) {
  const target = stored.more ? site.spec.pages.find((p) => p.slug === stored.more) : undefined;
  const whole = target?.sections.find((x) => x.type === 'catalog' && !x.more);
  const s = whole?.type === 'catalog' ? { ...stored, items: filledRow(stored.items, whole.items) } : stored;
  const icons = listIcons(s.items, site.spec, 'catalog');
  // Picture cards when most items have a picture; a lone picture among icon cards looks unfinished.
  // In picture cards, an item whose picture is missing (not made, or failed) shows its icon instead.
  const shown = s.items.filter((i) => available(site, i.image_key ?? null)).length;
  const pictures = shown === s.items.length || (shown >= 2 && shown * 2 > s.items.length);
  // Products the AI added as typical of the trade: the visitor is asked to check what is available.
  const ask = s.items.some((i) => i.suggested);
  const categories = s.more ? [] : catalogCategories(s.items);
  const kind = (i: CatalogItem) =>
    categories.findIndex((c) => c.toLowerCase() === i.category?.trim().toLowerCase()) + 1;
  const template = site.spec.theme.template_key;
  const sells =
    !ADVISES.has(template) && (SELLS.has(template) || s.items.some((i) => i.category || i.details?.length));
  // Cards of goods, and cards that carry details or actions, keep their picture on top with the text
  // below it, so the product is seen whole
  const goods = !ADVISES.has(template) && s.items.filter((i) => goodsIn(i.title)).length * 2 > s.items.length;
  const product = goods || !!site.spec.contact.phone || s.items.some((i) => i.details?.length);
  const list = (
    <ul
      className={`catalog fit cols-${columnsFor(s.items.length)}${product ? ' prod' : ''}${s.more ? ' featured' : ''}`}
    >
      {s.items.map((i, n) => (
        <li
          key={i.title}
          className={
            [pictures ? 'has-pic' : '', kind(i) ? `k${kind(i)}` : ''].filter(Boolean).join(' ') || undefined
          }
        >
          {pictures && available(site, i.image_key ?? null) ? (
            <Picture site={site} name={i.image_key!} className="cat-pic" />
          ) : (
            // The colours follow the card's category when there are categories, else its place
            <Art
              icon={icons[n]!}
              n={kind(i) ? kind(i) - 1 : n}
              className={pictures ? 'cat-ico cat-pic' : 'cat-ico'}
            />
          )}
          <div className="cat-body">
            {i.category && <p className="cat-tag">{i.category}</p>}
            <h3>{i.title}</h3>
            <p>{i.description}</p>
            {i.details && i.details.length > 0 && (
              <ul className="attrs" aria-label={`About ${i.title}`}>
                {i.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            <CardActions site={site} item={i} order={sells} />
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <Frame {...frame} id={id} kind="catalog">
      <div className="sec-head head-row">
        <Heading type="catalog" text={s.heading} spec={site.spec} />
        {s.intro && <p className="lead">{s.intro}</p>}
      </div>
      {categories.length ? (
        <div className="cat-filter" role="group" aria-labelledby={`${id}-fh`}>
          <input type="radio" name={`${id}-f`} id={`${id}-f0`} className="f0" defaultChecked />
          {categories.map((c, n) => (
            <input key={c} type="radio" name={`${id}-f`} id={`${id}-f${n + 1}`} className={`f${n + 1}`} />
          ))}
          <div className="chips">
            <span className="chips-h" id={`${id}-fh`}>
              Show
            </span>
            <label htmlFor={`${id}-f0`} className="l0">
              All
            </label>
            {categories.map((c, n) => (
              <label key={c} htmlFor={`${id}-f${n + 1}`} className={`l${n + 1}`}>
                {c}
              </label>
            ))}
          </div>
          {list}
        </div>
      ) : (
        list
      )}
      {ask && <p className="cat-note">Ask us which of these are available.</p>}
      {target && site.href && (
        <p className="more">
          <a className="btn btn-line" href={site.href(target.slug)}>
            <span>
              {whole && whole.type === 'catalog' && whole.items.length > s.items.length
                ? `See all ${whole.items.length} on ${target.nav_label}`
                : `See more on ${target.nav_label}`}
            </span>
          </a>
        </p>
      )}
    </Frame>
  );
}
type ListStyle = 'rows' | 'cards' | 'numbered' | 'tiles' | 'bento' | 'showcase';
/**
 * A page's second list of the same kind is laid out differently from its first, so a page never repeats
 * one block. Every style is the partner of exactly one other, so each still meets every kind of content.
 */
const PARTNER: Record<ListStyle, ListStyle> = {
  rows: 'tiles',
  tiles: 'numbered',
  numbered: 'cards',
  cards: 'rows',
  bento: 'showcase',
  showcase: 'bento',
};
const turned = (style: ListStyle, order = 0) => (order % 2 ? PARTNER[style] : style);
const listStyle = (site: SiteContext): ListStyle =>
  site.spec.design?.services ?? TEMPLATES[site.spec.theme.template_key].list;
const ServicesGrid = (p: Props<'services' | 'products'>) => (
  <ItemsSection {...p} list={turned(listStyle(p.site), p.order)} />
);
/** Products read best as cards or tiles, and never in the style the site's services use. */
const PRODUCT_LIST: Record<ListStyle, ListStyle> = {
  rows: 'cards',
  numbered: 'cards',
  cards: 'tiles',
  tiles: 'showcase',
  bento: 'cards',
  showcase: 'bento',
};
const ProductsGrid = (p: Props<'services' | 'products'>) => (
  <ItemsSection {...p} list={turned(PRODUCT_LIST[listStyle(p.site)], p.order)} />
);

/** Steps in order, drawn as a connected flow: the list is ordered, the lines show the way on screen. */
function ProcessSection({ section: s, site, ...frame }: Props<'process' | 'differentiators' | 'faq'>) {
  const icons = iconsFor(s.items, site.spec);
  return (
    <Frame {...frame} kind="process">
      <div className="sec-head">
        <Heading type="process" text={s.heading} spec={site.spec} />
      </div>
      {site.scene === s && (
        <div className="scn-band">
          {sceneFor(site, '')}
          <span className="ops-tag">Illustration</span>
        </div>
      )}
      <ol className={`steps cols-${columnsFor(s.items.length)}`}>
        {s.items.map((i, n) => (
          <li key={i.title}>
            <span className="st-node" aria-hidden="true">
              <Glyph name={icons[n]!} />
            </span>
            <span className="st-flow" aria-hidden="true" />
            <h3>{i.title}</h3>
            <p>{i.description}</p>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function DifferentiatorsSection({
  section: s,
  site,
  ...frame
}: Props<'process' | 'differentiators' | 'faq'>) {
  const icons = iconsFor(s.items, site.spec);
  // Long texts need even widths: narrow cards beside a wide one would leave it half empty
  const long = s.items.some((i) => i.description.length > 120);
  // A grid of cards under the heading, the first one leading, instead of a checklist beside it
  if (site.spec.design?.points === 'grid' && s.items.length > 1)
    return (
      <Frame {...frame} kind="differentiators">
        <div className="sec-head">
          <Heading type="differentiators" text={s.heading} spec={site.spec} />
        </div>
        <ul className={`points-grid fit cols-${columnsFor(s.items.length)}${long ? ' even' : ''}`}>
          {s.items.map((i, n) => (
            <li key={i.title}>
              <ItemBody item={i} icon={icons[n]!} />
            </li>
          ))}
        </ul>
      </Frame>
    );
  return (
    <Frame {...frame} kind="differentiators">
      <div className="two">
        <Heading type="differentiators" text={s.heading} spec={site.spec} />
        <ul className="points">
          {s.items.map((i) => (
            <li key={i.title}>
              <h3>{i.title}</h3>
              <p>{i.description}</p>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/** Questions and answers as native disclosure widgets: keyboard-accessible, no script needed. */
function FaqSection({ section: s, site, ...frame }: Props<'faq'>) {
  return (
    <Frame {...frame} kind="faq">
      <div className="two">
        <Heading type="faq" text={s.heading} spec={site.spec} />
        <div className="faq">
          {s.items.map((i, n) => (
            <details key={i.title} open={n === 0}>
              <summary>
                <h3>{i.title}</h3>
                <span className="faq-mark" aria-hidden="true" />
              </summary>
              <p>{i.description}</p>
            </details>
          ))}
        </div>
      </div>
    </Frame>
  );
}

/**
 * Who a business serves, or what it works with: the heading beside a panel of names, each with
 * an icon that fits it, so a list of two short names still fills the row like a designed block.
 */
function IndustriesSection({
  section: s,
  site,
  ...frame
}: Props<'industries' | 'materials' | 'technologies'>) {
  const icons = iconsFor(
    s.labels.map((title) => ({ title })),
    site.spec,
    s.type,
  );
  const few = s.labels.length <= 3;
  return (
    <Frame {...frame} kind={s.type}>
      <div className={few ? 'lbl-split few' : 'lbl-split'}>
        <div className="lbl-head">
          <Heading type={s.type} text={s.heading} spec={site.spec} />
        </div>
        <ul className={`lbl-tiles n${Math.min(s.labels.length, 6)}`}>
          {s.labels.map((l, n) => (
            <li key={l}>
              <span className="ico" aria-hidden="true">
                <Glyph name={icons[n]!} />
              </span>
              <span className="lbl-label">{l}</span>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/**
 * Tools and technologies: a plain wrapped row of chips. Only where motion is allowed and the row is
 * longer than its column (marqueeClass) does it glide as a marquee; the second copy exists for that
 * loop alone, hidden from assistive technology and never shown while the row stands still.
 */
function TechnologiesSection({ section: s, site, ...frame }: Props<'technologies'>) {
  return (
    <Frame {...frame} kind="technologies">
      <div className="sec-head head-row">
        <Heading type="technologies" text={s.heading} spec={site.spec} />
      </div>
      <div className={`marquee ${marqueeClass(s.labels)}`}>
        <div className="mq-track">
          <ul className="labels tech">
            {s.labels.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <ul className="labels tech copy" aria-hidden="true">
            {s.labels.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </div>
    </Frame>
  );
}

/** A sample screen of a planned digital product, always marked "Sample". */
function MockupSection({ section: s, site, ...frame }: Props<'mockup'>) {
  return (
    <Frame {...frame} kind="mockup">
      <div className="sec-head">
        <Heading type="mockup" text={s.heading} spec={site.spec} />
      </div>
      <MockupScreen kind={s.kind} rows={s.rows} heading={s.heading} title={site.spec.business_name} />
    </Frame>
  );
}

/** An animated illustration of how work moves for this business, tagged "Illustration". */
function OpsSection({ section: s, site, ...frame }: Props<'ops'>) {
  return (
    <Frame {...frame} kind="ops">
      <div className="sec-head">
        <Heading type="ops" text={s.heading} spec={site.spec} />
      </div>
      <OpsPanel
        kind={s.kind}
        steps={s.steps}
        title={site.spec.business_name}
        trade={!!s.trade}
        scene={site.scene === s ? sceneFor(site, '') : null}
      />
    </Frame>
  );
}

/** The address of the whole list of products or services: its page, or its place on this page. */
function offersHref(site: SiteContext, offers: FullOffers): string | null {
  if (offers.page !== site.page) return site.href?.(offers.page) ?? null;
  const at = site.sections?.indexOf(offers.section) ?? -1;
  return at < 0 ? null : `#s${at}`;
}

/** Offerings in a call-to-action card, at most. */
const CTA_OFFERS = 6;
/** In two columns five entries would leave a hole; three fill a column of their own. */
const even = (shown: Shown | null): Shown | null =>
  shown?.items.length === 5 ? { ...shown, items: shown.items.slice(0, 4) } : shown;

/**
 * What the card beside a call to action lists: the first band on a page products, a later one (or one
 * right under the whole list) the categories or further products, so nothing is repeated. Null when
 * there are too few to look finished; never one lonely name.
 */
function ctaOffers(offers: FullOffers | null, order: number, underList: boolean): Shown | null {
  const first = even(shownOffers(offers, CTA_OFFERS));
  if (order % 2 === 0) return (underList && even(shownCategories(offers, CTA_OFFERS))) || first;
  return (
    even(shownCategories(offers, CTA_OFFERS)) ??
    even(shownOffers(offers, CTA_OFFERS, first?.items.map((i) => i.title) ?? []))
  );
}

/**
 * The right side of a call-to-action band: who to talk to, where, and what about, from the site's own
 * data only. Products the AI added are listed only under "Ask us about". The call button appears only
 * with an approved number.
 */
function CtaCard({ site, shown }: { site: SiteContext; shown: Shown | null }) {
  const area = site.spec.profile?.area ?? null;
  return (
    <div className="cta-card">
      <p className="cta-name">
        <span className="mark" aria-hidden="true" />
        <span>{site.spec.business_name}</span>
      </p>
      {area && (
        <p className="cta-area">
          <Icon name="map_pin" />
          <span>{area}</span>
        </p>
      )}
      {shown && (
        <>
          <p className="cta-label">{shown.label}</p>
          <ul className={`cta-offers n${shown.items.length}`}>
            {shown.items.map((o) => (
              <li key={o.title}>
                <Glyph name={o.icon} />
                <span>{o.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <CallButton site={site} />
    </div>
  );
}

/**
 * A call-to-action band between sections: the copy with a button that does what it says (to the whole
 * list of products, or a call), and a card of the business's details beside it. Without enough for a
 * card the copy stands alone in the middle, never beside an empty half.
 */
function CtaSection({ section: s, site, id, order = 0 }: Props<'cta'>) {
  const { phone } = site.spec.contact;
  const area = site.spec.profile?.area ?? null;
  const offers = fullOffers(site.spec);
  const shown = ctaOffers(offers, order, offers?.page === site.page);
  const card = !!shown || !!(phone && area);
  const speaks = pointsToOffers(`${s.heading} ${s.text}`);
  const href = offers && offersHref(site, offers);
  // Beside the whole list itself a link to it is needed only when the text speaks of it
  const link = href && (speaks || !phone || offers.page !== site.page) ? href : null;
  return (
    <section id={id} className={`sec cta-band${order % 2 ? ' cta-alt' : ''}${card ? '' : ' cta-solo'}`}>
      <Backdrop site={site} />
      <div className="wrap">
        <div className="cta-copy">
          <h2>{s.heading}</h2>
          <p>{s.text}</p>
          {!card && area && (
            <p className="cta-area">
              <Icon name="map_pin" />
              <span>{area}</span>
            </p>
          )}
          {(link || (!card && phone)) && (
            <div className="acts">
              {link && (
                <a className={speaks || !phone ? 'btn' : 'btn btn-line'} href={link}>
                  <span>{offers!.goods ? 'See all products' : 'See what we offer'}</span>
                </a>
              )}
              {!card && <CallButton site={site} />}
            </div>
          )}
        </div>
        {card && <CtaCard site={site} shown={shown} />}
      </div>
    </section>
  );
}

/** Shows real generated images only, always labelled as illustrative. */
function GallerySection({ section: s, site, ...frame }: Props<'gallery'>) {
  const shown = s.image_keys.filter((k) => available(site, k));
  if (!shown.length) return null;
  return (
    <Frame {...frame} kind="gallery">
      <div className="sec-head">
        <Heading type="gallery" text={s.heading} spec={site.spec} />
      </div>
      <div className={`gallery gallery-${shown.length}`}>
        {shown.map((k) => (
          <Picture key={k} site={site} name={k} />
        ))}
      </div>
      <p className="note">Images on this website are illustrative.</p>
    </Frame>
  );
}

/** Exists only when a reviewer approved contact details for publication. */
function ContactSection({ section: s, site, id }: Props<'contact'>) {
  if (!site.spec.contact.phone) return null;
  return (
    <section id={id} className="sec contact">
      <Backdrop site={site} />
      <div className="wrap">
        <h2>{s.heading}</h2>
        <p>{s.text}</p>
        <CallButton site={site} />
      </div>
    </section>
  );
}

type AnySection = ComponentType<{
  section: SiteSection;
  site: SiteContext;
  id: string;
  alternate: boolean;
  order?: number;
}>;

/** The only components a generated specification can reach. */
export const REGISTRY = {
  hero: HeroSection,
  about: AboutSection,
  services: ServicesGrid,
  products: ProductsGrid,
  catalog: CatalogSection,
  process: ProcessSection,
  differentiators: DifferentiatorsSection,
  faq: FaqSection,
  industries: IndustriesSection,
  materials: IndustriesSection,
  technologies: TechnologiesSection,
  mockup: MockupSection,
  ops: OpsSection,
  cta: CtaSection,
  gallery: GallerySection,
  contact: ContactSection,
} as unknown as Record<SiteSection['type'], AnySection>;

/** Whether a section will show anything, so that navigation never points at nothing. */
export function isVisible(s: SiteSection, site: SiteContext): boolean {
  if (s.type === 'contact') return !!site.spec.contact.phone;
  if (s.type === 'gallery') return s.image_keys.some((k) => site.assetUrl(k));
  return true;
}

/**
 * The sections a page shows. A call-to-action band that would land right after another one, once a
 * gallery without pictures or a contact section without a number drops out, is left out too.
 */
export function visibleSections(sections: SiteSection[], site: SiteContext): SiteSection[] {
  const shown: SiteSection[] = [];
  for (const s of sections) {
    if (!isVisible(s, site)) continue;
    if (s.type === 'cta' && shown.at(-1)?.type === 'cta') continue;
    shown.push(s);
  }
  return shown;
}
