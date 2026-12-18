# KenyxAI: business conversations to websites

One shared microphone records a meeting with business owners, usually in Gujarati. When the recording
stops and the transcript is final, the server extracts each owner's facts and creates a separate English
website per owner. An administrator can switch on **Review the transcript before websites are made**
(`PATCH /api/settings`); then a person checks the transcript and nothing is generated before
**Submit & Generate Websites**. Either way, a reviewer approves a website before it is published.

If the transcript cannot be sent on by itself (nothing recognised, Claude not set up, text still in
Gujarati script), the meeting waits in review with the reason, and a person submits it.

The app and every generated website are in English. Speech may be Gujarati, Hindi, English or mixed.

## Start

Needs Node.js 22 or newer. No database is needed for development.

```sh
npm install
cp .env.example .env     # add the provider keys
npm run dev              # http://localhost:3000
```

There is no public sign-up. The sign-in page has no "Create a new organization" and the web app has no
sign-up form; `/signup` only says "New organizations can't be created here. Ask your administrator to add
you." with a link back to Sign in. In production (`APP_ENV=production` or `NODE_ENV=production`)
`POST /api/auth/signup` always answers 403 `SIGNUP_DISABLED` and creates nothing, even with
`ALLOW_SIGNUP=true` (the server logs a warning at startup that the setting is ignored). Outside
production `ALLOW_SIGNUP=true` opens only that API, which the automated tests use.

Create the first organization and its administrator from the command line:

```sh
npm run create-org -w @kenyx/api -- --org "Prime Engineering" --email owner@example.com --name "Ramesh Patel"
```

It asks for the password twice without showing it (at least 10 characters). Without a terminal it reads
the first line of piped input, or set `CREATE_ORG_PASSWORD` for that one command. Never put the password
on the command line; the command refuses `--password`. It uses the database in `.env`, refuses an email
or an organization name that already exists, and records `organization.created` in the audit log. With
the embedded development database, stop `npm run dev` first. Everyone else is added by an administrator
in Admin > Team.

Without keys you can record, save audio, type a transcript and mark owners. Transcription and images need `OPENAI_API_KEY`,
websites need `ANTHROPIC_API_KEY`. The admin panel says what is missing; the
app never substitutes invented results.

Text appears in the editor while people speak: the browser streams the microphone to this server, which
relays it to OpenAI Realtime transcription (`gpt-live-transcribe`), so the key never reaches the browser.
After Stop, only what live text missed is transcribed again from the saved recording. To try live
transcription with your key and a recording: `npm run live:check -w @kenyx/api -- path/to/audio.wav`
prints partial and final text with timings, never the key.

Gujarati and Hindi are shown, edited and submitted in English letters, the way people type them on a
phone: "Maru naam Ramesh Patel chhe. Ame CNC ane VMC machines banaviye chhiye." Each finished passage is
written out by Claude Haiku (`ANTHROPIC_API_KEY`; turn off with `LATIN_SCRIPT=false`); it is
transliterated, never translated. Words appear as they are said and change to English letters about a
second later. English words keep their spelling, numbers are written as digits (a phone number read
out digit by digit becomes one number), and "Next Business Owner" is kept. What was said is stored
unchanged as the original transcript. The websites are still written in English.

## Using it

1. Type a title if you like and press the microphone. Pressing it confirms that everyone present agrees to
   be recorded, as the notice beside it says.
2. Let the owners speak one after the other. **Say "Next Business Owner" between two owners**; the text is
   divided at this phrase.
3. Press the tick button where the microphone was to stop. The websites are made right away; with the
   review setting on, correct the text, check where each owner begins, and submit.
4. Review each website, then approve and publish it.

Each ready website has **Send on WhatsApp**: a panel shows the owner name, mobile number, company
name and the message. By default it opens WhatsApp with the message written in (a link that works
without sign-in for 7 days, or the public address once published). With the WhatsApp Business API set
up in `.env`, it is sent from your own WhatsApp Business number instead; see
[docs/whatsapp.md](docs/whatsapp.md).

**Quick lead** (link under the recorder, or `/leads/new`, signed in only): when every recorder is busy
at an expo, the owner or a team member says the name and mobile number into the big microphone
("Maru naam Ramesh Patel chhe, number…", in Gujarati, Hindi or English). The page shows the name and
number it heard, large, saves them by itself after a few seconds and goes on listening for the next person
until it is stopped; what it was not sure of is marked for a check. Typing is the fallback. The leads
saved last stand beside the microphone, newest first, and can be corrected, deleted or hidden there.
The voice note is kept privately with the lead, like meeting recordings. All leads are on **Leads** in
the admin panel, with play, Call, WhatsApp, Start interview and CSV export; see
[docs/leads.md](docs/leads.md).

Business owners see these screens only. Meetings with their exact steps and errors, renaming and deleting
meetings, retrying a failed transcription, publishing, the team and the system are in the admin panel at
`/admin`, reached through the account menu.

## Commands

| Command                                                          | What it does                                                                                        |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run check`                                                  | Format, lint, types, tests and build                                                                |
| `npm run test:e2e`                                               | Browser tests with a fake microphone (first: `npx playwright install chromium`), then `test:layout` |
| `npm run test:layout`                                            | Layout QA of generated websites: every design variant at four widths, about 3 minutes               |
| `npm run build` then `npm start`                                 | Built app on `PORT`, web interface included                                                         |
| `npm run start:worker`                                           | Separate background worker (needs `DATABASE_URL`)                                                   |
| `npm run db:generate`                                            | New migration after editing `apps/api/src/db/schema.ts`                                             |
| `npm run create-org -w @kenyx/api -- --org … --email … --name …` | New organization and its administrator (asks for the password)                                      |

The layout QA (`packages/site/qa`) renders a matrix of websites (each services style with the
other design choices rotating, short and long text, few and many items, with and without pictures,
plus saved real websites in `packages/site/qa/fixtures`) at 1440, 1024, 768 and 390 pixels with
reduced motion, and measures each page in the browser: no sideways scrolling, readable text in every
card, no tall empty cards, no clipped or overlapping text, no automatic hyphens in headings, and
marquees that stand still as a plain row unless they really overflow. Failing sections are saved as
pictures to `test-results/layout-qa/`. `QA_ONLY=<pattern>` runs some cases; `QA_SHOTS=<folder>` also
saves full pages.

The worker runs up to `WORKER_CONCURRENCY` jobs at once (default 3, 1 to 16), in the API or in each
separate worker process. Transcriptions go first and, with more than one slot, one slot is kept for them,
so the next customer's transcript is never stuck behind another customer's websites.
Each process makes up to `IMAGE_CONCURRENCY` images at once (default 4, 1 to 8), for all websites
together, and fewer for a while after the image provider answers "too many requests".

Set `TEST_DATABASE_URL` to run the API tests on a real PostgreSQL server instead of the embedded one.
The user needs the `CREATEDB` and `CREATEROLE` permissions; every test creates and drops its own database.

## Structure

- `apps/web`: React interface and recorder
- `apps/api`: HTTP API, job queue, providers, prompts, database
- `packages/shared`: types, owner segmentation, phone numbers, website schema
- `packages/site`: turns a validated website description into static HTML
- `e2e`: browser tests

See [docs/architecture.md](docs/architecture.md) and [docs/deployment.md](docs/deployment.md).
