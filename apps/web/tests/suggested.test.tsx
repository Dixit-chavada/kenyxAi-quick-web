import type { UserDto, WebsiteDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Website, WebsiteReview } from '../src/pages/Website.tsx';

let site: WebsiteDto & { suggested?: { page: string; section: string; title: string }[] };

const open = (path = '/admin/websites/w1') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'REVIEWER' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/websites/:id" element={<Website />} />
            <Route path="/admin/websites/:id" element={<WebsiteReview />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  site = {
    id: 'w1',
    status: 'AWAITING_REVIEW',
    slug: 'abc',
    version: 1,
    approvedVersion: null,
    publishedVersion: null,
    businessId: 'b1',
    businessName: 'ABC Computers',
    sessionId: 'm1',
    pages: [
      { slug: 'home', navLabel: 'Home', seoTitle: 'ABC', seoDescription: 'ABC', sections: ['What we sell'] },
      { slug: 'services', navLabel: 'Services', seoTitle: 'S', seoDescription: 'S', sections: ['Repairs'] },
    ],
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
  } as WebsiteDto;
  vi.spyOn(api, 'website').mockImplementation(async () => structuredClone(site));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('lists what the AI added, for a person to confirm', async () => {
  site.suggested = [
    { page: 'home', section: 'What we sell', title: 'Business laptops' },
    { page: 'services', section: 'Repairs', title: 'Screen replacement' },
  ];
  open();
  const details = await screen.findByRole('button', { name: 'Details, 2 added by AI' });
  await userEvent.click(details);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Added by AI, please confirm before approving')).toBeTruthy();
  expect(dialog.getByText('Business laptops')).toBeTruthy();
  expect(dialog.getByText('Home · What we sell')).toBeTruthy();
  expect(dialog.getByText('Services · Repairs')).toBeTruthy();
});

it('shows no count and no list when the AI added nothing', async () => {
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
  expect(screen.queryByText('Added by AI, please confirm before approving')).toBeNull();
});

it('shows the business owner only the website', async () => {
  site.suggested = [{ page: 'home', section: 'What we sell', title: 'Business laptops' }];
  site.blockers = ['Check and confirm the business details first.'];
  site.reviewNote = 'Use the short name.';
  open('/websites/w1');
  expect(await screen.findByTitle('Website preview')).toBeTruthy();
  // Nothing on top of the website: no way back, page list or decision; its own links move between pages.
  expect(screen.queryAllByRole('link')).toHaveLength(0);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  expect(screen.getByTitle('Website preview').getAttribute('sandbox')).toBe('allow-same-origin');
  for (const name of [
    /Details/,
    /Approve/,
    /Publish/,
    /Request changes/,
    /Desktop/,
    /Mobile/,
    /things? to check/,
  ]) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  expect(screen.queryByText(/Awaiting review|Added by AI|Business laptops|short name/)).toBeNull();
});

it('returns to the meeting with Escape', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'REVIEWER' } as UserDto}>
        <MemoryRouter initialEntries={['/websites/w1']}>
          <Routes>
            <Route path="/websites/:id" element={<Website />} />
            <Route path="/meetings/:id" element={<p>Meeting m1</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
  await screen.findByTitle('Website preview');
  await userEvent.keyboard('{Escape}');
  expect(await screen.findByText('Meeting m1')).toBeTruthy();
});

it('says on the bar that photos failed and why, and makes them again from the details', async () => {
  const make = vi.spyOn(api, 'makePhotos').mockResolvedValue({ jobId: 'j1' });
  site.assets = [
    { id: 'a1', key: 'product_1', status: 'FAILED', alt: '', purpose: '', url: null, error: null },
  ];
  site.photos = {
    failed: 1,
    missing: 4,
    reason: 'Photos could not be made: the image service has no credit.',
    action: 'Add credit, then make the photos again.',
  };
  open();
  const button = await screen.findByRole('button', { name: '1 photo failed' });
  expect(button.title).toMatch(/no credit/);
  await userEvent.click(button);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/1 failed and 4 products have none yet/)).toBeTruthy();
  await userEvent.click(dialog.getByRole('button', { name: 'Make the photos again' }));
  expect(make).toHaveBeenCalledWith('b1');
});

it('offers the photos of products that never got one', async () => {
  site.assets = [
    { id: 'a1', key: 'hero_main', status: 'READY', alt: '', purpose: '', url: null, error: null },
  ];
  site.photos = { failed: 0, missing: 4, reason: '4 products have no photo yet.', action: null };
  open();
  await userEvent.click(await screen.findByRole('button', { name: '4 without a photo' }));
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Make 4 photos' })).toBeTruthy();
});
