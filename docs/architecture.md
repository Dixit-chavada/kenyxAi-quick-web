# Architecture

## Starting point

The repository was empty, so there was nothing to reuse. Chosen stack: TypeScript, React with Vite,
Fastify, PostgreSQL with Drizzle, and a job queue in PostgreSQL (no Redis to operate).

## Flow

1. **Record.** The browser uploads audio every 5 seconds, so a closed tab loses at most the last part.
   At the same time it streams the microphone to the API, which relays it to OpenAI Realtime
   transcription. Text appears in the editor while people speak (see Live text below).
2. **Transcribe.** After Stop, the saved recording is transcribed once more and replaces the live text,
   and people nearby are separated (see below). Where that gives nothing better, finished live text stays
   and only stretches it does not cover are transcribed. Long audio is cut at pauses.
3. **Review (optional).** With the organization setting `reviewBeforeGenerate` on, the text opens in
   a popup on the client screen (`CheckText.tsx`): each owner's text in a box of its own, the boundary
   and the words between two owners kept behind the boxes (`ownerParts.ts`), saved as a draft and sent
   with “Generate website”. The admin panel opens the whole review with audio and owner boundaries
   instead (`/meetings/:id?review=full`). Off (the default), the transcription job submits
   by itself when it finishes, through the same function, in the name of the person who stopped the
   recording, with the automatic owner split (audit `meeting.auto_submitted`, idempotency key per
   transcript version). If that is refused, the meeting stays in review with `autoSubmitBlocked`.
   No website AI runs before the transcript is final.
4. **Submit.** The transcript version is frozen and exactly one job is created (idempotency key).
5. **Process.** For each owner separately: extract facts with quotes, check every quote against the
   transcript, plan, create images, write content, check content, render a preview. Steps that do
   not need each other run side by side (see Speed below).
6. **Approve and publish.** Only reviewers and administrators. A published version stays fixed while a new
   one is prepared.

## Other voices around a meeting

A meeting has two or more people near the microphone, some of them soft or further away, so other voices
cannot be told apart by loudness without losing the owner's words; automatic gain also makes everybody in
the recording equally loud. Therefore:

- The recording is never cut, filtered or thrown away. The browser's noise suppression reduces noise, not
  people; automatic gain stays on, and `voiceIsolation`, which may keep only one voice, is not asked for.
- People nearby are therefore written into the transcript. Telling speech-to-text about them did not help
  in a trial with synthetic interviews (no bystander left out, phone digits came back as words), so its
  description of a meeting is unchanged.
- **After Stop** (`pipeline/fresh.ts`) the whole recording is transcribed again in pieces of up to five
  minutes, three at a time. Live turns end at pauses; in a crowd there are none, so live text breaks words and
  writes Gujarati as Hindi or English. A piece replaces its live text only when it is about as long and has
  every "Next Business Owner". A mobile number that lacks a digit is taken from the live text, which
  heard the same sound. Whenever the two hearings of an owner's contact number differ (that one, or two whole
  but different numbers) and reading it again does not settle it, it gets the flag `CHECK_HEARD_NUMBER`, "The number was heard differently twice.
  Please check it.", which blocks approval until a person confirms it. The transcript review says it too. A
  number heard the same both times is not marked, nor one that a person typed.
- **Then Claude marks the lines of people nearby** (`nearby-v1`), a person's lines always together. Clear ones
  (another trade, an announcement, small talk) are left out of the reviewed text; they stay in the original
  text and are stored with the label `nearby`. Doubtful ones stay and are named in the note of the review.
  An answer that would remove most of a meeting only marks.
- Each step has a time limit and may fail: then the live text is used as before. Text the operator corrected
  while recording is never replaced. Recordings without any live text take the older path, without the marks.
- OpenAI's diarization model was tried and not used: in a crowd it mixed up and translated speakers, took as
  long as half the recording, and ends on 26 February 2027. So was noise reduction of the live session: it
  removed some far voices, but also digits of the owner's phone number.
- A second separation is made when the text is understood (`extract-v9`): the owner is the person who answers the
  questions. Nothing is taken from others; announcements and small talk are left out. What a partner,
  relative or employee of the owner says about the business counts (confidence `medium`), and a second
  business of the owner goes into the products with its name. Somebody with a business of their own is never
  mixed in, only noted (`UNASSIGNED`, `MULTIPLE_OWNERS`), as they may be the next owner.
- While recording, "Noisy here. Hold the phone closer." stands in the place of the sound display when the
  surroundings are about as loud as the voices (`recorder/surroundings.ts`). It only shows; recording goes on.
- A contact number is read in every spelling of spoken digits (`plainDigits` in `packages/shared`, shared with
  quick leads). One that is incomplete or too long is kept as said, without a number to call, and another
  mobile number in the same section is flagged (`CHECK_CONTACT`). Flags block approval until a person
  confirms; the draft website is made meanwhile.

## What was not heard clearly

Record, transcribe, understand, read unclear places again, ask a person, then make the website
(`pipeline/unclear.ts`).

- **Found** beside the extraction (`unclear-v1`, no added delay): the owner's name, number, business name, what
  they do, or a statement that makes no sense or differs strongly from the live text. At most a few per
  owner; ordinary small errors are not listed. A number that was heard differently twice, or is incomplete,
  is found by code.
- **Read again** once, within 75 seconds: the whole turn, and only the place, slowed down. A reading counts
  when the live text (another model) and a new reading agree and nothing else has as many votes, or when all
  three readings of the recording's model agree. That model repeats its own mishearing, so two of it are not
  enough. Numbers are compared by code; two different whole numbers are never settled, none is completed, and
  one that belongs to somebody else is never put in the owner's place. Anything else, a failure too, is asked.
- **Asked** in the popup "Please check what we heard", on the meeting screen: the heard text to correct, what else
  was heard, and only that part of the audio (`GET /api/recordings/:id/clip`), without it once the audio is gone.
  It stays open to the team from the meeting's row and the admin meeting page.
- **Held**: only an owner with a doubtful name, number, business name or trade waits (`flags[].ask.hold`); the
  other owners and clear interviews go on by themselves. "Save and continue" or "Leave as heard" makes the
  website. Left as heard, the warning stays and blocks approval.
- **Corrections** never rewrite the submitted transcript, which the database protects. They are kept beside it, on
  the owner's part (`owner_sections.corrections`, with who made them), and applied wherever the text is read and
  in a later version. Names and numbers change only their field. After a corrected statement the details are read
  once more (`pipeline/details.ts`), except those a person typed. A value a person confirmed is not asked again.

Correcting the text on the results screen (`services/rewrite.ts`, `POST /api/businesses/:id/rewrite`,
`components/EditText.tsx`): one button per business opens this owner's text and the details found in it.

- Only what was changed is sent. The new text is one more entry in `owner_sections.corrections` (`text`,
  with the details typed at the same time in `fields`), saved in one transaction with the WEBSITE job.
- The job reads the details again from that text (`refreshDetails`). A detail typed by a person wins, unless
  its words are gone from the text; a name changes only when another one stands there now.
- The number is compared by code (`numberNow`): the one new number in place of the known one is taken, an
  incomplete one is refused, anything else leaves the known number.
- It is the same business and website with a new version. The current version, what is published and links
  already sent (each is for one version) stay. After a failure the edit is kept and the card offers a new try.

## Products the owner did not name

Owners rarely name every product. When the facts name fewer than ten real products, the content
prompt (`content-v15`) fills the catalog with typical products of the trade, ten to twelve items in
all, each marked `suggested` and listed for the reviewer. Code enforces it: the owner's products
first, at most 11 suggested products per website (services keep their limit of 8), none when the
owner named ten or more, no `details` (pack sizes, prices) on a suggested product, never "our" or
"we" in its description. A group name such as "Milk products", "Dairy items" or "All types of
jewellery" (`isProductGroup`) is never a product card, contact-card chip or footer offering; it can
be a category. On the site, a catalog with suggested products says "Ask us which of these are
available.", and their WhatsApp and call actions ask whether the product is available.

The minimum is enforced (`pipeline/offers.ts`). `offerRule` tells from the facts whether a business
sells or makes goods (at least 10 different products) or offers services (at least 6); when the facts
do not tell, nothing is enforced. Too few is a problem for the one repair by the AI; whatever is then
still missing is added in code from the list of the trade (`trade-products.ts`, `complete-offers.ts`),
marked as suggested. The same step lists every product once ("Bolts" and "Nut bolts" are one,
`packages/shared/src/products.ts`), adds products the facts name and the copy forgot, fills a short
featured row and replaces a filler heading with real categories. An owner who said they sell only
certain things (`saysOnly`, read from the facts and their quotes) gets no suggested products. When the
trade is unknown and the list stays short, the operator gets a warning.

Call-to-action bands and the footer read the whole list (`packages/site/src/offers.ts`) when a page is
drawn, so older websites get it too: never fewer than three names, "What we offer" only over the
owner's own, otherwise "Ask us about", and a button to the list. Product cards without a photo show the
drawing of the product they name (`goods.tsx`), or a neutral box when none is sure.

Product photos: once the copy is checked, each catalog product gets a 4:3 photo in one fixed studio
style (`product-image-v1`, prompt written in code from the checked title, category and first
sentence), up to `PRODUCT_IMAGE_MAX` (default 16, a full catalog) different products per website, in the order a
visitor meets them; a product shown twice shares one photo. Products of an older website
that never got one are made with "Make the photos". Only for trades that sell goods, never
for services firms or product ideas, and only with an image provider: without one nothing changes.
A failed photo is a warning and leaves that card with its icon; picture cards are used when more than
half of a catalog's products have a picture.

## Details nobody said

Extraction (`extract-v9`) reads what the business does from every clue when the owner did not name
the trade (goods, machines, customers, how the work runs), quoted and marked `medium` or `low` like
any fact; names, products, numbers, places and prices are never made up this way. A website needs
only what the business sells, makes or does (`missingDetails`: a description, a product or a trade).
The name is not needed (a name made of facts is used, as the trade alone when no owner or place was
said, flagged until confirmed), and neither is a phone number. A section about a business (its name,
customers, workings, history, a plan or software to run it) without that detail is kept: its business
is saved without a website, and the meeting screen asks the person who ran it only for what is
missing (`POST /api/businesses/:id/details`). The answer is stored as an `operator_edit` fact, and the
website, with demo software when the owner needs it, is then made. Only a section with nothing about a
business is skipped; when every section is, the meeting screen says why and offers to edit the text.

## Demo software

Extraction (`extract-v9`) also reads whether the owner needs software to run the business: quoted
evidence, checked against the owner's section like every fact, gives `businesses.software`
(`need`: `website`, `software` or `both`, default `website`). An owner's plain wish for something to
manage the business with ("management mate website joie chhe") is also read in code
(`management-need.ts`) and gives `both`, unless they want only a website. Only the team sees it, on the business
page, where a reviewer can change it. For `software` or `both`, a separate structured call
(`demo-v4`, operation `demo_app`) starts as soon as the facts are known, runs beside the plan, the
pictures and the copy, is joined into the same website version, and returns a demo admin panel:
three to six business menus built from fixed blocks (KPIs, line, bar and donut charts, tables,
status boards, kanban, schedule, timeline, progress, details, forms) with sample data only. The
prompt gets the modules such a trade normally needs (`trade-modules.ts`: one list per trade, a
general one when the trade is unsure), after what the owner asked for; a module the answer still
lacks is added in code with sample rows while there is room, without another AI call. Code
fixes the sidebar (Dashboard first, Reports and Settings last), validates every block and stores the
result as `demo_app` in the website version. A failed demo is a warning; the website is never
affected. The pages are static HTML with inline SVG charts and one stylesheet
(`/site-assets/app.css`), no scripts, the same CSP as sites, `noindex`, at
`/api/websites/:id/preview/app/:page`, `/sites/:slug/app/:page` and `/s/:token/app/:page`. The
requirement document (problem, modules, roles, priorities, nice to have) is kept with the business
and downloads as Markdown from the business page.

The need is read again at every generation (`pipeline/software.ts`): from the corrected text after an edit, and
from the stored reading for a business made before its text asked for software. A person's choice stays, except
that a request newly written into the text comes after "website only". When a new demo fails, the one of the
version before is kept; each version logs one line with the need and the outcome. On the results card
`demoMissing` offers "Make demo software" (`POST /api/businesses/:id/make-demo`), which leaves the website as it is.

## Gujarati in, English out

- The transcript and the quotes stay as spoken.
- Values are written in English. Names are transliterated, never translated, and flagged
  for a person to confirm the spelling.
- The content check rejects Gujarati and Hindi script in website text: one repair round, then removal.

## Rules enforced in code, not only in prompts

- A fact is kept only if its quote is in that owner's section.
- Phone digits come from the transcript. A missing number is `null`, and a number is public only if someone allows it.
- Numbers, awards, certificates, history, guarantees and superlatives need a supporting fact. A time of
  day counts as supported when the facts state the same time in any form ("6 AM" for "six in the
  morning", "6 pm" for "18:00", "9:30" for "half past nine"); other numbers must appear as digits.
- One owner's request never contains another owner's section.
- The AI returns structured data. Trusted components render it; generated sites contain no scripts.

## Speed

A website with demo software used to take about five minutes, mostly waiting for one step after
another. Now:

- **Pictures beside the copy.** The plan's pictures need only the plan, so they are made while the
  content is written. Product photos are made together once the copy is checked. At most
  `IMAGE_CONCURRENCY` images (default 4, 1 to 8) are made at once per worker process, for all
  websites together; a "too many requests" answer (HTTP 429) halves that number for a while (it grows
  back after successes) and the image is tried again after a few seconds. Each image is still made at
  most once per job, and a failed one is still a warning, never a failed website.
- **Demo beside the website.** The demo software starts as soon as the facts are known and is joined
  at the final save. A job that fails waits for work it started before it ends, so nothing writes
  for a failed job and a retry finds the stored results.
- **Cheaper checks.** When the content checks find problems, code first fixes what needs no writing
  and changes nothing the website says (`pipeline/repair.ts`): a sentence repeated in a second
  section is removed there, a question wrongly marked as added is unmarked when it cites a fact, a
  third call-to-action band and questions beyond ten are dropped, details of an added product are
  cleared. Each fix is kept only when the checks then find fewer problems and none they did not
  find before; the checks themselves are as strict as ever. What is left goes back to Claude once:
  only the sections the problems are in (and the page's SEO texts when they are named) when every
  problem can be placed in one section and they are at most half of the website, otherwise the whole
  website as before. An answer that does not fit those sections is replaced by the full repair.

## Tenant isolation

Requests run under a PostgreSQL role restricted by row-level security to the tenant of the signed-in user.
Queries filter by tenant as well. The tenant never comes from the client. Operators see only their own meetings
and the quick leads they saved ([leads.md](leads.md)); nothing about leads is public.

## API differences from the specification

| Specification                                    | Here                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `recordings/upload-init`                         | `POST /api/meeting-sessions/:id/start` returns the `recordingId`                                       |
| `GET /api/recordings/:id/status`                 | part of `GET /api/meeting-sessions/:id`                                                                |
| `owner-boundaries`                               | `sections` in `PATCH /api/meeting-sessions/:id/transcript`, saved together with the text they refer to |
| `QUEUE_PROVIDER`, `REDIS_URL`                    | not used; the queue is in PostgreSQL                                                                   |
| `API_BASE_URL`, `OBJECT_STORAGE_PUBLIC_BASE_URL` | not used; one origin, and private files always pass an access check                                    |

## Job queue

Jobs live in `processing_jobs`. A worker runs `WORKER_CONCURRENCY` slots (default 3). Each slot claims
one due job with `FOR UPDATE SKIP LOCKED`, so no job runs twice, also with several worker processes.

- **Priority.** Transcriptions (seconds, a person is waiting) are claimed before meeting, website and
  image jobs (minutes); otherwise the oldest first. With more than one slot, the first slot takes only
  transcriptions, so one is never stuck behind long jobs even when every other slot is busy.
- **Leases.** A claimed job has a lease (60 s), renewed every 20 s while it runs. A job whose worker
  died is claimed again once its lease runs out. A worker whose renewal finds the job no longer its
  own (cancelled, or taken over) stops it at the next step. Cancelling a recording fails its
  transcription job and the meeting state machine refuses any later change by that job.
- **Stopping** claims nothing new and waits for the running jobs.
- **Transactions** hold only database work, never a provider call. The embedded database (one
  connection) runs them one after another, so concurrent jobs are safe there as well; only their
  provider calls overlap. Provider retries back off per call, with jitter.
- **Website designs** are chosen and stored in one transaction under a lock per organization, so
  websites generated at the same time (owners of one meeting, or two meetings) each see the designs
  chosen before them and differ.

## Known limits

- One microphone cannot identify speakers reliably. Owners are separated by "Next Business Owner" and by
  the operator. People talking at once can make words unusable.
- Recognition quality for Gujarati names and numbers depends on the provider; test it with real recordings.
- Sites are published at `/sites/<name>`. Custom domains need a reverse proxy rule.
- Owners have no login of their own.

## Live text

Browser → API → OpenAI, over WebSockets (`GET /api/meeting-sessions/:id/live`). The OpenAI key stays
on the server, the page connects only to its own origin, and usage is metered per tenant.

- **Browser** (`apps/web/src/recorder`): an AudioWorklet taps the one microphone that is also being
  recorded; `stream.ts` sends 100 ms frames of 24 kHz mono PCM16, each with its position in the
  recording, and keeps them until the server reports them saved, so a reconnect resends only what is
  missing (bounded to 60 s; older audio is left to the saved recording). `live-text.ts` merges text
  into the editor: a partial replaces its own earlier partial, a final replaces its partial once,
  turns stay in spoken order, and words the operator edited are never overwritten.
- **API** (`apps/api/src/live`): `hub.ts` accepts one connection per recording after checking the
  session cookie, the exact Origin, tenant, role and that the meeting is recording; it limits frame
  size, rate and duration and closes on sign-out or Stop. `turns.ts` cuts the stream into turns at
  pauses (the model has no voice activity detection, so the client commits each turn). `session.ts`
  relays turns to OpenAI, matches events by item id and commit order, stores each final as it
  arrives, reconnects with backoff, replaces the provider session before its 60-minute limit
  between two turns, and on Stop waits a bounded time for the last finals.
- **Gaps.** Every stored turn records which stretch of the recording it accounts for. After Stop the
  transcription job sends the whole recording to OpenAI file transcription (`gpt-transcribe`); stretches where
  that is not used and live text is missing are sent once more, so nothing lost by an interruption is missing.
- No research, image or website-writing call happens before the transcript is final and submitted
  (by a person, or by the server when the review setting is off). Claude Haiku writes finished
  passages in English letters during recording; that is the only model call before then.

## Languages of the client pages

The start page, meetings, results, the call back page (Quick lead) and sign-in are in **English, Gujarati or Hindi**, chosen in
the top bar (`components/LanguageMenu.tsx`) and kept on the device (`kenyx.language`); English is the default.

- The texts are in `apps/web/src/i18n`: `en.ts` has every key, `gu.ts` and `hi.ts` are typed against it, so a
  missing line fails the typecheck. Components read them with `useT()`; a change is drawn at once.
- Errors of the server are translated by their **code** (`errors` in each file; `errorText` in `lib/api.ts`). A code
  without a line says only that it did not work; English shows the server's own message. Notes the server stores
  about a recording have no code, so the other languages only ask to check the text.
- Always in English: the admin panel (`AlwaysEnglish` in `App.tsx`), generated websites, the WhatsApp message, and
  what people said or typed. The choice never reaches speech recognition.
- Fonts: Anek Latin, Gujarati and Devanagari, served from here; the browser loads a script only when it is shown.
