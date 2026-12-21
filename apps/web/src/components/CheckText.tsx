import type { SessionDto, TranscriptDto } from '@kenyx/shared';
import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/index.ts';
import { api, ApiError, isSetup } from '../lib/api.ts';
import { clearDraft, readDraft, writeDraft } from '../lib/draft.ts';
import { hasWords, joinParts, markParts, partsOf, type OwnerPart } from '../lib/ownerParts.ts';
import { Lost } from './Headline.tsx';
import { RecorderPanel, useRecorder, type RecordingTarget } from './RecorderPanel.tsx';
import { SaveNote, useDraft, type Draft, type DraftControl } from './TranscriptEditor.tsx';
import { Notice, useAction } from './ui.tsx';

/** What is not saved yet, kept for this tab as well: a reload or a server that does not answer loses nothing. */
function useKept(key: string, server: TranscriptDto, { draft, state, edit, revision }: DraftControl) {
  const first = useRef(server);
  useEffect(() => {
    const kept = readDraft<Draft & { revision: number }>(key);
    const { revision: now, reviewedText } = first.current;
    if (kept?.revision === now && kept.text !== reviewedText)
      edit({ text: kept.text, sections: kept.sections });
  }, [key, edit]);
  useEffect(() => {
    if (state === 'saved') clearDraft(key);
    else writeDraft(key, { ...draft, revision: revision.current });
  }, [key, draft, state, revision]);
}

/** The heading over each text when several owners were recorded, otherwise none */
function useTitles(parts: OwnerPart[]): (string | null)[] {
  const t = useT();
  let owner = 0;
  return parts.map((p) =>
    parts.length === 1 ? null : p.section.kind === 'owner' ? t.results.owner(++owner) : t.checkText.notUsed,
  );
}

/**
 * After Stop, when the organization wants to see the text first: what was heard, in a window over the
 * start page, to correct and send. Closed, a short preview stays with the way back and the way on.
 */
export function CheckText({
  session: s,
  transcript,
  begin,
  lost,
}: {
  session: SessionDto;
  transcript: TranscriptDto;
  begin: () => Promise<RecordingTarget>;
  lost: boolean;
}) {
  const t = useT();
  const rec = useRecorder();
  const key = `check-text:${s.id}:v${transcript.version}`;
  const control = useDraft(s.id, transcript);
  useKept(key, transcript, control);
  const { draft } = control;
  // The boxes follow the draft, except while they are typed in: a cleared box must not disappear.
  const [held, setHeld] = useState(() => ({ draft, parts: partsOf(draft) }));
  if (held.draft !== draft) setHeld({ draft, parts: partsOf(draft) });
  const { parts } = held;
  const change = (next: OwnerPart[]) => {
    const joined = joinParts(next);
    setHeld({ draft: joined, parts: next });
    control.edit(joined);
  };

  const [open, setOpen] = useState(() => !readDraft<boolean>(`${key}:closed`));
  const editButton = useRef<HTMLButtonElement>(null);
  const show = () => {
    clearDraft(`${key}:closed`);
    setHeld({ draft, parts: partsOf(draft) });
    setOpen(true);
  };
  const close = () => {
    writeDraft(`${key}:closed`, true);
    setOpen(false);
    void control.flush();
  };
  // Back on the page once the window is really gone: until then nothing behind it can take the focus.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) editButton.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const submit = useAction(async () => {
    if (!(await control.flush())) throw new ApiError(409, 'DRAFT_NOT_SAVED', t.checkText.notSaved);
    const { text, sections } = joinParts(parts);
    const edit = {
      revision: control.revision.current,
      text,
      // Every owner was on screen under their own heading: the split is accepted by sending it.
      sections: sections.map((x) => (x.kind === 'owner' ? { ...x, confirmed: true } : x)),
    };
    // One key per transcript version: pressing twice, or retrying, never creates a second job.
    return api.submit(s.id, edit, `submit-${s.id}-v${transcript.version}`);
  });
  // From "Record more" until the microphone is on (this window then closes) or could not be used
  const [moving, setMoving] = useState(false);
  useEffect(() => setMoving(false), [rec]);
  const recordMore = async () => {
    setMoving(true);
    try {
      const marked = markParts(parts);
      if (joinParts(marked).text !== draft.text) change(marked);
      if (!(await control.flush())) throw new ApiError(409, 'DRAFT_NOT_SAVED', t.checkText.notSaved);
      return await begin();
    } catch (err) {
      setMoving(false);
      throw err;
    }
  };

  const busy = submit.isPending || submit.isSuccess;
  const generate = (
    <button
      type="button"
      className="primary"
      disabled={busy || moving || !hasWords(parts)}
      aria-busy={busy || undefined}
      onClick={() => submit.mutate()}
    >
      {busy ? t.checkText.starting : t.checkText.generate}
    </button>
  );
  const unsaved = control.state === 'failed' || control.state === 'conflict';
  const problem = unsaved ? (
    <SaveNote control={control} />
  ) : submit.error ? (
    <Notice kind="error">
      {isSetup(submit.error)
        ? t.review.notNow
        : submit.error instanceof ApiError && submit.error.code === 'TRANSCRIPT_CHANGED'
          ? t.editor.changed
          : t.checkText.notStarted}
    </Notice>
  ) : null;
  const titles = useTitles(parts);
  const blank = !parts.some((p) => p.body.trim());

  return (
    <>
      <section className="box check-preview" aria-label={t.checkText.preview}>
        <h2>{t.checkText.preview}</h2>
        {blank ? (
          <p className="muted">{t.checkText.empty}</p>
        ) : (
          parts.map(
            (p, i) =>
              p.body.trim() && (
                <div key={i}>
                  {titles[i] && <h3>{titles[i]}</h3>}
                  <p>{p.body}</p>
                </div>
              ),
          )
        )}
        <Lost lost={lost} />
        {!open && problem}
        <div className="edge">
          <button type="button" ref={editButton} disabled={busy} onClick={show}>
            {t.checkText.edit}
          </button>
          {generate}
        </div>
      </section>
      {open && (
        <Window
          title={t.checkText.title}
          typing={blank}
          onClose={close}
          saved={unsaved ? null : control.state === 'saved' ? t.checkText.saved : t.editor.saving}
          footer={
            <>
              {problem}
              <Lost lost={lost} />
              <RecorderPanel sessionId={s.id} begin={recordMore} again extra={generate} />
            </>
          }
        >
          {blank && <p className="muted">{t.checkText.empty}</p>}
          {/* The server's own words about the recording are for the team; here only: look at it once. */}
          {!blank && s.errorMessage && <p className="lost">{t.checkText.check}</p>}
          {parts.length > 1 && <p className="muted">{t.checkText.several}</p>}
          {parts.map((p, i) => (
            <label key={i}>
              <span className={titles[i] ? undefined : 'sr'}>{titles[i] ?? t.checkText.text}</span>
              <textarea
                value={p.body}
                rows={parts.length > 1 ? 5 : 8}
                readOnly={busy || moving}
                spellCheck={false}
                placeholder={t.checkText.placeholder}
                onChange={(e) => {
                  if (submit.isError) submit.reset();
                  change(parts.map((x, n) => (n === i ? { ...x, body: e.target.value } : x)));
                }}
              />
            </label>
          ))}
        </Window>
      )}
    </>
  );
}

function Window({
  title,
  saved,
  typing,
  footer,
  onClose,
  children,
}: {
  title: string;
  saved: string | null;
  /** Nothing to read yet: straight into the text box */
  typing: boolean;
  footer: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const first = useRef(typing);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Not a field when there is text: on a phone its keyboard would cover half of it.
    if (first.current) dialog.querySelector('textarea')?.focus();
    else dialog.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  // A phone's keyboard covers the page without making it smaller: the window keeps to what is visible.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const fit = () => {
      if (seen.scale > 1.01) return; // zoomed in by hand
      ref.current?.style.setProperty('--seen', `${seen.height}px`);
      ref.current?.style.setProperty('--seen-top', `${seen.offsetTop}px`);
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="check-text"
      aria-labelledby={id}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // The browser closes it by itself on a second Escape.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <span className="muted small" role="status">
          {saved}
        </span>
        <button type="button" className="ask-close" aria-label={t.common.close} onClick={onClose}>
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="check-body">{children}</div>
      <footer>{footer}</footer>
    </dialog>
  );
}
