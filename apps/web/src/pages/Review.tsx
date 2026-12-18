import type { SessionDto, TranscriptDto } from '@kenyx/shared';
import { useState } from 'react';
import { Audio } from '../components/Audio.tsx';
import { RecorderPanel, type RecordingTarget } from '../components/RecorderPanel.tsx';
import { SaveNote, TranscriptEditor, useDraft, type DraftControl } from '../components/TranscriptEditor.tsx';
import { Dialog, Failure, Notice, useAction } from '../components/ui.tsx';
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
      throw new ApiError(409, 'DRAFT_NOT_SAVED', 'Save the transcript before recording more.');
    }
    return begin();
  };
  return (
    <>
      <section className="box" aria-label="Transcript">
        {s.errorMessage && <Notice kind="warn">{s.errorMessage}</Notice>}
        {transcript.liveEdited && (
          <Notice
            action={
              <button disabled={switchToFinal.isPending} onClick={() => switchToFinal.mutate()}>
                Use the final text
              </button>
            }
          >
            This is the live text with your corrections. The final text of the whole recording is at the
            bottom for comparison.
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
              <strong>
                {owners} {owners === 1 ? 'owner' : 'owners'}
              </strong>
              <small className="muted">
                {checked} of {draft.sections.length} checked
              </small>
            </p>
            <button className="primary big" disabled={!draft.text.trim()} onClick={() => setSubmitting(true)}>
              {'Submit & Generate Websites'}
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

function Original({ transcript }: { transcript: TranscriptDto }) {
  if (!transcript.originalText) return null;
  const nearby = transcript.segments.filter((x) => x.speaker === 'nearby');
  const turns = transcript.segments.filter((x) => !x.isInterim && x.speaker && !x.speaker.endsWith('nearby'));
  return (
    <details>
      <summary>Original text, unchanged</summary>
      {turns.length ? (
        <>
          <p className="muted">Speaker numbers are estimated from the sound and may be wrong.</p>
          <ul className="speakers">
            {turns.map((x, i) => (
              <li key={i}>
                <small>
                  {duration(x.startMs / 1000)} {x.speaker?.replace('_', ' ')}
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
          <p className="muted">Left out, because it seems to be from people nearby:</p>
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
  const [reviewed, setReviewed] = useState(false);
  const { text, sections } = control.draft;
  const owners = sections.filter((x) => x.kind === 'owner').length;
  const unchecked = sections.filter((x) => !x.confirmed).length;
  const unassigned = sections.length - owners;
  const name = 'Submit & Generate Websites';
  const submit = useAction(async () => {
    // If saving fails, the text stays in the editor, which then shows what to do.
    if (!(await control.flush())) {
      throw new ApiError(
        409,
        'DRAFT_NOT_SAVED',
        'The draft could not be saved. Close this and save it first.',
      );
    }
    // One key per transcript version: pressing twice, or retrying, never creates a second job.
    const key = `submit-${s.id}-v${version}`;
    const edit = { revision: control.revision.current, text, sections };
    return api.submit(s.id, edit, key);
  }, onClose);
  return (
    <Dialog title={name} open={open} onClose={onClose}>
      <p>
        {`A website is made for ${owners === 1 ? 'one owner' : `${owners} owners`}. The text is sent to an AI text service; image and search services may be used too. Nothing is published: you review each website first. The websites are written in English.`}
      </p>
      {unchecked > 0 && (
        <Notice kind="warn">
          {`${unchecked} of ${sections.length} parts are not ticked as “Boundary checked”. They will be flagged for review.`}
        </Notice>
      )}
      {unassigned > 0 && (
        <Notice kind="warn">{`${unassigned} ${unassigned === 1 ? 'passage belongs' : 'passages belong'} to no owner and will not be used.`}</Notice>
      )}
      <label className="check">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        <span>I have reviewed the whole transcript.</span>
      </label>
      {isSetup(submit.error) ? (
        <Notice kind="warn">
          <strong>Nothing was submitted.</strong>
          <p>Websites cannot be made right now. Your text is saved.</p>
        </Notice>
      ) : (
        <Failure error={submit.error} calm />
      )}
      <div className="actions">
        <button className="primary" disabled={!reviewed || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? 'Submitting…' : name}
        </button>
        <button onClick={onClose}>Back to the transcript</button>
      </div>
    </Dialog>
  );
}
