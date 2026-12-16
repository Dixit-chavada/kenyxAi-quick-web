import { useQuery } from '@tanstack/react-query';
import { Children, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WebsiteBadge } from '../../components/Badge.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Cards, Tabs, useTab } from '../../components/Tabs.tsx';
import { Failure, Notice, Part, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useBackState } from '../../lib/back.ts';
import { dateTime } from '../../lib/labels.ts';
import { useMeetings } from '../../lib/run.ts';
import { useUser } from '../../lib/session.ts';
import { countIn, countsOf, MEETING_TABS, MeetingList } from './Meetings.tsx';

const FAILED = MEETING_TABS.find((t) => t.key === 'failed')!.states!;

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
  const tabs = [
    { key: 'transcripts', label: 'Transcripts to review', count: countIn(counts, ['REVIEW_READY']) },
    { key: 'names', label: 'Names to confirm', count: names.length },
    { key: 'websites', label: 'Websites to review', count: sites.length },
    { key: 'failed', label: 'Failed work', count: countIn(counts, FAILED), bad: true },
    { key: 'recent', label: 'Recent meetings', count: countIn(counts, null) },
  ];
  const [selected, select] = useTab(tabs);
  const back = useBackState('Back to overview');
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <PageHeader title="Overview">
        <p className="muted">
          {today} · {role === 'OPERATOR' ? 'your meetings' : 'your organization'}
        </p>
      </PageHeader>
      <Setup />
      <Cards cards={tabs.filter((t) => t.key !== 'recent')} selected={selected} onSelect={select} />
      <Failure error={meetings.error ?? summary.error} />
      <Tabs label="What needs attention" tabs={tabs} selected={selected} onSelect={select}>
        {meetings.isPending && <Spinner />}
        {meetings.data && selected === 'transcripts' && (
          <Rows empty="No transcript is waiting for review.">
            {transcripts.length > 0 && <MeetingList meetings={transcripts} open />}
          </Rows>
        )}
        {selected === 'names' && (
          <Rows empty={summary.data && 'Every business name is confirmed.'}>
            {names.length > 0 && (
              <>
                <p className="muted">Approval waits until a person has confirmed the business name.</p>
                <ul className="rows">
                  {names.map((c) => (
                    <li key={c.businessId}>
                      <p>
                        <Link to={`/admin/businesses/${c.businessId}`}>
                          {c.businessName ?? 'Business name missing'}
                        </Link>
                        {c.ownerName && <small className="muted">{c.ownerName}</small>}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Rows>
        )}
        {selected === 'websites' && (
          <Rows empty={summary.data && 'No website is waiting for a decision.'}>
            {sites.length > 0 && (
              <ul className="rows long">
                {sites.map((c) => (
                  <li key={c.websiteId}>
                    <p>
                      <Link to={`/admin/websites/${c.websiteId}`} state={back}>
                        {c.businessName ?? 'Business name missing'}
                      </Link>
                      {c.ownerName && <small className="muted">{c.ownerName}</small>}
                    </p>
                    <WebsiteBadge status={c.status} />
                  </li>
                ))}
              </ul>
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
            {list.length > 6 && <Link to="/admin/meetings">All meetings</Link>}
          </Rows>
        )}
      </Tabs>
    </>
  );
}

/** A tab's rows, or a calm line when it has none. */
function Rows({ empty, children }: { empty: string | false | undefined; children: ReactNode }) {
  const has = Children.toArray(children).length > 0;
  if (has) return <div className="tab-rows">{children}</div>;
  return empty ? <p className="muted tab-empty">{empty}</p> : null;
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
            {f.sessionId && (
              <Link className="button" to={`/admin/meetings/${f.sessionId}`}>
                Open meeting
              </Link>
            )}
          </li>
        ))}
      </ul>
      {failed.length > 0 && <Link to="/admin/system">All background work</Link>}
    </Part>
  );
}
