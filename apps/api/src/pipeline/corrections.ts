import { findMarkers, stripMarkers, type OwnerSection } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';

// A submitted transcript is never rewritten (the database refuses it). Words that are put right later are
// kept beside it, on the part of their owner, and applied wherever the text is read.

type Part = Pick<typeof t.ownerSections.$inferSelect, 'startOffset' | 'endOffset' | 'corrections'>;

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every place of these words, but not inside a longer word */
export const replaceWords = (text: string, from: string, to: string) =>
  from.trim()
    ? text.replace(
        new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped(from)}(?![\\p{L}\\p{M}\\p{N}])`, 'gu'),
        () => to,
      )
    : text;

const apply = (text: string, corrections: t.Correction[]) =>
  corrections.reduce(
    (said, c) => (c.text === undefined ? replaceWords(said, c.from, c.to) : rewritten(said, c.text)),
    text,
  );

/** A part written anew. The words that hand over to the next owner stay behind it. */
function rewritten(said: string, text: string): string {
  const last = findMarkers(said).at(-1);
  const handsOver = !!last && !/[\p{L}\p{N}]/u.test(said.slice(last.end));
  return handsOver ? `${text}\n${said.slice(last.start)}` : /\s$/.test(said) ? `${text}\n` : text;
}

/** What one owner said, with the corrections */
export const sectionText = (transcript: string, s: Part): string =>
  stripMarkers(apply(transcript.slice(s.startOffset, s.endOffset), s.corrections)).trim();

/** The whole transcript with the corrections of every part, and its sections moved with them */
export function correctedTranscript(
  transcript: string,
  sections: OwnerSection[],
  parts: Part[],
): { text: string; sections: OwnerSection[] } {
  let text = transcript;
  let moved = sections;
  // From the end, so that the places of earlier parts stay right.
  for (const p of [...parts].sort((a, b) => b.startOffset - a.startOffset)) {
    if (!p.corrections.length) continue;
    const before = text.slice(p.startOffset, p.endOffset);
    const after = apply(before, p.corrections);
    const by = after.length - before.length;
    text = text.slice(0, p.startOffset) + after + text.slice(p.endOffset);
    const move = (at: number) => (at >= p.endOffset ? at + by : at);
    moved = moved.map((x) => ({ ...x, start: move(x.start), end: move(x.end) }));
  }
  return { text, sections: moved };
}

/** Keeps corrections of one owner's words. Whether they changed anything. */
export async function saveCorrections(tx: Tx, sectionId: string, added: t.Correction[]): Promise<boolean> {
  const s = t.ownerSections;
  const [row] = await tx
    .select({ part: s, text: t.transcripts.reviewedText, status: t.transcripts.status })
    .from(s)
    .innerJoin(t.transcripts, eq(t.transcripts.id, s.transcriptId))
    .where(eq(s.id, sectionId));
  if (!row || row.status !== 'SUBMITTED') return false; // removed by retention
  const corrections = [...row.part.corrections, ...added];
  if (sectionText(row.text, { ...row.part, corrections }) === sectionText(row.text, row.part)) return false;
  await tx.update(s).set({ corrections }).where(eq(s.id, sectionId));
  return true;
}
