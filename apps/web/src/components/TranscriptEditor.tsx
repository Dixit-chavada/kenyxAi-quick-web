import {
  findMarkers,
  mergeWithPrevious,
  remapSections,
  splitSection,
  suggestSections,
  type OwnerSection,
  type TranscriptDto,
} from '@kenyx/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, errorText } from '../lib/api.ts';

import { Notice } from './ui.tsx';

export interface Draft {
  text: string;
  sections: OwnerSection[];
}
export type SaveState = 'saved' | 'dirty' | 'saving' | 'conflict' | 'failed';

/** Holds the operator's draft and saves it in the background, one request at a time. */
export function useDraft(sessionId: string, server: TranscriptDto, delay = 1200) {
  const [draft, setDraft] = useState<Draft>({ text: server.reviewedText, sections: server.sections });
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(draft);
  const revision = useRef(server.revision);
  const dirty = useRef(false);
  const running = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((next: Draft) => {
    latest.current = next;
    setDraft(next);
  }, []);
  /** Replaces the draft with the server's text. */
  const adopt = useCallback(
    (t: TranscriptDto) => {
      clearTimeout(timer.current);
      dirty.current = false;
      revision.current = t.revision;
      show({ text: t.reviewedText, sections: t.sections });
      setState('saved');
    },
    [show],
  );

  // Newer text from the server is shown unless there is unsaved work here.
  useEffect(() => {
    if (server.revision > revision.current && !dirty.current && !running.current) adopt(server);
  }, [server, adopt]);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    while (running.current) await running.current;
    if (!dirty.current) return true;
    dirty.current = false;
    setState('saving');
    let ok = false;
    running.current = api.saveTranscript(sessionId, { revision: revision.current, ...latest.current }).then(
      (saved) => {
        revision.current = saved.revision;
        ok = true;
        setError(null);
        setState(dirty.current ? 'dirty' : 'saved');
      },
      (err: unknown) => {
        dirty.current = true;
        setError(err);
        setState(err instanceof ApiError && err.code === 'TRANSCRIPT_CHANGED' ? 'conflict' : 'failed');
      },
    );
    await running.current;
    running.current = null;
    return ok;
  }, [sessionId]);

  const edit = useCallback(
    (next: Draft) => {
      show(next);
      dirty.current = true;
      setState((s) => (s === 'conflict' ? s : 'dirty'));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [delay, flush, show],
  );

  useEffect(() => () => void flush(), [flush]);
  // Saved at once when the tab goes to the background: Chrome may discard it there.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden' && dirty.current) void flush();
    };
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
  }, [flush]);

  const resolve = async (keep: 'mine' | 'theirs') => {
    try {
      const { transcript } = await api.meeting(sessionId);
      if (!transcript) return;
      if (keep === 'theirs') return adopt(transcript);
      revision.current = transcript.revision;
      await flush();
    } catch (err) {
      setError(err);
      setState('failed');
    }
  };
  return { draft, state, error, edit, flush, resolve, adopt, revision };
}
export type DraftControl = ReturnType<typeof useDraft>;

export function SaveNote({ control }: { control: DraftControl }) {
  const { state, error, resolve, flush } = control;
  if (state === 'conflict') {
    return (
      <Notice
        kind="error"
        action={
          <div className="actions">
            <button onClick={() => void resolve('mine')}>Keep my text</button>
            <button onClick={() => void resolve('theirs')}>Load the other text</button>
          </div>
        }
      >
        This transcript was also changed in another window.
      </Notice>
    );
  }
  if (state === 'failed') {
    return (
      <Notice kind="error" action={<button onClick={() => void flush()}>Save again</button>}>
        {errorText(error)} Your text is still here.
      </Notice>
    );
  }
  return (
    <div className="save">
      <span role="status">{state === 'saved' ? 'Draft saved' : 'Saving…'}</span>
      <button className="quiet" onClick={() => void flush()} disabled={state === 'saved'}>
        Save draft
      </button>
    </div>
  );
}

const WARNINGS: Record<string, string> = {
  SHORT_SECTION: 'Very little text. Is this really an owner?',
  POSSIBLE_BOUNDARY:
    '“Next Business Owner” also appears inside a sentence here. Split the text if a new owner starts.',
  UNASSIGNED_TEXT: 'This text does not belong to any owner yet.',
};

/** Every owner section is its own text box, so it is always visible which words belong to whom. */
export function TranscriptEditor({ control }: { control: DraftControl }) {
  const { draft, edit } = control;
  const { text } = draft;
  const whole: OwnerSection = {
    start: 0,
    end: text.length,
    kind: 'owner',
    confirmed: false,
    source: 'automatic',
    confidence: 0,
    warnings: [],
  };
  // An empty transcript still needs a box to type into.
  const sections = draft.sections.length ? draft.sections : [whole];
  const boxes = useRef<(HTMLTextAreaElement | null)[]>([]);
  const [carets, setCarets] = useState<Record<number, number>>({});
  const [find, setFind] = useState('');
  const [hit, setHit] = useState(0);

  const setSections = (next: OwnerSection[]) => edit({ text, sections: next });
  const update = (index: number, patch: Partial<OwnerSection>) =>
    setSections(sections.map((x, n) => (n === index ? { ...x, ...patch, source: 'operator' } : x)));

  const change = (index: number, value: string) => {
    const s = sections[index]!;
    const next = text.slice(0, s.start) + value + text.slice(s.end);
    if (!value) return edit({ text: next, sections: remapSections(text, next, sections) });
    const delta = value.length - (s.end - s.start);
    const moved = sections.map((x, n) => {
      if (n < index) return x;
      return { ...x, start: n === index ? x.start : x.start + delta, end: x.end + delta };
    });
    edit({ text: next, sections: moved });
  };

  const needle = find.trim().toLocaleLowerCase();
  const hits: number[] = [];
  if (needle) {
    const hay = text.toLocaleLowerCase();
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) hits.push(at);
  }
  const showHit = () => {
    const at = hits[hit % hits.length]!;
    const index = sections.findIndex((s) => at >= s.start && at < s.end);
    const from = at - (sections[index]?.start ?? 0);
    boxes.current[index]?.focus();
    boxes.current[index]?.setSelectionRange(from, from + needle.length);
    setHit((hit + 1) % hits.length);
  };

  const markers = findMarkers(text).filter((m) => m.isBoundary).length;
  let owner = 0;
  return (
    <div className="editor">
      <div className="tools">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (hits.length) showHit();
          }}
        >
          <input
            type="search"
            value={find}
            onChange={(e) => {
              setFind(e.target.value);
              setHit(0);
            }}
            placeholder="Find in transcript"
            aria-label="Find in transcript"
          />
          {needle && <button disabled={!hits.length}>{`Next of ${hits.length}`}</button>}
        </form>
        <button className="quiet" onClick={() => setSections(suggestSections(text))}>
          Suggest owners again
        </button>
      </div>
      <p className="muted">
        {`The split into owners is a suggestion, based on the phrase “Next Business Owner” (heard: ${markers}×). Correct it where needed.`}
      </p>
      {sections.map((s, i) => {
        const isOwner = s.kind === 'owner';
        const title = isOwner ? `${'Owner'} ${++owner}` : 'Not assigned';
        const caret = carets[i] ?? 0;
        const value = text.slice(s.start, s.end);
        return (
          <section key={i} className={isOwner ? 'owner' : 'owner none'} aria-label={title}>
            <header>
              <h2>
                <span className="node" aria-hidden>
                  {isOwner ? owner : '–'}
                </span>
                {title}
              </h2>
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.confirmed}
                  onChange={(e) => update(i, { confirmed: e.target.checked })}
                />
                <span>Boundary checked</span>
              </label>
            </header>
            {s.warnings.map((w) =>
              WARNINGS[w] ? (
                <p key={w} className="warn-text">
                  {WARNINGS[w]}
                </p>
              ) : null,
            )}
            <textarea
              ref={(el) => {
                boxes.current[i] = el;
              }}
              value={value}
              aria-label={`${title}: ${'transcript text, editable'}`}
              onChange={(e) => change(i, e.target.value)}
              onSelect={(e) => setCarets({ ...carets, [i]: e.currentTarget.selectionStart })}
              spellCheck={false}
              rows={3}
            />
            <footer>
              <button
                className="quiet"
                disabled={caret <= 0 || caret >= value.length}
                onClick={() => {
                  setSections(splitSection(sections, s.start + caret));
                  setCarets({});
                }}
              >
                Start a new owner at the cursor
              </button>
              {i > 0 && (
                <button className="quiet" onClick={() => setSections(mergeWithPrevious(sections, i))}>
                  Join with the one above
                </button>
              )}
              <button
                className="quiet"
                onClick={() =>
                  update(i, { kind: isOwner ? 'unassigned' : 'owner', confirmed: true, warnings: [] })
                }
              >
                {isOwner ? 'Not an owner' : 'This is an owner'}
              </button>
            </footer>
          </section>
        );
      })}
    </div>
  );
}
