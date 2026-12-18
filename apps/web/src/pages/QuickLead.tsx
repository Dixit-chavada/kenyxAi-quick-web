import { phoneLabel, type LeadDto, type LeadVoiceResult } from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Keyboard, Mic, Pencil, RotateCcw, Square, TriangleAlert, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { MobileInput } from '../components/MobileInput.tsx';
import { inSavedLeads, SavedLeads } from '../components/SavedLeads.tsx';
import { Dialog } from '../components/ui.tsx';
import { useMicLevel, VoiceBars } from '../components/VoiceViz.tsx';
import { api, plainText } from '../lib/api.ts';
import { DEVICE_LEADS, deviceKeys } from '../lib/deviceLeads.ts';
import { clearDraft, readDraft, useDraft, writeDraft } from '../lib/draft.ts';
import { formatMobile, heardDigits, isMobile, MOBILE_INVALID, mobileDigits } from '../lib/mobileMask.ts';
import { SaveQueue, type Trouble } from '../lib/saveQueue.ts';
import {
  CLEAR_S,
  DOUBT_S,
  doubtful,
  VoiceLead,
  type Card,
  type Heard,
  type Notice,
} from '../lib/voiceLead.ts';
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
  discard: (noteId: string) => Promise<unknown>;
}

const SIGNED_IN: Backend = {
  perMinute: 16,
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

type Why = Parameters<NonNullable<VoiceLead['actions']>['down']>[0];
/** Said under "Voice is not available right now", when it helps */
const DOWN_WHY: Partial<Record<Why, string>> = {
  blocked: 'The microphone is blocked. Allow it for this page in the browser.',
  missing: 'No microphone was found, or another app is using it.',
  unsupported: 'This browser cannot use the microphone here.',
};
/** After voice failed, it is tried again this much later, then after twice as long, … */
const DOWN_MS = 60_000;

/** Why there is nothing to show, and what to do */
const NOTICES: Record<Notice['kind'], string> = {
  unclear: 'Nothing clear was heard. Hold the phone closer and say it again.',
  'no-details': 'No name or number was heard. Say the name and the mobile number.',
  talk: 'Please say only your name and mobile number.',
  again: 'Say the name and the mobile number again.',
  'no-sound': 'No sound came from the microphone. Check that it is not muted or used by another app.',
  nobody: 'Nobody was heard close to the phone. Tap again and speak near it.',
  lost: 'The microphone was taken by another app or a call.',
};

/** Why leads heard are not saved yet; they are kept and sent again */
const TROUBLES: Record<Trouble, [why: string, when: string]> = {
  offline: ['No connection.', 'when the connection is back'],
  busy: ['Many leads just now.', 'in a moment'],
  // Signed out meanwhile, or the link was replaced
  refused: ['This page may not save now. Sign in or open the link again.', 'after that'],
  server: ['The server does not answer properly.', 'as soon as it does'],
};

/**
 * Quick lead, voice first: when every recorder is busy, the owner (or the team member) says the name
 * and mobile number near the phone. One tap starts listening; the page notices by itself when somebody
 * close speaks and when they are done (src/lib/voiceLead.ts), shows what it understood, large, counts down
 * and saves it, and goes on listening for the next person until somebody ends it. Edit stops the
 * countdown. Typing is the fallback, and the only way when voice is not available; it is saved by hand.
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
            perMinute: 12,
            voice: (audio, mimeType) => api.quickLinkVoice(link.token, audio, mimeType),
            save: async (b) => {
              const r = await api.quickLinkSave(link.token, { ...b, website: trap.current || undefined });
              // Only this device has the key to it, to show, change and delete it later
              deviceKeys.add(r.key);
              return { lead: r, duplicate: false };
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
  const [downWhy, setDownWhy] = useState<string | null>(null);
  /** The voice note kept when voice could not be read: it goes with the lead typed next */
  const [keptNote, setKeptNote] = useState<string | null>(null);
  const [toast, setToast] = useState<{ again: boolean; check: boolean; key: number } | null>(null);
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
  const downs = useRef(0);
  const down = (why: Why, noteId: string | null) => {
    downs.current++;
    setKeptNote(noteId);
    setDownWhy(DOWN_WHY[why] ?? null);
    setVoiceDown(true);
    setAtMic(false);
  };
  const [lead] = useState(() => new VoiceLead());
  const voice = useSyncExternalStore(lead.subscribe, lead.getView);
  const { card } = voice;
  /** Voice again, beginning with what it failed on: that gets a new recording on the server */
  const voiceAgain = () => {
    if (keptNote) void discardNotes([keptNote]);
    setKeptNote(null);
    setVoiceDown(false);
    setTyping(false);
    lead.wake();
  };
  // A passing trouble does not end voice for the whole day: listening goes on by itself, unless somebody is
  // typing. Where it needs a tap (the microphone was refused), the typed form stays, with a way back.
  const tryAgain = useRef(() => {});
  useEffect(() => {
    tryAgain.current = () => {
      if (lead.suspended && !typedSome) return voiceAgain();
      if (!atMic) setTyping(true);
      setVoiceDown(false);
    };
  });
  useEffect(() => {
    if (!voiceDown) return;
    const ms = DOWN_MS * 2 ** Math.min(Math.max(0, downs.current - 1), 4);
    const t = window.setTimeout(() => tryAgain.current(), ms);
    return () => window.clearTimeout(t);
  }, [voiceDown]);
  const works = !!card || !!voice.kept;
  useEffect(() => {
    if (works) downs.current = 0;
  }, [works]);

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
    queue.send = ({ noteId, name, phone, check }) =>
      backend.save({ name, phone, source: 'voice', noteId, ...(check && { check }) });
    queue.saved = (r, { check }) => confirmed(r, check);
    lead.actions = {
      recognise: backend.voice,
      discard: backend.discard,
      perMinute: backend.perMinute,
      save: ({ noteId, name, phone }, check, waits) => {
        forgetCard();
        const digits = heardDigits(phone);
        queue.add({ noteId, name, phone: isMobile(digits) ? formatMobile(digits) : phone, check }, waits);
      },
      settle: (noteId, check) => queue.settle(noteId, check),
      withdraw: (noteId) => queue.withdraw(noteId),
      down,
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
  /** The typed form was saved, with the recording that could not be read, if there was one */
  const saved = (r: Saved) => {
    confirmed(r);
    if (keptNote) lead.typed();
    setKeptNote(null);
    if (lead.suspended && !voiceDown) voiceAgain();
  };
  useEffect(() => {
    // Never out of a saved lead somebody is changing
    if (!typed && !shown && voice.state !== 'reading' && !inSavedLeads()) mic.current?.focus();
  }, [typed, shown, voice.state, toast]);

  const listening = voice.state === 'listening';
  /** The microphone and its waveform: the level meter writes the loudness into it */
  const stage = useRef<HTMLDivElement>(null);
  useMicLevel(card ? null : voice.stream, stage);

  /** Removes the voice notes not saved with a lead at once; one that fails goes with the daily sweep. */
  const discardNotes = (notes: (string | null | undefined)[]) =>
    Promise.allSettled(notes.filter((n): n is string => !!n).map((n) => backend.discard(n)));
  /** The page stays: everything on it is cleared, and the microphone is ready for the next person. */
  const clear = () => {
    lead.cancel();
    forgetForms();
    setToast(null);
    setKeptNote(null);
    setTypedSome(false);
    setTyping(false);
    setAtMic(true);
    setRound((n) => n + 1);
  };
  /** The typed and heard forms start empty when drawn again */
  const forgetForms = () => {
    for (const k of ['typed', 'confirm', 'heard']) clearDraft(`${drafts}:${k}`);
  };
  /** Something would be lost: a name or number typed, a recording heard or kept, or words being said. */
  const unsaved = typedSome || !!card || !!keptNote || !!voice.kept || voice.capturing || voice.recognising;
  /**
   * × shows on every screen but the microphone at rest ("Tap and say …"), where there is nothing to
   * close: listening, reading, what was heard, the typed form and anything unsaved keep it.
   */
  const closable = typed || unsaved || voice.state !== 'idle' || voice.interrupted;
  const close = () => {
    if (asking || discarding) return;
    if (unsaved) {
      // Nothing new appears behind the question
      lead.hold();
      setAsking(true);
      return;
    }
    clear();
  };
  const discardAll = async () => {
    setDiscarding(true);
    lead.cancel();
    await discardNotes([keptNote]);
    setDiscarding(false);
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
    ? { title: 'Already saved', text: 'This number is already in your leads.' }
    : {
        title: 'Saved successfully',
        text: toast?.check ? 'Our team will check the details.' : 'Name and number saved.',
      };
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
    if (discarding) return;
    setAsking(false);
    if (!typed) lead.resume();
  };

  return (
    <div className="quick-lead">
      <header className="ql-head">
        <div>
          {link && <p className="ql-org">{link.organization}</p>}
          <h1>Get a Call Back</h1>
          <p>Tell us your name and mobile number, and our team will call you.</p>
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
              {`Heard: ${shown.name || 'no name'}, ${shown.phone}. Saved by itself in ${
                doubtful(shown) ? DOUBT_S : CLEAR_S
              } seconds.`}
            </span>
          )}
        </div>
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
            noteId={keptNote}
            notice={voiceDown || noSpeech ? VOICE_DOWN : null}
            why={voiceDown ? downWhy : null}
            save={backend.save}
            onSaved={saved}
            onTyped={setTypedSome}
            onVoice={
              voiceDown || noSpeech
                ? undefined
                : () => {
                    forgetForms();
                    setTypedSome(false);
                    voiceAgain();
                  }
            }
          />
        ) : (
          <section className="ql-card ql-voice" aria-label="Say the name and number">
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
                    if (voiceOff) setAtMic(false);
                    else if (listening) lead.finish();
                    else void lead.start();
                  }}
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
                  {savedNote}
                  {voice.ready ? (
                    <strong>
                      <span className="live-dot" aria-hidden /> Listening… tap to stop
                    </strong>
                  ) : (
                    <strong>Starting the microphone…</strong>
                  )}
                  {voice.kept && (
                    <span className="ql-kept">
                      <Check size={16} aria-hidden /> {voice.kept.name || voice.kept.phone}
                    </span>
                  )}
                  {!voice.ready ? null : voice.waiting === 'talk' ? (
                    <span className="ql-quiet">Much talk nearby. Listening again in a moment…</span>
                  ) : voice.waiting ? (
                    <span className="ql-quiet">Many voice notes just now. One moment…</span>
                  ) : voice.offline ? (
                    <span className="ql-quiet">No connection. What you say is kept and saved later.</span>
                  ) : voice.hint === 'dead' ? (
                    <span className="ql-quiet">No sound from the microphone. Is it muted?</span>
                  ) : voice.hint === 'closer' ? (
                    <span className="ql-quiet">Hold the phone closer and speak into it</span>
                  ) : voice.speaking ? (
                    <span className="ql-hearing">Hearing you…</span>
                  ) : voice.recognising ? (
                    <span className="ql-hearing">Recognising…</span>
                  ) : (
                    <span className="muted">
                      {voice.kept
                        ? voice.kept.name
                          ? 'Now say the mobile number'
                          : 'Now say the name'
                        : 'Say the name and mobile number, close to the phone'}
                    </span>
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
              ) : voice.interrupted ? (
                <>
                  <strong>Tap to continue</strong>
                  <span className="muted">Listening was interrupted. Nothing that was heard is lost.</span>
                </>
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
            {voice.notice && (
              <p className="ql-voice-error" role="alert">
                {NOTICES[voice.notice.kind]}
                {voice.notice.heard && <span className="ql-heard">Heard: “{voice.notice.heard}”</span>}
              </p>
            )}
            {/* One row in every state, so nothing moves when Cancel comes and goes */}
            <div className="ql-voice-actions">
              {listening && (
                <button
                  type="button"
                  className="ql-cancel-rec"
                  onClick={() => lead.cancel()}
                  aria-label="Cancel recording"
                  title="Stop listening: nothing is kept"
                >
                  <X size={16} aria-hidden /> Cancel
                </button>
              )}
              <button type="button" className="link ql-type" onClick={type}>
                <Keyboard size={16} aria-hidden /> Type instead
              </button>
            </div>
            <p className="ql-auto">
              <Check size={16} aria-hidden /> Saved automatically after you speak
            </p>
          </section>
        )}
        {unsent.trouble && (
          <p className="ql-voice-error ql-unsent" role="status">
            {TROUBLES[unsent.trouble][0]} {unsent.waiting === 1 ? '1 lead is' : `${unsent.waiting} leads are`}{' '}
            kept here and saved by itself {TROUBLES[unsent.trouble][1]}.
          </p>
        )}
        {/* The typed form: at the top of the card, between its corners (the microphone has it above) */}
        {(typed || card) && savedNote && <div className="ql-saved-slot">{savedNote}</div>}
      </div>

      <SavedLeads link={link} />

      <Dialog title="Discard this lead?" open={asking} onClose={keepOn} className="ql-discard-dialog">
        <p>The name, number and recording will not be saved.</p>
        <div className="actions">
          <button className="danger" disabled={discarding} onClick={() => void discardAll()}>
            {discarding ? 'Discarding…' : 'Discard'}
          </button>
          <button autoFocus disabled={discarding} onClick={keepOn}>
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
      setError(plainText(err, 'Could not save. Please try again.'));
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

const DOUBTS: Record<NonNullable<Heard['doubt']>[number], string> = {
  number: 'Two different numbers were heard. Our team will check which one is right.',
  name: 'More than one person was heard. Our team will check the name.',
  parts: 'The name and the number were said separately. Our team will check that they belong together.',
};

/**
 * What the voice note was heard as, large. It is saved by itself when the countdown ends; Edit stops
 * that, and then Save saves it.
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
  onSave: (as?: { name: string; phone: string; check: boolean }) => void;
  onAgain: () => void;
  /** Throws away what was heard and its recording, back to the microphone */
  onDiscard: () => void;
}) {
  const byHand = seconds === null;
  // What was heard, in the mask: whatever does not fit is left out and the number marked to check
  const asHeard = { name: heard.name, phone: heardDigits(heard.phone) };
  const [fixed, setFixed, forget] = useDraft(draft, asHeard);
  const { name, phone } = byHand ? fixed : asHeard;
  const setName = (v: string) => setFixed((f) => ({ ...f, name: v }));
  const setPhone = (v: string) => setFixed((f) => ({ ...f, phone: v }));
  const [editName, setEditName] = useState(false);
  // Stopped without a complete number (or brought back while it was being typed): open for typing
  const [editPhone, setEditPhone] = useState(byHand && !isMobile(phone));
  const [error, setError] = useState<string | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const complete = isMobile(phone);
  useEffect(() => {
    if (!editName && !editPhone && !inSavedLeads()) saveButton.current?.focus();
  }, [editName, editPhone]);
  const edit = (open: (v: boolean) => void) => {
    if (!byHand) setFixed(asHeard);
    open(true);
    onEdit();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!byHand) return onSave();
    if (editPhone && !complete) return setError(MOBILE_INVALID);
    forget();
    onSave({
      name,
      phone: complete ? formatMobile(phone) : heard.phone,
      // Looked at by somebody; only what they did not touch may still need a check
      check: !name.trim() || !complete || (!editPhone && !!heard.doubt?.includes('number')),
    });
  };
  const total = doubtful(heard) ? DOUBT_S : CLEAR_S;
  return (
    <form className="ql-card ql-confirm" onSubmit={submit} aria-label="Check and save" noValidate>
      <p className="ql-eyebrow">
        <span className="ql-heard-check" aria-hidden>
          <Check size={14} />
        </span>{' '}
        {byHand ? 'Check and save' : 'Heard'}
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
              onClick={() => edit(setEditName)}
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
              {complete ? phoneLabel(`+91${phone}`) : heard.phone || 'Number not heard'}
            </strong>
            <button
              type="button"
              className="link ql-fix"
              onClick={() => edit(setEditPhone)}
              aria-label="Edit mobile number"
            >
              <Pencil size={14} aria-hidden /> Edit
            </button>
          </>
        )}
        {(editPhone || !complete) && <NumberHint digits={phone || heard.phone} id="ql-heard-number" />}
      </div>
      {heard.heard && <p className="ql-heard">Heard: “{heard.heard}”</p>}
      {!!heard.phone && !isMobile(asHeard.phone) && (
        <p className="ql-voice-error ql-doubt">
          “{heard.phone}” was heard, which is not a ten-digit mobile number. Please say the number again.
        </p>
      )}
      {heard.doubt?.map((d) => (
        <p key={d} className="ql-voice-error ql-doubt">
          {DOUBTS[d]}
        </p>
      ))}
      {error && (
        <p className="ql-error" role="alert">
          {error}
        </p>
      )}
      {!byHand && (
        // Read out once when the card comes (above), not every second
        <div className="ql-countdown" aria-hidden>
          <strong>Saving in {seconds}…</strong>
          <span className="ql-countdown-bar">
            <i style={{ transform: `scaleX(${seconds / total})` }} />
          </span>
          <small>
            {doubtful(heard) ? 'Saved for our team to check. ' : ''}
            {listening ? 'The next person can speak now.' : 'Nothing to press.'}
          </small>
        </div>
      )}
      <div className="ql-actions">
        <button ref={saveButton} type="submit" className="primary big ql-save">
          <UserPlus size={20} aria-hidden /> Save
        </button>
        <button type="button" className="big ql-again" onClick={onAgain}>
          <RotateCcw size={18} aria-hidden /> Record again
        </button>
        <button type="button" className="link ql-discard" onClick={onDiscard}>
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
  why,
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
  /** More about it */
  why: string | null;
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
        <div className="ql-voice-error" role="alert">
          <span>{notice}</span>
          {why && <small>{why}</small>}
        </div>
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
