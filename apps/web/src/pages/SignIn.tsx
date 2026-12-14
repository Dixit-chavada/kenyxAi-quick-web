import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Aurora, Backdrop } from '../components/Backdrop.tsx';
import { Failure, Field, useAction } from '../components/ui.tsx';
import { api } from '../lib/api.ts';

export function SignIn() {
  const features = useQuery({ queryKey: ['features'], queryFn: api.features });
  const [create, setCreate] = useState(false);
  const submit = useAction((form: FormData) => {
    const v = (k: string) => String(form.get(k) ?? '');
    const login = { email: v('email'), password: v('password') };
    return create
      ? api.signUp({ ...login, organization: v('organization'), name: v('name') })
      : api.logIn(login);
  });
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submit.mutate(new FormData(e.currentTarget));
  };
  return (
    <main className="signin">
      <Aurora />
      <Backdrop mood="calm" />
      <div className="headline">
        <h1>
          <img src="/icon-192.png" alt="KenyxAI" width={56} height={56} />
          <span>{create ? 'Create your organization' : 'Sign in'}</span>
        </h1>
      </div>
      <div className="box">
        <form onSubmit={onSubmit}>
          {create && (
            <>
              <Field label="Organization">
                <input name="organization" required maxLength={160} autoComplete="organization" />
              </Field>
              <Field label="Your name">
                <input name="name" required maxLength={160} autoComplete="name" />
              </Field>
            </>
          )}
          <Field label="Email">
            <input name="email" type="email" required autoComplete="username" />
          </Field>
          <Field label="Password" hint={create ? 'At least 10 characters' : undefined}>
            <input
              name="password"
              type="password"
              required
              minLength={create ? 10 : undefined}
              autoComplete={create ? 'new-password' : 'current-password'}
            />
          </Field>
          <Failure error={submit.error} />
          <button className="primary wide" disabled={submit.isPending}>
            {create ? 'Create organization' : 'Sign in'}
          </button>
        </form>
      </div>
      {features.data?.signupOpen && (
        <button className="link" onClick={() => setCreate(!create)}>
          {create ? 'I already have an account' : 'Create a new organization'}
        </button>
      )}
    </main>
  );
}
