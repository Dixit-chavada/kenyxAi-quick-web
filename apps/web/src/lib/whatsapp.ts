/** Sending the website to its owner on WhatsApp: a wa.me link with the message written in, no WhatsApp API. */
import type { ShareLinkDto } from '@kenyx/shared';

export type ShareLink = Pick<ShareLinkDto, 'url' | 'kind'>;

const MAX_FIRST_NAME = 40;
const MAX_BUSINESS_NAME = 80;

/** The short message the owner receives, in English. */
export function shareMessage({
  ownerName,
  businessName,
  link,
}: {
  ownerName?: string | null;
  businessName?: string | null;
  link: ShareLink;
}): string {
  const first = (ownerName?.trim().split(/\s+/)[0] || 'there').slice(0, MAX_FIRST_NAME);
  const name = (businessName?.trim() || 'your business').slice(0, MAX_BUSINESS_NAME);
  const url = link.url.startsWith('/') ? `${location.origin}${link.url}` : link.url;
  const text = `Hello ${first}, your website for ${name} is ready: ${url}`;
  return link.kind === 'share' ? `${text}\nThis preview link works for 7 days.` : text;
}

/** WhatsApp with the message ready: to the owner's number when known, otherwise to a contact chosen there. */
export function whatsappUrl(phone: string | null | undefined, message: string): string {
  const digits = phone?.replace(/\D/g, '') ?? '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
