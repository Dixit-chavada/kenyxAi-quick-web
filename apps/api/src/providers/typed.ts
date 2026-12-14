import { LOANWORDS } from './loanwords.ts';
import { writeNumbers } from './numbers.ts';

// Gujarati and Devanagari script written in English letters at once, the way people type Gujarati
// and Hindi on a phone ("મારું નામ રમેશ પટેલ છે" → "Maru naam ramesh patel chhe"). Rough but instant:
// the live transcript never shows Indian script, and Claude replaces it with a careful version
// about a second later. Latin text and anything else passes through unchanged.

const GUJARATI = 0x0a80;
/** The two scripts share one layout, so one table serves both, by offset within the block. */
const DEVANAGARI = 0x0900;

const INHERENT = 'a';

const CONSONANTS: Record<number, string> = {
  0x15: 'k',
  0x16: 'kh',
  0x17: 'g',
  0x18: 'gh',
  0x19: 'n',
  0x1a: 'ch',
  0x1b: 'chh',
  0x1c: 'j',
  0x1d: 'jh',
  0x1e: 'n',
  0x1f: 't',
  0x20: 'th',
  0x21: 'd',
  0x22: 'dh',
  0x23: 'n',
  0x24: 't',
  0x25: 'th',
  0x26: 'd',
  0x27: 'dh',
  0x28: 'n',
  0x29: 'n',
  0x2a: 'p',
  0x2b: 'f',
  0x2c: 'b',
  0x2d: 'bh',
  0x2e: 'm',
  0x2f: 'y',
  0x30: 'r',
  0x31: 'r',
  0x32: 'l',
  0x33: 'l',
  0x34: 'l',
  0x35: 'v',
  0x36: 'sh',
  0x37: 'sh',
  0x38: 's',
  0x39: 'h',
  // Devanagari letters with a nukta
  0x58: 'q',
  0x59: 'kh',
  0x5a: 'g',
  0x5b: 'z',
  0x5c: 'r',
  0x5d: 'rh',
  0x5e: 'f',
  0x5f: 'y',
};
/** Sounds a nukta turns a letter into */
const NUKTA: Record<string, string> = { k: 'q', kh: 'kh', g: 'g', j: 'z', d: 'r', dh: 'rh', f: 'f', ph: 'f' };
/** Gujarati typists write ઝ as z */
const GUJARATI_ONLY: Record<number, string> = { 0x1d: 'z' };

const VOWELS: Record<number, string> = {
  0x05: 'a',
  0x06: 'aa',
  0x07: 'i',
  0x08: 'i',
  0x09: 'u',
  0x0a: 'u',
  0x0b: 'ru',
  0x0d: 'e',
  0x0e: 'e',
  0x0f: 'e',
  0x10: 'ai',
  0x11: 'o',
  0x12: 'o',
  0x13: 'o',
  0x14: 'au',
  0x60: 'ru',
  0x72: 'a',
};
const SIGNS: Record<number, string> = {
  0x3e: 'aa',
  0x3f: 'i',
  0x40: 'i',
  0x41: 'u',
  0x42: 'u',
  0x43: 'ru',
  0x44: 'ru',
  0x45: 'e',
  0x46: 'e',
  0x47: 'e',
  0x48: 'ai',
  0x49: 'o',
  0x4a: 'o',
  0x4b: 'o',
  0x4c: 'au',
  0x62: 'lru',
  0x63: 'lru',
};
const VIRAMA = 0x4d;
const NUKTA_SIGN = 0x3c;
const CHANDRABINDU = 0x01;
const ANUSVARA = 0x02;
const VISARGA = 0x03;
const AVAGRAHA = 0x3d;
const DANDA = [0x64, 0x65];

/** Very common words, spelled as people type them */
const WORDS: Record<string, string> = {};
const words = (pairs: string) =>
  pairs
    .trim()
    .split(/\s*,\s*/u)
    .forEach((pair) => {
      const [script, latin] = pair.split('=');
      WORDS[script!.trim()] = latin!.trim();
    });
// Gujarati
words(`મારું=maru, મારુ=maru, મારો=maro, મારી=mari, મારા=mara, તમારું=tamaru, તમારુ=tamaru, તમારો=tamaro,
  તમારી=tamari, તમારા=tamara, અમારું=amaru, અમારુ=amaru, અમારો=amaro, અમારી=amari, અમારા=amara,
  અમે=ame, તમે=tame, હું=hu, શું=shu, છું=chhu, છો=chho, છીએ=chhiye, છે=chhe, નથી=nathi, હતું=hatu,
  હતો=hato, હતી=hati, હતા=hata, કે=ke, તો=to, એ=e, આ=aa, ને=ne, પણ=pan, હા=ha, ના=na, નું=nu, નો=no,
  ની=ni, માં=ma, થી=thi, નામ=naam, અને=ane, શુ=shu, કરીએ=kariye, બનાવીએ=banaviye, વર્ષ=varsh,
  બિઝનેસ=business, બિઝનેશ=business, મોબાઇલ=mobile, મોબાઈલ=mobile, નંબર=number, મશીન=machine,
  મશીન્સ=machines, કંપની=company, ફેક્ટરી=factory, ઓફિસ=office, પ્રોડક્ટ=product, સર્વિસ=service,
  નેક્સ્ટ=next, ઓનર=owner, ઍન્ડ=and`);
// Hindi
words(`मेरा=mera, मेरी=meri, मेरे=mere, है=hai, हैं=hain, हम=hum, आप=aap, का=ka, की=ki, के=ke,
  में=mein, नाम=naam, और=aur, नंबर=number, मोबाइल=mobile, बिज़नेस=business, बिजनेस=business, कंपनी=company,
  यह=yeh, वह=voh, हमारा=hamara, हमारी=hamari, हमारे=hamare, आपका=aapka, नहीं=nahi, भी=bhi, तो=to,
  था=tha, थे=the, थी=thi, कर=kar, करते=karte, बनाते=banate, मशीन=machine, नेक्स्ट=next`);
/** Endings typed as a separate word after an English word: "બિઝનેસનું" → "business nu" */
const ENDINGS = ['નું', 'નો', 'ની', 'ના', 'માં', 'થી', 'ને', 'નુ', 'का', 'की', 'के', 'में'];

interface Unit {
  consonant: string;
  /** null: the inherent vowel, not yet decided; '': none (virama) */
  vowel: string | null;
  nasal: boolean;
  visarga: boolean;
  /** The consonant was joined to the next one by a virama */
  joined: boolean;
}

const offsetOf = (ch: string): { at: number; gujarati: boolean } | null => {
  const cp = ch.codePointAt(0)!;
  if (cp >= GUJARATI && cp <= GUJARATI + 0x7f) return { at: cp - GUJARATI, gujarati: true };
  if (cp >= DEVANAGARI && cp <= DEVANAGARI + 0x7f) return { at: cp - DEVANAGARI, gujarati: false };
  return null;
};

function transliterateWord(word: string): string {
  const units: Unit[] = [];
  let out = '';
  let gujaratiWord = false;
  const flush = () => {
    out += spell(units, gujaratiWord);
    units.length = 0;
  };
  for (const ch of word) {
    const o = offsetOf(ch);
    if (!o) {
      flush();
      out += ch;
      continue;
    }
    const { at, gujarati } = o;
    gujaratiWord = gujarati;
    const last = units.at(-1);
    if (at >= 0x66 && at <= 0x6f) {
      flush();
      out += String(at - 0x66);
    } else if (DANDA.includes(at)) {
      flush();
      out += '.';
    } else if (CONSONANTS[at] !== undefined) {
      const consonant = (gujarati && GUJARATI_ONLY[at]) || CONSONANTS[at]!;
      units.push({ consonant, vowel: null, nasal: false, visarga: false, joined: false });
    } else if (VOWELS[at] !== undefined) {
      units.push({ consonant: '', vowel: VOWELS[at]!, nasal: false, visarga: false, joined: false });
    } else if (SIGNS[at] !== undefined && last) {
      last.vowel = SIGNS[at]!;
    } else if (at === VIRAMA && last) {
      last.vowel = '';
      last.joined = true;
    } else if (at === NUKTA_SIGN && last) {
      last.consonant = NUKTA[last.consonant] ?? last.consonant;
    } else if ((at === ANUSVARA || at === CHANDRABINDU) && last) {
      last.nasal = true;
    } else if (at === VISARGA && last) {
      last.visarga = true;
    } else if (at === AVAGRAHA) {
      // a lengthening mark: nothing to write
    }
  }
  flush();
  return out;
}

/** Decides the inherent vowels and writes one run of letters. */
function spell(units: Unit[], gujarati: boolean): string {
  const n = units.length;
  if (!n) return '';
  const vowelOf = (i: number) => units[i]!.vowel;
  // The last letter keeps no inherent vowel ("નામ" → naam), unless it is the only one or ends a
  // cluster ("મિત્ર" → mitra).
  const last = units[n - 1]!;
  if (last.vowel === null) {
    // Only after r and y: "મિત્ર" → mitra, "સત્ય" → satya, but "ટ્રેડર્સ" → tredars.
    const cluster = n > 1 && units[n - 2]!.joined && /^(r|y)$/.test(last.consonant);
    last.vowel = (n === 1 || cluster) && last.consonant ? INHERENT : '';
  }
  // A middle inherent vowel between a vowel and a consonant with a vowel is not spoken
  // ("કરવાનું" → karvanu, "બિઝનેસ" → biznes). Never twice in a row.
  for (let i = 1; i < n - 1; i++) {
    const u = units[i]!;
    if (u.vowel !== null) continue;
    // An undecided vowel before this one is the first letter's, which is always spoken.
    const before = vowelOf(i - 1);
    const voicedBefore = before === null || before !== '';
    const next = units[i + 1]!;
    const nextVoiced = next.consonant !== '' && next.vowel !== '';
    u.vowel = voicedBefore && nextVoiced ? '' : INHERENT;
  }
  for (const u of units) if (u.vowel === null) u.vowel = INHERENT;

  // A long ā is typed "aa" only in words of one syllable ("નામ" → naam, "પાંચ" → paanch); in longer
  // words people type a: "ચાવડા" → chavda, "ગુજરાત" → gujarat.
  const syllables = units.filter((u) => u.vowel !== '').length;
  let text = '';
  units.forEach((u, i) => {
    let vowel = u.vowel!;
    if (vowel === 'aa' && syllables > 1) vowel = 'a';
    // "છીએ" → chhiye, "કરીએ" → kariye: a y between i and a following vowel.
    if (!u.consonant && i > 0 && /i$/.test(text)) text += 'y';
    text += u.consonant + vowel;
    if (u.nasal) {
      const following = units[i + 1]?.consonant ?? '';
      // A final nasal is barely heard in Gujarati, and after u in Hindi too: "મારું" → maru,
      // "રાજકોટમાં" → rajkotma.
      if (!following && (gujarati || vowel.endsWith('u'))) {
        // nothing
      } else text += /^(p|f|b|bh|m)$/.test(following) ? 'm' : 'n';
    }
    if (u.visarga) text += 'h';
  });
  // "શાહ" → shah
  return text.replace(/aah$/u, 'ah');
}

const INDIC_WORD = /[ऀ-ॿ઀-૿]+/gu;
const INDIC = /[ऀ-ॿ઀-૿]/u;

/**
 * The lookup form of a word: Devanagari moved to the Gujarati block, long and short vowels, nukta,
 * chandrabindu and the English-sound vowels (ॉ, ॅ) folded, so that spelling variants meet.
 */
function loanKey(word: string): string {
  let key = '';
  for (const ch of word.normalize('NFC')) {
    let cp = ch.codePointAt(0)!;
    if (cp >= DEVANAGARI && cp <= DEVANAGARI + 0x7f) cp += GUJARATI - DEVANAGARI;
    if (cp === 0x200c || cp === 0x200d || cp === 0x0abc) continue;
    const fold: Record<number, number> = {
      0x0ac0: 0x0abf, // ી → િ
      0x0ac2: 0x0ac1, // ૂ → ુ
      0x0ac9: 0x0acb, // ૉ → ો
      0x0ac5: 0x0ac7, // ૅ → ે
      0x0a91: 0x0a93, // ઑ → ઓ
      0x0a8d: 0x0a8f, // ઍ → એ
      0x0a88: 0x0a87, // ઈ → ઇ
      0x0a8a: 0x0a89, // ઊ → ઉ
      0x0a81: 0x0a82, // ઁ → ં
      0x0ac8: 0x0ac7, // ૈ → ે ("लैपटॉप")
      0x0a90: 0x0a8f, // ઐ → એ
    };
    key += String.fromCodePoint(fold[cp] ?? cp);
  }
  // A nasal sign and a nasal letter with virama are the same sound: "इंस्टाग्राम" = "ઇન્સ્ટાગ્રામ".
  return key.replace(/[\u0a82]/gu, 'ન્').replace(/[ઙઞણમ]્/gu, 'ન્');
}

/** English words and names, keyed by their lookup form */
const LOANS = new Map<string, string>();
for (const pair of LOANWORDS.split(/\s*,\s*/u)) {
  const [script, english] = pair.split('=');
  if (script?.trim() && english?.trim()) LOANS.set(loanKey(script.trim()), english.trim());
}

/** A word in English letters; `exact` when its spelling must not be changed (an English name). */
function typeWord(word: string): { text: string; exact: boolean } {
  const known = WORDS[word];
  if (known) return { text: known, exact: false };
  const loan = LOANS.get(loanKey(word));
  if (loan) return { text: loan, exact: true };
  for (const ending of ENDINGS) {
    const stem = word.slice(0, -ending.length);
    if (!word.endsWith(ending) || !stem || !WORDS[ending]) continue;
    const stemText = WORDS[stem] ?? LOANS.get(loanKey(stem));
    if (stemText) return { text: `${stemText} ${WORDS[ending]}`, exact: true };
  }
  return { text: transliterateWord(word).toLowerCase(), exact: false };
}

/**
 * Words that phonetic typing makes of English words ("gugal", "vebsait"), with their spelling.
 * Short ones are left out: they are often Gujarati words as well ("kar").
 */
export const PHONETIC_LOANS = new Map<string, string>();
for (const [key, english] of LOANS) {
  const phonetic = transliterateWord(key).toLowerCase();
  if (phonetic.length >= 5 && phonetic !== english.toLowerCase() && !/\s/u.test(english)) {
    PHONETIC_LOANS.set(phonetic, english);
  }
}

/** Phonetic spellings of English words left in a text */
export const phoneticLeftovers = (text: string) =>
  (text.match(/[A-Za-z]+/g) ?? []).filter((w) => PHONETIC_LOANS.has(w.toLowerCase()));

/**
 * Brand names in their own spelling wherever they appear: "google" → Google, "whatsapp" →
 * WhatsApp. Only the brands, the first block of the word list: "private" stays a word.
 */
const BRANDS = new Map(
  LOANWORDS.trim()
    .split(/\n\s*\n/u)[0]!
    .split(/\s*,\s*/u)
    .map((pair) => pair.split('=')[1]?.trim() ?? '')
    .filter((v) => v && !/\s/u.test(v))
    .map((v) => [v.toLowerCase(), v] as const),
);
export const brandCase = (text: string) =>
  text.replace(/[A-Za-z]+/g, (w) => (w === w.toLowerCase() ? (BRANDS.get(w) ?? w) : w));

/** A capital letter at the start of each sentence; nothing else changes. */
export const sentenceCase = (text: string) =>
  text.replace(
    /(^|[.!?।]\s+|\n\s*)(\p{Ll})/gu,
    (_m, before: string, letter: string) => before + letter.toUpperCase(),
  );

/**
 * Text in English letters, at once: Gujarati and Devanagari words transliterated, numbers as
 * digits, sentences capitalised. Text without Indian script only gets the number rules.
 */
export function typed(text: string): string {
  if (!INDIC.test(text)) return writeNumbers(text);
  // Phonetic English that speech recognition already wrote in Latin letters is not touched here.
  const latin = text.replace(INDIC_WORD, (w) => typeWord(w.normalize('NFC')).text);
  return sentenceCase(writeNumbers(latin));
}

/**
 * Transcript text as the app shows it: typed in English letters, unless the organization keeps the
 * script it was spoken in (LATIN_SCRIPT=false). Numbers are digits either way.
 */
export const display = (latinScript: boolean, text: string) =>
  latinScript ? typed(text) : writeNumbers(text);
