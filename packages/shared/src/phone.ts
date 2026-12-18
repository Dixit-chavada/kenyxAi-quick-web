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
  for (const token of asciiDigits(plainDigits(s))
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

// ---------- Quick lead capture: an Indian mobile number, typed or spoken ----------

/**
 * Digits as people say them in English letters (Gujarati and Hindi), in addition to DIGIT_WORDS.
 * Only for reading a mobile number, so they never change how transcripts are read.
 */
const SPOKEN: Record<string, string> = {};
const spoken = (digit: string, words: string) => words.split(' ').forEach((w) => (SPOKEN[w] = digit));
spoken('0', 'shoonya sunya mindu nil મીંડું મીંડુ');
spoken('1', 'ik');
spoken('2', 'do be bey tu');
spoken('3', 'tin tren');
spoken('4', 'char');
spoken('5', 'paach');
spoken('6', 'chha chhah chheh chah');
spoken('7', 'sat');
spoken('8', 'ath aat');
spoken('9', 'nav nao');
// English digits as they are said inside Gujarati and Hindi ("નાઇન એઇટ", "नाइन एट"), in the spellings speech
// recognition gives them, and as our own transliteration writes those ("nain eit sevan siks faiv").
const ENGLISH: Record<string, string> = {};
const english = (digit: string, words: string) =>
  words
    .normalize('NFC')
    .split(' ')
    .forEach((w) => (ENGLISH[w] = SPOKEN[w] = digit));
english('0', 'ziro zeero jiro jero jeero ઝિરો જીરો જિરો ઝેરો ज़िरो जिरो ज़ीरो');
english('1', 'van wan vun von વૉન वन');
english('2', 'too tu ટૂ टू टु');
english('3', 'thri thre tri થ્રિ थ्री थ्रि');
english('4', 'for phor foor faur ફૉર फोर फ़ोर फॉर');
english('5', 'faiv faive faayv phaiv fayav fayv ફાઇવ ફાયવ फाइव फ़ाइव फाईव फायव');
english('6', 'siks sikas sics sicks સીક્સ सिक्स सीक्स');
english('7', 'sevan sewan sevn saven સેવેન સૅવન सेवन सेवेन सॅवन');
english('8', 'et eit eyt ait aeit એઇટ ઍઇટ ઍઈટ એટ ઐટ एट ऐट एइट एईट');
english('9', 'nain naain nayan nayn naeen નાઇન નાયન नाइन नाईन नायन');
/**
 * Words that are also ordinary words ("will be", "do", "oh"): a digit only between other digits,
 * never at the start or end of a number. "છે" / "chhe" ("is") is never a digit.
 */
const AMBIGUOUS = new Set(
  'do be bey tu too for tri et ait van wan von nayan sat tin oh nil chah aat એટ एट वन'.split(' '),
);
const TIMES: Record<string, number> = {
  ...MULTIPLIER,
  dabal: 2,
  dabbal: 2,
  dubal: 2,
  ડબ્બલ: 2,
  डब्बल: 2,
  tripal: 3,
  trippal: 3,
  tribble: 3,
  ટ્રીપલ: 3,
  ट्रीपल: 3,
};
const PLUS = new Set(['+', 'plus', 'પ્લસ', 'प्लस']);

const PLAIN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** "for", "tu", "too" before a number are words, unless the number is incomplete without them */
const LEAD_WORDS = new Set(['for', 'tu', 'too']);
const wordOf = (token: string | undefined) => token?.normalize('NFC').toLowerCase() ?? '';

/**
 * English digits in the spellings of Gujarati and Hindi speech ("nain et sevan", "નાઇન એઇટ", "नाइन एट")
 * written as plain English ones ("nine eight seven"), for every reader of numbers in a transcript.
 * Only where somebody reads out digits: three digits in a row or more. Everything else stays as it is.
 */
export function plainDigits(text: string): string {
  const tokens = text.match(/[\p{L}\p{M}]+|[\d૦-૯०-९]+|[^\p{L}\p{M}\d]+/gu) ?? [];
  const digitOf = (token: string) => {
    const w = wordOf(token);
    if (/^[\d૦-૯०-९]+$/.test(w)) return asciiDigits(w);
    return DIGIT_WORDS[w] ?? SPOKEN[w] ?? null;
  };
  const member = (token: string | undefined) =>
    token !== undefined && (digitOf(token) !== null || !!TIMES[wordOf(token)]);
  for (let i = 0; i < tokens.length; i++) {
    if (!member(tokens[i])) continue;
    const run = [i];
    while (/^(?:[ \t]*[-–,][ \t]*|[ \t]+)$/u.test(tokens[i + 1] ?? '') && member(tokens[i + 2]))
      run.push((i += 2));
    const words = run.map((at) => wordOf(tokens[at]));
    const sure = words.filter((w) => !AMBIGUOUS.has(w) && !TIMES[w]);
    if (sure.length < 3) continue;
    const inEnglish = sure.filter((w) => w in ENGLISH).length >= 3;
    let from = 0;
    let to = run.length;
    if (!inEnglish) {
      while (AMBIGUOUS.has(words[from]!)) from++;
      while (AMBIGUOUS.has(words[to - 1]!)) to--;
    } else if (LEAD_WORDS.has(words[0]!) && recognizeMobile(words.slice(1).join(' ')).phone) from++;
    for (const [k, w] of words.entries()) {
      if (k < from || k >= to) continue;
      if (w in ENGLISH) tokens[run[k]!] = PLAIN[Number(ENGLISH[w])]!;
      else if (TIMES[w] && !MULTIPLIER[w]) tokens[run[k]!] = TIMES[w] === 2 ? 'double' : 'triple';
    }
  }
  return tokens.join('');
}

/** The longest words first, so "છહ" is not read as "છ" and something left over */
const SCRIPT_DIGITS = Object.entries(DIGIT_WORDS)
  .filter(([w]) => /^[\u0900-\u097F\u0A80-\u0AFF]+$/u.test(w))
  .sort(([a], [b]) => b.length - a.length);

/**
 * Digit words written as one ("છત્રણ" for "છ ત્રણ"), as speech recognition does: their digits, or null.
 * Only in Gujarati or Devanagari script, and only when the whole word is digit words.
 */
function gluedDigits(word: string): string | null {
  for (const [w, digit] of SCRIPT_DIGITS) {
    if (!word.startsWith(w)) continue;
    if (w === word) return digit;
    const rest = gluedDigits(word.slice(w.length));
    if (rest) return digit + rest;
  }
  return null;
}

type Piece =
  | { kind: 'digits'; value: string; spoken: boolean; ambiguous: boolean; english?: boolean; leads?: boolean }
  | { kind: 'times'; times: number };

/** Runs of digits in text: written digits, digit words and "double"/"triple" next to each other. */
function digitRuns(text: string): { digits: string; plus: boolean; spoken: boolean }[] {
  const runs: { pieces: Piece[]; plus: boolean }[] = [];
  let current: { pieces: Piece[]; plus: boolean } = { pieces: [], plus: false };
  const end = () => {
    if (current.pieces.length) runs.push(current);
    current = { pieces: [], plus: false };
  };
  // Spaces, dashes, dots and brackets join the parts of one number; other punctuation and words end it.
  for (const token of asciiDigits(text.normalize('NFC'))
    .toLowerCase()
    .match(/\+|\d+|[\p{L}\p{M}]+|[,;/|:&]/gu) ?? []) {
    if (/^\d+$/.test(token)) {
      current.pieces.push({ kind: 'digits', value: token, spoken: false, ambiguous: false });
    } else if (PLUS.has(token)) {
      end();
      current.plus = true;
    } else if (TIMES[token]) {
      current.pieces.push({ kind: 'times', times: TIMES[token] });
    } else if (DIGIT_WORDS[token] || SPOKEN[token]) {
      current.pieces.push({
        kind: 'digits',
        value: (DIGIT_WORDS[token] ?? SPOKEN[token])!,
        spoken: true,
        ambiguous: AMBIGUOUS.has(token),
        english: token in ENGLISH,
        leads: LEAD_WORDS.has(token),
      });
    } else {
      // Inside a number only: after digits already read
      const glued = current.pieces.length ? gluedDigits(token) : null;
      if (glued) current.pieces.push({ kind: 'digits', value: glued, spoken: true, ambiguous: false });
      else end();
    }
  }
  end();
  const compose = (pieces: Piece[]) => {
    let digits = '';
    let times = 1;
    let said = false;
    for (const p of pieces) {
      if (p.kind === 'times') {
        times = p.times;
        said = true;
        continue;
      }
      digits += p.value[0]!.repeat(times) + p.value.slice(1);
      times = 1;
      said ||= p.spoken;
    }
    return { digits, spoken: said };
  };
  return runs.flatMap(({ pieces, plus }) => {
    // Somebody reading a number out in English: there "et", "van" and "tu" are digits at its edges too,
    // and leaving one out would turn eleven digits into a number nobody said.
    const inEnglish = pieces.filter((p) => p.kind === 'digits' && p.english && !p.ambiguous).length >= 3;
    const ambiguous = (p: Piece | undefined) =>
      p?.kind === 'digits' && p.ambiguous && !(inEnglish && p.english);
    // "double" with nothing after it is not part of the number.
    while (pieces.at(-1)?.kind === 'times') pieces.pop();
    // An ordinary word at the start ("will be 98…") is never part of it; one at the end only when
    // the number is complete without it.
    let from = 0;
    while (ambiguous(pieces[from])) from++;
    let to = pieces.length;
    while (to > from && ambiguous(pieces[to - 1])) to--;
    const variants = [];
    for (let end = to; end <= pieces.length; end++) variants.push(compose(pieces.slice(from, end)));
    const first = pieces[0];
    if (inEnglish && first?.kind === 'digits' && first.leads) variants.push(compose(pieces.slice(1)));
    const chosen = variants.find((v) => indianMobile(v.digits)) ?? variants[0]!;
    return chosen.digits ? [{ ...chosen, plus }] : [];
  });
}

/** +91XXXXXXXXXX for an Indian mobile number (10 digits from 6 to 9), with or without 0, 91 or 0091. */
function indianMobile(digits: string): string | null {
  let d = digits;
  if (d.startsWith('0091')) d = d.slice(4);
  else if (d.length === 13 && d.startsWith('910')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

/** Every complete Indian mobile number in a text, each once. */
export function mobileNumbers(text: string): string[] {
  return [...new Set(digitRuns(text).flatMap((r) => indianMobile(r.digits) ?? []))];
}

export interface MobileResult {
  /** E.164 ("+919876543210"), or null when no complete Indian mobile number was recognised */
  phone: string | null;
  /** What was typed or heard, tidied, for a person to read */
  heard: string;
  /** Someone should look at it: incomplete, not a mobile number, or more than one number */
  check: boolean;
  /** The number was said in words */
  spoken: boolean;
  /** The digits read, of the mobile number found or else of the longest number ("987654321") */
  digits: string;
}

/**
 * Recognises an Indian mobile number in what was typed or said: "98765 43210", "+91-98765-43210",
 * "098765 43210", "nine eight seven six five double four three two one", "નવ આઠ …", "नौ आठ …".
 * Never completes, guesses or repairs digits: anything else is kept as heard and marked for a check.
 */
export function recognizeMobile(input: string): MobileResult {
  const heard = input.replace(/\s+/g, ' ').trim().slice(0, 80);
  const runs = digitRuns(input);
  const found = runs.find((r) => !(r.plus && !r.digits.startsWith('91')) && indianMobile(r.digits));
  // The same number said again to confirm it is one number
  const numbers = new Set(
    runs.filter((r) => r.digits.length >= 6).map((r) => indianMobile(r.digits) ?? r.digits),
  ).size;
  const phone = found ? indianMobile(found.digits) : null;
  const longest = runs.reduce<(typeof runs)[number] | undefined>(
    (best, r) => (!best || r.digits.length > best.digits.length ? r : best),
    undefined,
  );
  return {
    phone,
    heard,
    check: !phone || numbers > 1,
    spoken: found ? found.spoken : runs.some((r) => r.spoken),
    digits: (found ?? longest)?.digits ?? '',
  };
}
