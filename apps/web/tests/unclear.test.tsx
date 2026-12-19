import type { JobDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

const now = new Date().toISOString();
const meeting = {
  id: 'm1',
  title: 'Meeting',
  status: 'COMPLETED',
  createdAt: now,
  createdBy: 'U',
  ownerCount: 1,
  consentConfirmed: true,
  submittedAt: now,
  errorMessage: null,
  recordings: [],
  latestJobId: 'j1',
  transcript: null,
} as unknown as SessionDto;
const clip = { recordingId: 'r1', startMs: 1000, endMs: 6000 };
const base = {
  ownerId: 'o1',
  businessId: 'b1',
  sequence: 1,
  ownerName: 'Asha',
  contactNumber: null,
  businessName: 'Bhala Imitation',
  industry: null,
  description: null,
  reviewRequired: true,
  flags: [],
  website: null,
} as ResultCard;
const held: ResultCard = {
  ...base,
  held: true,
  unclear: [
    {
      id: 'business_name',
      about: 'business_name',
      heard: 'Bhala Imitation',
      choices: ['Vimal Creation'],
      clip,
    },
    { id: 'contact_number', about: 'contact_number', heard: '98765 4321', choices: [], clip: null },
  ],
};

let cards: ResultCard[];
const played: string[] = [];

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  played.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'Audio',
    class {
      onended: (() => void) | null = null;
      constructor(private src: string) {}
      async play() {
        played.push(this.src);
      }
      pause() {
        played.push('stopped');
      }
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  cards = [held];
  vi.spyOn(api, 'meeting').mockResolvedValue(meeting);
  vi.spyOn(api, 'job').mockImplementation(
    async () =>
      ({ id: 'j1', kind: 'MEETING', status: 'COMPLETED', stage: null, items: [] }) as unknown as JobDto,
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
const dialog = () => screen.findByRole('dialog', { name: 'Please check what we heard' });

it('asks at once, plays only that part, and goes on with the corrected text', async () => {
  const answer = vi.spyOn(api, 'answerUnclear').mockResolvedValue({ jobId: 'j2' });
  const user = userEvent.setup();
  show();
  await dialog();
  await user.click(screen.getByRole('button', { name: 'Play: Business name' }));
  expect(played).toEqual(['/api/recordings/r1/clip?from=1000&to=6000']);
  await user.click(screen.getByRole('button', { name: 'Stop: Business name' }));
  expect(played.at(-1)).toBe('stopped');
  // Without its audio a part is still asked, only without the button.
  expect(screen.queryByRole('button', { name: 'Play: Mobile number' })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Vimal Creation' }));
  const name = screen.getByRole('textbox', { name: 'Business name' });
  expect(name).toHaveProperty('value', 'Vimal Creation');
  const number = screen.getByRole('textbox', { name: 'Mobile number' });
  await user.clear(number);
  await user.paste('98765 432101');
  expect(number).toHaveProperty('value', '');
  expect(screen.getByRole('alert').textContent).toBe('A mobile number has 10 digits.');
  await user.type(number, '98765 432');
  await user.click(screen.getByRole('button', { name: 'Save and continue' }));
  expect(screen.getByRole('alert').textContent).toMatch(/all 10 digits/);
  expect(answer).not.toHaveBeenCalled();
  await user.type(number, '10');
  cards = [{ ...base, businessName: 'Vimal Creation', generating: true }];
  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(answer).toHaveBeenCalledWith('b1', {
      business_name: 'Vimal Creation',
      contact_number: '98765 43210',
    }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('leaves everything as heard in one step', async () => {
  const answer = vi.spyOn(api, 'answerUnclear').mockResolvedValue({ jobId: 'j2' });
  show();
  await dialog();
  cards = [{ ...base, generating: true }];
  await userEvent.click(screen.getByRole('button', { name: 'Leave as heard' }));
  await waitFor(() => expect(answer).toHaveBeenCalledWith('b1', undefined));
});

it('closed, it can be opened again with what was typed, also after a reload', async () => {
  const user = userEvent.setup();
  const first = show();
  await dialog();
  const name = screen.getByRole('textbox', { name: 'Business name' });
  await user.clear(name);
  await user.type(name, 'Vrinda Creation');
  await user.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(await screen.findByRole('button', { name: 'Check now' }));
  await dialog();
  expect(screen.getByRole('textbox', { name: 'Business name' })).toHaveProperty('value', 'Vrinda Creation');
  first.unmount();
  show();
  await dialog();
  expect(screen.getByRole('textbox', { name: 'Business name' })).toHaveProperty('value', 'Vrinda Creation');
});

it('keeps what was typed when saving fails', async () => {
  vi.spyOn(api, 'answerUnclear').mockRejectedValue(new Error('offline'));
  show();
  await dialog();
  await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it('offers the website that was not started, and never asks about a clear interview', async () => {
  const generate = vi.spyOn(api, 'generate').mockResolvedValue({ jobId: 'j2' });
  cards = [{ ...base, canMake: true }];
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Make the website' }));
  expect(generate).toHaveBeenCalledWith('b1');
  expect(screen.queryByRole('dialog')).toBeNull();
});
