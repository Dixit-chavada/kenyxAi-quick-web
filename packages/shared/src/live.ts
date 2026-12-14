import { findMarkers } from './segmentation.ts';

// The messages between the recorder and the API while live transcription runs.
//
// The browser sends binary frames: a little-endian uint32 with the position in the recording in
// milliseconds, then mono 16-bit little-endian PCM at LIVE_RATE. Its only text message is
// LIVE_STOP. The server answers with the JSON messages below.

export const LIVE_RATE = 24_000;
export const LIVE_BYTES_PER_MS = (LIVE_RATE / 1000) * 2;
export const LIVE_FRAME_MS = 100;
export const LIVE_HEADER_BYTES = 4;
export const LIVE_STOP = '{"type":"stop"}';

/** Why the server closed a live connection. The browser retries after any other code. */
export const LIVE_CLOSE = {
  signedOut: 4401,
  taken: 4409,
  recordingClosed: 4410,
  unavailable: 4503,
  refused: 1008,
} as const;

export interface LiveTurn {
  /** Identifies the turn within its recording. */
  turn: number;
  startMs: number;
  endMs: number;
  text: string;
}
export type LiveMessage =
  /** `session` changes when the server lost the unfinished turns of the previous connection. */
  | { type: 'ready'; session: string; resumeMs: number }
  /** All the text of an unfinished turn so far. It replaces the previous partial of that turn. */
  | ({ type: 'partial' } & LiveTurn)
  /** The finished text of a turn, already stored on the server. */
  | ({ type: 'final' } & LiveTurn)
  /** A turn that could not be finished. The saved recording covers it after Stop. */
  | { type: 'lost'; turn: number }
  /** Everything before `ms` is finished; the browser no longer needs that audio. */
  | { type: 'saved'; ms: number }
  | { type: 'status'; state: 'live' | 'reconnecting' }
  | { type: 'finished' };

const SENTENCE_END = /[.!?।…]["'”’)]*\s*$/u;

/**
 * What to put between two neighbouring turns. A turn ends at a pause, and people pause inside
 * sentences, so only a finished sentence, a long pause or the owner marker starts a new line.
 */
export function turnSeparator(
  prev: { text: string; endMs: number },
  next: { text: string; startMs: number },
): ' ' | '\n' {
  const marker = findMarkers(prev.text).length > 0 || findMarkers(next.text).length > 0;
  return marker || SENTENCE_END.test(prev.text) || next.startMs - prev.endMs > 800 ? '\n' : ' ';
}

/** The transcript of a recording from its pieces, in spoken order. */
export function joinTurns(turns: { startMs: number; endMs: number; text: string }[]): string {
  const spoken = turns.filter((x) => x.text.trim()).sort((a, b) => a.startMs - b.startMs);
  return spoken.map((x, i) => (i ? turnSeparator(spoken[i - 1]!, x) : '') + x.text.trim()).join('');
}
