import {
  isProductGroup,
  productParts,
  uniqueProducts,
  type SiteSection,
  type WebsiteSpec,
} from '@kenyx/shared';
import { goodsIn } from './goods.tsx';
import { goodsIcons, iconsFor } from './polish.tsx';
import type { GlyphKey } from './trades.tsx';

/*
 * What a business offers, read from the whole website rather than from the first list on it: the full
 * list of its products (or its services), every one once. The call-to-action bands, the footer and the
 * links to the full list all use it, so a website whose first list names one product still shows its
 * range. It is read while a page is drawn, so websites made before get it too.
 */

type OfferSection = Extract<SiteSection, { type: 'services' | 'products' | 'catalog' }>;
const isOffer = (s: SiteSection): s is OfferSection =>
  s.type === 'services' || s.type === 'products' || s.type === 'catalog';

export interface Offer {
  title: string;
  icon: GlyphKey;
  category?: string;
  /** Added by the AI: the visitor may be invited to ask about it, never told the business has it */
  suggested: boolean;
}
export interface FullOffers {
  items: Offer[];
  /** Goods to buy, or services */
  goods: boolean;
  /** Where the whole list is: the page, and the section on it */
  page: string;
  section: SiteSection;
}

/** The whole list of the business's products, else of its services; null when it lists neither. */
export function fullOffers(spec: WebsiteSpec): FullOffers | null {
  const lists = spec.pages.flatMap((p) =>
    p.sections.flatMap((s) => (isOffer(s) && s.items.length ? [{ page: p.slug, s }] : [])),
  );
  const longest = (list: typeof lists) =>
    list.reduce<(typeof lists)[number] | null>(
      (best, x) => (!best || x.s.items.length > best.s.items.length ? x : best),
      null,
    );
  // A featured row is never the whole list, unless the list it was taken from is gone
  const found =
    longest(lists.filter((x) => x.s.type !== 'services' && !(x.s.type === 'catalog' && x.s.more))) ??
    longest(lists.filter((x) => x.s.type !== 'services')) ??
    longest(lists);
  if (!found) return null;
  const { s, page } = found;
  const list = s.type !== 'services';
  // A shop's catalog lists goods; a clinic's or a consultant's lists kinds of work
  const drawn = s.items.filter((i) => goodsIn(i.title)).length;
  const goods = list && (!ADVISES.has(spec.theme.template_key) || drawn * 2 >= s.items.length);
  const icons = list ? goodsIcons(s.items, spec) : iconsFor(s.items, spec);
  const items = s.items
    .map((i, n) => ({
      title: i.title,
      icon: icons[n]!,
      ...('category' in i && i.category ? { category: i.category } : {}),
      suggested: !!(i.suggested ?? s.suggested),
    }))
    // "Milk products" names a group, not a product: never an offering of its own, also on websites made
    // before such names were kept out of the lists
    .filter((i) => !(list && isProductGroup(i.title)));
  return { items: list ? uniqueProducts(items) : items, goods, page, section: s };
}

/** Templates of firms that offer services: their cards invite a question, never an order. */
export const ADVISES = new Set([
  'professional',
  'healthcare',
  'education',
  'construction',
  'beauty',
  'technology',
]);

/** Fewer entries than this look like something is missing, so they are not shown as a list. */
export const MIN_SHOWN = 3;

export interface Shown {
  items: { title: string; icon: GlyphKey }[];
  /** Over the list: says the business offers these, or only invites a question about them */
  label: string;
}

/**
 * Up to `max` offerings to show in a small list, or null when there are too few to look finished. The
 * owner's own when there are enough of them; otherwise typical ones fill the list, under a label that
 * claims nothing. `skip` leaves out what another list on the page already shows.
 */
export function shownOffers(offers: FullOffers | null, max: number, skip: string[] = []): Shown | null {
  if (!offers) return null;
  const left = offers.items.filter((i) => !skip.includes(i.title));
  const own = left.filter((i) => !i.suggested);
  const enough = own.length >= MIN_SHOWN;
  const items = (enough ? own : [...own, ...left.filter((i) => i.suggested)]).slice(0, max);
  if (items.length < MIN_SHOWN) return null;
  return { items, label: enough ? 'What we offer' : 'Ask us about' };
}

/** The categories of the whole list, for a second band that should not repeat the first one's. */
export function shownCategories(offers: FullOffers | null, max: number): Shown | null {
  if (!offers) return null;
  const seen = new Map<string, { title: string; icon: GlyphKey }>();
  for (const i of offers.items) {
    const key = i.category?.trim().toLowerCase();
    if (key && !seen.has(key)) seen.set(key, { title: i.category!.trim(), icon: i.icon });
  }
  const items = [...seen.values()].slice(0, max);
  if (items.length < MIN_SHOWN) return null;
  return { items, label: offers.items.some((i) => i.suggested) ? 'Ask us about' : 'What we offer' };
}

/** A featured row of one or two products looks unfinished: it is filled from the whole list. */
export const FEATURED_MIN = 3;
export function filledRow<T extends { title: string }>(row: T[], whole: T[], size = 4): T[] {
  if (row.length >= FEATURED_MIN || whole.length <= row.length) return row;
  const shown = new Set(row.flatMap((i) => productParts(i.title)));
  const more = uniqueProducts(whole).filter(
    (i) => !isProductGroup(i.title) && !productParts(i.title).some((p) => shown.has(p)),
  );
  return [...row, ...more].slice(0, size);
}

/** Text that speaks of the products: the visitor then needs a way to them. */
const POINTS_TO_GOODS =
  /\b(?:products?|catalogue?|range|categor(?:y|ies)|browse|collections?|items|goods|menu|services page)\b/i;
export const pointsToOffers = (text: string) => POINTS_TO_GOODS.test(text);
