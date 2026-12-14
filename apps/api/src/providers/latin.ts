import Anthropic from '@anthropic-ai/sdk';
import { asciiDigits, findMarkers } from '@kenyx/shared';
import { z } from 'zod';
import { ProviderError } from '../errors.ts';
import { writeNumbers } from './numbers.ts';
import { brandCase, PHONETIC_LOANS, phoneticLeftovers, sentenceCase, typed } from './typed.ts';
import { anthropicError, outputFormat } from './text.ts';
import type { TokenUsage, TransliterationProvider } from './types.ts';

// What was said in Gujarati or Hindi, written in English letters the way people type it on a phone
// ("Maru naam Ramesh Patel chhe"). Transliterated, never translated. The checks below make sure no
// Indian script, number or owner marker got lost; otherwise the passage stays as it was said.

const SYSTEM = `You write one passage of a recorded business interview in English letters, the way Gujarati and Hindi speakers type their own language on a phone. An interviewer asks business owners about their name, contact number, business and products. The speech is Gujarati, Hindi, English or a mix, transcribed automatically, so one sentence may mix Gujarati, Devanagari and Latin script.

Rules:
- Transliterate, never translate. Keep every word, in the order it was said.
- Use the common, readable spelling people type: lowercase except at the start of a sentence and in names; no accents or diacritics; no capital letters inside words. Examples: છે → chhe, અને → ane, નામ → naam, મારું → maru, મારા → mara, અમે → ame, અમારી → amari, કરીએ → kariye, બનાવીએ છીએ → banaviye chhiye, વર્ષ → varsh, નું → nu. Hindi the same way: मेरा नाम ... है → mera naam ... hai.
- Words spoken in English stay in normal English spelling (business, machines, company, mobile), also when the transcription wrote them in Gujarati or Devanagari script (બિઝનેસ → business, મશીન્સ → machines).
- English words, brand names, product and technology names are written in their correct English spelling, never as they sound: ગૂગલ → Google, ફેસબુક → Facebook, વોટ્સએપ → WhatsApp, યુટ્યુબ → YouTube, ઇન્સ્ટાગ્રામ → Instagram, એન્ડ્રોઇડ → Android, આઇફોન → iPhone, વેબસાઇટ → website, સોફ્ટવેર → software, લેપટોપ → laptop, કમ્પ્યુટર → computer, ઓનલાઇન → online, ડિજિટલ → digital, માર્કેટિંગ → marketing, એન્જિનિયરિંગ → engineering. Brand names keep their capital letters.
- Names of people and places in their common Indian spelling, and business names in normal English spelling (Ramesh Patel, Rajkot, Ahmedabad, Prime Engineering).
- Write every number with digits 0-9, also when it was spoken in words: a phone number said digit by digit becomes one number (નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય becomes 9876543210), "double nine" is 99, પચીસ વર્ષ is 25 varsh, બસો મશીન is 200 machine. Never add, drop or guess a digit. A number that is part of a name stays as in the name (for example "3D Prints").
- The phrase "Next Business Owner" is a marker between interviews. Wherever it is said, in any script, write exactly: Next Business Owner
- The transcription sometimes mishears a word. Repair it only when the rest of the sentence makes it unambiguous (for example "I'm a CNC અને VMC machines બનાવીએ છીએ" was "Ame CNC ane VMC machines banaviye chhiye"). Never repair names or numbers.
- Add nothing, explain nothing, translate nothing.
- Earlier passages may be given for context only. Write only the passage itself.

Examples (passage, then answer):
મારું નામ રમેશ પટેલ છે. મારા બિઝનેસનું નામ પ્રાઈમ એન્જિનિયરિંગ છે.
Maru naam Ramesh Patel chhe. Mara business nu naam Prime Engineering chhe.

Ame CNC અને VMC મશીન્સ બનાવીએ છીએ.
Ame CNC ane VMC machines banaviye chhiye.

मारो मोबाइल नंबर નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે
Maro mobile number 9876543210 chhe

અમે પચીસ વર્ષથી શાહ ટ્રેડર્સ ચલાવીએ છીએ અને બસો મશીન વેચ્યા છે.
Ame 25 varsh thi Shah Traders chalaviye chhiye ane 200 machine vechya chhe.

मेरा नाम अमित शाह है, हम वाल्व बनाते हैं।
Mera naam Amit Shah hai, hum valve banate hain.`;

/** Added when a first answer still contained Indian script or odd spellings. */
const STRICT = `Your previous answer still contained Gujarati or Devanagari letters, accents, or capital letters inside words. Write every word in plain English letters as described, with no Indian script at all.`;
/** Added when a first answer wrote English words as they sound */
const spellEnglish = (words: string[]) =>
  `Your previous answer wrote English words as they sound. Write them in English spelling: ${words
    .map((w) => `${w} → ${PHONETIC_LOANS.get(w.toLowerCase())}`)
    .join(', ')}.`;

/** The written text as shown: numbers, brand spellings, English words, sentence starts. */
const finish = (latin: string) =>
  sentenceCase(
    brandCase(writeNumbers(latin)).replace(/[A-Za-z]+/g, (w) => PHONETIC_LOANS.get(w.toLowerCase()) ?? w),
  );

/** Added when a first answer changed or lost a number of the transcription. */
const keepDigits = (runs: string[]) =>
  `Your previous answer changed or lost a number. Write these numbers exactly as transcribed, digit for digit, even if one looks wrong: ${runs.join(', ')}. The operator corrects them later.`;

const answer = z.object({ latin: z.string() });

/** Gujarati or Devanagari script */
const INDIC = /[ऀ-ॿ઀-૿]/u;
/** Text in Indian script is written in English letters; Latin text passes through. */
export const needsLatin = (text: string) => INDIC.test(text);
/** Letters of scholarly romanisation (ā, ī, ṇ …), which people do not type */
const DIACRITICS = /[āīūṛṝḷēōṃṁḥṅñṇṭḍśṣ]/iu;

/**
 * Whether a text is not yet the plain, typed spelling: Indian script left, accents, or a capital
 * vowel inside a word ("banavIe chhIe").
 */
export function looksUnwritten(latin: string): boolean {
  if (INDIC.test(latin) || DIACRITICS.test(latin)) return true;
  return (latin.match(/[A-Za-z]+/g) ?? []).some((w) => /^[a-z]{2,}[AEIOU][a-z]*$/.test(w));
}

const digitsOf = (s: string) => writeNumbers(asciiDigits(s));

/** Numbers of what was said that the written text does not contain */
export function missingDigits(source: string, latin: string): string[] {
  const all = digitsOf(latin).replace(/\D/gu, '');
  return (digitsOf(source).match(/\d+/gu) ?? []).filter((run) => !all.includes(run));
}

/**
 * Whether the written text kept every number and the owner marker of what was said. Spoken digits
 * count too: "નવ આઠ સાત …" must come back as those digits.
 */
export function keepsFacts(source: string, latin: string): boolean {
  return !missingDigits(source, latin).length && keepsWords(source, latin);
}

/** Everything but the numbers: some text, and the owner marker if it was said. */
function keepsWords(source: string, latin: string): boolean {
  if (findMarkers(source).length && !/next\s*business\s*owners?/iu.test(latin)) return false;
  return latin.trim().length > 0;
}

/** What the passage looks like when Claude could not write it: the instant transliteration. */
export const isMachineTyped = (said: string, latin: string | null) =>
  needsLatin(said) && (latin === null || latin === typed(said));

export interface Latin {
  text: string;
  /** False when the passage was in English letters already, or stays as said because writing it failed */
  written: boolean;
  /**
   * True when a number differs from what speech recognition heard, after asking twice. Recognition
   * often mishears a Gujarati digit word ("છે" as "છ"), so the written text is shown anyway and
   * the review asks the operator to check the numbers.
   */
  numbersDiffer?: boolean;
  usage: TokenUsage;
}

/** One passage in English letters. Never throws for content: an unusable answer keeps the original. */
export async function toLatin(
  provider: TransliterationProvider,
  text: string,
  context: string[] = [],
): Promise<Latin> {
  const usage = { inputTokens: 0, outputTokens: 0 };
  if (!needsLatin(text)) return { text: writeNumbers(text), written: false, usage };
  let note: string | undefined;
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await provider.toLatin(text, context, note);
    usage.inputTokens += result.usage.inputTokens;
    usage.outputTokens += result.usage.outputTokens;
    const latin = result.text.trim();
    const unwritten = looksUnwritten(latin);
    // English words written as they sound ("gugal"): asked once more, then corrected here.
    const phonetic = attempt === 0 ? phoneticLeftovers(latin) : [];
    if (keepsFacts(text, latin) && !unwritten && !phonetic.length) {
      return { text: finish(latin), written: true, usage };
    }
    last = unwritten ? '' : latin;
    const missing = missingDigits(text, latin);
    note =
      [unwritten && STRICT, missing.length && keepDigits(missing), phonetic.length && spellEnglish(phonetic)]
        .filter(Boolean)
        .join('\n') || undefined;
  }
  if (last && keepsFacts(text, last)) return { text: finish(last), written: true, usage };
  if (last && keepsWords(text, last)) {
    return { text: finish(last), written: true, numbersDiffer: true, usage };
  }
  // The instant transliteration rather than Indian script; the review notes say it needs a look.
  return { text: typed(text), written: false, usage };
}

export class AnthropicLatin implements TransliterationProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;
  constructor(
    apiKey: string,
    readonly model = 'claude-haiku-5-5',
    private readonly effort: 'low' | 'medium' | 'high' = 'medium',
    baseURL?: string,
    timeoutMs = 15_000,
  ) {
    this.client = new Anthropic({ apiKey, baseURL, maxRetries: 0, timeout: timeoutMs });
  }

  async toLatin(
    text: string,
    context: string[],
    note?: string,
  ): Promise<{ text: string; usage: TokenUsage }> {
    const before = context.length
      ? `Said just before, for context only:\n<context>\n${context.join('\n')}\n</context>\n\n`
      : '';
    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 4000,
        // A short, literal task: speed matters more than deliberation.
        thinking: { type: 'disabled' },
        output_config: { effort: this.effort, format: outputFormat(answer) },
        system: note ? `${SYSTEM}\n\n${note}` : SYSTEM,
        messages: [
          {
            role: 'user',
            content: `${before}Write this passage in English letters:\n<passage>\n${text}\n</passage>`,
          },
        ],
      });
      if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
        throw new ProviderError(
          'permanent',
          'The passage could not be written out.',
          `${message.stop_reason}`,
        );
      }
      const raw = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const parsed = answer.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        throw new ProviderError('transient', 'The answer was unusable.', 'unexpected shape');
      }
      return {
        text: parsed.data.latin,
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      };
    } catch (err) {
      throw anthropicError(err);
    }
  }
}
