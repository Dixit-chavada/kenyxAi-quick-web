import type { JobStage, SessionStatus, WebsiteStatus } from '@kenyx/shared';

/** `wait` always means that a person has to decide something. */
export type Tone = 'plain' | 'busy' | 'ok' | 'bad' | 'wait';

const SESSION: Record<SessionStatus, readonly [string, Tone]> = {
  IDLE: ['Not started', 'plain'],
  RECORDING: ['Recording', 'busy'],
  FINALIZING_AUDIO: ['Saving audio', 'busy'],
  TRANSCRIPTION_FINALIZATION: ['Transcribing', 'busy'],
  REVIEW_READY: ['Review transcript', 'wait'],
  SUBMITTED: ['Submitted', 'busy'],
  PROCESSING: ['Creating websites', 'busy'],
  COMPLETED: ['Websites ready', 'ok'],
  PARTIALLY_COMPLETED: ['Partly ready', 'wait'],
  RECORDING_FAILED: ['Recording failed', 'bad'],
  AUDIO_UPLOAD_FAILED: ['Audio not saved', 'bad'],
  TRANSCRIPTION_FAILED: ['Transcription failed', 'bad'],
  PROCESSING_FAILED: ['Processing failed', 'bad'],
  CANCELLED: ['Cancelled', 'plain'],
};
const WEBSITE: Record<WebsiteStatus, readonly [string, Tone]> = {
  GENERATING: ['Being created', 'busy'],
  AWAITING_REVIEW: ['Awaiting review', 'wait'],
  CHANGES_REQUESTED: ['Changes requested', 'wait'],
  APPROVED: ['Approved', 'ok'],
  PUBLISHED: ['Published', 'ok'],
  UNPUBLISHED: ['Unpublished', 'plain'],
};
export const STAGES: Record<JobStage, string> = {
  VALIDATING_SUBMISSION: 'Checking the submission',
  SEGMENTING_TRANSCRIPT: 'Separating the owners',
  EXTRACTING_OWNER_DATA: 'Reading owner details',
  VALIDATING_OWNER_DATA: 'Checking details against the transcript',
  SAVING_BUSINESSES: 'Saving businesses',
  RESEARCHING_BUSINESSES: 'Looking up public information',
  GENERATING_WEBSITE_PROMPTS: 'Planning the website',
  PLANNING_IMAGES: 'Planning images',
  GENERATING_IMAGES: 'Creating images',
  GENERATING_WEBSITE_CONTENT: 'Writing the website',
  VALIDATING_WEBSITE: 'Checking every statement',
  CREATING_PREVIEWS: 'Preparing the preview',
  AWAITING_REVIEW: 'Ready for review',
  FINISHING_TRANSCRIPT: 'Writing down the last words',
  CONVERTING_SCRIPT: 'Writing it in English letters',
};

export const sessionLabel = (s: SessionStatus) => ({
  text: SESSION[s][0],
  tone: SESSION[s][1],
});
export const websiteLabel = (s: WebsiteStatus) => ({
  text: WEBSITE[s][0],
  tone: WEBSITE[s][1],
});

export const FIELDS: Record<string, string> = {
  owner_name: 'Owner name',
  contact_number: 'Contact number',
  business_name: 'Business name',
  description: 'What the business does',
  industry: 'Industry',
  business_history: 'History',
  products_services: 'Products and services',
  target_customers: 'Customers',
  locations: 'Locations',
  service_areas: 'Service areas',
  differentiators: 'What makes it different',
  process_details: 'How they work',
  website_preferences: 'Wishes for the website',
  social_links: 'Social links',
};
export const fieldLabel = (f: string) => FIELDS[f] ?? f;

export const duration = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
