import type { Tone } from '../lib/labels.ts';

/**
 * The ring and dot of the KenyxAI logo as a status sign. The arc is the part of the work that is done;
 * without a `value` the length is unknown and the ring turns. A yellow centre waits for a person.
 */
export function Mark({ tone, value, label }: { tone: Tone; value?: number; label?: string }) {
  const busy = tone === 'busy';
  const arc = busy ? Math.max(8, Math.min(100, value ?? 72)) : 100;
  const name = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg
      viewBox="0 0 24 24"
      className={`mark ${tone} ${busy && value === undefined ? 'turning' : ''}`}
      {...name}
    >
      <circle cx="12" cy="12" r="9" className="mark-track" />
      {tone !== 'plain' && (
        <g transform="rotate(-90 12 12)">
          <circle
            cx="12"
            cy="12"
            r="9"
            className="mark-arc"
            pathLength="100"
            strokeDasharray={`${arc} 100`}
          />
          {busy && (
            <circle cx="21" cy="12" r="2.6" className="mark-dot" transform={`rotate(${arc * 3.6} 12 12)`} />
          )}
        </g>
      )}
      {tone === 'ok' && <path d="m8.2 12.3 2.6 2.6 5-5.4" className="mark-sign" />}
      {tone === 'bad' && <path d="m9 9 6 6m0-6-6 6" className="mark-sign" />}
      {tone === 'wait' && <circle cx="12" cy="12" r="4" className="mark-dot" />}
    </svg>
  );
}
