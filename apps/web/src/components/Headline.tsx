import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/index.ts';
import type { Now } from '../lib/run.ts';
import { Mark } from './Mark.tsx';

/**
 * What a meeting is doing, in the box under the start page's heading, so the screen stays the same from
 * the first word to the finished websites: one sentence, a quieter line, and the ring where the microphone was.
 */
export function StateBox({
  now,
  lost,
  action,
  aside,
  children,
}: {
  now: Now;
  lost?: boolean;
  action?: ReactNode;
  /** Beside the ring, e.g. the time since submitting */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  // While the AI works, the box says so at a glance: a light runs round its edge and the ring beats.
  const working = now.tone === 'busy';
  return (
    <section className={working ? 'box state working' : 'box state'} aria-label={t.meeting.label}>
      <div role="status" className="state-now">
        {working && <Mark tone="busy" />}
        <h2>{now.text}</h2>
      </div>
      {children}
      {/* A working box with nothing more to say stays as small as its heading */}
      {(now.detail || lost || aside || action || !working) && (
        <div className="edge">
          <p className="terms">
            {now.detail}
            {lost && <span className="lost">{t.common.connectionLost}</span>}
          </p>
          {aside}
          {action ?? (!working && <Mark tone={now.tone} />)}
        </div>
      )}
    </section>
  );
}

/** One quiet line inside the box when the server does not answer; the page keeps asking. */
export function Lost({ lost }: { lost: boolean }) {
  const t = useT();
  return lost ? <p className="lost">{t.common.connectionLost}</p> : null;
}

/** The cause of a failure is for the team, so the room only sees this one quiet link to it. */
export const CauseLink = ({ meeting }: { meeting: string }) => (
  <Link className="button quiet cause" to={`/admin/meetings/${meeting}`}>
    Details
  </Link>
);
