import type { DraftSection, WebsiteDraft } from '@kenyx/shared';
import {
  checkDraft,
  FAQ_COUNT,
  SENTENCE_BREAK,
  sentenceKey,
  sentencesOf,
  SUGGESTABLE,
  type CheckContext,
} from './checks.ts';

/*
 * The content checks find two kinds of problems. Some are mechanical and code can fix them without
 * changing what the website says: a sentence written twice, a question marked as added, a third call
 * to action. The others need writing, and only those go back to the AI, and only for the sections
 * they are in when that is safe. Every check stays exactly as strict: a fix is kept only when the
 * checks find fewer problems afterwards and nothing new.
 */

type Page = WebsiteDraft['pages'][number];
interface Fix {
  /** What was fixed, for the logs */
  label: string;
  /** Changes the draft in place; false when there was nothing to change. */
  apply: (draft: WebsiteDraft) => boolean;
}

/** Sections in the order the repeat check reads them, with where they are. */
function readingOrder(draft: WebsiteDraft) {
  return draft.pages.flatMap((p, page) =>
    p.sections.flatMap((s, index) => (s.type === 'hero' ? [] : [{ s, page, index }])),
  );
}

/** Removes one sentence from the section's longer texts, never leaving a text empty. */
function dropSentence(s: DraftSection, key: string): boolean {
  let changed = false;
  const without = (text: string) => {
    const parts = text.split(SENTENCE_BREAK);
    const kept = parts.filter((p) => sentenceKey(p) !== key);
    if (kept.length === parts.length || !kept.some((p) => p.trim())) return text;
    changed = true;
    return kept.join(' ');
  };
  if ('intro' in s && s.intro) s.intro = without(s.intro);
  if ('paragraphs' in s) s.paragraphs = s.paragraphs.map(without);
  if ('items' in s) for (const i of s.items) i.description = without(i.description);
  if ('text' in s) s.text = without(s.text);
  return changed;
}

/** The fixes worth trying for this draft now. */
function fixesFor(draft: WebsiteDraft): Fix[] {
  const fixes: Fix[] = [];
  const at = (page: number, index: number) => (d: WebsiteDraft) => d.pages[page]!.sections[index]!;

  // A sentence written in two sections: the later copy goes, or else the earlier one.
  const order = readingOrder(draft);
  const first = new Map<string, number>();
  order.forEach(({ s }, n) => {
    for (const key of new Set(sentencesOf(s))) {
      const earlier = first.get(key);
      if (earlier === undefined) {
        first.set(key, n);
        continue;
      }
      const a = order[earlier]!;
      const b = order[n]!;
      fixes.push(
        {
          label: `removed a repeated sentence from ${draft.pages[b.page]!.slug} / ${b.s.type}`,
          apply: (d) => dropSentence(at(b.page, b.index)(d), key),
        },
        {
          label: `removed a repeated sentence from ${draft.pages[a.page]!.slug} / ${a.s.type}`,
          apply: (d) => dropSentence(at(a.page, a.index)(d), key),
        },
      );
    }
  });

  draft.pages.forEach((p: Page, page) => {
    p.sections.forEach((s, index) => {
      if (!('items' in s)) return;
      // In a section added whole, the section carries the mark and its items are not checked alone.
      const added = 'suggested' in s && s.suggested === true;
      if (!added)
        s.items.forEach((item, n) => {
          // Only offerings can be marked as added. Every line is held to the strict rules for added
          // text either way; unmarked, the question must cite a fact like every other one.
          if (item.suggested && !SUGGESTABLE.has(s.type))
            fixes.push({
              label: `unmarked “${item.title}” in ${p.slug} / ${s.type}`,
              apply: (d) => {
                const i = (at(page, index)(d) as typeof s).items[n]!;
                if (!i.suggested) return false;
                i.suggested = false;
                return true;
              },
            });
          // An added product states nothing about itself: the final build drops its details anyway.
          if (item.suggested && s.type === 'catalog' && item.details?.length)
            fixes.push({
              label: `cleared the details of “${item.title}”`,
              apply: (d) => {
                const i = (at(page, index)(d) as typeof s).items[n]!;
                if (!i.details?.length) return false;
                i.details = [];
                return true;
              },
            });
        });
      // More questions than a questions section holds: the final build keeps the first ones anyway.
      if (s.type === 'faq' && s.items.length > FAQ_COUNT.max)
        fixes.push({
          label: `kept the first ${FAQ_COUNT.max} questions`,
          apply: (d) => {
            const faq = at(page, index)(d) as typeof s;
            faq.items = faq.items.slice(0, FAQ_COUNT.max);
            return true;
          },
        });
    });
    // More than two calls to action on a page: the last extra one goes.
    const bands = p.sections.flatMap((s, i) => (s.type === 'cta' ? [i] : []));
    if (bands.length > 2)
      fixes.push({
        label: `removed a third call to action from ${p.slug}`,
        apply: (d) => d.pages[page]!.sections.splice(bands.at(-1)!, 1).length > 0,
      });
  });
  return fixes;
}

/**
 * Fixes in code what needs no writing. Each fix is tried alone and kept only when the checks then
 * find fewer problems and none they did not find before.
 */
export function fixDraft(
  draft: WebsiteDraft,
  ctx: CheckContext,
  problems = checkDraft(draft, ctx),
): { draft: WebsiteDraft; problems: string[]; fixed: string[] } {
  let current = draft;
  let left = problems;
  const fixed: string[] = [];
  // Bounded: every kept fix removes at least one problem.
  for (let round = 0; round < 50 && left.length; round++) {
    const before = new Set(left);
    let kept = false;
    for (const fix of fixesFor(current)) {
      const next = structuredClone(current);
      if (!fix.apply(next)) continue;
      const after = checkDraft(next, ctx);
      if (after.length < left.length && after.every((p) => before.has(p))) {
        current = next;
        left = after;
        fixed.push(fix.label);
        kept = true;
        break;
      }
    }
    if (!kept) break;
  }
  return { draft: current, problems: left, fixed };
}

// ---------- Repairing only the sections that need it ----------

/** The sections (page and position) and the page details (nav and SEO texts) to rewrite. */
export interface RepairTargets {
  sections: { page: number; index: number }[];
  meta: number[];
}

/**
 * Problems about how sections sit together, how many there are or which page they are on: only a
 * rewrite of the whole website can fix those.
 */
const WHOLE_SITE =
  /sit next to each other|right under the hero|catalogs on one page|call-to-action bands; keep|is a full catalog|products; list them as a catalog|is already on the|pages have a questions section|suggested items; at most|suggested products; at most|added sections; at most|sample screens are only|this kind of section cannot be added/;

/**
 * The sections the problems are in, or null when a problem is about the website as a whole or its
 * place cannot be told for certain. Then the whole website is written again, as before.
 */
export function repairTargets(draft: WebsiteDraft, problems: string[]): RepairTargets | null {
  const pages = draft.pages;
  const sections = new Map<string, { page: number; index: number }>();
  const meta = new Set<number>();
  const add = (page: number, index: number) => sections.set(`${page}:${index}`, { page, index });
  const ofType = (page: number, type: string) =>
    pages[page]!.sections.flatMap((s, i) => (s.type === type ? [i] : []));
  const withItem = (title: string, page?: number) =>
    pages.flatMap((p, n) =>
      page !== undefined && n !== page
        ? []
        : p.sections.flatMap((s, i) =>
            'items' in s && s.items.some((it) => it.title === title) ? [{ page: n, index: i }] : [],
          ),
    );
  // Longest slugs first, so that "products-2" is not read as "products"
  const slugs = pages
    .map((p, n) => ({ slug: p.slug, n }))
    .concat({ slug: 'home', n: 0 })
    .sort((a, b) => b.slug.length - a.slug.length);
  /** "home / faq…": the page and the section type at the start of the text. */
  const where = (text: string) => {
    const hit = slugs.find((s) => text.startsWith(`${s.slug} / `));
    if (!hit) return null;
    const rest = text.slice(hit.slug.length + 3);
    const type = /^[a-z_]+/.exec(rest)?.[0];
    return type ? { page: hit.n, type, rest: rest.slice(type.length) } : null;
  };

  for (const problem of problems) {
    if (WHOLE_SITE.test(problem)) return null;
    const described = /^site depth: describe "(.+)" in /.exec(problem);
    if (described) {
      const found = withItem(described[1]!);
      if (!found.length) return null;
      found.forEach((f) => add(f.page, f.index));
      continue;
    }
    const kinds: Record<string, string> = {
      'site depth: give the questions section': 'faq',
      'site depth: add an about section': 'about',
    };
    const kind = Object.entries(kinds).find(([start]) => problem.startsWith(start))?.[1];
    if (kind) {
      const found = pages.flatMap((_, n) => ofType(n, kind).map((index) => ({ page: n, index })));
      if (!found.length) return null;
      found.forEach((f) => add(f.page, f.index));
      continue;
    }
    if (problem.startsWith('site')) return null;
    let at = where(problem);
    if (!at) return null;
    // "a / x and b / y repeat …": the later of the two is written again
    if (at.rest.startsWith(' and ')) {
      at = where(at.rest.slice(5));
      if (!at) return null;
    } else if (!at.rest.startsWith(':')) return null;
    if (at.type === 'seo' || at.type === 'nav') {
      meta.add(at.page);
      continue;
    }
    const quoted = /^: "(.*?)"[: ]/.exec(at.rest)?.[1];
    const items = quoted
      ? withItem(quoted, at.page).filter((f) => pages[f.page]!.sections[f.index]!.type === at.type)
      : [];
    const found = items.length ? items.map((f) => f.index) : ofType(at.page, at.type);
    if (!found.length) return null;
    found.forEach((index) => add(at.page, index));
  }
  const list = [...sections.values()].sort((a, b) => a.page - b.page || a.index - b.index);
  const total = pages.reduce((n, p) => n + p.sections.length, 0);
  // Rewriting most of the website section by section saves little; write it whole.
  if (!list.length && !meta.size) return null;
  if (list.length * 2 > total) return null;
  return { sections: list, meta: [...meta].sort((a, b) => a - b) };
}

/** The pages the repair answer is about, in order. */
export const targetPages = (t: RepairTargets) =>
  [...new Set([...t.sections.map((s) => s.page), ...t.meta])].sort((a, b) => a - b);

/**
 * Puts the rewritten sections in place of the old ones. Null when the answer does not fit them (a
 * missing page, another number of sections, a section of another type): then the whole website is
 * written again instead.
 */
export function mergeRepair(
  draft: WebsiteDraft,
  answer: WebsiteDraft,
  targets: RepairTargets,
): WebsiteDraft | null {
  const next = structuredClone(draft);
  const pages = targetPages(targets);
  for (const page of pages) {
    const old = draft.pages[page]!;
    const want = targets.sections.filter((s) => s.page === page).map((s) => s.index);
    const got =
      answer.pages.find((p) => p.slug === old.slug) ??
      (page === 0 ? answer.pages.find((p) => p.slug === 'home') : undefined) ??
      (pages.length === 1 && answer.pages.length === 1 ? answer.pages[0] : undefined);
    if (!got) return null;
    // Only the rewritten sections, as asked; or the whole page, when the answer gave all of it
    const replacement =
      got.sections.length === want.length
        ? got.sections
        : got.sections.length === old.sections.length
          ? want.map((i) => got.sections[i]!)
          : null;
    if (!replacement || replacement.some((s, k) => s.type !== old.sections[want[k]!]!.type)) return null;
    want.forEach((i, k) => (next.pages[page]!.sections[i] = replacement[k]!));
    if (targets.meta.includes(page)) {
      const target = next.pages[page]!;
      target.nav_label = got.nav_label;
      target.seo_title = got.seo_title;
      target.seo_description = got.seo_description;
    }
  }
  return next;
}
