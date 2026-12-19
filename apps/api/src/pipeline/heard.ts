import { digitsFromText, type ReviewFlag } from '@kenyx/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { isMachineTyped, missingDigits } from '../providers/latin.ts';
import { display } from '../providers/typed.ts';
import { current, HEARD_DIFFERENTLY, heardDifferently, NEARBY } from './fresh.ts';
import { writtenIn } from './unclear.ts';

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
 * or that are still in Gujarati or Hindi script although they should be in English letters. The owner's
 * contact number is also compared between the live text and the second transcription.
 */
export async function heardConcerns(
  tx: Tx,
  meetingSessionId: string,
  sectionText: string,
  options: {
    contact: string | null;
    /** The number was compared with the recording again, or a person confirmed it: no doubt is left */
    settled?: boolean;
    latinScript: boolean;
    writer: boolean;
  },
): Promise<ReviewFlag[]> {
  const rows = await tx
    .select({
      text: t.transcriptSegments.text,
      textLatin: t.transcriptSegments.textLatin,
      recordingId: t.transcriptSegments.recordingId,
      sequenceNumber: t.transcriptSegments.sequenceNumber,
      coveredFromMs: t.transcriptSegments.coveredFromMs,
      startMs: t.transcriptSegments.startMs,
      endMs: t.transcriptSegments.endMs,
      label: t.transcriptSegments.speakerLabel,
    })
    .from(t.transcriptSegments)
    .innerJoin(t.transcripts, eq(t.transcripts.id, t.transcriptSegments.transcriptId))
    .where(and(eq(t.transcripts.meetingSessionId, meetingSessionId), ne(t.transcriptSegments.text, '')));
  const section = squash(sectionText);
  const flags: ReviewFlag[] = [];
  const seen = new Set<string>();
  const digits = options.contact ? digitsFromText(options.contact).digits : '';
  if (options.contact && !options.settled && heardDifferently(digits, rows)) {
    flags.push({ code: HEARD_NUMBER, field: 'contact_number', message: HEARD_DIFFERENTLY });
  }
  for (const { text, textLatin } of current(rows).filter((x) => x.label !== NEARBY)) {
    const shown = (textLatin ?? display(options.latinScript, text)).trim();
    // Found by its first words: numbers further on may have been joined with the next passage.
    const lead = squash(shown).split(' ').slice(0, 4).join(' ');
    if (!lead || !section.includes(lead) || seen.has(shown)) continue;
    seen.add(shown);
    // Digits lost in the settled contact number are no concern any more; another number may be.
    const settled = options.settled && writtenIn(shown, digits) !== null;
    if (textLatin !== null && missingDigits(text, textLatin).length && !settled) {
      const contact = options.contact && !options.settled;
      flags.push({
        code: HEARD_NUMBER,
        ...(contact && { field: 'contact_number' }),
        message: `Speech recognition may have misheard a number in “${excerpt(shown)}”. Check the ${
          contact ? 'contact number' : 'numbers'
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
