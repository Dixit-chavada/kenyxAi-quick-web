import type { JobDto, JobItemDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  ownerCount: 1,
  consentConfirmed: true,
  submittedAt: new Date().toISOString(),
  errorMessage: null,
  recordings: [],
  latestJobId: 'j1',
  transcript: null,
} as unknown as SessionDto;
const item = (status: JobItemDto['status'], businessId: string | null): JobItemDto => ({
  id: 'i1',
  sequence: 1,
  ownerName: null,
  businessName: null,
  businessId,
  status,
  stage: null,
  error: null,
  warnings: [],
});
const QUESTION = 'What does the business sell or make?';
const HEARD =
  'Contact number 9361023 1. And mera family chhe jemaa work kare chhe ane mare ek website banavi chhe…';
const base = {
  ownerId: 'o1',
  businessId: 'b1',
  sequence: 1,
  ownerName: null,
  contactNumber: null,
  businessName: null,
  industry: null,
  description: null,
  reviewRequired: true,
  flags: [],
  website: null,
} as ResultCard;
const asking: ResultCard = { ...base, missing: [{ field: 'description', question: QUESTION }], heard: HEARD };
const making: ResultCard = { ...base, businessName: 'General Store', generating: true };
const made: ResultCard = {
  ...base,
  businessName: 'General Store',
  website: {
    id: 'w1',
    status: 'AWAITING_REVIEW',
    slug: 's',
    version: 1,
    approvedVersion: null,
    publishedVersion: null,
    demo: true,
  },
};

let items: JobItemDto[];
let cards: ResultCard[];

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
  items = [item('COMPLETED_WITH_WARNINGS', 'b1')];
  cards = [asking];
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

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'OPERATOR' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
const dialog = () => screen.queryByRole('dialog', { name: 'A few details are missing' });

it('asks only the missing detail, in plain words with the owner’s own, and makes the website', async () => {
  const add = vi.spyOn(api, 'addDetails').mockImplementation(async () => {
    cards = [making];
    return { jobId: 'w-job' };
  });
  show();
  const box = await screen.findByRole('dialog', { name: 'A few details are missing' });
  expect(box.textContent).toContain('Contact number 9361023 1.');
  // One question, nothing else: no name, phone or place, and nothing internal for the owner to read
  expect(screen.getAllByRole('textbox')).toHaveLength(1);
  expect(box.textContent).not.toMatch(/\bAI\b|confidence|skipped|evidence|not sure/i);
  expect(box.textContent).not.toMatch(/business name|phone number|address/i);
  const go = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  await userEvent.type(
    screen.getByRole('textbox', { name: QUESTION }),
    'Sells groceries and household items',
  );
  expect(go.disabled).toBe(false);
  await userEvent.click(go);
  expect(add).toHaveBeenCalledWith('b1', { description: 'Sells groceries and household items' });
  await waitFor(() => expect(dialog()).toBeNull());
  expect(await screen.findByRole('heading', { name: 'Making your website' })).toBeTruthy();
  expect(screen.getByText(/Making the website/)).toBeTruthy();

  // Once it is made, the website is shown as every other
  cards = [made];
  expect(await screen.findByRole('link', { name: 'Open website' }, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View demo software' })).toBeTruthy();
});

it('closed, the meeting keeps waiting and the question can be opened again', async () => {
  const add = vi.spyOn(api, 'addDetails');
  show();
  await screen.findByRole('dialog', { name: 'A few details are missing' });
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(dialog()).toBeNull();
  expect(add).not.toHaveBeenCalled();
  expect(await screen.findByRole('heading', { name: 'A few details are missing' })).toBeTruthy();
  expect(screen.getByText('Add them to make the website.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Add details' }));
  expect(await screen.findByRole('dialog', { name: 'A few details are missing' })).toBeTruthy();
});

it('says why nothing could be made and offers to edit the text', async () => {
  items = [item('SKIPPED', null)];
  cards = [];
  const revise = vi.spyOn(api, 'revise').mockResolvedValue(undefined as never);
  show();
  expect(await screen.findByRole('heading', { name: 'We could not make a website from this.' })).toBeTruthy();
  expect(screen.getByText(/We did not hear what the business does/)).toBeTruthy();
  expect(dialog()).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Edit the text' }));
  expect(revise).toHaveBeenCalledWith('m1');
});
