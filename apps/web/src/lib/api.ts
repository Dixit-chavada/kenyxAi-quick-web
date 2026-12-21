import type {
  AiAccountDto,
  AiAccountsDto,
  AiProvider,
  AuditDto,
  BusinessData,
  BusinessDto,
  FeaturesDto,
  JobDto,
  LeadDto,
  LeadSaveResult,
  LeadsSummaryDto,
  LeadStatus,
  LeadDiscardReason,
  LeadVoiceResult,
  QuickLeadLinkDto,
  QuickLinkInfoDto,
  DeviceLeadDto,
  OwnerSection,
  PublishingDto,
  QueueDto,
  ResultsDto,
  Role,
  SessionDto,
  MeetingsSummaryDto,
  SessionSummary,
  SettingsDto,
  ShareLinkDto,
  SoftwareNeed,
  UsageDto,
  UserDto,
  WebsiteDto,
  WhatsAppMessageDto,
  WhatsAppSettingsDto,
} from '@kenyx/shared';
import type { Dictionary } from '../i18n/index.ts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
  /** Worth sending again without any change. */
  get temporary(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

/** What went wrong, in the language of the page: by the code of the error, in English as the server says it. */
export const errorText = (err: unknown, t: Dictionary): string => {
  if (!(err instanceof ApiError)) return t.common.failed;
  if (!t.errors) return err.message;
  return (t.errors as Partial<Record<string, string>>)[err.code] ?? t.common.failed;
};

/** Only what was changed on the screen */
export interface Rewrite {
  dataVersion: number;
  text?: string;
  name?: string;
  ownerName?: string;
  contactNumber?: string;
  description?: string;
  products?: string[];
  software?: 'website' | 'both';
}

export const isSetup = (err: unknown) => err instanceof ApiError && err.code.endsWith('_NOT_CONFIGURED');

/**
 * On the quick page, which visitors see: only texts written for people. What the server says about a
 * request it does not understand (an older server, for example) never is one.
 */
const PLAIN: Record<string, 'numberInvalid' | 'taken' | 'inWork'> = {
  PHONE_REQUIRED: 'numberInvalid',
  PHONE_INVALID: 'numberInvalid',
  PHONE_TAKEN: 'taken',
  LEAD_IN_WORK: 'inWork',
};
export const plainText = (err: unknown, otherwise: string, t: Dictionary): string => {
  const known = err instanceof ApiError && PLAIN[err.code];
  return known ? t.lead[known] : otherwise;
};

/** The same for a screen that guests see: what is missing on the server is not their concern. */
export const calmText = (err: unknown, t: Dictionary): string =>
  isSetup(err) ? t.common.notPossible : errorText(err, t);

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function request<R>(
  method: Method,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<R> {
  const binary = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Kenyx-Request': '1',
        ...(body !== undefined && {
          'Content-Type': binary ? 'application/octet-stream' : 'application/json',
        }),
        ...headers,
      },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check the connection.');
  }
  const data = (await res.json().catch(() => null)) as
    (R & { error?: { code: string; message: string; details?: Record<string, unknown> } }) | null;
  if (!res.ok || data === null) {
    const e = data?.error;
    throw new ApiError(
      res.status >= 400 ? res.status : 502,
      e?.code ?? 'INTERNAL_ERROR',
      e?.message ?? 'Something went wrong. Please try again.',
      e?.details,
    );
  }
  return data;
}

type Ok = { ok: true };
const post = <R = Ok>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
  request<R>('POST', path, body, headers);
const patch = <R = Ok>(path: string, body: unknown) => request<R>('PATCH', path, body);
const get = <R>(path: string) => request<R>('GET', path);
const del = <R = Ok>(path: string) => request<R>('DELETE', path);
const meeting = (id: string) => `/meeting-sessions/${id}`;

export interface TranscriptEdit {
  revision: number;
  text: string;
  sections: OwnerSection[];
}
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export const api = {
  me: () => get<UserDto>('/auth/me'),
  logIn: (b: { email: string; password: string }) => post('/auth/login', b),
  logOut: () => post('/auth/logout'),
  features: () => get<FeaturesDto>('/features'),
  settings: () => get<SettingsDto>('/settings'),
  updateSettings: (b: { reviewBeforeGenerate: boolean }) => patch<SettingsDto>('/settings', b),

  meetings: (search: string) =>
    get<SessionSummary[]>(`/meeting-sessions${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  meetingsSummary: () => get<MeetingsSummaryDto>('/meeting-sessions/summary'),
  createMeeting: (title: string) => post<SessionDto>('/meeting-sessions', { title }),
  /** Stops a meeting and throws away what was recorded. */
  cancelMeeting: (id: string) => post<{ ok: true }>(`/meeting-sessions/${id}/cancel`),
  /** A meeting from typed text instead of a recording; the key makes a repeated press harmless. */
  createTyped: (b: { text: string }, key: string) =>
    post<{ id: string }>('/meeting-sessions/typed', b, { 'Idempotency-Key': key }),
  meeting: (id: string) => get<SessionDto>(meeting(id)),
  updateMeeting: (id: string, b: { title: string }) => patch(meeting(id), b),
  deleteMeeting: (id: string) => del(meeting(id)),

  startRecording: (id: string, mimeType: string) =>
    post<{ recordingId: string; live?: 'stream' | 'clips' | 'none' }>(`${meeting(id)}/start`, {
      mimeType,
      consentConfirmed: true,
    }),
  /** The WebSocket for live text. `client` tells the server that a reconnect is the same recorder. */
  liveUrl: (id: string, recordingId: string, client: string) =>
    `${location.origin.replace(/^http/, 'ws')}/api${meeting(id)}/live?recordingId=${recordingId}&client=${client}`,
  uploadPart: (id: string, recordingId: string, sequence: number, data: Blob, checksum?: string) =>
    post(`${meeting(id)}/recordings/upload-part?recordingId=${recordingId}&sequence=${sequence}`, data, {
      ...(checksum && { 'X-Checksum': checksum }),
    }),
  liveSegment: (
    id: string,
    q: { recordingId: string; sequence: number; startMs: number; endMs: number },
    wav: Blob,
  ) =>
    post<{ text: string }>(
      `${meeting(id)}/live-segments?recordingId=${q.recordingId}&sequence=${q.sequence}&startMs=${q.startMs}&endMs=${q.endMs}`,
      wav,
    ),
  stopRecording: (id: string) => post(`${meeting(id)}/stop`),
  completeRecording: (
    id: string,
    b: { recordingId: string; expectedParts?: number; acceptMissing?: boolean },
  ) => post(`${meeting(id)}/recordings/complete`, b),
  deleteAudio: (id: string) => del(`${meeting(id)}/recordings`),
  retryTranscription: (id: string) => post(`${meeting(id)}/transcription`),
  continueManually: (id: string) => post(`${meeting(id)}/transcript/manual`),

  saveTranscript: (id: string, b: TranscriptEdit) =>
    patch<{ revision: number; sections: OwnerSection[] }>(`${meeting(id)}/transcript`, b),
  useFinalTranscript: (id: string) => post(`${meeting(id)}/transcript/use-final`),
  revise: (id: string) => post(`${meeting(id)}/revise`),
  submit: (id: string, b: TranscriptEdit, key: string) =>
    post<{ jobId: string }>(
      `${meeting(id)}/submit`,
      { ...b, reviewConfirmed: true },
      { 'Idempotency-Key': key },
    ),
  results: (id: string) => get<ResultsDto>(`${meeting(id)}/results`),
  job: (id: string) => get<JobDto>(`/processing-jobs/${id}`),
  retryJob: (id: string) => post(`/processing-jobs/${id}/retry`),

  business: (id: string) => get<BusinessDto>(`/businesses/${id}`),
  updateBusiness: (
    id: string,
    b: { dataVersion: number; name?: string | null; data?: BusinessData; confirmReview?: boolean },
  ) => patch(`/businesses/${id}`, b),
  deleteBusiness: (id: string) => del<{ privateRecordsRemoved: boolean }>(`/businesses/${id}`),
  updateOwner: (
    id: string,
    b: { fullName?: string | null; contactNumber?: string | null; contactPublic?: boolean },
  ) => patch(`/business-owners/${id}`, b),
  decideResearch: (id: string, sourceId: string, accepted: boolean) =>
    post(`/businesses/${id}/research/${sourceId}`, { accepted }),

  /** Whether the owner needs software; the server adds or removes the demo software. */
  setSoftwareNeed: (businessId: string, need: SoftwareNeed) =>
    patch<{ jobId: string | null }>(`/businesses/${businessId}/software`, { need }),
  requestDemo: (businessId: string) => post<{ jobId: string }>(`/businesses/${businessId}/demo`),
  /** The answer to the one question asked when the interview was unclear about software. */
  chooseSoftware: (businessId: string, need: 'website' | 'both') =>
    post<{ jobId: string | null }>(`/businesses/${businessId}/software-choice`, { need }),
  /** Answers to the details the website needs that were not said; the website is then made. */
  addDetails: (businessId: string, values: { description?: string }) =>
    post<{ jobId: string | null }>(`/businesses/${businessId}/details`, values),
  /**
   * What was not heard clearly: the corrected text of each part, or nothing to leave all as heard. A
   * website that waited for it is then made.
   */
  answerUnclear: (businessId: string, texts?: Record<string, string>) =>
    post<{ jobId: string | null }>(`/businesses/${businessId}/unclear`, texts ? { texts } : {}),
  /** The corrected text of one owner and details; a new version of the website is made from them. */
  rewrite: (businessId: string, edit: Rewrite) =>
    post<{ jobId: string }>(`/businesses/${businessId}/rewrite`, edit),
  /** Plays only this part of a recording */
  clipUrl: (clip: { recordingId: string; startMs: number; endMs: number }) =>
    `/api/recordings/${clip.recordingId}/clip?from=${clip.startMs}&to=${clip.endMs}`,
  /** Only the demo software, for a website that has none */
  makeDemo: (businessId: string) => post<{ jobId: string }>(`/businesses/${businessId}/make-demo`),
  generate: (businessId: string, assetKey: string | null = null) =>
    post<{ jobId: string }>(`/businesses/${businessId}/website/generate`, { assetKey }),
  /** Makes again only the photos of the website that could not be made; the content stays. */
  makePhotos: (businessId: string) => post<{ jobId: string }>(`/businesses/${businessId}/website/photos`),
  website: (id: string) => get<WebsiteDto>(`/websites/${id}`),
  /** A link to send the owner: the public address once published, otherwise a preview link that expires. */
  shareWebsite: (id: string) => post<ShareLinkDto>(`/websites/${id}/share`),
  /** Sending from the organization's WhatsApp Business number, when the server has it set up */
  whatsapp: () => get<WhatsAppSettingsDto>('/whatsapp'),
  sendWhatsApp: (id: string, b: { to: string; ownerName?: string | null }) =>
    post<WhatsAppMessageDto & { url: string; kind: 'published' | 'share' }>(`/websites/${id}/whatsapp`, b),
  whatsappTest: (to: string) => post<WhatsAppMessageDto>('/whatsapp/test', { to }),
  whatsappMessage: (id: string) => get<WhatsAppMessageDto>(`/whatsapp/messages/${id}`),
  businessWhatsApp: (businessId: string) => get<WhatsAppMessageDto[]>(`/businesses/${businessId}/whatsapp`),
  revokeShares: (id: string) => del(`/websites/${id}/share`),
  setSlug: (id: string, slug: string) => patch(`/websites/${id}`, { slug }),
  approve: (id: string, version: number) => post(`/websites/${id}/approve`, { version }),
  requestChanges: (id: string, note: string) => post(`/websites/${id}/request-changes`, { note }),
  publish: (id: string) => post<{ url: string }>(`/websites/${id}/publish`),
  unpublish: (id: string) => post(`/websites/${id}/unpublish`),
  publishing: () => get<PublishingDto>('/publishing'),

  users: () => get<AdminUser[]>('/admin/users'),
  createUser: (b: { name: string; email: string; password: string; role: Role }) => post('/admin/users', b),
  updateUser: (id: string, b: { role?: Role; active?: boolean }) => patch(`/admin/users/${id}`, b),
  queue: () => get<QueueDto>('/admin/queue'),
  usage: () => get<UsageDto[]>('/admin/usage'),
  audit: () => get<AuditDto[]>('/admin/audit'),

  // Quick leads: name and number when every recorder is busy
  leads: (f: { status?: LeadStatus; search?: string; event?: string } = {}) =>
    get<LeadDto[]>(`/leads${leadQuery(f)}`),
  /** The latest leads this person may see, for the quick page */
  latestLeads: (limit: number) => get<LeadDto[]>(`/leads?limit=${limit}`),
  leadsSummary: () => get<LeadsSummaryDto>('/leads/summary'),
  /** The address of the CSV download of the same leads */
  leadsCsvUrl: (f: { status?: LeadStatus; search?: string; event?: string } = {}) =>
    `/api/leads/export.csv${leadQuery(f)}`,
  saveLead: (b: {
    name: string;
    phone: string;
    event?: string | null;
    /** What to remember, as it was written */
    note?: string;
    source?: 'typed' | 'voice';
    /** The voice note it was said in, kept with the lead */
    noteId?: string | null;
    /** Heard with a doubt: marked for somebody to check */
    check?: boolean;
  }) => post<LeadSaveResult>('/leads', b),
  /**
   * A voice note heard as name and number, to fill the form. The audio is kept (noteId) for the lead;
   * the lead itself is saved only by saveLead. When voice is not available the error's details carry
   * the noteId too.
   */
  leadVoice: (audio: Blob, mimeType: string) =>
    post<LeadVoiceResult>(`/leads/voice?mimeType=${encodeURIComponent(mimeType)}`, audio),
  /** Removes a voice note never saved with a lead, audio included (Quick lead closed or Discard). */
  discardLeadVoice: (noteId: string, why: LeadDiscardReason) => del(`/leads/voice/${noteId}?why=${why}`),
  /** `note`: blank clears it */
  updateLead: (id: string, b: { status?: LeadStatus; name?: string; phone?: string; note?: string }) =>
    patch<LeadDto>(`/leads/${id}`, b),
  deleteLead: (id: string) => del(`/leads/${id}`),
  /** The organization's Quick lead link (administrators): null when there is none */
  quickLeadLink: () => get<{ link: QuickLeadLinkDto | null }>('/leads/quick-link').then((r) => r.link),
  /** Makes the link, or replaces it: the one before stops working at once */
  rotateQuickLeadLink: () => post<QuickLeadLinkDto>('/leads/quick-link'),
  disableQuickLeadLink: () => del('/leads/quick-link'),
  // Through the Quick lead link, without signing in: the token is the whole permission. A null token
  // is a device that opened the link before (/leads/new): its httpOnly cookie stands for the token.
  quickLink: (token: string) => get<QuickLinkInfoDto>(quickPath(token)),
  /** The link this device opened before, if it still works (401/404/410 otherwise) */
  quickDevice: () => get<QuickLinkInfoDto>(quickPath(null)),
  /** Forget this device: its cookie is removed; the link keeps working elsewhere */
  forgetQuickDevice: () => del(quickPath(null)),
  quickLinkVoice: (token: string | null, audio: Blob, mimeType: string) =>
    post<LeadVoiceResult>(`${quickPath(token)}/voice?mimeType=${encodeURIComponent(mimeType)}`, audio),
  quickLinkSave: (
    token: string | null,
    b: {
      name: string;
      phone: string;
      event?: string | null;
      note?: string;
      source?: 'typed' | 'voice';
      noteId?: string | null;
      check?: boolean;
      /** Never shown: a person leaves it empty */
      website?: string;
    },
  ) => post<DeviceLeadDto>(`${quickPath(token)}/leads`, b),
  /** The leads this device saved through the link, by the keys it was given */
  deviceLeads: (token: string | null, keys: string[]) =>
    post<{ leads: DeviceLeadDto[] }>(`${quickPath(token)}/saved`, { keys }).then((r) => r.leads),
  editDeviceLead: (token: string | null, b: { key: string; name?: string; phone?: string }) =>
    patch<DeviceLeadDto>(`${quickPath(token)}/saved`, b),
  deleteDeviceLead: (token: string | null, key: string) => post(`${quickPath(token)}/saved/delete`, { key }),
  quickLinkDiscard: (token: string | null, noteId: string, why: LeadDiscardReason) =>
    del(`${quickPath(token)}/voice/${noteId}?why=${why}`),
  startInterview: (id: string) => post<{ meetingId: string }>(`/leads/${id}/interview`),

  // Settings > AI accounts (administrators)
  aiAccounts: () => get<AiAccountsDto>('/admin/ai-accounts'),
  /** One very cheap call to the provider; at most once in 30 seconds per account */
  checkAiAccount: (provider: AiProvider) => post<AiAccountDto>(`/admin/ai-accounts/${provider}/check`),
};
export type Api = typeof api;

/** The Quick lead link's routes: by token, or (null) by this device's cookie */
function quickPath(token: string | null): string {
  return token === null ? '/quick/device' : `/quick/${encodeURIComponent(token)}`;
}

function leadQuery(f: Record<string, string | undefined>): string {
  const q = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1]));
  return q.size ? `?${q}` : '';
}
