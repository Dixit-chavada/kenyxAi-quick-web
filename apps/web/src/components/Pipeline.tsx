import { JOB_STAGES, type JobDto } from '@kenyx/shared';
import { STAGES, type Tone } from '../lib/labels.ts';
import { STEPS } from '../lib/run.ts';
import { Mark } from './Mark.tsx';

const SPOKEN: Record<Tone, string> = {
  plain: 'not reached',
  busy: 'in progress',
  ok: 'done',
  bad: 'failed',
  wait: 'waiting for you',
};

/** For the admin panel: the seven steps with the one that is happening now. `from` shortens it to a single owner's part. */
export function Track({ run, from = 0 }: { run: { step: number; tone: Tone }; from?: number }) {
  return (
    <ol className={from ? 'track short' : 'track'} aria-label="Progress">
      {STEPS.map((name, i) => {
        const tone = i < run.step ? 'ok' : i === run.step ? run.tone : 'plain';
        return i < from ? null : (
          <li key={name} className={tone} aria-current={i === run.step ? 'step' : undefined}>
            <Mark tone={tone} />
            <span className="track-name">{name}</span>
            <span className="sr">, {SPOKEN[tone]}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A website is being made again. `exact` adds the server's stage, for the admin panel. */
export function JobNow({ job, exact }: { job: JobDto | undefined; exact?: boolean }) {
  const stage = job?.stage ?? null;
  return (
    <div className="jobnow" role="status">
      <Mark tone="busy" value={stage ? job!.progress : undefined} />
      <p>
        <strong>A new version is being made…</strong>
        {exact && (
          <span>
            {stage
              ? (JOB_STAGES as readonly string[]).includes(stage)
                ? `${STAGES[stage]} · step ${(JOB_STAGES as readonly string[]).indexOf(stage) + 1} of ${JOB_STAGES.length}`
                : STAGES[stage]
              : 'Waiting to start'}
          </span>
        )}
      </p>
    </div>
  );
}
