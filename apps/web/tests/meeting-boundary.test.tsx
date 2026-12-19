import type { JobDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClientLayout } from '../src/layouts/ClientLayout.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage, NewMeeting } from '../src/pages/Meeting.tsx';

// The client meeting page, inside the layout and its error boundary as the app shows it, for the
// payloads the server sends in every state: typed and recorded, old shapes without the newer optional
// fields and new ones with all of them, websites with and without demo software, missing details.

const TEXT =
  'My name is Ramesh Patel, phone 9876543210. My business is Prime Engineering in Ahmedabad, we make CNC machines.';

/** As GET /api/meeting-sessions/:id answers, taken from a seeded server. */
function meeting(status: string, { recorded = false, old = false } = {}): SessionDto {
  const s: Record<string, unknown> = {
    id: 'm1',
    title: 'Typed 2026-12-17 05:27',
    status,
    createdAt: '2026-12-17T05:27:01.084Z',
    createdBy: 'Repro',
    ownerCount: 1,
    consentConfirmed: recorded,
    submittedAt: '2026-12-17T05:27:01.380Z',
    errorMessage: null,
    recordings: recorded
      ? [
          {
            id: 'r1',
            status: 'TRANSCRIBED',
            durationSeconds: 8.04,
            sizeBytes: 62171,
            receivedParts: 3,
            audioAvailable: true,
          },
        ]
      : [],
    transcript: {
      version: 1,
      revision: 1,
      originalText: TEXT,
      reviewedText: TEXT,
      liveEdited: false,
      language: recorded ? 'gu' : null,
      provider: recorded ? 'fake-stt/fake-1' : 'typed',
      submitted: !['REVIEW_READY'].includes(status),
      sections: [
        {
          start: 0,
          end: TEXT.length,
          kind: 'owner',
          source: 'automatic',
          warnings: [],
          confirmed: !recorded,
          confidence: 0.9,
        },
      ],
      segments: recorded
        ? [{ seq: 0, startMs: 0, endMs: 8040, text: TEXT, isInterim: false, speaker: null }]
        : [],
    },
    latestJobId: 'j1',
  };
  if (!old) {
    Object.assign(s, {
      jobRunning: ['SUBMITTED', 'PROCESSING'].includes(status),
      businesses: [
        {
          name: 'Prime Engineering',
          area: 'Ahmedabad',
          provisional: false,
          owner: 'Ramesh Patel',
          mobile: null,
        },
      ],
      failure: status.endsWith('FAILED') ? { reason: 'The AI service did not answer.', action: null } : null,
      autoSubmitBlocked:
        status === 'REVIEW_READY'
          ? { code: 'OWNERS_UNCLEAR', message: 'Check where each owner begins.' }
          : null,
      transcriptionStage: null,
      audio: recorded ? [{ id: 'r1', durationSeconds: 8.04 }] : [],
    });
  }
  return s as unknown as SessionDto;
}

const job = (status: string, items = true) =>
  ({
    id: 'j1',
    kind: 'MEETING',
    status,
    stage: status === 'COMPLETED' ? 'AWAITING_REVIEW' : 'EXTRACTING_OWNER_DATA',
    progress: status === 'COMPLETED' ? 100 : 40,
    attempts: 1,
    error: null,
    canRetry: false,
    items: items
      ? [
          {
            id: 'i1',
            sequence: 1,
            ownerName: 'Ramesh Patel',
            businessName: 'Prime Engineering',
            businessId: 'b1',
            status: 'COMPLETED',
            stage: 'AWAITING_REVIEW',
            error: null,
            warnings: [],
          },
        ]
      : [],
  }) as unknown as JobDto;

const card = (extra: Partial<ResultCard> & { website?: ResultCard['website'] } = {}) =>
  ({
    ownerId: 'o1',
    businessId: 'b1',
    sequence: 1,
    ownerName: 'Ramesh Patel',
    contactNumber: null,
    businessName: 'Prime Engineering',
    industry: null,
    description: 'CNC machines',
    reviewRequired: false,
    flags: [],
    website: {
      id: 'w1',
      status: 'AWAITING_REVIEW',
      slug: 'prime-engineering',
      version: 1,
      approvedVersion: null,
      publishedVersion: null,
      demo: false,
    },
    ...extra,
  }) as ResultCard;

const CARDS: Record<string, ResultCard[]> = {
  none: [],
  site: [card()],
  demo: [card({ website: { ...card().website!, demo: true } })],
  ask: [card({ askSoftware: true })],
  missing: [
    card({
      website: null,
      missing: [{ field: 'description', question: 'What does the business sell or make?' }],
      heard: 'My name is Ramesh',
    }),
  ],
  generating: [card({ website: null, generating: true })],
  unmade: [card({ website: { ...card().website!, version: 0 } })],
};

const STATUSES = [
  'IDLE',
  'RECORDING',
  'FINALIZING_AUDIO',
  'TRANSCRIPTION_FINALIZATION',
  'TRANSCRIPTION_FAILED',
  'REVIEW_READY',
  'SUBMITTED',
  'PROCESSING',
  'PROCESSING_FAILED',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'CANCELLED',
];

let failures: unknown[] = [];

beforeEach(() => {
  failures = [];
  const error = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).startsWith('This page could not be shown')) failures.push(args[1]);
    else error(...args);
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, 'whatsapp').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'Repro', role: 'ADMIN', organization: 'Org' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route element={<ClientLayout />}>
              <Route path="/" element={<NewMeeting />} />
              <Route path="/meetings/:id" element={<MeetingPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

const settle = () => new Promise((r) => setTimeout(r, 60));

/** Results are only asked for once a meeting was submitted; before that one shape is enough. */
const OUTCOME = ['SUBMITTED', 'PROCESSING', 'PROCESSING_FAILED', 'PARTIALLY_COMPLETED', 'COMPLETED'];

for (const status of STATUSES) {
  for (const recorded of [false, true]) {
    for (const old of [false, true]) {
      for (const [shape, cards] of Object.entries(OUTCOME.includes(status) ? CARDS : { none: [] })) {
        // Whether the transcript is checked before websites are made matters only while it waits.
        for (const review of status === 'REVIEW_READY' ? [false, true] : [true]) {
          it(`shows ${status}, ${recorded ? 'recorded' : 'typed'}, ${old ? 'old' : 'new'} payload, ${shape} results, review ${review}`, async () => {
            vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: review });
            vi.spyOn(api, 'meeting').mockResolvedValue(meeting(status, { recorded, old }));
            vi.spyOn(api, 'job').mockResolvedValue(
              job(status === 'COMPLETED' ? 'COMPLETED' : 'RUNNING', shape !== 'none'),
            );
            vi.spyOn(api, 'results').mockResolvedValue({
              sessionId: 'm1',
              title: 't',
              status,
              jobId: 'j1',
              cards,
              unassigned: [],
            } as unknown as ResultsDto);
            open();
            await screen.findByText(/Let’s Grow Your Business, Hand in Hand/);
            await settle();
            await settle();
            expect(failures).toEqual([]);
            expect(screen.queryByText(/could not be shown/)).toBeNull();
          });
        }
      }
    }
  }
}
