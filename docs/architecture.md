# Architecture

## Starting point

The repository was empty, so there was nothing to reuse. Chosen stack: TypeScript, React with Vite,
Fastify, PostgreSQL with Drizzle, and a job queue in PostgreSQL (no Redis to operate).

## Flow

1. **Record.** The browser uploads audio every 5 seconds, so a closed tab loses at most the last part.
   At the same time it streams the microphone to the API, which relays it to OpenAI Realtime
   transcription. Text appears in the editor while people speak (see Live text below).
2. **Transcribe.** After Stop, finished live text is kept as the original transcript. Only stretches
   the live text does not cover are transcribed from the saved recording, or all of it when live text
   was not available. Long audio is cut at pauses.
3. **Review (optional).** With the organization setting `reviewBeforeGenerate` on, the operator
   corrects text and owner boundaries and submits. Off (the default), the transcription job submits
   by itself when it finishes, through the same function, in the name of the person who stopped the
   recording, with the automatic owner split (audit `meeting.auto_submitted`, idempotency key per
   transcript version). If that is refused, the meeting stays in review with `autoSubmitBlocked`.
   No website AI runs before the transcript is final.
4. **Submit.** The transcript version is frozen and exactly one job is created (idempotency key).
5. **Process.** For each owner separately: extract facts with quotes, check every quote against the
   transcript, plan, create images, write content, check content, render a preview.
6. **Approve and publish.** Only reviewers and administrators. A published version stays fixed while a new
   one is prepared.

## Gujarati in, English out

- The transcript and the quotes stay as spoken.
- Values are written in English. Names are transliterated, never translated, and flagged
  for a person to confirm the spelling.
- The content check rejects Gujarati and Hindi script in website text: one repair round, then removal.

## Rules enforced in code, not only in prompts

- A fact is kept only if its quote is in that owner's section.
- Phone digits come from the transcript. A missing number is `null`, and a number is public only if someone allows it.
- Numbers, awards, certificates, history, guarantees and superlatives need a supporting fact.
- One owner's request never contains another owner's section.
- The AI returns structured data. Trusted components render it; generated sites contain no scripts.

## Tenant isolation

Requests run under a PostgreSQL role restricted by row-level security to the tenant of the signed-in user.
Queries filter by tenant as well. The tenant never comes from the client. Operators see only their own meetings.

## API differences from the specification

| Specification                                    | Here                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `recordings/upload-init`                         | `POST /api/meeting-sessions/:id/start` returns the `recordingId`                                       |
| `GET /api/recordings/:id/status`                 | part of `GET /api/meeting-sessions/:id`                                                                |
| `owner-boundaries`                               | `sections` in `PATCH /api/meeting-sessions/:id/transcript`, saved together with the text they refer to |
| `QUEUE_PROVIDER`, `REDIS_URL`                    | not used; the queue is in PostgreSQL                                                                   |
| `API_BASE_URL`, `OBJECT_STORAGE_PUBLIC_BASE_URL` | not used; one origin, and private files always pass an access check                                    |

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
  transcription job sends only uncovered stretches to OpenAI file transcription (`gpt-transcribe`), so nothing is
  transcribed twice and nothing lost by an interruption is missing from the review.
- No research, image or website-writing call happens before the transcript is final and submitted
  (by a person, or by the server when the review setting is off). Claude Haiku writes finished
  passages in English letters during recording; that is the only model call before then.
