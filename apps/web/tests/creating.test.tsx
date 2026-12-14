import type { JobDto, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

const meeting = {
  id: 'm1',
  title: 'Meeting',
  status: 'PROCESSING',
  createdAt: new Date().toISOString(),
  createdBy: 'U',
  ownerCount: 2,
  consentConfirmed: true,
  submittedAt: new Date().toISOString(),
  errorMessage: null,
  recordings: [],
  latestJobId: 'j1',
  transcript: null,
} as unknown as SessionDto;

const job = {
  id: 'j1',
  kind: 'MEETING',
  status: 'RUNNING',
  stage: 'GENERATING_IMAGES',
  progress: 60,
  attempts: 1,
  error: null,
  canRetry: false,
  items: [
    {
      id: 'i1',
      sequence: 1,
      ownerName: 'Rahul',
      businessName: 'AK Computer Service Center',
      businessId: 'b1',
      status: 'RUNNING',
      stage: 'GENERATING_IMAGES',
      error: null,
      warnings: [],
    },
  ],
} as JobDto;

beforeEach(() => {
  vi.spyOn(api, 'meeting').mockResolvedValue(meeting);
  vi.spyOn(api, 'job').mockResolvedValue(job);
  vi.spyOn(api, 'results').mockResolvedValue({ cards: [], unassigned: [] } as unknown as ResultsDto);
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows the orb, the real stage and the three steps while the websites are created', async () => {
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
  const box = await screen.findByRole('region', { name: 'Meeting' });
  expect(screen.getByRole('heading', { name: 'Generating' })).toBeTruthy();
  // The real stage in plain words, and the three steps with the current one marked
  expect(await screen.findByText('Creating images')).toBeTruthy();
  const steps = screen
    .getAllByRole('listitem')
    .map((li) => [li.textContent, li.getAttribute('aria-current')]);
  expect(steps).toEqual([
    ['Listening', null],
    ['Analyzing', null],
    ['Building your website', 'step'],
  ]);
  expect(screen.getByText('Hang tight — we’re shaping what you told us into a plan.')).toBeTruthy();
  // Nothing about the owners, counts or time, and no way to stop that would not really stop
  expect(box.textContent).not.toMatch(/AK Computer|ready|come back|Owner/);
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
});
