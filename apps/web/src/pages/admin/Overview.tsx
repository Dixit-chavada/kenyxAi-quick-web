import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FileText, Globe, Tag, TriangleAlert } from 'lucide-react';
import { Children, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Calm, NameRows, WebsiteRows } from '../../components/BusinessRows.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Cards, Tabs, useTab, type Card } from '../../components/Tabs.tsx';
import { Failure, Notice, Part, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useBackState } from '../../lib/back.ts';
import { dateTime } from '../../lib/labels.ts';
import { useMeetings } from '../../lib/run.ts';
import { useUser } from '../../lib/session.ts';
import { countIn, countsOf, MEETING_TABS, MeetingDetailsLink, MeetingList } from './Meetings.tsx';

const FAILED = MEETING_TABS.find((t) => t.key === 'failed')!.states!;
/** How many rows a group of the All tab shows before "See all". */
const GROUP = 5;
const BACK = 'Back to overview';

export function Overview() {
  const { role } = useUser();
  const meetings = useMeetings();
  const list = meetings.data ?? [];
  const summary = useQuery({
    queryKey: ['meetings-summary', meetings.dataUpdatedAt],
    queryFn: api.meetingsSummary,
    placeholderData: (prev) => prev,
  });
  const counts = summary.data?.counts ?? countsOf(list);
  const names = summary.data?.names ?? [];
  const sites = summary.data?.websites ?? [];
  const transcripts = list.filter((m) => m.status === 'REVIEW_READY');
  const failed = list.filter((m) => FAILED.includes(m.status));
  const waiting = { some: 'Waiting for you', none: 'All clear' };
  const attention: Card[] = [
    {
      key: 'transcripts',
      label: 'Transcripts to review',
      count: countIn(counts, ['REVIEW_READY']),
      icon: <FileText />,
      note: waiting,
    },
    { key: 'names', label: 'Names to confirm', count: names.length, icon: <Tag />, note: waiting },
    { key: 'websites', label: 'Websites to review', count: sites.length, icon: <Globe />, note: waiting },
    {
      key: 'failed',
      label: 'Failed work',
      count: countIn(counts, FAILED),
      bad: true,
      icon: <TriangleAlert />,
      note: { some: 'Needs a look', none: 'All clear' },
    },
  ];
  const recent = countIn(counts, null);
  const tabs = [
    // Everything that waits for a person, with the recent meetings below it
    { key: 'all', label: 'All', count: attention.reduce((n, t) => n + t.count, 0) },
    ...attention,
    { key: 'recent', label: 'Recent meetings', count: recent },
  ];
  const [selected, select] = useTab(tabs, 'all');
  const count = (key: string) => tabs.find((t) => t.key === key)!.count;
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <PageHeader title="Overview">
        <p className="muted">
          {today} · {role === 'OPERATOR' ? 'your meetings' : 'your organization'}
        </p>
      </PageHeader>
      <Setup />
      <Cards cards={attention} selected={selected} onSelect={select} />
      <Failure error={meetings.error ?? summary.error} />
      <Tabs label="What needs attention" tabs={tabs} selected={selected} onSelect={select}>
        {meetings.isPending && <Spinner />}
        {selected === 'all' && meetings.data && summary.data && (
          <div className="groups">
            <Group
              title="Transcripts to review"
              count={count('transcripts')}
              rows={transcripts.length}
              onAll={() => select('transcripts')}
            >
              <MeetingList meetings={transcripts.slice(0, GROUP)} />
            </Group>
            <Group
              title="Names to confirm"
              count={names.length}
              rows={names.length}
              onAll={() => select('names')}
            >
              <NameRows rows={names.slice(0, GROUP)} label={BACK} />
            </Group>
            <Group
              title="Websites to review"
              count={sites.length}
              rows={sites.length}
              onAll={() => select('websites')}
            >
              <WebsiteRows rows={sites.slice(0, GROUP)} label={BACK} />
            </Group>
            <Group
              title="Failed work"
              count={count('failed')}
              rows={failed.length}
              onAll={() => select('failed')}
            >
              <MeetingList meetings={failed.slice(0, GROUP)} />
            </Group>
            <Group title="Recent meetings" count={recent} rows={list.length} onAll={() => select('recent')}>
              <MeetingList meetings={list.slice(0, GROUP)} />
            </Group>
            {!list.length && !names.length && !sites.length && (
              <Calm text="Nothing needs you right now. Record a meeting to get started." />
            )}
          </div>
        )}
        {meetings.data && selected === 'transcripts' && (
          <Rows empty="No transcript is waiting for review.">
            {transcripts.length > 0 && <MeetingList meetings={transcripts} />}
          </Rows>
        )}
        {selected === 'names' && (
          <Rows empty={summary.data && 'Every business name is confirmed.'}>
            {names.length > 0 && (
              <>
                <p className="muted tab-note">
                  Approval waits until a person has confirmed the business name.
                </p>
                <NameRows rows={names} label={BACK} />
              </>
            )}
          </Rows>
        )}
        {selected === 'websites' && (
          <Rows empty={summary.data && 'No website is waiting for a decision.'}>
            {sites.length > 0 && (
              <>
                <p className="muted tab-note">Open a preview to approve the website or ask for changes.</p>
                <WebsiteRows rows={sites} label={BACK} />
              </>
            )}
          </Rows>
        )}
        {meetings.data && selected === 'failed' && (
          <>
            <Rows empty="Nothing has failed.">{failed.length > 0 && <MeetingList meetings={failed} />}</Rows>
            {role === 'ADMIN' && <FailedJobs />}
          </>
        )}
        {meetings.data && selected === 'recent' && (
          <Rows empty="No meetings yet. Record the first one.">
            {list.length > 0 && <MeetingList meetings={list.slice(0, 6)} />}
            {list.length > 6 && (
              <Link className="see-all" to="/admin/meetings">
                All meetings <ArrowRight size={16} aria-hidden />
              </Link>
            )}
          </Rows>
        )}
      </Tabs>
    </>
  );
}

/** A group of the All tab: its title and count, a few rows, and the way to all of them. Hidden when empty. */
function Group({
  title,
  count,
  rows,
  onAll,
  children,
}: {
  title: string;
  count: number;
  /** How many rows there are to show */
  rows: number;
  onAll: () => void;
  children: ReactNode;
}) {
  if (!rows) return null;
  return (
    <section className="group-panel" aria-label={title}>
      <header>
        <h2>
          {title} <span className="tab-count">{count}</span>
        </h2>
        {count > GROUP && (
          <button type="button" className="quiet see-all" onClick={onAll}>
            See all {count} <ArrowRight size={16} aria-hidden />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

/** A tab's rows, or a calm line when it has none. */
function Rows({ empty, children }: { empty: string | false | undefined; children: ReactNode }) {
  const has = Children.toArray(children).length > 0;
  if (has) return <div className="tab-rows">{children}</div>;
  return empty ? <Calm text={empty} /> : null;
}

/** Missing services, named here because the recording screen does not mention them. */
function Setup() {
  const { data } = useQuery({ queryKey: ['features'], queryFn: api.features });
  const missing = data
    ? [data.stt, data.text, data.image].flatMap((f) => (f.message ? [f.message] : []))
    : [];
  if (!missing.length) return null;
  return (
    <Notice kind="warn">
      <strong>Not everything is set up on this server</strong>
      <ul>
        {missing.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </Notice>
  );
}

function FailedJobs() {
  const queue = useQuery({ queryKey: ['queue'], queryFn: api.queue });
  const back = useBackState(BACK);
  const failed = queue.data?.failed ?? [];
  return (
    <Part title="Background work that failed">
      <Failure error={queue.error} />
      {queue.data && !failed.length && <p className="muted">No background work has failed.</p>}
      <ul className="rows">
        {failed.slice(0, 5).map((f) => (
          <li key={f.id}>
            <p>
              <strong>{f.error ?? 'Some owners failed'}</strong>
              <small className="muted">{dateTime(f.at)}</small>
            </p>
            {f.sessionId && <MeetingDetailsLink id={f.sessionId} back={back} />}
          </li>
        ))}
      </ul>
      {failed.length > 0 && <Link to="/admin/system">All background work</Link>}
    </Part>
  );
}
