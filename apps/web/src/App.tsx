import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Notice, Spinner } from './components/ui.tsx';
import { AdminLayout, AdministratorsOnly } from './layouts/AdminLayout.tsx';
import { ClientLayout } from './layouts/ClientLayout.tsx';
import { api, ApiError, errorText } from './lib/api.ts';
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
  if (pathname.startsWith('/q/')) {
    return (
      <Routes>
        <Route path="/q/:token" element={<QuickLeadLink />} />
        <Route path="*" element={<QuickLeadLink />} />
      </Routes>
    );
  }
  return <SignedInApp />;
}

function SignedInApp() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const { pathname } = useLocation();
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => recorder.busy && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  useEffect(() => {
    // Newer browsers return a promise here, which must not become the effect's clean-up.
    void window.scrollTo(0, 0);
  }, [pathname]);

  if (me.isPending) return <Spinner page />;
  if (me.error) {
    // The address stays, so the requested page opens after signing in.
    if (me.error instanceof ApiError && me.error.status === 401) {
      // Quick lead on a device that opened the Quick lead link: the link's page, no sign-in. A
      // session always comes first (this is reached only without one).
      if (pathname === '/leads/new') return <QuickLeadDevice otherwise={<SignIn />} />;
      // Create a new organization, when public sign-up is on (ALLOW_SIGNUP); otherwise a short note.
      if (pathname === '/signup') return <SignIn signup />;
      return <SignIn />;
    }
    return (
      <main className="page">
        <Notice kind="error">{errorText(me.error)}</Notice>
      </main>
    );
  }
  return (
    <UserContext value={me.data}>
      <a className="skip" href="#main">
        Skip to content
      </a>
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
    </UserContext>
  );
}

function OldBusiness() {
  return <Navigate to={`/admin/businesses/${useParams().id}`} replace />;
}
