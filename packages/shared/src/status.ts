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
