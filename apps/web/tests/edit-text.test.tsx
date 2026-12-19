import type { BusinessDto, JobDto, ResultCard, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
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
const card = (businessId: string, businessName: string): ResultCard =>
  ({
    ownerId: `o-${businessId}`,
    businessId,
    sequence: 1,
    ownerName: 'Owner',
    contactNumber: null,
    businessName,
    industry: null,
    description: null,
    reviewRequired: false,
    flags: [],
    website: { id: `w-${businessId}`, version: 1, status: 'DRAFT', demo: false },
  }) as unknown as ResultCard;

let cards: ResultCard[];
let business: BusinessDto;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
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
  cards = [card('b1', 'Patel Hardware'), card('b2', 'ABC Industries')];
  business = {
    id: 'b1',
    name: 'Patel Hardware',
    ownerName: 'Ramesh Patel',
    contactNormalized: '+919825012345',
    contactOriginal: '98250 12345',
    dataVersion: 3,
    data: { description: 'Sells hardware', products_services: ['Locks', 'Hinges'] },
    sourceText: 'My name is Ramesh Patel. We sell locks and hinges.',
  } as unknown as BusinessDto;
  vi.spyOn(api, 'business').mockImplementation(async () => business);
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

const open = async (user: ReturnType<typeof userEvent.setup>, name = 'Patel Hardware') => {
  await user.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  const dialog = await screen.findByRole('dialog', { name: 'Correct the text' });
  await within(dialog).findByLabelText('Business name');
  return within(dialog);
};
const UPDATE = { name: 'Update and make the website again' };

it('has one button for each business and sends only what was changed', async () => {
  const rewrite = vi.spyOn(api, 'rewrite').mockResolvedValue({ jobId: 'j2' });
  const user = userEvent.setup();
  show();
  await screen.findByRole('button', { name: 'Edit ABC Industries' });
  expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(2);
  const d = await open(user);
  expect(d.getByText('A new version of the website will be made. It takes a few minutes.')).toBeTruthy();
  const save = d.getByRole('button', UPDATE);
  expect(save).toHaveProperty('disabled', true);
  const text = d.getByLabelText('What we heard');
  expect(text).toHaveProperty('value', business.sourceText);
  await user.type(text, ' ');
  expect(save).toHaveProperty('disabled', true);
  await user.type(text, 'And hooks.');
  const products = d.getByLabelText('Products or services, one on each line');
  await user.clear(products);
  await user.type(products, 'Locks\n\n Hooks ');
  cards = [{ ...cards[0]!, generating: true }, cards[1]!];
  await user.dblClick(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(rewrite.mock.calls).toEqual([
    ['b1', { dataVersion: 3, text: `${business.sourceText} And hooks.`, products: ['Locks', 'Hooks'] }],
  ]);
  // The old website stays on its card while the new one is made; the other business is not touched.
  expect(await screen.findByText(/Making the new version\. The website below stays/)).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Open website' })).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Edit Patel Hardware' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Edit ABC Industries' })).toHaveProperty('disabled', false);
  expect(sessionStorage.length).toBe(0);
});

it('asks in the page before unsaved changes are closed', async () => {
  const user = userEvent.setup();
  show();
  let d = await open(user);
  await user.click(d.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();

  d = await open(user);
  await user.type(d.getByLabelText('Business name'), ' Mart');
  await user.click(d.getByRole('button', { name: 'Close' }));
  expect(d.getByRole('alertdialog', { name: 'Close without saving your changes?' })).toBeTruthy();
  await user.click(d.getByRole('button', { name: 'Keep editing' }));
  expect(d.getByLabelText('Business name')).toHaveProperty('value', 'Patel Hardware Mart');
  await user.click(d.getByRole('button', { name: 'Cancel' }));
  await user.click(d.getByRole('button', { name: 'Discard changes' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  d = await open(user);
  expect(d.getByLabelText('Business name')).toHaveProperty('value', 'Patel Hardware');
});

it('takes ten digits, refuses a longer paste at the field, and sends nothing wrong', async () => {
  const rewrite = vi.spyOn(api, 'rewrite').mockResolvedValue({ jobId: 'j2' });
  const user = userEvent.setup();
  show();
  const d = await open(user);
  const number = d.getByLabelText('Mobile number');
  await user.type(number, '66666666');
  expect(number).toHaveProperty('value', '98250 12345');
  await user.clear(number);
  await user.paste('98250 123456');
  expect(number).toHaveProperty('value', '');
  expect(d.getAllByText('A mobile number has 10 digits.')).toHaveLength(1);
  await user.type(number, '1234567890');
  expect(d.queryByText('A mobile number has 10 digits.')).toBeNull();
  expect(d.getAllByText(/This is not a mobile number/)).toHaveLength(1);
  expect(number.getAttribute('aria-invalid')).toBe('true');
  await user.click(d.getByRole('button', UPDATE));
  expect(rewrite).not.toHaveBeenCalled();
  // Nobody gave a number: empty is allowed, and no example stands there as if it were one.
  await user.clear(number);
  expect(number.getAttribute('placeholder')).toBe('');
  await user.click(d.getByRole('button', UPDATE));
  await waitFor(() => expect(rewrite).toHaveBeenCalledWith('b1', { dataVersion: 3, contactNumber: '' }));
});

it('shows a stored number that is too long whole, with the warning, until it is corrected', async () => {
  business = { ...business, contactNormalized: null, contactOriginal: '98765 432101' };
  const user = userEvent.setup();
  show();
  const d = await open(user);
  const number = d.getByLabelText('Mobile number');
  expect(number).toHaveProperty('value', '98765 432101');
  expect(d.getAllByText('A mobile number has 10 digits. This one has 11.')).toHaveLength(1);
  await user.type(number, '{Backspace}');
  expect(number).toHaveProperty('value', '98765 43210');
  expect(d.queryByText(/A mobile number has 10 digits/)).toBeNull();
  expect(d.getByRole('button', UPDATE)).toHaveProperty('disabled', false);
});

it('shows a stored incomplete number as it is, with the warning, and lets the rest be saved', async () => {
  business = { ...business, contactNormalized: null, contactOriginal: '98765 4321' };
  const user = userEvent.setup();
  show();
  const d = await open(user);
  expect(d.getByLabelText('Mobile number')).toHaveProperty('value', '98765 4321');
  expect(d.getAllByText(/A mobile number has 10 digits. This one has 9\./)[0]).toBeTruthy();
  await user.type(d.getByLabelText('Business name'), ' Mart');
  expect(d.getByRole('button', UPDATE)).toHaveProperty('disabled', false);
});

it('keeps what was typed when it cannot be saved, and never says only "Not found."', async () => {
  const rewrite = vi.spyOn(api, 'rewrite').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not found.'));
  const user = userEvent.setup();
  show();
  const d = await open(user);
  await user.type(d.getByLabelText('Business name'), ' Mart');
  await user.click(d.getByRole('button', UPDATE));
  expect(await d.findByText(/This could not be updated\. Please try again\./)).toBeTruthy();
  expect(screen.queryByText('Not found.')).toBeNull();
  expect(d.getByLabelText('Business name')).toHaveProperty('value', 'Patel Hardware Mart');
  rewrite.mockRejectedValue(new ApiError(409, 'BUSINESS_CHANGED', 'This business was changed elsewhere.'));
  await user.click(d.getByRole('button', UPDATE));
  expect(await d.findByText('This business was changed elsewhere.')).toBeTruthy();
  expect(rewrite).toHaveBeenCalledTimes(2);
});

it('says when the text was deleted and lets the details be edited', async () => {
  business = { ...business, sourceText: null };
  const user = userEvent.setup();
  show();
  const d = await open(user);
  expect(d.getByText('The text of this meeting was deleted. You can still edit the details.')).toBeTruthy();
  expect(d.queryByLabelText('What we heard')).toBeNull();
  await user.type(d.getByLabelText('Owner’s name'), ' bhai');
  expect(d.getByRole('button', UPDATE)).toHaveProperty('disabled', false);
});

it('says when the new version failed, and tries again', async () => {
  cards = [{ ...cards[0]!, updateFailed: true }];
  const generate = vi.spyOn(api, 'generate').mockResolvedValue({ jobId: 'j3' });
  const user = userEvent.setup();
  show();
  expect(await screen.findByText(/Your website is still here and your changes are saved/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open website' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(generate).toHaveBeenCalledWith('b1');
});

it('shows what will be made, as a choice, and names both parts while they are made', async () => {
  const rewrite = vi.spyOn(api, 'rewrite').mockResolvedValue({ jobId: 'j2' });
  const user = userEvent.setup();
  show();
  const d = await open(user);
  expect(d.getByRole('radio', { name: 'Website only' })).toHaveProperty('checked', true);
  await user.type(d.getByLabelText('What we heard'), ' I need software.');
  expect(d.getByText('If the text asks for software, it is made as well.')).toBeTruthy();
  await user.click(d.getByRole('radio', { name: 'Website and demo software' }));
  expect(d.queryByText('If the text asks for software, it is made as well.')).toBeNull();
  cards = [{ ...cards[0]!, generating: true, withSoftware: true }];
  await user.click(d.getByRole('button', UPDATE));
  await waitFor(() =>
    expect(rewrite).toHaveBeenCalledWith('b1', expect.objectContaining({ software: 'both' })),
  );
  expect(await screen.findByText(/Making the new website and the demo software\./)).toBeTruthy();
});

it('offers the demo software that a website lacks, and says when it failed', async () => {
  const make = vi.spyOn(api, 'makeDemo').mockImplementation(async () => {
    cards = [{ ...cards[0]!, demoMaking: true }];
    return { jobId: 'j4' };
  });
  cards = [{ ...cards[0]!, withSoftware: true, demoMissing: 'failed' }];
  const user = userEvent.setup();
  show();
  expect(await screen.findByText('The demo software could not be made. The website is ready.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Make demo software' }));
  expect(make).toHaveBeenCalledWith('b1');
  expect(await screen.findByText('Making the demo software…')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Make demo software' })).toBeNull();
});
