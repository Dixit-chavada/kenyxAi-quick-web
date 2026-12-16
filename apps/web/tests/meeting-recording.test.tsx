import type { FeaturesDto, SessionDto, SessionStatus, TranscriptDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingEntry } from '../src/pages/admin/MeetingEntry.tsx';

// The admin meeting page shows the meeting's audio and its transcript, open, in every state.

const GUJARATI = 'મારું નામ રાહુલ પટેલ છે. મારી કંપની રાજકોટમાં છે.';
const LATIN = 'Maru naam Rahul Patel chhe. Mari company Rajkotma chhe.';

const transcript = (t: Partial<TranscriptDto> = {}): TranscriptDto => ({
  version: 1,
  revision: 3,
  originalText: GUJARATI,
  reviewedText: LATIN,
  liveEdited: false,
  language: 'gu',
  provider: 'openai',
  submitted: false,
  sections: [],
  segments: [],
  ...t,
});

const stored = { id: 'r1', status: 'TRANSCRIBED', durationSeconds: 95, sizeBytes: 1, receivedParts: 2 };

const session = (status: SessionStatus, s: Partial<SessionDto> = {}): SessionDto => ({
  id: 'm1',
  title: 'Meeting, 16 Dec 2026, 12:28 pm',
  status,
  createdAt: '2026-12-16T06:58:00.000Z',
  createdBy: 'Asha Mehta',
  ownerCount: 0,
  businesses: [],
  failure: null,
  consentConfirmed: true,
  submittedAt: null,
  errorMessage: null,
  recordings: [{ ...stored, audioAvailable: true }],
  transcript: transcript(),
  latestJobId: null,
  ...s,
});

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/admin/meetings/m1']}>
          <Routes>
            <Route path="/admin/meetings/:id" element={<MeetingEntry />} />
            <Route path="/meetings/:id" element={<p>Review screen</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

const region = () => screen.findByRole('region', { name: 'Recording and transcript' });

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'features').mockResolvedValue({
    limits: { recordingRetentionDays: 30 },
  } as FeaturesDto);
  vi.spyOn(api, 'results').mockResolvedValue({
    sessionId: 'm1',
    title: 't',
    status: 'COMPLETED',
    jobId: null,
    cards: [],
    unassigned: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('waiting for review: plays the audio, shows the draft transcript open and leads to the review', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('REVIEW_READY', {
      transcript: transcript({ sections: [{ start: 0, end: 27, kind: 'owner' } as never] }),
    }),
  );
  show();
  const box = await region();
  const player = within(box).getByRole('group', { name: 'Recording' });
  const audio = player.querySelector('audio')!;
  expect(audio.getAttribute('preload')).toBe('none');
  expect(audio.getAttribute('src')).toBe('/api/recordings/r1/audio');
  expect(within(player).getByText('00:00 / 01:35')).toBeTruthy();
  expect(within(player).getByRole('slider', { name: 'Position in recording' })).toBeTruthy();
  const speed = within(player).getByRole('button', { name: /Playback speed 1x/ });
  await userEvent.click(speed);
  expect(speed.textContent).toBe('1.5x');
  expect(audio.playbackRate).toBe(1.5);

  expect(within(box).getByRole('heading', { name: 'Transcript waiting for review' })).toBeTruthy();
  expect(within(box).getByRole('heading', { name: 'Owner 1' })).toBeTruthy();
  expect(box.textContent).toContain('Maru naam Rahul Patel chhe.');
  expect(
    within(box).getByRole('heading', { name: 'As first recognised, in the original wording' }),
  ).toBeTruthy();
  expect(box.textContent).toContain(GUJARATI);
  // Open, not folded away.
  expect(box.closest('details')).toBeNull();
  await userEvent.click(within(box).getByRole('link', { name: 'Review transcript' }));
  expect(await screen.findByText('Review screen')).toBeTruthy();
});

it('play and pause the recording', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  });
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('COMPLETED', { submittedAt: '2026-12-16T07:10:00.000Z' }),
  );
  show();
  const box = await region();
  await userEvent.click(within(box).getByRole('button', { name: 'Play recording' }));
  expect(play).toHaveBeenCalledTimes(1);
  await userEvent.click(within(box).getByRole('button', { name: 'Pause recording' }));
  expect(within(box).getByRole('button', { name: 'Play recording' })).toBeTruthy();
  // Finished: the transcript in English letters, and revising starts here.
  expect(within(box).getByRole('heading', { name: 'Transcript, in English letters' })).toBeTruthy();
  expect(within(box).getByRole('button', { name: 'Revise the transcript' })).toBeTruthy();
});

it('transcription failed: the player with the reason, no transcript', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('TRANSCRIPTION_FAILED', {
      transcript: transcript({ originalText: '', reviewedText: '' }),
      failure: { reason: 'The transcription service (OpenAI) did not accept the API key.', action: null },
    }),
  );
  show();
  const box = await region();
  expect(within(box).getByRole('group', { name: 'Recording' })).toBeTruthy();
  expect(within(box).queryByRole('heading', { name: /Transcript/ })).toBeNull();
  expect(within(box).getByText('No transcript: the transcription did not finish.')).toBeTruthy();
  expect(screen.getByText('The transcription service (OpenAI) did not accept the API key.')).toBeTruthy();
});

it('typed meeting: the text alone, saying there is no recording', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('COMPLETED', {
      title: 'Typed 2026-12-16 13:30',
      recordings: [],
      transcript: transcript({ originalText: LATIN, provider: 'typed' }),
    }),
  );
  show();
  const box = await region();
  expect(within(box).queryByRole('group', { name: /Recording/ })).toBeNull();
  expect(within(box).getByText('Typed meeting: there is no recording.')).toBeTruthy();
  expect(within(box).getByRole('heading', { name: 'Typed text' })).toBeTruthy();
  // Same text both ways: shown once.
  expect(within(box).queryByRole('heading', { name: /As first recognised/ })).toBeNull();
});

it('cancelled: says the audio and draft were deleted on cancel', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('CANCELLED', {
      recordings: [{ ...stored, status: 'PURGED', audioAvailable: false }],
      transcript: null,
    }),
  );
  show();
  const box = await region();
  expect(within(box).queryByRole('group', { name: /Recording/ })).toBeNull();
  expect(box.textContent).toContain(
    'the audio and the draft transcript were deleted when the meeting was cancelled',
  );
});

it('audio removed later: the transcript stays, with how long audio is kept', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('COMPLETED', { recordings: [{ ...stored, status: 'PURGED', audioAvailable: false }] }),
  );
  show();
  const box = await region();
  expect(
    await within(box).findByText(/Audio deleted: recordings are kept for 30 days\. The transcript stays\./),
  ).toBeTruthy();
  expect(box.textContent).toContain('Maru naam Rahul Patel chhe.');
});

it('while recording: the live text so far and the current step', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue(
    session('RECORDING', {
      recordings: [{ ...stored, status: 'UPLOADING', audioAvailable: false }],
      transcript: transcript({
        originalText: '',
        reviewedText: '',
        segments: [
          { seq: 0, startMs: 0, endMs: 1, text: 'Maru naam', isInterim: true, speaker: null },
          { seq: 1, startMs: 1, endMs: 2, text: 'Rahul Patel chhe.', isInterim: true, speaker: null },
        ],
      }),
    }),
  );
  show();
  const box = await region();
  expect(box.textContent).toContain('Recording…');
  expect(within(box).getByRole('heading', { name: 'Live transcript so far' })).toBeTruthy();
  expect(box.textContent).toContain('Maru naam Rahul Patel chhe.');
});

it('deleting the audio removes the player without a reload', async () => {
  const meeting = vi
    .spyOn(api, 'meeting')
    .mockResolvedValue(session('COMPLETED', { submittedAt: '2026-12-16T07:10:00.000Z' }));
  vi.spyOn(api, 'deleteAudio').mockImplementation(async () => {
    meeting.mockResolvedValue(
      session('COMPLETED', {
        submittedAt: '2026-12-16T07:10:00.000Z',
        recordings: [{ ...stored, status: 'PURGED', audioAvailable: false }],
      }),
    );
    return undefined as never;
  });
  show();
  const box = await region();
  expect(within(box).getByRole('group', { name: 'Recording' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Delete audio' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete audio' }));
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Recording' })).toBeNull());
  expect(screen.queryByRole('button', { name: 'Delete audio' })).toBeNull();
  expect((await region()).textContent).toContain('The transcript stays.');
});
