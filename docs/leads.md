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
   "Maru naam Ramesh Patel chhe, mobile number nav aath saat chha…". Recording stops by itself after
   15 seconds.
2. `POST /api/leads/voice` checks the audio (format, size, length up to 30 seconds), stores it privately
   and transcribes it with the speech-to-text service of meetings (`OPENAI_API_KEY`).
3. The number is read by fixed rules (below). Only the **name** is asked of the text AI
   (`ANTHROPIC_API_KEY`, a one-line task: the name in English letters, or null); a name it gives in
   Gujarati or Devanagari script is written in English letters. Without it the name is taken after
   "my name is / maru naam / mera naam / naam / I am", or from the words before the number.
4. The page shows the name and the number (`+91 98765 43210`) large. A number that is not a complete
   mobile number is marked **check** and opened for typing. **Edit** fixes either field by typing,
   **Record again** starts over, **Save** saves it. Nothing is saved before Save.
5. After saving: a short note at the top of the card, "✓ Lead saved" (or "Already saved" for a number
   saved before), for about three seconds, and the microphone (or the typed form) is ready for the next
   person. It never shows the name or number, and there is no list of saved leads on the page: the
   phone may be handed around at an expo. Saved leads are on **Leads**.

What the microphone shows (`components/VoiceViz.tsx`): at rest it breathes, with slow rings spreading
from it. While listening a waveform of 28 bars and red rings follow the loudness of the microphone
(Web Audio `AnalyserNode` on the stream being recorded, read each animation frame and let go on stop,
Cancel and leaving the page; nothing of it is recorded or sent), a ring around the button counts down
the 15 seconds, and after about three seconds without sound it says "Can’t hear you, speak closer".
After stop a wave runs across the bars with "Recognising…"; what was heard comes in with a check. With
reduced motion the bars stay still and there are no rings. Every state keeps the same size, so nothing
moves.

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
and throws the clip away: nothing is sent. **Discard** under what was heard removes that note and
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
  check as well.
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
| `POST /api/leads/voice?mimeType=…`   | audio body → `{noteId, name, phone, number, check, heard}`; no lead            |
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
