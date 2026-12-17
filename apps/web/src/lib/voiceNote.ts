import { useEffect, useRef, useState } from 'react';

/** The longest voice note: a name and a number take a few seconds. */
export const VOICE_MAX_SECONDS = 15;

export type VoiceState = 'idle' | 'listening' | 'reading';

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

/**
 * Records a short voice note from the microphone, then hands it over. Stops by itself after
 * VOICE_MAX_SECONDS. `fail` is called when the microphone cannot be used.
 */
export function useVoiceNote(done: (audio: Blob, mimeType: string) => Promise<void>, fail: () => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const media = useRef<MediaRecorder | null>(null);
  const timers = useRef<number[]>([]);
  const stream = useRef<MediaStream | null>(null);
  /** The microphone while it records, for a level meter to follow; null otherwise */
  const [live, setLive] = useState<MediaStream | null>(null);
  /** Counts cancels, so a microphone granted after one is let go at once */
  const round = useRef(0);

  const clear = () => {
    timers.current.forEach((t) => window.clearInterval(t));
    timers.current = [];
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setLive(null);
  };
  useEffect(
    () => () => {
      if (media.current?.state === 'recording') {
        media.current.ondataavailable = null;
        media.current.onstop = null;
        media.current.stop();
      }
      clear();
    },
    [],
  );

  const start = async () => {
    if (state !== 'idle') return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      fail();
      return;
    }
    try {
      setState('listening');
      setSeconds(0);
      const mine = round.current;
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (mine !== round.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      setLive(s);
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
      const rec = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.onstop = () => {
        clear();
        const type = rec.mimeType || mimeType || 'audio/webm';
        setState('reading');
        void done(new Blob(parts, { type }), type).finally(() => setState('idle'));
      };
      media.current = rec;
      rec.start();
      const began = Date.now();
      timers.current.push(
        window.setInterval(() => {
          const elapsed = Math.floor((Date.now() - began) / 1000);
          setSeconds(elapsed);
          if (elapsed >= VOICE_MAX_SECONDS && rec.state === 'recording') rec.stop();
        }, 250),
      );
    } catch {
      clear();
      setState('idle');
      fail();
    }
  };
  const stop = () => {
    if (media.current?.state === 'recording') media.current.stop();
  };
  /** Stops the microphone and throws the clip away: nothing is sent. */
  const cancel = () => {
    round.current++;
    const rec = media.current;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      if (rec.state === 'recording') rec.stop();
    }
    media.current = null;
    clear();
    setState('idle');
    setSeconds(0);
  };
  return { state, seconds, stream: live, start, stop, cancel };
}
