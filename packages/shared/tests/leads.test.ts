import { describe, expect, it } from 'vitest';
import { cleanName, hasIndianScript, recognizeMobile } from '../src/index.ts';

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
