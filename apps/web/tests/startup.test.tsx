import type { BusinessDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Business } from '../src/pages/admin/Business.tsx';

const empty = {
  description: null,
  industry: null,
  business_history: null,
  products_services: [],
  target_customers: [],
  locations: [],
  service_areas: [],
  differentiators: [],
  process_details: [],
  website_preferences: [],
  social_links: [],
};

let business: BusinessDto & Record<string, unknown>;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/admin/businesses/b1']}>
          <Routes>
            <Route path="/admin/businesses/:id" element={<Business />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  business = {
    id: 'b1',
    ownerId: 'o1',
    sessionId: 'm1',
    ownerName: 'Rahul Patel',
    contactOriginal: null,
    contactNormalized: null,
    contactPublic: false,
    name: 'Rajkot Repair Hub',
    data: empty,
    dataVersion: 3,
    reviewRequired: true,
    flags: [{ code: 'NAME_NOT_CONFIRMED', message: 'Confirm the business name.' }],
    facts: [],
    research: [],
    sourceText: null,
    website: null,
    businessStage: 'existing',
    nameSuggestions: [],
  };
  vi.spyOn(api, 'business').mockImplementation(async () => structuredClone(business));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('lets the team choose one of the suggested names for a new business', async () => {
  business.businessStage = 'startup';
  business.nameSuggestions = [
    { name: 'Rajkot Repair Hub', reason: 'Says where and what', conflict: false },
    {
      name: 'FixPoint',
      reason: 'Short and easy to say',
      conflict: true,
      conflictUrl: 'https://fixpoint.example.com',
    },
  ];
  const update = vi.spyOn(api, 'updateBusiness').mockResolvedValue({ ok: true } as never);
  open();
  expect(await screen.findByText('New business')).toBeTruthy();
  const card = within(screen.getByRole('region', { name: 'Choose a name' }));
  expect(card.getByText('In use')).toBeTruthy();
  expect(card.getByText(/Similar name exists/)).toBeTruthy();
  expect(card.getByRole('link', { name: 'https://fixpoint.example.com' })).toBeTruthy();
  // The name in use is not offered again
  expect(card.getAllByRole('button', { name: 'Use this name' })).toHaveLength(2);
  await userEvent.click(card.getAllByRole('button', { name: 'Use this name' })[0]!);
  expect(update).toHaveBeenCalledWith('b1', { dataVersion: 3, name: 'FixPoint' });
});

it('asks to confirm a name nobody has confirmed, and confirms the current one', async () => {
  const update = vi.spyOn(api, 'updateBusiness').mockResolvedValue({ ok: true } as never);
  open();
  expect(await screen.findByText('Name not confirmed')).toBeTruthy();
  expect(screen.queryByText('New business')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Choose a name' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Confirm this name' }));
  expect(update).toHaveBeenCalledWith('b1', { dataVersion: 3, name: 'Rajkot Repair Hub' });
  await userEvent.type(screen.getByLabelText('Another name'), 'Patel Fix');
  await userEvent.click(screen.getByRole('button', { name: 'Use this name' }));
  expect(update).toHaveBeenLastCalledWith('b1', { dataVersion: 3, name: 'Patel Fix' });
});

it('changes nothing for an existing business with a confirmed name', async () => {
  business.flags = [];
  business.reviewRequired = false;
  open();
  expect(await screen.findByRole('heading', { level: 1, name: 'Rajkot Repair Hub' })).toBeTruthy();
  expect(screen.queryByText(/Name not confirmed|New business|Choose a name/)).toBeNull();
});

it('treats a business idea like a new business, with its own badge', async () => {
  business.businessStage = 'idea';
  business.nameSuggestions = [{ name: 'Rajkot Repair Hub', reason: 'Says where and what', conflict: false }];
  open();
  expect(await screen.findByText('Business idea')).toBeTruthy();
  expect(screen.queryByText('New business')).toBeNull();
  expect(screen.getByRole('region', { name: 'Choose a name' })).toBeTruthy();
  expect(screen.getByText('Name not confirmed')).toBeTruthy();
});
