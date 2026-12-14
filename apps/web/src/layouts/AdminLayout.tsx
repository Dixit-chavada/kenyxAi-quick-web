import { Activity, ArrowLeft, Globe, House, Rows3, Users } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useUser } from '../lib/session.ts';
import { PageBoundary, RecordingLink, SignOut } from './Session.tsx';

const SECTIONS = [
  { to: '/admin', name: 'Overview', Icon: House },
  { to: '/admin/meetings', name: 'Meetings', Icon: Rows3 },
  { to: '/admin/publishing', name: 'Publishing', Icon: Globe },
  { to: '/admin/team', name: 'Team', Icon: Users, adminOnly: true },
  { to: '/admin/system', name: 'System', Icon: Activity, adminOnly: true },
];

/** The work tool for the team: its own navigation, and a way back to recording. */
export function AdminLayout() {
  const { pathname } = useLocation();
  const me = useUser();
  return (
    <>
      <header className="rail">
        <Link to="/admin">
          <img src="/logo-horizontal.png" alt="KenyxAI admin panel" className="logo" />
        </Link>
        <RecordingLink />
        <Link className="button leave" to="/">
          <ArrowLeft size={18} aria-hidden /> <span>Back to the recorder</span>
        </Link>
        <nav aria-label="Admin">
          {SECTIONS.filter((s) => !s.adminOnly || me.role === 'ADMIN').map(({ to, name, Icon }) => (
            <NavLink key={to} to={to} end={to === '/admin'}>
              <Icon aria-hidden /> {name}
            </NavLink>
          ))}
        </nav>
        <div className="who">
          <p>
            <strong>{me.name}</strong>
            <span>{me.organization}</span>
          </p>
          <SignOut />
        </div>
      </header>
      <main id="main" className="page work" tabIndex={-1}>
        <PageBoundary key={pathname}>
          <Outlet />
        </PageBoundary>
      </main>
    </>
  );
}

/** Says so when a section is for administrators, before any of its requests are sent. */
export function AdministratorsOnly() {
  if (useUser().role === 'ADMIN') return <Outlet />;
  return (
    <div className="empty">
      <h1>You have no access to this section</h1>
      <p>It is for administrators. Ask an administrator of your organization if you need it.</p>
      <Link className="button" to="/admin">
        Go to the overview
      </Link>
    </div>
  );
}
