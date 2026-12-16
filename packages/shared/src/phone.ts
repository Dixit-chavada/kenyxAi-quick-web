import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

const DIGIT_WORDS: Record<string, string> = {};
const add = (digit: string, words: string) => words.split(' ').forEach((w) => (DIGIT_WORDS[w] = digit));
add('0', 'zero oh શૂન્ય શુન્ય ઝીરો शून्य ज़ीरो जीरो shunya');
add('1', 'one એક વન एक ek');
add('2', 'two બે ટુ दो');
add('3', 'three ત્રણ થ્રી तीन teen tran');
add('4', 'four ચાર ફોર चार chaar');
add('5', 'five પાંચ ફાઈવ पांच पाँच paanch panch');
add('6', 'six છ સિક્સ छह छः chhah');
add('7', 'seven સાત સેવન सात saat');
add('8', 'eight આઠ એઈટ आठ aath');
add('9', 'nine નવ નાઈન नौ nau');

const MULTIPLIER: Record<string, number> = { double: 2, ડબલ: 2, डबल: 2, triple: 3, ટ્રિપલ: 3, ट्रिपल: 3 };

/** Converts Gujarati and Devanagari numerals to ASCII digits. */
export function asciiDigits(s: string): string {
  return s
    .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - 0x0ae6))
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966));
}

/** Reads digits out of text, including spoken digits. Unknown words contribute nothing. */
export function digitsFromText(s: string): { digits: string; spoken: boolean } {
  let digits = '';
  let spoken = false;
  let times = 1;
  for (const token of asciiDigits(s)
    .toLowerCase()
    .match(/\d|[\p{L}\p{M}]+/gu) ?? []) {
    if (/^\d$/.test(token)) {
      digits += token.repeat(times);
      times = 1;
    } else if (MULTIPLIER[token]) {
      times = MULTIPLIER[token];
      spoken = true;
    } else if (DIGIT_WORDS[token]) {
      digits += DIGIT_WORDS[token].repeat(times);
      times = 1;
      spoken = true;
    } else {
      times = 1;
    }
  }
  return { digits, spoken };
}

export interface ContactResult {
  original: string | null;
  normalized: string | null;
  uncertain: string | null;
}

/**
 * Accepts a contact number only if its digits are really in the owner's section.
 * Never completes, guesses or repairs digits.
 */
export function resolveContact(
  candidate: string | null | undefined,
  sectionText: string,
  region = 'IN',
): ContactResult {
  const none = { original: null, normalized: null, uncertain: null };
  const original = candidate?.trim();
  if (!original) return none;
  const { digits, spoken } = digitsFromText(original);
  if (!digits) return none;
  if (!digitsFromText(sectionText).digits.includes(digits)) {
    return {
      ...none,
      uncertain: 'A contact number was suggested that is not in the transcript, so it was left blank.',
    };
  }
  const parsed = parsePhoneNumberFromString(
    original.startsWith('+') ? `+${digits}` : digits,
    region as CountryCode,
  );
  if (!parsed?.isValid()) {
    return {
      original,
      normalized: null,
      uncertain: 'The contact number is incomplete or not valid. Please check it.',
    };
  }
  return {
    original,
    normalized: parsed.number,
    uncertain: spoken ? 'The contact number was spoken as words. Please confirm the digits.' : null,
  };
}

/** Validates a number typed by a reviewer. */
export function normalizePhone(input: string, region = 'IN'): string | null {
  const parsed = parsePhoneNumberFromString(asciiDigits(input), region as CountryCode);
  return parsed?.isValid() ? parsed.number : null;
}

/** A stored number as people read it: "+91 98250 12345". Anything unreadable is returned as it is. */
export function phoneLabel(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  return parsed?.isValid() ? parsed.formatInternational() : e164;
}
