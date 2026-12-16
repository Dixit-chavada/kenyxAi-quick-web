/** Sending the website to its owner on WhatsApp: a wa.me link with the message written in, no WhatsApp API. */
import type { ShareLinkDto } from '@kenyx/shared';

export type ShareLink = Pick<ShareLinkDto, 'url' | 'kind'>;

const MAX_FIRST_NAME = 40;
const MAX_BUSINESS_NAME = 80;
/** Named in the approved template, so the message matches it word for word. */
const ABOUT_URL = 'https://www.kenyxai.com/';

/** A link the server gave as a path, made absolute; anything else (a placeholder) as it is. */
const absolute = (url: string) => (url.startsWith('/') ? `${location.origin}${url}` : url);

/**
 * The message the owner receives, in English: the same words as the approved WhatsApp template.
 * With `demo` (the demo software link, or a placeholder for it), the words of the second template,
 * for a website with demo software.
 */
export function shareMessage({
  ownerName,
  businessName,
  link,
  demo,
}: {
  ownerName?: string | null;
  businessName?: string | null;
  link: ShareLink;
  demo?: string | null;
}): string {
  const first = (ownerName?.trim().split(/\s+/)[0] || 'there').slice(0, MAX_FIRST_NAME);
  const name = (businessName?.trim() || 'your business').slice(0, MAX_BUSINESS_NAME);
  const url = absolute(link.url);
  if (demo) {
    return (
      `Hello ${first}, we have prepared a website and demo software for ${name}.\n\n` +
      `Website: ${url}\nDemo software: ${absolute(demo)}\n\n` +
      'The software shows sample data only, so you can see how it would work for your business. ' +
      `If you like it, we can make it live for you. Learn more about us: ${ABOUT_URL}\n\n` +
      'Thank you'
    );
  }
  return (
    `Hello ${first}, we have prepared a website for ${name}. Take a look: ${url}\n\n` +
    `If you like it, we can make it live for your business. Learn more about us: ${ABOUT_URL}\n\n` +
    'Thank you'
  );
}

/** WhatsApp with the message ready: to the owner's number when known, otherwise to a contact chosen there. */
export function whatsappUrl(phone: string | null | undefined, message: string): string {
  const digits = phone?.replace(/\D/g, '') ?? '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
