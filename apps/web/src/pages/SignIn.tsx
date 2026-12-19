import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LanguageMenu } from '../components/LanguageMenu.tsx';
import { Failure, Field, useAction } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { api } from '../lib/api.ts';

/**
 * Sign in only. New organizations are never created in the browser: an administrator adds people in
 * Team, and the first organization of a deployment is made with `npm run create-org`. `signup` is the
 * old /signup address, kept for bookmarks: a short note with the way back to Sign in.
 */
export function SignIn({ signup = false }: { signup?: boolean }) {
  const t = useT();
  const submit = useAction((form: FormData) =>
    api.logIn({ email: String(form.get('email') ?? ''), password: String(form.get('password') ?? '') }),
  );
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submit.mutate(new FormData(e.currentTarget));
  };
  if (signup) return <SignupClosed />;
  return (
    // A plain, still page: no drawing or coloured light before signing in.
    <main className="signin">
      <div className="signin-language">
        <LanguageMenu />
      </div>
      <div className="headline">
        <h1>
          <img src="/icon-192.png" alt="KenyxAI" width={56} height={56} />
          <span>{t.signIn.title}</span>
        </h1>
      </div>
      <div className="box">
        <form onSubmit={onSubmit}>
          <Field label={t.signIn.email}>
            <input name="email" type="email" required autoComplete="username" />
          </Field>
          <Field label={t.signIn.password}>
            <input name="password" type="password" required autoComplete="current-password" />
          </Field>
          <Failure error={submit.error} />
          <button className="primary wide" disabled={submit.isPending}>
            {t.signIn.title}
          </button>
        </form>
      </div>
    </main>
  );
}

function SignupClosed() {
  const t = useT();
  return (
    <main className="signin">
      <div className="signin-language">
        <LanguageMenu />
      </div>
      <div className="headline">
        <h1>
          <img src="/icon-192.png" alt="KenyxAI" width={56} height={56} />
          <span>{t.signIn.newOrganization}</span>
        </h1>
      </div>
      <div className="box">
        <p>{t.signIn.closed}</p>
        <Link className="button primary wide" to="/">
          {t.signIn.title}
        </Link>
      </div>
    </main>
  );
}
