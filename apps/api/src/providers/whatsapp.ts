import type { Config } from '../config.ts';

/**
 * Meta's WhatsApp Business (Cloud) API, with plain fetch. Sends one approved template message from
 * the organization's own number. Checked against Meta's documentation (December 2026):
 * POST https://graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages with a Bearer token, and
 * GET .../<PHONE_NUMBER_ID>?fields=display_phone_number for the sender's number.
 * The access token is never logged or returned.
 */

/** Our code for each kind of failure, with a message a person can act on. */
export const WHATSAPP_ERRORS = {
  WHATSAPP_INVALID_NUMBER:
    'This number cannot receive WhatsApp messages. Check the number, or open WhatsApp instead.',
  WHATSAPP_TEMPLATE:
    'The WhatsApp message template is not approved yet or does not match. Ask an administrator.',
  WHATSAPP_TOKEN: 'The WhatsApp sender needs to be connected again. Ask an administrator.',
  WHATSAPP_RATE_LIMITED: 'WhatsApp asked us to slow down. Please wait a minute and try again.',
  WHATSAPP_SENDER: 'The WhatsApp sender number cannot send messages right now. Ask an administrator.',
  WHATSAPP_FAILED: 'Could not send on WhatsApp. Please try again, or open WhatsApp instead.',
} as const;
export type WhatsAppErrorCode = keyof typeof WHATSAPP_ERRORS;

export class WhatsAppError extends Error {
  constructor(
    readonly code: WhatsAppErrorCode,
    /** Meta's numeric error code, when it gave one */
    readonly metaCode: number | null,
  ) {
    super(WHATSAPP_ERRORS[code]);
  }
  /** HTTP status for our API */
  get status(): number {
    if (this.code === 'WHATSAPP_INVALID_NUMBER') return 422;
    if (this.code === 'WHATSAPP_RATE_LIMITED') return 429;
    return 502;
  }
}

/** Meta's error codes, as documented in the Cloud API error code reference. */
export function codeFor(metaCode: number | null): WhatsAppErrorCode {
  if (metaCode === null) return 'WHATSAPP_FAILED';
  if ([0, 190, 102, 10].includes(metaCode) || (metaCode >= 200 && metaCode <= 299)) return 'WHATSAPP_TOKEN';
  if ([4, 80007, 130429, 131056, 131057].includes(metaCode)) return 'WHATSAPP_RATE_LIMITED';
  if ([131026, 131030, 131021].includes(metaCode)) return 'WHATSAPP_INVALID_NUMBER';
  if (metaCode >= 132000 && metaCode <= 132069) return 'WHATSAPP_TEMPLATE';
  if ([368, 131031, 133010, 131042].includes(metaCode)) return 'WHATSAPP_SENDER';
  return 'WHATSAPP_FAILED';
}

/** "+91******3210": enough to recognise a number in logs, not to use it. */
export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `+${digits.slice(0, 2)}${'*'.repeat(digits.length - 6)}${digits.slice(-4)}`;
}

/**
 * Template text values: Meta rejects new lines, tabs and long runs of spaces inside a parameter, so
 * whitespace is collapsed; the body may be at most 1024 characters, so each value is kept short.
 */
export const templateText = (s: string, max = 200) => s.replace(/\s+/g, ' ').trim().slice(0, max) || '-';

export interface WhatsAppOptions {
  token: string;
  phoneNumberId: string;
  template: string;
  /** The template for a website with demo software (four values) */
  softwareTemplate: string;
  language: string;
  version: string;
  baseUrl: string;
}

export class WhatsAppCloud {
  readonly name = 'WhatsApp Cloud API';
  readonly model: string;
  private display: { value: string | null; until: number } | null = null;

  constructor(private readonly o: WhatsAppOptions) {
    this.model = o.template;
  }

  private url(path: string) {
    return `${this.o.baseUrl.replace(/\/$/, '')}/${this.o.version}/${path}`;
  }

  /** The template's name for a website with demo software, or without. */
  templateFor(software: boolean): string {
    return software ? this.o.softwareTemplate : this.o.template;
  }

  /**
   * Sends an approved template (the website one unless named) with its body values in order.
   * Returns WhatsApp's message id.
   */
  async sendTemplate(to: string, values: string[], template = this.o.template): Promise<{ wamid: string }> {
    let res: Response;
    try {
      res = await fetch(this.url(`${this.o.phoneNumberId}/messages`), {
        method: 'POST',
        headers: { authorization: `Bearer ${this.o.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: template,
            language: { code: this.o.language },
            components: [
              {
                type: 'body',
                parameters: values.map((text) => ({ type: 'text', text: templateText(text) })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new WhatsAppError('WHATSAPP_FAILED', null);
    }
    const body = (await res.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { code?: number };
    } | null;
    const wamid = body?.messages?.[0]?.id;
    if (res.ok && wamid) return { wamid };
    const metaCode = typeof body?.error?.code === 'number' ? body.error.code : null;
    throw new WhatsAppError(
      res.status === 429 && metaCode === null ? 'WHATSAPP_RATE_LIMITED' : codeFor(metaCode),
      metaCode,
    );
  }

  /** The sender's number as WhatsApp shows it, asked once an hour; null when it cannot be read. */
  async senderDisplay(): Promise<string | null> {
    if (this.display && this.display.until > Date.now()) return this.display.value;
    let value: string | null = null;
    try {
      const res = await fetch(this.url(`${this.o.phoneNumberId}?fields=display_phone_number`), {
        headers: { authorization: `Bearer ${this.o.token}` },
        signal: AbortSignal.timeout(5_000),
      });
      const body = (await res.json().catch(() => null)) as { display_phone_number?: string } | null;
      value = res.ok && typeof body?.display_phone_number === 'string' ? body.display_phone_number : null;
    } catch {
      // Not readable now; asked again sooner.
    }
    // A failure is asked again sooner.
    this.display = { value, until: Date.now() + (value ? 3_600_000 : 300_000) };
    return value;
  }
}

const made = new WeakMap<Config, WhatsAppCloud | null>();

/** The configured sender, or null when the three required settings are not all present. */
export function whatsAppFor(c: Config): WhatsAppCloud | null {
  if (!made.has(c)) {
    const ready = c.WHATSAPP_ACCESS_TOKEN && c.WHATSAPP_PHONE_NUMBER_ID && c.WHATSAPP_TEMPLATE_NAME;
    made.set(
      c,
      ready
        ? new WhatsAppCloud({
            token: c.WHATSAPP_ACCESS_TOKEN!,
            phoneNumberId: c.WHATSAPP_PHONE_NUMBER_ID!,
            template: c.WHATSAPP_TEMPLATE_NAME!,
            softwareTemplate: c.WHATSAPP_TEMPLATE_SOFTWARE_NAME,
            language: c.WHATSAPP_TEMPLATE_LANGUAGE,
            version: c.WHATSAPP_API_VERSION,
            baseUrl: c.WHATSAPP_GRAPH_URL,
          })
        : null,
    );
  }
  return made.get(c)!;
}

/** Status webhooks need both the app secret (signatures) and the verify token (subscription). */
export const webhooksEnabled = (c: Config) => !!(c.WHATSAPP_APP_SECRET && c.WHATSAPP_WEBHOOK_VERIFY_TOKEN);
