import type { SessionSummary } from '@kenyx/shared';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router-dom';
import { SessionBadge } from '../../components/Badge.tsx';
import { Mark } from '../../components/Mark.tsx';
import { Failure, Spinner } from '../../components/ui.tsx';
import { dateTime, sessionLabel } from '../../lib/labels.ts';
import { useMeetings } from '../../lib/run.ts';

const GROUPS = [
  { title: 'Waiting for you', has: ['plain', 'wait', 'bad'] },
  { title: 'In progress', has: ['busy'] },
  { title: 'Finished', has: ['ok'] },
];

export function Meetings() {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const list = useMeetings(term);
  return (
    <>
      <div className="head">
        <h1>Meetings</h1>
        <Link className="button primary" to="/">
          <Plus size={18} aria-hidden /> Record a meeting
        </Link>
      </div>
      <div className="search">
        <Search size={18} aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by title"
          aria-label="Search meetings"
        />
      </div>
      <Failure error={list.error} />
      {list.isPending && <Spinner />}
      {list.data?.length === 0 && (
        <div className="empty">
          <Mark tone="plain" />
          <p>{term ? 'No meeting has this title.' : 'No meetings yet. Record the first one.'}</p>
        </div>
      )}
      {GROUPS.map(({ title, has }) => {
        const rows = list.data?.filter((m) => has.includes(sessionLabel(m.status).tone)) ?? [];
        return rows.length ? (
          <section key={title} className="group">
            <h2>
              {title} <span>{rows.length}</span>
            </h2>
            <MeetingList meetings={rows} />
          </section>
        ) : null;
      })}
    </>
  );
}

/** Leads to the admin entry of each meeting, or with `open` to the meeting itself. */
export function MeetingList({ meetings, open }: { meetings: SessionSummary[]; open?: boolean }) {
  return (
    <ul className="list">
      {meetings.map((m) => (
        <Row key={m.id} meeting={m} to={`${open ? '' : '/admin'}/meetings/${m.id}`} />
      ))}
    </ul>
  );
}

function Row({ meeting: m, to }: { meeting: SessionSummary; to: string }) {
  return (
    <li>
      <Link to={to}>
        <span className="list-main">
          <strong>{m.title}</strong>
          <span className="muted">
            {dateTime(m.createdAt)} · {m.createdBy}
            {m.ownerCount > 0 && ` · ${m.ownerCount}\u00a0${m.ownerCount === 1 ? 'owner' : 'owners'}`}
          </span>
        </span>
        <SessionBadge status={m.status} />
        <ChevronRight size={20} aria-hidden />
      </Link>
    </li>
  );
}
