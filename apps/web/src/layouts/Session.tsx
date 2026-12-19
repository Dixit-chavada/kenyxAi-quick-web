import { useQueryClient } from '@tanstack/react-query';
import { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Notice } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { clearPersistedCache } from '../lib/persist.ts';
import { recorder } from '../recorder/recorder.ts';

// What both layouts need: signing out, the way back to a running recording, and a safety net.

export function SignOut() {
  const t = useT();
  const queries = useQueryClient();
  const rec = useSyncExternalStore(recorder.subscribe, recorder.getState);
  const signOut = async () => {
    await api.logOut();
    // Forget everything of this account, and ask again who is signed in: nobody, so the sign-in page shows.
    // Clearing alone would leave the page drawn with the old answer. What this tab kept goes too.
    clearPersistedCache({ drafts: true });
    queries.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    await queries.resetQueries({ queryKey: ['me'] });
  };
  return (
    <button className="quiet" onClick={() => void signOut()} disabled={rec.status === 'RECORDING'}>
      {t.header.signOut}
    </button>
  );
}

/** Leads back to a recording that goes on while another page is open. */
export function RecordingLink() {
  const t = useT();
  const { pathname } = useLocation();
  const rec = useSyncExternalStore(recorder.subscribe, recorder.getState);
  if (rec.status !== 'RECORDING' || pathname === `/meetings/${rec.sessionId}`) return null;
  return (
    <Link className="rec-pill" to={`/meetings/${rec.sessionId}`}>
      <span className="live-dot" /> {t.header.recording}
    </Link>
  );
}

/** A page that fails to draw must not take the recording controls or navigation with it. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** The cause stays in the browser console, so the next failure can be found. */
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('This page could not be shown:', error, info.componentStack);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <PageFailed onAgain={() => this.setState({ failed: false })} />;
  }
}

function PageFailed({ onAgain }: { onAgain: () => void }) {
  const t = useT();
  return (
    <Notice kind="error" action={<button onClick={onAgain}>{t.common.tryAgain}</button>}>
      {t.common.pageFailed}
    </Notice>
  );
}
