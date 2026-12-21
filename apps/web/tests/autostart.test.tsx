import { suggestSections, type SessionDto, type UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

const TEXT = 'My name is Amit. My business is ABC Industries.';
let server: SessionDto;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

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

const review = () => screen.findByRole('button', { name: 'Submit & Generate Websites' });

it('goes on to the websites by itself when no check is wanted', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  open();
  expect(await screen.findByRole('heading', { name: 'Generating' })).toBeTruthy();
  expect(screen.getByRole('listitem', { current: 'step' }).textContent).toBe('Analyzing');
  expect(screen.queryByRole('button', { name: 'Submit & Generate Websites' })).toBeNull();
});

it('opens the text in a window when a check is wanted, not the whole review', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: true });
  open();
  expect(await screen.findByRole('dialog', { name: 'Check your text' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Submit & Generate Websites' })).toBeNull();
});

it('shows the review, and why, when the server needs a person', async () => {
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  server.autoSubmitBlocked = { code: 'NO_BUSINESS_NAME', message: 'The business name was not heard.' };
  open();
  expect(await review()).toBeTruthy();
  expect(screen.getByText('The business name was not heard.')).toBeTruthy();
});
