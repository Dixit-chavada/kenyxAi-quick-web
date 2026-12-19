import type { FeaturesDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { en } from '../src/i18n/en.ts';
import { gu } from '../src/i18n/gu.ts';
import { hi } from '../src/i18n/hi.ts';
import { LANGUAGE_KEY, setLanguage } from '../src/i18n/index.ts';
import { ClientLayout } from '../src/layouts/ClientLayout.tsx';
import { api, ApiError, errorText, plainText } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { NewMeeting } from '../src/pages/Meeting.tsx';

const FEATURES = {
  stt: { configured: true },
  limits: { maxDurationSeconds: 60, recordingRetentionDays: 30, transcriptRetentionDays: 180 },
} as unknown as FeaturesDto;

beforeEach(() => {
  vi.spyOn(api, 'features').mockResolvedValue(FEATURES);
});
afterEach(() => {
  act(() => setLanguage('en'));
  cleanup();
  vi.restoreAllMocks();
});

const at = (path: string, ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const home = () =>
  at(
    '/',
    <UserContext value={{ id: 'u', name: 'Asha', organization: 'Org', role: 'OPERATOR' } as UserDto}>
      <Routes>
        <Route element={<ClientLayout />}>
          <Route path="/" element={<NewMeeting />} />
        </Route>
      </Routes>
    </UserContext>,
  );

describe('the dictionaries', () => {
  /** Every text, with functions called */
  const texts = (d: unknown, path = ''): [string, string][] => {
    if (typeof d === 'string') return [[path, d]];
    if (typeof d === 'function') {
      const f = d as (...a: unknown[]) => unknown;
      return [1, 2, 25].flatMap((n) => texts(f(n, n, n), path));
    }
    if (d && typeof d === 'object') return Object.entries(d).flatMap(([k, v]) => texts(v, `${path}.${k}`));
    return [];
  };
  it.each([
    ['gu', gu, /[\u0A80-\u0AFF]/, /[\u0900-\u0963\u0966-\u097F]/],
    ['hi', hi, /[\u0900-\u097F]/, /[\u0A80-\u0AFF]/],
  ] as const)('%s: every line is in its own script, with digits as people read them', (_l, d, own, other) => {
    const all = texts(d);
    expect(all.length).toBeGreaterThan(300);
    // The one line without words: nothing more to say about a blocked microphone than its steps
    const empty = all.filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual(['.mic.problems.blocked.text']);
    expect(all.filter(([, v]) => v && !own.test(v))).toEqual([]);
    expect(all.filter(([, v]) => other.test(v))).toEqual([]);
    expect(all.filter(([, v]) => /[\u0966-\u096F\u0AE6-\u0AEF]|undefined|null/.test(v))).toEqual([]);
  });

  it('says one and many rightly', () => {
    expect(en.recorder.kept(1, 30)).toBe('Audio is deleted after 1 day, the transcript after 30 days.');
    expect(en.recorder.waitingParts(1)).toContain('1 audio part is waiting');
    expect(en.lead.unsent.offline(2)).toBe(
      'No connection. 2 leads are kept here and saved by itself when the connection is back.',
    );
    expect(hi.lead.unsent.offline(1)).toContain('1 लीड यहाँ सुरक्षित है');
    expect(hi.lead.unsent.offline(2)).toContain('2 लीड यहाँ सुरक्षित हैं');
  });
});

it('changes every text at once, remembers it and says it to the browser', async () => {
  home();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en.home.title);
  const menu = screen.getByRole('button', { name: 'Language: English' });
  expect(menu.getAttribute('aria-haspopup')).toBe('menu');
  const option = (name: string) => screen.getByRole('menuitemradio', { name, hidden: true });
  expect(option('English').getAttribute('aria-checked')).toBe('true');
  await userEvent.type(screen.getByLabelText(en.home.box), 'We sell rings');

  await userEvent.click(option('ગુજરાતી'));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(gu.home.title);
  expect(screen.getByRole('button', { name: 'ભાષા: ગુજરાતી' })).toBeTruthy();
  expect(await screen.findByText(`${gu.recorder.consent} ${gu.recorder.kept(30, 180)}`)).toBeTruthy();
  expect(screen.getByRole('link', { name: gu.home.quickLead })).toBeTruthy();
  expect((screen.getByLabelText(gu.home.box) as HTMLTextAreaElement).value).toBe('We sell rings');
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe('gu');

  await userEvent.click(option('हिन्दी'));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(hi.home.title);
  expect(option('हिन्दी').getAttribute('aria-checked')).toBe('true');
});

it('starts in the language this device remembers, in English otherwise', async () => {
  const started = async (kept: string | null) => {
    if (kept) localStorage.setItem(LANGUAGE_KEY, kept);
    else localStorage.removeItem(LANGUAGE_KEY);
    vi.resetModules();
    const { useT } = await import('../src/i18n/index.ts');
    const { renderHook } = await import('@testing-library/react');
    return renderHook(() => useT()).result.current.home.title;
  };
  expect(await started('hi')).toBe(hi.home.title);
  expect(await started(null)).toBe(en.home.title);
  expect(await started('xx')).toBe(en.home.title);
});

it('follows a change in another tab', () => {
  home();
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: LANGUAGE_KEY, newValue: 'gu' }));
  });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(gu.home.title);
});

it('sign-in has the choice too, and says errors by their code', async () => {
  vi.spyOn(api, 'me').mockRejectedValue(new ApiError(401, 'NOT_SIGNED_IN', 'Please sign in.'));
  vi.spyOn(api, 'logIn').mockRejectedValue(new ApiError(401, 'BAD_CREDENTIALS', 'Wrong.'));
  at('/', <App />);
  await screen.findByRole('heading', { name: /Sign in/ });
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'ગુજરાતી', hidden: true }));
  expect(document.documentElement.lang).toBe('gu');
  await userEvent.type(screen.getByLabelText(gu.signIn.email), 'a@example.com');
  await userEvent.type(screen.getByLabelText(gu.signIn.password), 'x');
  await userEvent.click(screen.getByRole('button', { name: gu.signIn.title }));
  expect((await screen.findByRole('alert')).textContent).toBe(gu.errors.BAD_CREDENTIALS);
  // Said before the change, drawn again in the new language
  act(() => setLanguage('hi'));
  expect(screen.getByRole('alert').textContent).toBe(hi.errors.BAD_CREDENTIALS);
  act(() => setLanguage('en'));
  expect(screen.getByRole('alert').textContent).toBe('Wrong.');
  expect(document.documentElement.lang).toBe('en');
});

it('the page of the Quick lead link: the choice, and no half-translated screen', async () => {
  vi.spyOn(api, 'quickLink').mockResolvedValue({ organization: 'Expo Org', voice: true });
  at('/q/abc', <App />);
  await screen.findByRole('heading', { name: en.lead.title });
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'ગુજરાતી', hidden: true }));
  expect(screen.getByRole('heading', { name: gu.lead.title })).toBeTruthy();
  const main = screen.getByRole('main').textContent!.replace('Expo Org', '');
  expect(main).not.toMatch(/[A-Za-z]{2,}/);
  await userEvent.click(screen.getByRole('button', { name: gu.lead.typeInstead }));
  const form = screen.getByRole('main').textContent!.replace('Expo Org', '');
  expect(form).not.toMatch(/[A-Za-z]{2,}/);
});

it('the admin panel stays in English', async () => {
  vi.spyOn(api, 'me').mockResolvedValue({
    id: 'u',
    name: 'Asha',
    email: 'a@example.com',
    organization: 'Org',
    role: 'OPERATOR',
  } as UserDto);
  setLanguage('gu');
  at('/admin/team', <App />);
  expect(await screen.findByRole('heading', { name: 'You have no access to this section' })).toBeTruthy();
  expect(screen.getAllByText('Sign out').length).toBeGreaterThan(0);
  expect(screen.getByText('Skip to content')).toBeTruthy();
  expect(document.documentElement.lang).toBe('en');
});

it('never shows an English server text in another language', () => {
  const strange = new ApiError(400, 'SOMETHING_NEW', 'A new English text');
  expect(errorText(strange, en)).toBe('A new English text');
  expect(errorText(strange, gu)).toBe(gu.common.failed);
  expect(errorText(new ApiError(0, 'OFFLINE', 'x'), hi)).toBe(hi.errors.OFFLINE);
  expect(plainText(new ApiError(409, 'PHONE_TAKEN', 'x'), 'y', gu)).toBe(gu.lead.taken);
});
