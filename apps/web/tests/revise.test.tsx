import type { SessionDto, SessionStatus, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingEntry } from '../src/pages/admin/MeetingEntry.tsx';

// The admin meeting page offers "Revise the transcript" only when the server will accept it.

const session = (status: SessionStatus, jobRunning = false): SessionDto => ({
  id: 'm1',
  title: 'Meeting, 13 Dec 2026, 6:37 am',
  status,
  createdAt: '2026-12-13T01:07:00.000Z',
  createdBy: 'Dixit',
  ownerCount: 0,
  businesses: [],
  failure: null,
  consentConfirmed: true,
  submittedAt: '2026-12-13T01:20:00.000Z',
  errorMessage: null,
  recordings: [],
  transcript: {
    version: 1,
    revision: 1,
    originalText: 'My name is Rahul Patel.',
    reviewedText: 'My name is Rahul Patel.',
    liveEdited: false,
    language: 'en',
    provider: null,
    submitted: true,
    sections: [],
    segments: [],
  },
  latestJobId: null,
  jobRunning,
});

const show = (s: SessionDto) => {
  vi.spyOn(api, 'meeting').mockResolvedValue(s);
  vi.spyOn(api, 'results').mockResolvedValue({
    sessionId: s.id,
    title: s.title,
    status: s.status,
    jobId: null,
    cards: [],
    unassigned: [],
  });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/admin/meetings/m1']}>
          <Routes>
            <Route path="/admin/meetings/:id" element={<MeetingEntry />} />
            <Route path="/meetings/:id" element={<p>Meeting screen</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
};

const button = () => screen.findByRole<HTMLButtonElement>('button', { name: 'Revise the transcript' });

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(['PROCESSING_FAILED', 'PARTIALLY_COMPLETED', 'COMPLETED'] as const)(
  'revises a %s meeting and opens the new version on the meeting screen',
  async (status) => {
    const revise = vi.spyOn(api, 'revise').mockResolvedValue({ ok: true });
    show(session(status));
    const b = await button();
    expect(b.disabled).toBe(false);
    fireEvent.click(b);
    fireEvent.click(screen.getByRole('button', { name: 'Open a new version' }));
    expect(await screen.findByText('Meeting screen')).toBeTruthy();
    expect(revise).toHaveBeenCalledWith('m1');
  },
);

it('does not offer revising while the websites are still being made, and says why', async () => {
  const revise = vi.spyOn(api, 'revise');
  show(session('PROCESSING'));
  expect((await button()).disabled).toBe(true);
  expect(screen.getByText(/still being made\. Wait until they are finished/)).toBeTruthy();
  fireEvent.click(await button());
  expect(screen.queryByRole('button', { name: 'Open a new version' })).toBeNull();
  expect(revise).not.toHaveBeenCalled();
});

it('does not offer revising a failed meeting while a job of it is queued again', async () => {
  show(session('PROCESSING_FAILED', true));
  expect((await button()).disabled).toBe(true);
  expect(screen.getByText(/still being made/)).toBeTruthy();
});

it('points to the meeting when a new version is already open', async () => {
  show(session('REVIEW_READY'));
  expect((await button()).disabled).toBe(true);
  expect(screen.getByText(/already open for editing\. Open the meeting/)).toBeTruthy();
});

it('shows the server’s plain reason when the meeting moved on meanwhile', async () => {
  vi.spyOn(api, 'revise').mockRejectedValue(
    new ApiError(
      409,
      'INVALID_STATE',
      'The websites of this meeting are still being made. Wait until they are finished, then revise the transcript.',
    ),
  );
  show(session('PROCESSING_FAILED'));
  fireEvent.click(await button());
  fireEvent.click(screen.getByRole('button', { name: 'Open a new version' }));
  expect(await screen.findByText(/Wait until they are finished/)).toBeTruthy();
});
