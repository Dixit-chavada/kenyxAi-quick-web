import { isDateTitle, type MeetingBusiness, type SessionStatus, type SessionSummary } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronRight,
  ClipboardList,
  FileText,
  Globe,
  LoaderCircle,
  Pause,
  Play,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SessionBadge } from '../../components/Badge.tsx';
import { Mark } from '../../components/Mark.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Cards, Tabs, useTab, type Card } from '../../components/Tabs.tsx';
import { Failure, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useBackState } from '../../lib/back.ts';
import { dateTime, duration } from '../../lib/labels.ts';
import { useMeetings } from '../../lib/run.ts';
import { useUser } from '../../lib/session.ts';
import { useQueryText } from '../../lib/urlState.ts';

/** The states behind each tab of the Meetings page. */
export const MEETING_TABS: { key: string; label: string; states: SessionStatus[] | null; bad?: boolean }[] = [
  { key: 'all', label: 'All', states: null },
  { key: 'review', label: 'Review transcript', states: ['REVIEW_READY'] },
  {
    key: 'processing',
    label: 'Processing',
    states: ['RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION', 'SUBMITTED', 'PROCESSING'],
  },
  { key: 'ready', label: 'Websites ready', states: ['COMPLETED', 'PARTIALLY_COMPLETED'] },
  {
    key: 'failed',
    label: 'Failed',
    states: ['RECORDING_FAILED', 'AUDIO_UPLOAD_FAILED', 'TRANSCRIPTION_FAILED', 'PROCESSING_FAILED'],
    bad: true,
  },
  { key: 'cancelled', label: 'Cancelled', states: ['CANCELLED'] },
];

/** The icon and the line under the count of each summary card. */
const CARD_LOOK: Record<string, Pick<Card, 'icon' | 'note'>> = {
  review: { icon: <FileText />, note: { some: 'Waiting for you', none: 'All clear' } },
  processing: { icon: <LoaderCircle />, note: { some: 'In progress', none: 'Nothing running' } },
  ready: { icon: <Globe />, note: { some: 'Ready to share' } },
  failed: { icon: <TriangleAlert />, note: { some: 'Needs a look', none: 'All clear' } },
};

/** Adds up the meetings per state for each tab. */
export function countIn(counts: Partial<Record<SessionStatus, number>>, states: SessionStatus[] | null) {
  return Object.entries(counts).reduce(
    (sum, [s, n]) => sum + (!states || states.includes(s as SessionStatus) ? (n ?? 0) : 0),
    0,
  );
}

/** Meetings per state, from a list (while searching, or before the server's counts arrive). */
export function countsOf(list: SessionSummary[]) {
  const counts: Partial<Record<SessionStatus, number>> = {};
  for (const m of list) counts[m.status] = (counts[m.status] ?? 0) + 1;
  return counts;
}

export function Meetings() {
  const { role } = useUser();
  // In the address, so a reload keeps it (with the tab): ?tab=all&q=patel
  const [search, setSearch] = useQueryText('q');
  const term = useDeferredValue(search.trim());
  const list = useMeetings(term);
  // Counted again whenever the list is fetched again, so the two never disagree for long.
  const summary = useQuery({
    queryKey: ['meetings-summary', list.dataUpdatedAt],
    queryFn: api.meetingsSummary,
    placeholderData: (prev) => prev,
  });
  // While searching, the counts are of what the search found.
  const counts = (!term && summary.data?.counts) || countsOf(list.data ?? []);
  const tabs = MEETING_TABS.map((t) => ({ ...t, count: countIn(counts, t.states) }));
  const [selected, select] = useTab(tabs);
  const tab = tabs.find((t) => t.key === selected)!;
  const rows = list.data?.filter((m) => !tab.states || tab.states.includes(m.status)) ?? [];
  return (
    <>
      <PageHeader title="Meetings">
        <p className="muted">{role === 'OPERATOR' ? 'Your meetings' : 'All meetings of your organization'}</p>
      </PageHeader>
      <Cards
        cards={tabs
          .filter((t) => t.key !== 'all' && t.key !== 'cancelled')
          .map((t) => ({ ...t, ...CARD_LOOK[t.key] }))}
        selected={selected}
        onSelect={select}
      />
      <div className="search">
        <Search size={18} aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, business or number"
          aria-label="Search meetings"
        />
      </div>
      <Failure error={list.error} />
      <Tabs label="Meetings by state" tabs={tabs} selected={selected} onSelect={select}>
        {list.isPending && <Spinner />}
        {list.data && !rows.length && (
          <div className="empty">
            <Mark tone="plain" />
            <p>
              {term
                ? 'No meeting matches this search.'
                : list.data.length
                  ? 'Nothing here.'
                  : 'No meetings yet. Record the first one.'}
            </p>
          </div>
        )}
        {rows.length > 0 && <MeetingList meetings={rows} />}
      </Tabs>
    </>
  );
}

/** Leads to the admin entry of each meeting, or with `open` to the meeting itself. */
export function MeetingList({ meetings, open }: { meetings: SessionSummary[]; open?: boolean }) {
  const back = useBackState(useBackLabel());
  const audio = meetings.some((m) => m.audio?.length);
  return (
    <ul className={`list with-audio${audio ? '' : ' no-audio'}`}>
      {meetings.map((m) => (
        <Row key={m.id} meeting={m} to={`${open ? '' : '/admin'}/meetings/${m.id}`} back={back} />
      ))}
    </ul>
  );
}

/** What the way back from a meeting says, by the page the list is on. */
function useBackLabel() {
  const { pathname } = useLocation();
  return pathname.startsWith('/admin/meetings') ? 'Back to meetings' : 'Back to overview';
}

/**
 * The meeting's own page in the admin panel, as a small link of its own beside the row's link (never
 * inside it), in the same place as the meeting link of a business row.
 */
export function MeetingDetailsLink({ id, back }: { id: string; back?: unknown }) {
  return (
    <Link className="meeting-chip list-meeting" to={`/admin/meetings/${id}`} state={back}>
      <ClipboardList size={16} aria-hidden />
      <span>Meeting details</span>
    </Link>
  );
}

/** How many owners a row lists before "and 2 more owners". */
const LISTED = 3;

/**
 * The owners heard, in the order they spoke: the business name, then the owner, mobile number and
 * place on a muted line. `lead` makes the business names the row's main line (the title is a date).
 */
function Owners({ list, lead }: { list: MeetingBusiness[]; lead: boolean }) {
  const more = list.length - LISTED;
  return (
    <span className={`list-owners${lead ? ' lead' : ''}`}>
      {list.slice(0, LISTED).map((b, i) => {
        const details = [
          b.owner && <span key="owner">{b.owner}</span>,
          b.mobile && (
            <span key="mobile" className="list-mobile">
              {b.mobile}
              {b.mobileUnsure && (
                <span className="list-tag list-check" title="The number may be incomplete or misheard">
                  check
                </span>
              )}
            </span>
          ),
          b.area && <span key="area">{b.area}</span>,
        ].filter(Boolean);
        return (
          <span key={i} className="list-owner">
            <span className="list-business">
              {b.name ?? <span className="list-area">Business name not heard</span>}
              {b.name && b.provisional && <span className="list-tag">name not confirmed</span>}
              {b.held && (
                <span
                  className="list-tag list-check"
                  title="Something was not heard clearly. Open the meeting to check it."
                >
                  waiting for a check
                </span>
              )}
            </span>
            {details.length > 0 && (
              <span className="list-who">
                {details.map((d, j) => (
                  <Fragment key={j}>
                    {j > 0 && ' · '}
                    {d}
                  </Fragment>
                ))}
              </span>
            )}
          </span>
        );
      })}
      {more > 0 && <span className="list-area">{`and ${more} more ${more === 1 ? 'owner' : 'owners'}`}</span>}
    </span>
  );
}

/**
 * A meeting: the owners heard in it with their businesses and numbers in place of a title that is
 * only the date, otherwise the title a person typed with the owners below it. The date and who ran
 * the meeting stay on the last line; a failure says why.
 */
function Row({ meeting: m, to, back }: { meeting: SessionSummary; to: string; back: unknown }) {
  const heard = m.businesses ?? [];
  const byOwners = heard.length > 0 && isDateTitle(m.title);
  return (
    <li className={m.audio?.length ? 'has-audio' : undefined}>
      <Link to={to}>
        <span className="list-main">
          {!byOwners && <strong>{m.title}</strong>}
          {heard.length > 0 && <Owners list={heard} lead={byOwners} />}
          <span className="muted">
            {dateTime(m.createdAt)} · {m.createdBy}
            {m.ownerCount > 0 && ` · ${m.ownerCount}\u00a0${m.ownerCount === 1 ? 'owner' : 'owners'}`}
          </span>
          {m.failure && (
            <span className="list-failure" title={m.failure.reason}>
              {m.failure.reason}
            </span>
          )}
        </span>
        <SessionBadge status={m.status} />
        <ChevronRight size={20} aria-hidden />
      </Link>
      <MeetingDetailsLink id={m.id} back={back} />
      {!!m.audio?.length && <Listen title={m.title} recordings={m.audio} />}
    </li>
  );
}

/** The recording playing in the list now: starting another one pauses it. */
let playing: HTMLAudioElement | null = null;

/**
 * Plays a meeting's recordings one after another from the list, without opening the meeting. Nothing
 * is downloaded until it is pressed. It sits beside the row's link, so pressing it never navigates.
 */
function Listen({
  title,
  recordings,
}: {
  title: string;
  recordings: { id: string; durationSeconds: number | null }[];
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [part, setPart] = useState(0);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const before = recordings.slice(0, part).reduce((sum, r) => sum + (r.durationSeconds ?? 0), 0);
  const total = recordings.reduce((sum, r) => sum + (r.durationSeconds ?? 0), 0);
  // The next part starts once its source is set.
  const next = useRef(false);
  useEffect(() => {
    const el = audio.current;
    if (!next.current || !el) return;
    next.current = false;
    void el.play()?.catch(() => setOn(false));
  }, [part]);
  useEffect(() => {
    const el = audio.current;
    return () => {
      el?.pause();
      if (playing === el) playing = null;
    };
  }, []);
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (playing && playing !== el) playing.pause();
    playing = el;
    void el.play()?.catch(() => setOn(false));
  };
  return (
    <span className="list-listen">
      <button
        type="button"
        className="listen"
        onClick={toggle}
        aria-label={`${on ? 'Pause' : 'Play'} recording of ${title}`}
        aria-pressed={on}
      >
        {on ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
        <span className="listen-time">
          {on || at > 0 || part > 0 ? `${duration(before + at)} / ` : ''}
          {duration(total)}
        </span>
      </button>
      <audio
        ref={audio}
        preload="none"
        src={`/api/recordings/${recordings[part]!.id}/audio`}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onEnded={() => {
          if (part + 1 < recordings.length) {
            next.current = true;
            setPart(part + 1);
            setAt(0);
          } else {
            setPart(0);
            setAt(0);
          }
        }}
      />
    </span>
  );
}
