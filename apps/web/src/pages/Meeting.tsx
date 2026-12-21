import type { SessionDto, SessionStatus } from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Zap } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckText } from '../components/CheckText.tsx';
import { furthestStage, Orb, progressOf } from '../components/Orb.tsx';
import { Lost, StateBox } from '../components/Headline.tsx';
import { RecorderPanel, useRecorder } from '../components/RecorderPanel.tsx';
import { Failure, Spinner, useAction } from '../components/ui.tsx';
import { useT, type Dictionary } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';

import { dateTime, duration } from '../lib/labels.ts';
import { askAgain, nowOf, useOutcome, WORKING } from '../lib/run.ts';
import { recorder } from '../recorder/recorder.ts';
import { Results } from './Results.tsx';
import { Review } from './Review.tsx';

/** The heading of the start page. It stays while the meeting is recorded, so starting changes only the box. */
function Welcome({ working }: { working?: boolean }) {
  const t = useT();
  return (
    <div className="headline">
      <h1>
        <img src="/icon-192.png" alt="" width={56} height={56} />
        <span>{t.home.title}</span>
      </h1>
      <p>{working ? t.home.working : t.home.tell}</p>
    </div>
  );
}

/** Typed text long enough to make a website from */
const TYPED_MIN = 20;

export function NewMeeting() {
  const t = useT();
  const navigate = useNavigate();
  const rec = useRecorder();
  // Kept for this tab until it is sent: a reload (Chrome discarding the tab) brings it back.
  const [text, setText, forgetText] = useDraft('new-meeting', '');
  const [created, setCreated] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const typed = text.trim();
  // A cancelled recording the server could not be told about: say only that it stopped.
  const stopped = !!(useLocation().state as { stopped?: boolean } | null)?.stopped;

  // The meeting page opens once the recording has really started; if the microphone is refused,
  // this page stays, with what was typed.
  useEffect(() => {
    if (created && rec.sessionId === created && rec.status === 'RECORDING')
      void navigate(`/meetings/${created}`);
  }, [created, rec.sessionId, rec.status, navigate]);

  const begin = async () => {
    const id = created ?? (await api.createMeeting(`Meeting, ${dateTime(new Date().toISOString())}`)).id;
    setCreated(id);
    return { id, text: '', revision: 0 };
  };

  const send = async () => {
    if (typed.length < TYPED_MIN || sending) return;
    setSending(true);
    setFailed(false);
    try {
      const { id } = await api.createTyped({ text: typed }, crypto.randomUUID());
      forgetText();
      void navigate(`/meetings/${id}`);
    } catch {
      setFailed(true);
      setSending(false);
    }
  };

  return (
    <div className="home">
      <Welcome />
      <RecorderPanel
        sessionId={created}
        begin={begin}
        extra={
          typed.length >= TYPED_MIN && (
            <button
              className="mic send"
              aria-label={t.home.create}
              title={t.home.create}
              disabled={sending}
              onClick={() => void send()}
            >
              <span className="mic-face">
                <ArrowUp aria-hidden />
              </span>
            </button>
          )
        }
      >
        <textarea
          className="bare live typed"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={20_000}
          placeholder={t.home.placeholder}
          aria-label={t.home.box}
        />
        {failed && <p className="lost">{t.home.notStarted}</p>}
        {stopped && <p className="lost">{t.home.stopped}</p>}
      </RecorderPanel>
      {/* Every recorder busy: the owner's name and number in seconds, to call back */}
      <Link className="quick-lead-link" to="/leads/new">
        <Zap size={16} aria-hidden /> {t.home.quickLead}
      </Link>
    </div>
  );
}

export function MeetingPage() {
  const { id = '' } = useParams();
  const meeting = useQuery({
    queryKey: ['meeting', id],
    queryFn: () => api.meeting(id),
    // A meeting in progress: coming back to the tab checks it again after 5 seconds already (quietly).
    staleTime: 5000,
    refetchInterval: (q) => askAgain(q, !!q.state.data && WORKING.includes(q.state.data.status)),
  });
  const rec = useRecorder();
  const starting = useAutoStart(meeting.data);
  const settings = useSettings();
  // The admin panel opens the whole review, with the owners and the audio, instead of the window.
  const full = useSearchParams()[0].get('review') === 'full';
  if (meeting.isPending) return <Spinner />;
  if (!meeting.data) return <Failure error={meeting.error} />;
  const s = meeting.data;
  // A discarded recording is gone for the business owner; the team still finds it in the admin panel.
  if (s.status === 'CANCELLED') return <Navigate to="/" replace />;
  const lost = !!meeting.error;
  // The start page stays: the same heading and box in every state, and only the inside of the box changes.
  const mine = rec.sessionId === s.id;
  const capturing = (mine && RECORDER_BUSY.includes(rec.status)) || WAITING_TO_RECORD.includes(s.status);
  const generating = !capturing && generatingNow(s, rec, starting);
  const checking = !capturing && !generating && !full && !!settings.data?.reviewBeforeGenerate;
  const ready = s.status === 'REVIEW_READY';
  // Which of the two to show is not known yet
  const undecided = ready && !full && settings.isPending;
  return (
    <>
      <div className="home">
        <Welcome working={generating} />
        {capturing ? (
          <Capture key={id} session={s} lost={lost} />
        ) : checking && ready && s.transcript ? (
          <CheckText
            key={`${id}v${s.transcript.version}`}
            session={s}
            transcript={s.transcript}
            begin={beginOf(id)}
            lost={lost}
          />
        ) : checking && nothingHeard(s) ? (
          <NothingHeard key={id} session={s} lost={lost} />
        ) : undecided ? (
          <Spinner />
        ) : (
          <State key={id} session={s} lost={lost} starting={starting} />
        )}
      </div>
      {!capturing && !starting && !undecided && !(checking && ready) && <More key={`m${id}`} session={s} />}
    </>
  );
}

/** The recorder of this window is working on the meeting: the start page's microphone box stays. */
const RECORDER_BUSY: readonly string[] = [
  'REQUESTING_MICROPHONE_PERMISSION',
  'RECORDING',
  'AUDIO_UPLOAD_FAILED',
];
/** From Stop or sending typed text until the websites are ready: the AI is at work. */
function generatingNow(s: SessionDto, rec: ReturnType<typeof useRecorder>, starting: boolean) {
  const mine = rec.sessionId === s.id;
  if (mine && SAVING.includes(rec.status)) return true;
  if (mine && rec.status === 'TRANSCRIPTION_FINALIZATION' && CAPTURING.includes(s.status)) return true;
  return starting || WORKING.includes(s.status);
}

/** After Stop, while this window still sends the last audio parts. */
const SAVING: readonly string[] = ['STOPPING', 'FINALIZING_AUDIO'];
/** Nothing recorded yet, or the attempt failed before any audio was kept. */
const WAITING_TO_RECORD: readonly SessionStatus[] = ['IDLE', 'RECORDING_FAILED', 'AUDIO_UPLOAD_FAILED'];

const CAPTURING: readonly SessionStatus[] = ['RECORDING', 'FINALIZING_AUDIO'];
/** The recorder of this window has text to show. */
const LIVE: readonly string[] = ['RECORDING', 'STOPPING', 'FINALIZING_AUDIO', 'AUDIO_UPLOAD_FAILED'];

const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: api.settings, staleTime: 60_000 });

/** The server's reason (transcription.ts, NO_SPEECH) when a recording had no words in it */
const nothingHeard = (s: SessionDto) =>
  s.status === 'TRANSCRIPTION_FAILED' && !!s.errorMessage?.startsWith('No speech was recognised');

/** A recording without words: on to the empty text box, where it can be typed or recorded again. */
function NothingHeard({ session: s, lost }: { session: SessionDto; lost: boolean }) {
  const { mutate, isError } = useAction(() => api.continueManually(s.id));
  useEffect(() => mutate(), [mutate]);
  return <State session={s} lost={lost} starting={!isError} />;
}

/** How long a finished transcript may wait for the server to start on the websites by itself. */
const AUTO_START_MS = 15_000;

/**
 * Without a check of the transcript, the server sends a finished transcript on by itself. Until it has,
 * the box keeps working instead of showing the review for a moment; if it has not after a while,
 * or if the server says a person is needed, the review shows as usual.
 */
function useAutoStart(s: SessionDto | undefined) {
  const queries = useQueryClient();
  const settings = useSettings();
  const auto = settings.data?.reviewBeforeGenerate === false && !s?.autoSubmitBlocked;
  const ready = s?.status === 'REVIEW_READY';
  const [since, setSince] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  if (ready && auto && since === null) setSince(Date.now());
  const starting = ready && auto && since !== null && !over;
  const id = s?.id;
  useEffect(() => {
    if (!starting || !id) return;
    const ask = setInterval(() => void queries.invalidateQueries({ queryKey: ['meeting', id] }), 2000);
    const stop = setTimeout(() => setOver(true), AUTO_START_MS);
    return () => {
      clearInterval(ask);
      clearTimeout(stop);
    };
  }, [starting, id, queries]);
  return starting;
}

/** Reads the transcript a new recording continues. */
const beginOf = (id: string) => async () => {
  const { transcript } = await api.meeting(id);
  return { id, text: transcript?.reviewedText ?? '', revision: transcript?.revision ?? 0 };
};

/** Each step of this window's recorder changes the meeting on the server as well. */
function useFollowRecorder(id: string) {
  const queries = useQueryClient();
  const rec = useRecorder();
  const mine = rec.sessionId === id;
  useEffect(() => {
    if (mine) void queries.invalidateQueries({ queryKey: ['meeting', id] });
  }, [mine, rec.status, queries, id]);
}

/** Before and during the recording: the microphone box of the start page. */
function Capture({ session: s, lost }: { session: SessionDto; lost: boolean }) {
  const t = useT();
  const rec = useRecorder();
  useFollowRecorder(s.id);
  const live = rec.sessionId === s.id && LIVE.includes(rec.status);
  return (
    <RecorderPanel sessionId={s.id} begin={beginOf(s.id)}>
      {live ? <LiveTranscript /> : <p className="live-off">{s.title}</p>}
      {s.errorMessage && <p className="lost">{t.meeting.note?.failed ?? s.errorMessage}</p>}
      <Lost lost={lost} />
    </RecorderPanel>
  );
}

/** After the recording: what is happening, in the same box. */
function State({ session: s, lost, starting }: { session: SessionDto; lost: boolean; starting: boolean }) {
  const t = useT();
  const rec = useRecorder();
  const { job, results } = useOutcome(s);
  const features = useQuery({ queryKey: ['features'], queryFn: api.features });
  useFollowRecorder(s.id);
  const mine = rec.sessionId === s.id;
  let { status } = s;
  // The recorder in this window knows its state a moment before the server does.
  const saving = mine && SAVING.includes(rec.status);
  if (
    saving ||
    starting ||
    (mine && rec.status === 'TRANSCRIPTION_FINALIZATION' && CAPTURING.includes(status))
  ) {
    status = 'TRANSCRIPTION_FINALIZATION';
  }
  const writing = status === 'TRANSCRIPTION_FINALIZATION';
  if (!mine && CAPTURING.includes(status)) {
    return (
      <StateBox
        now={{ tone: 'wait', text: t.meeting.interrupted }}
        lost={lost}
        action={<UseSaved session={s} />}
      >
        <p className="muted">
          {t.meeting.otherWindow(duration((s.recordings.at(-1)?.receivedParts ?? 0) * 5))}
        </p>
      </StateBox>
    );
  }
  if (generatingNow(s, rec, starting)) {
    const { chip, now } = progressOf({
      t,
      saving,
      status: starting ? 'TRANSCRIPTION_FINALIZATION' : status,
      stage: furthestStage(job.data),
      research: !!features.data?.research.configured,
    });
    // One more line only if leaving now would lose audio still in this window, or audio parts were lost.
    const note = lost
      ? t.common.connectionLost
      : saving && rec.waitingParts > 0
        ? t.meeting.keepOpen
        : writing
          ? s.errorMessage && (t.meeting.note?.check ?? s.errorMessage)
          : // Once it is known that the owner needs software as well: both parts by name
            results.data?.cards.some((c) => c.withSoftware)
            ? t.results.makingBoth
            : null;
    return <Orb chip={chip} now={now} note={note} />;
  }
  const now = nowOf(
    status,
    {
      typed: s.recordings.length === 0,
      audio: s.recordings.some((r) => r.audioAvailable),
      job: job.data,
      cards: results.data?.cards,
    },
    t,
  );
  // Nothing in what was said described a business: the way forward is to say more about it.
  const nothing =
    status === 'COMPLETED' &&
    !results.data?.cards.length &&
    !!job.data?.items.length &&
    job.data.items.every((i) => i.status === 'SKIPPED');
  return (
    <StateBox now={now} lost={lost} action={nothing ? <EditText session={s} /> : undefined}>
      {/* Why the transcript was not sent on by itself */}
      {status === 'REVIEW_READY' && s.autoSubmitBlocked && (
        <p className="lost">{blockedText(s.autoSubmitBlocked, t)}</p>
      )}
    </StateBox>
  );
}

/** Why the transcript was not sent on by itself: by its code, or as the server says it */
const blockedText = ({ code, message }: { code: string; message: string }, { meeting }: Dictionary) =>
  meeting.blocked
    ? ((meeting.blocked as Partial<Record<string, string>>)[code] ?? meeting.blocked.otherwise)
    : message;

/** Below the box: the transcript to check, or the websites. */
function More({ session: s }: { session: SessionDto }) {
  switch (s.status) {
    case 'REVIEW_READY':
      return s.transcript ? <Review session={s} transcript={s.transcript} begin={beginOf(s.id)} /> : null;
    // While the websites are created, everything is in the box.
    case 'COMPLETED':
    case 'PARTIALLY_COMPLETED':
    case 'PROCESSING_FAILED':
      return <Results session={s} />;
    // TRANSCRIPTION_FAILED: the buttons below are
    // hidden on the client screen at the user's request; retry and typed text remain in /admin/meetings.
    // <TranscriptionFailed session={s} />
    // <RecorderPanel sessionId={s.id} begin={beginOf(s.id)} again />
    default:
      return null;
  }
}

function LiveTranscript() {
  const t = useT();
  const rec = useRecorder();
  const area = useRef<HTMLTextAreaElement>(null);
  // New words go straight into the box, so someone correcting the text keeps their cursor.
  const attach = useCallback((el: HTMLTextAreaElement | null) => {
    area.current = el;
    return recorder.attachEditor(el);
  }, []);
  // The newest words stay in view, unless someone is correcting the text.
  useEffect(() => {
    const el = area.current;
    if (el && document.activeElement !== el) el.scrollTop = el.scrollHeight;
  }, [rec.text]);
  if (!rec.liveAvailable) {
    return <p className="live-off">{t.live.off}</p>;
  }
  // Below the text only when something needs attention.
  return (
    <>
      <textarea
        ref={attach}
        className="bare live"
        value={rec.text}
        readOnly={rec.status !== 'RECORDING'}
        onChange={(e) => recorder.editText(e.target.value)}
        aria-label={t.live.label}
        placeholder={t.live.placeholder}
        spellCheck={false}
      />
      {rec.liveStatus === 'reconnecting' && <p className="muted small">{t.live.catchingUp}</p>}
      {rec.textEdited && rec.textSave === 'failed' && <p className="muted small">{t.live.notSaved}</p>}
      {rec.liveLost > 0 && <p className="muted small">{t.live.missing(rec.liveLost)}</p>}
    </>
  );
}

/**
 * Opens what was said again as a new version (the same action as "Revise the transcript" in the admin
 * panel), so it can be corrected, added to or recorded further, then sent again.
 */
function EditText({ session: s }: { session: SessionDto }) {
  const t = useT();
  const queries = useQueryClient();
  const edit = useAction(
    () => api.revise(s.id),
    () => void queries.invalidateQueries({ queryKey: ['meeting', s.id] }),
  );
  return (
    <>
      <Failure error={edit.error} calm />
      <button className="primary" disabled={edit.isPending} onClick={() => edit.mutate()}>
        {t.meeting.editText}
      </button>
    </>
  );
}

/** The page was closed or reloaded during a recording. Everything uploaded by then is safe. */
function UseSaved({ session: s }: { session: SessionDto }) {
  const t = useT();
  const last = s.recordings.at(-1);
  const save = useAction(async () => {
    await api.stopRecording(s.id);
    await api.completeRecording(s.id, { recordingId: last!.id, acceptMissing: true });
  });
  return (
    <>
      <Failure error={save.error} calm />
      <button className="primary" disabled={save.isPending || !last} onClick={() => save.mutate()}>
        {t.meeting.useSaved}
      </button>
    </>
  );
}

// Hidden on the client screen at the user's request; retry and typed text remain in /admin/meetings.
// To restore: uncomment, import CauseLink from '../components/Headline.tsx', and show it in Body.
// function TranscriptionFailed({ session: s }: { session: SessionDto }) {
//   const retry = useAction(() => api.retryTranscription(s.id));
//   const manual = useAction(() => api.continueManually(s.id));
//   return (
//     <section className="choice" aria-label="Next step">
//       <Failure error={retry.error ?? manual.error} calm />
//       <div className="actions">
//         <button className="primary" disabled={retry.isPending} onClick={() => retry.mutate()}>
//           Try again
//         </button>
//         <button disabled={manual.isPending} onClick={() => manual.mutate()}>
//           Continue with typed text
//         </button>
//       </div>
//       <CauseLink meeting={s.id} />
//     </section>
//   );
// }
