import { phoneLabel } from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  Trash2,
  TriangleAlert,
  UserPlus,
  X,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { useT, type Dictionary } from '../i18n/index.ts';
import { api, ApiError, plainText } from '../lib/api.ts';
import { DEVICE_LEADS, deviceKeys, SAVED_SHOWN } from '../lib/deviceLeads.ts';
import { formatMobile, heardDigits, isMobile } from '../lib/mobileMask.ts';
import { initialsOf } from './BusinessRows.tsx';
import { MobileInput } from './MobileInput.tsx';

/** A lead in the list. `key`: through the link, what opens it for this device */
interface Row {
  id: string;
  name: string;
  phone: string | null;
  phoneAsHeard: string;
  phoneCheck: boolean;
  key?: string;
}
interface Change {
  name?: string;
  phone?: string;
}

const HIDDEN = 'kenyx.saved-leads-hidden';
const wasHidden = () => {
  try {
    return localStorage.getItem(HIDDEN) === '1';
  } catch {
    return false;
  }
};
const rememberHidden = (hidden: boolean) => {
  try {
    if (hidden) localStorage.setItem(HIDDEN, '1');
    else localStorage.removeItem(HIDDEN);
  } catch {
    // Private windows may refuse storage: hidden until the page is loaded again.
  }
};

/** Somebody is working in the list: the quick page must not take the cursor away */
export const inSavedLeads = () => !!document.activeElement?.closest('.ql-list');

/**
 * The leads saved last, newest first, beside the microphone (below it where there is no room): changed and
 * deleted in their own row. Signed in, these are the leads the person sees on the Leads page; through the
 * Quick lead link only those this device saved, which the server checks by their keys.
 */
export function SavedLeads({ link }: { link?: { token: string | null } }) {
  const t = useT();
  const queries = useQueryClient();
  const [hidden, setHidden] = useState(wasHidden);
  const [said, setSaid] = useState<'updated' | 'deleted' | null>(null);
  /** Rows being changed: they stay in the list, whatever arrives */
  const [open, setOpen] = useState<Row | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const token = link ? link.token : undefined;
  const queryKey = link ? [...DEVICE_LEADS, token] : ['leads', 'latest'];
  const list = useQuery({
    queryKey,
    queryFn: async (): Promise<Row[]> => {
      if (token === undefined) return api.latestLeads(SAVED_SHOWN);
      const asked = deviceKeys.all();
      if (!asked.length) return [];
      const leads = await api.deviceLeads(token, asked);
      deviceKeys.refresh(
        asked,
        leads.map((l) => l.key),
      );
      return leads;
    },
    enabled: !hidden,
  });
  const known = useRef<Set<string> | null>(null);
  const rows = (list.data ?? []).slice(0, SAVED_SHOWN);
  if (open && !rows.some((r) => r.id === open.id)) rows.push(open);
  // What was there when the list was first drawn does not slide in
  const before = known.current;
  useEffect(() => {
    if (list.data) known.current = new Set(list.data.map((r) => r.id));
  }, [list.data]);

  const refresh = () => {
    void queries.invalidateQueries({ queryKey: link ? DEVICE_LEADS : ['leads'] });
    if (!link) void queries.invalidateQueries({ queryKey: ['leads-summary'] });
  };
  const save = async (row: Row, change: Change) => {
    const next: Row =
      token === undefined
        ? await api.updateLead(row.id, change)
        : await api.editDeviceLead(token, { key: row.key!, ...change });
    // An older answer on its way must not bring the old name back
    await queries.cancelQueries({ queryKey });
    if (row.key && next.key) deviceKeys.replace(row.key, next.key);
    queries.setQueryData<Row[]>(queryKey, (all) => all?.map((r) => (r.id === row.id ? next : r)));
    setSaid('updated');
    refresh();
  };
  const remove = async (row: Row, gone: () => Promise<void>) => {
    if (token === undefined) await api.deleteLead(row.id);
    else await api.deleteDeviceLead(token, row.key!);
    await gone();
    await queries.cancelQueries({ queryKey });
    if (row.key) deviceKeys.remove(row.key);
    queries.setQueryData<Row[]>(queryKey, (all) => all?.filter((r) => r.id !== row.id));
    setOpen(null);
    setSaid('deleted');
    title.current?.focus();
    refresh();
  };
  const toggle = () => {
    rememberHidden(!hidden);
    setHidden(!hidden);
    setOpen(null);
    setSaid(null);
  };

  return (
    <section className={`ql-list${hidden ? ' closed' : ''}`} aria-label={t.list.title}>
      <header className="ql-list-head">
        <h2 ref={title} tabIndex={-1}>
          {t.list.title}
        </h2>
        {!hidden && rows.length > 0 && (
          <span className="ql-list-count">
            {rows.length}
            {rows.length >= SAVED_SHOWN ? '+' : ''}
          </span>
        )}
        <button
          type="button"
          className="ql-icon"
          onClick={toggle}
          aria-expanded={!hidden}
          aria-label={hidden ? t.list.showLabel : t.list.hideLabel}
          title={hidden ? t.list.show : t.list.hide}
        >
          {hidden ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
        </button>
      </header>
      <span className="ql-said" role="status">
        {said && t.list[said]}
      </span>
      {!hidden && (
        <>
          {rows.length > 0 ? (
            <ul className="ql-rows">
              {rows.map((r) => (
                <SavedRow
                  key={r.id}
                  row={r}
                  fresh={!!before && !before.has(r.id)}
                  onOpen={(on) => setOpen((o) => (on ? r : o?.id === r.id ? null : o))}
                  save={(change) => save(r, change)}
                  remove={(gone) => remove(r, gone)}
                />
              ))}
            </ul>
          ) : list.error ? null : (
            <div className="ql-list-empty">
              <span className="lead-avatar" aria-hidden>
                <UserPlus size={20} />
              </span>
              <p>{list.isPending ? t.common.loading : t.list.empty}</p>
            </div>
          )}
          {list.error && (
            <div className="ql-list-empty" role="status">
              <p>{t.list.failed}</p>
              <button type="button" onClick={() => void list.refetch()}>
                {t.common.tryAgain}
              </button>
            </div>
          )}
          {!link && (
            <Link className="ql-list-all" to="/admin/leads">
              {t.list.all} <ArrowRight size={16} aria-hidden />
            </Link>
          )}
        </>
      )}
    </section>
  );
}

const MOVE = { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
/** The row grows or shrinks to its new height, so the rows under it glide instead of jumping */
async function glide(el: HTMLElement | null, from: number, to: number) {
  if (!el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const clip = { overflow: 'hidden' };
  await el
    .animate(
      [
        { height: `${from}px`, ...clip },
        { height: `${to}px`, ...clip },
      ],
      MOVE,
    )
    .finished.catch(() => undefined);
}

function SavedRow({
  row,
  fresh,
  onOpen,
  save,
  remove,
}: {
  row: Row;
  /** Just arrived */
  fresh: boolean;
  onOpen: (open: boolean) => void;
  save: (change: Change) => Promise<void>;
  /** `gone` is awaited between deleting the lead and taking the row away */
  remove: (gone: () => Promise<void>) => Promise<void>;
}) {
  const t = useT();
  const [slides] = useState(fresh);
  const [mode, setMode] = useState<'show' | 'edit' | 'delete'>('show');
  const [name, setName] = useState('');
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: (t: Dictionary) => string; number: boolean } | null>(null);
  const item = useRef<HTMLLIElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const bin = useRef<HTMLButtonElement>(null);
  const phone = useRef<HTMLInputElement>(null);
  /** Where the cursor goes when the row is closed again */
  const back = useRef<typeof pencil | null>(null);
  /** The height before the row opened or closed */
  const was = useRef<number | null>(null);
  const errorId = useId();
  useLayoutEffect(() => {
    const el = item.current;
    if (mode === 'show') back.current?.current?.focus({ preventScroll: true });
    back.current = null;
    if (was.current === null || !el) return;
    const from = was.current;
    was.current = null;
    // One opened at the edge of the list is brought into sight whole
    void glide(el, from, el.offsetHeight).then(() => {
      if (mode !== 'show') el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
  }, [mode]);

  const number = row.phone ? phoneLabel(row.phone) : row.phoneAsHeard;
  const who = row.name || number;
  const before = heardDigits(row.phone ?? row.phoneAsHeard);
  const to = (next: typeof mode) => {
    was.current = item.current?.offsetHeight ?? null;
    setError(null);
    setMode(next);
    onOpen(next !== 'show');
  };
  const close = (button: typeof pencil) => {
    back.current = button;
    to('show');
  };
  const run = async (work: () => Promise<void>, failed: 'notUpdated' | 'notDeleted') => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      const about = err instanceof ApiError && err.code.startsWith('PHONE_');
      setError({ text: (t) => plainText(err, t.list[failed], t), number: about });
      if (about) phone.current?.focus();
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const change: Change = {
      ...(name.trim() !== row.name && { name }),
      ...(digits !== before && { phone: formatMobile(digits) }),
    };
    if (change.phone !== undefined && !isMobile(digits)) {
      setError({ text: (t) => t.lead.numberInvalid, number: true });
      phone.current?.focus();
      return;
    }
    if (!Object.keys(change).length || (await run(() => save(change), 'notUpdated'))) close(pencil);
  };
  // Esc closes this row only: the quick page goes on listening
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || mode === 'show') return;
    e.preventDefault();
    if (!busy) close(mode === 'edit' ? pencil : bin);
  };
  const gone = () => glide(item.current, item.current?.offsetHeight ?? 0, 0);

  return (
    <li
      ref={item}
      className={`ql-row${mode === 'show' ? '' : ' open'}${slides ? ' fresh' : ''}`}
      onKeyDown={onKeyDown}
    >
      {mode === 'edit' ? (
        <form
          className="ql-row-edit"
          onSubmit={(e) => void submit(e)}
          noValidate
          aria-label={t.list.editWho(who)}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder={t.lead.name}
            aria-label={t.lead.name}
            autoComplete="off"
            autoCapitalize="words"
            readOnly={busy}
            autoFocus
          />
          <MobileInput
            ref={phone}
            digits={digits}
            onDigits={(d) => {
              setDigits(d);
              setError(null);
            }}
            onTooMany={() => setError({ text: (t) => t.common.tenDigits, number: true })}
            readOnly={busy}
            enterKeyHint="done"
            aria-label={t.lead.number}
            aria-invalid={error?.number || undefined}
            aria-describedby={error?.number ? errorId : undefined}
          />
          <button
            type="submit"
            className={`ql-square primary${busy ? ' busy' : ''}`}
            aria-disabled={busy || undefined}
            aria-label={busy ? t.list.saving : t.list.saveChanges}
            title={t.lead.save}
          >
            {busy ? (
              <LoaderCircle size={20} aria-hidden />
            ) : (
              <Check size={20} strokeWidth={2.5} aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="ql-square"
            disabled={busy}
            onClick={() => close(pencil)}
            aria-label={t.list.cancelChanges}
            title={t.common.cancel}
          >
            <X size={20} aria-hidden />
          </button>
        </form>
      ) : (
        <div className="ql-row-main">
          <span className="lead-avatar" aria-hidden>
            {row.name ? initialsOf(row.name) : '?'}
          </span>
          <span className="ql-row-who">
            <strong className={row.name ? undefined : 'empty'} title={row.name || undefined}>
              {row.name || t.list.noName}
            </strong>
            {mode === 'delete' ? (
              <span className="ql-row-ask">{t.list.deleteAsk}</span>
            ) : (
              <span className="ql-row-number">
                <span title={row.phone ? undefined : number}>{number}</span>
                {row.phoneCheck && (
                  <span className="list-tag list-check" title={t.list.checkHint}>
                    {t.list.check}
                  </span>
                )}
              </span>
            )}
          </span>
          {mode === 'show' ? (
            <span key="show" className="ql-row-actions">
              <button
                ref={pencil}
                type="button"
                className="ql-icon"
                onClick={() => {
                  setName(row.name);
                  setDigits(before);
                  to('edit');
                }}
                aria-label={t.list.editWho(who)}
                title={t.list.edit}
              >
                <Pencil size={18} aria-hidden />
              </button>
              <button
                ref={bin}
                type="button"
                className="ql-icon bad"
                onClick={() => to('delete')}
                aria-label={t.list.deleteWho(who)}
                title={t.list.delete}
              >
                <Trash2 size={18} aria-hidden />
              </button>
            </span>
          ) : (
            // Its own buttons, not the pencil and bin again: the cursor goes to Keep
            <span key="ask" className="ql-row-actions" role="group" aria-label={t.list.deleteAskWho(who)}>
              <button type="button" autoFocus disabled={busy} onClick={() => close(bin)}>
                {t.list.keep}
              </button>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => void run(() => remove(gone), 'notDeleted')}
              >
                {t.list.delete}
              </button>
            </span>
          )}
        </div>
      )}
      {error && (
        <p className="ql-row-error" id={errorId} role="alert">
          <TriangleAlert size={16} aria-hidden /> {error.text(t)}
        </p>
      )}
    </li>
  );
}
