import type {
  BusinessData,
  BusinessStage,
  ItemStatus,
  JobKind,
  JobStage,
  JobStatus,
  LeadSource,
  LeadStatus,
  NameSuggestion,
  OwnerExtraction,
  OwnerSection,
  ReviewFlag,
  Role,
  SessionStatus,
  SoftwareInfo,
  WebsiteSpec,
  WebsiteStatus,
} from '@kenyx/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid().primaryKey().defaultRandom();
const at = () => timestamp({ withTimezone: true });
const createdAt = () => at().notNull().defaultNow();
const updatedAt = () =>
  at()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const json = <T>() => jsonb().$type<T>();

export const tenants = pgTable('tenants', {
  id: id(),
  name: text().notNull(),
  /** Show the transcript for checking before websites are made. Off: they are made after Stop. */
  reviewBeforeGenerate: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

const tenantId = () =>
  uuid()
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });

export const users = pgTable('users', {
  id: id(),
  tenantId: tenantId(),
  name: text().notNull(),
  email: text().notNull().unique(),
  role: text().$type<Role>().notNull(),
  passwordHash: text().notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const authSessions = pgTable('auth_sessions', {
  tokenHash: text().primaryKey(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: at().notNull(),
  createdAt: createdAt(),
});

export const meetingSessions = pgTable(
  'meeting_sessions',
  {
    id: id(),
    tenantId: tenantId(),
    createdByUserId: uuid()
      .notNull()
      .references(() => users.id),
    title: text().notNull(),
    status: text().$type<SessionStatus>().notNull().default('IDLE'),
    consentConfirmedAt: at(),
    consentConfirmedBy: uuid().references(() => users.id),
    startedAt: at(),
    stoppedAt: at(),
    submittedAt: at(),
    transcriptVersion: integer().notNull().default(0),
    safeErrorMessage: text(),
    /** Why the transcript was not sent on by itself and waits for a person */
    autoSubmitBlocked: json<{ code: string; message: string }>(),
    /** Idempotency key of a meeting created from typed text, so a double click makes one meeting */
    creationKey: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt), uniqueIndex().on(t.tenantId, t.creationKey)],
);

const sessionId = () =>
  uuid()
    .notNull()
    .references(() => meetingSessions.id, { onDelete: 'cascade' });

export type RecordingStatus =
  'UPLOADING' | 'SAVED' | 'TRANSCRIBING' | 'TRANSCRIBED' | 'FAILED' | 'ABANDONED' | 'PURGED';

export const recordings = pgTable(
  'recordings',
  {
    id: id(),
    tenantId: tenantId(),
    meetingSessionId: sessionId(),
    storageKey: text(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull().default(0),
    durationSeconds: real(),
    checksum: text(),
    uploadStatus: text().$type<RecordingStatus>().notNull().default('UPLOADING'),
    retentionExpiresAt: at(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.tenantId, t.meetingSessionId),
    // One active recording per meeting.
    uniqueIndex('recordings_one_active')
      .on(t.meetingSessionId)
      .where(sql`upload_status = 'UPLOADING'`),
  ],
);

export const recordingChunks = pgTable(
  'recording_chunks',
  {
    id: id(),
    tenantId: tenantId(),
    recordingId: uuid()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    sequenceNumber: integer().notNull(),
    storageKey: text().notNull(),
    sizeBytes: integer().notNull(),
    checksum: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.recordingId, t.sequenceNumber)],
);

export const transcripts = pgTable(
  'transcripts',
  {
    id: id(),
    tenantId: tenantId(),
    meetingSessionId: sessionId(),
    version: integer().notNull(),
    /** Bumped on every saved edit, for optimistic concurrency. */
    revision: integer().notNull().default(0),
    /** As spoken (Gujarati, Hindi, English or mixed), never edited */
    originalText: text().notNull().default(''),
    /** Unused: from a version that translated into English (migration 0002). */
    englishText: text().notNull().default(''),
    /** The original in English letters, as the machine wrote it, never edited */
    latinText: text().notNull().default(''),
    /** What the operator reviewed and edited, in English letters */
    reviewedText: text().notNull().default(''),
    draftSections: json<OwnerSection[]>().notNull().default([]),
    liveEdited: boolean().notNull().default(false),
    language: text(),
    provider: text(),
    providerOutput: json<unknown[]>().notNull().default([]),
    status: text().$type<'DRAFT' | 'SUBMITTED' | 'PURGED'>().notNull().default('DRAFT'),
    submittedChecksum: text(),
    submittedAt: at(),
    editedByUserId: uuid().references(() => users.id),
    retentionExpiresAt: at(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.meetingSessionId, t.version)],
);

/** `by`: who put it right; null when two readings of the recording agreed */
export interface Correction {
  from: string;
  to: string;
  by: string | null;
  /** The whole part as a person wrote it anew (then `from` and `to` are empty) */
  text?: string;
  /** Details the same person typed at that time: they win over what is read from the text */
  fields?: string[];
  /** The details were read from the text with this correction */
  read?: boolean;
}

export const ownerSections = pgTable(
  'owner_sections',
  {
    id: id(),
    tenantId: tenantId(),
    meetingSessionId: sessionId(),
    transcriptId: uuid()
      .notNull()
      .references(() => transcripts.id, { onDelete: 'cascade' }),
    sequenceNumber: integer().notNull(),
    startOffset: integer().notNull(),
    endOffset: integer().notNull(),
    kind: text().$type<OwnerSection['kind']>().notNull(),
    boundarySource: text().$type<OwnerSection['source']>().notNull(),
    reviewStatus: text().$type<'CONFIRMED' | 'UNCONFIRMED' | 'INSUFFICIENT'>().notNull(),
    confidence: real().notNull(),
    warnings: json<string[]>().notNull().default([]),
    /** Persisted AI result, so a retry never pays for or repeats the extraction. */
    extraction: json<OwnerExtraction>(),
    uncertainStatements: json<{ quote: string; reason: string }[]>().notNull().default([]),
    /** Words put right after submission; the submitted transcript itself never changes (pipeline/corrections.ts) */
    corrections: json<Correction[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.transcriptId, t.sequenceNumber)],
);

export const transcriptSegments = pgTable(
  'transcript_segments',
  {
    id: id(),
    tenantId: tenantId(),
    transcriptId: uuid()
      .notNull()
      .references(() => transcripts.id, { onDelete: 'cascade' }),
    recordingId: uuid()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    sequenceNumber: integer().notNull(),
    startMs: integer().notNull(),
    endMs: integer().notNull(),
    /** Temporary diarization label such as speaker_0. Never a real name. */
    speakerLabel: text(),
    text: text().notNull(),
    isInterim: boolean().notNull(),
    confidence: real(),
    /**
     * Set for finished turns of live transcription: the turn accounts for the recording from here
     * to `endMs`, including the silence before it. What no turn accounts for is transcribed later.
     */
    coveredFromMs: integer(),
    /** The provider's id of the turn, to look it up when something went wrong. */
    providerItemId: text(),
    /** Unused: from a version that translated into English (migration 0002). */
    textEn: text(),
    /** `text` in English letters. Null until written; `text` keeps what was said. */
    textLatin: text(),
    ownerSectionId: uuid().references(() => ownerSections.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.transcriptId, t.recordingId, t.isInterim, t.sequenceNumber)],
);

export const businessOwners = pgTable(
  'business_owners',
  {
    id: id(),
    tenantId: tenantId(),
    meetingSessionId: sessionId(),
    ownerSectionId: uuid()
      .notNull()
      .references(() => ownerSections.id, { onDelete: 'cascade' }),
    fullName: text(),
    contactNumberOriginal: text(),
    contactNumberNormalized: text(),
    /** Reviewer decision: may this number appear on the public website? */
    contactPublic: boolean().notNull().default(false),
    reviewStatus: text().$type<'PENDING' | 'REVIEWED'>().notNull().default('PENDING'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.ownerSectionId)],
);

export const businesses = pgTable(
  'businesses',
  {
    id: id(),
    tenantId: tenantId(),
    businessOwnerId: uuid()
      .notNull()
      .references(() => businessOwners.id, { onDelete: 'cascade' }),
    meetingSessionId: sessionId(),
    name: text(),
    description: text(),
    industry: text(),
    structuredData: json<BusinessData>().notNull(),
    dataVersion: integer().notNull().default(1),
    reviewRequired: boolean().notNull(),
    flags: json<ReviewFlag[]>().notNull().default([]),
    /** "startup" when the person plans to start the business; added later, so existing rows read "existing" */
    stage: text().$type<BusinessStage>().notNull().default('existing'),
    nameSuggestions: json<NameSuggestion[]>().notNull().default([]),
    /** Added later: whether the owner needs software, and its requirement document. Null when never read. */
    software: json<SoftwareInfo>(),
    /**
     * Added later: where the business is, short enough for a list ("Metoda GIDC, Rajkot"), from the
     * locations heard. Null for rows from before it, which are read from `structured_data` instead.
     */
    area: text(),
    status: text().$type<'ACTIVE' | 'ARCHIVED'>().notNull().default('ACTIVE'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.businessOwnerId), index().on(t.tenantId, t.meetingSessionId)],
);

const businessId = () =>
  uuid()
    .notNull()
    .references(() => businesses.id, { onDelete: 'cascade' });

export const businessFacts = pgTable(
  'business_facts',
  {
    id: id(),
    tenantId: tenantId(),
    businessId: businessId(),
    fieldKey: text().notNull(),
    fieldValue: text().notNull(),
    sourceType: text().$type<'owner_transcript' | 'operator_edit' | 'public_research'>().notNull(),
    sourceReference: text(),
    sourceQuote: text(),
    confidence: text().notNull(),
    verifiedByUserId: uuid().references(() => users.id),
    supersededAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.businessId)],
);

export const websites = pgTable(
  'websites',
  {
    id: id(),
    tenantId: tenantId(),
    businessId: businessId(),
    status: text().$type<WebsiteStatus>().notNull().default('GENERATING'),
    slug: text().notNull().unique(),
    templateKey: text(),
    contentVersion: integer().notNull().default(0),
    approvedVersion: integer(),
    approvedByUserId: uuid().references(() => users.id),
    approvedAt: at(),
    publishedVersion: integer(),
    publishedAt: at(),
    reviewNote: text(),
    /** Added later: the current version has demo software. */
    demo: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.businessId), index().on(t.tenantId, t.status)],
);

const websiteId = () =>
  uuid()
    .notNull()
    .references(() => websites.id, { onDelete: 'cascade' });

export const processingJobs = pgTable(
  'processing_jobs',
  {
    id: id(),
    tenantId: tenantId(),
    kind: text().$type<JobKind>().notNull(),
    meetingSessionId: sessionId(),
    transcriptId: uuid().references(() => transcripts.id, { onDelete: 'cascade' }),
    recordingId: uuid().references(() => recordings.id, { onDelete: 'cascade' }),
    businessId: uuid().references(() => businesses.id, { onDelete: 'cascade' }),
    assetKey: text(),
    status: text().$type<JobStatus>().notNull().default('QUEUED'),
    currentStage: text().$type<JobStage>(),
    progressPercent: integer().notNull().default(0),
    idempotencyKey: text().notNull(),
    attempts: integer().notNull().default(0),
    runAfter: at().notNull().defaultNow(),
    leaseToken: text(),
    leaseUntil: at(),
    errorCode: text(),
    safeErrorMessage: text(),
    /** Backend-only detail for operators of the deployment. Never returned by the API. */
    technicalError: text(),
    createdByUserId: uuid().references(() => users.id),
    startedAt: at(),
    completedAt: at(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.tenantId, t.idempotencyKey),
    index().on(t.status, t.runAfter),
    uniqueIndex('jobs_one_meeting_job_per_transcript')
      .on(t.transcriptId)
      .where(sql`kind = 'MEETING'`),
    uniqueIndex('jobs_one_active_per_business')
      .on(t.businessId)
      .where(sql`kind in ('WEBSITE', 'IMAGE') and status in ('QUEUED', 'RUNNING')`),
  ],
);

const jobId = () =>
  uuid()
    .notNull()
    .references(() => processingJobs.id, { onDelete: 'cascade' });

export const processingJobItems = pgTable(
  'processing_job_items',
  {
    id: id(),
    tenantId: tenantId(),
    jobId: jobId(),
    ownerSectionId: uuid().references(() => ownerSections.id, { onDelete: 'cascade' }),
    businessId: uuid().references(() => businesses.id, { onDelete: 'cascade' }),
    sequenceNumber: integer().notNull(),
    status: text().$type<ItemStatus>().notNull().default('PENDING'),
    currentStage: text().$type<JobStage>(),
    errorCode: text(),
    safeErrorMessage: text(),
    warnings: json<string[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.jobId, t.sequenceNumber)],
);

/** Prompts and AI outputs per stage. Backend-only; also what makes stages resumable. */
export const websitePrompts = pgTable(
  'website_prompts',
  {
    id: id(),
    tenantId: tenantId(),
    businessId: businessId(),
    jobId: jobId(),
    kind: text().$type<'PLAN' | 'CONTENT' | 'DEMO'>().notNull(),
    promptVersion: text().notNull(),
    promptContent: text().notNull(),
    inputDataVersion: integer().notNull(),
    provider: text().notNull(),
    model: text().notNull(),
    output: json<unknown>().notNull(),
    validation: json<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.jobId, t.businessId, t.kind)],
);

/** Immutable website content. Approval and publishing point at one exact version. */
export const websiteVersions = pgTable(
  'website_versions',
  {
    id: id(),
    tenantId: tenantId(),
    websiteId: websiteId(),
    version: integer().notNull(),
    jobId: uuid().references(() => processingJobs.id, { onDelete: 'set null' }),
    source: text().$type<'GENERATED' | 'IMAGE' | 'CONTACT' | 'DEMO'>().notNull(),
    websiteSpecification: json<WebsiteSpec>().notNull(),
    /** asset_key -> generated_assets.id */
    assets: json<Record<string, string>>().notNull(),
    dataVersion: integer().notNull(),
    warnings: json<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.websiteId, t.version), uniqueIndex().on(t.websiteId, t.jobId)],
);

/**
 * A link to one exact version of a website that works without signing in, for sending to the
 * business owner before it is published. Only a hash of the token is stored.
 */
export const websiteShares = pgTable(
  'website_shares',
  {
    id: id(),
    tenantId: tenantId(),
    websiteId: websiteId(),
    version: integer().notNull(),
    tokenHash: text().notNull().unique(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    expiresAt: at().notNull(),
    revokedAt: at(),
  },
  (t) => [index().on(t.websiteId, t.version)],
);

/**
 * Messages sent through the WhatsApp Business (Cloud) API from the organization's own number.
 * A test message from the settings has no website. `wamid` is WhatsApp's id, used by status webhooks.
 */
export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: id(),
    tenantId: tenantId(),
    websiteId: uuid().references(() => websites.id, { onDelete: 'cascade' }),
    businessId: uuid().references(() => businesses.id, { onDelete: 'cascade' }),
    /** E.164 */
    toNumber: text().notNull(),
    wamid: text().unique(),
    status: text().$type<'queued' | 'sent' | 'delivered' | 'read' | 'failed'>().notNull().default('queued'),
    /** Our code (e.g. WHATSAPP_INVALID_NUMBER) and Meta's numeric code, when it failed */
    errorCode: text(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId, t.businessId, t.createdAt)],
);

export const generatedAssets = pgTable(
  'generated_assets',
  {
    id: id(),
    tenantId: tenantId(),
    businessId: businessId(),
    websiteId: websiteId(),
    jobId: uuid().references(() => processingJobs.id, { onDelete: 'set null' }),
    assetKey: text().notNull(),
    status: text().$type<'PENDING' | 'READY' | 'FAILED'>().notNull().default('PENDING'),
    storageKey: text(),
    mimeType: text(),
    width: integer(),
    height: integer(),
    provider: text(),
    model: text(),
    promptVersion: text().notNull(),
    prompt: text().notNull(),
    aspectRatio: text().notNull(),
    purpose: text().notNull(),
    altText: text().notNull(),
    isIllustrative: boolean().notNull().default(true),
    safeErrorMessage: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.websiteId, t.assetKey, t.jobId)],
);

export const researchSources = pgTable(
  'research_sources',
  {
    id: id(),
    tenantId: tenantId(),
    businessId: businessId(),
    url: text().notNull(),
    sourceTitle: text().notNull(),
    fieldKey: text().notNull(),
    claim: text().notNull(),
    confidence: text().notNull(),
    conflictStatus: text().notNull(),
    /** Research is never used on a website until a reviewer accepts it. */
    acceptedByUserId: uuid().references(() => users.id),
    retrievedAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.businessId, t.url, t.claim)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    tenantId: tenantId(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    action: text().notNull(),
    resourceType: text().notNull(),
    resourceId: text(),
    metadata: json<Record<string, string | number | boolean | null>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt)],
);

export const providerUsage = pgTable(
  'provider_usage',
  {
    id: id(),
    tenantId: tenantId(),
    jobId: uuid(),
    businessId: uuid(),
    operation: text().notNull(),
    provider: text().notNull(),
    model: text().notNull(),
    success: boolean().notNull(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    images: integer().notNull().default(0),
    audioSeconds: real().notNull().default(0),
    latencyMs: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt)],
);

/**
 * The organization's Quick lead link: opens the quick page without signing in, to save leads only.
 * The token is derived from `seed` with the server secret, so the same link can be shown again while
 * only a hash of it is stored. Rotating or disabling it sets `revokedAt`; at most one is active.
 */
export const quickLeadLinks = pgTable(
  'quick_lead_links',
  {
    id: id(),
    tenantId: tenantId(),
    /** 32 random bytes, hex; never leaves the server */
    seed: text().notNull(),
    tokenHash: text().notNull().unique(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    revokedAt: at(),
  },
  (t) => [index().on(t.tenantId, t.createdAt)],
);

/**
 * A voice note said for a quick lead: the owner's name and number. Kept privately like meeting
 * recordings, until the retention period ends; a note never saved as a lead is removed after a day.
 */
export const leadVoiceNotes = pgTable(
  'lead_voice_notes',
  {
    id: id(),
    tenantId: tenantId(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    /** Null once the audio was deleted */
    storageKey: text(),
    mimeType: text().notNull(),
    durationMs: integer(),
    /** What speech-to-text heard, in English letters; empty when it failed */
    heardText: text().notNull().default(''),
    expiresAt: at().notNull(),
    /** Recorded through the Quick lead link (created_by is then null) */
    linkId: uuid().references(() => quickLeadLinks.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt)],
);

/**
 * A business owner to call back: only a name and a mobile number, saved in seconds when every
 * recorder is busy. One row per number in an organization.
 */
export const leads = pgTable(
  'leads',
  {
    id: id(),
    tenantId: tenantId(),
    name: text().notNull().default(''),
    /** E.164; null when the number could not be recognised */
    phone: text(),
    /** As typed or heard, tidied */
    phoneAsHeard: text().notNull().default(''),
    /** Incomplete, not a mobile number, or more than one number */
    phoneCheck: boolean().notNull().default(false),
    event: text(),
    /** What to remember about it, in the words of whoever wrote it */
    note: text(),
    source: text().$type<LeadSource>().notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    status: text().$type<LeadStatus>().notNull().default('new'),
    /** The voice note it was said in */
    voiceNoteId: uuid().references(() => leadVoiceNotes.id, { onDelete: 'set null' }),
    /** The interview started from this lead */
    meetingSessionId: uuid().references(() => meetingSessions.id, { onDelete: 'set null' }),
    /** Saved through the Quick lead link, without signing in (created_by is then null) */
    viaLink: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('leads_one_per_phone')
      .on(t.tenantId, t.phone)
      .where(sql`phone is not null`),
    index().on(t.tenantId, t.createdAt),
  ],
);

/**
 * The AI accounts of the whole installation (the keys are in the server's .env, one per provider):
 * what was last learned about each. No keys are stored.
 */
export const aiAccounts = pgTable('ai_accounts', {
  /** openai | anthropic */
  provider: text().primaryKey(),
  /** working | no_credit | key_invalid | rate_limited | unknown */
  status: text().notNull().default('unknown'),
  /** check (Check now) | app (a real call of the app) */
  statusFrom: text(),
  statusAt: at(),
  /** A short reason for the status, in plain words; never a provider message or a key */
  statusNote: text(),
  lastCheckedAt: at(),
  // Not used: kept because migration 0014 may already have created them (an earlier "credit added"
  // form that was dropped before release). Nothing reads or writes them.
  creditAddedCents: integer(),
  creditSince: at(),
  alertBelowCents: integer().notNull().default(500),
  updatedAt: updatedAt(),
});
