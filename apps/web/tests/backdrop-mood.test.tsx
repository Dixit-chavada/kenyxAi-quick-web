import { suggestSections, type SessionDto, type UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClientLayout } from '../src/layouts/ClientLayout.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

// The lines and dots beside the orb move with the background's mood. A meeting opened straight into the
// generating screen (from the admin panel, a link or a reload) has no recording before it, and its
// background stood still.

const TEXT = 'My name is Amit. My business is ABC Industries.';
let server: SessionDto;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route element={<ClientLayout />}>
              <Route path="/meetings/:id" element={<MeetingPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

const mood = () => document.querySelector('canvas.backdrop')?.getAttribute('data-mood');

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  server = {
    id: 'm1',
    title: 'Meeting',
    status: 'REVIEW_READY',
    createdAt: new Date().toISOString(),
    createdBy: 'U',
    ownerCount: 0,
    consentConfirmed: true,
    submittedAt: null,
    errorMessage: null,
    recordings: [],
    latestJobId: null,
    transcript: {
      version: 1,
      revision: 1,
      originalText: TEXT,
      reviewedText: TEXT,
      liveEdited: false,
      language: 'en',
      provider: 'x',
      submitted: false,
      sections: suggestSections(TEXT),
      segments: [],
    },
  } as SessionDto;
  vi.spyOn(api, 'meeting').mockImplementation(async () => structuredClone(server));
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('works behind the orb of a transcript sent on by itself, opened directly', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  open();
  expect(await screen.findByRole('heading', { name: 'Generating' })).toBeTruthy();
  expect(screen.getByRole('listitem', { current: 'step' }).textContent).toBe('Analyzing');
  await waitFor(() => expect(mood()).toBe('work'));
});

it('works behind the orb of a meeting opened while it is analyzed', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: true });
  server.status = 'SUBMITTED';
  open();
  expect(await screen.findByRole('heading', { name: 'Generating' })).toBeTruthy();
  await waitFor(() => expect(mood()).toBe('work'));
});

it('stays still while a person checks the transcript, and after the orb is gone', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: true });
  open();
  expect(await screen.findByRole('dialog', { name: 'Check your text' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Generating' })).toBeNull();
  expect(mood()).toBe('still');
});
