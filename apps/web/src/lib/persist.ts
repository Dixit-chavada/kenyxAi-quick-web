import {
  dehydrate,
  hydrate,
  type DehydratedState,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { clearAllDrafts, setDraftScope } from './draft.ts';

// Chrome may discard a tab that has been in the background for a while (Memory Saver) and load it again
// when it is opened. What the pages had fetched is kept for this tab (sessionStorage: per tab, gone when
// the tab is closed), so after such a reload they draw at once and refresh quietly behind.

export const CACHE_PREFIX = 'kenyx.cache:';
const OWNER = 'kenyx.cache.user';
/** Older than this, the copy is not used. */
export const MAX_AGE = 30 * 60_000;
/** A single answer larger than this is not kept (characters of JSON). */
const MAX_ENTRY = 150_000;
/** Nor more than this in all. */
const MAX_TOTAL = 1_500_000;
/**
 * A new build of the application never reads what an older build kept: the address of the built
 * script carries a hash of its content (in development it is the same every time, which is fine).
 */
export const BUSTER: string = new URL(import.meta.url).pathname;

/**
 * Only lists and summaries a page opens with. Never kept: who is signed in (`me`), anything with a token
 * (the Quick lead link), voice and audio, AI-account checks, WhatsApp, jobs, queues and whole websites;
 * nor a meeting, its results or the settings, which the meeting page acts on at once (starting the
 * websites, asking for missing details): those wait for the server's answer, as before.
 */
const KEPT: ReadonlySet<string> = new Set([
  'meetings',
  'meetings-summary',
  'leads',
  'leads-summary',
  'publishing',
  'users',
  'features',
  'business',
]);

/** Field names that must never reach storage, whatever the query. */
const SECRET = /"(?:token|password|secret|apiKey|accessToken|refreshToken)"\s*:/i;

export const isKept = (key: QueryKey): boolean => typeof key[0] === 'string' && KEPT.has(key[0]);

interface Saved {
  buster: string;
  savedAt: number;
  state: DehydratedState;
}

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** The kept part of the cache, small enough to store. */
export function snapshot(client: QueryClient): DehydratedState {
  const state = dehydrate(client, {
    shouldDehydrateQuery: (q) => q.state.status === 'success' && isKept(q.queryKey),
    shouldDehydrateMutation: () => false,
  });
  let total = 0;
  const queries = state.queries.filter((q) => {
    const size = JSON.stringify(q).length;
    if (size > MAX_ENTRY || SECRET.test(JSON.stringify(q.state.data)) || total + size > MAX_TOTAL)
      return false;
    total += size;
    return true;
  });
  return { mutations: [], queries };
}

/** What `restoreCache` put back, and for whom: checked once the server says who is signed in. */
let restoredFor: string | null = null;
export const restoredUser = () => restoredFor;

/**
 * Puts back what this tab kept, before the first drawing. Returns the account it was kept for, or null.
 * Nothing is shown from it until the server has said that the same account is still signed in.
 */
export function restoreCache(client: QueryClient, now = Date.now()): string | null {
  restoredFor = null;
  const s = store();
  if (!s) return null;
  try {
    const user = s.getItem(OWNER);
    const raw = user && s.getItem(CACHE_PREFIX + user);
    if (!user || !raw) return null;
    const saved = JSON.parse(raw) as Saved;
    if (saved.buster !== BUSTER || now - saved.savedAt > MAX_AGE) {
      s.removeItem(CACHE_PREFIX + user);
      return null;
    }
    const queries = saved.state.queries.filter((q) => isKept(q.queryKey));
    hydrate(client, { mutations: [], queries });
    // Shown at once, but never taken as fresh: the server may have changed while the tab was away
    // (a lead saved elsewhere). Marked stale, each is asked for again as soon as its page uses it,
    // whatever `staleTime` says; the copy stays on the screen until the answer replaces it.
    const restored = new Set(queries.map((q) => q.queryHash));
    void client.invalidateQueries({ predicate: (q) => restored.has(q.queryHash), refetchType: 'none' });
    restoredFor = user;
    return user;
  } catch {
    return null;
  }
}

/** Counts the clearings, so the keeping started before one stops writing. */
let cleared = 0;

/**
 * Called with the account the server says is signed in, before anything is drawn for it: what was put
 * back for another account is dropped, so it is never shown.
 */
export function checkOwner(client: QueryClient, userId: string) {
  if (restoredFor && restoredFor !== userId) {
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    clearPersistedCache({ drafts: true });
  }
  restoredFor = userId;
  setDraftScope(userId);
}

/**
 * Removes every kept copy of the cache: when nobody is signed in. On signing out (`drafts`), the drafts
 * of forms too. A device signed out but using the Quick lead link keeps its draft.
 */
export function clearPersistedCache({ drafts = false } = {}) {
  const s = store();
  restoredFor = null;
  // A copy being kept now stops: nothing more is written for the account signed out.
  cleared += 1;
  if (!s) return;
  for (const k of Object.keys(s)) if (k.startsWith(CACHE_PREFIX) || k === OWNER) s.removeItem(k);
  if (drafts) clearAllDrafts();
}

/**
 * Keeps the cache of `userId` in this tab from now on: a moment after each change, and at once when
 * the tab goes to the background (a discarded tab gets no other chance). Returns the stop.
 */
export function persistCache(client: QueryClient, userId: string, wait = 1000): () => void {
  const s = store();
  if (!s) return () => {};
  checkOwner(client, userId);
  const since = cleared;
  for (const k of Object.keys(s))
    if (k.startsWith(CACHE_PREFIX) && k !== CACHE_PREFIX + userId) s.removeItem(k);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || since !== cleared) return;
    try {
      const saved: Saved = { buster: BUSTER, savedAt: Date.now(), state: snapshot(client) };
      s.setItem(CACHE_PREFIX + userId, JSON.stringify(saved));
      s.setItem(OWNER, userId);
    } catch {
      // Full storage: the copy is only a convenience.
    }
  };
  const later = () => {
    timer ??= setTimeout(write, wait);
  };
  const hidden = () => {
    if (document.visibilityState === 'hidden') write();
  };
  const unsubscribe = client.getQueryCache().subscribe((e) => {
    if (e.type === 'added' || e.type === 'removed' || e.type === 'updated') later();
  });
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', write);
  document.addEventListener('freeze', write);
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', write);
    document.removeEventListener('freeze', write);
  };
}
