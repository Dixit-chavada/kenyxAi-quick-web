import type { AiAccountDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminLayout } from '../src/layouts/AdminLayout.tsx';
import { api, ApiError } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Settings } from '../src/pages/admin/Settings.tsx';

const account = (over: Partial<AiAccountDto> = {}): AiAccountDto => ({
  provider: 'openai',
  name: 'OpenAI',
  configured: true,
  keyHint: 'sk-…WXYZ',
  status: 'working',
  statusNote: 'Answered normally.',
  statusAt: '2026-12-17T09:00:00.000Z',
  statusFrom: 'check',
  lastCheckedAt: '2026-12-17T09:00:00.000Z',
  checkAvailableAt: null,
  limits: null,
  uses: ['Turning recordings and voice notes into text', 'Photos for the websites'],
  hasAdminKey: false,
  spend: { source: 'estimate', monthToDate: 3.2, last30Days: 4.5, asOf: '2026-12-17T09:00:00.000Z' },
  spendNote: null,
  alert: null,
  ...over,
});

let accounts: AiAccountDto[];

const show = (path: string, role: UserDto['role'] = 'ADMIN') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'Asha Mehta', role, organization: 'Kenyx' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<h1>Overview page</h1>} />
              <Route path="settings" element={<Settings />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  sessionStorage.clear();
  accounts = [
    account(),
    account({
      provider: 'anthropic',
      name: 'Anthropic',
      keyHint: null,
      configured: false,
      status: 'not_configured',
      statusNote: "Add ANTHROPIC_API_KEY to the server's .env file.",
      statusAt: null,
      statusFrom: null,
      lastCheckedAt: null,
      uses: ['Writing the websites and the demo software'],
      spend: null,
    }),
  ];
  vi.spyOn(api, 'aiAccounts').mockImplementation(async () => ({ accounts: structuredClone(accounts) }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows a card for each AI account: its status first, then uses, masked key and spend', async () => {
  show('/admin/settings');
  const openai = await screen.findByRole('article', { name: 'OpenAI' });
  expect(within(openai).getByText('Working: credit available')).toBeTruthy();
  expect(within(openai).getByText('sk-…WXYZ')).toBeTruthy();
  expect(within(openai).getByText('Photos for the websites')).toBeTruthy();
  expect(within(openai).getByText('$3.20')).toBeTruthy();
  expect(within(openai).getByText(/Estimated from this app’s usage/)).toBeTruthy();
  // Only checking: nothing to enter about credit.
  expect(within(openai).queryByText(/About left/)).toBeNull();
  expect(within(openai).queryByRole('textbox')).toBeNull();
  expect(within(openai).queryByRole('spinbutton')).toBeNull();
  const anthropic = screen.getByRole('article', { name: 'Anthropic' });
  expect(within(anthropic).getByText('Not set up: no key on the server')).toBeTruthy();
  expect(within(anthropic).getByRole('button', { name: 'Check Anthropic now' })).toHaveProperty(
    'disabled',
    true,
  );
  // Settings is in the navigation for administrators.
  expect(screen.getByRole('navigation', { name: 'Admin' }).textContent).toContain('Settings');
});

it('checks an account now and shows the answer, also when it was checked a moment ago', async () => {
  const check = vi.spyOn(api, 'checkAiAccount').mockImplementation(async () => {
    accounts[0] = account({
      status: 'no_credit',
      statusNote: 'Out of credit, or a spending limit was reached.',
    });
    return accounts[0];
  });
  show('/admin/settings');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Check OpenAI now' }));
  expect(check).toHaveBeenCalledWith('openai');
  const openai = screen.getByRole('article', { name: 'OpenAI' });
  await waitFor(() =>
    expect(within(openai).getByText('Out of credit: add credit at platform.openai.com')).toBeTruthy(),
  );
  expect(within(openai).getByRole('link', { name: /Open OpenAI billing/ })).toBeTruthy();

  check.mockRejectedValue(
    new ApiError(429, 'CHECK_TOO_SOON', 'OpenAI was checked a moment ago. Please wait half a minute.'),
  );
  await user.click(screen.getByRole('button', { name: 'Check OpenAI now' }));
  expect(await screen.findByText(/checked a moment ago/)).toBeTruthy();
});

it('shows the rate limits only when the provider reported them', async () => {
  accounts[0] = account({
    limits: {
      at: '2026-12-17T09:00:00.000Z',
      requests: { limit: 3000, remaining: 2999, resetAt: null },
      tokens: null,
    },
  });
  show('/admin/settings');
  const openai = await screen.findByRole('article', { name: 'OpenAI' });
  expect(within(openai).getByText('Limits now')).toBeTruthy();
  expect(within(openai).getByText('2,999 of 3,000 left')).toBeTruthy();
  expect(within(openai).queryByText('Tokens')).toBeNull();
  expect(within(screen.getByRole('article', { name: 'Anthropic' })).queryByText('Limits now')).toBeNull();
});

it('warns administrators on every admin page until the message is hidden', async () => {
  accounts[0] = account({
    status: 'no_credit',
    alert: {
      level: 'bad',
      message: 'OpenAI is out of credit. Photos and voice to text stop until credit is added.',
    },
  });
  show('/admin');
  const banner = await screen.findByRole('alert');
  expect(banner.textContent).toContain('OpenAI is out of credit');
  expect(within(banner).getByRole('link', { name: 'Open AI accounts' }).getAttribute('href')).toBe(
    '/admin/settings',
  );
  await userEvent.setup().click(within(banner).getByRole('button', { name: 'Hide this message' }));
  expect(screen.queryByRole('alert')).toBeNull();
  cleanup();
  // Hidden for the rest of the session, until the message changes.
  show('/admin');
  await screen.findByText('Overview page');
  await waitFor(() => expect(api.aiAccounts).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says when an account is busy, and shows nothing to people who are not administrators', async () => {
  accounts[0] = account({
    status: 'rate_limited',
    alert: { level: 'warn', message: 'OpenAI is getting too many requests.' },
  });
  show('/admin');
  expect((await screen.findByRole('status')).textContent).toContain('OpenAI is getting too many requests.');
  cleanup();
  vi.mocked(api.aiAccounts).mockClear();
  show('/admin', 'OPERATOR');
  await screen.findByText('Overview page');
  expect(api.aiAccounts).not.toHaveBeenCalled();
  expect(screen.getByRole('navigation', { name: 'Admin' }).textContent).not.toContain('Settings');
});
