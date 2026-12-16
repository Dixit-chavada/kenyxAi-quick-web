import { ROLES, type Role } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Failure, Field, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useUser } from '../../lib/session.ts';
import { PageHeader } from '../../components/PageHeader.tsx';

export function Team() {
  const me = useUser();
  const users = useQuery({ queryKey: ['users'], queryFn: api.users });
  const update = useAction(({ id, ...patch }: { id: string; role?: Role; active?: boolean }) =>
    api.updateUser(id, patch),
  );
  const create = useAction((form: FormData) =>
    api.createUser({
      name: String(form.get('name')),
      email: String(form.get('email')),
      password: String(form.get('password')),
      role: form.get('role') as Role,
    }),
  );
  const roles: Record<Role, string> = {
    ADMIN: 'Administrator',
    REVIEWER: 'Reviewer',
    OPERATOR: 'Operator',
  };
  const options = ROLES.map((r) => (
    <option key={r} value={r}>
      {roles[r]}
    </option>
  ));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    create.mutate(new FormData(form), { onSuccess: () => form.reset() });
  };
  return (
    <>
      <PageHeader title="Team">
        <p className="muted">
          Operators record and see their own meetings. Reviewers see all meetings, approve and publish.
        </p>
      </PageHeader>
      <Failure error={users.error ?? update.error} />
      <ul className="rows people">
        {users.data?.map((u) => (
          <li key={u.id}>
            <p>
              <strong>{u.name}</strong>
              <small className="muted">{u.email}</small>
            </p>
            <select
              aria-label={`${u.name}: ${'role'}`}
              value={u.role}
              disabled={u.id === me.id || update.isPending}
              onChange={(e) => update.mutate({ id: u.id, role: e.target.value as Role })}
            >
              {options}
            </select>
            <button
              disabled={u.id === me.id || update.isPending}
              onClick={() => update.mutate({ id: u.id, active: !u.active })}
            >
              {u.active ? 'Disable' : 'Enable'}
            </button>
          </li>
        ))}
      </ul>
      <details>
        <summary>Add a person</summary>
        <form onSubmit={submit} className="grid">
          <Field label="Name">
            <input name="name" required maxLength={160} />
          </Field>
          <Field label="Email">
            <input name="email" type="email" required />
          </Field>
          <Field label="First password" hint="At least 10 characters">
            <input name="password" type="password" required minLength={10} autoComplete="new-password" />
          </Field>
          <Field label="Role">
            <select name="role" defaultValue="OPERATOR">
              {options}
            </select>
          </Field>
          <Failure error={create.error} />
          <button className="primary" disabled={create.isPending}>
            Add
          </button>
        </form>
      </details>
    </>
  );
}
