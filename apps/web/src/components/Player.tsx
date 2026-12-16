import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { duration } from '../lib/labels.ts';

const SPEEDS = [1, 1.5, 2] as const;

/**
 * A full player for one stored recording: play and pause, a seek bar, elapsed and total time, and
 * the playback speed. Nothing is downloaded until play is pressed (or the bar is moved).
 */
export function Player({
  id,
  seconds,
  label,
}: {
  id: string;
  /** The length the server measured; the audio's own length replaces it once it is known */
  seconds: number | null;
  label: string;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(seconds ?? 0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed]);
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play()?.catch(() => setOn(false));
    else el.pause();
  };
  return (
    <div className="player" role="group" aria-label={label}>
      <button
        type="button"
        className="player-play"
        onClick={toggle}
        aria-label={`${on ? 'Pause' : 'Play'} ${label.toLowerCase()}`}
        aria-pressed={on}
      >
        {on ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
      </button>
      <input
        type="range"
        className="player-seek"
        min={0}
        max={Math.max(length, 0.1)}
        step={0.1}
        value={Math.min(at, length || at)}
        // How far it has played, for the filled part of the bar
        style={{ '--at': `${length > 0 ? Math.min(100, (at / length) * 100) : 0}%` } as CSSProperties}
        aria-label={`Position in ${label.toLowerCase()}`}
        aria-valuetext={`${duration(at)} of ${duration(length)}`}
        onChange={(e) => {
          const to = Number(e.target.value);
          setAt(to);
          if (audio.current) audio.current.currentTime = to;
        }}
      />
      <span className="player-time">
        {duration(at)} / {duration(length)}
      </span>
      <button
        type="button"
        className="player-speed"
        onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)}
        aria-label={`Playback speed ${speed}x, change`}
      >
        {speed}x
      </button>
      <audio
        ref={audio}
        preload="none"
        src={`/api/recordings/${id}/audio`}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => setOn(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setLength(d);
          e.currentTarget.playbackRate = speed;
        }}
      />
    </div>
  );
}
