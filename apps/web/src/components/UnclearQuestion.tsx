import type { ResultCard, UnclearPart } from '@kenyx/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';
import { allDigits, formatMobile } from '../lib/mobileMask.ts';
import { MobileInput } from './MobileInput.tsx';
import { Failure } from './ui.tsx';

/** Ten digits, however they are grouped, with or without the country code */
const fullNumber = (text: string) => /^(?:91|0)?[6-9]\d{9}$/.test(text.replace(/\D/g, ''));

/**
 * Asks about the parts of the recording that were not understood: the text that was heard, to correct,
 * and a button that plays only that part. Saving goes on with the corrected text; left as heard, the
 * website is made and the warning stays for the team. Closed, the business keeps its row, which opens
 * this again.
 */
export function UnclearQuestion({
  card,
  onDone,
  onLater,
}: {
  card: ResultCard;
  onDone: () => void;
  onLater: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const parts = card.unclear ?? [];
  // Kept until sent: closing and a reload keep what was typed.
  const [texts, setTexts, forgetTexts] = useDraft<Record<string, string>>(`unclear:${card.businessId}`, {});
  const textOf = (p: UnclearPart) => texts[p.id] ?? p.heard;
  const [wrong, setWrong] = useState<string | null>(null);
  /** A longer number was pasted; the field kept what it had */
  const [tooMany, setTooMany] = useState(false);
  const player = useClip();
  const answer = useMutation({
    mutationFn: (keep: boolean) =>
      api.answerUnclear(
        card.businessId,
        keep ? undefined : Object.fromEntries(parts.map((p) => [p.id, textOf(p).trim()])),
      ),
    onSuccess: () => {
      forgetTexts();
      onDone();
    },
    onSettled: () => {
      void queries.invalidateQueries({ queryKey: ['results'] });
      void queries.invalidateQueries({ queryKey: ['meetings'] });
      void queries.invalidateQueries({ queryKey: ['business', card.businessId] });
    },
  });
  const close = () => {
    if (!answer.isPending) onLater();
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Not a field: on a phone its keyboard would cover what is asked.
    dialog.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  const save = () => {
    const number = parts.find((p) => p.about === 'contact_number');
    const typed = number ? textOf(number).trim() : '';
    // Left as it was heard, an incomplete number stays a warning; a changed one must be whole.
    if (number && typed && allDigits(typed) !== allDigits(number.heard) && !fullNumber(typed)) {
      setWrong(number.id);
      document.getElementById(`${title}-${number.id}`)?.focus();
      return;
    }
    player.stop();
    answer.mutate(false);
  };
  return (
    <dialog
      ref={ref}
      className="ask-software ask-unclear"
      aria-labelledby={title}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id={title}>{t.unclear.title}</h2>
        <button type="button" className="ask-close" aria-label={t.common.close} onClick={close}>
          <X size={20} aria-hidden />
        </button>
      </header>
      <p className="muted">
        {[card.businessName, card.ownerName].filter(Boolean).join(' · ') || t.unclear.oneRecording}:{' '}
        {t.unclear.intro(
          parts.length,
          parts.some((p) => p.clip),
        )}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!answer.isPending) save();
        }}
      >
        <div className="ask-parts">
          {parts.map((p) => {
            const input = `${title}-${p.id}`;
            const number = p.about === 'contact_number';
            const bad = wrong === p.id || (number && tooMany);
            const field = {
              id: input,
              value: textOf(p),
              disabled: answer.isPending,
              'aria-invalid': bad || undefined,
              'aria-describedby': bad ? `${input}-error` : undefined,
              onChange: (e: { target: { value: string } }) => {
                setWrong(null);
                if (number) setTooMany(false);
                setTexts((v) => ({ ...v, [p.id]: e.target.value }));
              },
            };
            const choices = [...new Set([p.heard, ...p.choices])].filter((c) => c && c !== textOf(p));
            return (
              <div key={p.id} className="ask-part">
                <label htmlFor={input}>{t.unclear.about[p.about]}</label>
                <div className="ask-row">
                  {p.about === 'business' || p.about === 'passage' ? (
                    <textarea rows={2} maxLength={1000} {...field} />
                  ) : number && !/^\s*\+(?!\s*91)/.test(p.heard) ? (
                    <MobileInput
                      {...field}
                      digits={allDigits(textOf(p))}
                      onDigits={(d) => field.onChange({ target: { value: formatMobile(d) } })}
                      onTooMany={() => setTooMany(true)}
                      placeholder={p.heard ? '' : t.unclear.notHeard}
                    />
                  ) : (
                    <input
                      type={p.about === 'contact_number' ? 'tel' : 'text'}
                      inputMode={p.about === 'contact_number' ? 'tel' : undefined}
                      autoComplete="off"
                      maxLength={p.about === 'contact_number' ? 20 : 160}
                      placeholder={p.heard ? undefined : t.unclear.notHeard}
                      {...field}
                    />
                  )}
                  {p.clip && (
                    <button
                      type="button"
                      className="ask-play"
                      aria-label={`${player.on === p.id ? t.unclear.stop : t.unclear.play}: ${t.unclear.about[p.about]}`}
                      aria-pressed={player.on === p.id}
                      onClick={() => player.toggle(p.id, p.clip!)}
                    >
                      {player.on === p.id ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
                      {player.on === p.id ? t.unclear.stop : t.unclear.play}
                    </button>
                  )}
                </div>
                {bad && (
                  <p className="ask-error" id={`${input}-error`} role="alert">
                    {tooMany && number ? t.common.tenDigits : t.unclear.number}
                  </p>
                )}
                {player.failed === p.id && (
                  <p className="ask-error" role="alert">
                    {t.unclear.playFailed}
                  </p>
                )}
                {choices.length > 0 && (
                  <div
                    className="ask-choices"
                    role="group"
                    aria-label={t.unclear.alsoFor(t.unclear.about[p.about])}
                  >
                    <span className="muted">{t.unclear.also}</span>
                    {choices.map((c) => (
                      <button
                        key={c}
                        type="button"
                        disabled={answer.isPending}
                        onClick={() => {
                          setWrong(null);
                          if (number) setTooMany(false);
                          setTexts((v) => ({ ...v, [p.id]: c }));
                        }}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <Failure error={answer.error} />
        <div className="actions">
          <button
            type="button"
            disabled={answer.isPending}
            onClick={() => {
              player.stop();
              answer.mutate(true);
            }}
          >
            {t.unclear.leave}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={answer.isPending}
            aria-busy={answer.isPending || undefined}
          >
            {t.unclear.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Plays one part at a time: starting another stops the first. */
function useClip() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setOn(null);
  };
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (id: string, clip: NonNullable<UnclearPart['clip']>) => {
    const same = on === id;
    stop();
    setFailed(null);
    if (same) return;
    const el = new Audio(api.clipUrl(clip));
    audio.current = el;
    setOn(id);
    const end = (error: boolean) => () => {
      if (audio.current !== el) return;
      audio.current = null;
      setOn(null);
      if (error) setFailed(id);
    };
    el.onended = end(false);
    el.onerror = end(true);
    void el.play()?.catch(end(true));
  };
  return { on, failed, toggle, stop };
}
