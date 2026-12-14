import { describe, expect, it } from 'vitest';
import {
  canTransition,
  digitsFromText,
  findMarkers,
  mergeWithPrevious,
  normalizePhone,
  normalizeSections,
  remapSections,
  resolveContact,
  sourcesFor,
  splitSection,
  stripMarkers,
  suggestSections,
  type OwnerSection,
} from '../src/index.ts';

const MEETING = `TEAM MEMBER: તમારું નામ શું છે?
OWNER 1: મારું નામ રાહુલ પટેલ છે.
TEAM MEMBER: તમારો Contact Number શું છે?
OWNER 1: 9876543210.
OWNER 1: Prime Engineering. અમે CNC અને VMC મશીનિંગનું કામ કરીએ છીએ.
TEAM MEMBER: Next Business Owner.
TEAM MEMBER: તમારું નામ શું છે?
OWNER 2: મારું નામ અમિત શાહ છે. નંબર અત્યારે આપવો નથી.
OWNER 2: ABC Industries. અમે industrial components બનાવીએ છીએ.`;

const slices = (text: string, s: OwnerSection[]) => s.map((x) => text.slice(x.start, x.end));

describe('"Next Business Owner" marker', () => {
  it('splits a mixed Gujarati and English meeting into owners', () => {
    const [one, two, ...rest] = slices(MEETING, suggestSections(MEETING));
    expect(rest).toHaveLength(0);
    expect(one).toContain('Prime Engineering');
    expect(one).not.toContain('અમિત');
    expect(two).toContain('ABC Industries');
    expect(two).not.toContain('9876543210');
  });

  it.each([
    'next business owner',
    'NEXT BUSINESS OWNER!',
    'Next, business owner.',
    'Next-Business-Owner',
    'Okay, next business owner.',
    'નેક્સ્ટ બિઝનેસ ઓનર',
    'नेक्स्ट बिजनेस ओनर।',
  ])('recognises %s as a hand-over', (phrase) => {
    const text = `I am Rahul and I run Prime Engineering in Rajkot making parts.\n${phrase}\nI am Amit and I run ABC Industries in Surat making components.`;
    expect(suggestSections(text)).toHaveLength(2);
  });

  it('works on unpunctuated speech recognition output', () => {
    const text =
      'my name is Rahul I run Prime Engineering we do machining next business owner what is your name my name is Amit I run ABC Industries we make components';
    expect(suggestSections(text)).toHaveLength(2);
  });

  it('does not split on an ordinary mention, but points it out', () => {
    const text =
      'I run Prime Engineering in Rajkot. The next business owner in my building also sells tools to us every month.';
    expect(findMarkers(text)).toMatchObject([{ isBoundary: false }]);
    const sections = suggestSections(text);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.warnings).toContain('POSSIBLE_BOUNDARY');
  });

  it('creates no section for a marker with nothing after it', () => {
    expect(suggestSections(`${MEETING}\nNext Business Owner.`)).toHaveLength(2);
    expect(suggestSections('   ')).toEqual([]);
  });

  it('never leaves the marker inside owner text', () => {
    expect(stripMarkers('Hello. Next business owner. Bye')).not.toMatch(/next business/i);
  });

  it('suggests sections that still need confirmation', () => {
    expect(suggestSections(MEETING).every((s) => !s.confirmed && s.source === 'automatic')).toBe(true);
  });
});

describe('operator boundary correction', () => {
  it('keeps boundaries on the same words when text is edited', () => {
    const before = suggestSections(MEETING);
    const edited = MEETING.replace('Prime Engineering', 'Prime Precision Engineering Works');
    const after = remapSections(MEETING, edited, before);
    expect(edited.slice(after[1]!.start)).toBe(MEETING.slice(before[1]!.start));
    expect(after.at(-1)!.end).toBe(edited.length);
  });

  it('splits and merges', () => {
    const base = suggestSections(MEETING);
    const at = MEETING.indexOf('OWNER 1: Prime');
    const split = splitSection(base, at);
    expect(split).toHaveLength(3);
    expect(split[1]).toMatchObject({ start: at, source: 'operator', confirmed: true });
    expect(mergeWithPrevious(split, 1)).toMatchObject([{ start: 0, end: base[0]!.end }, {}]);
  });

  it('reports text outside every section as unassigned instead of dropping it', () => {
    const text = 'Owner one talks here. Someone else interrupts. Owner two talks here.';
    const s = (start: number, end: number): OwnerSection => ({
      start,
      end,
      kind: 'owner',
      confirmed: true,
      source: 'operator',
      confidence: 1,
      warnings: [],
    });
    const { sections } = normalizeSections(text, [s(0, 21), s(47, text.length)]);
    expect(sections.map((x) => x.kind)).toEqual(['owner', 'unassigned', 'owner']);
    expect(normalizeSections(text, [s(0, 30), s(20, 40)]).error).toMatch(/overlap/);
    expect(normalizeSections(text, [s(0, 9999)]).error).toMatch(/outside/);
  });
});

describe('contact number', () => {
  it('normalizes a number that is in the transcript', () => {
    expect(resolveContact('98765 43210', 'my number is 98765 43210')).toEqual({
      original: '98765 43210',
      normalized: '+919876543210',
      uncertain: null,
    });
  });
  it('stays null when not provided', () => {
    expect(resolveContact(null, 'I will not give a number')).toEqual({
      original: null,
      normalized: null,
      uncertain: null,
    });
  });
  it('rejects a number that is not in the transcript', () => {
    const r = resolveContact('9876543210', 'my number is 98765');
    expect(r).toMatchObject({ original: null, normalized: null });
    expect(r.uncertain).toBeTruthy();
  });
  it('keeps an incomplete number for review without repairing it', () => {
    expect(resolveContact('98765', 'number 98765')).toMatchObject({ original: '98765', normalized: null });
  });
  it('reads Gujarati numerals and spoken digits', () => {
    expect(resolveContact('૯૮૭૬૫૪૩૨૧૦', 'મારો નંબર ૯૮૭૬૫૪૩૨૧૦ છે').normalized).toBe('+919876543210');
    const spoken = 'nine eight seven six five four three two one zero';
    expect(resolveContact(spoken, `it is ${spoken}`)).toMatchObject({ normalized: '+919876543210' });
    expect(resolveContact(spoken, `it is ${spoken}`).uncertain).toMatch(/confirm/);
    expect(digitsFromText('double nine triple 0').digits).toBe('99000');
  });
  it('validates typed numbers', () => {
    expect(normalizePhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalizePhone('12')).toBeNull();
  });
});

describe('state machine', () => {
  it('does not allow submitting while recording or transcribing', () => {
    for (const s of ['IDLE', 'RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION'] as const) {
      expect(canTransition(s, 'SUBMITTED')).toBe(false);
      expect(canTransition(s, 'SUBMITTING')).toBe(false);
    }
    expect(sourcesFor('SUBMITTED')).toEqual(['REVIEW_READY']);
  });
  it('does not allow two recordings at once', () => {
    expect(canTransition('RECORDING', 'RECORDING')).toBe(false);
  });
});
