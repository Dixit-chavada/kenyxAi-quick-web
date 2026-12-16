import type { JobDto, JobItemDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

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
const card = (n: number, name: string, extra: Partial<ResultCard> = {}) =>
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
      demo: false,
    },
    ...extra,
  }) as ResultCard;
const results = (cards: ResultCard[]) => ({ cards, unassigned: [] }) as unknown as ResultsDto;
const meetingJob = {
  id: 'j1',
  kind: 'MEETING',
  status: 'COMPLETED',
  stage: null,
  items: [item(1), item(2)],
} as unknown as JobDto;

beforeEach(() => {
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
  vi.spyOn(api, 'meeting').mockResolvedValue(meeting);
  vi.spyOn(api, 'job').mockResolvedValue(meetingJob);
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (role: UserDto['role'] = 'OPERATOR') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
const question = () => screen.queryByRole('dialog', { name: 'What should we make for this business?' });

it('does not ask when every interview was clear, and the results look as before', async () => {
  vi.spyOn(api, 'results').mockResolvedValue(results([card(1, 'Mahisagar Dairy'), card(2, 'Prime')]));
  const choose = vi.spyOn(api, 'chooseSoftware');
  show();
  expect(await screen.findByRole('heading', { name: 'Mahisagar Dairy' })).toBeTruthy();
  expect(question()).toBeNull();
  expect(screen.getAllByRole('link', { name: 'Open website' })).toHaveLength(2);
  expect(choose).not.toHaveBeenCalled();
});

it('asks once when unclear, in neutral words, and making demo software uses the answer', async () => {
  const answered = results([card(1, 'Mahisagar Dairy'), card(2, 'Prime')]);
  const made = results([
    card(1, 'Mahisagar Dairy', {
      website: { ...card(1, '').website!, version: 2, demo: true },
    }),
    card(2, 'Prime'),
  ]);
  const list = vi
    .spyOn(api, 'results')
    .mockResolvedValue(results([card(1, 'Mahisagar Dairy', { askSoftware: true }), card(2, 'Prime')]));
  const choose = vi.spyOn(api, 'chooseSoftware').mockImplementation(async () => {
    list.mockResolvedValue(answered);
    return { jobId: 'd1' };
  });
  show();
  const dialog = await screen.findByRole('dialog', { name: 'What should we make for this business?' });
  expect(dialog.textContent).toContain('Mahisagar Dairy');
  // Nothing internal is shown: the owner may be looking at the screen.
  expect(dialog.textContent).not.toMatch(/confidence|unsure|\bAI\b|not sure|evidence/i);
  const go = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  expect(screen.getByRole('radio', { name: 'Website only' })).toBeTruthy();
  await userEvent.click(screen.getByRole('radio', { name: 'Website and demo software' }));
  expect(go.disabled).toBe(false);

  // The demo job runs, then the card offers the demo.
  const job = vi.spyOn(api, 'job').mockImplementation(async (id: string) => {
    if (id !== 'd1') return meetingJob;
    // Done: the results now say the website has demo software.
    list.mockResolvedValue(made);
    return { id: 'd1', kind: 'DEMO', status: 'COMPLETED', items: [] } as unknown as JobDto;
  });
  await userEvent.click(go);
  expect(choose).toHaveBeenCalledWith('b1', 'both');
  await waitFor(() => expect(question()).toBeNull());
  await waitFor(() => expect(job).toHaveBeenCalledWith('d1'));
  expect(await screen.findByRole('link', { name: 'View demo software' })).toBeTruthy();
  expect(choose).toHaveBeenCalledTimes(1);
});

it('keeps the website only when that is chosen, and never asks again', async () => {
  const list = vi
    .spyOn(api, 'results')
    .mockResolvedValue(results([card(1, 'Mahisagar Dairy', { askSoftware: true })]));
  const choose = vi.spyOn(api, 'chooseSoftware').mockImplementation(async () => {
    list.mockResolvedValue(results([card(1, 'Mahisagar Dairy')]));
    return { jobId: null };
  });
  show('ADMIN');
  await screen.findByRole('dialog', { name: 'What should we make for this business?' });
  await userEvent.click(screen.getByRole('radio', { name: 'Website only' }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(choose).toHaveBeenCalledWith('b1', 'website');
  await waitFor(() => expect(question()).toBeNull());
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(question()).toBeNull();
  expect(screen.queryByText('Making the demo software…')).toBeNull();
});

it('goes away when someone else already answered', async () => {
  const list = vi
    .spyOn(api, 'results')
    .mockResolvedValue(results([card(1, 'Mahisagar Dairy', { askSoftware: true })]));
  vi.spyOn(api, 'chooseSoftware').mockImplementation(async () => {
    list.mockResolvedValue(results([card(1, 'Mahisagar Dairy')]));
    throw new ApiError(409, 'ALREADY_ANSWERED', 'This has already been decided for this business.');
  });
  show();
  await screen.findByRole('dialog', { name: 'What should we make for this business?' });
  await userEvent.click(screen.getByRole('radio', { name: 'Website only' }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(question()).toBeNull());
});
