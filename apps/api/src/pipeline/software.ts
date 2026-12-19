import type { OwnerExtraction, SoftwareInfo } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { sectionText } from './corrections.ts';
import { wantsDemo } from './demo.ts';
import { readSoftwareNeed } from './extraction.ts';
import { squash } from './management-need.ts';

/**
 * Whether the owner needs software, read again from what is known to be said now. Null: as it was.
 *
 * - A request in the text always counts, also when the business was read before it stood there.
 * - What a person chose stays. Only words newly written into the text that ask for software come after
 *   the choice "website only" (`before`: the text until then).
 * - A need the AI read goes only when its words are gone from a text that was read again.
 */
export function softwareNow(
  info: SoftwareInfo | null,
  extraction: OwnerExtraction | null,
  text: string,
  before?: string,
): SoftwareInfo | null {
  const read = readSoftwareNeed(extraction?.business ?? { software: null, software_needs: [] }, text);
  const within = (where: string, quote: string) => ` ${squash(where)} `.includes(squash(quote));
  const sure = (i: SoftwareInfo) => i.evidence.filter((e) => e.confidence !== 'low' && squash(e.quote));
  if (info?.source === 'admin') {
    if (wantsDemo(info) || before === undefined || !wantsDemo(read)) return null;
    if (!sure(read).some((e) => !within(before, e.quote))) return null;
  } else if (wantsDemo(read)) {
    if (info && wantsDemo(info) && (!extraction || before === undefined)) return null;
  } else {
    if (!extraction || !info || !wantsDemo(info)) return null;
    if (sure(info).some((e) => within(text, e.quote))) return null;
  }
  return { ...read, requirements: wantsDemo(read) ? (info?.requirements ?? null) : null };
}

/** The same for a stored business, from its corrected text and the last reading of it. */
export async function softwareOf(
  tx: Tx,
  b: typeof t.businesses.$inferSelect,
): Promise<{ software: SoftwareInfo | null; changed: boolean }> {
  const same = { software: b.software, changed: false };
  if (b.software?.source === 'admin' || wantsDemo(b.software)) return same;
  const [row] = await tx
    .select({ s: t.ownerSections, said: t.transcripts.reviewedText, status: t.transcripts.status })
    .from(t.businessOwners)
    .innerJoin(t.ownerSections, eq(t.ownerSections.id, t.businessOwners.ownerSectionId))
    .innerJoin(t.transcripts, eq(t.transcripts.id, t.ownerSections.transcriptId))
    .where(eq(t.businessOwners.id, b.businessOwnerId));
  if (row?.status !== 'SUBMITTED') return same;
  const now = softwareNow(b.software, row.s.extraction, sectionText(row.said, row.s));
  return now ? { software: now, changed: true } : same;
}

/** Saves the need when the text says another one than was stored, and returns it. */
export async function refreshSoftware(tx: Tx, businessId: string): Promise<SoftwareInfo | null> {
  const [b] = await tx.select().from(t.businesses).where(eq(t.businesses.id, businessId)).for('update');
  if (!b) return null;
  const { software, changed } = await softwareOf(tx, b);
  if (changed) await tx.update(t.businesses).set({ software }).where(eq(t.businesses.id, businessId));
  return software;
}
