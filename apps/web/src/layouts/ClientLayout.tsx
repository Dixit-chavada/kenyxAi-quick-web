import { Plus } from 'lucide-react';
import type { SessionDto } from '@kenyx/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { Link, Outlet, useLocation, useMatch } from 'react-router-dom';
import { LanguageMenu } from '../components/LanguageMenu.tsx';
import { Aurora, Backdrop, useWorkShown, type Mood } from '../components/Backdrop.tsx';
import { useT } from '../i18n/index.ts';
import { WORKING } from '../lib/run.ts';
import { useUser } from '../lib/session.ts';
import { recorder } from '../recorder/recorder.ts';
import { PageBoundary, RecordingLink, SignOut } from './Session.tsx';

/** What a page has already loaded under this key. Only reads the cache: the page owns the request. */
function useLoaded<T>(key: readonly unknown[]): T | undefined {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((changed: () => void) => cache.subscribe(changed), [cache]);
  return useSyncExternalStore(subscribe, () => cache.find<T>({ queryKey: key, exact: true })?.state.data);
}

/** How the background behaves, from what the page has already loaded and the recorder of this window. */
function useMood(): Mood {
  const meeting = useMatch('/meetings/:id')?.params.id;
  const status = useLoaded<SessionDto>(['meeting', meeting])?.status;
  const rec = useSyncExternalStore(recorder.subscribe, recorder.getState);
  // The orb is on screen however the meeting was opened (a link, the admin panel, a reload, a transcript
  // sent on by itself), so the background works with it.
  const orb = useWorkShown();
  if (meeting && rec.sessionId === meeting) {
    if (rec.status === 'RECORDING') return 'listen';
    if (rec.status === 'STOPPING' || rec.status === 'FINALIZING_AUDIO') return 'work';
  }
  if (orb || (status && WORKING.includes(status))) return 'work';
  return !meeting || status === 'IDLE' ? 'calm' : 'still';
}

/** The screens business owners see. Everything else is behind the account menu. */
export function ClientLayout() {
  const t = useT();
  const { pathname } = useLocation();
  const me = useUser();
  const mood = useMood();
  /** Quick lead is for saving a lead fast: only the logo (which leads home) and the language in its header */
  const quick = pathname === '/leads/new';
  return (
    <>
      <Aurora />
      {/* Quick lead is a plain, quiet form: no moving threads behind it */}
      {!quick && <Backdrop mood={mood} />}
      <header className="top">
        <Link to="/">
          <img src="/logo-horizontal.png" alt="KenyxAI" className="logo" />
        </Link>
        <div className="top-end">
          <RecordingLink />
          {/* useMood follows the recorder, so this updates; hidden while recording, so starting changes nothing here */}
          {pathname !== '/' && !quick && !recorder.busy && (
            <Link className="button quiet top-new" to="/" aria-label={t.header.newMeeting}>
              <Plus size={18} aria-hidden /> <span>{t.header.newMeeting}</span>
            </Link>
          )}
          <LanguageMenu />
          {/* The account menu (and signing out) is on every other page, one tap away through the logo */}
          {!quick && (
            <>
              <button className="account" popoverTarget="account" aria-label={t.header.account}>
                {me.name.trim().charAt(0).toUpperCase()}
              </button>
              <div className="account-menu" id="account" popover="auto">
                <p>
                  <strong>{me.name}</strong>
                  <span>{me.organization}</span>
                </p>
                <Link className="button quiet" to="/admin">
                  {t.header.adminPanel}
                </Link>
                <SignOut />
              </div>
            </>
          )}
        </div>
      </header>
      <main id="main" className="page" tabIndex={-1}>
        <PageBoundary key={pathname}>
          <Outlet />
        </PageBoundary>
      </main>
    </>
  );
}
