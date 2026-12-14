import type { JobDto, JobItemDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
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
  status: 'COMPLETED',
  createdAt: new Date().toISOString(),
  createdBy: 'U',
  ownerCount: 3,
  consentConfirmed: true,
  submittedAt: new Date().toISOString(),
  errorMessage: null,
  recordings: [],
  latestJobId: 'j1',
  transcript: null,
} as unknown as SessionDto;

const item = (n: number, status: JobItemDto['status'], businessId: string | null): JobItemDto => ({
  id: `i${n}`,
  sequence: n,
  ownerName: null,
  businessName: null,
  businessId,
  status,
  stage: null,
  error: null,
  warnings: [],
});
const card = (n: number, name: string, site: boolean) =>
  ({
    ownerId: `o${n}`,
    businessId: `b${n}`,
    sequence: n,
    ownerName: null,
    contactNumber: null,
    businessName: name,
    industry: null,
    description: null,
    reviewRequired: false,
    flags: [],
    website: site
      ? {
          id: `w${n}`,
          status: 'AWAITING_REVIEW',
          slug: 's',
          version: 1,
          approvedVersion: null,
          publishedVersion: null,
        }
      : null,
  }) as ResultCard;

let items: JobItemDto[];
let cards: ResultCard[];

beforeEach(() => {
  // The small website pictures measure their width; jsdom has no layout.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(api, 'meeting').mockResolvedValue(meeting);
  vi.spyOn(api, 'job').mockImplementation(
    async () => ({ id: 'j1', kind: 'MEETING', status: 'COMPLETED', stage: null, items }) as unknown as JobDto,
  );
  vi.spyOn(api, 'results').mockImplementation(
    async () => ({ cards, unassigned: [] }) as unknown as ResultsDto,
  );
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
            <Route path="/" element={<p>Start page</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

it('shows the business owner only the owners that became a website', async () => {
  items = [item(1, 'SKIPPED', null), item(2, 'COMPLETED', 'b2'), item(3, 'FAILED', 'b3')];
  cards = [card(2, 'Prime Engineering', true), card(3, 'Mehta Textiles', false)];
  open();
  expect(await screen.findByRole('heading', { name: 'Prime Engineering' })).toBeTruthy();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.queryByText(/Owner \d|No business was described|Not ready yet|Mehta Textiles/)).toBeNull();
});

it('says calmly when no website could be made from the recording', async () => {
  items = [item(1, 'SKIPPED', null), item(2, 'SKIPPED', null)];
  cards = [];
  meeting.recordings = [{ id: 'r1', audioAvailable: true } as never];
  open();
  expect(
    await screen.findByRole('heading', { name: 'We could not make a website from this recording.' }),
  ).toBeTruthy();
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByText(/Owner \d|No business was described/)).toBeNull();
});

it('offers the business owner nothing to retry or inspect when a run failed', async () => {
  meeting.status = 'PARTIALLY_COMPLETED';
  items = [item(1, 'FAILED', 'b1'), item(2, 'COMPLETED', 'b2')];
  cards = [card(1, 'Mehta Textiles', false), card(2, 'Prime Engineering', true)];
  open();
  expect(await screen.findByRole('heading', { name: 'Prime Engineering' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Details' })).toBeNull();
  expect(screen.queryByText(/Not assigned to anyone/)).toBeNull();
  meeting.status = 'COMPLETED';
});

it('says it without a recording when the meeting came from typed text', async () => {
  items = [item(1, 'SKIPPED', null)];
  cards = [];
  meeting.recordings = [];
  open();
  expect(await screen.findByRole('heading', { name: 'We could not make a website from this.' })).toBeTruthy();
  expect(screen.queryByText(/recording/)).toBeNull();
});

it('leads the business owner away from a discarded recording', async () => {
  meeting.status = 'CANCELLED';
  items = [];
  cards = [];
  open();
  expect(await screen.findByText('Start page')).toBeTruthy();
  meeting.status = 'COMPLETED';
});
