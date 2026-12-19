import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import {
  FRESH_FROM,
  freshSpans,
  HEARD_DIFFERENTLY,
  heardDifferently,
  markNearby,
  mobilesIn,
  passages,
  replaces,
  settleNumbers,
} from '../src/pipeline/fresh.ts';
import { Client, harness, OWNER_1, transient, webmAudio, type Harness } from './helpers.ts';

describe('pieces of the second transcription', () => {
  it('end where live turns end, so that no turn lies in two of them', () => {
    const live = [0, 100, 200, 290, 390, 480].map((s, i, all) => ({
      fromMs: s * 1000,
      toMs: (all[i + 1] ?? 550) * 1000,
    }));
    expect(freshSpans(live, 600, 300)).toEqual([
      { start: 0, end: 290 },
      { start: 290, end: 550 },
      { start: 550, end: 600 },
    ]);
    expect(freshSpans([], 600, 300)).toEqual([{ start: 0, end: 600 }]);
    expect(freshSpans(live.slice(0, 1), 90, 300)).toEqual([{ start: 0, end: 90 }]);
  });

  it('replace live text only when nothing got lost or was invented', () => {
    const live = [{ fromMs: 0, toMs: 9000, text: 'my number is nine zero nine nine seven six five' }];
    expect(replaces('My number is 9099765.', live, true)).toBe(true);
    expect(replaces('My number.', live, true)).toBe(false);
    expect(replaces('', live, true)).toBe(false);
    expect(replaces('word '.repeat(60), live, true)).toBe(false);
    // Live text was interrupted here: more text is what is wanted.
    expect(replaces('word '.repeat(60), live, false)).toBe(true);
    const two = [{ fromMs: 0, toMs: 9000, text: 'We make boxes. Next Business Owner. We sell tiles.' }];
    expect(replaces('We make boxes. Next visitor owner. We sell tiles.', two, true)).toBe(false);
  });
});

describe('people nearby', () => {
  const line = (text: string) => ({ text, label: null });
  const entry = (from: number, to: number, certainty: 'clear' | 'unsure' = 'clear') =>
    ({ from, to, certainty, kind: 'other_business' }) as const;

  it('are marked, but never a division between owners, and doubt wins', () => {
    const lines = [
      'I am Hetal, we make boxes.',
      'Our masala is the best.',
      'Next Business Owner.',
      'Tea?',
      'Yes.',
    ];
    const marked = lines.map(line);
    markNearby(marked, [entry(2, 4), entry(4, 4, 'unsure'), entry(9, 12)]);
    expect(marked.map((x) => x.label)).toEqual([null, 'nearby', null, 'maybe_nearby', null]);
  });

  it('are only pointed out when that would remove most of the meeting', () => {
    const marked = ['One two three.', 'Four five six.', 'Seven eight nine.', 'Ten.'].map(line);
    markNearby(marked, [entry(1, 3)]);
    expect(marked.map((x) => x.label)).toEqual(['maybe_nearby', 'maybe_nearby', 'maybe_nearby', null]);
  });

  it('become passages of their own that together account for the whole piece', () => {
    const lines = [line('Aa.'), line('Bb.'), { text: 'Cc.', label: 'nearby' as const }, line('Dd.')];
    const stored = passages({ startMs: 1000, endMs: 5000 }, lines);
    expect(stored.map((x) => x.text)).toEqual(['Aa. Bb.', 'Cc.', 'Dd.']);
    expect(stored[0]!.startMs).toBe(1000);
    expect(stored.at(-1)!.endMs).toBe(5000);
    stored.slice(1).forEach((x, i) => expect(x.startMs).toBe(stored[i]!.endMs));
  });
});

describe('numbers', () => {
  it('get a lost digit back from the live text, and nothing else is touched', () => {
    const live = 'number 8877123445, call 7041382965';
    expect(settleNumbers('Number 887712445. 20 saal se.', live)).toEqual({
      text: 'Number 8877123445. 20 saal se.',
      open: false,
    });
    for (const text of ['9879321654 25 varsh', 'Number 9099765123', 'in 2019', '8128 557 306'])
      expect(settleNumbers(text, live)).toEqual({ text, open: false });
    expect(settleNumbers('Number 987321654', live)).toEqual({ text: 'Number 987321654', open: true });
    // Two numbers would fit: a person decides.
    expect(settleNumbers('987654321', '9876543210 9876543211').open).toBe(true);
  });

  describe('heard twice', () => {
    const row = (text: string, sequenceNumber: number, endMs = 9000) => ({
      recordingId: 'r',
      sequenceNumber,
      coveredFromMs: sequenceNumber < FRESH_FROM ? 0 : null,
      startMs: 0,
      endMs,
      text,
      textLatin: null,
    });
    const differ = (number: string, live: string, again: string | null) =>
      heardDifferently(number, [row(live, 0), ...(again === null ? [] : [row(again, FRESH_FROM)])]);

    it('are doubtful when only the live text has the number whole', () => {
      expect(differ('8877123445', 'number 8877123445', 'number 887712445')).toBe(true);
    });
    it('are doubtful when both are whole but differ, or the live text has only parts', () => {
      expect(differ('8877123445', 'number 8877123446', 'number 8877123445')).toBe(true);
      expect(differ('8877123445', 'number 88771 and 2345', 'number 8877123445')).toBe(true);
    });
    it('are fine when both agree, however they are written', () => {
      expect(differ('+91 88771 23445', 'number 88771 23445, 20 people', 'Number 8877 123 445.')).toBe(false);
      expect(
        differ('8877123445', 'nine one eight eight seven seven one two three four four five', '8877123445'),
      ).toBe(false);
      expect(differ('9879321654', 'નવ આઠ સાત નવ ત્રણ બે એક છ પાંચ ચાર', 'નંબર 9879321654 25 વર્ષ')).toBe(false);
    });
    it('are not compared with the number of somebody else that both know', () => {
      const other = 'call 7041382965 in 2019';
      expect(differ('8877123445', other, `number 8877123445, ${other}`)).toBe(false);
    });
    it('are fine when a person typed the number, or it was heard once only', () => {
      expect(differ('9000000001', 'number 8877123445', 'number 887712445')).toBe(false);
      expect(differ('8877123445', 'number 8877123445', null)).toBe(false);
      expect(differ('', 'number 8877123445', 'number 887712445')).toBe(false);
    });
    it('finds every mobile number of a text', () => {
      expect(mobilesIn('Call 8128 557 306 50 times or +91 9879321654, since 2019')).toEqual([
        '8128557306',
        '9879321654',
      ]);
    });
  });
});

describe('after Stop', () => {
  let h: Harness;
  let c: Client;
  beforeEach(async () => {
    h = await harness();
    c = await Client.signUp(h, 'Crowd');
    await c.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true });
  });
  afterEach(() => h.close());

  const LIVE = 'Mr Hetal here, we make boxes. Our masala is best, number 8877123445. Tea? We are in Vapi.';
  const AGAIN = 'I am Hetal, we make boxes. Our masala is best, number 887712445. Tea? We are in Vapi.';

  /** A finished recording whose live text covers all of it. */
  async function record(edited?: string, live = LIVE) {
    const { id } = await c.ok('POST', '/api/meeting-sessions', {});
    const path = `/api/meeting-sessions/${id}`;
    const { recordingId } = await c.ok('POST', `${path}/start`, {
      mimeType: 'audio/webm',
      consentConfirmed: true,
    });
    const { system } = h.ctx.db;
    const [tr] = await system.select().from(t.transcripts).where(eq(t.transcripts.meetingSessionId, id));
    await system.insert(t.transcriptSegments).values({
      tenantId: tr!.tenantId,
      transcriptId: tr!.id,
      recordingId,
      sequenceNumber: 0,
      coveredFromMs: 0,
      startMs: 0,
      endMs: 8000,
      text: live,
      isInterim: true,
    });
    if (edited) {
      await c.ok('PATCH', `${path}/transcript`, { revision: tr!.revision, text: edited, sections: [] });
    }
    const part = `${path}/recordings/upload-part?recordingId=${recordingId}&sequence=0`;
    await c.ok('POST', part, webmAudio());
    await c.ok('POST', `${path}/stop`);
    await c.ok('POST', `${path}/recordings/complete`, { recordingId });
    await h.worker().drain();
    return { path, meeting: await c.ok('GET', path) };
  }
  const answer = (nearby: object[]) => {
    h.text.intercept = (task) => (task === 'people_nearby' ? { interviewed: 'Hetal', nearby } : undefined);
  };

  it('uses the second text, leaves people nearby out of it and keeps them in the original', async () => {
    h.stt.text = AGAIN;
    answer([
      { from: 2, to: 2, kind: 'other_business', certainty: 'clear' },
      { from: 3, to: 3, kind: 'other_talk', certainty: 'unsure' },
    ]);
    const { meeting } = await record();
    expect(meeting.status).toBe('REVIEW_READY');
    expect(meeting.transcript.reviewedText).toBe('I am Hetal, we make boxes.\nTea?\nWe are in Vapi.');
    expect(meeting.transcript.originalText).toContain('Our masala is best');
    expect(meeting.transcript.originalText).not.toContain('Mr Hetal');
    expect(meeting.errorMessage).toMatch(/people nearby was left out/);
    expect(meeting.errorMessage).toContain('please check: “Tea?”');
    expect(h.stt.calls).toHaveLength(1);
    expect(h.text.requests.map((r) => r.task)).toEqual(['people_nearby']);
  });

  it('keeps every line, with the number completed, when Claude does not answer', async () => {
    h.stt.text = AGAIN;
    h.text.intercept = () => {
      throw transient();
    };
    const { meeting } = await record();
    expect(meeting.status).toBe('REVIEW_READY');
    expect(meeting.transcript.reviewedText).toContain('I am Hetal');
    expect(meeting.transcript.reviewedText).toContain('8877123445');
    // The number comes from the live text: never without saying so.
    expect(meeting.errorMessage).toBe(HEARD_DIFFERENTLY);
  });

  it('falls back to the live text when the second transcription fails', async () => {
    h.stt.text = () => {
      throw transient();
    };
    const { meeting } = await record();
    expect(meeting.status).toBe('REVIEW_READY');
    expect(meeting.transcript.reviewedText).toBe(LIVE);
    expect(h.text.requests).toHaveLength(0);
  });

  it('never replaces text the operator corrected, but offers the better one', async () => {
    h.stt.text = AGAIN;
    answer([{ from: 2, to: 2, kind: 'other_business', certainty: 'clear' }]);
    const { path, meeting } = await record('Corrected by hand');
    expect(meeting.transcript.reviewedText).toBe('Corrected by hand');
    expect(meeting.errorMessage ?? '').not.toMatch(/left out|interrupted/);
    await c.ok('POST', `${path}/transcript/use-final`);
    const { transcript } = await c.ok('GET', path);
    expect(transcript.reviewedText).toBe('I am Hetal, we make boxes.\nTea? We are in Vapi.');
  });

  describe('the contact number of the owner', () => {
    /** The meeting goes on to its website; returns its flags for the number and the way to approve. */
    async function generate(live: string, again: string) {
      await c.ok('PATCH', '/api/settings', { reviewBeforeGenerate: false });
      h.stt.text = again;
      answer([]);
      const { path } = await record(undefined, live);
      let { cards } = await c.ok('GET', `${path}/results`);
      const { businessId, held } = cards[0];
      if (held) {
        // The person who ran the meeting is asked first; left as heard, the website is made.
        expect(cards[0].website).toBeNull();
        await c.ok('POST', `/api/businesses/${businessId}/unclear`, {});
        await h.worker().drain();
        ({ cards } = await c.ok('GET', `${path}/results`));
      }
      const { website } = cards[0];
      const business = await c.ok('GET', `/api/businesses/${businessId}`);
      const approve = () => c.raw('POST', `/api/websites/${website.id}/approve`, { version: 1 });
      const confirm = () =>
        c.ok('PATCH', `/api/businesses/${businessId}`, {
          dataVersion: business.dataVersion,
          confirmReview: true,
        });
      const flags = business.flags.filter((f: { field?: string }) => f.field === 'contact_number');
      return { flags, approve, confirm, held: !!held };
    }
    const MARK = [{ code: 'CHECK_HEARD_NUMBER', field: 'contact_number', message: HEARD_DIFFERENTLY }];
    const numbered = (n: string) => OWNER_1.replace('98765 43210', n);

    it.each([
      ['lacked a digit the second time', numbered('987654210')],
      ['was whole both times but differed', numbered('9876543211')],
    ])('blocks approval until confirmed when it %s', async (_how, again) => {
      const { flags, approve, confirm, held } = await generate(numbered('9876543210'), again);
      expect(held).toBe(true);
      expect(flags).toEqual(MARK);
      const refused = await approve();
      expect(refused.statusCode).toBe(409);
      expect(refused.json().error.code).toBe('APPROVAL_BLOCKED');
      await confirm();
      expect((await approve()).statusCode).toBe(200);
    });

    it('is not marked when it was heard the same both times', async () => {
      const { flags, approve, held } = await generate(numbered('98765 43210'), numbered('9876543210'));
      expect(held).toBe(false);
      expect(flags).toEqual([]);
      expect((await approve()).statusCode).toBe(200);
    });
  });
});
