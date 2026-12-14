import type { SessionDto, UserDto, WebsiteDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClientLayout } from '../src/layouts/ClientLayout.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';
import { Website } from '../src/pages/Website.tsx';

const meeting = {
  id: 'm1',
  title: 'Two owners',
  status: 'IDLE',
  createdAt: new Date().toISOString(),
  createdBy: 'U',
  ownerCount: 0,
  consentConfirmed: false,
  submittedAt: null,
  errorMessage: null,
  recordings: [],
  latestJobId: null,
  transcript: null,
} as unknown as SessionDto;

const website = {
  id: 'w1',
  status: 'AWAITING_REVIEW',
  slug: 'abc',
  version: 1,
  approvedVersion: null,
  publishedVersion: null,
  businessId: 'b1',
  businessName: 'ABC Valves',
  sessionId: 'm1',
  pages: [],
  templateKey: null,
  assets: [],
  blockers: [],
  warnings: [],
  contentStale: false,
  reviewNote: null,
  approvedAt: null,
  publishedAt: null,
  publicUrl: null,
  activeJobId: null,
} as unknown as WebsiteDto;

let client: QueryClient;
const open = (path: string) =>
  render(
    <QueryClientProvider client={client}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<ClientLayout />}>
              <Route path="/meetings/:id" element={<MeetingPage />} />
              <Route path="/websites/:id" element={<Website />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(api, 'meeting').mockImplementation(async () => structuredClone(meeting));
  vi.spyOn(api, 'website').mockImplementation(async () => structuredClone(website));
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The background reads what the page loaded; it must not take part in the page's requests.
it('keeps a meeting loading after it is asked for again', async () => {
  open('/meetings/m1');
  await screen.findByRole('heading', { level: 1, name: 'Let’s Build Something Bigger Together.' });
  await act(() => client.invalidateQueries({ queryKey: ['meeting', 'm1'] }));
  expect(api.meeting).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(['meeting', 'm1'])?.status).toBe('success');
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(/Connection lost/)).toBeNull();
  expect(screen.getByText('Two owners')).toBeTruthy();
});

it('keeps a website loading after it is asked for again', async () => {
  open('/websites/w1');
  await screen.findByRole('heading', { name: 'ABC Valves' });
  await act(() => client.invalidateQueries({ queryKey: ['website', 'w1'] }));
  expect(api.website).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(['website', 'w1'])?.status).toBe('success');
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(/Connection lost/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'ABC Valves' })).toBeTruthy();
});

it('shows the last known state beside a lost connection, until a request succeeds', async () => {
  open('/meetings/m1');
  await screen.findByText('Two owners');
  vi.mocked(api.meeting).mockRejectedValueOnce(new Error('offline'));
  await act(() => client.refetchQueries({ queryKey: ['meeting', 'm1'] }));
  expect(await screen.findByText('Connection lost. Trying again…')).toBeTruthy();
  expect(screen.getByText('Two owners')).toBeTruthy();
  await act(() => client.refetchQueries({ queryKey: ['meeting', 'm1'] }));
  await waitFor(() => expect(screen.queryByText(/Connection lost/)).toBeNull());
});
