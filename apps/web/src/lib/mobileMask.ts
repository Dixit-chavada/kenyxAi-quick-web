// The Indian mobile number field of the quick page: "+91" shown in front (not part of the value),
// then ten digits shown as "98765 43210". The value kept is the digits alone.

/** Digits a mobile number has: ten, the first from 6 to 9 */
export const MOBILE_DIGITS = 10;

/** Devanagari and Gujarati digits, as voice may give them, read as 0–9 */
const asciiDigits = (s: string) =>
  s.replace(/[\u0966-\u096F\u0AE6-\u0AEF]/gu, (c) => String((c.codePointAt(0)! - 0x0966) % 0x180));

/**
 * The digits of a typed, pasted or heard number for the field: spaces, dashes, brackets and anything
 * else dropped; a leading +91, 0091, 91 (when there are twelve digits) or 0 removed; at most ten kept.
 */
export function mobileDigits(raw: string): string {
  return allDigits(raw).slice(0, MOBILE_DIGITS);
}
/** The same without the limit: a number with too many digits stays whole, to be shown as wrong. */
export function allDigits(raw: string): string {
  const text = asciiDigits(raw).trim();
  let d = text.replace(/\D/g, '');
  if (text.startsWith('+') && d.startsWith('91')) d = d.slice(2);
  else if (d.startsWith('0091')) d = d.slice(4);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else d = d.replace(/^0+/, '');
  return d;
}

/**
 * The digits of a number that was heard. One with more than ten digits is not cut to ten, which could be
 * somebody else's number: it gives none.
 */
export function heardDigits(raw: string): string {
  const d = allDigits(raw);
  return d.length > MOBILE_DIGITS ? '' : d;
}

/** "98765 43210": five digits, a space, the rest */
export const formatMobile = (digits: string) =>
  digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;

/** Where the caret goes in the formatted number after `count` digits */
export const caretAfter = (count: number) => (count > 5 ? count + 1 : count);

/** Whether the digits are a complete Indian mobile number */
export const isMobile = (digits: string) => /^[6-9]\d{9}$/.test(digits);
