import type {
  JobDto,
  JobItemDto,
  ResultCard,
  ResultsDto,
  SessionDto,
  UserDto,
  WebsiteDto,
} from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';
import { Website, WebsiteApp } from '../src/pages/Website.tsx';

const meeting = {
  id: 'm1',
  title: 'Meeting',
  status: 'COMPLETED',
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

const item = (n: number): JobItemDto => ({
  id: `i${n}`,
  sequence: n,
  ownerName: null,
  businessName: null,
  businessId: `b${n}`,
  status: 'COMPLETED',
  stage: null,
  error: null,
  warnings: [],
});
const card = (n: number, name: string, demo?: boolean) =>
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
    website: {
      id: `w${n}`,
      status: 'AWAITING_REVIEW',
      slug: 's',
      version: 1,
      approvedVersion: null,
      publishedVersion: null,
      ...(demo !== undefined && { demo }),
    },
  }) as ResultCard;
const site = (demo: boolean) =>
  ({
    id: 'w1',
    status: 'AWAITING_REVIEW',
    slug: 's',
    version: 2,
    approvedVersion: null,
    publishedVersion: null,
    demo,
    businessId: 'b1',
    businessName: 'Mahisagar Dairy',
    sessionId: 'm1',
    pages: [],
    templateKey: null,
    assets: [],
    blockers: [],
    warnings: [],
    suggested: [],
    contentStale: false,
    reviewNote: null,
    approvedAt: null,
    publishedAt: null,
    publicUrl: null,
    activeJobId: null,
  }) as WebsiteDto;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(api, 'meeting').mockResolvedValue(meeting);
  vi.spyOn(api, 'job').mockResolvedValue({
    id: 'j1',
    kind: 'MEETING',
    status: 'COMPLETED',
    stage: null,
    items: [item(1), item(2), item(3)],
  } as unknown as JobDto);
  vi.spyOn(api, 'results').mockResolvedValue({
    cards: [
      card(1, 'Mahisagar Dairy', true),
      card(2, 'Shree Ganesh Electricals', false),
      card(3, 'Old Site'),
    ],
    unassigned: [],
  } as unknown as ResultsDto);
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wrap = (path: string, routes: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>{routes}</Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

it('offers the demo software on a result only when the website has one', async () => {
  wrap('/meetings/m1', <Route path="/meetings/:id" element={<MeetingPage />} />);
  expect(await screen.findByRole('heading', { name: 'Mahisagar Dairy' })).toBeTruthy();
  const links = screen.getAllByRole('link', { name: 'View demo software' });
  expect(links).toHaveLength(1);
  expect(links[0]!.getAttribute('href')).toBe('/websites/w1/app');
  // Websites without a demo, and those made before demos existed, look as before.
  expect(screen.getAllByRole('link', { name: 'Open website' })).toHaveLength(3);
  // Nothing about the classification is shown to the owner.
  expect(screen.queryByText(/software need|confidence|requirement/i)).toBeNull();
});

it('lets the owner move between the website and its demo software', async () => {
  vi.spyOn(api, 'website').mockResolvedValue(site(true));
  wrap(
    '/websites/w1',
    <>
      <Route path="/websites/:id" element={<Website />} />
      <Route path="/websites/:id/app" element={<WebsiteApp />} />
    </>,
  );
  const link = await screen.findByRole('link', { name: 'View demo software' });
  expect(link.getAttribute('href')).toBe('/websites/w1/app');
  link.click();
  const frame = await screen.findByTitle('Demo software');
  expect(frame.getAttribute('src')).toBe('/api/websites/w1/preview/app/dashboard');
  expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
  expect(screen.getByRole('link', { name: 'Back to the website' }).getAttribute('href')).toBe('/websites/w1');
});

it('shows no demo button for a website without one, and leads back from its demo address', async () => {
  vi.spyOn(api, 'website').mockResolvedValue(site(false));
  wrap(
    '/websites/w1/app',
    <>
      <Route path="/websites/:id" element={<Website />} />
      <Route path="/websites/:id/app" element={<WebsiteApp />} />
    </>,
  );
  expect(await screen.findByTitle('Website preview')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'View demo software' })).toBeNull();
  expect(screen.queryByTitle('Demo software')).toBeNull();
});
