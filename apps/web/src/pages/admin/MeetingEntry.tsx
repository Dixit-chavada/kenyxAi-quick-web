import type { JobItemDto, SessionDto } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Audio } from '../../components/Audio.tsx';
import { SessionBadge } from '../../components/Badge.tsx';
import { Mark } from '../../components/Mark.tsx';
import { Track } from '../../components/Pipeline.tsx';
import { BackLink, Confirm, Failure, Field, Notice, Part, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, STAGES, type Tone } from '../../lib/labels.ts';
import { askAgain, runOf, stepOf, WORKING } from '../../lib/run.ts';
import { ownerName, tasksOf, useOutcome, type Task } from '../../lib/run.ts';
import { useUser } from '../../lib/session.ts';

const ITEM: Record<JobItemDto['status'], readonly [string, Tone]> = {
  PENDING: ['Waiting', 'plain'],
  RUNNING: ['Working', 'busy'],
  COMPLETED: ['Finished', 'ok'],
  COMPLETED_WITH_WARNINGS: ['Finished with notes', 'wait'],
  FAILED: ['Failed', 'bad'],
  SKIPPED: ['Skipped', 'plain'],
};

/** What the meeting screen leaves out: the exact steps, stages and causes, for the team. */
export function MeetingEntry() {
  const { id = '' } = useParams();
  const meeting = useQuery({
    queryKey: ['meeting', id],
    queryFn: () => api.meeting(id),
    refetchInterval: (q) => askAgain(q, !!q.state.data && WORKING.includes(q.state.data.status)),
  });
  if (meeting.isPending) return <Spinner />;
  if (!meeting.data) return <Failure error={meeting.error} />;
  return <Entry session={meeting.data} />;
}

function Entry({ session: s }: { session: SessionDto }) {
  const { job, results, running } = useOutcome(s);
  const stage = job.data?.stage ?? null;
  const tasks = tasksOf(job.data?.items ?? [], results.data?.cards ?? [], running);
  const causes = new Set([s.errorMessage, job.data?.error].filter((x) => !!x));
  return (
    <>
      <BackLink to="/admin/meetings">All meetings</BackLink>
      <div className="head">
        <div>
          <h1>{s.title}</h1>
          <p className="meta">
            <SessionBadge status={s.status} />
            <span>
              {dateTime(s.createdAt)} · {s.createdBy}
            </span>
          </p>
        </div>
        <Link className="button primary" to={`/meetings/${s.id}`}>
          Open meeting
        </Link>
      </div>
      <Track run={runOf(s.status, stage)} />
      {running && <p className="muted">{stage ? STAGES[stage] : 'Waiting to start'}</p>}
      {[...causes].map((c) => (
        <Notice key={c} kind="error">
          {c}
        </Notice>
      ))}
      <Failure error={job.error ?? results.error} />
      {s.status === 'TRANSCRIPTION_FAILED' && <Recover session={s} />}
      {job.data?.canRetry && <RetryJob id={job.data.id} />}
      {tasks.length > 0 && (
        <Part title="Owners">
          <ul className="owners">
            {tasks.map((t) => (
              <Owner key={t.key} task={t} />
            ))}
          </ul>
        </Part>
      )}
      {s.submittedAt && <Submitted session={s} />}
      {!!results.data?.unassigned.length && (
        <details>
          <summary>Not assigned to anyone ({results.data.unassigned.length})</summary>
          <p className="muted">These passages were not used for any website.</p>
          <ul className="facts">
            {results.data.unassigned.map((u, i) => (
              <li key={i}>
                <small className="muted">{u.reason}</small>
                <span>“{u.text}”</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Manage key={s.id} session={s} />
    </>
  );
}

/** A failed transcription is retried or replaced by typed text here, not on the meeting screen. */
function Recover({ session: s }: { session: SessionDto }) {
  const retry = useAction(() => api.retryTranscription(s.id));
  const manual = useAction(() => api.continueManually(s.id));
  return (
    <section className="card" aria-label="Next step">
      <Failure error={retry.error ?? manual.error} />
      <div className="actions">
        <button className="primary" disabled={retry.isPending} onClick={() => retry.mutate()}>
          Try again
        </button>
        <button disabled={manual.isPending} onClick={() => manual.mutate()}>
          Continue with typed text
        </button>
      </div>
    </section>
  );
}

/** Owners whose website could not be made are tried again here, not on the meeting screen. */
function RetryJob({ id }: { id: string }) {
  const retry = useAction(() => api.retryJob(id));
  return (
    <section className="card" aria-label="Next step">
      <Failure error={retry.error} />
      <div className="actions">
        <button className="primary" disabled={retry.isPending} onClick={() => retry.mutate()}>
          Try again
        </button>
      </div>
    </section>
  );
}

/** Renaming, and deleting for administrators. The meeting screen leaves both out. */
function Manage({ session: s }: { session: SessionDto }) {
  const admin = useUser().role === 'ADMIN';
  const navigate = useNavigate();
  const [title, setTitle] = useState(s.title);
  const [asking, setAsking] = useState<'meeting' | 'audio' | null>(null);
  const rename = useAction(() => api.updateMeeting(s.id, { title: title.trim() }));
  const remove = useAction(
    () => api.deleteMeeting(s.id),
    () => void navigate('/admin/meetings'),
  );
  const removeAudio = useAction(
    () => api.deleteAudio(s.id),
    () => setAsking(null),
  );
  return (
    <Part title="Meeting">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && title.trim() !== s.title) rename.mutate();
        }}
      >
        <Field label="Meeting title">
          <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Failure error={rename.error} />
        <button disabled={rename.isPending || !title.trim() || title.trim() === s.title}>Save title</button>
      </form>
      {admin && (
        <div className="actions">
          {s.recordings.some((r) => r.audioAvailable) && (
            <button className="danger" onClick={() => setAsking('audio')}>
              Delete audio
            </button>
          )}
          <button className="danger" onClick={() => setAsking('meeting')}>
            Delete meeting
          </button>
        </div>
      )}
      <Confirm
        title="Delete this meeting?"
        text="The audio, transcript, owners, businesses and websites of this meeting are deleted for good."
        label="Delete meeting"
        action={remove}
        open={asking === 'meeting'}
        onClose={() => setAsking(null)}
      />
      <Confirm
        title="Delete the audio?"
        text="The transcript stays. The audio cannot be restored."
        label="Delete audio"
        action={removeAudio}
        open={asking === 'audio'}
        onClose={() => setAsking(null)}
      />
    </Part>
  );
}

function Owner({ task }: { task: Task }) {
  const { item, card } = task;
  const [text, tone] = item ? ITEM[item.status] : ITEM.COMPLETED;
  return (
    <li className={`task ${tone}`}>
      <header>
        <Mark tone={tone} />
        <div>
          <h3>{ownerName(task)}</h3>
          <p className={`task-now ${tone}`}>
            {item?.stage && item.status !== 'SKIPPED' ? `${text}: ${STAGES[item.stage]}` : text}
          </p>
        </div>
        {card && (
          <Link className="button" to={`/admin/businesses/${card.businessId}`}>
            Check details
          </Link>
        )}
      </header>
      {item && ['RUNNING', 'FAILED'].includes(item.status) && (
        <Track from={3} run={{ step: stepOf(item.stage), tone }} />
      )}
      {item?.error && <p className="task-now bad">{item.error}</p>}
      {!!item?.warnings.length && (
        <ul className="notes">
          {item.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** What was submitted, with its audio, and a way to open a new version of it. Not on the meeting screen. */
function Submitted({ session: s }: { session: SessionDto }) {
  const [asking, setAsking] = useState(false);
  const revise = useAction(() => api.revise(s.id));
  const text = s.transcript?.reviewedText;
  return (
    <details>
      <summary>Submitted transcript</summary>
      <div className="submitted">
        <Audio session={s} />
        <p className="original">{text ?? 'The transcript was deleted.'}</p>
        {text && <button onClick={() => setAsking(true)}>Revise the transcript</button>}
      </div>
      <Confirm
        title="Revise the transcript?"
        text="A new version opens for editing. When you submit it, new business records and websites replace the current ones. Published websites stay online until you unpublish them."
        label="Open a new version"
        tone="primary"
        action={revise}
        open={asking}
        onClose={() => setAsking(false)}
      />
    </details>
  );
}
