import type { BusinessDto, UserDto, WebsiteDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { WebsiteReview } from '../src/pages/Website.tsx';

// The review dialog corrects the business details beside the website instead of sending the
// reviewer to the admin page, and names product photos by their product.

const data = {
  description: 'Fresh milk, ghee and paneer from our own dairy.',
  industry: 'Dairy',
  business_history: null,
  products_services: ['Milk', 'Ghee', 'Paneer'],
  target_customers: [],
  locations: ['Lunawada'],
  service_areas: [],
  differentiators: [],
  process_details: [],
  website_preferences: [],
  social_links: [],
};

let site: WebsiteDto;
let business: BusinessDto;

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  site = {
    id: 'w1',
    status: 'AWAITING_REVIEW',
    slug: 'mahisagar-dairy',
    version: 3,
    approvedVersion: null,
    publishedVersion: null,
    businessId: 'b1',
    businessName: 'Mahisagar Dairy',
    sessionId: 'm1',
    pages: [{ slug: 'home', navLabel: 'Home', seoTitle: 'Home', seoDescription: '', sections: ['hero'] }],
    templateKey: null,
    assets: [
      // Made before product photos carried their product's name
      {
        id: 'a1',
        key: 'product_1',
        status: 'READY',
        alt: 'Illustrative photo of Cow ghee',
        purpose: 'product card',
        url: '/api/assets/a1',
        error: null,
      },
      {
        id: 'a2',
        key: 'product_2',
        status: 'READY',
        alt: 'Illustrative photo of Paneer',
        purpose: 'Product: Paneer',
        url: '/api/assets/a2',
        error: null,
      },
      {
        id: 'a3',
        key: 'hero_main',
        status: 'READY',
        alt: 'A dairy counter',
        purpose: 'homepage hero',
        url: '/api/assets/a3',
        error: null,
      },
    ],
    blockers: [],
    warnings: [],
    suggested: [],
    contentStale: false,
    reviewNote: null,
    approvedAt: null,
    publishedAt: null,
    publicUrl: null,
    activeJobId: null,
  } as unknown as WebsiteDto;
  business = {
    id: 'b1',
    ownerId: 'o1',
    sessionId: 'm1',
    ownerName: 'Ramesh Patel',
    contactOriginal: null,
    contactNormalized: null,
    contactPublic: false,
    name: 'Mahisagar Dairy',
    data: structuredClone(data),
    dataVersion: 2,
    reviewRequired: false,
    flags: [],
    facts: [],
    research: [],
    sourceText: null,
    website: null,
  } as unknown as BusinessDto;
  vi.spyOn(api, 'website').mockImplementation(async () => structuredClone(site));
  vi.spyOn(api, 'business').mockImplementation(async () => structuredClone(business));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/admin/websites/w1']}>
          <Routes>
            <Route path="/admin/websites/:id" element={<WebsiteReview />} />
            <Route path="/admin/businesses/:id" element={<p>Admin business page</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
  return within(screen.getByRole('dialog'));
};

it('corrects the details inside the dialog, then makes the website again from them', async () => {
  const update = vi.spyOn(api, 'updateBusiness').mockImplementation(async (_id, patch) => {
    business = { ...business, data: patch.data!, dataVersion: business.dataVersion + 1 };
    site = { ...site, contentStale: true };
    return { ok: true } as never;
  });
  const generate = vi.spyOn(api, 'generate').mockResolvedValue({ jobId: 'j1' } as never);
  const dialog = await open();

  // A button, not a way out to the admin panel
  expect(dialog.queryByRole('link', { name: 'Edit details' })).toBeNull();
  await userEvent.click(dialog.getByRole('button', { name: 'Edit details' }));
  const edit = within(await screen.findByRole('region', { name: 'Edit details' }));
  expect(screen.queryByText('Admin business page')).toBeNull();
  expect(edit.getByRole('heading', { name: 'Business' })).toBeTruthy();

  const locations = edit.getByLabelText<HTMLTextAreaElement>('Locations (one per line)');
  expect(locations.value).toBe('Lunawada');
  await userEvent.clear(locations);
  await userEvent.type(locations, 'Surat{Enter}Vapi');
  await userEvent.click(edit.getByRole('button', { name: 'Save corrections' }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]![0]).toBe('b1');
  expect(update.mock.calls[0]![1]).toMatchObject({
    dataVersion: 2,
    data: { locations: ['Surat', 'Vapi'] },
  });
  // Saving refreshes the business and the website: the form shows the saved data and says what is next
  const fresh = within(await screen.findByRole('region', { name: 'Edit details' }));
  expect(await fresh.findByText('Corrections saved. Make the website again to use them.')).toBeTruthy();
  expect(fresh.getByLabelText<HTMLTextAreaElement>('Locations (one per line)').value).toBe('Surat\nVapi');

  await userEvent.click(fresh.getByRole('button', { name: 'Make the website again' }));
  await waitFor(() => expect(generate).toHaveBeenCalledWith('b1'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('hides the form again, and keeps the website from being made twice while it is being made', async () => {
  site = { ...site, activeJobId: 'j0' } as WebsiteDto;
  const dialog = await open();
  await userEvent.click(dialog.getByRole('button', { name: 'Edit details' }));
  const edit = within(await screen.findByRole('region', { name: 'Edit details' }));
  expect(edit.getByRole('button', { name: 'Make the website again' })).toHaveProperty('disabled', true);
  await userEvent.click(dialog.getByRole('button', { name: 'Hide details' }));
  expect(screen.queryByRole('region', { name: 'Edit details' })).toBeNull();
});

it('names each product photo by its product, also those made before the names were stored', async () => {
  const dialog = await open();
  expect(dialog.getByText('Product: Cow ghee')).toBeTruthy();
  expect(dialog.getByText('Product: Paneer')).toBeTruthy();
  expect(dialog.getByText('homepage hero')).toBeTruthy();
  expect(dialog.queryByText('product card')).toBeNull();
});
