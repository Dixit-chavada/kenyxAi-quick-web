import { useQuery } from '@tanstack/react-query';
import { Check, Mic, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '../i18n/index.ts';
import { api, errorText } from '../lib/api.ts';

import { duration } from '../lib/labels.ts';
import { recorder } from '../recorder/recorder.ts';
import { Notice } from './ui.tsx';

export const useRecorder = () => useSyncExternalStore(recorder.subscribe, recorder.getState);

/** The transcript a recording continues. */
export interface RecordingTarget {
  id: string;
  text: string;
  revision: number;
}

const DOTS = 24;
const DOT_MS = 120;

/** The loudness of the microphone over the last seconds, newest on the right: a dotted line that rises with the voice. */
function Sound() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = [...box.current!.children] as HTMLElement[];
    // Found once: a frame may still run after the sound display has gone.
    const panel = box.current!.closest('.recorder');
    const heard = bars.map(() => 0);
    let peak = 0;
    let drawn = 0;
    let frame = requestAnimationFrame(function draw(now) {
      peak = Math.max(peak, recorder.level);
      if (now - drawn > DOT_MS) {
        heard.push(peak);
        heard.shift();
        bars.forEach((bar, i) => bar.style.setProperty('--level', heard[i]!.toFixed(2)));
        // The microphone key's light follows the voice too, see the glow section of styles.css.
        panel?.setAttribute('style', `--voice: ${peak.toFixed(2)}`);
        peak = 0;
        drawn = now;
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="sound" ref={box} aria-hidden>
      {Array.from({ length: DOTS }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="elapsed" role="timer">
      {duration((now - since) / 1000)}
    </span>
  );
}

/**
 * The one microphone button. Pressing it confirms the notice beside it, which the server stores as consent.
 * `begin` supplies the meeting, creating it for the first recording.
 */
export function RecorderPanel({
  sessionId,
  begin,
  again,
  children,
  extra,
}: {
  sessionId: string | null;
  begin: () => Promise<RecordingTarget>;
  again?: boolean;
  children?: ReactNode;
  /** Beside the microphone key, e.g. sending typed text */
  extra?: ReactNode;
}) {
  const t = useT();
  const state = useRecorder();
  const features = useQuery({ queryKey: ['features'], queryFn: api.features });
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [discarding, setDiscarding] = useState(false);
  const navigate = useNavigate();

  const mine = sessionId !== null && state.sessionId === sessionId;
  const status = mine ? state.status : 'IDLE';
  const otherMeeting = !mine && !preparing && recorder.busy;
  const recording = status === 'RECORDING';
  const asking = preparing || status === 'REQUESTING_MICROPHONE_PERMISSION';
  const working = asking || status === 'STOPPING' || status === 'FINALIZING_AUDIO';
  const limits = features.data?.limits;

  const start = async () => {
    setPreparing(true);
    setProblem(null);
    try {
      const { id, text, revision } = await begin();
      await recorder.start({
        sessionId: id,
        text,
        revision,
        live: !!features.data?.stt.configured,
        maxSeconds: limits?.maxDurationSeconds ?? 10_800,
      });
    } catch (err) {
      setProblem(err);
    }
    setPreparing(false);
  };

  const label = recording
    ? t.recorder.stop
    : asking
      ? t.recorder.waiting
      : working
        ? t.recorder.processing
        : again
          ? t.recorder.more
          : t.recorder.start;

  return (
    <section className={again ? 'recorder again' : 'box recorder'} aria-label={t.recorder.label}>
      {children}
      {otherMeeting && <Notice kind="warn">{t.recorder.other}</Notice>}
      {problem !== null && <Notice kind="error">{errorText(problem, t)}</Notice>}
      {status === 'MICROPHONE_PERMISSION_DENIED' && <Notice kind="error">{t.recorder.blocked}</Notice>}
      {status === 'MICROPHONE_UNAVAILABLE' && <Notice kind="error">{t.recorder.unavailable}</Notice>}
      {status === 'RECORDING_FAILED' && <Notice kind="warn">{errorText(state.error, t)}</Notice>}
      {mine && state.microphoneLost && <Notice kind="warn">{t.recorder.disconnected}</Notice>}
      {mine && state.uploadTrouble && status !== 'AUDIO_UPLOAD_FAILED' && (
        <Notice kind="warn">{t.recorder.waitingParts(state.waitingParts)}</Notice>
      )}
      {status === 'AUDIO_UPLOAD_FAILED' && (
        <Notice
          kind="warn"
          action={
            <div className="actions">
              <button onClick={() => void recorder.finish()}>{t.common.tryAgain}</button>
              {state.missingParts > 0 && (
                <button onClick={() => void recorder.finish(true)}>{t.recorder.withoutMissing}</button>
              )}
              {state.missingParts === 0 && (
                <button onClick={() => recorder.discard()}>{t.recorder.startOver}</button>
              )}
            </div>
          }
        >
          {errorText(state.error, t)} {state.missingParts > 0 && t.recorder.missingParts(state.missingParts)}
        </Notice>
      )}
      {recording && discarding && (
        <div
          className="confirm-line"
          role="alertdialog"
          aria-label={t.recorder.discardAsk}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            setDiscarding(false);
          }}
        >
          <p>{t.recorder.discardAsk}</p>
          <button
            className="danger"
            onClick={() => {
              // Off at once, nothing more sent; the server is told after.
              const id = state.sessionId!;
              recorder.cancel();
              setDiscarding(false);
              api.cancelMeeting(id).then(
                () => void navigate('/'),
                () => void navigate('/', { state: { stopped: true } }),
              );
            }}
          >
            {t.common.discard}
          </button>
          <button autoFocus onClick={() => setDiscarding(false)}>
            {t.recorder.keep}
          </button>
        </div>
      )}
      <div className="edge">
        {recording ? (
          <p className="recording">
            <span className="live-dot" />
            <span className="sr">{t.recorder.recording}</span>
            <Elapsed since={state.startedAt!} />
            <Sound />
            {/* Over the sound display, in its place: nothing moves */}
            <span className="sound-hint" role="status">
              {state.noisy && t.recorder.noisy}
            </span>
          </p>
        ) : (
          <p className="terms" id="terms">
            {working
              ? label
              : t.recorder.consent +
                (limits
                  ? ` ${t.recorder.kept(limits.recordingRetentionDays, limits.transcriptRetentionDays)}`
                  : '')}
          </p>
        )}
        {recording && (
          <button
            className="mic cancel"
            aria-label={t.recorder.cancel}
            title={t.recorder.cancel}
            aria-expanded={discarding}
            onClick={() => setDiscarding(true)}
          >
            <span className="mic-face">
              <X aria-hidden />
            </span>
          </button>
        )}
        <button
          className={recording ? 'mic on' : 'mic'}
          aria-describedby={recording || working ? undefined : 'terms'}
          title={label}
          disabled={working || otherMeeting || (!recording && features.isPending)}
          onClick={() => void (recording ? recorder.stop() : start())}
        >
          <span className={again ? 'mic-label' : 'sr'}>{label}</span>
          <span className="mic-face">{recording ? <Check aria-hidden /> : <Mic aria-hidden />}</span>
        </button>
        {!recording && extra}
      </div>
    </section>
  );
}
