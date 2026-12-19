/** @jsxRuntime automatic */
import { createHash } from 'node:crypto';
import type { WebsiteSpec } from '@kenyx/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon } from './icons.tsx';
import { fullOffers, shownOffers } from './offers.ts';
import { polishClass } from './polish.tsx';
import {
  Accented,
  Backdrop,
  visibleSections,
  PhoneIcon,
  REGISTRY,
  sceneSection,
  type SiteContext,
} from './sections.tsx';
import { siteCss } from './styles.ts';
import { isDark, PALETTE_COLORS, TEMPLATES } from './templates.ts';

export { siteCss } from './styles.ts';
export { REGISTRY } from './sections.tsx';
export { goodsIn } from './goods.tsx';
export { TEMPLATES, PALETTE_COLORS, popsOf } from './templates.ts';
export {
  chooseDesign,
  industryOf,
  INDUSTRY_PALETTES,
  type Industry,
  type Preferences,
  type UsedDesign,
} from './designs.ts';
export { MOTIF_KEYS as MOTIF_NAMES } from './motifs.tsx';
export { renderAppPage, APP_CSS, APP_CSS_VERSION, type AppRenderInput } from './app.tsx';

export interface RenderInput {
  spec: WebsiteSpec;
  /** Page slug */
  page: string;
  /** Path the site is served under, without a trailing slash */
  basePath: string;
  /** Null when the image is not available */
  assetUrl: (key: string) => string | null;
  /** Absolute origin for canonical and Open Graph URLs. Omitted for previews, which are not indexed. */
  publicOrigin?: string;
}

export const SITE_ASSETS = '/site-assets';
const FONT_FILES = ['anek-latin', 'fraunces', 'bricolage-grotesque'];
/** The stylesheet, built once, and a short hash of it. Pages link `site.css?v=<hash>`, so a new
 * design reaches visitors at once while every version can be cached for a year. */
export const SITE_CSS = siteCss();
export const SITE_CSS_VERSION = createHash('sha256').update(SITE_CSS).digest('hex').slice(0, 10);
/** Hero subheadlines up to this length double as the footer summary of sites made before profiles. */
const SHORT_SUMMARY = 220;
/** A footer summary shorter than this ("A dairy") says too little; the hero's longer line follows it. */
const FOOT_INTRO_MIN = 40;
/** A one-page site links its first sections in the header; the page itself is one scroll. */
const MAX_SECTION_LINKS = 5;
/** A business name longer than this is set smaller in the header. */
const LONG_NAME = 36;

/** Classes that combine the template's character with the design's palette, fonts and treatments. */
function bodyClass(spec: WebsiteSpec): string {
  const { template_key, palette } = spec.theme;
  const d = spec.design;
  if (!d) {
    const dark = isDark(PALETTE_COLORS[TEMPLATES[template_key].palettes[palette]].bg);
    return `t-${template_key} p-${palette}${dark ? ' dk' : ''}`;
  }
  // An unknown palette name (from a future version) falls back to the template's classic palette.
  const known = d.palette in PALETTE_COLORS;
  const colours = known ? `pal-${d.palette}` : `p-${palette}`;
  // Dark pages get glass cards, glows and gradient borders (see styles.ts, ".dk").
  const bg = known
    ? PALETTE_COLORS[d.palette as keyof typeof PALETTE_COLORS].bg
    : PALETTE_COLORS[TEMPLATES[template_key].palettes[palette]].bg;
  return `t-${template_key} ${colours} f-${d.fonts} sh-${d.shape} pr-${d.process} fq-${d.faq} d${isDark(bg) ? ' dk' : ''}`;
}

/**
 * The hero's way to the offerings: the page with the whole catalog when there is one, otherwise the
 * first list of offerings on another page. Null when the offerings are already on this page.
 */
function offersLink(
  site: SiteContext,
  slug: string,
  href: (s: string) => string,
): { href: string; label: string } | null {
  const { spec } = site;
  const kinds = ['catalog', 'products', 'services'] as const;
  const here = spec.pages.find((p) => p.slug === slug)!;
  for (const kind of kinds) {
    const page = spec.pages.find(
      (p) => p.slug !== slug && p.sections.some((s) => s.type === kind && !(s.type === 'catalog' && s.more)),
    );
    if (!page) continue;
    // A page whose own list shows the same offerings needs no button to them
    if (here.sections.some((s) => s.type === kind && !(s.type === 'catalog' && s.more))) return null;
    return { href: href(page.slug), label: `See ${page.nav_label}` };
  }
  return null;
}

/**
 * Renders one page of a validated specification to static HTML. There is no client-side
 * JavaScript, so nothing the AI wrote can ever execute.
 */
export function renderSitePage({ spec, page: slug, basePath, assetUrl, publicOrigin }: RenderInput): string {
  const page = spec.pages.find((p) => p.slug === slug);
  if (!page) throw new Error(`Unknown page "${slug}"`);
  const href = (s: string) => (s === 'home' ? basePath || '/' : `${basePath}/${s}`);
  const site: SiteContext = { spec, assetUrl, href, page: slug };
  const sections = visibleSections(page.sections, site);
  site.sections = sections;
  site.scene = sceneSection(sections, site);
  const single = spec.pages.length === 1;
  const allLinks = single
    ? sections.flatMap((s, i) =>
        'heading' in s && s.type !== 'contact' ? [{ href: `#s${i}`, label: s.heading, current: false }] : [],
      )
    : spec.pages.map((p) => ({ href: href(p.slug), label: p.nav_label, current: p.slug === slug }));
  const links = single ? allLinks.slice(0, MAX_SECTION_LINKS) : allLinks;
  const homeHero = spec.pages[0]!.sections[0];
  const summary =
    spec.profile?.summary ??
    (homeHero?.type === 'hero' && homeHero.subheadline.length <= SHORT_SUMMARY ? homeHero.subheadline : null);
  const area = spec.profile?.area ?? null;
  const hasImages = Object.keys(spec.images).some((k) => assetUrl(k));
  const hero = sections.find((s) => s.type === 'hero');
  const ogImage = hero?.type === 'hero' && hero.image_key ? assetUrl(hero.image_key) : null;
  const { phone } = spec.contact;
  // The footer's right column: how to reach the business, where it is, or what it offers. Nothing in
  // it is written for the business: the number, the area and its offerings only, typical ones the AI
  // added under "Ask us about". One or two names would look like something is missing, so none are shown.
  const whole = fullOffers(spec);
  const offers = shownOffers(whole, 4);
  const offersHref = (() => {
    const from = whole && spec.pages.find((p) => p.slug === whole.page);
    const at = from ? visibleSections(from.sections, site).indexOf(whole.section) : -1;
    return at < 0 ? null : `${from!.slug === slug ? '' : href(from!.slug)}#s${at}`;
  })();
  const reach = !!(phone || area || offers);
  // The footer's left column: a line long enough to say what the business is, and the way in.
  // A very short summary ("A dairy") keeps its place and is followed by the hero's longer line.
  const footMore =
    summary &&
    summary.length < FOOT_INTRO_MIN &&
    homeHero?.type === 'hero' &&
    homeHero.subheadline.length >= FOOT_INTRO_MIN &&
    homeHero.subheadline.length <= SHORT_SUMMARY &&
    homeHero.subheadline !== summary
      ? homeHero.subheadline
      : null;
  const contactHref = (() => {
    for (const kind of ['contact', 'cta'] as const) {
      for (const p of spec.pages) {
        const at = visibleSections(p.sections, site).findIndex((s) => s.type === kind);
        if (at >= 0) return `${p.slug === slug ? '' : href(p.slug)}#s${at}`;
      }
    }
    return null;
  })();
  site.offers = offersLink(site, slug, href);
  const brand = (
    <a className={spec.business_name.length > LONG_NAME ? 'brand long' : 'brand'} href={href('home')}>
      <span className="mark" aria-hidden="true" />
      <span className="name">{spec.business_name}</span>
    </a>
  );

  let plain = 0;
  const html = renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{page.seo_title}</title>
        <meta name="description" content={page.seo_description} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={page.seo_title} />
        <meta property="og:description" content={page.seo_description} />
        <meta property="og:site_name" content={spec.business_name} />
        {publicOrigin ? (
          <>
            <link rel="canonical" href={publicOrigin + href(slug)} />
            <meta property="og:url" content={publicOrigin + href(slug)} />
            {ogImage && <meta property="og:image" content={publicOrigin + ogImage} />}
          </>
        ) : (
          <meta name="robots" content="noindex, nofollow" />
        )}
        {FONT_FILES.map((f) => (
          <link key={f} rel="stylesheet" href={`${SITE_ASSETS}/fonts/${f}/index.css`} />
        ))}
        <link rel="stylesheet" href={`${SITE_ASSETS}/site.css?v=${SITE_CSS_VERSION}`} />
      </head>
      <body className={bodyClass(spec)}>
        {/* The target of "Back to top". The sticky header cannot be it: a sticky element is always in view. */}
        <div id="top" className="top-anchor" />
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="top">
          <div className="wrap">
            {brand}
            {links.length > 1 && (
              <nav aria-label="Main">
                <ul className="nav">
                  {links.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} aria-current={l.current ? 'page' : undefined}>
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {phone && (
              <a className="btn btn-sm" href={`tel:${phone}`}>
                <PhoneIcon />
                <span>
                  Call<span className="num"> {phone}</span>
                </span>
              </a>
            )}
          </div>
          <span className="progress" aria-hidden="true" />
        </header>
        <main id="main" className={polishClass(spec)}>
          {slug !== 'home' && sections[0]?.type !== 'hero' && (
            <div className="page-head">
              <Backdrop site={site} />
              <div className="wrap">
                <h1>
                  <Accented text={page.nav_label} />
                </h1>
              </div>
            </div>
          )}
          {sections.map((s, i) => {
            const Section = REGISTRY[s.type];
            const alternate = s.type !== 'hero' && s.type !== 'contact' && plain++ % 2 === 1;
            const order = sections.slice(0, i).filter((x) => x.type === s.type).length;
            return (
              <Section key={i} section={s} site={site} id={`s${i}`} alternate={alternate} order={order} />
            );
          })}
        </main>
        <footer className="foot">
          <div className="wrap">
            <div className={`foot-grid c${1 + (allLinks.length > 1 ? 1 : 0) + (reach ? 1 : 0)}`}>
              <div className="foot-brand">
                {brand}
                {summary && <p className="foot-sum">{summary}</p>}
                {footMore && <p className="foot-sum">{footMore}</p>}
                {contactHref && (
                  <a className="btn btn-line btn-foot foot-cta" href={contactHref}>
                    <span>Get in touch</span>
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      focusable="false"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </a>
                )}
              </div>
              {allLinks.length > 1 && (
                <nav aria-label="Footer" className="foot-nav">
                  <h2 className="foot-h">{single ? 'On this page' : 'Pages'}</h2>
                  <ul className={allLinks.length > 4 ? 'cols' : undefined}>
                    {allLinks.map((l) => (
                      <li key={l.href}>
                        <a href={l.href}>{l.label}</a>
                      </li>
                    ))}
                  </ul>
                </nav>
              )}
              {reach && (
                <div className="foot-contact">
                  <h2 className="foot-h">{phone ? 'Contact' : area ? 'Find us' : offers!.label}</h2>
                  {phone && (
                    <a className="foot-call" href={`tel:${phone}`}>
                      <PhoneIcon />
                      {phone}
                    </a>
                  )}
                  {area && (
                    <p className="foot-area">
                      <Icon name="map_pin" />
                      <span>{area}</span>
                    </p>
                  )}
                  {/* Without a number there is no way to call: the column names what the business offers */}
                  {!phone && offers && (
                    <>
                      {area && <h2 className="foot-h foot-h-next">{offers.label}</h2>}
                      <ul className="foot-offers">
                        {offers.items.map(({ title }) => (
                          <li key={title}>{offersHref ? <a href={offersHref}>{title}</a> : title}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {phone && (
                    <a className="btn btn-foot" href={`tel:${phone}`}>
                      <PhoneIcon />
                      <span>Call</span>
                    </a>
                  )}
                </div>
              )}
            </div>
            <div className="foot-base">
              <span>{spec.business_name}</span>
              {hasImages && <span>Images on this website are illustrative.</span>}
            </div>
          </div>
        </footer>
        <a className="to-top" href="#top" aria-label="Back to top" title="Back to top">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </a>
        {phone && (
          <a className="fab" href={`tel:${phone}`} aria-label={`Call ${phone}`}>
            <PhoneIcon />
            <span>Call</span>
          </a>
        )}
      </body>
    </html>,
  );
  return `<!DOCTYPE html>${html}`;
}
