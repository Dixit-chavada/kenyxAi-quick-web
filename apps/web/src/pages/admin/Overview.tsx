import type { SessionStatus } from '@kenyx/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { WebsiteBadge } from '../../components/Badge.tsx';
import { Failure, Notice, Part, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { nameUnconfirmed } from '../../lib/startup.ts';
import { dateTime } from '../../lib/labels.ts';
import { useMeetings } from '../../lib/run.ts';
import { useUser } from '../../lib/session.ts';
import { MeetingList } from './Meetings.tsx';

const WITH_WEBSITES: SessionStatus[] = ['COMPLETED', 'PARTIALLY_COMPLETED'];
const TO_DECIDE = ['AWAITING_REVIEW', 'CHANGES_REQUESTED'];

export function Overview() {
  const { role } = useUser();
  const meetings = useMeetings();
  const list = meetings.data ?? [];
  const transcripts = list.filter((m) => m.status === 'REVIEW_READY');
  return (
    <>
      <h1>Overview</h1>
      <Setup />
      <Failure error={meetings.error} />
      {meetings.isPending && <Spinner />}
      {meetings.data && (
        <>
          {transcripts.length > 0 && (
            <Part title="Transcripts to review">
              <MeetingList meetings={transcripts.slice(0, 5)} open />
            </Part>
          )}
          <Websites
            meetings={list
              .filter((m) => WITH_WEBSITES.includes(m.status))
              .slice(0, 6)
              .map((m) => m.id)}
          />
          {role === 'ADMIN' && <FailedJobs />}
          <Part title="Recent meetings">
            {list.length ? (
              <MeetingList meetings={list.slice(0, 6)} />
            ) : (
              <p className="muted">No meetings yet. Record the first one.</p>
            )}
            {list.length > 6 && <Link to="/admin/meetings">All meetings</Link>}
          </Part>
        </>
      )}
    </>
  );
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

/** Websites without a decision, from the latest finished meetings. */
function Websites({ meetings }: { meetings: string[] }) {
  const results = useQueries({
    queries: meetings.map((id) => ({ queryKey: ['results', id], queryFn: () => api.results(id) })),
  });
  const open = results
    .flatMap((r) => r.data?.cards ?? [])
    .filter((c) => c.website && TO_DECIDE.includes(c.website.status));
  const error = results.find((r) => r.error)?.error;
  const unnamed = results.flatMap((r) => r.data?.cards ?? []).filter((c) => nameUnconfirmed(c.flags));
  return (
    <>
      {unnamed.length > 0 && (
        <Part
          title={unnamed.length === 1 ? '1 name to confirm' : `${unnamed.length} names to confirm`}
          text="Approval waits until a person has confirmed the business name."
        >
          <ul className="rows">
            {unnamed.map((c) => (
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
        </Part>
      )}
      <Part title="Websites to review" text="From the latest finished meetings.">
        <Failure error={error} />
        {results.some((r) => r.isPending) && <Spinner />}
        {!open.length && !error && results.every((r) => r.data) && (
          <p className="muted">No website is waiting for a decision.</p>
        )}
        <ul className="rows long">
          {open.map((c) => (
            <li key={c.businessId}>
              <p>
                <Link to={`/admin/websites/${c.website!.id}`}>
                  {c.businessName ?? 'Business name missing'}
                </Link>
                {c.ownerName && <small className="muted">{c.ownerName}</small>}
              </p>
              <WebsiteBadge status={c.website!.status} />
            </li>
          ))}
        </ul>
      </Part>
    </>
  );
}

function FailedJobs() {
  const queue = useQuery({ queryKey: ['queue'], queryFn: api.queue });
  const failed = queue.data?.failed ?? [];
  return (
    <Part title="Failed work">
      <Failure error={queue.error} />
      {queue.data && !failed.length && <p className="muted">Nothing has failed.</p>}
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
