import type { ReviewFlag } from '@kenyx/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { isMachineTyped, missingDigits } from '../providers/latin.ts';
import { display } from '../providers/typed.ts';

// What speech recognition may have got wrong in one owner's part of the transcript, carried to the
// business details, so that a reviewer sees it before approving a website. The notes of the
// transcript review are not enough: without the review step nobody reads them.

/** Codes of the flags made here. Like every flag, they block approval until a person confirms. */
export const HEARD_NUMBER = 'CHECK_HEARD_NUMBER';
export const HEARD_TEXT = 'CHECK_HEARD_TEXT';

const squash = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').trim();
const excerpt = (s: string) => (s.length > 90 ? `${s.slice(0, 87).trimEnd()}…` : s);

/**
 * Flags for the passages of this owner's section whose numbers differ from what recognition heard,
 * or that are still in Gujarati or Hindi script although they should be in English letters.
 */
export async function heardConcerns(
  tx: Tx,
  meetingSessionId: string,
  sectionText: string,
  options: { hasContact: boolean; latinScript: boolean; writer: boolean },
): Promise<ReviewFlag[]> {
  const rows = await tx
    .select({ text: t.transcriptSegments.text, textLatin: t.transcriptSegments.textLatin })
    .from(t.transcriptSegments)
    .innerJoin(t.transcripts, eq(t.transcripts.id, t.transcriptSegments.transcriptId))
    .where(and(eq(t.transcripts.meetingSessionId, meetingSessionId), ne(t.transcriptSegments.text, '')));
  const section = squash(sectionText);
  const flags: ReviewFlag[] = [];
  const seen = new Set<string>();
  for (const { text, textLatin } of rows) {
    const shown = (textLatin ?? display(options.latinScript, text)).trim();
    // Found by its first words: numbers further on may have been joined with the next passage.
    const lead = squash(shown).split(' ').slice(0, 4).join(' ');
    if (!lead || !section.includes(lead) || seen.has(shown)) continue;
    seen.add(shown);
    if (textLatin !== null && missingDigits(text, textLatin).length) {
      flags.push({
        code: HEARD_NUMBER,
        ...(options.hasContact && { field: 'contact_number' }),
        message: `Speech recognition may have misheard a number in “${excerpt(shown)}”. Check the ${
          options.hasContact ? 'contact number' : 'numbers'
        } against the recording, then confirm.`,
      });
    }
    if (options.writer && options.latinScript && isMachineTyped(text, textLatin)) {
      flags.push({
        code: HEARD_TEXT,
        message: `A passage could not be written carefully in English letters and was used as typed by machine: “${excerpt(shown)}”. Check it, then confirm.`,
      });
    }
  }
  return flags;
}
