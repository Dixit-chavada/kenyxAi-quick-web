import {
  LEAD_LIMITS,
  phoneLabel,
  type LeadDiscardReason,
  type LeadDto,
  type LeadVoiceResult,
} from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Keyboard,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Square,
  TriangleAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { MobileInput } from '../components/MobileInput.tsx';
import { inSavedLeads, SavedLeads } from '../components/SavedLeads.tsx';
import { Dialog } from '../components/ui.tsx';
import { useMicLevel, VoiceBars } from '../components/VoiceViz.tsx';
import { useT, type Dictionary } from '../i18n/index.ts';
import { api, plainText } from '../lib/api.ts';
import { DEVICE_LEADS, deviceKeys } from '../lib/deviceLeads.ts';
import { clearDraft, readDraft, useDraft, writeDraft } from '../lib/draft.ts';
import { formatMobile, heardDigits, isMobile, mobileDigits } from '../lib/mobileMask.ts';
import { allowSteps, watchMicrophone } from '../lib/micPermission.ts';
import { SaveQueue } from '../lib/saveQueue.ts';
import { CLEAR_S, DOUBT_S, doubtful, VoiceLead, type Card, type Heard } from '../lib/voiceLead.ts';
import type { MicProblem } from '../lib/voiceNote.ts';
import { recorder } from '../recorder/recorder.ts';

/**
 * Where the page used to remember the event typed last. The quick page no longer asks for an event, so
 * an old remembered one is cleared and never goes with a lead.
 */
export const EVENT_KEY = 'kenyx.lead-event';

const forgetEvent = () => {
  try {
    localStorage.removeItem(EVENT_KEY);
  } catch {
    // Private windows may refuse storage; nothing was remembered there.
  }
};

/** How long the confirmation after a save stays */
const SAVED_MS = 4000;

/** A saved lead as the quick page shows it */
type Shown = Pick<LeadDto, 'name' | 'phone' | 'phoneAsHeard' | 'phoneCheck'>;
type Saved = { lead: Shown; duplicate: boolean };
type SaveBody = Parameters<typeof api.saveLead>[0];

/** Where the page sends what it records and saves: the signed-in API, or the Quick lead link */
interface Backend {
  /** Voice notes a minute from this page; the server takes 60 from one address, for several phones */
  perMinute: number;
  voice: (audio: Blob, mimeType: string) => Promise<LeadVoiceResult>;
  save: (b: SaveBody) => Promise<Saved>;
  discard: (noteId: string, why: LeadDiscardReason) => Promise<unknown>;
}

const SIGNED_IN: Backend = {
  perMinute: 24,
  voice: (audio, mimeType) => api.leadVoice(audio, mimeType),
  save: (b) => api.saveLead(b),
  discard: (noteId, why) => api.discardLeadVoice(noteId, why),
};

/** Opened by the organization's Quick lead link, without signing in */
export interface QuickLeadLinkInfo {
  /** null: this device opened the link before (/leads/new); its cookie stands for the token */
  token: string | null;
  organization: string;
  /** Whether the server can hear voice notes */
  voice: boolean;
}

/**
 * Quick lead, voice first: when every recorder is busy, the owner (or the team member) says the name
 * and mobile number near the phone. One tap starts listening; the page notices by itself when somebody
 * close speaks and when they are done (src/lib/voiceLead.ts), shows what it understood, large, counts down
 * and saves it, and goes on listening for the next person until somebody ends it. Edit stops the
 * countdown. It never turns into the typed form by itself while the browser can listen: when voice fails, it
 * says so, goes on listening and tries again. Typing is a choice ("Type instead"), and saved by hand.
 *
 * × never leaves the page: it clears what is on it (asking first when something would be lost) and
 * shows the microphone again, ready for the next person. With `link` it is the page of the Quick lead
 * link: no sign-in, no way into the application.
 */
export function QuickLead({ link }: { link?: QuickLeadLinkInfo } = {}) {
  const t = useT();
  const queries = useQueryClient();
  const features = useQuery({
    queryKey: ['features'],
    queryFn: api.features,
    staleTime: 60_000,
    enabled: !link,
    // Speech is being set up: noticed without loading the page again
    refetchInterval: (q) => (q.state.data?.stt.configured === false ? 30_000 : false),
  });
  /** The field no person sees (Quick lead link only): whatever fills it is not a person */
  const trap = useRef('');
  const backend = useMemo<Backend>(
    () =>
      link
        ? {
            perMinute: 12,
            voice: (audio, mimeType) => api.quickLinkVoice(link.token, audio, mimeType),
            save: async (b) => {
              const r = await api.quickLinkSave(link.token, { ...b, website: trap.current || undefined });
              // Only this device has the key to it, to show, change and delete it later
              deviceKeys.add(r.key);
              return { lead: r, duplicate: false };
            },
            discard: (noteId, why) => api.quickLinkDiscard(link.token, noteId, why),
          }
        : SIGNED_IN,
    [link],
  );
  // Kept for this tab (src/lib/draft.ts): a reload (Chrome discarding the tab) shows the same form with
  // what was typed or heard. Text only: never the audio.
  const drafts = link ? 'ql-link' : 'ql';
  const [typing, setTyping] = useDraft(`${drafts}:typing`, false);
  /** This browser cannot listen at all */
  const [unsupported, setUnsupported] = useState(false);
  const [toast, setToast] = useState<{ again: boolean; check: boolean; key: number } | null>(null);
  /** Something typed in the form, not saved yet */
  const [typedSome, setTypedSome] = useState(false);
  /** A new one clears the forms */
  const [round, setRound] = useState(0);
  /** Asking whether to discard what is not saved */
  const [asking, setAsking] = useState(false);
  const mic = useRef<HTMLButtonElement>(null);
  const rec = useSyncExternalStore(recorder.subscribe, recorder.getState);
  const micTaken = rec.status === 'RECORDING' || rec.status === 'REQUESTING_MICROPHONE_PERMISSION';
  const noSpeech = link ? !link.voice : features.data?.stt.configured === false;
  /**
   * The microphone shown after × even though this browser cannot use it: tapping it then shows the typed
   * form again, with the reason.
   */
  const [atMic, setAtMic] = useState(false);
  const typed = typing || (unsupported && !atMic);
  const [lead] = useState(() => new VoiceLead());
  const voice = useSyncExternalStore(lead.subscribe, lead.getView);
  const { card, problem } = voice;
  // Allowed in the browser's settings meanwhile: the message goes, and the next tap listens
  useEffect(() => {
    if (problem) return watchMicrophone(() => lead.solved());
  }, [problem, lead]);

  useEffect(forgetEvent, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), SAVED_MS);
    return () => window.clearTimeout(t);
  }, [toast]);

  const [queue] = useState(() => new SaveQueue<Saved>(`${drafts}:saving`));
  const unsent = useSyncExternalStore(queue.subscribe, queue.getView);
  /** What is on the card, and the changes made to it: gone as soon as it is saved or thrown away */
  const forgetCard = () => {
    for (const k of ['heard', 'confirm']) clearDraft(`${drafts}:${k}`);
  };
  useEffect(() => {
    queue.send = ({ noteId, name, phone, check, note }) =>
      backend.save({
        name,
        phone,
        source: 'voice',
        noteId,
        ...(note && { note }),
        ...(check && { check }),
      });
    queue.saved = (r, { check }) => confirmed(r, check);
    lead.actions = {
      recognise: backend.voice,
      discard: backend.discard,
      perMinute: backend.perMinute,
      save: ({ noteId, name, phone, note }, check, waits) => {
        forgetCard();
        const digits = heardDigits(phone);
        const number = isMobile(digits) ? formatMobile(digits) : phone;
        queue.add({ noteId, name, phone: number, check, note }, waits);
      },
      settle: (noteId, check) => queue.settle(noteId, check),
      withdraw: (noteId) => queue.withdraw(noteId),
      unsupported: () => {
        setUnsupported(true);
        setAtMic(false);
      },
    };
  });
  // A reload (Chrome discarding the tab) shows what was on the card again, and goes on saving the rest.
  // Leaving the page lets the microphone go; what is shown is saved, unless somebody is changing it.
  useEffect(() => {
    queue.start();
    const kept = readDraft<Heard>(`${drafts}:heard`);
    if (kept) lead.restore(kept, readDraft(`${drafts}:confirm`) !== undefined);
    return () => {
      lead.leave();
      queue.stop();
    };
  }, [lead, queue, drafts]);
  const shown = card?.heard;
  useEffect(() => {
    if (shown) writeDraft(`${drafts}:heard`, shown);
    else clearDraft(`${drafts}:heard`);
  }, [shown, drafts]);
  // Closing the tab would lose what could not be saved yet
  useEffect(() => {
    if (!unsent.waiting) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsent.waiting]);
  // The next person speaks: the confirmation of the one before goes
  const { speaking } = voice;
  useEffect(() => {
    if (speaking) setToast(null);
  }, [speaking]);

  /**
   * After saving: a small confirmation that it worked, without the name or number (those are in the list
   * of saved leads, which can be hidden), and ready for the next person at once.
   */
  const confirmed = (r: Saved, check = false) => {
    setToast({ again: r.duplicate, check, key: Date.now() });
    if (link) return void queries.invalidateQueries({ queryKey: DEVICE_LEADS });
    void queries.invalidateQueries({ queryKey: ['leads-summary'] });
    void queries.invalidateQueries({ queryKey: ['leads'] });
  };
  useEffect(() => {
    // Never out of a saved lead somebody is changing
    if (!typed && !shown && voice.state !== 'reading' && !inSavedLeads()) mic.current?.focus();
  }, [typed, shown, voice.state, toast]);

  const listening = voice.state === 'listening';
  /** The microphone and its waveform: the level meter writes the loudness into it */
  const stage = useRef<HTMLDivElement>(null);
  useMicLevel(card ? null : voice.stream, stage);

  /** The page stays: everything on it is cleared, and the microphone is ready for the next person. */
  const clear = () => {
    lead.cancel();
    forgetForms();
    setToast(null);
    setTypedSome(false);
    setTyping(false);
    setAtMic(true);
    setRound((n) => n + 1);
  };
  /** The typed and heard forms start empty when drawn again */
  const forgetForms = () => {
    for (const k of ['typed', 'confirm', 'heard']) clearDraft(`${drafts}:${k}`);
  };
  /** Something would be lost: a name, number or note typed, a recording heard or kept, or words being said. */
  const unsaved = typedSome || !!card || !!voice.kept || voice.capturing || voice.recognising;
  /**
   * × shows on every screen but the microphone at rest ("Tap the mic …"), where there is nothing to
   * close: listening, reading, what was heard, the typed form and anything unsaved keep it.
   */
  const closable = typed || unsaved || voice.state !== 'idle' || voice.interrupted || !!problem;
  const close = () => {
    if (asking) return;
    if (unsaved) {
      // Nothing new appears behind the question
      lead.hold();
      setAsking(true);
      return;
    }
    clear();
  };
  const discardAll = () => {
    setAsking(false);
    clear();
  };
  // Esc: while listening it cancels the recording; otherwise it is the same as ×, unless something
  // else on the page takes it first (an open menu or dialog). Where × is not shown (the microphone
  // at rest) Esc does nothing either: it never does what no button on the screen does.
  const onEscape = useRef<() => void>(() => {});
  useEffect(() => {
    onEscape.current = listening && !typed && !card ? () => lead.cancel() : closable ? close : () => {};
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

  /**
   * After a save, in the card: only that it worked, for about four seconds. Read out once, by the
   * region below that is always on the page; this one is for the eyes.
   */
  const said = toast?.again
    ? { title: t.lead.again, text: t.lead.againMore }
    : { title: t.lead.saved, text: toast?.check ? t.lead.savedCheck : t.lead.savedMore };
  const savedNote = toast && (
    <div key={toast.key} className={`ql-saved${toast.again ? ' again' : ''}`} aria-hidden>
      <span className="ql-saved-check">
        <Check size={16} strokeWidth={3} />
      </span>
      <span className="ql-saved-text">
        <strong>{said.title}</strong>
        <small>{said.text}</small>
      </span>
    </div>
  );

  /** Typing: nobody is listened to behind the form */
  const type = () => {
    lead.cancel();
    setTyping(true);
  };
  const keepOn = () => {
    setAsking(false);
    if (!typed) lead.resume();
  };

  /** Shown until the microphone is open, also while the browser asks again */
  const help = !micTaken && !voice.ready ? problem : null;

  return (
    <div className="quick-lead">
      <header className="ql-head">
        <div>
          {link && <p className="ql-org">{link.organization}</p>}
          <h1>{t.lead.title}</h1>
          <p>{t.lead.intro}</p>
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
        <div className="ql-said" aria-live="polite">
          {toast && <span key={toast.key}>{`${said.title}. ${said.text}`}</span>}
          {/* Once for each lead, not every second */}
          {shown && card.seconds !== null && (
            <span key={shown.noteId}>
              {t.lead.heardAloud(shown.name || null, shown.phone, doubtful(shown) ? DOUBT_S : CLEAR_S)}
            </span>
          )}
        </div>
        {closable && (
          <button
            type="button"
            className="ql-close"
            onClick={close}
            aria-label={t.lead.closeLabel}
            title={t.common.close}
          >
            <X size={22} aria-hidden />
          </button>
        )}
        {card ? (
          <Confirm
            key={card.heard.noteId}
            draft={`${drafts}:confirm`}
            card={card}
            listening={listening && voice.ready}
            onEdit={() => lead.edit()}
            onSave={(as) => lead.save(as)}
            onAgain={() => {
              forgetCard();
              lead.discard();
              void lead.start();
            }}
            onDiscard={() => {
              forgetCard();
              lead.discard();
            }}
          />
        ) : typed ? (
          <TypedForm
            key={round}
            draft={`${drafts}:typed`}
            unsupported={unsupported}
            save={backend.save}
            onSaved={confirmed}
            onTyped={setTypedSome}
            onVoice={
              unsupported
                ? undefined
                : () => {
                    forgetForms();
                    setTypedSome(false);
                    setTyping(false);
                  }
            }
          />
        ) : (
          <section className="ql-card ql-voice" aria-label={t.lead.say}>
            <div
              ref={stage}
              className="ql-stage"
              data-state={micTaken ? 'busy' : voice.state}
              data-quiet={(listening && !voice.speaking) || undefined}
            >
              <div className="ql-mic-wrap">
                <span className="ql-ripple" aria-hidden />
                <span className="ql-ripple" aria-hidden />
                <span className="ql-ripple" aria-hidden />
                <button
                  ref={mic}
                  type="button"
                  className={`ql-big-mic${listening ? ' on' : ''}`}
                  onClick={() => {
                    // The next person is here: the confirmation of the one before goes
                    setToast(null);
                    if (unsupported) setAtMic(false);
                    else if (listening) lead.finish();
                    else void lead.start();
                  }}
                  disabled={voice.state === 'reading' || micTaken}
                  aria-label={listening ? t.lead.stop : t.lead.say}
                >
                  {listening ? <Square aria-hidden /> : <Mic aria-hidden />}
                </button>
              </div>
              <VoiceBars state={micTaken ? 'idle' : voice.state} />
            </div>
            {help ? (
              <MicHelp key={help.times} why={help.why} onAgain={() => void lead.start()} onType={type} />
            ) : (
              <div className="ql-voice-text" role="status">
                {micTaken ? (
                  <strong>{t.lead.busyRecorder}</strong>
                ) : listening ? (
                  <>
                    {savedNote}
                    {voice.ready ? (
                      <strong>
                        <span className="live-dot" aria-hidden /> {t.lead.listening}
                      </strong>
                    ) : (
                      <strong>{t.lead.starting}</strong>
                    )}
                    {voice.kept && (
                      <span className="ql-kept">
                        <Check size={16} aria-hidden />{' '}
                        {[voice.kept.name, voice.kept.phone].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {!voice.ready ? null : voice.waiting ? (
                      <span className="ql-quiet">{t.lead.manyNotes}</span>
                    ) : voice.failing ? (
                      <span className="ql-quiet">{t.lead.failing}</span>
                    ) : voice.offline ? (
                      <span className="ql-quiet">{t.lead.offline}</span>
                    ) : voice.hint === 'dead' ? (
                      <span className="ql-quiet">{t.lead.dead}</span>
                    ) : voice.hint === 'closer' ? (
                      <span className="ql-quiet">{t.lead.closer}</span>
                    ) : voice.speaking ? (
                      <span className="ql-hearing">{t.lead.hearing}</span>
                    ) : voice.recognising ? (
                      <span className="ql-hearing">{t.lead.recognising}…</span>
                    ) : (
                      <span className="muted">
                        {!voice.kept
                          ? t.lead.sayBoth
                          : voice.kept.phone && !isMobile(heardDigits(voice.kept.phone))
                            ? t.lead.sayRest
                            : voice.kept.name
                              ? t.lead.sayNumber
                              : t.lead.sayName}
                      </span>
                    )}
                  </>
                ) : voice.state === 'reading' ? (
                  <>
                    <strong className="ql-recognising">
                      {t.lead.recognising}
                      <span className="ql-dots" aria-hidden>
                        <i>.</i>
                        <i>.</i>
                        <i>.</i>
                      </span>
                    </strong>
                    {(voice.failing || voice.offline) && (
                      <span className="ql-quiet">{voice.failing ? t.lead.failing : t.lead.offline}</span>
                    )}
                  </>
                ) : voice.interrupted ? (
                  <>
                    <strong>{t.lead.tapOn}</strong>
                    <span className="muted">{t.lead.tapOnMore}</span>
                  </>
                ) : savedNote ? (
                  <>
                    {savedNote}
                    <strong>{t.lead.tapNext}</strong>
                  </>
                ) : (
                  <>
                    <strong>{t.lead.tapSay}</strong>
                    <span className="ql-example">{t.lead.example}</span>
                    {noSpeech ? (
                      <span className="ql-quiet">{t.lead.voiceDown}</span>
                    ) : (
                      <span className="muted">{t.lead.languages}</span>
                    )}
                  </>
                )}
              </div>
            )}
            {!help &&
              voice.notice &&
              (voice.notice.heard === undefined ? (
                <p className="ql-voice-error" role="alert">
                  {t.lead.notices[voice.notice.kind]}
                </p>
              ) : (
                // Only so that people see why nothing came of it; nobody is asked for anything
                <p className="ql-no-use">
                  {t.lead.notices[voice.notice.kind]}
                  {voice.notice.heard && <span className="ql-heard">{t.lead.heard(voice.notice.heard)}</span>}
                </p>
              ))}
            {/* One row in every state, so nothing moves when Cancel comes and goes */}
            {!help && (
              <>
                <div className="ql-voice-actions">
                  {listening && (
                    <button
                      type="button"
                      className="ql-cancel-rec"
                      onClick={() => lead.cancel()}
                      aria-label={t.lead.cancelRec}
                      title={t.lead.cancelHint}
                    >
                      <X size={16} aria-hidden /> {t.common.cancel}
                    </button>
                  )}
                  <button type="button" className="link ql-type" onClick={type}>
                    <Keyboard size={16} aria-hidden /> {t.lead.typeInstead}
                  </button>
                </div>
                <p className="ql-auto">
                  <Check size={16} aria-hidden /> {t.lead.auto}
                </p>
              </>
            )}
          </section>
        )}
        {unsent.trouble && (
          <p className="ql-voice-error ql-unsent" role="status">
            {t.lead.unsent[unsent.trouble](unsent.waiting)}
          </p>
        )}
        {/* The typed form: at the top of the card, between its corners (the microphone has it above) */}
        {(typed || card) && savedNote && <div className="ql-saved-slot">{savedNote}</div>}
      </div>

      <SavedLeads link={link} />

      <Dialog title={t.lead.discardAsk} open={asking} onClose={keepOn} className="ql-discard-dialog">
        <p>{t.lead.discardMore}</p>
        <div className="actions">
          <button className="danger" onClick={discardAll}>
            {t.common.discard}
          </button>
          <button autoFocus onClick={keepOn}>
            {t.lead.keepEditing}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

/** In place of "Tap the mic …": why the microphone does not open, and what to do about it */
function MicHelp({ why, onAgain, onType }: { why: MicProblem; onAgain: () => void; onType: () => void }) {
  const t = useT();
  const { title, text } = t.mic.problems[why];
  return (
    <div className="ql-mic-help">
      <div role="alert">
        <strong>
          <MicOff size={20} aria-hidden /> {title}
        </strong>
        {text && <p>{text}</p>}
        {why === 'blocked' && (
          <ol>
            {allowSteps(t).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
      </div>
      <div className="ql-mic-help-actions">
        <button type="button" className="primary" onClick={onAgain}>
          <RotateCcw size={18} aria-hidden /> {t.common.tryAgain}
        </button>
        <button type="button" onClick={onType}>
          <Keyboard size={18} aria-hidden /> {t.lead.typeInstead}
        </button>
      </div>
    </div>
  );
}

interface Wrong {
  text: (t: Dictionary) => string;
}

/** Saves one lead; a second press while it runs does nothing. */
function useSave(send: Backend['save'], onSaved: (r: Saved) => void) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  /** Its words are chosen when drawn: in the language of that moment */
  const [error, setError] = useState<Wrong | null>(null);
  const save = async (b: SaveBody) => {
    if (busy.current) return false;
    // Only a complete mobile number is saved: ten digits from 6 to 9
    if (!isMobile(mobileDigits(b.phone))) {
      setError({ text: (t) => t.lead.numberInvalid });
      return false;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      onSaved(await send(b));
      return true;
    } catch (err) {
      setError({ text: (t) => plainText(err, t.lead.notSaved, t) });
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
  const t = useT();
  const ok = isMobile(digits);
  return (
    <small id={id} className={`ql-number${digits ? (ok ? ' ok' : ' check') : ''}`}>
      {!digits ? (
        t.lead.numberHint
      ) : ok ? (
        <>
          <Check size={16} aria-hidden /> {phoneLabel(`+91${digits}`)}
        </>
      ) : (
        <>
          <TriangleAlert size={16} aria-hidden /> {t.lead.numberBad}
        </>
      )}
    </small>
  );
}

/** What to remember about the lead: written, never heard. Enter begins a new line and saves nothing. */
function NoteField({
  value,
  onChange,
  onFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onFocus?: () => void;
}) {
  const t = useT();
  return (
    <label className="ql-field">
      <span>{t.lead.note}</span>
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        maxLength={LEAD_LIMITS.note}
        placeholder={t.lead.notePlaceholder}
        autoComplete="off"
        enterKeyHint="enter"
      />
    </label>
  );
}

/**
 * What the voice note was heard as, large. It is saved by itself when the countdown ends; Edit stops
 * that, and so does writing a note, and then Save saves it.
 */
function Confirm({
  card: { heard, seconds },
  listening,
  onEdit,
  onSave,
  onAgain,
  onDiscard,
  draft,
}: {
  /** Where the corrections are kept for this tab */
  draft: string;
  card: Card;
  /** The next person can speak already */
  listening: boolean;
  onEdit: () => void;
  onSave: (as?: { name: string; phone: string; note?: string; check: boolean }) => void;
  onAgain: () => void;
  /** Throws away what was heard and its recording, back to the microphone */
  onDiscard: () => void;
}) {
  const t = useT();
  const byHand = seconds === null;
  // What was heard, in the mask: whatever does not fit is left out and the number marked to check
  const asHeard = { name: heard.name, phone: heardDigits(heard.phone), note: '' };
  const [fixed, setFixed, forget] = useDraft(draft, asHeard);
  const { name, phone, note } = byHand ? fixed : asHeard;
  const setName = (v: string) => setFixed((f) => ({ ...f, name: v }));
  const setPhone = (v: string) => setFixed((f) => ({ ...f, phone: v }));
  const [editName, setEditName] = useState(false);
  // Stopped without a complete number (or brought back while it was being typed): open for typing
  const [editPhone, setEditPhone] = useState(byHand && !isMobile(phone));
  const [invalid, setInvalid] = useState(false);
  const [tooMany, setTooMany] = useState(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const complete = isMobile(phone);
  useEffect(() => {
    if (!editName && !editPhone && !inSavedLeads()) saveButton.current?.focus();
  }, [editName, editPhone]);
  const edit = (open?: (v: boolean) => void) => {
    if (!byHand) setFixed(asHeard);
    open?.(true);
    onEdit();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!byHand) return onSave();
    setTooMany(false);
    if (editPhone && !complete) return setInvalid(true);
    forget();
    onSave({
      name,
      phone: complete ? formatMobile(phone) : heard.phone,
      ...(note.trim() && { note: note.trim() }),
      // Looked at by somebody; only what they did not touch may still need a check
      check: !name.trim() || !complete || (!editPhone && !!heard.doubt?.includes('number')),
    });
  };
  const total = doubtful(heard) ? DOUBT_S : CLEAR_S;
  return (
    <form className="ql-card ql-confirm" onSubmit={submit} aria-label={t.lead.check} noValidate>
      <p className="ql-eyebrow">
        <span className="ql-heard-check" aria-hidden>
          <Check size={14} />
        </span>{' '}
        {byHand ? t.lead.check : t.lead.heardTitle}
      </p>
      <div className="ql-heard-field">
        <span className="ql-label">{t.lead.name}</span>
        {editName ? (
          <input
            className="ql-edit"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            aria-label={t.lead.name}
            autoFocus
            autoComplete="off"
          />
        ) : (
          <>
            <strong className={`ql-big${name ? '' : ' empty'}`}>{name || t.lead.noNameHeard}</strong>
            <button
              type="button"
              className="link ql-fix"
              onClick={() => edit(setEditName)}
              aria-label={t.lead.editName}
            >
              <Pencil size={14} aria-hidden /> {t.lead.edit}
            </button>
          </>
        )}
      </div>
      <div className="ql-heard-field">
        <span className="ql-label">{t.lead.number}</span>
        {editPhone ? (
          <MobileInput
            className="ql-edit"
            digits={phone}
            onDigits={(d) => {
              setPhone(d);
              setInvalid(false);
              setTooMany(false);
            }}
            onTooMany={() => setTooMany(true)}
            aria-label={t.lead.number}
            aria-describedby="ql-heard-number"
            aria-invalid={(!!phone && !complete) || undefined}
            autoFocus
          />
        ) : (
          <>
            <strong className={`ql-big ql-tel${complete ? '' : ' check'}`}>
              {complete ? phoneLabel(`+91${phone}`) : heard.phone || t.lead.noNumberHeard}
            </strong>
            <button
              type="button"
              className="link ql-fix"
              onClick={() => edit(setEditPhone)}
              aria-label={t.lead.editNumber}
            >
              <Pencil size={14} aria-hidden /> {t.lead.edit}
            </button>
          </>
        )}
        {(editPhone || !complete) && <NumberHint digits={phone || heard.phone} id="ql-heard-number" />}
      </div>
      {heard.heard && <p className="ql-heard">{t.lead.heard(heard.heard)}</p>}
      {!!heard.phone && !isMobile(asHeard.phone) && (
        <p className="ql-voice-error ql-doubt">{t.lead.notMobile(heard.phone)}</p>
      )}
      {heard.doubt?.map((d) => (
        <p key={d} className="ql-voice-error ql-doubt">
          {t.lead.doubts[d]}
        </p>
      ))}
      <NoteField
        value={note}
        onFocus={() => edit()}
        onChange={(v) => {
          edit();
          setFixed((f) => ({ ...f, note: v }));
        }}
      />
      {(invalid || tooMany) && (
        <p className="ql-error" role="alert">
          {tooMany ? t.common.tenDigits : t.lead.numberInvalid}
        </p>
      )}
      {!byHand && (
        // Read out once when the card comes (above), not every second
        <div className="ql-countdown" aria-hidden>
          <strong>{t.lead.savingIn(seconds)}</strong>
          <span className="ql-countdown-bar">
            <i style={{ transform: `scaleX(${seconds / total})` }} />
          </span>
          <small>
            {doubtful(heard) && `${t.lead.forCheck} `}
            {listening ? t.lead.nextCan : t.lead.nothingToPress}
          </small>
        </div>
      )}
      <div className="ql-actions">
        <button ref={saveButton} type="submit" className="primary big ql-save">
          <UserPlus size={20} aria-hidden /> {t.lead.save}
        </button>
        <button type="button" className="big ql-again" onClick={onAgain}>
          <RotateCcw size={18} aria-hidden /> {t.lead.recordAgain}
        </button>
        <button type="button" className="link ql-discard" onClick={onDiscard}>
          {t.common.discard}
        </button>
      </div>
    </form>
  );
}

/** The quiet fallback: Name and Mobile typed, and a note when there is one. After saving, the cursor is back in Name. */
function TypedForm({
  draft,
  unsupported,
  save: send,
  onSaved,
  onTyped,
  onVoice,
}: {
  /** Where what is typed is kept for this tab until it is saved */
  draft: string;
  /** The only way here: this browser cannot use the microphone */
  unsupported: boolean;
  save: Backend['save'];
  onSaved: (r: Saved) => void;
  /** Whether anything is typed that is not saved yet */
  onTyped: (some: boolean) => void;
  onVoice?: () => void;
}) {
  const t = useT();
  const [typedIn, setTypedIn] = useDraft(draft, { name: '', phone: '', note: '' });
  const { name, phone, note } = typedIn;
  const setName = (v: string) => setTypedIn((t) => ({ ...t, name: v }));
  const setPhone = (v: string) => setTypedIn((t) => ({ ...t, phone: v }));
  const setNote = (v: string) => setTypedIn((t) => ({ ...t, note: v }));
  const some = !!(name.trim() || phone.trim() || note.trim());
  useEffect(() => onTyped(some), [some, onTyped]);
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const { save, saving, error, setError } = useSave(send, onSaved);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save({
      name,
      phone: formatMobile(phone),
      ...(note.trim() && { note: note.trim() }),
      source: 'typed',
    });
    if (ok) {
      setName('');
      setPhone('');
      setNote('');
    }
    // Not a complete number: back to it; otherwise ready for the next person
    (ok || isMobile(phone) ? nameInput : phoneInput).current?.focus();
  };
  return (
    <form className="ql-card ql-typed" onSubmit={(e) => void submit(e)} noValidate aria-label={t.lead.form}>
      {unsupported && (
        <div className="ql-voice-error" role="alert">
          <span>{t.lead.voiceDown}</span>
          <small>{t.lead.unsupported}</small>
        </div>
      )}
      <label className="ql-field">
        <span>{t.lead.name}</span>
        <input
          ref={nameInput}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder={t.lead.namePlaceholder}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          autoFocus
        />
      </label>
      <label className="ql-field">
        <span>{t.lead.number}</span>
        <MobileInput
          ref={phoneInput}
          digits={phone}
          onDigits={(d) => {
            setPhone(d);
            setError(null);
          }}
          onTooMany={() => setError({ text: (t) => t.common.tenDigits })}
          enterKeyHint="done"
          aria-describedby="ql-number"
          aria-invalid={(!!phone && !isMobile(phone)) || undefined}
        />
      </label>
      <NumberHint digits={phone} id="ql-number" />
      <NoteField value={note} onChange={setNote} />
      {error && (
        <p className="ql-error" role="alert">
          {error.text(t)}
        </p>
      )}
      <button type="submit" className="primary big ql-save" disabled={saving}>
        <UserPlus size={20} aria-hidden /> {saving ? t.lead.saving : t.lead.saveLead}
      </button>
      {onVoice && (
        <button type="button" className="link ql-type" onClick={onVoice}>
          <Mic size={16} aria-hidden /> {t.lead.voiceInstead}
        </button>
      )}
    </form>
  );
}
