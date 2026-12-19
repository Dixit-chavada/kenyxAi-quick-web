import { describe, expect, it } from 'vitest';
import { corrects, follows } from '../src/lib/follows.ts';
import { decide, joinDigits, type Said } from '../src/lib/voiceLead.ts';

// Putting together what was said in parts, without ever mixing two people.

const said = (id: string, name: string, phone: string, from: number, to = from + 2000): Said => ({
  noteId: id,
  name,
  phone,
  heard: `${name} ${phone}`.trim(),
  from,
  to,
});
const FULL = '+91 98765 43210';
const OTHER = '+91 98250 12345';

describe('what to do with what was just said', () => {
  it('a name and a number said together are shown at once, whatever was kept', () => {
    const now = said('b', 'Kiran', OTHER, 5000);
    expect(decide(null, now)).toEqual({ show: now, drop: [] });
    // The name kept from before is another person's: never put on this number
    expect(decide(said('a', 'Ramesh', '', 0), now)).toEqual({ show: now, drop: ['a'] });
    // A number nobody gave a name for is somebody's: saved to be checked, unless it is this one
    const number = said('a', '', FULL, 0);
    expect(decide(number, now)).toEqual({ show: now, save: number, drop: [] });
    expect(decide(said('a', '', OTHER, 0), now)).toEqual({ show: now, drop: ['a'] });
  });

  it('a name, then a number soon after (or the other way round), belong together, to be checked', () => {
    const d = decide(said('a', 'Ramesh', '', 0), said('b', '', FULL, 6000));
    expect(d.show).toMatchObject({ noteId: 'b', name: 'Ramesh', phone: FULL, doubt: ['parts'] });
    expect(d.drop).toEqual(['a']);
    const r = decide(said('a', '', FULL, 0), said('b', 'Ramesh', '', 6000));
    expect(r.show).toMatchObject({ noteId: 'a', name: 'Ramesh', phone: FULL, doubt: ['parts'] });
    expect(r.drop).toEqual(['b']);
  });

  it('a number long after a name is somebody else’s', () => {
    const now = said('b', '', FULL, 40_000);
    expect(decide(said('a', 'Ramesh', '', 0), now)).toEqual({ keep: now, drop: ['a'] });
  });

  it('a number said in groups is put together, whatever else was said with them', () => {
    const name = said('a', 'Ramesh', '98', 0);
    const d = decide(name, said('b', '', '76543', 4000));
    expect(d).toMatchObject({ drop: ['a'], keep: { name: 'Ramesh', phone: '98765 43', doubt: ['parts'] } });
    // The groups alone wait for the rest, and for the name
    const first = said('a', '', '9879', 0);
    expect(decide(null, first)).toEqual({ keep: first, drop: [] });
    const two = decide(first, said('b', '', '012', 5000));
    expect(two).toMatchObject({ drop: ['b'], keep: { noteId: 'a', phone: '98790 12' } });
    const all = decide(two.keep!, said('c', '', '554', 10_000));
    expect(all.keep).toMatchObject({ phone: '+91 98790 12554', doubt: ['parts'] });
    const named = decide(said('a', '', '98765', 0), said('b', 'Ramesh', '43210', 5000));
    expect(named.show).toMatchObject({ name: 'Ramesh', phone: FULL });
  });

  it('groups are not put together when they cannot be one number, or are another person’s', () => {
    // Too many digits: what was nearly a number is saved to be checked
    const before = said('a', 'Ramesh', '98765 432', 0);
    const now = said('b', '', '98250', 4000);
    expect(decide(before, now)).toEqual({ keep: now, save: before, drop: [] });
    const other = said('b', 'Kiran', '43210', 4000);
    expect(decide(said('a', 'Ramesh', '98765', 0), other)).toMatchObject({ keep: other });
    expect(decide(said('a', '', '98765', 0), said('b', '', '43210', 40_000)).keep?.phone).toBe('43210');
    // One digit in a sentence is nothing
    expect(decide(null, said('b', '', '3', 0)).useless).toBe('no-details');
  });

  it('digits begun again, said twice, or with +91 or 0 in front', () => {
    expect(joinDigits('98765', '9876543210')).toBe('9876543210');
    expect(joinDigits('987654', '543210')).toBe('9876543210');
    expect(joinDigits('9198765', '43210')).toBe('9876543210');
    expect(joinDigits('098765', '43210')).toBe('9876543210');
    expect(joinDigits('98', '98')).toBe('9898');
    expect(joinDigits('98765432', '98250')).toBeNull();
  });

  it('a number with too many digits is never cut to a mobile number', () => {
    const name = said('a', 'Ramesh', '', 0);
    const eleven = said('b', '', '98765 432101', 4000);
    expect(decide(name, eleven).show).toMatchObject({ name: 'Ramesh', phone: '98765 432101' });
    const alone = said('b', '', '99999 999999', 0);
    expect(decide(null, alone)).toEqual({ show: alone, drop: [] });
    // With a name it is shown, for the number to be asked again
    const both = said('c', 'Kiran', '98765 432101', 0);
    expect(decide(null, both)).toEqual({ show: both, drop: [] });
  });

  it('long talk without details asks for the name and number only; the name kept stays', () => {
    const name = said('a', 'Ramesh', '', 0);
    const talk = { ...said('b', '', '', 4000, 16_000), heard: 'We make pipes and fittings in Rajkot' };
    expect(decide(name, talk)).toEqual({ keep: name, drop: ['b'], useless: 'talk' });
  });

  it('a second name takes the place of the first; a second number is marked', () => {
    const name = said('b', 'Suresh', '', 4000);
    expect(decide(said('a', 'Ramesh', '', 0), name)).toEqual({ keep: name, drop: ['a'] });
    const d = decide(said('a', '', FULL, 0), said('b', '', OTHER, 4000));
    expect(d.keep).toMatchObject({ phone: OTHER, doubt: ['number'] });
    const same = decide(said('a', '', FULL, 0), said('b', '', FULL, 4000));
    expect(same.keep?.doubt).toBeUndefined();
  });

  it('talk without details changes nothing that is kept', () => {
    const name = said('a', 'Ramesh', '', 0);
    const talk = { ...said('b', '', '', 3000), heard: 'come this way' };
    expect(decide(name, talk)).toEqual({ keep: name, drop: ['b'], useless: 'no-details' });
    expect(decide(null, { ...talk, heard: '' }).useless).toBe('unclear');
  });
});

describe('what was said right after a lead', () => {
  const lead = said('a', 'Ramesh Patel', FULL, 0);
  const then = (name: string, phone: string, heard: string) => ({ ...said('b', name, phone, 5000), heard });

  it('knows "no, wrong" in three languages, and not "No." before a number or a name like it', () => {
    for (const s of [
      'No, wrong',
      'No no, 98765 43211',
      'Na na, khotu chhe, 98765',
      'Na, number khoto chhe',
      'Nahi, galat',
      'Naa naa, galat',
      'Sorry, 98765 43211',
      'That is wrong',
    ])
      expect(corrects(s), s).toBe(true);
    for (const s of [
      'No. 98765 43211',
      'Naresh Shah',
      'Nahar Singh',
      'Nathi Ben',
      'Number 98765',
      'Khot Amit',
      '',
    ])
      expect(corrects(s), s).toBe(false);
  });

  it('a corrected number keeps the name, and a corrected name the number; both to be checked', () => {
    expect(follows(lead, then('', '+91 98765 43211', 'No, wrong, 98765 43211'))).toMatchObject({
      as: 'instead',
      heard: { noteId: 'b', name: 'Ramesh Patel', phone: '+91 98765 43211', doubt: ['parts'] },
    });
    expect(follows(lead, then('Suresh Patel', '', 'Nahi, Suresh Patel'))).toMatchObject({
      as: 'instead',
      heard: { noteId: 'a', name: 'Suresh Patel', phone: FULL, doubt: ['parts'] },
    });
    const both = then('Ramesh', OTHER, 'Sorry, Ramesh 98250 12345');
    expect(follows(lead, both)).toEqual({ as: 'instead', heard: both });
  });

  it('another name and another number is another person, also after "no"', () => {
    expect(follows(lead, then('Kiran', OTHER, 'Kiran 98250 12345'))).toEqual({ as: 'next' });
    expect(follows(lead, then('Kiran', OTHER, 'Sorry, Kiran 98250 12345'))).toEqual({ as: 'unsure' });
    expect(follows(lead, then('', '', 'No, wrong'))).toEqual({ as: 'unsure' });
    // Nothing said about a mistake: never put together
    expect(follows(lead, then('', '+91 98765 43211', '98765 43211'))).toEqual({ as: 'next' });
  });

  it('the same number again is one lead, with the name that was missing', () => {
    expect(follows(lead, then('Ramesh', FULL, 'Ramesh'))).toEqual({ as: 'again', heard: lead });
    expect(follows(said('a', '', FULL, 0), then('Ramesh', FULL, 'Ramesh'))).toMatchObject({
      as: 'again',
      heard: { noteId: 'a', name: 'Ramesh' },
    });
    expect(follows(lead, then('Kiran', FULL, 'Kiran'))).toMatchObject({
      as: 'again',
      heard: { name: 'Ramesh Patel', doubt: ['name'] },
    });
  });

  it('a number that was not complete, said again, takes its place; another one does not', () => {
    const part = said('a', 'Suresh', '98765 4321', 0);
    expect(follows(part, then('Suresh', FULL, 'x'))).toMatchObject({ as: 'instead', heard: { noteId: 'b' } });
    expect(follows(part, then('', FULL, 'x'))).toMatchObject({
      as: 'instead',
      heard: { name: 'Suresh', doubt: ['parts'] },
    });
    expect(follows(part, then('Kiran', FULL, 'x'))).toEqual({ as: 'next' });
    expect(follows(part, then('', OTHER, 'x'))).toEqual({ as: 'next' });
    // The last digit after a pause
    expect(follows(part, then('', '0', '0'))).toMatchObject({
      as: 'instead',
      heard: { noteId: 'a', name: 'Suresh', phone: FULL, doubt: ['parts'] },
    });
    expect(follows(part, then('', '22', '22'))).toEqual({ as: 'next' });
  });
});
