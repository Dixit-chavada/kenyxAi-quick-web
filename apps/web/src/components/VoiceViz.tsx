import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';

/** Bars in the waveform under the microphone */
export const VOICE_BARS = 28;

export const reducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type AudioContextClass = typeof AudioContext;

/** The next frame; where a browser (or a test) has no animation frames, about 60 a second */
const nextFrame = (cb: () => void) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : window.setTimeout(cb, 16);
const cancelFrame = (id: number) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : window.clearTimeout(id);

/**
 * Follows the loudness of the microphone while it records, with the Web Audio API on the same stream
 * the recorder uses (nothing is recorded or sent here). Each frame it writes, inside `host`:
 * `--level` (0–1, for the rings) and the height of each `.ql-bars > span`, as transforms, so React
 * does not render 60 times a second. With reduced motion nothing moves. Everything is let go when
 * `stream` is null (stopped, cancelled, waiting) and when the page unmounts.
 */
export function useMicLevel(stream: MediaStream | null, host: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!stream || reducedMotion()) return;
    const el = host.current;
    const Ctx: AudioContextClass | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext;
    if (!Ctx) return;
    let ctx: AudioContext;
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      ctx = new Ctx();
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
    } catch {
      return;
    }
    const data = new Uint8Array(analyser.frequencyBinCount);
    const bars = Array.from(el?.querySelectorAll<HTMLElement>('.ql-bars > span') ?? []);
    const half = (bars.length - 1) / 2 || 1;
    // The voice is mostly in the low bins: those go in the middle, the waveform is mirrored
    const bins = bars.map((_, i) => 1 + Math.round((Math.abs(i - half) / half) * 36));
    let frame = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 1; i <= 40; i++) sum += data[i] ?? 0;
      const level = Math.min(1, sum / 40 / 160);
      el?.style.setProperty('--level', level.toFixed(3));
      bars.forEach((bar, i) => {
        const v = (data[bins[i]!] ?? 0) / 255;
        bar.style.transform = `scaleY(${(0.1 + v * 0.9).toFixed(3)})`;
      });
      frame = nextFrame(tick);
    };
    frame = nextFrame(tick);
    return () => {
      cancelFrame(frame);
      try {
        source.disconnect();
        analyser.disconnect();
      } catch {
        // Already disconnected
      }
      void ctx.close().catch(() => {});
      el?.style.removeProperty('--level');
      bars.forEach((bar) => (bar.style.transform = ''));
    };
  }, [stream, host]);
}

/**
 * The waveform under the microphone: low and calm at rest, following the voice while listening, a
 * scanning wave while what was said is recognised. Always there, so nothing moves between states.
 */
export function VoiceBars({ state }: { state: 'idle' | 'listening' | 'reading' }) {
  const bars = useRef(Array.from({ length: VOICE_BARS }, (_, i) => i));
  return (
    <div className="ql-bars" data-state={state} aria-hidden data-testid="voice-bars">
      {bars.current.map((i) => (
        <span key={i} style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  );
}
