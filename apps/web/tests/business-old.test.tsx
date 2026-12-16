import type { BusinessDto, UserDto, WebsiteDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageBoundary } from '../src/layouts/Session.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Business } from '../src/pages/admin/Business.tsx';

// Businesses made by earlier versions of the app: fields added later are missing, and stored
// documents can have older shapes. The page must still open.

const data = {
  description: 'Fresh milk, ghee and paneer from our own dairy.',
  industry: 'Dairy',
  business_history: null,
  products_services: ['Milk', 'Ghee', 'Paneer'],
  target_customers: [],
  locations: ['Near bus stand, Lunawada'],
  service_areas: [],
  differentiators: [],
  process_details: [],
  website_preferences: [],
  social_links: [],
};

const site = {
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
    {
      id: 'a1',
      key: 'product_1',
      status: 'READY',
      alt: 'Milk',
      purpose: 'product',
      url: '/api/assets/a1',
      error: null,
    },
  ],
  blockers: [],
  warnings: [],
  suggested: [{ page: 'home', section: 'products', title: 'Buttermilk' }],
  contentStale: false,
  reviewNote: null,
  approvedAt: null,
  publishedAt: null,
  publicUrl: null,
  activeJobId: null,
} as unknown as WebsiteDto;

let business: Record<string, unknown>;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/admin/businesses/b1']}>
          <PageBoundary>
            <Routes>
              <Route path="/admin/businesses/:id" element={<Business />} />
            </Routes>
          </PageBoundary>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  business = {
    id: 'b1',
    ownerId: 'o1',
    sessionId: 'm1',
    ownerName: 'Ramesh Patel',
    contactOriginal: '98250 12345',
    contactNormalized: '+919825012345',
    contactPublic: false,
    name: 'Mahisagar Dairy',
    data: structuredClone(data),
    dataVersion: 2,
    reviewRequired: false,
    flags: [],
    facts: [],
    research: [],
    sourceText: 'Maru naam Ramesh Patel chhe.',
    website: {
      id: 'w1',
      status: 'AWAITING_REVIEW',
      slug: 's',
      version: 3,
      approvedVersion: null,
      publishedVersion: null,
    },
  };
  vi.spyOn(api, 'business').mockImplementation(
    async () => structuredClone(business) as unknown as BusinessDto,
  );
  vi.spyOn(api, 'website').mockResolvedValue(site);
  vi.spyOn(api, 'businessWhatsApp').mockResolvedValue([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const opens = async () => {
  open();
  expect(await screen.findByRole('heading', { name: 'Mahisagar Dairy', level: 1 })).toBeTruthy();
  expect(screen.queryByText(/This page could not be shown/)).toBeNull();
};

it('opens a business from before startup mode and software', async () => {
  // No businessStage, nameSuggestions or software: the server of that time did not send them.
  await opens();
});

it('opens a business whose software need has no evidence or requirement document', async () => {
  business.software = { need: 'both' };
  await opens();
  expect(screen.getByText(/Read from the interview|Nothing in the interview/)).toBeTruthy();
});

it('opens a business whose requirement document was stored in the AI’s own words', async () => {
  business.software = {
    need: 'both',
    confidence: 'high',
    evidence: [{ value: 'Wants billing', quote: 'billing nu software joie', confidence: 'high' }],
    source: 'ai',
    requirements: {
      problems: ['Milk collection is written by hand'],
      modules: [{ name: 'Collection', summary: 'Daily milk collection' }],
      roles: [{ role: 'Owner', access: 'Everything' }],
      priorities: ['Collection'],
      nice_to_have: ['SMS to farmers'],
    },
  };
  await opens();
  expect(screen.getByText('Milk collection is written by hand')).toBeTruthy();
  expect(screen.getByText('SMS to farmers')).toBeTruthy();
});

it('opens a business whose requirement items are objects', async () => {
  business.software = {
    need: 'software',
    confidence: 'medium',
    evidence: ['billing nu software joie'],
    source: 'ai',
    requirements: {
      problems: [{ title: 'Manual collection', detail: 'Written by hand' }],
      modules: [{ name: 'Collection' }],
      roles: null,
      priorities: 'Collection first',
      niceToHave: [],
    },
  };
  await opens();
  expect(screen.getByText(/Manual collection/)).toBeTruthy();
});

it('opens a business whose data misses fields added later', async () => {
  const { social_links: _s, website_preferences: _w, ...older } = data;
  void _s;
  void _w;
  business.data = { ...older, products_services: null };
  business.flags = [{ code: 'CHECK_SPELLING', message: 'Please check the spelling.' }];
  business.reviewRequired = true;
  await opens();
  expect(screen.getByText('Please check the spelling.')).toBeTruthy();
});
