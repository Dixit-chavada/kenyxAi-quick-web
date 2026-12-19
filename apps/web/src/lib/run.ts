import {
  JOB_STAGES,
  type JobDto,
  type JobItemDto,
  type JobStage,
  type ResultCard,
  type SessionDto,
  type SessionStatus,
} from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import type { Dictionary } from '../i18n/index.ts';
import { api } from './api.ts';
import { sessionLabel, type Tone } from './labels.ts';

// ---------- For the team: the exact steps, shown in the admin panel only ----------

export const STEPS = ['Listen', 'Transcribe', 'Separate owners', 'Extract', 'Write', 'Check', 'Review'];
const [LISTEN, TRANSCRIBE, SEPARATE, EXTRACT, WRITE, CHECK, REVIEW] = [0, 1, 2, 3, 4, 5, 6] as const;

/** The step a stage of the server's job belongs to. */
export function stepOf(stage: JobStage | null): number {
  if (stage === 'FINISHING_TRANSCRIPT' || stage === 'CONVERTING_SCRIPT') return TRANSCRIBE;
  const at = stage ? JOB_STAGES.indexOf(stage) : 0;
  if (at < JOB_STAGES.indexOf('EXTRACTING_OWNER_DATA')) return SEPARATE;
  if (at < JOB_STAGES.indexOf('GENERATING_WEBSITE_PROMPTS')) return EXTRACT;
  if (at < JOB_STAGES.indexOf('VALIDATING_WEBSITE')) return WRITE;
  return stage === 'VALIDATING_WEBSITE' ? CHECK : REVIEW;
}

/** The step a meeting has reached, and how that step stands. */
export function runOf(status: SessionStatus, stage: JobStage | null): { step: number; tone: Tone } {
  const tone = sessionLabel(status).tone;
  switch (status) {
    case 'IDLE':
    case 'RECORDING':
    case 'FINALIZING_AUDIO':
    case 'RECORDING_FAILED':
    case 'AUDIO_UPLOAD_FAILED':
    case 'CANCELLED':
      return { step: LISTEN, tone };
    case 'TRANSCRIPTION_FINALIZATION':
    case 'TRANSCRIPTION_FAILED':
      return { step: TRANSCRIBE, tone };
    case 'REVIEW_READY':
      return { step: SEPARATE, tone };
    case 'SUBMITTED':
    case 'PROCESSING':
    case 'PROCESSING_FAILED':
      return { step: stepOf(stage), tone };
    case 'PARTIALLY_COMPLETED':
    case 'COMPLETED':
      return { step: REVIEW, tone };
  }
}

// ---------- For everyone in the room: plain words, no internals, calm when something failed ----------

export interface Now {
  tone: Tone;
  text: string;
  detail?: string;
}

export const hasSite = (c: ResultCard) => !!c.website && c.website.version > 0;

/** Where a meeting stands, in the language of `t`. Only states reported by the server or the recorder are shown. */
export function nowOf(
  status: SessionStatus,
  {
    audio,
    job,
    cards = [],
    typed = false,
  }: {
    audio: boolean;
    job?: JobDto;
    cards?: ResultCard[];
    /** From typed text, not a recording */ typed?: boolean;
  },
  { now: t }: Dictionary,
): Now {
  const ready = cards.filter(hasSite).length;
  switch (status) {
    case 'IDLE':
      return { tone: 'wait', text: t.ready };
    case 'CANCELLED':
      return { tone: 'plain', text: t.discarded };
    case 'RECORDING':
      return { tone: 'busy', text: t.listening, detail: t.listeningMore };
    case 'FINALIZING_AUDIO':
      return { tone: 'busy', text: t.saving };
    case 'RECORDING_FAILED':
      return {
        tone: 'wait',
        text: t.stopped,
        detail: t.stoppedMore,
      };
    case 'AUDIO_UPLOAD_FAILED':
      return { tone: 'wait', text: t.notSaved };
    case 'TRANSCRIPTION_FINALIZATION':
      return {
        tone: 'busy',
        text: t.writing,
        detail: t.writingMore,
      };
    case 'TRANSCRIPTION_FAILED':
      return audio
        ? { tone: 'wait', text: t.safe, detail: t.textNotReadyMore }
        : {
            tone: 'wait',
            text: t.textNotReady,
            detail: t.audioGone,
          };
    case 'REVIEW_READY':
      return {
        tone: 'wait',
        text: t.review,
        detail: t.reviewMore,
      };
    case 'SUBMITTED':
    case 'PROCESSING': {
      const owners = job?.items.filter((i) => i.status !== 'SKIPPED').length;
      const count = owners ? `${t.readyOf(ready, owners)} ` : '';
      return {
        tone: 'busy',
        text: t.creating,
        detail: `${count}${t.comeBack}`,
      };
    }
    case 'PROCESSING_FAILED':
      return { tone: 'wait', text: t.notReady, detail: t.savedMore };
    case 'PARTIALLY_COMPLETED':
      return {
        tone: 'wait',
        text: ready ? t.some : t.notReady,
        detail: t.someMore,
      };
    case 'COMPLETED': {
      // Every owner was passed over: nothing in the recording described a business.
      if (!ready && job?.items.length && job.items.every((i) => i.status === 'SKIPPED')) {
        return {
          tone: 'wait',
          text: typed ? t.nothingTyped : t.nothing,
          detail: typed ? t.nothingTypedMore : t.nothingMore,
        };
      }
      // A website is being made after details were added on this screen.
      if (cards.some((c) => c.generating && !hasSite(c))) {
        return { tone: 'busy', text: t.making, detail: t.comeBack };
      }
      // What was not heard clearly is asked below; the website is made once it is checked.
      if (!ready && cards.some((c) => c.held)) {
        return {
          tone: 'wait',
          text: t.unclear,
          detail: t.unclearMore,
        };
      }
      if (!ready && cards.some((c) => c.canMake)) {
        return { tone: 'wait', text: t.notMade, detail: t.notMadeMore };
      }
      // A few details nobody said are asked below; the website is made once they are added.
      if (!ready && cards.some((c) => c.missing?.length)) {
        return { tone: 'wait', text: t.details, detail: t.detailsMore };
      }
      if (cards.length && !ready) return { tone: 'wait', text: t.none };
      // The business owner sees the websites only; reviewing them is the team's work in the admin panel.
      return { tone: 'ok', text: t.done, detail: t.doneMore };
    }
  }
}

/** States in which the server works on its own, so the page has to ask for news. */
/**
 * How soon a page asks the server again: every two seconds while it works, and after a failed request
 * with pauses growing from one to fifteen seconds, so the page recovers by itself once the server answers.
 */
export function askAgain(q: { state: { error: unknown; dataUpdatedAt: number } }, busy: boolean) {
  if (!q.state.error) return busy ? 2000 : false;
  const since = Date.now() - (q.state.dataUpdatedAt || Date.now());
  return Math.min(15_000, Math.max(1000, since / 4));
}

export const WORKING: readonly SessionStatus[] = ['TRANSCRIPTION_FINALIZATION', 'SUBMITTED', 'PROCESSING'];

export const useMeetings = (search = '') =>
  useQuery({
    queryKey: ['meetings', search],
    queryFn: () => api.meetings(search),
    placeholderData: (prev) => prev,
    refetchInterval: (q) => (q.state.data?.some((m) => WORKING.includes(m.status)) ? 4000 : false),
  });

// ---------- The outcome of a submitted meeting ----------

const SUBMITTED = ['SUBMITTED', 'PROCESSING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'PROCESSING_FAILED'];

/** The job of a submitted meeting and what it has produced so far. */
export function useOutcome(s: SessionDto) {
  const submitted = SUBMITTED.includes(s.status);
  const running = s.status === 'SUBMITTED' || s.status === 'PROCESSING';
  const refetchInterval = running ? 2000 : false;
  const job = useQuery({
    queryKey: ['job', s.latestJobId],
    queryFn: () => api.job(s.latestJobId!),
    enabled: submitted && !!s.latestJobId,
    refetchInterval,
  });
  const results = useQuery({
    queryKey: ['results', s.id],
    queryFn: () => api.results(s.id),
    enabled: submitted,
    refetchInterval,
  });
  return { job, results, running };
}

export interface Task {
  key: string;
  number: number;
  item?: JobItemDto;
  card?: ResultCard;
}

/** One task per owner: the server's work on it, joined with the business it became. */
export function tasksOf(items: JobItemDto[], cards: ResultCard[], running: boolean): Task[] {
  const tasks: Task[] = items
    .map((item) => ({
      key: item.id,
      number: item.sequence,
      item,
      card: cards.find((c) => c.businessId === item.businessId),
    }))
    // A finished item without a card belongs to a business that was deleted later.
    .filter((t) => t.card || running || t.item.status === 'FAILED' || t.item.status === 'SKIPPED');
  for (const card of cards) {
    if (!tasks.some((t) => t.card === card))
      tasks.push({ key: card.businessId, number: card.sequence, card });
  }
  return tasks;
}

export const ownerName = ({ item, card, number }: Task, { results: t }: Dictionary) =>
  card ? (card.businessName ?? t.noName) : (item?.businessName ?? item?.ownerName ?? t.owner(number));
