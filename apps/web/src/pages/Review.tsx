import type { SessionDto, TranscriptDto } from '@kenyx/shared';
import { useState } from 'react';
import { Audio } from '../components/Audio.tsx';
import { RecorderPanel, type RecordingTarget } from '../components/RecorderPanel.tsx';
import { SaveNote, TranscriptEditor, useDraft, type DraftControl } from '../components/TranscriptEditor.tsx';
import { Dialog, Failure, Notice, useAction } from '../components/ui.tsx';
import { useT, type Dictionary } from '../i18n/index.ts';
import { api, ApiError, isSetup } from '../lib/api.ts';

import { duration } from '../lib/labels.ts';

export function Review({
  session: s,
  transcript,
  begin,
}: {
  session: SessionDto;
  transcript: TranscriptDto;
  begin: () => Promise<RecordingTarget>;
}) {
  const t = useT();
  const control = useDraft(s.id, transcript);
  const [submitting, setSubmitting] = useState(false);
  const { draft } = control;
  const owners = draft.sections.filter((x) => x.kind === 'owner').length;
  const checked = draft.sections.filter((x) => x.confirmed).length;
  const switchToFinal = useAction(async () => {
    await api.useFinalTranscript(s.id);
    const fresh = await api.meeting(s.id);
    if (fresh.transcript) control.adopt(fresh.transcript);
  });
  const recordMore = async () => {
    if (!(await control.flush())) {
      throw new ApiError(409, 'DRAFT_NOT_SAVED', t.review.saveFirst);
    }
    return begin();
  };
  return (
    <>
      <section className="box" aria-label={t.review.label}>
        {s.errorMessage && <Notice kind="warn">{t.meeting.note?.check ?? s.errorMessage}</Notice>}
        {transcript.liveEdited && (
          <Notice
            action={
              <button disabled={switchToFinal.isPending} onClick={() => switchToFinal.mutate()}>
                {t.review.useFinal}
              </button>
            }
          >
            {t.review.liveEdited}
          </Notice>
        )}
        <Failure error={switchToFinal.error} calm />
        <Audio session={s} />
        <TranscriptEditor control={control} />
        <Original transcript={transcript} />
        <div className="edge stuck">
          <SaveNote control={control} />
          <div className="handover">
            <p>
              <strong>{t.review.owners(owners)}</strong>
              <small className="muted">{t.review.checked(checked, draft.sections.length)}</small>
            </p>
            <button className="primary big" disabled={!draft.text.trim()} onClick={() => setSubmitting(true)}>
              {t.review.submit}
            </button>
          </div>
        </div>
      </section>
      <SubmitDialog
        session={s}
        version={transcript.version}
        control={control}
        open={submitting}
        onClose={() => setSubmitting(false)}
      />
      <RecorderPanel sessionId={s.id} begin={recordMore} again />
    </>
  );
}

/** "speaker_1", as the server names them */
const speakerName = (id: string, t: Dictionary) =>
  id.startsWith('speaker_') ? t.review.speaker(id.slice(8)) : id.replace('_', ' ');

function Original({ transcript }: { transcript: TranscriptDto }) {
  const t = useT();
  if (!transcript.originalText) return null;
  const nearby = transcript.segments.filter((x) => x.speaker === 'nearby');
  const turns = transcript.segments.filter((x) => !x.isInterim && x.speaker && !x.speaker.endsWith('nearby'));
  return (
    <details>
      <summary>{t.review.original}</summary>
      {turns.length ? (
        <>
          <p className="muted">{t.review.speakers}</p>
          <ul className="speakers">
            {turns.map((x, i) => (
              <li key={i}>
                <small>
                  {duration(x.startMs / 1000)} {speakerName(x.speaker!, t)}
                </small>
                {x.text}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="original">{transcript.originalText}</p>
      )}
      {nearby.length > 0 && (
        <>
          <p className="muted">{t.review.nearby}</p>
          <ul className="speakers">
            {nearby.map((x) => (
              <li key={x.seq}>{x.text}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export function SubmitDialog({
  session: s,
  version,
  control,
  open,
  onClose,
}: {
  session: Pick<SessionDto, 'id'>;
  version: number;
  control: DraftControl;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [reviewed, setReviewed] = useState(false);
  const { text, sections } = control.draft;
  const owners = sections.filter((x) => x.kind === 'owner').length;
  const unchecked = sections.filter((x) => !x.confirmed).length;
  const unassigned = sections.length - owners;
  const name = t.review.submit;
  const submit = useAction(async () => {
    // If saving fails, the text stays in the editor, which then shows what to do.
    if (!(await control.flush())) {
      throw new ApiError(409, 'DRAFT_NOT_SAVED', t.review.saveFailed);
    }
    // One key per transcript version: pressing twice, or retrying, never creates a second job.
    const key = `submit-${s.id}-v${version}`;
    const edit = { revision: control.revision.current, text, sections };
    return api.submit(s.id, edit, key);
  }, onClose);
  return (
    <Dialog title={name} open={open} onClose={onClose}>
      <p>{t.review.about(owners)}</p>
      {unchecked > 0 && <Notice kind="warn">{t.review.unchecked(unchecked, sections.length)}</Notice>}
      {unassigned > 0 && <Notice kind="warn">{t.review.unassigned(unassigned)}</Notice>}
      <label className="check">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        <span>{t.review.confirm}</span>
      </label>
      {isSetup(submit.error) ? (
        <Notice kind="warn">
          <strong>{t.review.nothingSent}</strong>
          <p>{t.review.notNow}</p>
        </Notice>
      ) : (
        <Failure error={submit.error} calm />
      )}
      <div className="actions">
        <button className="primary" disabled={!reviewed || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? t.review.submitting : name}
        </button>
        <button onClick={onClose}>{t.review.back}</button>
      </div>
    </Dialog>
  );
}
