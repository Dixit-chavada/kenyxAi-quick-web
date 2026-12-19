import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Notice, Spinner } from './components/ui.tsx';
import { AdminLayout, AdministratorsOnly } from './layouts/AdminLayout.tsx';
import { ClientLayout } from './layouts/ClientLayout.tsx';
import { AlwaysEnglish, usePageLanguage, useT } from './i18n/index.ts';
import { api, ApiError, errorText } from './lib/api.ts';
import { checkOwner, clearPersistedCache, isKept, persistCache } from './lib/persist.ts';
import { useScrollMemory, wasDiscarded } from './lib/restore.ts';
import { UserContext } from './lib/session.ts';
import { Business } from './pages/admin/Business.tsx';
import { Leads } from './pages/admin/Leads.tsx';
import { MeetingEntry } from './pages/admin/MeetingEntry.tsx';
import { Meetings } from './pages/admin/Meetings.tsx';
import { Overview } from './pages/admin/Overview.tsx';
import { Publishing } from './pages/admin/Publishing.tsx';
import { Settings } from './pages/admin/Settings.tsx';
import { System } from './pages/admin/System.tsx';
import { Team } from './pages/admin/Team.tsx';
import { MeetingPage, NewMeeting } from './pages/Meeting.tsx';
import { QuickLead } from './pages/QuickLead.tsx';
import { QuickLeadDevice, QuickLeadLink } from './pages/QuickLeadLink.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { Website, WebsiteApp, WebsiteReview } from './pages/Website.tsx';
import { recorder } from './recorder/recorder.ts';

export function App() {
  const { pathname } = useLocation();
  // The Quick lead link works without signing in, and shows nothing of the application.
  if (pathname.startsWith('/q/')) return <LinkApp />;
  return <SignedInApp />;
}

function LinkApp() {
  usePageLanguage();
  return (
    <Routes>
      <Route path="/q/:token" element={<QuickLeadLink />} />
      <Route path="*" element={<QuickLeadLink />} />
    </Routes>
  );
}

function SignedInApp() {
  const t = useT();
  const queries = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const user = await api.me();
      // What this tab kept for another account is dropped before anything is drawn.
      checkOwner(queries, user.id);
      return user;
    },
  });
  const { pathname } = useLocation();
  const admin = pathname.startsWith('/admin');
  usePageLanguage(admin && !!me.data);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => recorder.busy && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  // A new page opens at the top; back, forward and a reload return to where the page was scrolled.
  useScrollMemory();
  // The account's lists are kept for this tab, so a reload (Chrome discarding the tab) draws at once.
  const userId = me.data?.id ?? null;
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    if (userId) return persistCache(queries, userId);
  }, [queries, userId]);
  useEffect(() => {
    if (!signedOut) return;
    clearPersistedCache();
    queries.removeQueries({ predicate: (q) => isKept(q.queryKey) });
  }, [queries, signedOut]);

  // Back from a discarded tab: no loading screen for the moment the server takes to answer.
  if (me.isPending) return wasDiscarded() ? null : <Spinner page />;
  if (me.error) {
    // The address stays, so the requested page opens after signing in.
    if (me.error instanceof ApiError && me.error.status === 401) {
      // Quick lead on a device that opened the Quick lead link: the link's page, no sign-in. A
      // session always comes first (this is reached only without one).
      if (pathname === '/leads/new') return <QuickLeadDevice otherwise={<SignIn />} />;
      // The old sign-up address: only a short note that organizations are not created here.
      if (pathname === '/signup') return <SignIn signup />;
      return <SignIn />;
    }
    return (
      <main className="page">
        <Notice kind="error">{errorText(me.error, t)}</Notice>
      </main>
    );
  }
  return (
    <UserContext value={me.data}>
      {/* The admin panel stays in English */}
      <AlwaysEnglish value={admin}>
        <SkipLink />
        <Routes>
          <Route element={<ClientLayout />}>
            <Route path="/" element={<NewMeeting />} />
            <Route path="/meetings/:id" element={<MeetingPage />} />
            <Route path="/leads/new" element={<QuickLead />} />
          </Route>
          {/* The website fills the window, as for its visitors */}
          <Route path="/websites/:id" element={<Website />} />
          <Route path="/websites/:id/app" element={<WebsiteApp />} />
          {/* The same, for the team: state, checks and decisions in a bar above it */}
          <Route path="/admin/websites/:id" element={<WebsiteReview />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="meetings" element={<Meetings />} />
            <Route path="meetings/:id" element={<MeetingEntry />} />
            <Route path="businesses/:id" element={<Business />} />
            <Route path="publishing" element={<Publishing />} />
            <Route path="leads" element={<Leads />} />
            <Route element={<AdministratorsOnly />}>
              <Route path="team" element={<Team />} />
              <Route path="system" element={<System />} />
              <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
          {/* Addresses from before the admin panel had its own */}
          <Route path="/meetings" element={<Navigate to="/admin/meetings" replace />} />
          <Route path="/publishing" element={<Navigate to="/admin/publishing" replace />} />
          <Route path="/businesses/:id" element={<OldBusiness />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AlwaysEnglish>
    </UserContext>
  );
}

function SkipLink() {
  return (
    <a className="skip" href="#main">
      {useT().common.skip}
    </a>
  );
}

function OldBusiness() {
  return <Navigate to={`/admin/businesses/${useParams().id}`} replace />;
}
