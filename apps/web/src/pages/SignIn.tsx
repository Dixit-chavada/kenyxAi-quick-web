import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Failure, Field, Spinner, useAction } from '../components/ui.tsx';
import { api } from '../lib/api.ts';

/**
 * Sign in, and "Create a new organization" only when public sign-up is on (ALLOW_SIGNUP, off by
 * default). `signup` is the /signup address: the new-organization form when sign-up is on, otherwise
 * a short note with the way back to Sign in.
 */
export function SignIn({ signup = false }: { signup?: boolean }) {
  const features = useQuery({ queryKey: ['features'], queryFn: api.features });
  const [create, setCreate] = useState(signup);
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
  if (signup && features.isPending) return <Spinner page />;
  // Off, or not known to be on: nothing to fill in.
  if (signup && !features.data?.signupOpen) return <SignupClosed />;
  return (
    // A plain, still page: no drawing or coloured light before signing in.
    <main className="signin">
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

function SignupClosed() {
  return (
    <main className="signin">
      <div className="headline">
        <h1>
          <img src="/icon-192.png" alt="KenyxAI" width={56} height={56} />
          <span>New organization</span>
        </h1>
      </div>
      <div className="box">
        <p>New organizations can't be created here. Ask your administrator to add you.</p>
        <Link className="button primary wide" to="/">
          Sign in
        </Link>
      </div>
    </main>
  );
}
