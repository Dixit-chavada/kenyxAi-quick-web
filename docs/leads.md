# Quick leads

At an expo many business owners come by, but only a few recorders are available. When all of them are
busy, the team saves **only the owner's name and mobile number**, by voice, so the owner can be called
back. Everything here is for signed-in team members, with one exception: the organization's **Quick
lead link** (below), which opens the quick page without signing in and can only save leads.

## Where

| Who                 | Page                      | What                                                                      |
| ------------------- | ------------------------- | ------------------------------------------------------------------------- |
| Any signed-in role  | `/leads/new` (Quick lead) | Big microphone → name and number heard, Save / Record again; Type instead |
| Any signed-in role  | `/admin/leads`            | New / Contacted / Interviewed / All, search, event, play, CSV, actions    |
| Administrators      | `/admin/leads`            | Quick lead link panel: Create, Copy link, Open, Rotate, Disable           |
| Anyone with link    | `/q/<token>`              | The quick page without signing in: voice or typed, ×; nothing else        |
| A remembered device | `/leads/new`              | The same page as the link, without the token in the address (below)       |

Operators see the leads they saved; reviewers and administrators see every lead of the organization
(the same rule as meetings). The quick page asks for no event: leads saved there have none, and an
event remembered on the device by an older version (`kenyx.lead-event`) is cleared and never sent. The
API still takes an optional `event`, and **Leads** shows the event of older leads (the event filter only
when some lead has one). The header of the quick page has only the logo (it leads home): no **New
meeting** and no account menu; every other client page keeps both.

## Voice first

1. Tap the microphone and say the name and number, in Gujarati, Hindi, English or a mix:
   "Maru naam Ramesh Patel chhe, mobile number nav aath saat chha…". One tap is enough for many people
   in a row: the page notices by itself when somebody close speaks and when they are done (below).
2. `POST /api/leads/voice` checks the audio (format, size, length up to 30 seconds), stores it privately
   and transcribes it with the speech-to-text service of meetings (`OPENAI_API_KEY`).
3. The number is read by fixed rules (below). Only the **name** is asked of the text AI
   (`ANTHROPIC_API_KEY`, a one-line task: the name in English letters, or null); a name it gives in
   Gujarati or Devanagari script is written in English letters. Without it the name is taken after
   "my name is / maru naam / mera naam / naam / I am", or from the words before the number.
4. The page shows the name and the number (`+91 98765 43210`) large; listening waits meanwhile. A number that is not a complete
   mobile number is marked **check** and opened for typing. **Edit** fixes either field by typing,
   **Record again** starts over, **Save** saves it. Nothing is saved before Save.
5. After saving: a small green confirmation in the card, "Saved successfully · Name and number saved."
   (amber, "Already saved · This number is already in your leads.", for a number saved before; the
   Quick lead link never says a number was known), for about four seconds or until the next recording
   starts, and the page listens for the next person by itself (or the typed form is ready). It never shows the name or number, and there is no list of saved leads on the page: the
   phone may be handed around at an expo. Saved leads are on **Leads**.

What the microphone shows (`components/VoiceViz.tsx`): at rest it breathes, with slow rings spreading
from it. While listening a waveform of 28 bars and red rings follow the loudness of the microphone
(Web Audio `AnalyserNode` on the same stream, read each animation frame and let go on stop, Cancel and
leaving the page; nothing of it is recorded or sent); the bars are brighter while somebody close is
heard ("Hearing you…"). After stop a wave runs across the bars with "Recognising…"; what was heard
comes in with a check. With reduced motion the bars stay still and there are no rings. Every state
keeps the same size, so nothing moves.

### Listening hands-free (`lib/voiceLead.ts`)

- A clip ends after a pause of 1.6 seconds (longer than between the groups of a number) or after 22
  seconds, and is recognised while the page goes on listening.
- Only a name, or only a number: it is shown and kept, and the page asks for the other part. The two
  are put together only when each was said alone and within 20 seconds, and the card then says "said
  separately" to be checked. Somebody who says both is always taken alone. Digits are never joined: part
  of a number is asked for again. A number alone is shown after 8 seconds; a name alone is dropped
  after 20.
- Listening waits while something is on the screen to be checked (the track is disabled, the microphone
  is not asked for again) and goes on after Save, Record again or Discard.
- Tapping the microphone finishes: what was said so far is recognised. Cancel, ×, Type instead, leaving
  the page and a hidden tab stop it and let the microphone go. It also stops after 3 minutes in which
  nobody close spoke, and after 5 clips in a row without a name or number.
- Notes without a use are removed at once (`DELETE …/voice/:noteId`). The page sends at most 16 voice notes
  a minute signed in and 8 through the link; past that, or when the server says 429, it says "One
  moment" and sends the same clip later.
- Speech of 8 seconds or more without a name or number (somebody describing their business) gives "Please
  say only your name and mobile number", and listening goes on.
- What went wrong is said apart: no sound from the microphone, nobody close, nothing clear, words without
  a name or number, part of a number, the microphone blocked or taken, no connection, voice not
  available. After a failure voice can be tried again a minute later.

### Only the person close to the phone (`lib/speechGate.ts`)

The microphone is asked for mono, noise suppression, echo cancellation, `voiceIsolation` where it exists,
and **no automatic gain**: gain lifts distant voices in a quiet gap. A browser that refuses gets
`audio: true`. The samples stay in the page (`clip-worklet.js`). Every 20 ms the loudness and whether
the sound has a pitch are measured; the surroundings are a low percentile of the last 8 seconds. A clip
opens only for a voice at least 7 dB above them, not below −40 dB of full scale, and not much quieter (11 dB)
than the person heard just before. It is kept open only by sound near that person's own loudness.
What is sent is a 16 kHz WAV from just before their first word to just after the last, with what is
between their words turned down and brought to an even loudness. A voice that is there but too faint
gives "Hold the phone closer". On a microphone that is set low, a clear voice is accepted after about six
seconds of it. Silence and the crowd are never sent or stored.

No software can tell apart two people who speak equally loud right beside the phone, and in a quiet
place somebody a metre or two away may be taken when nobody closer has spoken. Two different numbers or
people in one clip are marked on the card (`several`).

The Mobile number field (typed form and **Edit**) is masked: `+91` is shown fixed in front, only
digits are taken, shown as `98765 43210`, ten at most. A pasted, filled-in or heard number loses its
spaces, dashes and brackets and a leading `+91`, `0091`, `91` (twelve digits) or `0`; what does not
fit is left out. **Save** needs ten digits starting 6–9, otherwise it says "Enter a 10-digit mobile
number". The number is sent as `98765 43210`, which the server reads as before.

× in the corner of the card never leaves the page: it clears the card and shows the microphone at rest
("Tap and say the name and mobile number", **Type instead**). It is not shown on the microphone at
rest, where there is nothing to close; Esc does nothing there either. It does so at once when nothing
would be lost, otherwise after "Discard this lead?" (**Keep editing** / **Discard**). Discard removes a
voice note not saved with a lead at once (`DELETE /api/leads/voice/:noteId`). Esc does the same as ×.
This is the same signed in, through the link and on a remembered device. When voice is not available,
the microphone is still shown after ×; tapping it shows the typed form with "Voice is not available
right now, please type." While listening, **× Cancel** (or Esc) stops the microphone
and throws away what is not on the card yet. **Discard** under what was heard removes that note and
returns to the microphone.

When speech-to-text is not set up, or fails (for example no credit), the page says "Voice is not
available right now, please type." and shows the typed form. **Type instead** opens the same form at
any time.

## Recognition

- **Mobile number** (`recognizeMobile` in `packages/shared/src/phone.ts`): spaces, dashes, brackets and
  dots are ignored; `+91`, `91`, `0091` and a leading `0` are accepted; 10 digits starting with 6–9
  become `+91XXXXXXXXXX`. Spoken digits in English, Gujarati and Hindi, as words or in script ("nine
  eight", "nav aath", "chha", "shunya", "નવ આઠ", "नौ आठ"), "double five" and "triple nine" are read
  too, and so are Gujarati and Devanagari numerals. Words that are also ordinary words ("be", "do",
  "oh", "sat") count only inside a number. Anything else is kept exactly as heard or typed, with
  `phone_check` set, and is never completed or repaired. Two numbers in one entry are marked for a
  check as well; the same number said twice is one number. Digit words that speech recognition wrote as one
  ("છત્રણ" for "છ ત્રણ") are read inside a number. English digits said inside Gujarati or Hindi are read in every
  spelling recognition gives them ("નાઇન એઇટ", "नाइन एट", "nain et"); words that are also ordinary ones ("for",
  "tu", "et") only inside a number. Eleven digits, or ten that are no mobile number, are never cut or
  repaired: the number is asked for again, and the card says what was heard. The name of a business
  ("company name is …") is never taken as the person's name.
- **Name** (`cleanName` in `packages/shared/src/leads.ts`): only letters, spaces, dots, hyphens and
  apostrophes; spaces collapsed; Latin words in Title Case (initials such as "R.K." and "RK" stay).
  A typed name in Gujarati or Devanagari script is written in English letters by the transliteration
  service used for transcripts (`LATIN_SCRIPT`) when it answers within a few seconds; otherwise it is
  kept as typed.
- **Duplicates**: one lead per recognised number in an organization (`leads_one_per_phone`). Saving a
  number again answers "Already saved" and fills the name (and voice note) only if it had none.

## The voice note

The audio of every voice note is kept in the private file storage of meeting recordings (`DATA_DIR`
or S3, key `<tenant>/lead-notes/<id>`), never public, in `lead_voice_notes` with its length and the
text that was heard. Saving the lead links it (`leads.voice_note_id`); when speech-to-text failed, the
note goes with the lead typed next. On **Leads**, ▶ plays it (`GET /api/leads/:id/audio`, the same
access as the lead, `no-store`, nothing downloaded before play, one at a time) and **What was heard**
shows the text. Starting an interview leaves it with the lead.

The audio is deleted:

- after `RECORDING_RETENTION_DAYS` (30 by default) by the retention sweep of recordings; the lead stays,
  without audio;
- a day after recording when it was never saved as a lead;
- at once when the lead is deleted.

## The Quick lead link

An administrator makes the link on **Leads** (panel "Quick lead link"): `<APP_BASE_URL>/q/<token>`,
43 characters derived with `AUTH_SECRET` from a random 256-bit seed; only a SHA-256 hash of the token
is stored (`quick_lead_links`), so the same link can be copied again. **Rotate** makes a new link and
stops the old one at once; **Disable** stops it. A link that does not work (never made, rotated or
disabled) shows only "This link is no longer active."

The page shows the organization's name and the quick page — voice first, Type instead, × — and
nothing else: no navigation, no account, no leads. Through the link:

- the token is checked on every request; answers are `no-store` and `noindex`;
- leads are saved in the link's organization with `created_by` null and `via_link` true; the answer
  is only what was sent, tidied — never a lead saved before, not even whether the number was known;
- limits: per address 10 voice notes and 20 saves a minute, per link 30 voice notes and 120 saves a
  minute; voice notes as above (30 seconds, 3 MB, decoded); at most `QUICK_LEAD_DAILY_VOICE_LIMIT`
  (300 by default) voice notes per link in 24 hours, counted from the audit trail, so discarding does
  not give one back; beyond it voice answers 429 `VOICE_LIMIT` and the page offers typing;
- a hidden field (`website`) that people leave empty: when filled, nothing is saved;
- the CSRF rule of the API holds (the page is the application's own, from its origin).

Reviewers and administrators see these leads ("· Quick lead link" in the row). Operators see only the
leads they saved themselves (the existing rule), so not these.

### A remembered device: `/leads/new` without signing in

Opening a working link (`GET /api/quick/:token`) remembers the device: the answer sets the cookie
`kenyx_ql` — `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production (like the session cookie),
for `QUICK_LEAD_DEVICE_DAYS` (30 by default) from the last opening. It holds
`v1.<link id>.<expires>.<signature>`, signed with `AUTH_SECRET`; never the token, and the page's
scripts cannot read it. A link that does not work never sets it. The first time a device is remembered
for a link the audit trail records `quick_link.device_remembered` (the link only, nothing personal).

`/leads/new` then decides:

- **signed in**: as always (a session comes first, the cookie is not looked at);
- **not signed in, a working device cookie**: the link's page (`GET /api/quick/device`): the
  organization's name and the quick page, no application around it; the address stays `/leads/new`.
  Under it, a quiet **Forget this device** asks first, then removes the cookie
  (`DELETE /api/quick/device`) and shows signing in;
- **not signed in, no cookie or one that no longer works**: signing in, as before. A cookie that no
  longer works (forged, expired, or its link rotated or disabled) is cleared by the answer.

`/api/quick/device/…` are the link's routes with the cookie instead of the token: the link is looked
up on every request, so **Rotate** and **Disable** stop every remembered device at once. The same
rules hold: `no-store` and `noindex`, the hidden field, the CSRF header, the daily voice limit, and
the limits per link and per address — counted together for the token and the cookie. No migration
was needed.

## API

| Method and path                      | What                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| `POST /api/leads/voice?mimeType=…`   | audio body → `{noteId, name, phone, number, check, heard, several?}`; no lead  |
| `POST /api/leads`                    | `{name, phone, event?, source: voice \| typed, noteId?}` → `{lead, duplicate}` |
| `GET /api/leads?status&search&event` | visible leads, newest first                                                    |
| `GET /api/leads/summary`             | counts per status, saved today, event names                                    |
| `GET /api/leads/export.csv?…`        | the same leads as CSV (UTF-8 with BOM, formula-safe)                           |
| `GET /api/leads/:id/audio`           | the voice note of a visible lead                                               |
| `PATCH /api/leads/:id`               | `{status: new \| contacted \| interviewed}`                                    |
| `DELETE /api/leads/:id`              | removes a visible lead and its voice note                                      |
| `POST /api/leads/:id/interview`      | a meeting titled "Name · +91 …", linked to the lead                            |
| `DELETE /api/leads/voice/:noteId`    | removes a voice note this person recorded and that no lead has (403/404/409)   |
| `GET /api/leads/quick-link`          | administrators: `{link: {url, createdAt} \| null}`, the working link           |
| `POST /api/leads/quick-link`         | administrators: a new link (the one before stops)                              |
| `DELETE /api/leads/quick-link`       | administrators: disables the link                                              |
| `GET /api/quick/:token`              | no sign-in: `{organization, voice}`; 404/410 `LINK_NOT_ACTIVE`                 |
| `POST /api/quick/:token/voice?…`     | no sign-in: as `POST /api/leads/voice`, within the limits above                |
| `POST /api/quick/:token/leads`       | no sign-in: `{name, phone, event?, source?, noteId?}` → what was saved, tidied |
| `DELETE /api/quick/:token/voice/:id` | no sign-in: removes a note of this link not saved with a lead                  |
| `GET /api/quick/device`              | the remembered device (cookie): as `GET /api/quick/:token`; 401 without it     |
| `POST /api/quick/device/voice?…`     | the remembered device: as `POST /api/quick/:token/voice`                       |
| `POST /api/quick/device/leads`       | the remembered device: as `POST /api/quick/:token/leads`                       |
| `DELETE /api/quick/device/voice/:id` | the remembered device: as `DELETE /api/quick/:token/voice/:id`                 |
| `DELETE /api/quick/device`           | Forget this device: clears the cookie; the link keeps working                  |

All `/api/leads…` routes need a signed-in user (401 otherwise). Voice answers 503 `VOICE_UNAVAILABLE` without
speech-to-text, with the kept `noteId` in the error details.

**Start interview** creates a new meeting (status IDLE) titled with the owner's name and number and
opens the recorder for it; the lead becomes "Interviewed" and links to that meeting. Pressing it again
opens the same meeting while it exists. WhatsApp is never sent automatically: the Leads page only
opens `wa.me` with a message ready.

## Data and retention

Migration `0012_leads.sql` adds `lead_voice_notes` and `leads` (row-level security like every tenant
table); `0013_quick_lead_link.sql` adds `quick_lead_links`, `lead_voice_notes.link_id` and
`leads.via_link`. The audit trail records `lead.voice_recorded`, `lead.voice_discarded`,
`lead.created`, `lead.saved_again`, `lead.status_changed`, `lead.audio_played`, `lead.deleted`,
`lead.exported`, `lead.interview_started`, `lead_link.created`, `lead_link.rotated`,
`lead_link.disabled` and `quick_link.device_remembered` (saves through the link carry `viaLink`), never a name or number.

Leads themselves are kept until someone deletes them. They are personal data collected for one purpose
(calling the owner back about a website): delete leads that will not be followed up, for example after
90 days, and do not share the CSV export beyond the team.
