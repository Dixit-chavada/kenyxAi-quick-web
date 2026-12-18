import type { AspectRatio } from '@kenyx/shared';
import type { z } from 'zod';

export interface AudioInput {
  data: Buffer;
  mimeType: string;
  filename: string;
  /** What the audio is about, instead of the provider's usual description (a business interview) */
  about?: string;
}
export interface TranscriptPart {
  startMs: number;
  endMs: number;
  text: string;
  speaker: string | null;
  confidence: number | null;
}
export interface TranscriptResult {
  text: string;
  language: string | null;
  parts: TranscriptPart[];
  raw: unknown;
}
export interface SpeechToTextProvider {
  readonly name: string;
  readonly model: string;
  /** Longest clip one request accepts. Longer recordings are cut at silences first. */
  readonly maxSecondsPerRequest: number;
  transcribe(input: AudioInput): Promise<TranscriptResult>;
}

export interface LiveHandlers {
  /** The session accepts audio. */
  ready(): void;
  /** The audio sent since the previous commit became this item. Commits are answered in order. */
  committed(item: string): void;
  /** More text of an item. It can arrive before the item is committed. */
  delta(item: string, text: string): void;
  completed(item: string, text: string): void;
  /** One item, or the commit with this reference, could not be transcribed. */
  failed(item: string | null, commitRef: string | null, reason: string): void;
  /** Called once when the connection ends by itself. Never with a raw provider message. */
  closed(permanent: boolean, reason: string): void;
  warn(reason: string): void;
}
export interface LiveConnection {
  /** Mono 16-bit little-endian PCM at LIVE_RATE. */
  append(pcm: Buffer): void;
  /** Ends a turn. */
  commit(ref: string): void;
  waitingBytes(): number;
  close(): void;
}
/** Streaming speech-to-text: text of a turn arrives while it is being spoken. */
export interface LiveTranscriptionProvider {
  readonly name: string;
  readonly model: string;
  /** A session is replaced by a new one at this age, before the provider ends it. */
  readonly renewAfterMs: number;
  connect(on: LiveHandlers, safetyId: string): LiveConnection;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}
export interface StructuredRequest<T> {
  /** Short identifier of the task, also used as the schema name. */
  task: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
}
/** Schema-constrained text generation. Extraction and website writing are built on top of it. */
export interface BusinessTextAIProvider {
  readonly name: string;
  readonly model: string;
  generate<T>(request: StructuredRequest<T>): Promise<{ output: T; usage: TokenUsage }>;
}

export interface ImageGenerationInput {
  prompt: string;
  aspectRatio: AspectRatio;
}
export interface ImageGenerationProvider {
  readonly name: string;
  readonly model: string;
  generateImage(input: ImageGenerationInput): Promise<{ data: Buffer }>;
}

export interface BusinessResearchInput {
  /** Empty when the owner never said it; then the owner's name and phone identify the business. */
  businessName: string;
  ownerName?: string | null;
  phone?: string | null;
  /** A business that does not exist yet: no lookup of it, only trade notes and name checks */
  startup?: boolean;
  /** Suggested names to check for an existing business of the same or a very similar name */
  namesToCheck?: string[];
  industry: string | null;
  locations: string[];
  ownerStatements: string[];
}
export interface ResearchClaim {
  url: string;
  title: string;
  field:
    | 'description'
    | 'products_services'
    | 'locations'
    | 'service_areas'
    | 'business_history'
    | 'differentiators'
    | 'process_details'
    | 'target_customers'
    | 'business_name';
  claim: string;
  confidence: 'high' | 'medium' | 'low';
  conflict: 'none' | 'conflicts_with_owner';
}
/** Whether a suggested name is already used by a business in the same trade and region. */
export interface NameCheck {
  name: string;
  conflict: boolean;
  url: string;
}
/** What is typical of a trade: for planning a website, never stated as a fact about the business. */
export interface IndustryNotes {
  offerings: string[];
  visitor_needs: string[];
  site_patterns: string[];
}
export interface BusinessResearchProvider {
  readonly name: string;
  readonly model: string;
  searchBusiness(input: BusinessResearchInput): Promise<{
    claims: ResearchClaim[];
    industry?: IndustryNotes;
    nameChecks?: NameCheck[];
    usage: TokenUsage;
  }>;
}

export interface ObjectStorage {
  readonly name: string;
  put(key: string, data: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/** A null provider means the feature is not configured; callers must say so, never pretend. */
/** Writes one passage of transcribed Gujarati or Hindi in English letters, as people type it. */
export interface TransliterationProvider {
  readonly name: string;
  readonly model: string;
  /** `context` holds the passages said just before, for meaning only; they are not written out. */
  /** `note`: what an earlier answer got wrong, added to the instructions of a second attempt. */
  toLatin(text: string, context: string[], note?: string): Promise<{ text: string; usage: TokenUsage }>;
}

export interface Providers {
  stt: SpeechToTextProvider | null;
  live: LiveTranscriptionProvider | null;
  /** Null: the transcript stays in the script it was transcribed in. */
  latin: TransliterationProvider | null;
  text: BusinessTextAIProvider | null;
  image: ImageGenerationProvider | null;
  research: BusinessResearchProvider | null;
}
