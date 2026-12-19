import type { SoftwareInfo } from './demo.ts';
import type {
  BusinessStage,
  NameSuggestion,
  BusinessData,
  MissingDetail,
  ReviewFlag,
  UnclearPart,
} from './extraction.ts';
import type { OwnerSection } from './segmentation.ts';
import type {
  ItemStatus,
  JobKind,
  JobStage,
  JobStatus,
  Role,
  SessionStatus,
  WebsiteStatus,
} from './status.ts';

// Shapes returned by the API. Prompts, credentials and raw provider errors never appear here.

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  organization: string;
}
export interface FeatureStatus {
  configured: boolean;
  provider: string | null;
  message: string | null;
}
export interface FeaturesDto {
  stt: FeatureStatus;
  /** Text while people speak. Without it, `stt` transcribes short clips and the saved recording. */
  live?: FeatureStatus;
  text: FeatureStatus;
  image: FeatureStatus;
  research: FeatureStatus;
  signupOpen: boolean;
  limits: {
    maxDurationSeconds: number;
    maxSizeMb: number;
    recordingRetentionDays: number;
    transcriptRetentionDays: number;
  };
}
/**
 * A business heard in a meeting with its owner, as a list shows it. Only people who can see the
 * meeting get it (operators their own meetings); it is never part of a public or owner-facing page.
 */
export interface MeetingBusiness {
  /** Null when no name was heard or suggested yet; the owner is still listed */
  name: string | null;
  /** Where it is, short: "Metoda GIDC, Rajkot"; null when no place was heard */
  area: string | null;
  /** Made from the facts or suggested by the AI; nobody has confirmed it yet */
  provisional: boolean;
  /** The owner's name as heard or corrected. Optional until the server fills it. */
  owner?: string | null;
  /** The mobile number to show: the checked number ("+91 98250 12345"), or else as it was heard */
  mobile?: string | null;
  /** The number was heard incompletely or may be misheard: someone should check it */
  mobileUnsure?: boolean;
  /** The website waits until a person has checked what was not heard clearly */
  held?: boolean;
}
/** Why a meeting failed or partly failed, in plain words, and what the team can do. */
export interface MeetingFailure {
  reason: string;
  action: string | null;
}
export interface SessionSummary {
  id: string;
  title: string;
  status: SessionStatus;
  createdAt: string;
  createdBy: string;
  ownerCount: number;
  /** The businesses heard, in the order the owners spoke. Optional until the server fills it. */
  businesses?: MeetingBusiness[];
  /** Set when the meeting failed or partly failed. Optional until the server fills it. */
  failure?: MeetingFailure | null;
  /**
   * The recordings whose audio is still stored, in the order they were made, to listen to from the
   * list (GET /api/recordings/:id/audio). Empty for typed meetings and once the audio was removed.
   * Optional until the server fills it.
   */
  audio?: { id: string; durationSeconds: number | null }[];
}
/**
 * GET /api/meeting-sessions/summary: what the admin pages count and list in their tabs, over every
 * meeting the person can see (operators their own).
 */
export interface MeetingsSummaryDto {
  /** Meetings per state; states without meetings are left out */
  counts: Partial<Record<SessionStatus, number>>;
  /** Businesses whose name nobody has confirmed yet, newest first */
  names: ({
    businessId: string;
    sessionId: string;
    businessName: string | null;
    ownerName: string | null;
  } & SummaryFacts)[];
  /** Websites waiting for a decision, newest first */
  websites: ({
    websiteId: string;
    businessId: string;
    /** The meeting the business was heard in. Optional until the server fills it. */
    sessionId?: string;
    status: WebsiteStatus;
    businessName: string | null;
    ownerName: string | null;
  } & SummaryFacts)[];
}
/** What an Overview row shows beside the business name. Optional until the server fills it. */
export interface SummaryFacts {
  /** The owner's mobile number as written for people */
  mobile?: string | null;
  area?: string | null;
  meetingTitle?: string;
  meetingAt?: string;
  /** Points to check on the business page; 0 when none */
  flagCount?: number;
  nameUnconfirmed?: boolean;
}
export interface RecordingDto {
  id: string;
  status: string;
  durationSeconds: number | null;
  sizeBytes: number;
  receivedParts: number;
  audioAvailable: boolean;
}
export interface SegmentDto {
  seq: number;
  startMs: number;
  endMs: number;
  text: string;
  isInterim: boolean;
  speaker: string | null;
}
export interface TranscriptDto {
  version: number;
  revision: number;
  originalText: string;
  reviewedText: string;
  liveEdited: boolean;
  language: string | null;
  provider: string | null;
  submitted: boolean;
  sections: OwnerSection[];
  segments: SegmentDto[];
}
export interface SessionDto extends SessionSummary {
  consentConfirmed: boolean;
  submittedAt: string | null;
  errorMessage: string | null;
  recordings: RecordingDto[];
  transcript: TranscriptDto | null;
  latestJobId: string | null;
  /** A job of this meeting (of any kind) is queued or running. Optional until the server fills it. */
  jobRunning?: boolean;
  /** Why the transcript was not sent on by itself and waits for a person. Optional until the server fills it. */
  autoSubmitBlocked?: { code: string; message: string } | null;
  /** The stage of the transcription job while the text is finalised after Stop. Optional until the server fills it. */
  transcriptionStage?: JobStage | null;
}
/** POST /api/meeting-sessions/typed: a meeting from text typed about the business, no recording. */
export interface TypedMeetingRequest {
  /** 20 to 20,000 characters after trimming; Gujarati, Hindi or English, in any script */
  text: string;
  title?: string;
}
export interface TypedMeetingResponse {
  id: string;
}
/** Organization settings, changed by administrators. */
export interface SettingsDto {
  /** Show the transcript for checking before the websites are made; otherwise they are made right away. */
  reviewBeforeGenerate: boolean;
}
export interface WhatsAppSettingsDto {
  /** The server's .env has the WhatsApp Cloud API settings; otherwise WhatsApp is opened (wa.me) */
  configured: boolean;
  /** The sender's number as WhatsApp shows it, when it could be read */
  senderDisplay: string | null;
  /** Delivery and read receipts arrive through the status webhook */
  webhooks: boolean;
}
export type WhatsAppStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
export interface WhatsAppMessageDto {
  id: string;
  websiteId: string | null;
  businessId: string | null;
  /** E.164 */
  to: string;
  status: WhatsAppStatus;
  /** Our code, e.g. WHATSAPP_INVALID_NUMBER, when it failed */
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface JobItemDto {
  id: string;
  sequence: number;
  ownerName: string | null;
  businessName: string | null;
  businessId: string | null;
  status: ItemStatus;
  stage: JobStage | null;
  error: string | null;
  warnings: string[];
}
export interface JobDto {
  id: string;
  kind: JobKind;
  status: JobStatus;
  stage: JobStage | null;
  progress: number;
  attempts: number;
  error: string | null;
  canRetry: boolean;
  items: JobItemDto[];
}
export interface WebsiteSummary {
  id: string;
  status: WebsiteStatus;
  slug: string;
  version: number;
  approvedVersion: number | null;
  publishedVersion: number | null;
  /** The current version has demo software (an admin panel with sample data). Optional until the server fills it. */
  demo?: boolean;
}
export interface ResultCard {
  ownerId: string;
  businessId: string;
  sequence: number;
  ownerName: string | null;
  contactNumber: string | null;
  businessName: string | null;
  industry: string | null;
  description: string | null;
  reviewRequired: boolean;
  flags: ReviewFlag[];
  website: WebsiteSummary | null;
  /**
   * Set (true) when the interview hinted at software without saying it clearly, so the person who ran
   * the meeting is asked once what to make. Left out otherwise.
   */
  askSoftware?: boolean;
  /**
   * What the website still needs and the interview did not give, asked of the person who ran the
   * meeting. Left out when nothing is missing or the business already has a website.
   */
  missing?: MissingDetail[];
  /** The start of the owner's own words, shown with the questions above. Only with `missing`. */
  heard?: string;
  /** A website is being made for this business right now (after details were added). */
  generating?: boolean;
  /**
   * Parts of the recording that were not understood, asked of the person who ran the meeting. `clip`
   * is null when the audio is gone. Left out when there are none.
   */
  unclear?: UnclearPart[];
  /** The first website waits until the parts above are corrected or left as heard. */
  held?: boolean;
  /** Nothing is missing and nothing runs, yet there is no website: it can be started by hand. */
  canMake?: boolean;
  /** The last try at a new version failed; the website before it is still there. */
  updateFailed?: boolean;
  /** The owner needs demo software as well: both are made. */
  withSoftware?: boolean;
  /** Only the demo software is being made right now. */
  demoMaking?: boolean;
  /** It is needed, but this website has none yet, or making it failed. */
  demoMissing?: 'new' | 'failed';
}
export interface ResultsDto {
  sessionId: string;
  title: string;
  status: SessionStatus;
  jobId: string | null;
  cards: ResultCard[];
  unassigned: { text: string; reason: string }[];
}
export interface FactDto {
  id: string;
  field: string;
  value: string;
  sourceType: string;
  quote: string | null;
  confidence: string;
  verified: boolean;
}
export interface ResearchDto {
  id: string;
  url: string;
  title: string;
  claim: string;
  field: string;
  confidence: string;
  conflict: string;
  accepted: boolean;
  retrievedAt: string;
}
export interface BusinessDto {
  id: string;
  ownerId: string;
  sessionId: string;
  /** The title of the meeting the business was heard in. Optional until the server fills it. */
  meetingTitle?: string | null;
  ownerName: string | null;
  contactOriginal: string | null;
  contactNormalized: string | null;
  contactPublic: boolean;
  name: string | null;
  data: BusinessData;
  dataVersion: number;
  reviewRequired: boolean;
  flags: ReviewFlag[];
  /** "startup" when the person plans to start this business; "existing" otherwise */
  businessStage: BusinessStage;
  /** Names suggested for a business being started; empty for an existing business */
  nameSuggestions: NameSuggestion[];
  facts: FactDto[];
  research: ResearchDto[];
  sourceText: string | null;
  website: WebsiteSummary | null;
  /** Whether the owner needs software, why, and the requirement document. Admin only; null when never read. */
  software?: SoftwareInfo | null;
}
export interface AssetDto {
  id: string;
  key: string;
  status: string;
  alt: string;
  purpose: string;
  url: string | null;
  error: string | null;
}
export interface WebsiteDto extends WebsiteSummary {
  businessId: string;
  businessName: string | null;
  sessionId: string;
  pages: {
    slug: string;
    navLabel: string;
    seoTitle: string;
    seoDescription: string;
    sections: string[];
  }[];
  templateKey: string | null;
  assets: AssetDto[];
  blockers: string[];
  warnings: string[];
  /** Items the AI added as typical offerings in the version shown; a person confirms them. */
  suggested: { page: string; section: string; title: string }[];
  contentStale: boolean;
  reviewNote: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  publicUrl: string | null;
  activeJobId: string | null;
  /**
   * Photos of the version shown that could not be made (the website draws art in their place), why,
   * and what to do; null when every photo was made. `missing` counts products that never got one.
   * Optional: older clients ignore it.
   */
  photos?: { failed: number; missing?: number; reason: string; action: string | null } | null;
  /** The owner's contact number in E.164, for sending them the website; null when unknown or not yet confirmed */
  ownerPhone?: string | null;
}
/** A link to send the business owner: the public address once published, otherwise an expiring preview link. */
export interface ShareLinkDto {
  url: string;
  expiresAt: string | null;
  kind: 'published' | 'share';
  /** The demo software of the same version, under the same link; left out when it has none. */
  demoUrl?: string;
}
/**
 * Where a generated website stands on the Publishing page: its current version waits for review
 * (or for changes), is approved but not online, or a version of it is online.
 */
export type PublishingStage = 'review' | 'approved' | 'online';
export const PUBLISHING_STAGES: readonly PublishingStage[] = ['review', 'approved', 'online'];
export interface PublishingRow extends WebsiteSummary {
  businessId: string;
  businessName: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  publicUrl: string | null;
  stage: PublishingStage;
  sessionId: string;
  /** The title of the meeting the business was heard in, and when it was held */
  meetingTitle: string;
  meetingAt: string;
  ownerName: string | null;
  /** The owner's mobile number as written for people; null when none was heard */
  mobile: string | null;
  /** When the current version was made */
  generatedAt: string | null;
  /** Points a person must check on the business page ("Check these points"); 0 when none */
  flagCount: number;
  /** Nobody has confirmed the business name yet: approval waits for it */
  nameUnconfirmed: boolean;
}
/**
 * GET /api/publishing: every website that was generated successfully (its latest version), of
 * current businesses, with the number in each stage over all the person can see (operators their own).
 */
export interface PublishingDto {
  counts: Record<PublishingStage, number>;
  rows: PublishingRow[];
}
export interface AuditDto {
  id: string;
  action: string;
  actor: string | null;
  resourceType: string;
  resourceId: string | null;
  at: string;
}
export interface UsageDto {
  provider: string;
  model: string;
  operation: string;
  calls: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  images: number;
  audioSeconds: number;
}
export interface QueueDto {
  counts: { status: JobStatus; count: number }[];
  oldestQueuedSeconds: number | null;
  failed: { id: string; kind: JobKind; error: string | null; at: string; sessionId: string | null }[];
}
