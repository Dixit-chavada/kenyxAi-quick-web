import { afterEach, beforeEach } from 'vitest';
import { setDraftScope } from '../src/lib/draft.ts';

// Drafts, the kept cache and scroll positions live in sessionStorage (src/lib/draft.ts, persist.ts,
// restore.ts): each test starts without what an earlier test left there, or in localStorage.
const reset = () => {
  sessionStorage.clear();
  localStorage.clear();
  setDraftScope(null);
};
beforeEach(reset);
afterEach(reset);
