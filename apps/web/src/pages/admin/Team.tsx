import { ROLES, type Role } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, UserPlus, X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog, Failure, Notice, useAction } from '../../components/ui.tsx';
import { en } from '../../i18n/en.ts';
import { api, ApiError, errorText, type AdminUser } from '../../lib/api.ts';
import { clearDraft, useDraft } from '../../lib/draft.ts';
import { useUser } from '../../lib/session.ts';
import { PageHeader } from '../../components/PageHeader.tsx';

const ROLE_NAME: Record<Role, string> = {
  ADMIN: 'Administrator',
  REVIEWER: 'Reviewer',
  OPERATOR: 'Operator',
};
const ROLE_TEXT: Record<Role, string> = {
  ADMIN: 'Everything, including the team and the system settings.',
  REVIEWER: 'Sees all meetings, approves and publishes websites.',
  OPERATOR: 'Records meetings and sees only their own.',
};
const MIN_PASSWORD = 10;

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

export function Team() {
  const me = useUser();
  const users = useQuery({ queryKey: ['users'], queryFn: api.users });
  const update = useAction(({ id, ...patch }: { id: string; role?: Role; active?: boolean }) =>
    api.updateUser(id, patch),
  );
  // The dialog and what was typed in it (never the password) come back after a reload.
  const [adding, setAdding] = useDraft('team-adding', false);
  const [added, setAdded] = useState<{ name: string; role: Role } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    clearDraft(ADD_DRAFT);
    setAdding(false);
    addButton.current?.focus();
  };
  const list = users.data ?? [];
  const active = list.filter((u) => u.active);
  const count = (role: Role) => active.filter((u) => u.role === role).length;

  return (
    <>
      <PageHeader
        title="Team"
        action={
          <button
            ref={addButton}
            className="primary"
            onClick={() => {
              setAdded(null);
              setAdding(true);
            }}
          >
            <UserPlus size={18} aria-hidden /> Add a person
          </button>
        }
      >
        <p className="muted">
          Operators record and see their own meetings. Reviewers see all meetings, approve and publish.
        </p>
      </PageHeader>

      <div className="team">
        {users.data && (
          <ul className="team-summary" aria-label="People by role">
            <Stat value={count('ADMIN')} label="Administrators" tone="admin" />
            <Stat value={count('REVIEWER')} label="Reviewers" tone="reviewer" />
            <Stat value={count('OPERATOR')} label="Operators" tone="operator" />
            <Stat value={list.length - active.length} label="Disabled" tone="off" />
          </ul>
        )}

        {added && (
          <Notice kind="ok">
            {added.name} was added as {added.role === 'REVIEWER' ? 'a' : 'an'}{' '}
            {ROLE_NAME[added.role].toLowerCase()}. They can sign in with the first password you set.
          </Notice>
        )}
        <Failure error={users.error ?? update.error} />

        <section className="team-panel" aria-labelledby="team-members">
          <header className="team-panel-head">
            <h2 id="team-members">Members</h2>
            {users.data && (
              <span className="muted">
                {list.length} {list.length === 1 ? 'person' : 'people'}
              </span>
            )}
          </header>
          {users.isPending ? (
            <TeamSkeleton />
          ) : list.length === 0 ? (
            !users.error && (
              <div className="team-empty">
                <p>
                  <strong>No one is in the team yet.</strong>
                </p>
                <p className="muted">
                  People you add sign in with their email and the first password you set.
                </p>
              </div>
            )
          ) : (
            <>
              <div className="team-cols" aria-hidden>
                <span>Person</span>
                <span>Role</span>
                <span>Status</span>
                <span />
              </div>
              <ul className="team-list">
                {list.map((u) => (
                  <Member
                    key={u.id}
                    user={u}
                    self={u.id === me.id}
                    busy={update.isPending}
                    onRole={(role) => update.mutate({ id: u.id, role })}
                    onToggle={() => update.mutate({ id: u.id, active: !u.active })}
                  />
                ))}
              </ul>
              {list.length === 1 && (
                <p className="team-alone muted">
                  Only you so far. Operators and reviewers you add will be listed here.
                </p>
              )}
            </>
          )}
        </section>
      </div>

      <Dialog title="New team member" open={adding} onClose={close} className="team-dialog">
        <AddPerson
          onCancel={close}
          onAdded={(person) => {
            setAdded(person);
            close();
          }}
        />
      </Dialog>
    </>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <li className={`team-stat ${tone}`}>
      <span>
        <span className="team-dot" aria-hidden />
        {label}
      </span>
      <strong>{value}</strong>
    </li>
  );
}

function Member({
  user,
  self,
  busy,
  onRole,
  onToggle,
}: {
  user: AdminUser;
  self: boolean;
  busy: boolean;
  onRole: (role: Role) => void;
  onToggle: () => void;
}) {
  const tone = user.role.toLowerCase();
  const own = self ? 'You cannot change your own role' : undefined;
  return (
    <li className={`team-row ${user.active ? '' : 'off'}`}>
      <span className={`team-avatar ${tone}`} aria-hidden>
        {initialsOf(user.name)}
      </span>
      <p className="team-who">
        <strong>
          {user.name}
          {self && <span className="team-you">You</span>}
        </strong>
        <small className="muted" title={user.email}>
          {user.email}
        </small>
      </p>
      <span className={`team-role ${tone}`} title={own}>
        <select
          aria-label={`${user.name}: role`}
          value={user.role}
          disabled={self || busy}
          onChange={(e) => onRole(e.target.value as Role)}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_NAME[r]}
            </option>
          ))}
        </select>
      </span>
      <span className={`team-status ${user.active ? 'on' : 'off'}`}>
        <span className="team-dot" aria-hidden />
        {user.active ? 'Active' : 'Disabled'}
      </span>
      <span className="team-action" title={self ? 'You cannot disable your own account' : undefined}>
        <button
          className={user.active ? 'team-disable' : 'team-enable'}
          disabled={self || busy}
          onClick={onToggle}
        >
          {user.active ? 'Disable' : 'Enable'}
        </button>
      </span>
    </li>
  );
}

function TeamSkeleton() {
  return (
    <div className="team-skeleton" role="status" aria-label="Loading the team">
      {[0, 1, 2].map((i) => (
        <div key={i} className="team-skeleton-row" aria-hidden>
          <i className="team-avatar" />
          <span>
            <i />
            <i />
          </span>
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}

type Fields = { name: string; email: string; password: string; role: Role };
type Errors = Partial<Record<'name' | 'email' | 'password', string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(f: Fields): Errors {
  const errors: Errors = {};
  if (!f.name.trim()) errors.name = 'Enter the person’s name.';
  if (!f.email.trim()) errors.email = 'Enter their email address.';
  else if (!EMAIL.test(f.email.trim())) errors.email = 'Enter an email address like name@example.com.';
  if (f.password.length < MIN_PASSWORD) {
    const more = MIN_PASSWORD - f.password.length;
    errors.password = f.password
      ? `Too short: ${more} more character${more === 1 ? '' : 's'} needed.`
      : 'Choose a first password.';
  } else if (f.password.length > 200) errors.password = 'Use at most 200 characters.';
  return errors;
}

/** Which field a refusal from the server is about, if any. */
function serverField(error: unknown): keyof Errors | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === 'EMAIL_TAKEN') return 'email';
  const m = /^(name|email|password):/.exec(error.message);
  return (m?.[1] as keyof Errors | undefined) ?? null;
}

/** What is typed in "New team member", kept for this tab without the password */
const ADD_DRAFT = 'team-add';

function AddPerson({
  onCancel,
  onAdded,
}: {
  onCancel: () => void;
  onAdded: (person: { name: string; role: Role }) => void;
}) {
  const [fields, setFields] = useDraft<Fields>(
    ADD_DRAFT,
    { name: '', email: '', password: '', role: 'OPERATOR' },
    (f) => ({ ...f, password: '' }),
  );
  const [touched, setTouched] = useState<Partial<Record<keyof Errors, boolean>>>({});
  const [tried, setTried] = useState(false);
  const [shown, setShown] = useState(false);
  const create = useAction(
    (f: Fields) => api.createUser({ ...f, name: f.name.trim(), email: f.email.trim() }),
    (f) => onAdded({ name: f.name.trim(), role: f.role }),
  );
  const form = useRef<HTMLFormElement>(null);
  const errors = validate(fields);
  const fromServer = serverField(create.error);
  const serverError = (k: keyof Errors) =>
    fromServer === k ? errorText(create.error, en).replace(/^\w+: /, '') : undefined;
  const shownError = (k: keyof Errors) => (tried || touched[k] ? errors[k] : undefined) ?? serverError(k);

  const set = (k: keyof Fields) => (value: string) => {
    if (create.error) create.reset();
    setFields((f) => ({ ...f, [k]: value }));
  };
  const blur = (k: keyof Errors) => () => setTouched((t) => ({ ...t, [k]: true }));

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    const first = (['name', 'email', 'password'] as const).find((k) => errors[k]);
    if (first) {
      form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    create.mutate(fields);
  };

  const pw = fields.password.length;
  return (
    <>
      <p className="muted team-dialog-intro">
        They sign in with this email and the first password you choose here.
      </p>
      <form ref={form} onSubmit={submit} noValidate className="team-form">
        <TeamField label="Name" error={shownError('name')} announce={!!serverError('name')}>
          {(props) => (
            <input
              {...props}
              name="name"
              autoComplete="off"
              required
              maxLength={160}
              value={fields.name}
              onChange={(e) => set('name')(e.target.value)}
              onBlur={blur('name')}
            />
          )}
        </TeamField>
        <TeamField label="Email" error={shownError('email')} announce={!!serverError('email')}>
          {(props) => (
            <input
              {...props}
              name="email"
              type="email"
              autoComplete="off"
              required
              value={fields.email}
              onChange={(e) => set('email')(e.target.value)}
              onBlur={blur('email')}
            />
          )}
        </TeamField>
        <TeamField
          label="First password"
          hint="At least 10 characters"
          error={shownError('password')}
          announce={!!serverError('password')}
          progress={
            pw > 0 && !shownError('password')
              ? pw >= MIN_PASSWORD
                ? 'Long enough'
                : `${MIN_PASSWORD - pw} more to go`
              : undefined
          }
        >
          {(props) => (
            <span className="team-password">
              <input
                {...props}
                name="password"
                type={shown ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD}
                autoComplete="new-password"
                value={fields.password}
                onChange={(e) => set('password')(e.target.value)}
                onBlur={blur('password')}
              />
              <button
                type="button"
                className="team-peek"
                aria-label={shown ? 'Hide password' : 'Show password'}
                aria-pressed={shown}
                onClick={() => setShown((s) => !s)}
              >
                {shown ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </span>
          )}
        </TeamField>
        <TeamField label="Role" hint={ROLE_TEXT[fields.role]}>
          {(props) => (
            <select {...props} name="role" value={fields.role} onChange={(e) => set('role')(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAME[r]}
                </option>
              ))}
            </select>
          )}
        </TeamField>
        {!fromServer && <Failure error={create.error} />}
        <div className="team-form-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={create.isPending} aria-busy={create.isPending}>
            Add
          </button>
        </div>
      </form>
      <button type="button" className="team-close quiet" aria-label="Close" onClick={onCancel}>
        <X size={20} aria-hidden />
      </button>
    </>
  );
}

/** A labelled field with its hint, live progress and error, all tied to the control. */
function TeamField({
  label,
  hint,
  error,
  progress,
  announce,
  children,
}: {
  label: string;
  /** Read out at once: a refusal from the server after Add */
  announce?: boolean;
  hint?: string;
  error?: string;
  progress?: string;
  children: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className={`team-field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        ...(error && { 'aria-invalid': true as const }),
        ...(described && { 'aria-describedby': described }),
      })}
      {(hint || progress) && (
        <small id={`${id}-hint`} className="team-hint">
          {hint}
          {progress && (
            <span className={`team-progress ${progress === 'Long enough' ? 'ok' : ''}`} aria-live="polite">
              {progress}
            </span>
          )}
        </small>
      )}
      {error && (
        <small id={`${id}-error`} className="team-error" role={announce ? 'alert' : undefined}>
          {error}
        </small>
      )}
    </div>
  );
}
