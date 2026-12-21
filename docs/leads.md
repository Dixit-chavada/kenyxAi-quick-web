# Quick leads

At an expo many business owners come by, but only a few recorders are available. When all of them are
busy, the team saves **only the owner's name and mobile number**, by voice, so the owner can be called
back. Everything here is for signed-in team members, with one exception: the organization's **Quick
lead link** (below), which opens the quick page without signing in, to save leads and to correct or
delete those saved on the same device.

## Where

| Who                 | Page                      | What                                                                     |
| ------------------- | ------------------------- | ------------------------------------------------------------------------ |
| Any signed-in role  | `/leads/new` (Quick lead) | Big microphone → name and number heard and saved by itself; Type instead |
| Any signed-in role  | `/admin/leads`            | New / Contacted / Interviewed / All, search, event, play, CSV, actions   |
| Administrators      | `/admin/leads`            | Quick lead link panel: Create, Copy link, Open, Rotate, Disable          |
| Anyone with link    | `/q/<token>`              | The quick page without signing in; only the leads saved on this device   |
| A remembered device | `/leads/new`              | The same page as the link, without the token in the address (below)      |

Operators see the leads they saved; reviewers and administrators see every lead of the organization
(the same rule as meetings). The quick page asks for no event: leads saved there have none, and an
event remembered on the device by an older version (`kenyx.lead-event`) is cleared and never sent. The
API still takes an optional `event`, and **Leads** shows the event of older leads (the event filter only
when some lead has one). The header of the quick page has only the logo (it leads home) and the
language: no **New meeting** and no account menu; every other client page keeps both. The page of the link has
only the language above it. The language of the page (below) changes its texts only: people may always speak
Gujarati, Hindi or English.

**The note**: under the mobile number, in the typed form and on the card of what was heard, there is an optional
**Note** of several lines (500 characters at most; Enter begins a new line and saves nothing). Voice never
fills it. Writing in it stops the countdown of the card like **Edit**, so the lead is then saved with **Save**.
It is kept for the tab with the rest that is typed, counts as something to lose for ×, and is empty again after a
save. It is the same signed in, through the link and on a remembered device; the list of saved leads
beside it does not show notes, since visitors look at that screen.

## Voice first

1. Tap the microphone and say the name and number, in Gujarati, Hindi, English or a mix:
   "Maru naam Ramesh Patel chhe, mobile number nav aath saat chha…". One tap is enough for many people
   in a row, for hours: the page notices by itself when somebody close speaks and when they are done, saves
   what they said and goes on listening (below).
2. `POST /api/leads/voice` checks the audio (format, size, length up to 30 seconds), stores it privately
   and transcribes it with the speech-to-text service of meetings (`OPENAI_API_KEY`).
3. The number is read by fixed rules (below). Only the **name** is asked of the text AI
   (`ANTHROPIC_API_KEY`, a one-line task: the name in English letters, or null); a name it gives in
   Gujarati or Devanagari script is written in English letters. Without it the name is taken after
   "my name is / maru naam / mera naam / naam / I am", or from the words before the number.
4. The page shows the name and the number (`+91 98765 43210`) large and **saves them by itself after 5
   seconds** ("Saving in 5…"). **Save** saves at once, **Edit** stops the countdown and is saved with Save,
   **Discard** drops it, **Record again** drops it and listens. What is doubtful is shown for 10 seconds and
   saved **marked for a check** (below). Typed leads are saved only with Save.
5. After saving: a small green confirmation in the card, "Saved successfully · Name and number saved."
   (amber, "Already saved · We already have this number.", for a number saved before; the
   Quick lead link never says a number was known), for about four seconds or until the next recording
   starts (or the typed form is ready). The lead itself comes in at the top of **Saved leads** (below).

### Saved leads on the quick page (`components/SavedLeads.tsx`)

Beside the microphone card from 1360 px on, with its own scroll; below the card on smaller screens. The card
never moves when leads arrive. The latest 50 are shown, newest first, with "Check" where `phone_check` is set.

- **Edit** (pencil) opens the name and number in the row, on one line and as high as the row was (on a phone the
  number has a second line), with the same mask as the typed form. The tick or Enter saves, × or Esc cancels. A
  corrected number takes the "Check" mark away; a number another lead has is refused under the row. Listening and
  automatic saving go on meanwhile, and the cursor stays in the row.
- **Delete** (bin) asks in the row, then removes the lead and its voice note, as on **Leads**.
- What goes wrong is said in plain words (`plainText` in `lib/api.ts`), never as the server's own text about a
  request, and what was typed stays.
- The eye hides the list, for when a visitor looks at the screen; this is remembered on the device
  (`kenyx.saved-leads-hidden`). It is shown at first.
- Signed in, these are the leads the person sees on **Leads**, with a link there. Through the link or on a
  remembered device they are only the leads saved **on that device** (below).

What the microphone shows (`components/VoiceViz.tsx`): at rest it breathes, with slow rings spreading
from it. While listening a waveform of 28 bars and red rings follow the loudness of the microphone
(Web Audio `AnalyserNode` on the same stream, read each animation frame and let go on stop, Cancel and
leaving the page; nothing of it is recorded or sent); the bars are brighter while somebody close is
heard ("Hearing you…"). After stop a wave runs across the bars with "Recognising…"; what was heard
comes in with a check. With reduced motion the bars stay still and there are no rings. Every state
keeps the same size, so nothing moves.

### Listening hands-free (`lib/voiceLead.ts`)

- A clip ends after a pause of 2.4 seconds when little was said in it, or while a part is still missing; after
  1.6 seconds when somebody spoke for 4 seconds or more; or after 22 seconds. It is recognised while the page
  goes on listening. **Nothing that is or is not recognised ever ends the listening.**
- **Parts are kept and put together**, never thrown away: a name, then the number; or a number in groups with
  long pauses ("9879 … 012 … 554"). The line under the microphone shows what is there so far and asks for the
  rest. Parts belong together when each follows within 20 seconds and no other name is said; digits are joined
  in the order they were said, and only when they can be one number. From 6 digits on, the parts are recognised
  once more as one sound, which is mostly better; if that gives a name and a complete number it is used, with
  that recording, otherwise the joined parts are, marked for a check. Somebody who says both is always
  taken alone.
- When the rest never comes: a number without a name, or at least 7 digits, is shown after 8 seconds and saved
  marked; a name with 4 to 6 digits after 20. A name without any digits is dropped after 20 seconds and never
  saved, and so are a few digits alone.
- **Doubtful**: two different numbers, more than one person, name and number said apart, no clear name, or a
  number that is not a complete mobile number. The card says why, and the lead is saved as it was heard, never
  cut or repaired, with its voice note and `phone_check` set: "check" on **Leads**, where the note can be
  played. No column was added: `POST /api/leads` takes `check: true`. When the first of two numbers is
  known already, the lead is saved with the other one.
- **The next person speaks during the countdown**: the lead on the card is taken as it is, and the new words are
  heard from their first syllable. That lead is sent as soon as the new words are recognised (15 seconds at most),
  since they may correct it (`lib/follows.ts`):
  - "no, wrong", "na na, khotu", "nahi, galat", "sorry" with another number, or another name: it takes the
    place of the first; put together from two notes, it is marked;
  - with another name **and** another number it is another person: both are saved, the first marked;
  - only "wrong": the first is saved marked, and the page asks for the name and number again;
  - the same number again, or an incomplete number said again completely: one lead.
    Without such words nothing is put together: it is the next person.
- It stops only when somebody taps the microphone (what was said so far is recognised and saved), Cancel,
  ×, Type instead or leaves the page (what is on the card is saved then, unless it was being edited).
  Quiet never stops it, and neither does talk without a name or number: that is said in a quiet line for a
  moment, and nobody is asked for anything. The cost is held by the voice notes a minute (below).
- The screen is kept on (Wake Lock, asked for again when the browser let it go). A hidden page or locked screen
  lets the microphone go and saves what is shown; back on the page it listens again by itself. The same after
  a call or another app took the microphone, with a few tries. Where the browser wants a tap (some iPhones),
  it says **Tap to continue**.
- **No connection, too many requests, an error of the server**: leads wait in the page (`lib/saveQueue.ts`,
  also kept for the tab, so a reload loses none) and are sent again after 2, 4, 8 … 60 seconds, or at once when
  the connection is back; a line under the card says how many wait. Voice notes not recognised yet wait
  too, in memory only (60 at most), while listening goes on. Nothing is saved twice: a voice note makes one
  lead, however often it is sent, and a number makes one lead.
- **Speech-to-text does not answer** (no credit, the service is down): the microphone stays on and says that voice
  is not answering and that what is said is kept; **Type instead** is there. The waiting clips are tried again
  after 1.5, 4, 8, 15, 30 and then every 60 seconds until they are read. A clip that failed three times lets the
  others go first.
- Notes without a use are removed at once (`DELETE …/voice/:noteId?why=…`). The page sends at most 24 voice notes
  a minute signed in and 12 through the link; past that, or when the server says 429, it goes on listening and
  sends the same clip later. Only when 60 clips wait does the microphone pause.
- What went wrong is said apart: no sound from the microphone, nobody close, nothing clear, words without
  a name or number, the microphone taken, no connection, voice not available.

### The microphone is not allowed (`lib/micPermission.ts`)

The page stays on the microphone and says what to do in the place of "Tap the mic …", with **Try again** and
**Type instead**. It never opens the typed form for this.

- **Blocked**: the steps of the browser in use (Chrome and Edge, Android, Safari on iPhone and Mac, Firefox).
- **The browser's question only closed**: "Tap again and choose Allow." A refusal that comes at once, without a
  question, is a block.
- **Turned off for the browser by the computer or phone**: its privacy settings.
- **No microphone**, or another app has it: its own message.

Where the browser says that the permission changed (Permissions API; also looked at on the way back to the page)
or a microphone was plugged in, the message goes by itself. Nothing listens until the next tap. Only a browser
that can never use the microphone gets the typed form by itself.

### Only the person close to the phone (`lib/speechGate.ts`)

The microphone is asked for mono, noise suppression, echo cancellation, `voiceIsolation` where it exists,
and **no automatic gain**: gain lifts distant voices in a quiet gap. A browser that refuses gets
`audio: true`. The samples stay in the page (`clip-worklet.js`). Every 20 ms the loudness and whether
the sound has a pitch are measured; the surroundings are a low percentile of the last 8 seconds. A clip
opens only for a voice at least 7 dB above them and either not below −40 dB of full scale or, for a laptop or a
microphone set low in a quiet place, 14 dB above them and not below −56; and not much quieter (11 dB)
than the person heard just before. It is kept open only by sound near that person's own loudness.
What is sent is a 16 kHz WAV from just before their first word to just after the last, with what is
between their words turned down and brought to an even loudness. A voice that is there but too faint
gives "Hold the phone closer". Silence and the crowd are never sent or stored.

No software can tell apart two people who speak equally loud right beside the phone, and in a quiet
place somebody a metre or two away may be taken when nobody closer has spoken. Two different numbers or
people in one clip are marked on the card (`several`) and on Leads.

The Mobile number field (typed form and **Edit**) is masked: `+91` is shown fixed in front, only
digits are taken, shown as `98765 43210`, ten at most. A pasted, filled-in or heard number loses its
spaces, dashes and brackets and a leading `+91`, `0091`, `91` (twelve digits) or `0`; what does not
fit is left out. **Save** needs ten digits starting 6–9, otherwise it says "Enter a 10-digit mobile
number". The number is sent as `98765 43210`, which the server reads as before.

× in the corner of the card never leaves the page: it clears the card and shows the microphone at rest
("Tap the mic and tell us your name and number", **Type instead**). It is not shown on the microphone at
rest, where there is nothing to close; Esc does nothing there either. It does so at once when nothing
would be lost, otherwise after "Discard this lead?" (**Keep editing** / **Discard**). Discard removes a
voice note not saved with a lead at once (`DELETE /api/leads/voice/:noteId`). Esc does the same as ×.
This is the same signed in, through the link and on a remembered device. While listening, **× Cancel** (or Esc) stops the microphone
and throws away what is not on the card yet. **Discard** under what was heard removes that note and
returns to the microphone.

When speech-to-text is not set up, the microphone stays too, with "Voice is not available right now, please
type."; signed in, the page looks every 30 seconds whether that changed. **Type instead** opens the typed form at any time; it
never opens by itself, except in a browser that cannot use a microphone.

### What became of a voice note (the server's log)

One line for each, never with a name, a digit or a word that was said, so "it did not save" can be looked up:

- `quick lead: voice note`: its length, how loud it was (dB of full scale, for WAV), how many characters were
  recognised, how many digits, whether there was a name, and the outcome;
- `quick lead: voice note saved`, when a lead took it;
- `quick lead: voice note deleted, not saved`, with the page's reason (`why`, `LEAD_DISCARD_REASONS`, also in the
  audit trail): `unclear` nothing understood, `no-details` no name or number in it, `talk` the same in a long
  one, `joined` part of another note, `half` the rest never came, `failed` speech-to-text did not answer,
  `cancelled`, `discarded`.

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
  repaired: the card says what was heard, and it is saved like that, marked. The name of a business
  ("company name is …") is never taken as the person's name.
- **Name** (`cleanName` in `packages/shared/src/leads.ts`): only letters, spaces, dots, hyphens and
  apostrophes; spaces collapsed; Latin words in Title Case (initials such as "R.K." and "RK" stay).
  A typed name in Gujarati or Devanagari script is written in English letters by the transliteration
  service used for transcripts (`LATIN_SCRIPT`) when it answers within a few seconds; otherwise it is
  kept as typed.
- **Note** (`cleanNote`): its lines stay, control characters and the space around it go; blank is stored as null.
- **Duplicates**: one lead per recognised number in an organization (`leads_one_per_phone`). Saving a
  number again answers "Already saved" and fills the name (and voice note) only if it had none. Digits
  that are no mobile number, said again within a day by voice from the same account or link and without another
  person's name, make no second lead either.
  **A new note is not lost**: it goes on a new line under the note the lead has (`addNote`), unless the same text
  is there already. All of them together are 2000 characters at most: what was there is never cut, the new one
  is. The link and a remembered device are told nothing of this; an operator who saves the number of somebody
  else's lead gets the answer without its note.

## The voice note

The audio of every voice note is kept in the private file storage of meeting recordings (`DATA_DIR`
or S3, key `<tenant>/lead-notes/<id>`), never public, in `lead_voice_notes` with its length and the
text that was heard. Saving the lead links it (`leads.voice_note_id`). On **Leads**, ▶ plays it (`GET /api/leads/:id/audio`, the same
access as the lead, `no-store`, nothing downloaded before play, one at a time) and **What was heard**
shows the text. Starting an interview leaves it with the lead.

The audio is deleted:

- after `RECORDING_RETENTION_DAYS` (30 by default) by the retention sweep of recordings; the lead stays,
  without audio;
- a day after recording when it was never saved as a lead;
- at once when the lead is deleted.

## Notes on Leads

**Leads** shows the note in the row, with its lines. Whoever may change the lead (above) writes, changes or
clears it there: **Add note** / **Edit note**, Esc or **Cancel** leaves it as it was, saved blank it is gone.
The search finds words of it, and the CSV has it in the last column, `Note`; a note that begins with `=`, `+`,
`-` or `@` gets an apostrophe in front, so no spreadsheet runs it.

## The Quick lead link

An administrator makes the link on **Leads** (panel "Quick lead link"): `<APP_BASE_URL>/q/<token>`,
43 characters derived with `AUTH_SECRET` from a random 256-bit seed; only a SHA-256 hash of the token
is stored (`quick_lead_links`), so the same link can be copied again. **Rotate** makes a new link and
stops the old one at once; **Disable** stops it. A link that does not work (never made, rotated or
disabled) shows only "This link is no longer active."

The page shows the organization's name and the quick page — voice first, Type instead, × — and
nothing else: no navigation, no account, and only the leads this device saved. Through the link:

- the token is checked on every request; answers are `no-store` and `noindex`;
- leads are saved in the link's organization with `created_by` null and `via_link` true; the answer
  is only what was sent, tidied — never a lead saved before, not even whether the number was known;
- limits: per address 60 voice notes and 60 saves a minute, per link 90 voice notes and 120 saves a
  minute (all phones at an expo share one address: eight that hear four people a minute each are 32; signed
  in it is 60 voice notes and 120 saves per address); voice notes as above (30 seconds, 3 MB, decoded); at most `QUICK_LEAD_DAILY_VOICE_LIMIT`
  (3000 by default: about a thousand visitors with two or three notes each) voice notes per link in 24 hours, counted from the audit trail, so discarding does
  not give one back; beyond it voice answers 429 `VOICE_LIMIT` and the page offers typing;
- listing, correcting and deleting the device's own leads: 120 requests a minute per address (60 each for
  correcting and deleting), 300 per link;
- a hidden field (`website`) that people leave empty: when filled, nothing is saved;
- the CSRF rule of the API holds (the page is the application's own, from its origin).

Reviewers and administrators see these leads ("· Quick lead link" in the row). Operators see only the
leads they saved themselves (the existing rule), so not these.

### The leads of one device (`services/device-leads.ts`)

The link is shared, so the link alone opens no lead. The answer to each save carries a **key** to that one
lead, encrypted with a secret derived from `AUTH_SECRET` (AES-GCM, so it cannot be changed either). The browser
keeps only these keys (`localStorage`, `kenyx.device-leads`, 50 at most), never names or numbers, and sends them
in the body of `…/saved`. The server checks each key, its link and its age (`QUICK_LEAD_DEVICE_DAYS`). Another
device with the same link has no keys, so it can list, change and delete nothing. **Rotate** and **Disable** end
it at once, **Forget this device** clears the keys. No migration was needed.

- **A number somebody saved before**: the answer and its key look like any other, but the key opens no lead. The
  row shows only what this device sent; changing or deleting the row leaves the other lead as it is. Given another
  number, the row becomes a lead of this device, without the note, which stays with the first number. (Saving a
  known number fills a missing name or voice note of that lead, and adds the note.)
- **Corrected to a number another lead has**: not said, since it would tell who is known. The lead keeps the
  number as written with `phone_check` set, for the team to sort out.
- Once the team marked the lead contacted or started its interview, the device can no longer change or delete it
  (409 `LEAD_IN_WORK`).
- Whoever holds the unlocked device can see its list: hide it, or use **Forget this device**.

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

| Method and path                              | What                                                                                                            |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `POST /api/leads/voice?mimeType=…`           | audio body → `{noteId, name, phone, number, check, heard, several?}`; no lead                                   |
| `POST /api/leads`                            | `{name, phone, event?, note?, source: voice \| typed, noteId?, check?}` → `{lead, duplicate}`                   |
| `GET /api/leads?status&search&event&limit`   | visible leads, newest first                                                                                     |
| `GET /api/leads/summary`                     | counts per status, saved today, event names                                                                     |
| `GET /api/leads/export.csv?…`                | the same leads as CSV (UTF-8 with BOM, formula-safe)                                                            |
| `GET /api/leads/:id/audio`                   | the voice note of a visible lead                                                                                |
| `PATCH /api/leads/:id`                       | `{status?: new \| contacted \| interviewed, name?, phone?, note?}`; 400 `PHONE_INVALID`, 409 `PHONE_TAKEN`      |
| `DELETE /api/leads/:id`                      | removes a visible lead and its voice note                                                                       |
| `POST /api/leads/:id/interview`              | a meeting titled "Name · +91 …", linked to the lead                                                             |
| `DELETE /api/leads/voice/:noteId?why=…`      | removes a voice note this person recorded and that no lead has (403/404/409)                                    |
| `GET /api/leads/quick-link`                  | administrators: `{link: {url, createdAt} \| null}`, the working link                                            |
| `POST /api/leads/quick-link`                 | administrators: a new link (the one before stops)                                                               |
| `DELETE /api/leads/quick-link`               | administrators: disables the link                                                                               |
| `GET /api/quick/:token`                      | no sign-in: `{organization, voice}`; 404/410 `LINK_NOT_ACTIVE`                                                  |
| `POST /api/quick/:token/voice?…`             | no sign-in: as `POST /api/leads/voice`, within the limits above                                                 |
| `POST /api/quick/:token/leads`               | no sign-in: `{name, phone, event?, note?, source?, noteId?, check?}` → what was saved, tidied, without the note |
| `DELETE /api/quick/:token/voice/:id`         | no sign-in: removes a note of this link not saved with a lead                                                   |
| `POST /api/quick/:token/saved`               | no sign-in: `{keys}` → `{leads}`, those these keys open                                                         |
| `PATCH /api/quick/:token/saved`              | no sign-in: `{key, name?, phone?}` → the lead, with a new key                                                   |
| `POST /api/quick/:token/saved/delete`        | no sign-in: `{key}`; removes the lead and its voice note                                                        |
| `GET /api/quick/device`                      | the remembered device (cookie): as `GET /api/quick/:token`; 401 without it                                      |
| `POST /api/quick/device/voice?…`             | the remembered device: as `POST /api/quick/:token/voice`                                                        |
| `POST /api/quick/device/leads`               | the remembered device: as `POST /api/quick/:token/leads`                                                        |
| `DELETE /api/quick/device/voice/:id`         | the remembered device: as `DELETE /api/quick/:token/voice/:id`                                                  |
| `…/api/quick/device/saved`, `…/saved/delete` | the remembered device: as with the token                                                                        |
| `DELETE /api/quick/device`                   | Forget this device: clears the cookie; the link keeps working                                                   |

All `/api/leads…` routes need a signed-in user (401 otherwise). Voice answers 503 `VOICE_UNAVAILABLE` without
speech-to-text, with the kept `noteId` in the error details.

**Start interview** creates a new meeting (status IDLE) titled with the owner's name and number and
opens the recorder for it; the lead becomes "Interviewed" and links to that meeting. Pressing it again
opens the same meeting while it exists. WhatsApp is never sent automatically: the Leads page only
opens `wa.me` with a message ready.

## Data and retention

Migration `0012_leads.sql` adds `lead_voice_notes` and `leads` (row-level security like every tenant
table); `0013_quick_lead_link.sql` adds `quick_lead_links`, `lead_voice_notes.link_id` and
`leads.via_link`; `0016_lead_note.sql` adds `leads.note`. The audit trail records `lead.voice_recorded`, `lead.voice_discarded`,
`lead.created`, `lead.saved_again`, `lead.edited`, `lead.status_changed`, `lead.audio_played`, `lead.deleted`,
`lead.exported`, `lead.interview_started`, `lead_link.created`, `lead_link.rotated`,
`lead_link.disabled` and `quick_link.device_remembered` (saves through the link carry `viaLink`), never a name, a number or a
note (only that it was changed).

Leads themselves are kept until someone deletes them. They are personal data collected for one purpose
(calling the owner back about a website): delete leads that will not be followed up, for example after
90 days, and do not share the CSV export beyond the team.
