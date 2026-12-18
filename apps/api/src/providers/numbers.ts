import { asciiDigits, plainDigits } from '@kenyx/shared';

// Spoken numbers written as digits in the English transcript, without guessing:
// - a run of spoken digits ("nine eight seven …", "નવ આઠ સાત …", "double nine", mixed with digit
//   groups) becomes one number, exactly the digits heard, however many there are;
// - digit groups of a phone number ("98765 43210", "+91 98765-43210") are joined into one;
// - English number words ("two hundred", "twenty five", "nineteen ninety eight") become digits.
// Digits that were already digits are never changed, and a number inside a name ("3D Prints",
// "Seven Hills") is left alone. Gujarati and Hindi amounts in words ("pachees") are left to Claude,
// which writes the passage in English letters.

const DIGIT: Record<string, string> = {};
const add = (digit: string, words: string) => words.split(' ').forEach((w) => (DIGIT[w] = digit));
// English, Gujarati, English said in Gujarati script, Hindi, English said in Devanagari, and
// Gujarati and Hindi typed in English letters. Fewer than three in a row are never read as a number.
add('0', 'zero શૂન્ય શુન્ય ઝીરો शून्य ज़ीरो जीरो shunya shoonya');
add('1', 'one એક વન एक वन ek');
add('2', 'two બે ટુ दो टू be do');
add('3', 'three ત્રણ થ્રી तीन थ्री tran teen');
add('4', 'four ચાર ફોર चार फोर char chaar');
add('5', 'five પાંચ ફાઈવ ફાઇવ पांच पाँच फाइव panch paanch');
add('6', 'six છ છહ સિક્સ छह छः छे सिक्स chha chhah');
add('7', 'seven સાત સેવન सात सेवन saat');
add('8', 'eight આઠ એઈટ એઇટ आठ एट aath');
add('9', 'nine નવ નાઈન નાઇન नौ नाइन nav nau');
const TIMES: Record<string, number> = {
  double: 2,
  triple: 3,
  ડબલ: 2,
  ટ્રિપલ: 3,
  ટ્રીપલ: 3,
  डबल: 2,
  ट्रिपल: 3,
};

/** Fewer spoken digits than this are words in a sentence ("one or two"), not a number. */
const MIN_SPOKEN_DIGITS = 3;

const TOKENS = /\+?\d+|[\p{L}\p{M}]+|[^\p{L}\p{M}\d+]+|\+/gu;
/** What may stand between the parts of one number */
const INSIDE = /^(?:[ \t]*[-–,][ \t]*|[ \t]+)$/u;
const isWord = (t: string) => /^[\p{L}\p{M}]+$/u.test(t);
const isDigits = (t: string) => /^\+?\d+$/u.test(t);

/** An Indian mobile or landline number, with or without +91 or a leading 0. */
function isPhone(digits: string, plus: boolean): boolean {
  if (plus) return /^91[6-9]\d{9}$/.test(digits);
  return /^(?:[6-9]\d{9}|0\d{10}|91[6-9]\d{9})$/.test(digits);
}

/** Spoken digit runs and the groups of phone numbers. */
function writeDigitRuns(text: string): string {
  const tokens = text.match(TOKENS) ?? [];
  const out: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const run = readRun(tokens, i);
    if (!run) {
      out.push(tokens[i]!);
      i++;
      continue;
    }
    const { end, digits, spoken, groups, plus } = run;
    const join = spoken ? digits.length >= MIN_SPOKEN_DIGITS : groups > 1 && isPhone(digits, plus);
    if (join) out.push((plus ? '+' : '') + digits);
    else out.push(...tokens.slice(i, end));
    i = end;
  }
  return out.join('');
}

function readRun(tokens: string[], start: number) {
  let digits = '';
  let spoken = false;
  let groups = 0;
  let end = start;
  const plus = tokens[start]!.startsWith('+');
  for (let i = start; i < tokens.length;) {
    const token = tokens[i]!;
    const lower = token.toLowerCase();
    const next = tokens[i + 1];
    // Digits glued to letters ("3D") belong to a name.
    const glued = (k: number) => tokens[k] !== undefined && isWord(tokens[k]!);
    if (
      isDigits(token) &&
      (i === start || !token.startsWith('+')) &&
      !glued(i + 1) &&
      !(i > 0 && glued(i - 1))
    ) {
      digits += asciiDigits(token).replace('+', '');
      groups++;
      i++;
    } else if (DIGIT[lower]) {
      digits += DIGIT[lower];
      spoken = true;
      i++;
    } else if (
      TIMES[lower] &&
      next !== undefined &&
      INSIDE.test(next) &&
      DIGIT[tokens[i + 2]?.toLowerCase() ?? '']
    ) {
      digits += DIGIT[tokens[i + 2]!.toLowerCase()]!.repeat(TIMES[lower]!);
      spoken = true;
      i += 3;
    } else break;
    end = i;
    // Continue only over a separator that leads to more of the number.
    if (tokens[i] === undefined || !INSIDE.test(tokens[i]!)) break;
    const after = tokens[i + 1]?.toLowerCase() ?? '';
    if (!(isDigits(after) || DIGIT[after] || TIMES[after])) break;
    i++;
  }
  return end > start ? { end, digits, spoken, groups, plus } : null;
}

// ---------- English number words ----------

const UNITS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};
const TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const SCALES: Record<string, number> = {
  thousand: 1_000,
  lakh: 100_000,
  lakhs: 100_000,
  million: 1_000_000,
  crore: 10_000_000,
  crores: 10_000_000,
};
type Kind = 'unit' | 'teen' | 'tens' | 'hundred' | 'scale' | 'and';

/** Reads "two hundred and fifty", "twenty-five", "fifteen hundred", "nineteen ninety eight". */
function readCardinal(tokens: string[], start: number) {
  let total = 0;
  let current = 0;
  let last: Kind | null = null;
  let lastScale = Infinity;
  let words = 0;
  let end = start;
  let i = start;
  for (;;) {
    const w = tokens[i]?.toLowerCase() ?? '';
    let kind: Kind | null = null;
    if (
      UNITS[w] &&
      (last === null || last === 'tens' || last === 'hundred' || last === 'scale' || last === 'and')
    ) {
      current += UNITS[w];
      kind = 'unit';
    } else if (TEENS[w] && (last === null || last === 'hundred' || last === 'scale' || last === 'and')) {
      current += TEENS[w];
      kind = 'teen';
    } else if (TENS[w] && (last === null || last === 'hundred' || last === 'scale' || last === 'and')) {
      current += TENS[w];
      kind = 'tens';
    } else if ((TENS[w] || TEENS[w]) && words === 1 && (current === 19 || current === 20)) {
      // A year: "nineteen ninety eight", "twenty twenty five".
      current = current * 100 + (TENS[w] ?? TEENS[w]!);
      kind = TENS[w] ? 'tens' : 'teen';
    } else if (w === 'hundred' && (last === 'unit' || last === 'teen') && current < 100) {
      current *= 100;
      kind = 'hundred';
    } else if (SCALES[w] && SCALES[w] < lastScale && current > 0 && last !== 'and') {
      total += current * SCALES[w];
      current = 0;
      lastScale = SCALES[w];
      kind = 'scale';
    } else if (w === 'and' && (last === 'hundred' || last === 'scale')) {
      kind = 'and';
    }
    if (!kind) break;
    last = kind;
    i++;
    if (kind !== 'and') {
      words++;
      end = i;
    }
    // Words of one number are separated by a space or a hyphen.
    const sep = tokens[i];
    if (sep === undefined || !/^[ \t]*-?[ \t]*$/u.test(sep) || !sep.length) break;
    i++;
  }
  return words ? { end, value: total + current, words } : null;
}

function writeCardinals(text: string): string {
  const tokens = text.match(TOKENS) ?? [];
  const out: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i]!;
    const run = isWord(token) ? readCardinal(tokens, i) : null;
    const before = out.join('').trimEnd();
    const sentenceStart = !before || /[.!?।:\n"“(]$/u.test(before);
    // A capitalised number word inside a sentence is part of a name ("Seven Hills").
    const capital = /^\p{Lu}/u.test(token);
    const following = run ? tokens.slice(run.end, run.end + 2).join('') : '';
    const named = capital && (!sentenceStart || /^[ \t]+\p{Lu}/u.test(following));
    if (!run || named || (run.words === 1 && run.value < 2)) {
      out.push(token);
      i++;
      continue;
    }
    out.push(String(run.value));
    i = run.end;
  }
  return out.join('');
}

/**
 * Groups of digits that together make a phone number, also across a line break: a number read
 * out with pauses arrives in several turns ("98765" then "43210").
 */
function joinPhoneGroups(text: string): string {
  return text.replace(
    /(?<![\p{L}\p{M}\d])\+?\d+(?:[ \t]*(?:[-–,]|\n)?[ \t]*\d+)+(?![\p{L}\p{M}\d])/gu,
    (run) => {
      const plus = run.startsWith('+');
      const digits = run.replace(/\D/gu, '');
      return isPhone(digits, plus) ? (plus ? '+' : '') + digits : run;
    },
  );
}

/** Writes spoken numbers as digits. Running it twice changes nothing more. */
export function writeNumbers(text: string): string {
  return joinPhoneGroups(writeCardinals(writeDigitRuns(plainDigits(text))));
}
