/** Meeting states stored by the backend. */
export const SESSION_STATUSES = [
  'IDLE',
  'RECORDING',
  'FINALIZING_AUDIO',
  'TRANSCRIPTION_FINALIZATION',
  'REVIEW_READY',
  'SUBMITTED',
  'PROCESSING',
  'COMPLETED',
  'PARTIALLY_COMPLETED',
  'RECORDING_FAILED',
  'AUDIO_UPLOAD_FAILED',
  'TRANSCRIPTION_FAILED',
  'PROCESSING_FAILED',
  /** Recording thrown away by the operator before anything was submitted; audio and text deleted */
  'CANCELLED',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** States that exist only in the browser, on top of the persisted ones. */
export const CLIENT_ONLY_STATUSES = [
  'REQUESTING_MICROPHONE_PERMISSION',
  'STOPPING',
  'SUBMITTING',
  'MICROPHONE_PERMISSION_DENIED',
  'MICROPHONE_UNAVAILABLE',
  'SUBMISSION_FAILED',
] as const;
export type ClientStatus = SessionStatus | (typeof CLIENT_ONLY_STATUSES)[number];

const TRANSITIONS: Record<ClientStatus, readonly ClientStatus[]> = {
  IDLE: ['REQUESTING_MICROPHONE_PERMISSION', 'RECORDING', 'CANCELLED'],
  REQUESTING_MICROPHONE_PERMISSION: [
    'RECORDING',
    'MICROPHONE_PERMISSION_DENIED',
    'MICROPHONE_UNAVAILABLE',
    'RECORDING_FAILED',
  ],
  RECORDING: ['STOPPING', 'FINALIZING_AUDIO', 'RECORDING_FAILED', 'AUDIO_UPLOAD_FAILED', 'CANCELLED'],
  STOPPING: ['FINALIZING_AUDIO', 'RECORDING_FAILED', 'AUDIO_UPLOAD_FAILED', 'CANCELLED'],
  FINALIZING_AUDIO: ['TRANSCRIPTION_FINALIZATION', 'AUDIO_UPLOAD_FAILED', 'CANCELLED'],
  TRANSCRIPTION_FINALIZATION: ['REVIEW_READY', 'TRANSCRIPTION_FAILED', 'CANCELLED'],
  REVIEW_READY: ['REQUESTING_MICROPHONE_PERMISSION', 'RECORDING', 'SUBMITTING', 'SUBMITTED', 'CANCELLED'],
  SUBMITTING: ['SUBMITTED', 'SUBMISSION_FAILED'],
  SUBMITTED: ['PROCESSING', 'PROCESSING_FAILED'],
  PROCESSING: ['COMPLETED', 'PARTIALLY_COMPLETED', 'PROCESSING_FAILED'],
  // REVIEW_READY from a finished state is the explicit "revise transcript" workflow.
  COMPLETED: ['REVIEW_READY'],
  PARTIALLY_COMPLETED: ['PROCESSING', 'REVIEW_READY'],
  PROCESSING_FAILED: ['PROCESSING', 'REVIEW_READY'],
  MICROPHONE_PERMISSION_DENIED: ['REQUESTING_MICROPHONE_PERMISSION'],
  MICROPHONE_UNAVAILABLE: ['REQUESTING_MICROPHONE_PERMISSION'],
  RECORDING_FAILED: ['REQUESTING_MICROPHONE_PERMISSION', 'RECORDING', 'FINALIZING_AUDIO', 'CANCELLED'],
  AUDIO_UPLOAD_FAILED: ['REQUESTING_MICROPHONE_PERMISSION', 'RECORDING', 'FINALIZING_AUDIO', 'CANCELLED'],
  TRANSCRIPTION_FAILED: [
    'REQUESTING_MICROPHONE_PERMISSION',
    'TRANSCRIPTION_FINALIZATION',
    'REVIEW_READY',
    'RECORDING',
    'CANCELLED',
  ],
  CANCELLED: [],
  SUBMISSION_FAILED: ['SUBMITTING'],
};

export function canTransition(from: ClientStatus, to: ClientStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * Finished meetings whose submitted transcript can be opened again as a new version. A failed or
 * partly failed meeting is exactly when the transcript most often needs correcting.
 */
export const REVISABLE_STATUSES: readonly SessionStatus[] = [
  'COMPLETED',
  'PARTIALLY_COMPLETED',
  'PROCESSING_FAILED',
];

/**
 * Why the submitted transcript cannot be revised right now, in plain words with what to do; null
 * when it can. `jobRunning`: a job of this meeting is still queued or running. The server refuses
 * with the same words, and the meeting pages use it to show the button only when it works.
 */
export function reviseBlocked(status: SessionStatus, jobRunning: boolean): string | null {
  const busy =
    'The websites of this meeting are still being made. Wait until they are finished, then revise the transcript.';
  if (status === 'SUBMITTED' || status === 'PROCESSING') return busy;
  if (status === 'REVIEW_READY') {
    return 'The transcript is already open for editing. Open the meeting to edit and submit it.';
  }
  if (!REVISABLE_STATUSES.includes(status)) return 'This meeting has no submitted transcript to revise.';
  return jobRunning ? busy : null;
}

/** All persisted states from which `to` can be entered; used for guarded SQL updates. */
export function sourcesFor(to: SessionStatus): SessionStatus[] {
  return SESSION_STATUSES.filter((from) => TRANSITIONS[from].includes(to));
}

export const JOB_STAGES = [
  'VALIDATING_SUBMISSION',
  'SEGMENTING_TRANSCRIPT',
  'EXTRACTING_OWNER_DATA',
  'VALIDATING_OWNER_DATA',
  'SAVING_BUSINESSES',
  'RESEARCHING_BUSINESSES',
  'GENERATING_WEBSITE_PROMPTS',
  'PLANNING_IMAGES',
  'GENERATING_IMAGES',
  'GENERATING_WEBSITE_CONTENT',
  'VALIDATING_WEBSITE',
  'CREATING_PREVIEWS',
  'AWAITING_REVIEW',
] as const;
/** Stages of a TRANSCRIPTION job after Stop. Kept apart, so the progress of MEETING jobs is unchanged. */
export const TRANSCRIPTION_STAGES = ['FINISHING_TRANSCRIPT', 'CONVERTING_SCRIPT'] as const;
export type JobStage = (typeof JOB_STAGES)[number] | (typeof TRANSCRIPTION_STAGES)[number];

export const JOB_STATUSES = ['QUEUED', 'RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_KINDS = ['TRANSCRIPTION', 'MEETING', 'WEBSITE', 'IMAGE', 'DEMO'] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const ITEM_STATUSES = [
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'COMPLETED_WITH_WARNINGS',
  'SKIPPED',
  'FAILED',
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const WEBSITE_STATUSES = [
  'GENERATING',
  'AWAITING_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'UNPUBLISHED',
] as const;
export type WebsiteStatus = (typeof WEBSITE_STATUSES)[number];

export const ROLES = ['ADMIN', 'REVIEWER', 'OPERATOR'] as const;
export type Role = (typeof ROLES)[number];

/** Honest progress: stages reached over total stages, nothing interpolated. */
export function stageProgress(stage: JobStage | null): number {
  if (!stage) return 0;
  const transcription = (TRANSCRIPTION_STAGES as readonly string[]).indexOf(stage);
  if (transcription >= 0) return Math.round(((transcription + 1) / (TRANSCRIPTION_STAGES.length + 1)) * 100);
  return Math.round(
    (JOB_STAGES.indexOf(stage as (typeof JOB_STAGES)[number]) / (JOB_STAGES.length - 1)) * 100,
  );
}

/**
 * Whether a meeting title is one the app made from the date ("Meeting, 16 Dec 2026, 3:11 pm",
 * "Meeting 2026-12-16 09:08", "Typed 2026-12-14 09:08") rather than one a person typed. Lists show
 * the business heard in place of such a title; a typed title is always shown as it is.
 */
export const isDateTitle = (title: string) =>
  /^(?:Meeting|Typed),?\s+\d[\d\s/.,:-]*(?:[A-Za-z]{3,9}[\s.,-]+\d[\d\s/.,:-]*)?(?:[ap]\.?\s?m\.?)?$/i.test(
    title.replace(/[\u202f\u00a0]/g, ' ').trim(),
  );
