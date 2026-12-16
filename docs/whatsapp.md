# Sending website links from your WhatsApp Business number

By default, **Send on WhatsApp** opens WhatsApp on the computer or phone with the message written in
(`https://wa.me/<number>?text=…`); the person presses Send there. Nothing needs to be set up for that.

With Meta's **WhatsApp Cloud API** set up, the same button sends the message from your organization's
own WhatsApp Business number, without opening WhatsApp. Messages to people who have not written to you
in the last 24 hours must use a **message template approved by Meta**, so the app always sends one.

If any of the first three settings below is missing, the app keeps opening WhatsApp as before.

## Settings (`.env` on the server only)

| Setting                           | What it is                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `WHATSAPP_ACCESS_TOKEN`           | A permanent system-user access token. Secret.                                    |
| `WHATSAPP_PHONE_NUMBER_ID`        | The ID of your business phone number (digits, not the number itself).            |
| `WHATSAPP_TEMPLATE_NAME`          | The approved template, e.g. `website_ready`.                                     |
| `WHATSAPP_TEMPLATE_SOFTWARE_NAME` | The template for a website with demo software (default `kenyx_ai_web_software`). |
| `WHATSAPP_TEMPLATE_LANGUAGE`      | Their language code, as approved, e.g. `en` (default `en`).                      |
| `WHATSAPP_API_VERSION`            | Graph API version (default `v27.0`).                                             |
| `WHATSAPP_APP_SECRET`             | Optional, for delivery receipts: the Meta app's App secret. Secret.              |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN`   | Optional, for delivery receipts: any long random text you choose. Secret.        |

Restart the server after changing `.env`. The token is never stored in the database, shown in the app or
written to logs; logs show phone numbers masked (`+91******2345`).

## Step by step on Meta

1. **Meta Business account.** At [business.facebook.com](https://business.facebook.com), create or open
   the business portfolio of your organization and verify the business when asked.
2. **Meta app.** At [developers.facebook.com/apps](https://developers.facebook.com/apps), create an app of
   type **Business** and add the **WhatsApp** product. Connect it to your business portfolio.
3. **Phone number.** In the app, WhatsApp → API Setup (or WhatsApp Manager → Phone numbers), add your
   business phone number, verify it by SMS or call, and set the display name. The number cannot be in use
   in the normal WhatsApp app at the same time unless Meta offers coexistence for it.
4. **IDs.** On WhatsApp → API Setup, copy the **Phone number ID** into `WHATSAPP_PHONE_NUMBER_ID`.
5. **Permanent token.** In Business Settings → Users → System users, add a system user (Admin), assign it
   the app and the WhatsApp Business Account with full control, then **Generate new token** with the
   permissions `whatsapp_business_messaging` and `whatsapp_business_management`, expiry **Never**.
   Put it in `WHATSAPP_ACCESS_TOKEN`. (The temporary token on the API Setup page expires within a day.)
6. **Template.** In WhatsApp Manager → Message templates, create a template:
   - Category: **Utility**. Name: `website_ready`. Language: **English** (code `en`).
   - Body, with three variables in this order:
     `Hello {{1}}, your website for {{2}} is ready: {{3}}`
   - Sample values: `Rahul`, `Prime Engineering`, `https://your-domain/s/abc`.
   - Submit it and wait until its status is **Active / Approved**. Put its name in
     `WHATSAPP_TEMPLATE_NAME` and its language code in `WHATSAPP_TEMPLATE_LANGUAGE`.
     The app fills `{{1}}` with the owner's first name (or "there"), `{{2}}` with the business name and `{{3}}`
     with the link: the public address once published, otherwise a preview link valid for 7 days.
   - **Second template, for a website with demo software.** When the website has demo software
     (an admin panel with sample data), the app sends this one instead, so the owner gets both links.
     Name: `kenyx_ai_web_software` (or set `WHATSAPP_TEMPLATE_SOFTWARE_NAME`), same category and the
     same language as the first. Body, with four variables in this order:

     ```
     Hello {{1}}, we have prepared a website and demo software for {{2}}.

     Website: {{3}}
     Demo software: {{4}}

     The software shows sample data only, so you can see how it would work for your business. If you like it, we can make it live for you. Learn more about us: https://www.kenyxai.com/

     Thank you
     ```

     `{{1}}`–`{{3}}` are filled as above; `{{4}}` is the demo software under the same link
     (`…/s/<token>/app/dashboard`, or `…/sites/<slug>/app/dashboard` once published), so both links
     stop working together. Until it is approved, sending a website with demo software fails with
     "The WhatsApp message template is not approved yet or does not match", and the panel offers
     **Open in WhatsApp instead**, which writes the same two-link message. Websites without demo
     software keep using the first template. The audit log records which template each send used.
7. **Payment method.** Add one in WhatsApp Manager; Meta charges per delivered template message.
8. **Try it.** In the app, Admin → System → **WhatsApp sender** shows the sender number. As an
   administrator, send a test message to your own phone.

## Delivery receipts (optional)

1. Set `WHATSAPP_APP_SECRET` (App settings → Basic → App secret) and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
   (any long random text), and restart the server. The server must be reachable over HTTPS.
2. In the app on developers.facebook.com: WhatsApp → Configuration → Webhook → Edit. Callback URL
   `<APP_BASE_URL>/api/webhooks/whatsapp`, Verify token = your `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
   Verify and save, then subscribe to the **messages** field.
3. Every delivery is checked against its `X-Hub-Signature-256` signature; unsigned or wrongly signed
   calls are refused. Sent messages then show Delivered and Read in the panel and on the business page.

## What the errors mean

| Shown to the team                                  | Meta error codes                              |
| -------------------------------------------------- | --------------------------------------------- |
| This number cannot receive WhatsApp messages       | 131026, 131030, 131021                        |
| The message template is not approved or mismatched | 132000–132069 (e.g. 132001, 132015)           |
| The sender needs to be connected again             | 190, 0, 10, 102, 200–299 (token, permissions) |
| WhatsApp asked us to slow down                     | 4, 80007, 130429, 131056, 131057              |
| The sender number cannot send right now            | 368, 131031, 131042, 133010                   |

After any of these, the panel offers **Open in WhatsApp instead**, which uses the wa.me way.
