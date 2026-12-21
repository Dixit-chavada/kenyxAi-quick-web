// Quick lead capture: only a business owner's name and mobile number, saved in seconds when every
// recorder is busy, so nobody who came to talk is lost. The number is read by recognizeMobile.

export const LEAD_STATUSES = ['new', 'contacted', 'interviewed'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
/** Said into the microphone and confirmed, or typed */
export const LEAD_SOURCES = ['voice', 'typed'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** `note`: one note as it is written; `noteTotal`: all that was added to a lead whose number came again */
export const LEAD_LIMITS = { name: 80, phone: 40, event: 80, note: 500, noteTotal: 2000 } as const;

/** Gujarati or Devanagari letters */
export const hasIndianScript = (s: string) => /[\u0900-\u097F\u0A80-\u0AFF]/u.test(s);

/** "ramesh PATEL" → "Ramesh Patel"; initials and mixed case ("R.K.", "McLeod", "RK") stay. */
function titleWord(word: string): string {
  return word
    .split(/([-'.])/)
    .map((part) => {
      if (!/^[A-Za-z]+$/.test(part)) return part;
      const lower = part === part.toLowerCase();
      const shouting = part === part.toUpperCase() && part.length > 3;
      return lower || shouting ? part[0]!.toUpperCase() + part.slice(1).toLowerCase() : part;
    })
    .join('');
}

/**
 * A person's name as it should be stored: letters, spaces, dots, hyphens and apostrophes only,
 * spaces collapsed, Latin words in Title Case. Names in Indian script are kept as written here; the
 * server writes them in English letters when it can.
 */
export function cleanName(input: string): string {
  const kept = input
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\s.'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s.'-]+|[\s'-]+$/g, '');
  return kept.split(' ').map(titleWord).join(' ').slice(0, LEAD_LIMITS.name).trim();
}

/** A note as it should be stored: its lines stay, control characters and the space around it go. */
export const cleanNote = (input: string) =>
  input
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .trim();

/**
 * The note of a lead whose number is saved again: the new one goes under the one before, unless it is
 * there already. What was there is never cut; the new one is, where there is no more room.
 */
export function addNote(before: string | null, note: string | null): string | null {
  if (!before || !note) return before || note;
  if (`\n${before}\n`.includes(`\n${note}\n`)) return before;
  return `${before}\n${note}`
    .slice(0, Math.max(before.length, LEAD_LIMITS.noteTotal))
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd();
}

export interface LeadDto {
  id: string;
  name: string;
  /** E.164, null when the number could not be recognised */
  phone: string | null;
  phoneAsHeard: string;
  /**
   * Someone should check it: the number is incomplete, not a mobile number or one of two, or it was saved
   * by itself from a voice note without a clear name or said in parts
   */
  phoneCheck: boolean;
  event: string | null;
  /** Written by the person who saved it, or by the team; null when there is none */
  note: string | null;
  source: LeadSource;
  status: LeadStatus;
  /** Who saved it; null when that account was removed */
  createdBy: string | null;
  /** The interview started from this lead, while it exists */
  meetingId: string | null;
  /** The voice note it was said in, while its audio is kept (GET /api/leads/:id/audio) */
  audio: { durationSeconds: number | null } | null;
  /** What speech-to-text heard in the voice note, in English letters */
  heard: string | null;
  /** Saved through the Quick lead link, without signing in (createdBy is then null) */
  viaLink: boolean;
  createdAt: string;
}

export interface LeadSaveResult {
  lead: LeadDto;
  /** The number was saved before: nothing new was added */
  duplicate: boolean;
}

export interface LeadsSummaryDto {
  counts: Record<LeadStatus | 'all', number>;
  /** Saved since midnight (server time) */
  today: number;
  /** Event names used so far, newest first */
  events: string[];
}

/** What a voice note was heard as. The page shows it, then saves it with POST /api/leads */
export interface LeadVoiceResult {
  /** The saved voice note: send it with the lead so the audio stays with it */
  noteId: string;
  /** In English letters, Title Case; null when no name was heard */
  name: string | null;
  /** E.164, null when no complete mobile number was heard */
  phone: string | null;
  /** The digits heard when they are not a complete mobile number ("98765 4321"), else "" */
  number: string;
  /** Someone should look at the number: incomplete, not a mobile number, or more than one */
  check: boolean;
  /** What was heard, in English letters */
  heard: string;
  /** Two people may have been heard: two different numbers or names. Saved marked for a check. */
  several?: ('name' | 'number')[];
}

/** Why the page has no more use for a voice note it did not save; for the server's log only */
export const LEAD_DISCARD_REASONS = [
  /** No words could be recognised */
  'unclear',
  /** Words without a name or number, and the same for longer talk */
  'no-details',
  'talk',
  /** What was in it went into another note's lead */
  'joined',
  /** A name or a few digits, and the rest was never said */
  'half',
  /** Voice failed on it, and it is sent again as a new note */
  'failed',
  /** Listening was ended, or Discard pressed, before it was saved */
  'cancelled',
  'discarded',
] as const;
export type LeadDiscardReason = (typeof LEAD_DISCARD_REASONS)[number];

/** The organization's Quick lead link, for administrators: the quick page without signing in */
export interface QuickLeadLinkDto {
  /** `<APP_BASE_URL>/q/<token>` */
  url: string;
  createdAt: string;
}

/** What the page opened by the link may know: the organization's name, and whether voice works */
export interface QuickLinkInfoDto {
  organization: string;
  voice: boolean;
}

/**
 * A lead saved through the link, as the device that saved it sees it: only what was sent, tidied. Nothing
 * of other leads, also not that the number was known.
 */
export interface DeviceLeadDto {
  /** The same in every answer, to tell the rows apart; opens nothing */
  id: string;
  /** Opens this lead for this device, to show, change or delete it; changes with every answer */
  key: string;
  name: string;
  /** E.164, null when the number could not be recognised */
  phone: string | null;
  phoneAsHeard: string;
  phoneCheck: boolean;
}
