import type { LeadDto, LeadsSummaryDto, UserDto } from '@kenyx/shared';
import { focusManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { Spinner } from '../src/components/ui.tsx';
import { SignOut } from '../src/layouts/Session.tsx';
import { api, ApiError, type AdminUser } from '../src/lib/api.ts';
import { DRAFT_PREFIX, readDraft, setDraftScope, useDraft } from '../src/lib/draft.ts';
import {
  CACHE_PREFIX,
  checkOwner,
  MAX_AGE,
  persistCache,
  restoreCache,
  snapshot,
} from '../src/lib/persist.ts';
import { createQueryClient } from '../src/lib/queryClient.ts';
import { markRestored, wasDiscarded } from '../src/lib/restore.ts';
import { UserContext } from '../src/lib/session.ts';
import { Leads } from '../src/pages/admin/Leads.tsx';
import { Team } from '../src/pages/admin/Team.tsx';
import { QuickLead } from '../src/pages/QuickLead.tsx';

// Coming back to a tab Chrome discarded in the background: the same page, the same tab and search, what
// was typed, and no loading screen.

const ADMIN = { id: 'u1', name: 'Asha Mehta', email: 'a@example.com', role: 'ADMIN', organization: 'Org' };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (document as { wasDiscarded?: boolean }).wasDiscarded;
  document.documentElement.classList.remove('restored');
});

const keys = (state: ReturnType<typeof snapshot>) => state.queries.map((q) => q.queryKey[0]);
const kept = () => Object.keys(sessionStorage).filter((k) => k.startsWith(CACHE_PREFIX));

describe('the cache kept for the tab', () => {
  it('keeps only lists and summaries; never who is signed in, tokens, voice, AI checks or large answers', () => {
    const client = new QueryClient();
    client.setQueryData(['leads', '', ''], [{ id: 'l1' }]);
    client.setQueryData(['meetings', ''], []);
    client.setQueryData(['publishing'], { rows: [] });
    client.setQueryData(['me'], ADMIN);
    client.setQueryData(['quick-link', 'secret-token'], { organization: 'Org' });
    client.setQueryData(['quick-lead-link'], { url: 'https://x/q/abc' });
    client.setQueryData(['ai-accounts'], { accounts: [] });
    client.setQueryData(['whatsapp'], { configured: true });
    client.setQueryData(['job', 'j1'], { status: 'RUNNING' });
    client.setQueryData(['website', 'w1'], { pages: [] });
    client.setQueryData(['business', 'big'], { sourceText: 'x'.repeat(200_000) });
    client.setQueryData(['settings'], { token: 'abc' });
    expect(keys(snapshot(client)).sort()).toEqual(['leads', 'meetings', 'publishing']);
  });

  it('is put back in a new page for the same account, and not when too old', async () => {
    const first = new QueryClient();
    const stop = persistCache(first, 'u1', 0);
    first.setQueryData(['leads', '', ''], [{ id: 'l1' }]);
    first.setQueryData(['me'], ADMIN);
    await waitFor(() => expect(kept()).toEqual([`${CACHE_PREFIX}u1`]));
    stop();

    const again = new QueryClient();
    expect(restoreCache(again)).toBe('u1');
    expect(again.getQueryData(['leads', '', ''])).toEqual([{ id: 'l1' }]);
    expect(again.getQueryData(['me'])).toBeUndefined();

    const late = new QueryClient();
    expect(restoreCache(late, Date.now() + MAX_AGE + 1)).toBeNull();
    expect(late.getQueryData(['leads', '', ''])).toBeUndefined();
  });

  it('drops what was kept for another account before anything is drawn', async () => {
    const first = new QueryClient();
    const stop = persistCache(first, 'u1', 0);
    first.setQueryData(['leads', '', ''], [{ id: 'l1' }]);
    await waitFor(() => expect(kept()).toHaveLength(1));
    stop();
    const again = new QueryClient();
    restoreCache(again);
    checkOwner(again, 'u2');
    expect(again.getQueryData(['leads', '', ''])).toBeUndefined();
    expect(kept()).toEqual([]);
  });

  it('is removed on signing out, with the drafts of forms', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const stop = persistCache(client, 'u1', 0);
    client.setQueryData(['leads', '', ''], [{ id: 'l1' }]);
    await waitFor(() => expect(kept()).toHaveLength(1));
    sessionStorage.setItem(`${DRAFT_PREFIX}new-meeting`, '"Hello"');
    vi.spyOn(api, 'logOut').mockResolvedValue({ ok: true });
    vi.spyOn(api, 'me').mockRejectedValue(new ApiError(401, 'UNAUTHORIZED', 'Sign in'));
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SignOut />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    stop();
    await waitFor(() => expect(Object.keys(sessionStorage)).toEqual([]));
    expect(client.getQueryData(['leads', '', ''])).toBeUndefined();
  });
});

describe('the tab and the search of a list page', () => {
  const SUMMARY: LeadsSummaryDto = {
    counts: { new: 1, contacted: 0, interviewed: 0, all: 1 },
    today: 1,
    events: [],
  };
  const LEAD = {
    id: 'l1',
    name: 'Ramesh Patel',
    phone: '+919876543210',
    phoneAsHeard: '98765 43210',
    phoneCheck: false,
    event: null,
    note: null,
    source: 'typed',
    status: 'new',
    createdBy: 'Asha',
    meetingId: null,
    audio: null,
    heard: null,
    viaLink: false,
    createdAt: '2026-12-17T10:00:00.000Z',
  } as unknown as LeadDto;
  function Where() {
    const { search } = useLocation();
    return <span data-testid="where">{search}</span>;
  }
  const show = (at: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserContext value={ADMIN as UserDto}>
          <MemoryRouter initialEntries={[at]}>
            <Routes>
              <Route
                path="*"
                element={
                  <>
                    <Leads />
                    <Where />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </UserContext>
      </QueryClientProvider>,
    );

  it('after a reload, show the kept list at once and then what changed on the server meanwhile', async () => {
    // The tab kept the list a moment ago (well inside staleTime)
    const before = new QueryClient();
    const stop = persistCache(before, 'u1', 0);
    before.setQueryData(['leads', '', ''], [LEAD]);
    await waitFor(() => expect(kept()).toHaveLength(1));
    stop();
    // Meanwhile a lead was saved elsewhere
    const NEW = { ...LEAD, id: 'l2', name: 'Hetal Shah' } as LeadDto;
    let answer: (v: LeadDto[]) => void = () => {};
    vi.spyOn(api, 'leads').mockReturnValue(new Promise((r) => (answer = r)));
    vi.spyOn(api, 'leadsSummary').mockResolvedValue({
      ...SUMMARY,
      counts: { ...SUMMARY.counts, new: 2, all: 2 },
    });
    vi.spyOn(api, 'quickLeadLink').mockResolvedValue(null);
    const client = createQueryClient();
    expect(restoreCache(client)).toBe('u1');
    checkOwner(client, 'u1');
    render(
      <QueryClientProvider client={client}>
        <UserContext value={ADMIN as UserDto}>
          <MemoryRouter initialEntries={['/admin/leads?tab=all']}>
            <Leads />
          </MemoryRouter>
        </UserContext>
      </QueryClientProvider>,
    );
    // At once, from the copy: no loading state
    expect(screen.getByText('Ramesh Patel')).toBeTruthy();
    expect(within(screen.getByRole('tabpanel')).queryByRole('status')).toBeNull();
    // Asked again without any action, and the new lead appears
    await waitFor(() => expect(api.leads).toHaveBeenCalled());
    await act(async () => answer([NEW, LEAD]));
    expect(await screen.findByText('Hetal Shah')).toBeTruthy();
  });

  it('come back from the address, as after a reload', async () => {
    const leads = vi.spyOn(api, 'leads').mockResolvedValue([LEAD]);
    vi.spyOn(api, 'leadsSummary').mockResolvedValue(SUMMARY);
    vi.spyOn(api, 'quickLeadLink').mockResolvedValue(null);
    show('/admin/leads?tab=all&q=patel');
    expect((screen.getByRole('searchbox', { name: 'Search leads' }) as HTMLInputElement).value).toBe('patel');
    expect(screen.getByRole('tab', { name: /All/ }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(leads).toHaveBeenCalledWith({ search: 'patel', event: '' }));
  });

  it('go into the address as they change, keeping the tab', async () => {
    vi.spyOn(api, 'leads').mockResolvedValue([LEAD]);
    vi.spyOn(api, 'leadsSummary').mockResolvedValue(SUMMARY);
    vi.spyOn(api, 'quickLeadLink').mockResolvedValue(null);
    show('/admin/leads');
    await userEvent.click(await screen.findByRole('tab', { name: /All/ }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search leads' }), 'ram');
    const params = new URLSearchParams(screen.getByTestId('where').textContent!);
    expect(params.get('tab')).toBe('all');
    expect(params.get('q')).toBe('ram');
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search leads' }));
    expect(new URLSearchParams(screen.getByTestId('where').textContent!).has('q')).toBe(false);
  });
});

describe('drafts of forms', () => {
  function Note({ onSaved }: { onSaved?: () => void }) {
    const [text, setText, forget] = useDraft('note', '');
    return (
      <>
        <textarea aria-label="Note" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          onClick={() => {
            forget();
            onSaved?.();
          }}
        >
          Save
        </button>
      </>
    );
  }

  it('come back after the page is drawn again, and are forgotten once saved', async () => {
    const first = render(<Note />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'Ramesh, tailor');
    first.unmount();
    expect(readDraft('note')).toBe('Ramesh, tailor');

    render(<Note />);
    expect((screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement).value).toBe(
      'Ramesh, tailor',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(readDraft('note')).toBeUndefined();
  });

  it('belong to one account: another one signed in the same tab never sees them', async () => {
    setDraftScope('u1');
    const first = render(<Note />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'For Asha only');
    first.unmount();
    setDraftScope('u2');
    const other = render(<Note />);
    expect((screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement).value).toBe('');
    other.unmount();
    setDraftScope('u1');
    render(<Note />);
    expect((screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement).value).toBe(
      'For Asha only',
    );
  });

  it('keep the Team dialog and what was typed in it, never the password; Cancel forgets them', async () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    vi.spyOn(api, 'users').mockResolvedValue([] as AdminUser[]);
    const show = () =>
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <UserContext value={ADMIN as UserDto}>
            <Team />
          </UserContext>
        </QueryClientProvider>,
      );
    const first = show();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a person' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Name/ }), 'Bhavesh');
    await userEvent.type(screen.getByLabelText('First password'), 'secret-password-1');
    first.unmount();
    expect(JSON.stringify(sessionStorage)).not.toContain('secret-password-1');

    show();
    expect((screen.getByRole('textbox', { name: /Name/ }) as HTMLInputElement).value).toBe('Bhavesh');
    expect((screen.getByLabelText('First password') as HTMLInputElement).value).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith(DRAFT_PREFIX))).toEqual([]);
  });
});

describe('Quick lead after a reload', () => {
  const show = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserContext value={ADMIN as UserDto}>
          <MemoryRouter>
            <QuickLead />
          </MemoryRouter>
        </UserContext>
      </QueryClientProvider>,
    );

  it('shows the typed form again with the name and number; saving forgets them', async () => {
    vi.spyOn(api, 'features').mockResolvedValue({
      stt: { configured: true, provider: 'openai', message: null },
    } as never);
    const first = show();
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Ramesh Patel');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9876543210');
    first.unmount();

    show();
    const name = (await screen.findByRole('textbox', { name: 'Name' })) as HTMLInputElement;
    expect(name.value).toBe('Ramesh Patel');
    expect(screen.getByText('+91 98765 43210')).toBeTruthy();
    vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: { id: 'l1' }, duplicate: false } as never);
    await userEvent.click(screen.getByRole('button', { name: 'Save lead' }));
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
    expect(readDraft('ql:typed')).toBeUndefined();
  });
});

describe('coming back to the tab', () => {
  it('asks again quietly: what is shown stays, no loading state', async () => {
    const client = createQueryClient();
    let n = 0;
    let answer: (v: string) => void = () => {};
    const fetchList = vi.fn(() => {
      n += 1;
      return n === 1 ? Promise.resolve('first') : new Promise<string>((r) => (answer = r));
    });
    function List() {
      const q = useQuery({ queryKey: ['meetings', ''], queryFn: fetchList, staleTime: 0 });
      return q.isPending ? <Spinner /> : <p>{q.data}</p>;
    }
    render(
      <QueryClientProvider client={client}>
        <List />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('first')).toBeTruthy();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(fetchList).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('first')).toBeTruthy();
    await act(async () => answer('second'));
    expect(await screen.findByText('second')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    focusManager.setFocused(undefined);
  });

  it('does not ask again for what was fetched less than 30 seconds ago', async () => {
    const client = createQueryClient();
    const fetchList = vi.fn(() => Promise.resolve('list'));
    function List() {
      return <p>{useQuery({ queryKey: ['meetings', ''], queryFn: fetchList }).data}</p>;
    }
    render(
      <QueryClientProvider client={client}>
        <List />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('list')).toBeTruthy();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(fetchList).toHaveBeenCalledTimes(1);
    focusManager.setFocused(undefined);
  });

  const app = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/admin/leads']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('after Chrome discarded the tab: no loading screen and no entrance animations', () => {
    vi.spyOn(api, 'me').mockReturnValue(new Promise(() => {}));
    (document as { wasDiscarded?: boolean }).wasDiscarded = true;
    expect(wasDiscarded()).toBe(true);
    expect(markRestored(document, 50)).toBe(true);
    expect(document.documentElement.classList.contains('restored')).toBe(true);
    app();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('on a first visit: the loading screen as before, animations untouched', () => {
    vi.spyOn(api, 'me').mockReturnValue(new Promise(() => {}));
    expect(markRestored()).toBe(false);
    expect(document.documentElement.classList.contains('restored')).toBe(false);
    app();
    expect(screen.getByRole('status').textContent).toContain('Loading');
  });
});
