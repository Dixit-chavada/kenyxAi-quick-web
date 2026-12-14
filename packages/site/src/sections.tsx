/** @jsxRuntime automatic */
import type { IconKey, SiteSection, WebsiteSpec } from '@kenyx/shared';
import type { ComponentType, ReactNode } from 'react';
import { Icon } from './icons.tsx';
import { bentoSpans, columnsFor } from './layout.ts';
import { MockupScreen } from './mockups.tsx';
import { MOTIF_KEYS, Motif, type MotifKey } from './motifs.tsx';
import { OpsPanel } from './ops.tsx';
import { TEMPLATES } from './templates.ts';

export interface SiteContext {
  spec: WebsiteSpec;
  assetUrl: (key: string) => string | null;
}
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
};

/** A headline longer than this is set smaller, so that it never fills the whole first screen. */
export const LONG_HEADLINE = 70;

/** A missing image becomes a quiet pattern in the site's colours, never a broken picture. */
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
  if (!url) return <div className={`pic pic-none ${className}`} aria-hidden="true" />;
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
          <Icon name={signatureIcon(site)} />
          {s.eyebrow}
        </p>
      ) : (
        <span className="rule" aria-hidden="true" />
      )}
      <h1 className={s.headline.length > LONG_HEADLINE ? 'long' : undefined}>
        <Accented text={s.headline} />
      </h1>
      <p className="sub">{s.subheadline}</p>
      <CallButton site={site} />
    </div>
  );
  const picture = <Picture site={site} name={s.image_key ?? ''} eager />;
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
            <Picture site={site} name={s.image_key ?? ''} className="c1" eager />
            {others.slice(0, 2).map((k, i) => (
              <Picture key={k} site={site} name={k} className={`c${i + 2}`} />
            ))}
            <span className="deco chip chip-icon" aria-hidden="true">
              <Icon name={signatureIcon(site)} />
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
            <Icon name={signatureIcon(site)} />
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

/** The icon that stands for this business: its first item icon, else its template's. */
export function signatureIcon(site: SiteContext): IconKey {
  for (const page of site.spec.pages)
    for (const s of page.sections) if ('items' in s) for (const i of s.items) if (i.icon) return i.icon;
  return TEMPLATES[site.spec.theme.template_key].icon;
}

/** Title and description of one item, with its icon badge when it has one. */
function ItemBody({ item }: { item: { title: string; description: string; icon?: IconKey } }) {
  return (
    <>
      {item.icon && (
        <span className="ico">
          <Icon name={item.icon} />
        </span>
      )}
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
  return (
    <Frame {...frame} kind="about">
      <div className={image ? `two two-pic${aboutRight(site, frame.alternate) ? ' flip' : ''}` : 'two'}>
        {image ? (
          <>
            <Picture site={site} name={s.image_key!} />
            <div className="prose">
              <h2>{s.heading}</h2>
              {s.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>{s.heading}</h2>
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
  // Bento only where its pattern fills every row exactly; otherwise an even, centred grid.
  const spans = list === 'bento' ? bentoSpans(s.items.length) : null;
  const style = list === 'bento' && !spans ? 'tiles' : list;
  const grid = style === 'cards' || style === 'tiles' || style === 'bento';
  const items = (
    <ul className={grid ? `${style} fit cols-${columnsFor(s.items.length)}` : style}>
      {s.items.map((i, n) => (
        <li
          key={i.title}
          className={
            [i.icon ? 'has-ico' : '', spans?.[n] ? `b-${spans[n]}` : ''].filter(Boolean).join(' ') ||
            undefined
          }
        >
          <ItemBody item={i} />
        </li>
      ))}
    </ul>
  );
  // With an image, text and picture sit side by side; alternating sections mirror the layout.
  if (available(site, s.image_key)) {
    return (
      <Frame {...frame} kind={s.type}>
        <div className={frame.alternate ? 'media flip' : 'media'}>
          <div className="media-side">
            <h2>{s.heading}</h2>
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
      <h2>{s.heading}</h2>
      {s.intro && <p className="lead">{s.intro}</p>}
      {items}
    </Frame>
  );
}

/** Categories of products or services as cards, each with its picture or an icon. */
function CatalogSection({ section: s, site, ...frame }: Props<'catalog'>) {
  const fallback = signatureIcon(site);
  // Picture cards only when every item has a picture; a lone picture among icon cards looks unfinished.
  const pictures = s.items.every((i) => available(site, i.image_key ?? null));
  return (
    <Frame {...frame} kind="catalog">
      <div className="head-row">
        <h2>{s.heading}</h2>
        {s.intro && <p className="lead">{s.intro}</p>}
      </div>
      <ul className={`catalog fit cols-${columnsFor(s.items.length)}`}>
        {s.items.map((i) => (
          <li key={i.title} className={pictures ? 'has-pic' : undefined}>
            {pictures ? (
              <Picture site={site} name={i.image_key!} className="cat-pic" />
            ) : (
              <span className="cat-ico">
                <Icon name={i.icon ?? fallback} />
              </span>
            )}
            <div className="cat-body">
              <h3>{i.title}</h3>
              <p>{i.description}</p>
            </div>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
type ListStyle = 'rows' | 'cards' | 'numbered' | 'tiles' | 'bento';
const ServicesGrid = (p: Props<'services' | 'products'>) => (
  <ItemsSection
    {...p}
    list={p.site.spec.design?.services ?? TEMPLATES[p.site.spec.theme.template_key].list}
  />
);
/** Products read best as cards or tiles, whatever list style services use. */
const ProductsGrid = (p: Props<'services' | 'products'>) => (
  <ItemsSection
    {...p}
    list={
      p.site.spec.design?.services === 'tiles' || p.site.spec.design?.services === 'bento'
        ? p.site.spec.design.services
        : 'cards'
    }
  />
);

function ProcessSection({ section: s, site: _site, ...frame }: Props<'process' | 'differentiators' | 'faq'>) {
  return (
    <Frame {...frame} kind="process">
      <h2>{s.heading}</h2>
      <ol className="steps">
        {s.items.map((i) => (
          <li key={i.title}>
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
  site: _site,
  ...frame
}: Props<'process' | 'differentiators' | 'faq'>) {
  return (
    <Frame {...frame} kind="differentiators">
      <div className="two">
        <h2>{s.heading}</h2>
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
function FaqSection({ section: s, site: _site, ...frame }: Props<'faq'>) {
  return (
    <Frame {...frame} kind="faq">
      <div className="two">
        <h2>{s.heading}</h2>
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

function IndustriesSection({
  section: s,
  site: _site,
  ...frame
}: Props<'industries' | 'materials' | 'technologies'>) {
  return (
    <Frame {...frame} kind={s.type}>
      <h2>{s.heading}</h2>
      <ul className="labels">
        {s.labels.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </Frame>
  );
}

/**
 * Tools and technologies: a static list for assistive technology and reduced motion, and a gliding
 * marquee (two copies, the second hidden from assistive technology) where motion is allowed.
 */
function TechnologiesSection({ section: s, site: _site, ...frame }: Props<'technologies'>) {
  return (
    <Frame {...frame} kind="technologies">
      <div className="head-row">
        <h2>{s.heading}</h2>
      </div>
      <div className="marquee">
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
    </Frame>
  );
}

/** A sample screen of a planned digital product, always marked "Sample". */
function MockupSection({ section: s, site, ...frame }: Props<'mockup'>) {
  return (
    <Frame {...frame} kind="mockup">
      <h2>{s.heading}</h2>
      <MockupScreen kind={s.kind} rows={s.rows} heading={s.heading} title={site.spec.business_name} />
    </Frame>
  );
}

/** An animated illustration of how work moves for this business, tagged "Illustration". */
function OpsSection({ section: s, site, ...frame }: Props<'ops'>) {
  return (
    <Frame {...frame} kind="ops">
      <h2>{s.heading}</h2>
      <OpsPanel kind={s.kind} steps={s.steps} title={site.spec.business_name} />
    </Frame>
  );
}

/** A call-to-action band between sections; its button appears only with an approved number. */
function CtaSection({ section: s, site, id }: Props<'cta'>) {
  return (
    <section id={id} className="sec cta-band">
      <Backdrop site={site} />
      <div className="wrap">
        <div className="cta-copy">
          <h2>{s.heading}</h2>
          <p>{s.text}</p>
        </div>
        <CallButton site={site} />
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
      <h2>{s.heading}</h2>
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

type AnySection = ComponentType<{ section: SiteSection; site: SiteContext; id: string; alternate: boolean }>;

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
