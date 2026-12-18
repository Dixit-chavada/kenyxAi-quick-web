import { describe, expect, it } from 'vitest';
import {
  cleanName,
  digitsFromText,
  hasIndianScript,
  plainDigits,
  recognizeMobile,
  resolveContact,
} from '../src/index.ts';

const mobile = (s: string) => recognizeMobile(s).phone;

describe('recognizeMobile: typed numbers', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['98765-43210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+91-98765-43210', '+919876543210'],
    ['91 98765 43210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['098765 43210', '+919876543210'],
    ['0091 98765 43210', '+919876543210'],
    ['+91 0 98765 43210', '+919876543210'],
    ['(98765) 43210', '+919876543210'],
    ['६२००० १२३४५', '+916200012345'],
    ['૭૦૧૬૦ ૧૨૩૪૫', '+917016012345'],
  ])('%s → %s', (input, expected) => {
    const r = recognizeMobile(input);
    expect(r.phone).toBe(expected);
    expect(r.check).toBe(false);
  });

  it('keeps anything else as heard and asks for a check', () => {
    for (const input of ['98765 4321', '5876543210', '0281 245 6789', '12345', '+44 7911 123456', 'abc']) {
      const r = recognizeMobile(input);
      expect(r.phone, input).toBeNull();
      expect(r.check, input).toBe(true);
    }
    expect(recognizeMobile('  98765   4321 ').heard).toBe('98765 4321');
  });

  it('never joins two numbers into one', () => {
    const r = recognizeMobile('98765 43210 / 98250 12345');
    expect(r.phone).toBe('+919876543210');
    expect(r.check).toBe(true);
    expect(mobile('98765, 43210')).toBeNull();
  });
});

describe('recognizeMobile: spoken numbers', () => {
  it.each([
    ['nine eight seven six five four three two one zero', '+919876543210'],
    ['nine eight seven six five double four three two one', '+919876544321'],
    ['nine triple eight seven six five four three two', '+919888765432'],
    ['nav aath saat chha paanch chaar tran be ek shunya', '+919876543210'],
    ['nau aath saat chhah paanch chaar teen do ek shunya', '+919876543210'],
    ['નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય', '+919876543210'],
    ['नौ आठ सात छह पांच चार तीन दो एक शून्य', '+919876543210'],
    ['plus nine one nine eight seven six five four three two one zero', '+919876543210'],
    ['98765 double four 321', '+919876544321'],
  ])('%s → %s', (input, expected) => {
    const r = recognizeMobile(input);
    expect(r.phone).toBe(expected);
    expect(r.spoken).toBe(true);
  });

  it('finds the number inside a sentence, without the words around it', () => {
    expect(mobile('My number will be 98765 43210 ok')).toBe('+919876543210');
    expect(mobile('Maro number 98765 43210 chhe')).toBe('+919876543210');
    expect(mobile('Mera naam Amit hai, number nau aath saat chhah paanch chaar teen do ek do')).toBe(
      '+919876543212',
    );
    expect(mobile('મારો નંબર 98765 43210 છે')).toBe('+919876543210');
  });

  it('does not take ordinary words for digits at the edges', () => {
    // "be" (Gujarati two) before the number is the English word.
    expect(mobile('it will be nine eight seven six five four three two one zero')).toBe('+919876543210');
  });

  it('marks a number said incompletely', () => {
    const r = recognizeMobile('nine eight seven six five');
    expect(r.phone).toBeNull();
    expect(r.check).toBe(true);
  });
});

describe('cleanName', () => {
  it.each([
    ['  ramesh   patel ', 'Ramesh Patel'],
    ['RAMESH PATEL', 'Ramesh Patel'],
    ['r.k. patel', 'R.K. Patel'],
    ['RK Patel', 'RK Patel'],
    ["o'brien", "O'Brien"],
    ['McLeod', 'McLeod'],
    ['amit-kumar shah', 'Amit-Kumar Shah'],
    ['Ramesh <b>Patel</b> 123', 'Ramesh B Patel B'],
    ['રમેશ પટેલ', 'રમેશ પટેલ'],
    ['', ''],
  ])('%s → %s', (input, expected) => {
    expect(cleanName(input)).toBe(expected);
  });

  it('keeps names short', () => {
    expect(cleanName('a'.repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it('knows Indian script', () => {
    expect(hasIndianScript('રમેશ')).toBe(true);
    expect(hasIndianScript('रमेश')).toBe(true);
    expect(hasIndianScript('Ramesh')).toBe(false);
  });
});

describe('recognizeMobile: as speech recognition writes it', () => {
  it('reads digit words written as one, inside a number only', () => {
    expect(mobile('નંબર છે 99784421 છત્રણ')).toBe('+919978442163');
    expect(mobile('નંબર છે 997844216 ત્રણ')).toBe('+919978442163');
    expect(mobile('નંબર છે 9978442 છત્રણ')).toBeNull();
    expect(mobile('નંબર 99784 421 એકછત્રણ')).toBeNull();
    expect(mobile('નંબર 9978442 એકછત્રણ')).toBe('+919978442163');
    expect(mobile('नंबर 98765432 एकशून्य')).toBe('+919876543210');
    // A word that only begins like a digit ends the number
    expect(recognizeMobile('98765 છત્રીસ 43210').phone).toBeNull();
  });
  it.each([
    'number nain et sevan siks faiv for thri tu van ziro',
    'Number nain eit sevan siks faiv for thri tu van ziro chhe',
    'નંબર નાઇન એઇટ સેવન સિક્સ ફાઇવ ફોર થ્રી ટુ વન ઝીરો',
    'નંબર નાઈન એઈટ સૅવન સીક્સ ફાયવ ફૉર થ્રિ ટૂ વન જીરો છે',
    'नंबर नाइन एट सेवन सिक्स फाइव फोर थ्री टू वन ज़ीरो',
    'नंबर नाईन ऐट सेवेन सिक्स फ़ाइव फ़ोर थ्री टु वन जीरो है',
    'nav eit saat siks paanch for tran tu ek ziro',
  ])('English digits said inside Gujarati or Hindi: %s', (said) => {
    expect(mobile(said)).toBe('+919876543210');
  });
  it('the same spellings in a meeting: plain digit words, and only where digits are read out', () => {
    expect(plainDigits('Maro number nain et sevan siks faiv for thri tu van ziro chhe')).toBe(
      'Maro number nine eight seven six five four three two one zero chhe',
    );
    expect(plainDigits('call me for nain et sevan siks faiv dabal for thri tu van.')).toBe(
      'call me for nine eight seven six five double four three two one.',
    );
    expect(plainDigits('નંબર નાઇન એઇટ સેવન')).toBe('નંબર nine eight સેવન');
    for (const s of [
      'We came for tu days in a van, et cetera',
      'amare sevan mate siks joie, and for one two three four people',
      'एक वन विभाग है, मशीन दो टू व्हीलर',
      'Nain Enterprise, Sevan Stores',
    ]) {
      expect(plainDigits(s)).toBe(s);
    }
    const section = 'mari company nu naam Om Plast, number nain et sevan siks faiv for thri tu van ziro';
    expect(digitsFromText(section).digits).toBe('9876543210');
    expect(resolveContact('nain et sevan siks faiv for thri tu van ziro', section)).toEqual({
      original: 'nain et sevan siks faiv for thri tu van ziro',
      normalized: '+919876543210',
      uncertain: 'The contact number was spoken as words. Please confirm the digits.',
    });
    // One digit too many or too few: kept as said, never a number to call
    for (const n of [
      'nain et sevan siks faiv for thri tu van',
      'nain et sevan siks faiv for thri tu van ziro et',
    ]) {
      expect(resolveContact(n, n)).toMatchObject({
        normalized: null,
        uncertain: expect.stringContaining('check'),
      });
    }
  });
  it('double and triple in every spelling', () => {
    for (const d of ['dabal', 'ડબલ', 'ડબ્બલ', 'डबल', 'डब्बल']) {
      expect(mobile(`nain et sevan siks faiv ${d} for thri tu van`), d).toBe('+919876544321');
    }
    for (const t of ['tripal', 'ટ્રિપલ', 'ટ્રીપલ', 'ट्रिपल', 'ट्रीपल']) {
      expect(mobile(`nain ${t} et sevan siks faiv for thri tu`), t).toBe('+919888765432');
    }
  });
  it('a number may begin or end with a word that is also an ordinary one', () => {
    expect(mobile('et sevan siks faiv for thri tu van ziro nain')).toBe('+918765432109');
    expect(mobile('siks faiv for thri tu van ziro nain sevan et')).toBe('+916543210978');
  });
  it('ordinary sentences gain no digits', () => {
    for (const s of [
      'We came for the fair in a van, call me for details',
      'tu aave chhe to be var kaheje',
      'Thank you for coming, it will be great',
      'એટલે અમે વાન લઈને આવ્યા',
      'ek var malo to saru',
    ]) {
      expect(recognizeMobile(s).digits.length, s).toBeLessThan(3);
      expect(mobile(s), s).toBeNull();
    }
    expect(mobile('call me for 98765 43210 et cetera')).toBe('+919876543210');
    expect(mobile('tu 98765 43210 for me')).toBe('+919876543210');
    expect(mobile('call me for nain et sevan siks faiv for thri tu van ziro')).toBe('+919876543210');
  });
  it('eleven digits, or ten that are no mobile number, are never cut or repaired', () => {
    for (const [s, digits] of [
      ['98765432101', '98765432101'],
      ['nain et sevan siks faiv for thri tu van ziro et', '98765432108'],
      ['nain et sevan siks faiv for thri tu van ziro tu', '98765432102'],
      ['van tu siks faiv nain siks thri ziro siks et', '1265963068'],
      ['નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય બે', '98765432102'],
    ] as const) {
      expect(recognizeMobile(s), s).toMatchObject({ phone: null, check: true, digits });
    }
  });
  it('the same number said twice is one number; another one is marked', () => {
    expect(recognizeMobile('98765 43210, yes, +91 98765 43210')).toMatchObject({
      phone: '+919876543210',
      check: false,
    });
    expect(recognizeMobile('98765 43210, call 98250 12345').check).toBe(true);
  });
});
