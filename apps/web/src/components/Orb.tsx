import { JOB_STAGES, type JobDto, type JobStage, type SessionStatus } from '@kenyx/shared';
import { Check } from 'lucide-react';
import { useT, type Dictionary } from '../i18n/index.ts';
import { useShowsWork } from './Backdrop.tsx';
import { Mark } from './Mark.tsx';

/** Stages in which the owners are read, before anything of the websites is made. */
const READING: readonly JobStage[] = [
  'VALIDATING_SUBMISSION',
  'SEGMENTING_TRANSCRIPT',
  'EXTRACTING_OWNER_DATA',
  'VALIDATING_OWNER_DATA',
  'SAVING_BUSINESSES',
];

/** The furthest stage the server has reached: the job's, or that of an owner it works on. */
export function furthestStage(job?: JobDto): JobStage | null {
  const stages = [job?.stage, ...(job?.items ?? []).filter((i) => i.status === 'RUNNING').map((i) => i.stage)]
    .filter((x): x is JobStage => !!x && (JOB_STAGES as readonly string[]).includes(x))
    .sort((a, b) => JOB_STAGES.indexOf(a as never) - JOB_STAGES.indexOf(b as never));
  return stages.at(-1) ?? null;
}

/** Which of the three steps is at work, and what happens now in plain words. From real states only. */
export function progressOf({
  t: { progress: t },
  saving,
  status,
  stage,
  research,
}: {
  t: Dictionary;
  saving: boolean;
  status: SessionStatus;
  stage: JobStage | null;
  research: boolean;
}): { chip: number; now: string } {
  if (saving) return { chip: 0, now: t.receiving };
  if (status !== 'SUBMITTED' && status !== 'PROCESSING') return { chip: 1, now: t.understanding };
  if (!stage || READING.includes(stage)) return { chip: 1, now: t.understanding };
  switch (stage) {
    case 'RESEARCHING_BUSINESSES':
      // The stage is passed even when looking up is switched off; say so only when it really happens.
      return { chip: 2, now: research ? t.lookingUp : t.designing };
    case 'GENERATING_WEBSITE_PROMPTS':
    case 'PLANNING_IMAGES':
      return { chip: 2, now: t.designing };
    case 'GENERATING_IMAGES':
      return { chip: 2, now: t.images };
    case 'GENERATING_WEBSITE_CONTENT':
      return { chip: 2, now: t.writing };
    default:
      return { chip: 2, now: t.checks };
  }
}

/**
 * While the AI works, after a recording or typed text: a glass orb with what happens now, and three steps
 * below it. The orb itself is decoration; its words and the steps are read out.
 */
export function Orb({ chip, now, note }: { chip: number; now: string; note?: string | null }) {
  useShowsWork();
  const t = useT();
  const steps = t.progress.steps;
  return (
    <section className="orb-stage" aria-label={t.meeting.label}>
      <div className="orb">
        <span className="orb-glow" aria-hidden />
        <span className="orb-orbit" aria-hidden>
          <i />
          <i />
        </span>
        <div className="orb-body">
          <Mark tone="busy" />
          <h2 className="orb-title">
            {t.progress.generating}
            <span className="orb-dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </h2>
          <p key={now} className="orb-now">
            {now}
          </p>
        </div>
      </div>
      <ol className="chips" aria-label={t.progress.label}>
        {steps.map((text, i) => (
          <li
            key={text}
            className={i < chip ? 'chip done' : i === chip ? 'chip now' : 'chip next'}
            aria-current={i === chip ? 'step' : undefined}
          >
            {i < chip ? (
              <Check aria-hidden />
            ) : i === chip ? (
              <Mark tone="busy" />
            ) : (
              <span className="chip-ring" />
            )}
            {text}
          </li>
        ))}
      </ol>
      {note && <p className="lost">{note}</p>}
      {/* Read out when a step changes */}
      <p className="sr" aria-live="polite">
        {steps[chip]}
      </p>
    </section>
  );
}
