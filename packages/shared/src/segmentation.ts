export interface OwnerSection {
  start: number;
  end: number;
  kind: 'owner' | 'unassigned';
  confirmed: boolean;
  source: 'automatic' | 'operator';
  confidence: number;
  warnings: string[];
}

export interface MarkerMatch {
  start: number;
  end: number;
  isBoundary: boolean;
  reason: string;
}

// The phrase as STT engines write it: Latin, Gujarati and Devanagari, with any punctuation.
const SEP = String.raw`[\s,.\-–—_]*`;
const MARKER = new RegExp(
  [
    String.raw`\bnext${SEP}business${SEP}owners?\b`,
    `(?:નેક્સ્ટ|નેકસ્ટ)${SEP}(?:બિઝનેસ|બિઝનેશ|બીઝનેસ)${SEP}(?:ઓનર્સ|ઓનર|ઑનર)`,
    `(?:नेक्स्ट|नेक्सट)${SEP}(?:बिजनेस|बिज़नेस|बिजनस|बिज़नस)${SEP}(?:ओनर|ऑनर)`,
  ].join('|'),
  'giu',
);

const SPEAKER_LABEL = /^\s*(?:\[[^\]]{1,40}\]|[\p{L}\p{M}\p{N}_ ]{1,30}:)\s*/u;
const WORDS = /[\p{L}\p{M}\p{N}]+/gu;
// The first interview question, which is what normally follows a real hand-over.
const NAME_QUESTION =
  /^(?:[\s,.!?।:;-]|team member|ઓકે|okay|ok|હવે|now|अब)*(?:what(?:'s| is) your|your (?:full )?name|may i (?:know|have)|please tell|તમારું|તમારુ|તમારો|આપનું|आपका|तुम्हारा|tamaru|aapka|apka)/iu;

const wordCount = (s: string) => s.match(WORDS)?.length ?? 0;

/**
 * Finds every mention of the marker and judges whether it is a hand-over or an
 * ordinary mention ("the next business owner arrives tomorrow").
 */
export function findMarkers(text: string): MarkerMatch[] {
  const out: MarkerMatch[] = [];
  for (const m of text.matchAll(MARKER)) {
    const start = m.index;
    const end = start + m[0].length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const sentenceStart = Math.max(...['.', '!', '?', '।', '\n'].map((c) => before.lastIndexOf(c))) + 1;
    const lead = before.slice(sentenceStart).replace(SPEAKER_LABEL, '');
    const tailEnd = after.search(/[.!?।\n]/);
    const tail = tailEnd === -1 ? after : after.slice(0, tailEnd);

    if (wordCount(lead) <= 2 && wordCount(tail) <= 1) {
      out.push({ start, end, isBoundary: true, reason: 'Standalone marker' });
    } else if (NAME_QUESTION.test(after)) {
      // Unpunctuated STT output runs the previous answer into the marker, so the lead is not checked.
      out.push({ start, end, isBoundary: true, reason: 'Marker followed by the first interview question' });
    } else {
      out.push({ start, end, isBoundary: false, reason: 'Phrase appears inside a longer sentence' });
    }
  }
  return out;
}

/** Removes marker phrases so they are never read as something an owner said. */
export function stripMarkers(text: string): string {
  return text.replace(MARKER, ' ');
}

/** Suggests owner sections. Suggestions stay unconfirmed until the operator reviews them. */
export function suggestSections(text: string): OwnerSection[] {
  if (!text.trim()) return [];
  const markers = findMarkers(text);
  const cuts = [0];
  for (const m of markers) {
    if (!m.isBoundary) continue;
    const trailing = /^[\s,.!?।…"'”’-]*/u.exec(text.slice(m.end))?.[0].length ?? 0;
    cuts.push(m.end + trailing);
  }
  cuts.push(text.length);

  const sections: OwnerSection[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = cuts[i]!;
    const end = cuts[i + 1]!;
    const body = stripMarkers(text.slice(start, end));
    if (!wordCount(body)) {
      const prev = sections.at(-1);
      if (prev) prev.end = end;
      continue;
    }
    const warnings: string[] = [];
    if (wordCount(body) < 8) warnings.push('SHORT_SECTION');
    if (markers.some((m) => !m.isBoundary && m.start >= start && m.end <= end)) {
      warnings.push('POSSIBLE_BOUNDARY');
    }
    sections.push({
      start: sections.length === 0 ? 0 : start,
      end,
      kind: 'owner',
      confirmed: false,
      source: 'automatic',
      confidence: warnings.length ? 0.5 : 0.9,
      warnings,
    });
  }
  return sections;
}

/** Keeps section offsets attached to the same words when the operator edits the text. */
export function remapSections(oldText: string, newText: string, sections: OwnerSection[]): OwnerSection[] {
  if (oldText === newText) return sections;
  const max = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < max && oldText[prefix] === newText[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }
  const delta = newText.length - oldText.length;
  const editEnd = oldText.length - suffix;
  const map = (pos: number) => {
    if (pos === 0) return 0;
    if (pos === oldText.length) return newText.length;
    if (pos <= prefix) return pos;
    if (pos >= editEnd) return pos + delta;
    return Math.min(pos, newText.length - suffix);
  };
  return sections.map((s) => ({ ...s, start: map(s.start), end: map(s.end) })).filter((s) => s.end > s.start);
}

const byOperator = { source: 'operator', confirmed: true, confidence: 1, warnings: [] as string[] } as const;

/** Splits the section containing `offset` in two. */
export function splitSection(sections: OwnerSection[], offset: number): OwnerSection[] {
  return sections.flatMap((s) =>
    offset > s.start && offset < s.end
      ? [
          { ...s, ...byOperator, warnings: [], end: offset },
          { ...s, ...byOperator, warnings: [], start: offset },
        ]
      : [s],
  );
}

/** Joins a section into the one before it. */
export function mergeWithPrevious(sections: OwnerSection[], index: number): OwnerSection[] {
  const prev = sections[index - 1];
  const current = sections[index];
  if (!prev || !current) return sections;
  const merged: OwnerSection = { ...prev, ...byOperator, warnings: [], end: current.end };
  return [...sections.slice(0, index - 1), merged, ...sections.slice(index + 1)];
}

/**
 * Validates client-supplied sections against the text. Gaps holding real words come
 * back as `unassigned` sections so nothing is silently dropped.
 */
export function normalizeSections(
  text: string,
  sections: OwnerSection[],
): { sections: OwnerSection[]; error?: string } {
  const sorted = [...sections].sort((a, b) => a.start - b.start);
  const out: OwnerSection[] = [];
  let cursor = 0;
  const gap = (start: number, end: number) => {
    if (!wordCount(stripMarkers(text.slice(start, end)))) return;
    out.push({
      start,
      end,
      kind: 'unassigned',
      confirmed: false,
      source: 'automatic',
      confidence: 0,
      warnings: ['UNASSIGNED_TEXT'],
    });
  };
  for (const s of sorted) {
    const valid =
      Number.isInteger(s.start) &&
      Number.isInteger(s.end) &&
      s.start >= 0 &&
      s.end <= text.length &&
      s.end > s.start;
    if (!valid) return { sections: [], error: 'An owner section is outside the transcript.' };
    if (s.start < cursor) return { sections: [], error: 'Owner sections overlap.' };
    gap(cursor, s.start);
    out.push(s);
    cursor = s.end;
  }
  gap(cursor, text.length);
  if (!out.some((s) => s.kind === 'owner')) {
    return { sections: [], error: 'At least one owner section is required.' };
  }
  return { sections: out };
}
