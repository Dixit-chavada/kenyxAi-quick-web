import { describe, expect, it } from 'vitest';
import { writeNumbers } from '../src/providers/numbers.ts';

describe('spoken numbers become digits', () => {
  it.each([
    ['My number is nine eight seven six five four three two one zero.', 'My number is 9876543210.'],
    ['Nine eight seven six five, four three two one zero', '9876543210'],
    ['double nine eight seven six five four three two one', '9987654321'],
    ['nine eight triple zero one two three four five', '9800012345'],
    ['call nine eight-seven six five four three two one zero now', 'call 9876543210 now'],
    // Gujarati, Hindi and English said in Gujarati script
    ['મારો નંબર નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે', 'મારો નંબર 9876543210 છે'],
    ['ડબલ નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક', '9987654321'],
    ['मेरा नंबर नौ आठ सात छह पांच चार तीन दो एक शून्य है', 'मेरा नंबर 9876543210 है'],
    ['નાઈન એઈટ સેવન સિક્સ ફાઈવ ફોર થ્રી ટુ વન ઝીરો', '9876543210'],
    // English digits in the spellings of Gujarati and Hindi speech
    ['Maro number nain et sevan siks faiv for thri tu van ziro chhe', 'Maro number 9876543210 chhe'],
    ['મારો નંબર નાઇન એઇટ સેવન સિક્સ ફાઇવ ફોર થ્રી ટૂ વન ઝિરો છે', 'મારો નંબર 9876543210 છે'],
    ['मेरा नंबर नाइन ऐट सेवन सिक्स फ़ाइव डबल फ़ोर थ्री टू वन है', 'मेरा नंबर 9876544321 है'],
    // Digits mixed with spoken digits
    ['98765 four three two one zero', '9876543210'],
  ])('%s', (said, written) => expect(writeNumbers(said)).toBe(written));

  it('joins the groups of a phone number and keeps +91 or 0 as said', () => {
    expect(writeNumbers('Call 98765 43210 today')).toBe('Call 9876543210 today');
    expect(writeNumbers('Call 98765-43210.')).toBe('Call 9876543210.');
    expect(writeNumbers('It is +91 98765 43210.')).toBe('It is +919876543210.');
    expect(writeNumbers('It is 0 98765 43210.')).toBe('It is 09876543210.');
    expect(writeNumbers('plus nine one nine eight seven six five four three two one zero')).toBe(
      'plus 919876543210',
    );
  });

  it('writes exactly the digits heard, never more or fewer', () => {
    // Nine digits: a wrong length is written as heard, for the operator to check.
    expect(writeNumbers('nine eight seven six five four three two one')).toBe('987654321');
    // Groups that do not make a phone number stay as they are.
    expect(writeNumbers('In 2019 20 people came')).toBe('In 2019 20 people came');
    expect(writeNumbers('Call 98765 4321')).toBe('Call 98765 4321');
  });

  it('writes amounts, years and counts', () => {
    expect(writeNumbers('We have two hundred machines.')).toBe('We have 200 machines.');
    expect(writeNumbers('Twenty five years in business.')).toBe('25 years in business.');
    expect(writeNumbers('since nineteen ninety eight')).toBe('since 1998');
    expect(writeNumbers('since twenty twenty five')).toBe('since 2025');
    expect(writeNumbers('two thousand five hundred and fifty rupees')).toBe('2550 rupees');
    expect(writeNumbers('turnover of two lakh, forty-two workers')).toBe('turnover of 200000, 42 workers');
    expect(writeNumbers('fifteen hundred pieces')).toBe('1500 pieces');
  });

  it('leaves names, digits and lone words alone', () => {
    expect(writeNumbers('We are 3D Prints and Seven Hills Traders.')).toBe(
      'We are 3D Prints and Seven Hills Traders.',
    );
    expect(writeNumbers('Seven Hills Hospital is near.')).toBe('Seven Hills Hospital is near.');
    expect(writeNumbers('one of them came')).toBe('one of them came');
    expect(writeNumbers('in two days')).toBe('in 2 days');
    expect(writeNumbers('એક બે દિવસ')).toBe('એક બે દિવસ');
    expect(writeNumbers('Model X200 costs 45,000 and plot 12-B')).toBe(
      'Model X200 costs 45,000 and plot 12-B',
    );
    expect(writeNumbers('Next Business Owner. What is your name?')).toBe(
      'Next Business Owner. What is your name?',
    );
  });

  it('joins a phone number read out over several turns', () => {
    expect(writeNumbers('My number is 98765\n4 3\n210.')).toBe('My number is 9876543210.');
    expect(writeNumbers('Rooms 12\n14 are free')).toBe('Rooms 12\n14 are free');
  });

  it('changes nothing more when run again', () => {
    const once = writeNumbers('call nine eight seven six five four three two one zero, two hundred machines');
    expect(writeNumbers(once)).toBe(once);
  });
});
