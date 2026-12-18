# Deployment

1. **PostgreSQL.** Create a database and a user that owns it and has `CREATEROLE`. The first start creates the
   restricted role `kenyx_tenant` and applies migrations. The API and worker may start together.
2. **Storage.** Use S3-compatible storage with a private bucket, or one persistent disk shared by API and worker.
3. **Settings.** Fill `.env` from `.env.example`. With `APP_ENV=production` the server refuses to start
   without `DATABASE_URL`, a 32-character `AUTH_SECRET` and an `https` `APP_BASE_URL`.
4. **Run.** `npm ci && npm run build`, then `npm start`. For a separate worker set
   `RUN_WORKER_IN_API=false` and run `npm run start:worker`. Each worker runs `WORKER_CONCURRENCY`
   jobs at once (default 3); several worker processes may run side by side. A website job runs its
   images, demo and copy side by side, each holding one of its process's 10 database connections only
   for short database work, never during a provider call; work waits for a free connection, so keep
   the total number of slots moderate.
5. **Proxy.** Terminate HTTPS in front of it and set `TRUST_PROXY=true`. Allow request bodies of 12 MB.
   Browsers allow the microphone only over HTTPS (or localhost). The proxy must pass WebSocket upgrades
   on `/api/` (for nginx: `proxy_http_version 1.1`, `Upgrade` and `Connection` headers, and a read
   timeout above 60 s) and keep the `Origin` header, which must equal `APP_BASE_URL`.
6. **First user.** Public sign-up is permanently off in production: the web app has no "Create a new
   organization" link or form, `/signup` shows a short note, and with `APP_ENV=production` the sign-up
   API always answers 403 `SIGNUP_DISABLED`, even if `.env` still has `ALLOW_SIGNUP=true` (the server
   logs a warning that it is ignored; remove the line). Create the organization and its administrator
   on the server, with the production `.env` in place:

   ```sh
   npm run create-org -w @kenyx/api -- --org "Organization" --email admin@example.com --name "Admin name"
   # or, after npm run build, without tsx:
   node apps/api/dist/create-org-main.js --org "Organization" --email admin@example.com --name "Admin name"
   ```

   It asks for the password twice without showing it. In a script, pipe it in on standard input or set
   `CREATE_ORG_PASSWORD` for that one command; never pass it as an argument (`--password` is refused)
   and keep it out of shell history. It refuses an email or an organization name that already exists.
   Sign in, then add everyone else in Admin > Team.

7. **Check.** Open Admin: connected services must show all providers. Run one real meeting end to end.

## Before real clients

- Compare transcription providers on real Gujarati and mixed recordings, including names and phone numbers.
- Review privacy wording with someone qualified. Audio goes to the speech provider; transcript sections go to the text
  provider; business facts go to the image and research providers. Check each provider's retention and training terms.
- Set spending limits at every provider. Usage is listed under Admin.
- Back up the database and the bucket together, and test a restore. Backups outlive in-app deletion, so limit their age.

## Retention

Audio is removed after `RECORDING_RETENTION_DAYS` and transcripts after `TRANSCRIPT_RETENTION_DAYS`.
Administrators can delete audio, a business or a whole meeting at any time.
