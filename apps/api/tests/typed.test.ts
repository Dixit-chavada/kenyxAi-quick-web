import { describe, expect, it } from 'vitest';
import { brandCase, phoneticLeftovers, typed } from '../src/providers/typed.ts';

const INDIC = /[ऀ-ॿ઀-૿]/u;

describe('Gujarati and Hindi typed in English letters at once', () => {
  it.each([
    // The user's own sentences
    ['મારું નામ ચાવડા દીપસિંહ છે.', 'Maru naam chavda dipsinh chhe.'],
    ['મારા બિઝનેસનું નામ પ્રાઈમ એન્જિનિયરિંગ છે.', 'Mara business nu naam praim engineering chhe.'],
    ['અમે CNC અને VMC મશીન્સ બનાવીએ છીએ.', 'Ame CNC ane VMC machines banaviye chhiye.'],
    ['તમારું નામ શું છે?', 'Tamaru naam shu chhe?'],
    ['મારી કંપની રાજકોટમાં છે.', 'Mari company rajkotma chhe.'],
    ['નેક્સ્ટ બિઝનેસ ઓનર', 'Next business owner'],
    // Numbers: digit words and Gujarati digits become one number
    ['મારો મોબાઇલ નંબર નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે', 'Maro mobile number 9876543210 chhe'],
    ['નંબર ૯૮૭૬૫ ૪૩૨૧૦ છે', 'Number 9876543210 chhe'],
    // Hindi, danda as a full stop
    ['मेरा नाम अमित शाह है। हम वाल्व बनाते हैं।', 'Mera naam amit shah hai. Hum valve banate hain.'],
  ])('%s', (said, shown) => expect(typed(said)).toBe(shown));

  it.each([
    // Word-final inherent vowel dropped, kept after a cluster ending in r or y
    ['નામ', 'naam'],
    ['છે', 'chhe'],
    ['અને', 'ane'],
    ['મિત્ર', 'mitra'],
    ['સત્ય', 'satya'],
    ['ઉત્કર્ષ', 'utkarsh'],
    ['દર્શ', 'darsh'],
    // Middle inherent vowel dropped between a vowel and a consonant with a vowel
    ['કરવાનું', 'karvanu'],
    ['करना', 'karna'],
    ['કમલ', 'kamal'],
    ['સમજ', 'samaj'],
    // Long ā: "aa" in one syllable, "a" in longer words
    ['પાંચ', 'paanch'],
    ['ગુજરાત', 'gujrat'],
    ['ભાવનગર', 'bhavnagar'],
    // Anusvara and chandrabindu, virama and conjuncts, nukta, Gujarati ઝ
    ['हिंदुस्तान', 'hindustan'],
    ['पाँच', 'paanch'],
    ['હિન્દી', 'hindi'],
    ['દિલ્હી', 'dilhi'],
    ['ज़रूर', 'zarur'],
    ['ज़मीन', 'zamin'],
    ['ઝવેરી', 'zaveri'],
    ['છીએ', 'chhiye'],
    ['કરીએ', 'kariye'],
    ['શાહ', 'shah'],
  ])('%s → %s', (said, shown) => expect(typed(said).toLowerCase()).toBe(shown));

  it('leaves English letters alone and never leaves Indian script', () => {
    expect(typed('My name is Ramesh Patel.')).toBe('My name is Ramesh Patel.');
    expect(typed('Prime Engineering, 3D Prints')).toBe('Prime Engineering, 3D Prints');
    const mixed = "I'm a CNC અને VMC machines बनावીએ છીએ. ઍ ઑ ઋષિ ક્ષ જ્ઞ ॐ ઽ";
    expect(typed(mixed)).not.toMatch(INDIC);
    expect(typed('ગ')).toBe('Ga');
  });

  it.each([
    // As the speech model wrote them in a real run, Gujarati and Devanagari mixed
    [
      'અમે गूगल फेसबुक व्हाट्सएप અને इंस्टाग्राम પર માર્કેટિંગ કરીએ છીએ.',
      'Ame Google Facebook WhatsApp ane Instagram par marketing kariye chhiye.',
    ],
    ['અમે વેબસાઇટ અને software બનાવીએ છીએ.', 'Ame website ane software banaviye chhiye.'],
    ['लैपटॉप અને મોબાઈલની સર્વિસ પણ કરીએ છીએ.', 'Laptop ane mobile ni service pan kariye chhiye.'],
    [
      'हमारी कंपनी ऑनलाइन डिजिटल मार्केटिंग અને कंप्यूटर इंजीनियरिंगનો કામ કરે છે.',
      'Hamari company online digital marketing ane computer engineering no kaam kare chhe.',
    ],
    ['અમે યુટ્યુબ અને એન્ડ્રોઇડ આઇફોન પર એપ બનાવીએ છીએ', 'Ame YouTube ane Android iPhone par app banaviye chhiye'],
    // Spelling variants meet: short or long vowels, nukta, nasal sign or letter
    ['ગુગલ ગૂગલ गूगल', 'Google Google Google'],
    ['સોમવાર થી સન્ડે સુધી', 'Somvar thi Sunday sudhi'],
  ])('English words in Indian script: %s', (said, shown) => expect(typed(said)).toBe(shown));

  it('knows how phonetic typing spells English words, and brand spellings', () => {
    expect(phoneticLeftovers('Ame gugal ane vebsait par')).toEqual(['gugal', 'vebsait']);
    expect(phoneticLeftovers('Ame Google ane website par kariye chhiye')).toEqual([]);
    expect(brandCase('ame google, whatsapp ane youtube par; private company')).toBe(
      'ame Google, WhatsApp ane YouTube par; private company',
    );
  });
});
