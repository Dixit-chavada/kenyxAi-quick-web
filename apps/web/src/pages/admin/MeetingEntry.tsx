import { reviseBlocked, type JobItemDto, type SessionDto, type TranscriptDto } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SessionBadge } from '../../components/Badge.tsx';
import { Mark } from '../../components/Mark.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Track } from '../../components/Pipeline.tsx';
import { Player } from '../../components/Player.tsx';
import { Confirm, Failure, Field, Notice, Part, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useDraft } from '../../lib/draft.ts';
import { dateTime, sessionLabel, STAGES, type Tone } from '../../lib/labels.ts';
import { en } from '../../i18n/en.ts';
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
    // Work in progress: checked again on coming back after 5 seconds, as before (quietly).
    staleTime: 5000,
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
  // A failure is explained once, in plain words with what to do; other notes are shown as they are.
  const failure = s.failure ?? null;
  const causes = new Set(failure ? [] : [s.errorMessage, job.data?.error].filter((x) => !!x));
  return (
    <>
      <PageHeader
        title={s.title}
        action={
          <Link className="button primary" to={meetingPage(s)}>
            Open meeting
          </Link>
        }
      >
        {!!s.businesses?.length && (
          <p className="muted">
            {s.businesses
              .map(
                (b) =>
                  `${b.name ?? b.owner ?? 'Business name not heard'}${b.name && b.provisional ? ' (name not confirmed)' : ''}${b.area ? `, ${b.area}` : ''}`,
              )
              .join(' · ')}
          </p>
        )}
        <p className="meta">
          <SessionBadge status={s.status} />
          <span>
            {dateTime(s.createdAt)} · {s.createdBy}
          </span>
        </p>
      </PageHeader>
      <Track run={runOf(s.status, stage)} />
      {running && <p className="muted">{stage ? STAGES[stage] : 'Waiting to start'}</p>}
      {failure && (
        <Notice kind="error">
          <strong>Why it failed</strong>
          <p>{failure.reason}</p>
          {failure.action && <p className="muted">What to do: {failure.action}</p>}
        </Notice>
      )}
      {[...causes].map((c) => (
        <Notice key={c} kind="error">
          {c}
        </Notice>
      ))}
      {!running && results.data?.cards.some((c) => c.unclear?.length) && (
        <Notice
          action={
            <Link className="button" to={`/meetings/${s.id}`}>
              Check what we heard
            </Link>
          }
        >
          Some parts of the recording were not clear.
        </Notice>
      )}
      <Failure error={job.error ?? results.error} />
      {s.status === 'TRANSCRIPTION_FAILED' && <Recover session={s} />}
      {job.data?.canRetry && <RetryJob id={job.data.id} />}
      <Recording session={s} />
      {tasks.length > 0 && (
        <Part title="Owners">
          <ul className="owners">
            {tasks.map((t) => (
              <Owner key={t.key} task={t} />
            ))}
          </ul>
        </Part>
      )}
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

/** A transcript waiting for a person opens in the whole review, with the owners and the audio. */
const meetingPage = (s: SessionDto) =>
  `/meetings/${s.id}${s.status === 'REVIEW_READY' ? '?review=full' : ''}`;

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
  const [title, setTitle, forgetTitle] = useDraft(`meeting-title:${s.id}`, s.title);
  const [asking, setAsking] = useState<'meeting' | 'audio' | null>(null);
  const rename = useAction(
    () => api.updateMeeting(s.id, { title: title.trim() }),
    () => forgetTitle(),
  );
  const remove = useAction(
    () => api.deleteMeeting(s.id),
    () => void navigate('/admin/meetings'),
  );
  const removeAudio = useAction(
    () => api.deleteAudio(s.id),
    () => setAsking(null),
  );
  return (
    <>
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
      </Part>
      {admin && (
        <section className="adm-danger-zone" aria-labelledby="adm-danger-zone-title">
          <div>
            <h2 id="adm-danger-zone-title">
              <AlertTriangle size={18} aria-hidden /> Danger zone
            </h2>
            <p className="muted small">Deleting cannot be undone.</p>
          </div>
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
        </section>
      )}
    </>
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
          <h3>{ownerName(task, en)}</h3>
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

/** Indian scripts: a text in them is the original wording, not the English-letters version. */
const INDIC = /[\u0900-\u097f\u0a80-\u0aff]/u;

/** The owner parts of a transcript, or its paragraphs when it has none. */
function partsOf(text: string, sections: TranscriptDto['sections']) {
  const owners = sections.filter((x) => x.end > x.start && x.end <= text.length);
  if (!owners.length) {
    return text
      .split(/\n{1,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((body) => ({ title: null as string | null, body }));
  }
  let n = 0;
  return owners
    .map((x) => ({
      title: x.kind === 'owner' ? `Owner ${++n}` : 'Not assigned to an owner',
      body: text.slice(x.start, x.end).trim(),
    }))
    .filter((x) => x.body);
}

function Text({ text, sections = [] }: { text: string; sections?: TranscriptDto['sections'] }) {
  return (
    <div className="transcript-text">
      {partsOf(text, sections).map((p, i) => (
        <div key={i} className="transcript-part">
          {p.title && <h4>{p.title}</h4>}
          <p>{p.body}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * The meeting's audio with its transcript, open: a player for each stored recording, then the text
 * (by owner when it was divided), in English letters and as first recognised when the two differ.
 * Typed meetings and meetings whose audio was deleted say so. Revising starts here.
 */
function Recording({ session: s }: { session: SessionDto }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const revise = useAction(
    () => api.revise(s.id),
    () => void navigate(`/meetings/${s.id}?review=full`),
  );
  const stored = s.recordings.filter((r) => r.audioAvailable);
  const deleted = !stored.length && s.recordings.length > 0;
  const features = useQuery({ queryKey: ['features'], queryFn: api.features, enabled: deleted });
  const days = features.data?.limits?.recordingRetentionDays;
  const tr = s.transcript;
  const typed = tr?.provider === 'typed' || (!s.recordings.length && !!tr);
  const checked = tr?.reviewedText.trim() ?? '';
  const heard = tr?.originalText.trim() ?? '';
  const main = checked || heard;
  const both = !!checked && !!heard && checked !== heard;
  const latin = !!main && !INDIC.test(main);
  // While recording, only the live text exists so far.
  const live = (tr?.segments ?? [])
    .map((x) => x.text.trim())
    .filter(Boolean)
    .join(' ');
  const blocked = reviseBlocked(s.status, !!s.jobRunning);
  const review = s.status === 'REVIEW_READY';
  const busy = ['RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION'].includes(s.status);
  const cancelled = s.status === 'CANCELLED';
  return (
    <Part title="Recording">
      <section className="card meeting-recording" aria-label="Recording and transcript">
        {stored.map((r, i) => (
          <Player
            key={r.id}
            id={r.id}
            seconds={r.durationSeconds}
            label={stored.length > 1 ? `Recording part ${i + 1} of ${stored.length}` : 'Recording'}
          />
        ))}
        {busy && (
          <p className="muted">
            {sessionLabel(s.status).text}… The recording and transcript appear here when they are ready.
          </p>
        )}
        {!stored.length && !busy && (
          <p className="muted">
            {cancelled
              ? 'Cancelled: the audio and the draft transcript were deleted when the meeting was cancelled.'
              : typed
                ? 'Typed meeting: there is no recording.'
                : deleted
                  ? `Audio deleted${days ? `: recordings are kept for ${days} days` : ''}.${main ? ' The transcript stays.' : ''}`
                  : 'No audio was saved for this meeting.'}
          </p>
        )}
        {review && (
          <div className="actions">
            <Link className="button primary" to={meetingPage(s)}>
              Review transcript
            </Link>
            <span className="muted">Check the text and the owners, then submit it to make the websites.</span>
          </div>
        )}
        {tr && !main && !live && !busy && !cancelled && (
          <p className="muted">
            {s.submittedAt
              ? 'The transcript was deleted.'
              : s.status === 'TRANSCRIPTION_FAILED'
                ? 'No transcript: the transcription did not finish.'
                : 'No transcript yet.'}
          </p>
        )}
        {!main && live && (
          <div className="transcript">
            <h3>Live transcript so far</h3>
            <Text text={live} />
          </div>
        )}
        {main && (
          <div className="transcript">
            <h3>
              {review
                ? 'Transcript waiting for review'
                : typed
                  ? 'Typed text'
                  : latin
                    ? 'Transcript, in English letters'
                    : 'Transcript'}
            </h3>
            <Text text={main} sections={checked ? tr!.sections : []} />
            {both && (
              <>
                <h3>As first recognised, in the original wording</h3>
                <Text text={heard} />
              </>
            )}
          </div>
        )}
        {s.submittedAt && checked && (
          <div className="actions">
            <button disabled={!!blocked} onClick={() => setAsking(true)}>
              Revise the transcript
            </button>
            {blocked && <p className="muted">{blocked}</p>}
          </div>
        )}
      </section>
      <Confirm
        title="Revise the transcript?"
        text="A new version opens for editing. When you submit it, new business records and websites replace the current ones. Published websites stay online until you unpublish them."
        label="Open a new version"
        tone="primary"
        action={revise}
        open={asking}
        onClose={() => setAsking(false)}
      />
    </Part>
  );
}
