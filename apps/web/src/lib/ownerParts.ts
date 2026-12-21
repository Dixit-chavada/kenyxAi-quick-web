import { findMarkers, suggestSections, type OwnerSection } from '@kenyx/shared';

// One transcript shown as plain text per owner. The words said between two owners ("Next Business
// Owner") and the section boundaries are kept behind the text boxes, so correcting the text can never
// join two owners by accident.

export interface OwnerPart {
  section: OwnerSection;
  /** What the text box shows */
  body: string;
  /** What it showed at first */
  was: string;
  /** The words between this owner and the next one, kept but not shown */
  tail: string;
}
export interface OwnerText {
  text: string;
  sections: OwnerSection[];
}

const WHOLE: OwnerSection = {
  start: 0,
  end: 0,
  kind: 'owner',
  confirmed: false,
  source: 'automatic',
  confidence: 0,
  warnings: [],
};
/** Read as a new owner again wherever the server splits the text by itself */
const NEXT_OWNER = '\nNext Business Owner.\n';

/** Where the hand-over to the next owner begins at the end of `region`. */
function tailAt(region: string): number {
  const last = findMarkers(region).at(-1);
  const at = last && /^[\s\p{P}]*$/u.test(region.slice(last.end)) ? last.start : region.length;
  return region.slice(0, at).trimEnd().length;
}

/** The text boxes of a transcript; one empty box when there is no text yet. */
export function partsOf({ text, sections }: OwnerText): OwnerPart[] {
  const sorted = [...(sections.length ? sections : suggestSections(text))].sort((a, b) => a.start - b.start);
  if (!sorted.length) return [{ section: WHOLE, body: text, was: text, tail: '' }];
  return sorted.map((section, i) => {
    const next = sorted[i + 1];
    // Anything between two sections stays with the one before it, so that no character is lost.
    const region = text.slice(i ? section.start : 0, next?.start ?? text.length);
    const cut = next ? tailAt(region) : region.length;
    const body = region.slice(0, cut);
    return { section, body, was: body, tail: region.slice(cut) };
  });
}

/** Owners whose text was cleared are left out, and so are the words after the last one that is left. */
function filled(parts: OwnerPart[]): OwnerPart[] {
  const kept = parts.filter((p) => p.body.trim());
  const last = kept.at(-1);
  return last && last !== parts.at(-1) ? [...kept.slice(0, -1), { ...last, tail: '' }] : kept;
}

/** The boxes as one transcript again, every owner still in a section of their own. */
export function joinParts(parts: OwnerPart[]): OwnerText {
  let text = '';
  const sections: OwnerSection[] = [];
  for (const { section, body, was, tail } of filled(parts)) {
    const start = text.length;
    text += body + tail;
    // Corrected text is read again: its notes may no longer be true, and a hand-over typed into it counts.
    const found = body !== was && section.source === 'automatic' ? suggestSections(body) : [];
    const own =
      found.length && section.kind === 'owner'
        ? found.map((x) => ({ ...x, start: start + x.start, end: start + x.end }))
        : [{ ...section, start }];
    own.at(-1)!.end = text.length;
    sections.push(...own);
  }
  return { text, sections };
}

/**
 * Before more is recorded: the server then splits the whole text by its words alone, so every
 * boundary that has no such words (one set by hand) gets them.
 */
export function markParts(parts: OwnerPart[]): OwnerPart[] {
  const kept = filled(parts);
  return kept.map((p, i) =>
    i === kept.length - 1 || findMarkers(p.tail).length ? p : { ...p, tail: NEXT_OWNER },
  );
}

/** Whether there is anything to make a website from. */
export const hasWords = (parts: OwnerPart[]) =>
  parts.some((p) => p.section.kind === 'owner' && /[\p{L}\p{N}]/u.test(p.body));
