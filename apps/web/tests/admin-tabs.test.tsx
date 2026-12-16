import type { MeetingsSummaryDto, SessionSummary, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Meetings } from '../src/pages/admin/Meetings.tsx';
import { Overview } from '../src/pages/admin/Overview.tsx';

// Overview and Meetings: counts at the top, and tabs kept in the address.

const meeting = (id: string, status: SessionSummary['status']): SessionSummary => ({
  id,
  title: `Visit ${id}`,
  status,
  createdAt: '2026-12-16T09:41:00.000Z',
  createdBy: 'Asha Mehta',
  ownerCount: 0,
});

const LIST = [
  meeting('a', 'REVIEW_READY'),
  meeting('b', 'COMPLETED'),
  meeting('c', 'COMPLETED'),
  meeting('d', 'TRANSCRIPTION_FAILED'),
  meeting('e', 'CANCELLED'),
];
const SUMMARY: MeetingsSummaryDto = {
  counts: { REVIEW_READY: 1, COMPLETED: 2, TRANSCRIPTION_FAILED: 1, CANCELLED: 1 },
  names: [
    { businessId: 'b1', sessionId: 'b', businessName: 'Nayna Joshi Khakhra', ownerName: 'Nayna Joshi' },
  ],
  websites: [
    {
      websiteId: 'w1',
      businessId: 'b2',
      status: 'AWAITING_REVIEW',
      businessName: 'Shree Khodiyar Dairy',
      ownerName: 'Bhavesh Patel',
    },
  ],
};

let at = '';
function Where() {
  const l = useLocation();
  at = `${l.pathname}${l.search}`;
  return null;
}

const show = (path: string, element: ReactNode, role: UserDto['role'] = 'ADMIN') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/admin" element={element} />
            <Route path="/admin/meetings" element={element} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

const rows = () => screen.getByRole('tabpanel').querySelectorAll('.list li');

beforeEach(() => {
  vi.spyOn(api, 'meetings').mockResolvedValue(LIST);
  vi.spyOn(api, 'meetingsSummary').mockResolvedValue(SUMMARY);
  vi.spyOn(api, 'features').mockResolvedValue({ stt: {}, text: {}, image: {} } as never);
  vi.spyOn(api, 'queue').mockResolvedValue({ failed: [] } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('Meetings: counts per tab from the server, All first, and a tab kept in the address', async () => {
  show('/admin/meetings', <Meetings />);
  const tabs = await screen.findByRole('tablist', { name: 'Meetings by state' });
  await screen.findByText('Visit a');
  expect(
    within(tabs)
      .getAllByRole('tab')
      .map((t) => t.textContent),
  ).toEqual(['All5', 'Review transcript1', 'Processing0', 'Websites ready2', 'Failed1', 'Cancelled1']);
  expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe('All5');
  expect(rows()).toHaveLength(5);
  expect(screen.getByText('All meetings of your organization')).toBeTruthy();

  await userEvent.click(within(tabs).getByRole('tab', { name: /Websites ready/ }));
  expect(at).toBe('/admin/meetings?tab=ready');
  expect(rows()).toHaveLength(2);

  // A card opens its tab; the failed card is tinted while something failed.
  const failedCard = screen.getByRole('button', { name: 'Failed: 1. Show them' });
  expect(failedCard.className).toContain('bad');
  await userEvent.click(failedCard);
  expect(at).toBe('/admin/meetings?tab=failed');
  expect(screen.getByRole('button', { name: 'Failed: 1. Show them' }).className).toContain('on');
  expect(screen.getByRole('tabpanel').textContent).toContain('Visit d');

  // Empty tab: a calm line.
  await userEvent.click(within(tabs).getByRole('tab', { name: /Processing/ }));
  expect(screen.getByRole('tabpanel').textContent).toContain('Nothing here.');
});

it('Meetings: opens the tab in the address, and the search filters within it', async () => {
  const search = vi.mocked(api.meetings);
  show('/admin/meetings?tab=ready', <Meetings />);
  await screen.findByText('Visit b');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Websites ready2');
  search.mockResolvedValue([meeting('b', 'COMPLETED'), meeting('a', 'REVIEW_READY')]);
  await userEvent.type(screen.getByLabelText('Search meetings'), 'khodiyar');
  await vi.waitFor(() => expect(search).toHaveBeenLastCalledWith('khodiyar'));
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  // While searching, the counts are of what was found.
  expect(screen.getByRole('tab', { name: /Review transcript/ }).textContent).toBe('Review transcript1');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Websites ready1');
});

it('tabs move with the arrow keys, Home and End', async () => {
  show('/admin/meetings', <Meetings />);
  await screen.findByText('Visit a');
  screen.getByRole('tab', { name: /^All/ }).focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Review transcript/ }));
  expect(at).toBe('/admin/meetings?tab=review');
  await userEvent.keyboard('{End}');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Cancelled1');
  await userEvent.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('All5');
  await userEvent.keyboard('{ArrowLeft}{Home}');
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: /^All/ }));
  // Only the selected tab is in the tab order.
  expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toHaveLength(1);
});

it('Overview: All first and shown by default, then a tab per kind of work', async () => {
  show('/admin', <Overview />);
  const tabs = await screen.findByRole('tablist', { name: 'What needs attention' });
  await screen.findAllByText('Visit a');
  expect(
    within(tabs)
      .getAllByRole('tab')
      .map((t) => t.textContent),
  ).toEqual([
    'All4',
    'Transcripts to review1',
    'Names to confirm1',
    'Websites to review1',
    'Failed work1',
    'Recent meetings5',
  ]);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('All4');
  // No card stands for All, so none is marked.
  expect(
    screen.getAllByRole('button', { name: /Show them/ }).filter((b) => b.className.includes(' on')),
  ).toEqual([]);
  // The groups in order, each with its rows; a meeting row opens the meeting's admin page.
  const groups = within(screen.getByRole('tabpanel')).getAllByRole('region');
  expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
    'Transcripts to review',
    'Names to confirm',
    'Websites to review',
    'Failed work',
    'Recent meetings',
  ]);
  expect(
    within(groups[0]!)
      .getByRole('link', { name: /Visit a/ })
      .getAttribute('href'),
  ).toBe('/admin/meetings/a');
  expect(within(groups[0]!).getByRole('link', { name: 'Meeting details' }).getAttribute('href')).toBe(
    '/admin/meetings/a',
  );
  // Five recent meetings fit; no "See all" for them.
  expect(screen.queryByRole('button', { name: /See all/ })).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Names to confirm: 1. Show them' }));
  expect(at).toBe('/admin?tab=names');
  expect(screen.getByText('Approval waits until a person has confirmed the business name.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Nayna Joshi Khakhra' }).getAttribute('href')).toBe(
    '/admin/businesses/b1',
  );
  expect(screen.getByRole('link', { name: 'Confirm name' }).getAttribute('href')).toBe(
    '/admin/businesses/b1#name',
  );

  await userEvent.click(screen.getByRole('tab', { name: /Websites to review/ }));
  expect(screen.getByRole('link', { name: 'Shree Khodiyar Dairy' }).getAttribute('href')).toBe(
    '/admin/businesses/b2',
  );
  expect(screen.getByRole('link', { name: 'Open preview' }).getAttribute('href')).toBe('/admin/websites/w1');

  await userEvent.click(screen.getByRole('tab', { name: /Failed work/ }));
  expect(screen.getByRole('tabpanel').textContent).toContain('Visit d');
  expect(await screen.findByText('No background work has failed.')).toBeTruthy();

  // Older addresses keep working.
  cleanup();
  show('/admin?tab=transcripts', <Overview />);
  await screen.findByText('Visit a');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Transcripts to review1');
});

it('Overview: a group longer than five rows leads to its tab', async () => {
  vi.mocked(api.meetings).mockResolvedValue(
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => meeting(id, 'COMPLETED')),
  );
  vi.mocked(api.meetingsSummary).mockResolvedValue({ counts: { COMPLETED: 7 }, names: [], websites: [] });
  show('/admin', <Overview />);
  await screen.findByText('Visit a');
  const recent = screen.getByRole('region', { name: 'Recent meetings' });
  expect(recent.querySelectorAll('.list li')).toHaveLength(5);
  await userEvent.click(within(recent).getByRole('button', { name: 'See all 7' }));
  expect(at).toBe('/admin?tab=recent');
});

it('Overview: calm lines when nothing waits', async () => {
  vi.mocked(api.meetings).mockResolvedValue([meeting('b', 'COMPLETED')]);
  vi.mocked(api.meetingsSummary).mockResolvedValue({ counts: { COMPLETED: 1 }, names: [], websites: [] });
  show('/admin', <Overview />, 'OPERATOR');
  await screen.findByText('Visit b');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('All0');
  // Only the recent meetings are shown under All.
  expect(
    within(screen.getByRole('tabpanel'))
      .getAllByRole('region')
      .map((g) => g.getAttribute('aria-label')),
  ).toEqual(['Recent meetings']);
  expect(screen.getByText(/your meetings/)).toBeTruthy();
  await userEvent.click(screen.getByRole('tab', { name: /Websites to review/ }));
  expect(screen.getByText('No website is waiting for a decision.')).toBeTruthy();
  const failed = screen.getByRole('button', { name: 'Failed work: 0. Show them' });
  expect(failed.className).not.toContain('bad');
  expect(failed.className).toContain('clear');

  cleanup();
  vi.mocked(api.meetings).mockResolvedValue([]);
  vi.mocked(api.meetingsSummary).mockResolvedValue({ counts: {}, names: [], websites: [] });
  show('/admin', <Overview />);
  expect(
    await screen.findByText('Nothing needs you right now. Record a meeting to get started.'),
  ).toBeTruthy();
});
