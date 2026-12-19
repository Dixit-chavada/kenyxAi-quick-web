import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/index.ts';
import { calmText, errorText } from '../lib/api.ts';
import { Mark } from './Mark.tsx';

export function Spinner({ page, label }: { page?: boolean; label?: string }) {
  const t = useT();
  return (
    <div className={page ? 'spinner center' : 'spinner'} role="status">
      <Mark tone="busy" />
      {label ?? t.common.loading}
    </div>
  );
}

export const BackLink = ({ to, children = 'Back to the meeting' }: { to: string; children?: ReactNode }) => (
  <Link className="back" to={to}>
    <ArrowLeft size={18} aria-hidden /> {children}
  </Link>
);

export function Notice({
  kind = 'info',
  children,
  action,
}: {
  kind?: 'info' | 'warn' | 'error' | 'ok';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <div>{children}</div>
      {action}
    </div>
  );
}

/** `calm` is for the screens that guests see. */
export function Failure({ error, calm }: { error: unknown; calm?: boolean }) {
  const t = useT();
  if (!error) return null;
  return <Notice kind={calm ? 'warn' : 'error'}>{calm ? calmText(error, t) : errorText(error, t)}</Notice>;
}

/** Runs one server action at a time, then refreshes everything on screen. */
export function useAction<A = void>(run: (arg: A) => Promise<unknown>, after?: (arg: A) => void) {
  const queries = useQueryClient();
  // `isPending` reaches the button a moment late, so a double click would start the action twice.
  const running = useRef<Promise<unknown> | null>(null);
  return useMutation({
    mutationFn: (arg: A) =>
      (running.current ??= run(arg).finally(() => {
        running.current = null;
      })),
    onSettled: () => queries.invalidateQueries(),
    onSuccess: (_data, arg) => after?.(arg),
  });
}

export function Dialog({
  title,
  open,
  onClose,
  children,
  className,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Extra class names for the dialog, for its own layout */
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={className} aria-labelledby={id} onClose={onClose}>
      <h2 id={id}>{title}</h2>
      {open && children}
    </dialog>
  );
}

/** Asks before something that cannot be undone. */
export function Confirm({
  title,
  text,
  label,
  tone = 'danger',
  action,
  open,
  onClose,
}: {
  title: string;
  text: string;
  label: string;
  tone?: 'danger' | 'primary';
  action: { mutate: () => void; isPending: boolean; error: unknown };
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog title={title} open={open} onClose={onClose}>
      <p>{text}</p>
      <Failure error={action.error} />
      <div className="actions">
        <button className={tone} disabled={action.isPending} onClick={() => action.mutate()}>
          {label}
        </button>
        <button onClick={onClose}>{t.common.cancel}</button>
      </div>
    </Dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** One topic of a work page: its name beside its content. */
export function Part({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="part">
      <div>
        <h2>{title}</h2>
        {text && <p className="muted">{text}</p>}
      </div>
      <div className="part-body">{children}</div>
    </section>
  );
}
