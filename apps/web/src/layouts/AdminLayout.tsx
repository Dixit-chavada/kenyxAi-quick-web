import {
  Activity,
  ArrowLeft,
  ChevronDown,
  Globe,
  House,
  Plus,
  Rows3,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AiAccountsBanner } from '../components/AiAccountsBanner.tsx';
import { PageTitle, type Heading } from '../lib/pageTitle.ts';
import { useUser } from '../lib/session.ts';
import { PageBoundary, RecordingLink, SignOut } from './Session.tsx';

const SECTIONS = [
  { to: '/admin', name: 'Overview', Icon: House },
  { to: '/admin/meetings', name: 'Meetings', Icon: Rows3 },
  { to: '/admin/publishing', name: 'Publishing', Icon: Globe },
  { to: '/admin/leads', name: 'Leads', Icon: UserPlus },
  { to: '/admin/team', name: 'Team', Icon: Users, adminOnly: true },
  { to: '/admin/system', name: 'System', Icon: Activity, adminOnly: true },
  { to: '/admin/settings', name: 'Settings', Icon: Settings, adminOnly: true },
];

/** The section a path belongs to: businesses are reached from meetings, websites from publishing. */
function sectionOf(pathname: string) {
  if (pathname.startsWith('/admin/businesses')) return SECTIONS[1]!;
  if (pathname.startsWith('/admin/websites')) return SECTIONS[2]!;
  return (
    [...SECTIONS].sort((a, b) => b.to.length - a.to.length).find((s) => pathname.startsWith(s.to)) ??
    SECTIONS[0]!
  );
}

/** The kind of page shown, for page-specific styling: system, meeting, business, or the section. */
function viewOf(pathname: string) {
  if (/^\/admin\/meetings\/[^/]+/.test(pathname)) return 'meeting';
  if (pathname.startsWith('/admin/businesses/')) return 'business';
  return pathname.split('/')[2] || 'overview';
}

const ROLE_NAMES: Record<string, string> = {
  ADMIN: 'Administrator',
  REVIEWER: 'Reviewer',
  OPERATOR: 'Operator',
};

/** Who is signed in, in the top bar; it opens to the account's email, role and Sign out. */
function UserMenu() {
  const me = useUser();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent | KeyboardEvent) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        el.open = false;
        el.querySelector('summary')?.focus();
      } else if (!el.contains(e.target as Node)) {
        el.open = false;
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const initials = me.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <details ref={menu} className="me-menu">
      <summary className="me" title={`${me.name}, ${me.organization}`}>
        <span className="avatar" aria-hidden>
          {initials}
        </span>
        <span>
          <strong>{me.name}</strong>
          <small>{me.organization}</small>
        </span>
        <ChevronDown className="me-caret" size={16} aria-hidden />
      </summary>
      <div className="me-panel">
        <p>
          <small className="muted">Signed in as</small>
          <span className="me-email">{me.email}</span>
          <small className="me-role">{ROLE_NAMES[me.role] ?? me.role}</small>
        </p>
        <SignOut />
      </div>
    </details>
  );
}

/** The work tool for the team: its own navigation, a top bar, and a way back to recording. */
export function AdminLayout() {
  const { pathname } = useLocation();
  const me = useUser();
  const [heading, setHeading] = useState<Heading | null>(null);
  const section = sectionOf(pathname);
  const deeper = pathname.replace(/\/$/, '') !== section.to;
  return (
    <>
      <header className="rail">
        <Link className="rail-brand" to="/admin">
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
          <SignOut />
        </div>
      </header>
      <main id="main" className="page work" data-view={viewOf(pathname)} tabIndex={-1}>
        <div className="topbar">
          <nav className="crumbs" aria-label="You are here">
            {deeper ? (
              <>
                <Link to={section.to}>{section.name}</Link>
                {heading?.trail?.map((c) => (
                  <Fragment key={c.to}>
                    <span aria-hidden>/</span>
                    <Link className="crumb-step" to={c.to} title={c.label}>
                      {c.label}
                    </Link>
                  </Fragment>
                ))}
                <span aria-hidden>/</span>
                <span aria-current="page">{heading?.title ?? ''}</span>
              </>
            ) : (
              <span aria-current="page">{section.name}</span>
            )}
          </nav>
          <div className="topbar-end">
            <Link className="button primary new-meeting" to="/" aria-label="Record a meeting">
              <Plus size={18} aria-hidden />
              <span>Record a meeting</span>
            </Link>
            <UserMenu />
          </div>
        </div>
        {me.role === 'ADMIN' && !pathname.startsWith('/admin/settings') && <AiAccountsBanner />}
        <PageTitle value={setHeading}>
          <PageBoundary key={pathname}>
            <Outlet />
          </PageBoundary>
        </PageTitle>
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
