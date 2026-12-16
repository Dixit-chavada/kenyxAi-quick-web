import type { SessionDto, SessionSummary, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PageBoundary } from '../src/layouts/Session.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingEntry } from '../src/pages/admin/MeetingEntry.tsx';
import { Meetings } from '../src/pages/admin/Meetings.tsx';

const at = '2026-12-16T09:41:00.000Z';
const meeting = (m: Partial<SessionSummary>): SessionSummary => ({
  id: 'm1',
  title: 'Meeting, 16 Dec 2026, 3:11 pm',
  status: 'COMPLETED',
  createdAt: at,
  createdBy: 'Dixit',
  ownerCount: 0,
  ...m,
});

const show = (path: string, element: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <PageBoundary>
            <Routes>
              <Route path="/admin/meetings" element={element} />
              <Route path="/admin/meetings/:id" element={element} />
            </Routes>
          </PageBoundary>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('names the businesses heard in place of a date, with their places, and keeps the date below', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({
      ownerCount: 4,
      // As an earlier server sent them: no owner or number yet.
      businesses: [
        { name: 'Mahisagar Dairy', area: 'Lunawada', provisional: false },
        { name: 'Rahul Patel Engineering', area: null, provisional: true },
        { name: 'ABC Industries', area: 'Surat', provisional: false },
        { name: 'Desai Tiles', area: 'Morbi', provisional: false },
      ],
    }),
  ]);
  show('/admin/meetings', <Meetings />);
  const link = await screen.findByRole('link', { name: /Mahisagar Dairy/ });
  const names = [...link.querySelectorAll('.list-business')].map((n) => n.textContent);
  expect(names).toEqual(['Mahisagar Dairy', 'Rahul Patel Engineeringname not confirmed', 'ABC Industries']);
  expect(link.textContent).toContain('Lunawada');
  expect(link.textContent).toContain('and 1 more owner');
  // The date title gives way; the date itself stays.
  expect(link.textContent).not.toContain('Meeting, 16 Dec');
  expect(link.textContent).toMatch(/16 Dec 2026.*Dixit · 4\u00a0owners/);
});

it('shows each owner with business name, owner name, mobile number and place', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({
      ownerCount: 1,
      businesses: [
        {
          name: 'Shree Khodiyar Dairy',
          area: 'Lunawada, Mahisagar',
          provisional: false,
          owner: 'Bhavesh Patel',
          mobile: '+91 98250 12345',
          mobileUnsure: false,
        },
      ],
    }),
  ]);
  show('/admin/meetings', <Meetings />);
  const link = await screen.findByRole('link', { name: /Shree Khodiyar Dairy/ });
  const owner = link.querySelector('.list-owners.lead .list-owner')!;
  expect(owner.querySelector('.list-business')!.textContent).toBe('Shree Khodiyar Dairy');
  expect(owner.querySelector('.list-who')!.textContent).toBe(
    'Bhavesh Patel · +91 98250 12345 · Lunawada, Mahisagar',
  );
  expect(link.querySelector('.list-tag')).toBeNull();
  expect(link.querySelector('strong')).toBeNull();
  expect(link.textContent).toMatch(/16 Dec 2026.*Dixit · 1\u00a0owner/);
});

it('lists several owners, marking a number to check and a name not confirmed', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({
      title: 'Typed 2026-12-16 13:30',
      ownerCount: 3,
      businesses: [
        {
          name: 'Chavda Steel Fabrication',
          area: 'Metoda GIDC, Rajkot',
          provisional: false,
          owner: 'Kiran Chavda',
          mobile: '+91 97240 55511',
          mobileUnsure: false,
        },
        {
          name: 'Rathod Namkeen',
          area: 'Jamnagar',
          provisional: true,
          owner: 'Jignesh Rathod',
          mobile: '98250 123',
          mobileUnsure: true,
        },
        {
          name: null,
          area: 'Bhuj',
          provisional: false,
          owner: 'Hetal Shah',
          mobile: null,
          mobileUnsure: false,
        },
      ],
    }),
  ]);
  show('/admin/meetings', <Meetings />);
  const link = await screen.findByRole('link', { name: /Chavda Steel/ });
  const rows = [...link.querySelectorAll('.list-owner')];
  expect(rows.map((r) => r.querySelector('.list-business')!.textContent)).toEqual([
    'Chavda Steel Fabrication',
    'Rathod Namkeenname not confirmed',
    'Business name not heard',
  ]);
  expect(rows.map((r) => r.querySelector('.list-who')!.textContent)).toEqual([
    'Kiran Chavda · +91 97240 55511 · Metoda GIDC, Rajkot',
    'Jignesh Rathod · 98250 123check · Jamnagar',
    'Hetal Shah · Bhuj',
  ]);
  const check = rows[1]!.querySelector('.list-mobile .list-tag.list-check')!;
  expect(check.getAttribute('title')).toMatch(/incomplete or misheard/);
  // A number is one piece that does not break apart on a phone; the owners stack under each other.
  expect(rows[0]!.querySelector('.list-mobile')!.textContent).toBe('+91 97240 55511');
  expect(link.querySelector('.list-main > .list-owners.lead')).toBeTruthy();
});

it('keeps a title a person typed, with the owners below it', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({
      title: 'Visit to the dairy',
      businesses: [
        {
          name: 'Mahisagar Dairy',
          area: 'Lunawada',
          provisional: false,
          owner: 'Bhavesh Patel',
          mobile: '+91 98250 12345',
          mobileUnsure: false,
        },
      ],
    }),
  ]);
  show('/admin/meetings', <Meetings />);
  const link = await screen.findByRole('link', { name: /Visit to the dairy/ });
  expect(link.querySelector('strong')!.textContent).toBe('Visit to the dairy');
  expect(link.querySelector('.list-owners')!.className).toBe('list-owners');
  expect(link.textContent).toContain('Mahisagar Dairy');
  expect(link.textContent).toContain('Bhavesh Patel · +91 98250 12345 · Lunawada');
});

it('searches by name, business or number', async () => {
  const meetings = vi.spyOn(api, 'meetings').mockResolvedValue([]);
  show('/admin/meetings', <Meetings />);
  const box = await screen.findByPlaceholderText('Search by name, business or number');
  expect(box.getAttribute('aria-label')).toBe('Search meetings');
  expect(meetings).toHaveBeenCalledWith('');
});

it('keeps the title when no business was heard, or the server sends none', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({ id: 'a', title: 'Typed 2026-12-14 09:08', businesses: [] }),
    meeting({ id: 'b', title: 'Meeting, 15 Dec 2026, 1:00 pm' }),
  ]);
  show('/admin/meetings', <Meetings />);
  expect(await screen.findByText('Typed 2026-12-14 09:08')).toBeTruthy();
  expect(screen.getByText('Meeting, 15 Dec 2026, 1:00 pm')).toBeTruthy();
});

it('plays a stored recording from the row, one at a time, without opening the meeting', async () => {
  const played: HTMLMediaElement[] = [];
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    played.push(this);
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  });
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({ id: 'a', title: 'Visit to the dairy', audio: [{ id: 'r1', durationSeconds: 135 }] }),
    meeting({ id: 'b', title: 'Visit to the tiles', audio: [{ id: 'r2', durationSeconds: 61 }] }),
    meeting({ id: 'c', title: 'Typed 2026-12-14 09:08', audio: [] }),
    meeting({ id: 'd', title: 'From an earlier server' }),
  ]);
  show('/admin/meetings', <Meetings />);
  const first = await screen.findByRole('button', { name: 'Play recording of Visit to the dairy' });
  const second = screen.getByRole('button', { name: 'Play recording of Visit to the tiles' });
  // Only meetings with stored audio have the control, and nothing is fetched before it is pressed.
  expect(screen.getAllByRole('button', { name: /recording of/ })).toHaveLength(2);
  const audios = [...document.querySelectorAll('audio')];
  expect(audios.map((a) => a.getAttribute('preload'))).toEqual(['none', 'none']);
  expect(audios[0]!.getAttribute('src')).toBe('/api/recordings/r1/audio');
  expect(first.textContent).toBe('02:15');
  // Not inside the row's link, so pressing it does not navigate.
  expect(first.closest('a')).toBeNull();
  expect(first.closest('li')!.querySelector('a')!.getAttribute('href')).toBe('/admin/meetings/a');

  await userEvent.click(first);
  expect(played).toEqual([audios[0]]);
  expect(screen.getByRole('button', { name: 'Pause recording of Visit to the dairy' })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1, name: 'Meetings' })).toBeTruthy();

  // Starting another pauses the first.
  await userEvent.click(second);
  expect(audios[0]!.paused).toBe(true);
  expect(screen.getByRole('button', { name: 'Play recording of Visit to the dairy' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Pause recording of Visit to the tiles' })).toBeTruthy();

  // Keyboard: Enter on the focused control pauses it.
  screen.getByRole('button', { name: 'Pause recording of Visit to the tiles' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Play recording of Visit to the tiles' })).toBeTruthy();
});

it('says on the row why a meeting failed', async () => {
  vi.spyOn(api, 'meetings').mockResolvedValue([
    meeting({
      status: 'PROCESSING_FAILED',
      failure: {
        reason: 'The AI service (Claude) has no credit left.',
        action: 'Add credit to the Anthropic account, then try again.',
      },
    }),
  ]);
  show('/admin/meetings', <Meetings />);
  const reason = await screen.findByText('The AI service (Claude) has no credit left.');
  expect(reason.className).toBe('list-failure');
  expect(screen.getByText('Processing failed')).toBeTruthy();
});

it('gives the whole reason and what to do on the meeting page, next to Try again', async () => {
  vi.spyOn(api, 'meeting').mockResolvedValue({
    ...meeting({
      status: 'TRANSCRIPTION_FAILED',
      businesses: [],
      failure: {
        reason: 'The transcription service (OpenAI) did not accept the API key.',
        action: 'Ask an administrator to check the API key in the server settings, then try again.',
      },
    }),
    consentConfirmed: true,
    submittedAt: null,
    errorMessage: 'OpenAI rejected the configured credentials. Ask an administrator to check the API key.',
    recordings: [],
    transcript: null,
    latestJobId: null,
  } as SessionDto);
  show('/admin/meetings/m1', <MeetingEntry />);
  expect(await screen.findByText('Why it failed')).toBeTruthy();
  expect(screen.getByText('The transcription service (OpenAI) did not accept the API key.')).toBeTruthy();
  expect(screen.getByText(/What to do: Ask an administrator/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  // Explained once, not also in the provider's words.
  expect(screen.queryByText(/rejected the configured credentials/)).toBeNull();
});

it('writes what broke a page to the console', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const Broken = () => {
    throw new Error('requirements.niceToHave is undefined');
  };
  show('/admin/meetings', <Broken />);
  expect(await screen.findByText(/This page could not be shown/)).toBeTruthy();
  expect(
    logged.mock.calls.some(
      ([first, error]) =>
        first === 'This page could not be shown:' &&
        error instanceof Error &&
        /niceToHave/.test(error.message),
    ),
  ).toBe(true);
});
