import type { SoftwareInfo } from './demo.ts';
import type { BusinessStage, NameSuggestion, BusinessData, ReviewFlag } from './extraction.ts';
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
export interface SessionSummary {
  id: string;
  title: string;
  status: SessionStatus;
  createdAt: string;
  createdBy: string;
  ownerCount: number;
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
  /** The owner's contact number in E.164, for sending them the website; null when unknown or not yet confirmed */
  ownerPhone?: string | null;
}
/** A link to send the business owner: the public address once published, otherwise an expiring preview link. */
export interface ShareLinkDto {
  url: string;
  expiresAt: string | null;
  kind: 'published' | 'share';
}
export interface PublishingRow extends WebsiteSummary {
  businessId: string;
  businessName: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  publicUrl: string | null;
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
