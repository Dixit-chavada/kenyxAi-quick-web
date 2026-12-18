import { phoneLabel, type LeadDto, type LeadVoiceResult } from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CircleCheck,
  Keyboard,
  Mic,
  Pencil,
  RotateCcw,
  Square,
  TriangleAlert,
  UserPlus,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type InputHTMLAttributes,
  type KeyboardEvent as KeyEvent,
  type Ref,
} from 'react';
import { Dialog } from '../components/ui.tsx';
import { CountdownRing, useMicLevel, VoiceBars } from '../components/VoiceViz.tsx';
import { api, ApiError, errorText } from '../lib/api.ts';
import { clearDraft, useDraft } from '../lib/draft.ts';
import { caretAfter, formatMobile, isMobile, MOBILE_INVALID, mobileDigits } from '../lib/mobileMask.ts';
import { useVoiceNote, VOICE_MAX_SECONDS } from '../lib/voiceNote.ts';
import { recorder } from '../recorder/recorder.ts';

/**
 * Where the page used to remember the event typed last. The quick page no longer asks for an event, so
 * an old remembered one is cleared and never goes with a lead.
 */
export const EVENT_KEY = 'kenyx.lead-event';
export const VOICE_DOWN = 'Voice is not available right now, please type.';

const forgetEvent = () => {
  try {
    localStorage.removeItem(EVENT_KEY);
  } catch {
    // Private windows may refuse storage; nothing was remembered there.
  }
};

/** A saved lead as the quick page shows it */
type Shown = Pick<LeadDto, 'id' | 'name' | 'phone' | 'phoneAsHeard' | 'phoneCheck'>;
type Saved = { lead: Shown; duplicate: boolean };
type SaveBody = Parameters<typeof api.saveLead>[0];

/** Where the page sends what it records and saves: the signed-in API, or the Quick lead link */
interface Backend {
  voice: (audio: Blob, mimeType: string) => Promise<LeadVoiceResult>;
  save: (b: SaveBody) => Promise<Saved>;
  discard: (noteId: string) => Promise<unknown>;
}

const SIGNED_IN: Backend = {
  voice: (audio, mimeType) => api.leadVoice(audio, mimeType),
  save: (b) => api.saveLead(b),
  discard: (noteId) => api.discardLeadVoice(noteId),
};

/** Opened by the organization's Quick lead link, without signing in */
export interface QuickLeadLinkInfo {
  /** null: this device opened the link before (/leads/new); its cookie stands for the token */
  token: string | null;
  organization: string;
  /** Whether the server can hear voice notes */
  voice: boolean;
}

/** What was heard, for a person to check before saving */
interface Heard {
  noteId: string;
  name: string;
  phone: string;
  heard: string;
}

/**
 * Quick lead, voice first: when every recorder is busy, the owner (or the team member) says the name
 * and mobile number into the microphone. The page shows what it understood, large, and one tap saves
 * it; then it is ready for the next person. Typing is the fallback, and the only way when voice is
 * not available.
 *
 * × never leaves the page: it clears what is on it (asking first when something would be lost) and
 * shows the microphone again, ready for the next person. With `link` it is the page of the Quick lead
 * link: no sign-in, no way into the application.
 */
export function QuickLead({ link }: { link?: QuickLeadLinkInfo } = {}) {
  const queries = useQueryClient();
  const features = useQuery({
    queryKey: ['features'],
    queryFn: api.features,
    staleTime: 60_000,
    enabled: !link,
  });
  /** The field no person sees (Quick lead link only): whatever fills it is not a person */
  const trap = useRef('');
  const backend = useMemo<Backend>(
    () =>
      link
        ? {
            voice: (audio, mimeType) => api.quickLinkVoice(link.token, audio, mimeType),
            save: async (b) => {
              const r = await api.quickLinkSave(link.token, { ...b, website: trap.current || undefined });
              return { lead: { ...r, id: `${Date.now()}-${r.phoneAsHeard}` }, duplicate: false };
            },
            discard: (noteId) => api.quickLinkDiscard(link.token, noteId),
          }
        : SIGNED_IN,
    [link],
  );
  // Kept for this tab (src/lib/draft.ts): a reload (Chrome discarding the tab) shows the same form with
  // what was typed or heard. Text only: never the audio.
  const drafts = link ? 'ql-link' : 'ql';
  const [typing, setTyping] = useDraft(`${drafts}:typing`, false);
  const [voiceDown, setVoiceDown] = useState(false);
  /** The voice note kept when voice could not be read: it goes with the lead typed next */
  const [keptNote, setKeptNote] = useState<string | null>(null);
  const [result, setResult] = useDraft<Heard | null>(`${drafts}:heard`, null);
  const [nothing, setNothing] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; again: boolean; key: number } | null>(null);
  /** A voice note in which nothing clear was heard: no use to anyone, removed when leaving */
  const [stray, setStray] = useState<string | null>(null);
  /** Something typed in the form, not saved yet */
  const [typedSome, setTypedSome] = useState(false);
  /** A new one clears the forms */
  const [round, setRound] = useState(0);
  /** Asking whether to discard what is not saved */
  const [asking, setAsking] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const mic = useRef<HTMLButtonElement>(null);
  const rec = useSyncExternalStore(recorder.subscribe, recorder.getState);
  const micTaken = rec.status === 'RECORDING' || rec.status === 'REQUESTING_MICROPHONE_PERMISSION';
  const noSpeech = link ? !link.voice : features.data?.stt.configured === false;
  const voiceOff = voiceDown || noSpeech;
  /**
   * The microphone shown after × even though voice is not available: tapping it then shows the typed
   * form, with the reason. Without it, voice not available means the typed form.
   */
  const [atMic, setAtMic] = useState(false);
  const typed = typing || (voiceOff && !atMic);
  /** Voice stopped working: the typed form, whatever is on the screen */
  const down = () => {
    setVoiceDown(true);
    setAtMic(false);
  };

  useEffect(forgetEvent, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const voice = useVoiceNote(async (audio, mimeType) => {
    setNothing(null);
    try {
      const r = await backend.voice(audio, mimeType);
      if (!r.name && !r.phone && !r.number) {
        setStray(r.noteId);
        setNothing(r.heard || '');
        return;
      }
      setResult({
        noteId: r.noteId,
        name: r.name ?? '',
        phone: r.phone ? phoneLabel(r.phone) : r.number,
        heard: r.heard,
      });
    } catch (err) {
      const note = err instanceof ApiError ? err.details?.noteId : undefined;
      setKeptNote(typeof note === 'string' ? note : null);
      down();
    }
  }, down);

  /**
   * After saving: a short word that it worked — never the name or number, since the phone may be
   * passed around at an expo — and ready for the next person at once.
   */
  const saved = (r: Saved) => {
    setToast({ text: r.duplicate ? 'Already saved' : 'Lead saved', again: r.duplicate, key: Date.now() });
    clearDraft(`${drafts}:confirm`);
    setResult(null);
    setNothing(null);
    setKeptNote(null);
    if (!link) {
      void queries.invalidateQueries({ queryKey: ['leads-summary'] });
      void queries.invalidateQueries({ queryKey: ['leads'] });
    }
  };
  useEffect(() => {
    if (!typed && !result && voice.state === 'idle') mic.current?.focus();
  }, [typed, result, voice.state, toast]);

  const listening = voice.state === 'listening';
  /** The microphone and its waveform: the level meter writes the loudness into it */
  const stage = useRef<HTMLDivElement>(null);
  const quiet = useMicLevel(voice.stream, stage);

  /** Removes the voice notes not saved with a lead at once; one that fails goes with the daily sweep. */
  const discardNotes = (notes: (string | null | undefined)[]) =>
    Promise.allSettled(notes.filter((n): n is string => !!n).map((n) => backend.discard(n)));
  /** The page stays: everything on it is cleared, and the microphone is ready for the next person. */
  const clear = () => {
    voice.cancel();
    forgetForms();
    setResult(null);
    setKeptNote(null);
    setStray(null);
    setNothing(null);
    setTypedSome(false);
    setTyping(false);
    setAtMic(true);
    setRound((n) => n + 1);
  };
  /** The typed and heard forms start empty when drawn again */
  const forgetForms = () => {
    for (const k of ['typed', 'confirm']) clearDraft(`${drafts}:${k}`);
  };
  /** Something would be lost: a name or number typed, a recording heard or kept, or one in progress. */
  const unsaved = typedSome || !!result || !!keptNote || voice.state !== 'idle';
  /**
   * × shows on every screen but the microphone at rest ("Tap and say …"), where there is nothing to
   * close: listening, reading, what was heard, the typed form and anything unsaved keep it.
   */
  const closable = typed || unsaved;
  const close = () => {
    if (asking || discarding) return;
    if (unsaved) {
      setAsking(true);
      return;
    }
    void discardNotes([stray]);
    clear();
  };
  const discardAll = async () => {
    setDiscarding(true);
    voice.cancel();
    await discardNotes([result?.noteId, keptNote, stray]);
    setDiscarding(false);
    setAsking(false);
    clear();
  };
  // Esc: while listening it cancels the recording; otherwise it is the same as ×, unless something
  // else on the page takes it first (an open menu or dialog). Where × is not shown (the microphone
  // at rest) Esc does nothing either: it never does what no button on the screen does.
  const onEscape = useRef<() => void>(() => {});
  useEffect(() => {
    onEscape.current = listening ? voice.cancel : closable ? close : () => {};
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      try {
        if (document.querySelector(':popover-open')) return;
      } catch {
        // Browsers without popovers have none open.
      }
      onEscape.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** After a save, in the card: only that it worked, for about three seconds */
  const savedNote = toast && (
    <span key={toast.key} className={`ql-toast${toast.again ? ' again' : ''}`}>
      <CircleCheck size={18} aria-hidden /> {toast.text}
    </span>
  );

  return (
    <div className="quick-lead">
      <header className="ql-head">
        <div>
          {link && <p className="ql-org">{link.organization}</p>}
          <h1>Quick lead</h1>
          <p>All recorders busy? Save the owner’s name and number in seconds and call them back.</p>
        </div>
        {link && (
          <input
            className="ql-trap"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            defaultValue=""
            onChange={(e) => (trap.current = e.target.value)}
          />
        )}
      </header>

      <div className="ql-main">
        {closable && (
          <button
            type="button"
            className="ql-close"
            onClick={close}
            aria-label="Close quick lead"
            title="Close"
          >
            <X size={22} aria-hidden />
          </button>
        )}
        {typed ? (
          <TypedForm
            key={round}
            draft={`${drafts}:typed`}
            noteId={keptNote}
            notice={voiceDown || noSpeech ? VOICE_DOWN : null}
            save={backend.save}
            onSaved={saved}
            onTyped={setTypedSome}
            onVoice={
              voiceDown || noSpeech
                ? undefined
                : () => {
                    forgetForms();
                    setTypedSome(false);
                    setTyping(false);
                  }
            }
          />
        ) : result ? (
          <Confirm
            key={round}
            draft={`${drafts}:confirm`}
            heard={result}
            save={backend.save}
            onSaved={saved}
            onAgain={() => {
              forgetForms();
              setResult(null);
              void voice.start();
            }}
            onDiscard={() => {
              void discardNotes([result.noteId]);
              forgetForms();
              setResult(null);
            }}
          />
        ) : (
          <section className="ql-card ql-voice" aria-label="Say the name and number">
            <div
              ref={stage}
              className="ql-stage"
              data-state={micTaken ? 'busy' : voice.state}
              data-quiet={(listening && quiet) || undefined}
            >
              <div className="ql-mic-wrap">
                <span className="ql-ripple" aria-hidden />
                <span className="ql-ripple" aria-hidden />
                <span className="ql-ripple" aria-hidden />
                {listening && (
                  <CountdownRing left={VOICE_MAX_SECONDS - voice.seconds} total={VOICE_MAX_SECONDS} />
                )}
                <button
                  ref={mic}
                  type="button"
                  className={`ql-big-mic${listening ? ' on' : ''}`}
                  onClick={() => (voiceOff ? setAtMic(false) : listening ? voice.stop() : void voice.start())}
                  disabled={voice.state === 'reading' || micTaken}
                  aria-label={listening ? 'Stop' : 'Say the name and number'}
                >
                  {listening ? <Square aria-hidden /> : <Mic aria-hidden />}
                </button>
              </div>
              <VoiceBars state={micTaken ? 'idle' : voice.state} />
            </div>
            <div className="ql-voice-text" role="status">
              {micTaken ? (
                <strong>The microphone is recording a meeting.</strong>
              ) : listening ? (
                <>
                  <strong>
                    <span className="live-dot" aria-hidden /> Listening… tap to stop
                  </strong>
                  {quiet ? (
                    <span className="ql-quiet">Can’t hear you, speak closer</span>
                  ) : (
                    <span className="muted">{VOICE_MAX_SECONDS - voice.seconds} seconds left</span>
                  )}
                </>
              ) : voice.state === 'reading' ? (
                <strong className="ql-recognising">
                  Recognising
                  <span className="ql-dots" aria-hidden>
                    <i>.</i>
                    <i>.</i>
                    <i>.</i>
                  </span>
                </strong>
              ) : savedNote ? (
                <>
                  {savedNote}
                  <strong>Tap and say the next name and number</strong>
                </>
              ) : (
                <>
                  <strong>Tap and say the name and mobile number</strong>
                  <span className="ql-example">“Maru naam Ramesh Patel chhe, number 98765 43210”</span>
                  <span className="muted">Gujarati, Hindi or English</span>
                </>
              )}
            </div>
            {nothing !== null && (
              <p className="ql-voice-error" role="alert">
                Nothing clear was heard. Please try again, a little closer to the phone.
                {nothing && <span className="ql-heard">Heard: “{nothing}”</span>}
              </p>
            )}
            {/* One row in every state, so nothing moves when Cancel comes and goes */}
            <div className="ql-voice-actions">
              {listening && (
                <button
                  type="button"
                  className="ql-cancel-rec"
                  onClick={voice.cancel}
                  aria-label="Cancel recording"
                  title="Cancel recording: nothing is kept"
                >
                  <X size={16} aria-hidden /> Cancel
                </button>
              )}
              <button type="button" className="link ql-type" onClick={() => setTyping(true)}>
                <Keyboard size={16} aria-hidden /> Type instead
              </button>
            </div>
          </section>
        )}
        {/* The typed form: at the top of the card, between its corners (the microphone has it above) */}
        {typed && (
          <div className="ql-toast-slot" aria-live="polite">
            {savedNote}
          </div>
        )}
      </div>

      <Dialog
        title="Discard this lead?"
        open={asking}
        onClose={() => !discarding && setAsking(false)}
        className="ql-discard-dialog"
      >
        <p>The name, number and recording will not be saved.</p>
        <div className="actions">
          <button className="danger" disabled={discarding} onClick={() => void discardAll()}>
            {discarding ? 'Discarding…' : 'Discard'}
          </button>
          <button autoFocus disabled={discarding} onClick={() => setAsking(false)}>
            Keep editing
          </button>
        </div>
      </Dialog>
    </div>
  );
}

/** Saves one lead; a second press while it runs does nothing. */
function useSave(send: Backend['save'], onSaved: (r: Saved) => void) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (b: SaveBody) => {
    if (busy.current) return false;
    // Only a complete mobile number is saved: ten digits from 6 to 9
    if (!isMobile(mobileDigits(b.phone))) {
      setError(MOBILE_INVALID);
      return false;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      onSaved(await send(b));
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return { save, saving, error, setError };
}

/** Whether a typed or heard number is a complete mobile number, said under the field */
function NumberHint({ digits, id }: { digits: string; id: string }) {
  const ok = isMobile(digits);
  return (
    <small id={id} className={`ql-number${digits ? (ok ? ' ok' : ' check') : ''}`}>
      {!digits ? (
        'Spaces, +91 or 0 in front are fine.'
      ) : ok ? (
        <>
          <Check size={16} aria-hidden /> {phoneLabel(`+91${digits}`)}
        </>
      ) : (
        <>
          <TriangleAlert size={16} aria-hidden /> Not a 10-digit mobile number.
        </>
      )}
    </small>
  );
}

type MobileInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onPaste' | 'onKeyDown' | 'type' | 'inputMode' | 'autoComplete' | 'maxLength'
> & { digits: string; onDigits: (digits: string) => void; ref?: Ref<HTMLInputElement> };

/**
 * The mobile number, masked: "+91" in front (shown, not part of the value), digits only, shown as
 * "98765 43210", at most ten. Letters and symbols do nothing; a pasted or filled-in number loses its
 * spaces, dashes, brackets and +91, 91 or 0 in front. Backspace just after the space removes the
 * digit before it.
 */
function MobileInput({ digits, onDigits, className, ref, ...rest }: MobileInputProps) {
  /** Shows `next` with the caret after its first `count` digits, then keeps it */
  const put = (el: HTMLInputElement, next: string, count: number) => {
    el.value = formatMobile(next);
    const at = caretAfter(Math.min(count, next.length));
    el.setSelectionRange(at, at);
    if (next !== digits) onDigits(next);
  };
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const at = e.target.selectionStart ?? raw.length;
    put(e.target, mobileDigits(raw), mobileDigits(raw.slice(0, at)).length);
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const shown = el.value;
    const before = shown.slice(0, el.selectionStart ?? shown.length).replace(/\D/g, '');
    const after = shown.slice(el.selectionEnd ?? shown.length).replace(/\D/g, '');
    const pasted = mobileDigits(e.clipboardData.getData('text'));
    put(el, (before + pasted + after).slice(0, 10), before.length + pasted.length);
  };
  const key = (e: KeyEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const at = el.selectionStart;
    if (at === null || at !== el.selectionEnd) return;
    // Over the space: the digit on its other side goes
    if (e.key === 'Backspace' && el.value[at - 1] === ' ') {
      e.preventDefault();
      put(el, digits.slice(0, 4) + digits.slice(5), 4);
    } else if (e.key === 'Delete' && el.value[at] === ' ') {
      e.preventDefault();
      put(el, digits.slice(0, 5) + digits.slice(6), 5);
    }
  };
  return (
    <span className={`ql-tel-field${className ? ` ${className}` : ''}`}>
      <span className="ql-tel-prefix" aria-hidden>
        +91
      </span>
      <input
        {...rest}
        ref={ref}
        value={formatMobile(digits)}
        onChange={change}
        onPaste={paste}
        onKeyDown={key}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="98765 43210"
      />
    </span>
  );
}

/** What the voice note was heard as, large, with one tap to save and a way to fix a field. */
function Confirm({
  heard,
  save: send,
  onSaved,
  onAgain,
  onDiscard,
  draft,
}: {
  /** Where the corrections are kept for this tab */
  draft: string;
  heard: Heard;
  save: Backend['save'];
  onSaved: (r: Saved) => void;
  onAgain: () => void;
  /** Throws away what was heard and its recording, back to the microphone */
  onDiscard: () => void;
}) {
  // What was heard, in the mask: whatever does not fit is left out and the number marked to check
  const [fixed, setFixed] = useDraft(draft, () => ({ name: heard.name, phone: mobileDigits(heard.phone) }));
  const { name, phone } = fixed;
  const setName = (v: string) => setFixed((f) => ({ ...f, name: v }));
  const setPhone = (v: string) => setFixed((f) => ({ ...f, phone: v }));
  const [editName, setEditName] = useState(false);
  // A number not heard completely opens for typing at once.
  const [editPhone, setEditPhone] = useState(() => !isMobile(mobileDigits(heard.phone)));
  const { save, saving, error, setError } = useSave(send, onSaved);
  const saveButton = useRef<HTMLButtonElement>(null);
  const complete = isMobile(phone);
  useEffect(() => {
    if (!editName && !editPhone) saveButton.current?.focus();
  }, [editName, editPhone]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save({
      name,
      phone: formatMobile(phone),
      source: 'voice',
      noteId: heard.noteId,
    });
  };
  return (
    <form className="ql-card ql-confirm" onSubmit={submit} aria-label="Check and save" noValidate>
      <p className="ql-eyebrow">
        <span className="ql-heard-check" aria-hidden>
          <Check size={14} />
        </span>{' '}
        Heard — check and save
      </p>
      <div className="ql-heard-field">
        <span className="ql-label">Name</span>
        {editName ? (
          <input
            className="ql-edit"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            aria-label="Name"
            autoFocus
            autoComplete="off"
          />
        ) : (
          <>
            <strong className={`ql-big${name ? '' : ' empty'}`}>{name || 'Name not heard'}</strong>
            <button
              type="button"
              className="link ql-fix"
              onClick={() => setEditName(true)}
              aria-label="Edit name"
            >
              <Pencil size={14} aria-hidden /> Edit
            </button>
          </>
        )}
      </div>
      <div className="ql-heard-field">
        <span className="ql-label">Mobile number</span>
        {editPhone ? (
          <MobileInput
            className="ql-edit"
            digits={phone}
            onDigits={(d) => {
              setPhone(d);
              setError(null);
            }}
            aria-label="Mobile number"
            aria-describedby="ql-heard-number"
            aria-invalid={(!!phone && !complete) || undefined}
            autoFocus
          />
        ) : (
          <>
            <strong className={`ql-big ql-tel${complete ? '' : ' check'}`}>
              {complete ? phoneLabel(`+91${phone}`) : formatMobile(phone) || 'Number not heard'}
            </strong>
            <button
              type="button"
              className="link ql-fix"
              onClick={() => setEditPhone(true)}
              aria-label="Edit mobile number"
            >
              <Pencil size={14} aria-hidden /> Edit
            </button>
          </>
        )}
        {(editPhone || !complete) && <NumberHint digits={phone} id="ql-heard-number" />}
      </div>
      {heard.heard && <p className="ql-heard">Heard: “{heard.heard}”</p>}
      {error && (
        <p className="ql-error" role="alert">
          {error}
        </p>
      )}
      <div className="ql-actions">
        <button ref={saveButton} type="submit" className="primary big ql-save" disabled={saving}>
          <UserPlus size={20} aria-hidden /> {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="big ql-again" onClick={onAgain} disabled={saving}>
          <RotateCcw size={18} aria-hidden /> Record again
        </button>
        <button type="button" className="link ql-discard" onClick={onDiscard} disabled={saving}>
          Discard
        </button>
      </div>
    </form>
  );
}

/** The quiet fallback: Name and Mobile typed. After saving, the cursor is back in Name. */
function TypedForm({
  draft,
  noteId,
  notice,
  save: send,
  onSaved,
  onTyped,
  onVoice,
}: {
  /** Where what is typed is kept for this tab until it is saved */
  draft: string;
  /** A voice note that could not be read: saved with the first lead typed here */
  noteId: string | null;
  notice: string | null;
  save: Backend['save'];
  onSaved: (r: Saved) => void;
  /** Whether anything is typed that is not saved yet */
  onTyped: (some: boolean) => void;
  onVoice?: () => void;
}) {
  const [typedIn, setTypedIn] = useDraft(draft, { name: '', phone: '' });
  const { name, phone } = typedIn;
  const setName = (v: string) => setTypedIn((t) => ({ ...t, name: v }));
  const setPhone = (v: string) => setTypedIn((t) => ({ ...t, phone: v }));
  const some = !!(name.trim() || phone.trim());
  useEffect(() => onTyped(some), [some, onTyped]);
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const { save, saving, error, setError } = useSave(send, onSaved);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save({
      name,
      phone: formatMobile(phone),
      source: 'typed',
      noteId,
    });
    if (ok) {
      setName('');
      setPhone('');
    }
    // Not a complete number: back to it; otherwise ready for the next person
    (ok || isMobile(phone) ? nameInput : phoneInput).current?.focus();
  };
  return (
    <form
      className="ql-card ql-typed"
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label="Type the name and number"
    >
      {notice && (
        <p className="ql-voice-error" role="alert">
          {notice}
        </p>
      )}
      <label className="ql-field">
        <span>Name</span>
        <input
          ref={nameInput}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="Owner’s name"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          autoFocus
        />
      </label>
      <label className="ql-field">
        <span>Mobile number</span>
        <MobileInput
          ref={phoneInput}
          digits={phone}
          onDigits={(d) => {
            setPhone(d);
            setError(null);
          }}
          enterKeyHint="done"
          aria-describedby="ql-number"
          aria-invalid={(!!phone && !isMobile(phone)) || undefined}
        />
      </label>
      <NumberHint digits={phone} id="ql-number" />
      {error && (
        <p className="ql-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary big ql-save" disabled={saving}>
        <UserPlus size={20} aria-hidden /> {saving ? 'Saving…' : 'Save lead'}
      </button>
      {onVoice && (
        <button type="button" className="link ql-type" onClick={onVoice}>
          <Mic size={16} aria-hidden /> Use voice instead
        </button>
      )}
    </form>
  );
}
