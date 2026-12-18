import { describe, expect, it } from 'vitest';
import { decide, type Said } from '../src/lib/voiceLead.ts';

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
    expect(decide(said('a', '', FULL, 0), now)).toEqual({ show: now, drop: ['a'] });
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

  it('digits are never joined: part of a number is asked for again, and the name stays', () => {
    const name = said('a', 'Ramesh', '', 0);
    const d = decide(name, said('b', '', '98765 43', 4000));
    expect(d).toEqual({ keep: name, drop: ['b'], useless: 'part-number' });
    expect(decide(null, said('c', '', '43210', 8000)).keep).toBeUndefined();
  });

  it('a number with too many digits is never cut to a mobile number', () => {
    const name = said('a', 'Ramesh', '', 0);
    const eleven = said('b', '', '98765 432101', 4000);
    expect(decide(name, eleven)).toEqual({ keep: name, drop: ['b'], useless: 'part-number' });
    expect(decide(null, said('b', '', '99999 999999', 0)).useless).toBe('part-number');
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
