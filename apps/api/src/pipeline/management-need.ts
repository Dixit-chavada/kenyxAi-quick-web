import { asciiDigits } from '@kenyx/shared';

/*
 * The owner's plainest way to ask for an admin panel: "Mare holesale business chhe, management mate
 * website joie chhe". The AI reads it too; it is also read in code because it must never be missed.
 * Understands English letters, Gujarati and Devanagari, with the spellings people type.
 *
 * Only the owner's own words count: questions, and words about "your business", are passed over.
 */

/** Words only, lower case, one space between them. */
export const squash = (s: string) =>
  asciiDigits(s.normalize('NFC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** Any of the words, whole: \b does not work outside English letters, so texts have spaces around. */
const anyOf = (...words: string[]) => new RegExp(` (?:${words.join('|')}) `, 'u');

const MANAGEMENT = 'm[ae]n[ae]?[gj]e?me?nt';
/** "management mate", "manage karva", "sambhalva", "to manage", in any of the three scripts. */
const MANAGE = anyOf(
  `${MANAGEMENT} (?:mane |mare )?(?:mate|maate|mat|mane|mare|karva|karwa|karne|ke liye|k liye)`,
  '(?:manage|menage|manej|menej|maintain|handle) (?:karva|karwa|karvi|karvu|karne|karna|kari|kar|thai|thay)',
  'sam?bh?alv[aiue]',
  'sam?bh?alwa',
  'sambhaln[ea]',
  // "to manage it", never "we help to manage property": what is managed is the owner's own
  '(?:to|for|can) (?:manage|managing|maintain|maintaining|handle|handling) (?:my|our|it|this|everything|all|the (?:business|shop|store|company|stock|orders|accounts))',
  `for (?:the |my |our |its )?(?:business )?${MANAGEMENT}`,
  'મેનેજમેન્ટ (?:માટે|કરવા)',
  'મેનેજ (?:કરવા|કરી|થાય)',
  'સંભાળવા',
  'मैनेजमेंट (?:के लिए|के लिये|करने)',
  'मैनेज (?:करने|करना|कर)',
  '(?:संभालने|सँभालने|सम्भालने)',
);
/** What is managed is the business itself, named in the same sentence or the one before. */
const BUSINESS = anyOf(
  'bu[a-z]{0,3}s+[iy]?n+[ei]s+',
  'bi[sz]n[ei]s+',
  'dhandh?[oaeu]',
  'v[ey]a?par',
  'dukaa?n',
  'shop',
  'store',
  'company',
  'kampani',
  'factory',
  'firm',
  'w?hole?sh?ale',
  'ધંધો|ધંધા|ધંધાનું|વેપાર|બિઝનેસ|બિઝનેસને|દુકાન|કંપની|હોલસેલ',
  'व्यापार|बिज\u093C?नेस|धंधा|धंधे|दुकान|कंपनी|होलसेल',
);
/** A trade that has "management" in its name is not a wish for software. */
const MANAGED_TRADE = new RegExp(
  ` (?:events?|wedding|property|hotel|waste|facility|media|project|fund|wealth|security|crowd|ઇવેન્ટ|ઈવેન્ટ|इवेंट) (?:nu |no |na |ka |ki |ke )?(?:${MANAGEMENT}|મેનેજમેન્ટ|मैनेजमेंट)`,
  'u',
);
const TOOL = anyOf(
  'web ?sites?',
  'softwa?e?re?',
  'apps?|application',
  'system|panel|portal',
  'વેબસાઈટ|વેબસાઇટ|સોફ્ટવેર|સૉફ્ટવેર|એપ',
  'वेबसाइट|सॉफ\u093C?्टवेयर|ऐप',
);
const WANTS = anyOf(
  'jo[iy]+s?[ae]*|joi e|jove',
  'cha+h?i+y?e',
  'wants?|needs?|require|looking',
  'ban[a-z]*v[a-z]*|banwa[a-z]*|banana|banani',
  'karvi|karavvi|create',
  'જોઈએ|જોઇએ|જોઈયે|જોઇયે|જોવે|બનાવવી|બનાવવું|કરાવવી|કરવી',
  'चाहिए|चाहिये|बनवानी|बनवाना|बनानी|बनाना',
);
/** The person asking the questions, speaking of the owner's business. */
const YOURS = anyOf(
  'tamar[aeiou]',
  'your',
  '(?:aap|ap)k[aeio]',
  'તમારે|તમારો|તમારી|તમારું|તમારા',
  'आपको|आपका|आपकी|आपके',
);
const YOU = anyOf('tame|tamne|aap|you|shu', 'તમે|તમને|શું', 'आप|क्या');
const MINE = anyOf(
  'mar[aeiou]|mane|hu|amar[aeiou]|amne|ame',
  'mujhe|mer[aei]|hame|hamar[aei]|ham',
  'i|my|our|we',
  'મારે|મારો|મારી|મારું|મારા|મને|હું|અમારે|અમારો|અમારી|અમારું|અમને|અમે',
  'मुझे|मेरा|मेरी|मेरे|हमें|हमारा|हमारी|हमारे|हम|मैं',
);
/** The owner wants only a website, or no software: then this reading stands back. */
const WEBSITE_ONLY = anyOf(
  '(?:only|just|sirf|khali|fakt|fakat|phakt|bas|keval) (?:a |an |ek |one |the )?web ?site',
  'web ?site (?:only|j|ja|hi)',
  '(?:ફક્ત|ખાલી|માત્ર) (?:એક )?(?:વેબસાઈટ|વેબસાઇટ)',
  '(?:વેબસાઈટ|વેબસાઇટ) જ',
  '(?:सिर्फ|केवल|बस) (?:एक )?वेबसाइट',
  'वेबसाइट ही',
  `(?:software|app|system|panel|${MANAGEMENT})(?: \\S+){0,2} (?:nathi|nahi|nahin|nai|na) (?:jo|cha|kar)\\S*`,
  '(?:સોફ્ટવેર|મેનેજમેન્ટ)(?: \\S+){0,2} (?:નથી|નહીં|નહિ) \\S+',
  '(?:सॉफ\u093C?्टवेयर|मैनेजमेंट)(?: \\S+){0,2} (?:नहीं|नही) चाहि\\S*',
  '(?:dont|don t|do not|not) (?:need|want) (?:any |a |the |to )?(?:software|app|system|panel|admin|manage)',
  'no (?:need (?:of|for) )?(?:software|app|admin panel)',
);

/** The owner's own sentence that asks for something to manage their business with, or null. */
export function saysManagement(sectionText: string): string | null {
  const spaced = (s: string) => ` ${squash(s)} `;
  if (WEBSITE_ONLY.test(spaced(sectionText))) return null;
  const sentences = sectionText.match(/[^.!?।\n]+[.!?।]*/gu) ?? [];
  const question = (s: string) => s.trim().endsWith('?');
  for (const [i, sentence] of sentences.entries()) {
    const s = spaced(sentence);
    const before = sentences[i - 1] ?? '';
    if (question(sentence) || YOURS.test(s) || (YOU.test(s) && !MINE.test(s))) continue;
    if (MANAGED_TRADE.test(s) || MANAGED_TRADE.test(spaced(before))) continue;
    const business = BUSINESS.test(s) || (BUSINESS.test(spaced(before)) && !question(before));
    if (business && MANAGE.test(s) && TOOL.test(s) && WANTS.test(s)) return sentence.trim();
  }
  return null;
}
