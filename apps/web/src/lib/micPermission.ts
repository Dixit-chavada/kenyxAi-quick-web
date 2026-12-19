import type { Dictionary } from '../i18n/index.ts';

// Whether the browser lets this page use the microphone, and how a person allows it.

/** Asked for and refused this fast, nobody was asked: the browser remembers an earlier no */
const ASKED_MS = 300;

const status = async (): Promise<PermissionStatus | null> => {
  try {
    return await navigator.permissions.query({ name: 'microphone' as PermissionName });
  } catch {
    // Not known to this browser
    return null;
  }
};

/**
 * Why the browser said no. dismissed: its question was closed without an answer, so it asks again;
 * system: the page may, but the computer or phone does not let the browser.
 */
export async function refusal(err: unknown, tookMs: number): Promise<'blocked' | 'dismissed' | 'system'> {
  const text = String((err as { message?: unknown })?.message ?? '');
  const state = (await status())?.state;
  if (/by system/i.test(text) || state === 'granted') return 'system';
  if (state === 'prompt' && (/dismissed/i.test(text) || tookMs >= ASKED_MS)) return 'dismissed';
  return 'blocked';
}

/** Calls `changed` when the microphone may be used, or may be asked for, again. Returns how to stop. */
export function watchMicrophone(changed: () => void): () => void {
  let on = true;
  let known: PermissionStatus | null = null;
  let before: PermissionState | undefined;
  const look = (state: PermissionState) => {
    const was = before;
    before = state;
    if (on && was && state !== was && state !== 'denied') changed();
  };
  const onChange = () => known && look(known.state);
  // Some browsers have the state but do not say when it changes: looked at on the way back to the page
  const onBack = () => void status().then((s) => s && look(s.state));
  void status().then((s) => {
    if (!s || !on) return;
    known = s;
    before = s.state;
    s.addEventListener?.('change', onChange);
  });
  const { mediaDevices } = navigator;
  window.addEventListener('focus', onBack);
  // A microphone was plugged in
  mediaDevices?.addEventListener?.('devicechange', changed);
  return () => {
    on = false;
    known?.removeEventListener?.('change', onChange);
    window.removeEventListener('focus', onBack);
    mediaDevices?.removeEventListener?.('devicechange', changed);
  };
}

/** Where this browser keeps its answer, step by step */
export function allowSteps(
  { mic: { steps, iphoneApp } }: Dictionary,
  ua = navigator.userAgent,
  touches = navigator.maxTouchPoints,
): string[] {
  // An iPad says it is a Mac
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1)) {
    const other = /CriOS/.test(ua)
      ? 'Chrome'
      : /EdgiOS/.test(ua)
        ? 'Edge'
        : /FxiOS/.test(ua)
          ? 'Firefox'
          : null;
    return other ? iphoneApp(other) : steps.iphone;
  }
  if (/Android/.test(ua)) return steps.android;
  if (/Firefox/.test(ua)) return steps.firefox;
  if (/Safari/.test(ua) && !/Chrome|Chromium/.test(ua)) return steps.safari;
  return steps.desktop;
}
