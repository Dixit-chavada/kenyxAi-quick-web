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
6. **First user.** Public sign-up is off by default (`ALLOW_SIGNUP` empty or `false`: no "Create a new
   organization" link, `/signup` shows a short note, the sign-up API answers 403 `SIGNUP_DISABLED`).
   Set `ALLOW_SIGNUP=true`, restart, create the organization, then set it back to `false` and restart.
   Add everyone else in Admin > Team.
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
