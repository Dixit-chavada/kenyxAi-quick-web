import type { SessionDto } from '@kenyx/shared';
import { useT } from '../i18n/index.ts';
import { duration } from '../lib/labels.ts';

export function Audio({ session }: { session: SessionDto }) {
  const t = useT();
  const available = session.recordings.filter((r) => r.audioAvailable);
  if (!available.length) return null;
  return (
    <div className="audio">
      {available.map((r, i) => (
        <audio
          key={r.id}
          controls
          preload="none"
          src={`/api/recordings/${r.id}/audio`}
          aria-label={t.review.recording(i + 1, duration(r.durationSeconds ?? 0))}
        />
      ))}
    </div>
  );
}
