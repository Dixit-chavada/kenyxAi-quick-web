import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

// Chrome may discard a tab that has been in the background for a while (Memory Saver) and load it
// again when it is opened; `document.wasDiscarded` is then true. The page should look as it was left:
// no loading screen, no entrance animations, the same scroll position. A tab with a recording going
// on is not discarded: it is capturing audio.

/** Whether this page was loaded again after Chrome discarded the tab. */
export const wasDiscarded = (doc: Document = document): boolean =>
  !!(doc as Document & { wasDiscarded?: boolean }).wasDiscarded;

/**
 * Marks the page while it comes back from a discard (`html.restored`): the stylesheet then leaves out
 * the entrance animations. The mark goes at the first touch or key, or after a few seconds, so later
 * changes animate as usual.
 */
export function markRestored(doc: Document = document, ms = 4000): boolean {
  if (!wasDiscarded(doc)) return false;
  const root = doc.documentElement;
  root.classList.add('restored');
  const done = () => {
    root.classList.remove('restored');
    doc.removeEventListener('pointerdown', done, true);
    doc.removeEventListener('keydown', done, true);
  };
  doc.addEventListener('pointerdown', done, true);
  doc.addEventListener('keydown', done, true);
  setTimeout(done, ms);
  return true;
}

const SCROLL = 'kenyx.scroll';
/** Positions of this many entries of the tab's history are kept. */
const KEPT = 50;

function positions(): Record<string, number> {
  try {
    return (JSON.parse(sessionStorage.getItem(SCROLL) ?? '{}') as Record<string, number>) ?? {};
  } catch {
    return {};
  }
}

function remember(key: string, y: number) {
  try {
    const all = positions();
    delete all[key];
    all[key] = Math.round(y);
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - KEPT))) delete all[k];
    sessionStorage.setItem(SCROLL, JSON.stringify(all));
  } catch {
    // Full or unavailable storage: the page opens at the top, as before.
  }
}

/**
 * Gives a page opened by its address a history key of its own, before the router starts. Without one
 * the router calls every such page "default", so a page would open scrolled to where another was left.
 * The browser keeps the key with the entry: a reload, back and forward still find their position.
 */
export function markEntry() {
  const state = history.state as { key?: string } | null;
  if (state?.key) return;
  history.replaceState({ ...state, key: Math.random().toString(36).slice(2, 10) }, '');
}

/**
 * Scrolls to `y` once the page is tall enough (its data may still be on the way), unless the person
 * scrolls first. Returns the stop.
 */
function scrollWhenTall(y: number, giveUpMs = 5000): () => void {
  const until = Date.now() + giveUpMs;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
      window.removeEventListener(e, stop, true);
  };
  const tryNow = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= y - 1 || Date.now() > until) {
      stop();
      void window.scrollTo(0, Math.min(y, Math.max(0, room)));
      return;
    }
    frame = requestAnimationFrame(tryNow);
  };
  for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
    window.addEventListener(e, stop, { capture: true, passive: true });
  tryNow();
  return stop;
}

/**
 * The scroll position of each entry of the tab's history (the router's `location.key`, which a reload
 * keeps): back, forward and a reload after a discard return to it. A new page opens at the top, as
 * before; changing only the address's query (a tab, a search) does not scroll.
 */
export function useScrollMemory() {
  const { pathname, key } = useLocation();
  const current = useRef(key);
  current.current = key;

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => remember(current.current, window.scrollY);
    const scrolled = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 150);
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    window.addEventListener('scroll', scrolled, { passive: true });
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', scrolled);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);

  useEffect(() => {
    const y = positions()[current.current];
    if (y && y > 0) return scrollWhenTall(y);
    // Newer browsers return a promise here, which must not become the effect's clean-up.
    void window.scrollTo(0, 0);
  }, [pathname]);
}
