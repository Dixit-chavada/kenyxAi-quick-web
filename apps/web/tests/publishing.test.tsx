import type {
  BusinessDto,
  MeetingsSummaryDto,
  PublishingDto,
  PublishingRow,
  UserDto,
  WebsiteDto,
} from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminLayout } from '../src/layouts/AdminLayout.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Business } from '../src/pages/admin/Business.tsx';
import { Overview } from '../src/pages/admin/Overview.tsx';
import { Publishing } from '../src/pages/admin/Publishing.tsx';
import { WebsiteReview } from '../src/pages/Website.tsx';

// Publishing lists every generated website in three tabs; the preview leads back to the page it was
// opened from; the business page shows its whole path in the top bar.

const row = (over: Partial<PublishingRow>): PublishingRow => ({
  id: 'w1',
  status: 'AWAITING_REVIEW',
  slug: 'shreenathji-steel',
  version: 1,
  approvedVersion: null,
  publishedVersion: null,
  demo: false,
  businessId: 'b1',
  businessName: 'Shreenathji Steel',
  approvedAt: null,
  publishedAt: null,
  publicUrl: null,
  stage: 'review',
  sessionId: 'm1',
  meetingTitle: 'Visit at Vadodara GIDC',
  meetingAt: '2026-12-15T09:00:00.000Z',
  ownerName: 'Jignesh Desai',
  mobile: '+91 98250 44556',
  generatedAt: '2026-12-15T10:30:00.000Z',
  flagCount: 2,
  nameUnconfirmed: true,
  ...over,
});

let data: PublishingDto;

const site = {
  id: 'w1',
  status: 'AWAITING_REVIEW',
  slug: 'shreenathji-steel',
  version: 1,
  approvedVersion: null,
  publishedVersion: null,
  businessId: 'b1',
  businessName: 'Shreenathji Steel',
  sessionId: 'm1',
  pages: [{ slug: 'home', navLabel: 'Home', seoTitle: 'Home', seoDescription: '', sections: ['hero'] }],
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
} as unknown as WebsiteDto;

const business = {
  id: 'b1',
  ownerId: 'o1',
  sessionId: 'm1',
  meetingTitle: 'Visit at Vadodara GIDC',
  ownerName: 'Jignesh Desai',
  contactOriginal: '98250 44556',
  contactNormalized: '+919825044556',
  contactPublic: false,
  name: 'Shreenathji Steel',
  data: {
    description: 'Steel doors and grills.',
    industry: 'Fabrication',
    business_history: null,
    products_services: ['Steel doors'],
    target_customers: [],
    locations: ['Vadodara'],
    service_areas: [],
    differentiators: [],
    process_details: [],
    website_preferences: [],
    social_links: [],
  },
  dataVersion: 1,
  reviewRequired: true,
  flags: [{ code: 'CHECK_CONTACT', field: 'contact_number', message: 'Check the number.' }],
  businessStage: 'existing',
  nameSuggestions: [],
  facts: [],
  research: [],
  sourceText: null,
  website: {
    id: 'w1',
    status: 'AWAITING_REVIEW',
    slug: 's',
    version: 1,
    approvedVersion: null,
    publishedVersion: null,
  },
} as unknown as BusinessDto;

let at = '';
function Where() {
  const l = useLocation();
  at = `${l.pathname}${l.search}`;
  return null;
}

const show = (path: string, role: UserDto['role'] = 'ADMIN') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'Asha Mehta', role, organization: 'Kenyx' } as UserDto}>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/admin/websites/:id" element={<WebsiteReview />} />
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Overview />} />
              <Route path="publishing" element={<Publishing />} />
              <Route path="businesses/:id" element={<Business />} />
              <Route path="meetings" element={<p>Meetings list</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  data = {
    counts: { review: 2, approved: 1, online: 0 },
    rows: [
      row({}),
      row({
        id: 'w2',
        businessId: 'b2',
        businessName: 'Shree Khodiyar Dairy',
        ownerName: 'Bhavesh Patel',
        mobile: null,
        flagCount: 0,
        nameUnconfirmed: false,
        demo: true,
      }),
      row({
        id: 'w3',
        businessId: 'b3',
        businessName: 'Mahisagar Agro',
        status: 'APPROVED',
        approvedVersion: 1,
        stage: 'approved',
        flagCount: 0,
        nameUnconfirmed: false,
      }),
    ],
  };
  vi.spyOn(api, 'publishing').mockImplementation(async () => structuredClone(data));
  vi.spyOn(api, 'website').mockResolvedValue(site);
  vi.spyOn(api, 'business').mockImplementation(async () => structuredClone(business));
  vi.spyOn(api, 'businessWhatsApp').mockResolvedValue([]);
  vi.spyOn(api, 'meetings').mockResolvedValue([]);
  vi.spyOn(api, 'meetingsSummary').mockResolvedValue({
    counts: {},
    names: [],
    websites: [
      {
        websiteId: 'w1',
        businessId: 'b1',
        status: 'AWAITING_REVIEW',
        businessName: 'Shreenathji Steel',
        ownerName: 'Jignesh Desai',
      },
    ],
  } satisfies MeetingsSummaryDto);
  vi.spyOn(api, 'features').mockResolvedValue({ stt: {}, text: {}, image: {} } as never);
  vi.spyOn(api, 'queue').mockResolvedValue({ failed: [] } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const panel = () => screen.getByRole('tabpanel');

it('lists generated websites in three tabs with the server’s counts', async () => {
  show('/admin/publishing');
  await screen.findByText('Shreenathji Steel');
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
    'Awaiting review2',
    'Approved1',
    'Online0',
  ]);
  // The first tab with something in it
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Awaiting review2');
  const steel = within(panel()).getByText('Shreenathji Steel').closest('article')!;
  expect(steel.textContent).toContain('Jignesh Desai · +91 98250 44556');
  expect(steel.textContent).toContain('2 points to check');
  expect(steel.textContent).toContain('Website');
  expect(within(steel).getByRole('link', { name: 'Name not confirmed' }).getAttribute('href')).toBe(
    '/admin/businesses/b1#name',
  );
  // The meeting it came from, as a link of its own beside the row's links
  const chip = within(steel).getByRole('link', { name: /Visit at Vadodara GIDC/ });
  expect(chip.getAttribute('href')).toBe('/admin/meetings/m1');
  expect(chip.parentElement!.closest('a')).toBeNull();
  expect(within(steel).getByRole('link', { name: 'Open preview' }).getAttribute('href')).toBe(
    '/admin/websites/w1',
  );
  expect(within(steel).getByRole('link', { name: 'Open details' }).getAttribute('href')).toBe(
    '/admin/businesses/b1',
  );
  const dairy = within(panel()).getByText('Shree Khodiyar Dairy').closest('article')!;
  expect(dairy.textContent).toContain('Website + demo software');
  // Nothing in review can be published from here.
  expect(within(panel()).queryByRole('button', { name: 'Publish' })).toBeNull();

  await userEvent.click(screen.getByRole('tab', { name: /Approved/ }));
  expect(at).toBe('/admin/publishing?tab=approved');
  expect(within(panel()).getByText('Mahisagar Agro')).toBeTruthy();
  expect(within(panel()).getByRole('button', { name: 'Publish' })).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: 'Online: 0. Show them' }));
  expect(at).toBe('/admin/publishing?tab=online');
  expect(panel().textContent).toContain('No website is online yet.');
});

it('offers operators no Publish button', async () => {
  show('/admin/publishing?tab=approved', 'OPERATOR');
  await screen.findByText('Mahisagar Agro');
  expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  expect(screen.getByText(/your meetings/)).toBeTruthy();
});

it('opens on Approved when nothing waits for review, and says so calmly', async () => {
  data = { counts: { review: 0, approved: 1, online: 0 }, rows: [data.rows[2]!] };
  show('/admin/publishing');
  await screen.findByText('Mahisagar Agro');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Approved1');
  await userEvent.click(screen.getByRole('tab', { name: /Awaiting review/ }));
  expect(panel().textContent).toContain('No website is waiting for review.');
});

const backLink = async (name: string) => {
  const link = await screen.findByRole('link', { name });
  return link.getAttribute('href');
};

it('leads back from the preview to the Publishing tab it was opened from', async () => {
  show('/admin/publishing?tab=review');
  await screen.findByText('Shreenathji Steel');
  await userEvent.click(within(panel()).getAllByRole('link', { name: 'Open preview' })[0]!);
  expect(at).toBe('/admin/websites/w1');
  expect(await backLink('Back to publishing')).toBe('/admin/publishing?tab=review');
  await userEvent.click(screen.getByRole('link', { name: 'Back to publishing' }));
  expect(at).toBe('/admin/publishing?tab=review');
});

it('leads back to the overview tab', async () => {
  show('/admin?tab=websites');
  await userEvent.click(await screen.findByRole('link', { name: 'Open preview' }));
  expect(await backLink('Back to overview')).toBe('/admin?tab=websites');
});

it('leads back to the business, and shows its whole path in the top bar', async () => {
  show('/admin/businesses/b1');
  await screen.findByRole('heading', { level: 1, name: 'Shreenathji Steel' });
  const crumbs = screen.getByRole('navigation', { name: 'You are here' });
  expect(crumbs.textContent).toBe('Meetings/Visit at Vadodara GIDC/Shreenathji Steel');
  expect(
    within(crumbs)
      .getAllByRole('link')
      .map((a) => [a.textContent, a.getAttribute('href')]),
  ).toEqual([
    ['Meetings', '/admin/meetings'],
    ['Visit at Vadodara GIDC', '/admin/meetings/m1'],
  ]);
  // The path is the way back; no second link says the same.
  expect(screen.queryByRole('link', { name: 'Back to the meeting' })).toBeNull();
  await userEvent.click(screen.getByRole('link', { name: 'Open preview' }));
  expect(await backLink('Back to the business')).toBe('/admin/businesses/b1');
});

it('leads to the meetings when the preview was opened directly', async () => {
  show('/admin/websites/w1');
  expect(await backLink('Back to meetings')).toBe('/admin/meetings');
});

it('shows the meeting of each business as a link of its own, beside the row’s link', async () => {
  vi.mocked(api.meetingsSummary).mockResolvedValue({
    counts: {},
    names: [
      {
        businessId: 'b1',
        sessionId: 'm1',
        businessName: 'Shreenathji Steel',
        ownerName: 'Jignesh Desai',
        mobile: '+91 98250 44556',
        area: 'Vadodara',
        meetingTitle: 'Meeting 2026-12-15 10:30',
        meetingAt: '2026-12-15T05:00:00.000Z',
        flagCount: 1,
        nameUnconfirmed: true,
      },
    ],
    websites: [],
  });
  show('/admin?tab=names');
  const row = (await screen.findByRole('link', { name: 'Shreenathji Steel' })).closest('li')!;
  expect(row.textContent).toContain('Jignesh Desai · +91 98250 44556 · Vadodara');
  expect(row.textContent).toContain('1 point to check');
  // A title that is only a date reads as the meeting and its date.
  const chip = within(row).getByRole('link', { name: /^Meeting, / });
  expect(chip.getAttribute('href')).toBe('/admin/meetings/m1');
  expect(document.querySelector('a a')).toBeNull();
  await userEvent.click(chip);
  expect(at).toBe('/admin/meetings/m1');
});
