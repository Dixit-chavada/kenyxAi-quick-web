import type { BusinessDto } from '@kenyx/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.ts';
import { api, ApiError, type Rewrite } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';
import { allDigits, isMobile } from '../lib/mobileMask.ts';
import { MobileInput } from './MobileInput.tsx';
import { Failure, Notice, Spinner } from './ui.tsx';

type Field = 'text' | 'name' | 'ownerName' | 'contactNumber' | 'description' | 'products' | 'software';
type Values = Partial<Record<Field, string>>;

/** A number that is no Indian mobile, such as a landline, is shown as it is stored, without the mask. */
const masked = (b: BusinessDto) => !b.contactNormalized || /^\+91[6-9]\d{9}$/.test(b.contactNormalized);
const valuesOf = (b: BusinessDto): Record<Field, string> => ({
  // Without the full stop that the words between two owners leave behind
  text: (b.sourceText ?? '').replace(/\s*\n[\s\p{P}]*$/u, ''),
  name: b.name ?? '',
  ownerName: b.ownerName ?? '',
  contactNumber: masked(b) ? allDigits(b.contactNormalized ?? b.contactOriginal ?? '') : b.contactNormalized!,
  description: b.data.description ?? '',
  products: b.data.products_services.join('\n'),
  software: b.software?.need === 'both' || b.software?.need === 'software' ? 'both' : 'website',
});
/** What the server refuses with its own reason; anything else (an older server, for one) is said plainly. */
const REASONS = [
  'OFFLINE',
  'RATE_LIMITED',
  'NOT_SIGNED_IN',
  'ALREADY_GENERATING',
  'INVALID_PHONE',
  'BUSINESS_CHANGED',
  'NAME_REQUIRED',
  'TEXT_REQUIRED',
  'TEXT_DELETED',
  'NOT_ENOUGH_DATA',
];
const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
/** As it counts: spaces at the ends and empty lines are no change */
const plain = (s: string) => lines(s).join('\n');

/**
 * What was recognised of one owner and the details found in it, to correct on the results screen. Saving
 * makes a new version of the same website; the one that is there stays until it is ready. Only what was
 * changed is sent, so a detail left alone follows the corrected text.
 */
export function EditText({
  businessId,
  title,
  onClose,
}: {
  businessId: string;
  /** The heading of the card it was opened from */
  title: string;
  onClose: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const business = useQuery({
    queryKey: ['business', businessId],
    queryFn: () => api.business(businessId),
    refetchOnMount: 'always',
  });
  const b = business.data;
  // Only what was typed, kept for this tab until it is saved or discarded: a reload loses nothing.
  const [typed, setTyped, forgetTyped] = useDraft<Values>(`edit:${businessId}`, {});
  const [leaving, setLeaving] = useState(false);
  /** A longer number was pasted; the field kept what it had */
  const [tooMany, setTooMany] = useState(false);
  const saved = b && valuesOf(b);
  const changed = saved
    ? (Object.keys(typed) as Field[]).filter((f) => plain(typed[f]!) !== plain(saved[f]))
    : [];
  // The second press of a double click comes before the button is drawn as disabled.
  const sent = useRef(false);
  const save = useMutation({
    mutationFn: () => {
      const { products, software, ...rest } = Object.fromEntries(
        changed.map((f) => [f, typed[f]!.trim()]),
      ) as Values;
      const edit: Rewrite = {
        dataVersion: b!.dataVersion,
        ...rest,
        ...(products !== undefined && { products: lines(products) }),
        ...(software !== undefined && { software: software as Rewrite['software'] }),
      };
      return api.rewrite(businessId, edit);
    },
    onSuccess: () => {
      forgetTyped();
      onClose();
    },
    onSettled: () => {
      sent.current = false;
      void queries.invalidateQueries({ queryKey: ['results'] });
      void queries.invalidateQueries({ queryKey: ['meetings'] });
      void queries.invalidateQueries({ queryKey: ['business', businessId] });
    },
  });
  const close = () => {
    if (save.isPending) return;
    if (changed.length) setLeaving(true);
    else {
      forgetTyped();
      onClose();
    }
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Not a field: on a phone its keyboard would cover the text.
    dialog.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  const field = (f: Field) => ({
    value: typed[f] ?? saved![f],
    disabled: save.isPending,
    onChange: (e: { target: { value: string } }) => {
      if (save.isError) save.reset();
      setTyped((v) => ({ ...v, [f]: e.target.value }));
    },
  });
  const reason = save.error instanceof ApiError && REASONS.includes(save.error.code);
  const shown = saved ? (typed.contactNumber ?? saved.contactNumber) : '';
  const number = b && masked(b) ? allDigits(shown) : shown;
  // Said while it is wrong, also when it was stored incomplete; nothing is sent until a changed one is whole.
  const wrongNumber = !!b && masked(b) && !!number && !isMobile(number);
  const badNumber =
    wrongNumber ||
    (changed.includes('contactNumber') &&
      save.error instanceof ApiError &&
      save.error.code === 'INVALID_PHONE');
  const ready = changed.length > 0 && !save.isPending && !(wrongNumber && changed.includes('contactNumber'));
  return (
    <dialog
      ref={ref}
      className="edit-text"
      aria-labelledby={id}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <h2 id={id}>{t.edit.title}</h2>
          <p className="muted">{title}</p>
        </div>
        <button type="button" className="ask-close" aria-label={t.common.close} onClick={close}>
          <X size={20} aria-hidden />
        </button>
      </header>
      {!b && !business.error && <Spinner label={t.common.loading} />}
      {!b && business.error && (
        <>
          <Notice kind="warn">{t.common.failed}</Notice>
          <div className="actions">
            <button type="button" onClick={() => void business.refetch()}>
              {t.common.tryAgain}
            </button>
          </div>
        </>
      )}
      {b && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready || sent.current) return;
            sent.current = true;
            save.mutate();
          }}
        >
          <div className="edit-fields">
            {b.sourceText ? (
              <label className="field edit-said">
                <span>{t.edit.text}</span>
                <textarea rows={8} spellCheck={false} {...field('text')} />
              </label>
            ) : (
              <p className="edit-said edit-gone">{t.edit.deleted}</p>
            )}
            <fieldset>
              <legend>{t.edit.details}</legend>
              <label className="field">
                <span>{t.edit.name}</span>
                <input type="text" maxLength={160} autoComplete="off" {...field('name')} />
              </label>
              <label className="field">
                <span>{t.edit.owner}</span>
                <input type="text" maxLength={160} autoComplete="off" {...field('ownerName')} />
              </label>
              <div className="field">
                <label htmlFor={`${id}-number`}>{t.edit.number}</label>
                {masked(b) ? (
                  <MobileInput
                    id={`${id}-number`}
                    className="edit-number"
                    // No example: here it would read as a number that was heard.
                    placeholder=""
                    digits={number}
                    onDigits={(value) => {
                      setTooMany(false);
                      field('contactNumber').onChange({ target: { value } });
                    }}
                    onTooMany={() => setTooMany(true)}
                    disabled={save.isPending}
                    aria-invalid={badNumber || tooMany || undefined}
                    aria-describedby={wrongNumber || tooMany ? `${id}-wrong` : undefined}
                  />
                ) : (
                  <input
                    id={`${id}-number`}
                    type="tel"
                    maxLength={40}
                    autoComplete="off"
                    aria-invalid={badNumber || undefined}
                    {...field('contactNumber')}
                  />
                )}
                {(wrongNumber || tooMany) && (
                  <p className="ask-error" id={`${id}-wrong`} role="status">
                    {tooMany ? t.common.tenDigits : t.edit.numberWrong(number.length)}
                  </p>
                )}
              </div>
              <label className="field">
                <span>{t.edit.does}</span>
                <textarea rows={3} maxLength={2000} {...field('description')} />
              </label>
              <label className="field">
                <span>{t.edit.products}</span>
                <textarea rows={5} maxLength={8000} {...field('products')} />
              </label>
              <div className="field" role="radiogroup" aria-labelledby={`${id}-make`}>
                <span id={`${id}-make`}>{t.results.softwareLabel}</span>
                <div className="ask-options edit-make">
                  {(
                    [
                      ['website', t.results.websiteOnly],
                      ['both', t.results.both],
                    ] as const
                  ).map(([value, label]) => {
                    const { value: chosen, ...rest } = field('software');
                    return (
                      <label key={value} className={chosen === value ? 'ask-option on' : 'ask-option'}>
                        <input
                          type="radio"
                          name={`${id}-make`}
                          {...rest}
                          value={value}
                          checked={chosen === value}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
                {changed.includes('text') && !changed.includes('software') && (
                  <small>{t.edit.softwareFromText}</small>
                )}
              </div>
            </fieldset>
          </div>
          <footer>
            {save.error && !reason ? (
              <Notice kind="warn">{t.edit.notSaved}</Notice>
            ) : (
              <Failure error={save.error} calm />
            )}
            {leaving ? (
              <div className="edit-leave" role="alertdialog" aria-label={t.edit.leave}>
                <p>{t.edit.leave}</p>
                <div className="actions">
                  <button type="button" autoFocus onClick={() => setLeaving(false)}>
                    {t.edit.keep}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      forgetTyped();
                      onClose();
                    }}
                  >
                    {t.edit.discard}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="muted">{t.edit.note}</p>
                <div className="actions">
                  <button type="button" disabled={save.isPending} onClick={close}>
                    {t.common.cancel}
                  </button>
                  <button
                    type="submit"
                    className="primary"
                    disabled={!ready}
                    aria-busy={save.isPending || undefined}
                  >
                    {t.edit.save}
                  </button>
                </div>
              </>
            )}
          </footer>
        </form>
      )}
    </dialog>
  );
}
