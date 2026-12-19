import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { correctedTranscript, replaceWords } from '../src/pipeline/corrections.ts';
import { withQuestions } from '../src/pipeline/meeting.ts';
import {
  agreed,
  corrected,
  correctExtraction,
  doubtsOf,
  linesOf,
  numberHeard,
  placeIn,
  writtenIn,
  type Heard,
} from '../src/pipeline/unclear.ts';
import { Client, fakeExtraction, harness, OWNER_2, payload, transient, webmAudio } from './helpers.ts';
import type { Harness } from './helpers.ts';

const line = (text: string, startMs: number, endMs: number, live = true): Heard => ({
  recordingId: 'r',
  sequenceNumber: live ? startMs : 10_000_000 + startMs,
  coveredFromMs: live ? startMs : null,
  startMs,
  endMs,
  text,
  textLatin: null,
  label: null,
});

describe('what the readings of a place agree on', () => {
  const r = (used: string | null, live: string | null, again: string | null, slow: string | null) =>
    agreed({ used, live, again, slow });

  it('needs the live text with a new reading, or three of the same model', () => {
    expect(r('Amita Mishra', 'Anita Mishra', 'Anita Mishra', 'anita mishra')).toBe('Anita Mishra');
    expect(r(null, 'Anita Mishra', null, 'Anita Mishra')).toBe('Anita Mishra');
    expect(r('Surya Packaging', null, 'Surya Packaging', 'Surya  packaging')).toBe('Surya Packaging');
  });
  it('is nothing when the same model only repeats itself, at a tie, or with one reading', () => {
    // A real case: the name was covered by noise and really is "Vrinda Creation".
    expect(r('Bhala Imitation', 'Vimal Creation', 'Bhala Imitation', 'Bhamala Creation')).toBeNull();
    expect(r('A', 'B', 'A', 'B')).toBeNull();
    expect(r(null, 'Mubarik', null, null)).toBeNull();
    expect(r(null, null, 'Mukesh', 'Mukesh')).toBeNull();
    expect(r(null, null, null, null)).toBeNull();
  });
});

describe('the place of doubtful words', () => {
  it('is estimated within the line and never shorter than a few seconds', () => {
    const x = line('a'.repeat(100), 10_000, 30_000);
    expect(placeIn(x, 50, 5)).toEqual({ startMs: 17_500, endMs: 23_500 });
    expect(placeIn(x, 0, 2)).toEqual({ startMs: 9500, endMs: 13_200 });
  });

  it('of a number goes on in the next line when the number does', () => {
    const lines = [
      line('my number is nine eight two five', 0, 5000),
      line('zero one four thanks', 5000, 9000),
    ];
    const [d] = doubtsOf([], '9825014', 'my number is 9825014 thanks', lines);
    expect(d!.lines).toEqual(lines);
    expect(d!.quote).toBe('9825014');
  });

  it('takes the lines of one owner only', () => {
    const rows = [
      line('My name is Asha and I make soap', 0, 5000),
      line('My name is Binod and I sell tiles', 5000, 9000),
    ];
    const { used } = linesOf(rows, 'My name is Binod and I sell tiles', true, {
      index: 0,
      count: 1,
      automatic: true,
    });
    expect(used.map((x) => x.text)).toEqual(['My name is Binod and I sell tiles']);
  });

  it('never shows a model the words of another owner', () => {
    const rows = [
      line('My name is Asha and I make soap here. Next Business Owner. My name is Binod', 0, 8000),
      line('and I sell tiles in Rajkot', 8000, 12_000),
    ];
    const of = (index: number, more = {}) =>
      linesOf(rows, 'x', true, { index, count: 2, automatic: true, ...more }).lines;
    expect(of(0)).toHaveLength(1);
    expect(of(0)[0]!.text).toMatch(/^My name is Asha and I make soap here\.[ .]*$/);
    expect(of(1).map((x) => x.text)).toEqual(['My name is Binod', 'and I sell tiles in Rajkot']);
    expect(of(1)[0]!.startMs).toBeGreaterThan(4000);
    // Not divided like the transcript: none
    expect(of(0, { count: 3 })).toEqual([]);
    expect(of(0, { automatic: false })).toEqual([]);
  });
});

describe('corrections', () => {
  it('replace whole words everywhere, or fill a hole', () => {
    expect(replaceWords('Hira and Hiral, Hira.', 'Hira', 'Hari')).toBe('Hari and Hiral, Hari.');
    expect(corrected('Mera naam ... hai', 'Mukesh Chhabra', true)).toBe('Mera naam Mukesh Chhabra hai');
    expect(corrected('maru naam', 'Hetal', true)).toBe('maru naam Hetal');
    expect(corrected('Bhala', 'Vrinda', false)).toBe('Vrinda');
    expect(writtenIn('call 98765 43210 now', '9876543210')).toBe('98765 43210');
    expect(numberHeard('nine eight seven six five four three two one zero', '987654321')).toBe('9876543210');
    expect(numberHeard('call 7041382965', '987654321')).toBeNull();
  });

  it('move the sections after them, and leave the same words of another owner alone', () => {
    const text = 'Hira makes soap. Hira sells tiles. End.';
    const at = (start: number, end: number) => ({
      start,
      end,
      kind: 'owner' as const,
      source: 'automatic' as const,
    });
    const sections = [at(0, 17), at(17, 34)].map((x) => ({
      ...x,
      confirmed: true,
      confidence: 1,
      warnings: [],
    }));
    const part = (x: { start: number; end: number }, to?: string) => ({
      startOffset: x.start,
      endOffset: x.end,
      corrections: to ? [{ from: 'Hira', to, by: null }] : [],
    });
    const fixed = correctedTranscript(text, sections, [
      part(sections[0]!, 'Harikrishna'),
      part(sections[1]!),
    ]);
    expect(fixed.text).toBe('Harikrishna makes soap. Hira sells tiles. End.');
    expect(fixed.sections.map((x) => fixed.text.slice(x.start, x.end).trim())).toEqual([
      'Harikrishna makes soap.',
      'Hira sells tiles.',
    ]);
  });

  it('keep the quotes of the details findable', () => {
    const raw = fakeExtraction('My name is Amita. My business is Amita Textiles. We make towels.');
    const next = correctExtraction(raw, 'owner_name', 'Amita', 'Anita');
    expect(next.owner.full_name).toMatchObject({ value: 'Anita', quote: 'Anita' });
    expect(next.business.name!.quote).toBe('Anita Textiles');
  });

  it('are asked with the warning of the field, not beside it', () => {
    const ask = { id: 'owner_name', about: 'owner_name', heard: '', choices: [], clip: null } as const;
    const question = { ...ask, choices: [], hold: true, quote: null };
    const missing = { code: 'MISSING', field: 'owner_name', message: 'x' };
    expect(withQuestions([missing], [question])).toEqual([{ ...missing, ask: question }]);
    expect(withQuestions([], [question])).toMatchObject([{ field: 'owner_name', ask: question }]);
  });
});

describe('a meeting with unclear parts', () => {
  let h: Harness;
  let c: Client;
  const NUMBER = '98765 43210';
  const SAID = `My name is Rahul Patel. My number is ${NUMBER}. My business is Bhala Imitation. We make gears.`;
  const LIVE = SAID.replace('Bhala Imitation', 'Vimal Creation').replace(NUMBER, '9876543210');
  const name = { about: 'business_name', quote: 'Bhala Imitation', other: 'Vimal Creation' };
  const FOUND = { ...name, from: 1, to: 1, near: 'Vimal Creation' };
  const readings = (...words: (string | null)[]) => ({
    items: [
      {
        item: 1,
        readings: ['used', 'live', 'again', 'slow'].map((reading, i) => ({
          reading,
          words: words[i] ?? null,
        })),
      },
    ],
  });

  beforeEach(async () => {
    h = await harness();
    c = await Client.signUp(h, 'Unclear', false);
  });
  afterEach(() => h.close());

  /** What is found unclear in the section that holds `where`, and what the readings then say */
  const understand = (found: object[], compared: unknown = undefined, where = 'Rahul') => {
    h.text.intercept = (task, user) => {
      if (task === 'people_nearby') return { interviewed: 'x', nearby: [] };
      if (task === 'unclear_parts') {
        return { unclear: payload<string>(user, 'transcript_section').includes(where) ? found : [] };
      }
      return task === 'compare_unclear' ? compared : undefined;
    };
  };

  async function record(said = SAID, live = LIVE) {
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
    h.stt.text = said;
    await c.ok('POST', `${path}/recordings/upload-part?recordingId=${recordingId}&sequence=0`, webmAudio());
    await c.ok('POST', `${path}/stop`);
    await c.ok('POST', `${path}/recordings/complete`, { recordingId });
    await h.worker().drain();
    return { path, recordingId };
  }
  const cards = async (path: string) => (await c.ok('GET', `${path}/results`)).cards;
  const tasks = (task: string) => h.text.requests.filter((r) => r.task === task).length;
  const spelled = LIVE.replace('9876543210', NUMBER);

  it('stays automatic when nothing is unclear: no clip is read again and nobody is asked', async () => {
    understand([]);
    const { path } = await record();
    const [card] = await cards(path);
    expect(card.website.version).toBe(1);
    expect(card.unclear).toBeUndefined();
    expect(card.held).toBeUndefined();
    expect(h.stt.calls).toHaveLength(1);
    expect([tasks('unclear_parts'), tasks('compare_unclear')]).toEqual([1, 0]);
  });

  it('corrects by itself what the readings agree on, in the transcript and the details', async () => {
    understand([FOUND], readings('Bhala Imitation', 'Vimal Creation', 'Vimal Creation', 'Vimal Creation'));
    const { path } = await record();
    const [card] = await cards(path);
    expect(card).toMatchObject({ businessName: 'Vimal Creation', website: { version: 1 } });
    expect(card.unclear).toBeUndefined();
    // The recording, then the same place twice: as it is and slowed down, with a hint about names
    expect(h.stt.calls).toHaveLength(3);
    expect(h.stt.calls[1]!.about).toMatch(/Write each name exactly as it sounds/);
    const { transcript } = await c.ok('GET', path);
    expect(transcript.reviewedText).toBe(
      spelled.replace(NUMBER, transcript.reviewedText.match(/98[\d ]+\d/)[0]),
    );
    expect(transcript.originalText).toContain('Bhala Imitation');
    // Names need no second reading of the whole section.
    expect(tasks('owner_extraction')).toBe(1);
  });

  it('holds the website and asks, plays only that part, and goes on with the correction', async () => {
    understand([FOUND], readings('Bhala Imitation', 'Vimal Creation', 'Bhala Imitation', 'Bhamala Creation'));
    const { path, recordingId } = await record();
    const [card] = await cards(path);
    expect(card.website).toBeNull();
    expect(card.held).toBe(true);
    expect(card.unclear).toEqual([
      {
        id: 'business_name',
        about: 'business_name',
        heard: 'Bhala Imitation',
        choices: ['Vimal Creation', 'Bhamala Creation'],
        clip: expect.objectContaining({ recordingId }),
      },
    ]);
    const [listed] = await c.ok('GET', '/api/meeting-sessions');
    expect(listed.businesses[0].held).toBe(true);

    const { startMs, endMs } = card.unclear[0].clip;
    const clip = await c.raw('GET', `/api/recordings/${recordingId}/clip?from=${startMs}&to=${endMs}`);
    expect(clip.headers['content-type']).toBe('audio/mpeg');
    const heard = await h.ctx.audio.duration(clip.rawPayload);
    expect(heard).toBeGreaterThan(3);
    expect(heard).toBeLessThan((endMs - startMs) / 1000 + 0.3);
    const stranger = await Client.signUp(h, 'Stranger');
    const url = `/api/recordings/${recordingId}/clip?from=0&to=2000`;
    expect((await stranger.raw('GET', url)).statusCode).toBe(404);
    const answer = `/api/businesses/${card.businessId}/unclear`;
    expect((await stranger.raw('POST', answer, {})).statusCode).toBe(404);

    const { jobId } = await c.ok('POST', answer, { texts: { business_name: 'Vrinda Creation' } });
    expect(jobId).toBeTruthy();
    await h.worker().drain();
    const [done] = await cards(path);
    expect(done).toMatchObject({ businessName: 'Vrinda Creation', website: { version: 1 } });
    expect(done.unclear ?? done.held).toBeUndefined();
    const { transcript } = await c.ok('GET', path);
    expect(transcript.reviewedText).toContain('My business is Vrinda Creation.');
    const business = await c.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.flags.filter((f: { field?: string }) => f.field === 'business_name')).toEqual([]);
    expect(business.facts.find((f: { field: string }) => f.field === 'business_name')).toMatchObject({
      value: 'Vrinda Creation',
      verified: true,
    });
    // Answered once
    expect(await c.fails('POST', answer, {})).toEqual({ status: 409, code: 'ALREADY_ANSWERED' });

    // A later version of the transcript neither brings the old name back nor asks again.
    understand([{ ...FOUND, quote: 'Vrinda Creation' }], readings('Vrinda Creation', 'Vimal Creation'));
    await c.ok('POST', `${path}/revise`);
    await c.submit(path.split('/').at(-1)!, 'second');
    await h.worker().drain();
    const [again] = await cards(path);
    expect(again).toMatchObject({ businessName: 'Vrinda Creation', website: { version: 1 } });
  });

  it('left as heard, the website is made and the warning still blocks approval', async () => {
    understand([FOUND]); // no comparison: every failure asks
    const { path } = await record();
    const [card] = await cards(path);
    expect(card.unclear[0]).toMatchObject({ heard: 'Bhala Imitation', choices: ['Vimal Creation'] });
    await c.ok('POST', `/api/businesses/${card.businessId}/unclear`, {});
    await h.worker().drain();
    const [done] = await cards(path);
    expect(done).toMatchObject({ businessName: 'Bhala Imitation', website: { version: 1 } });
    expect(done.unclear).toBeUndefined();
    const refused = await c.raw('POST', `/api/websites/${done.website.id}/approve`, { version: 1 });
    expect(refused.json().error.code).toBe('APPROVAL_BLOCKED');
  });

  it('asks about a number nobody could hear, refuses a wrong one, and never completes it', async () => {
    understand([]);
    const { path } = await record(SAID.replace(NUMBER, '98765 4321'), LIVE.replace('9876543210', '98765321'));
    const [card] = await cards(path);
    expect(card).toMatchObject({ held: true, website: null });
    expect(card.unclear[0]).toMatchObject({ about: 'contact_number', choices: [] });
    const answer = `/api/businesses/${card.businessId}/unclear`;
    expect(await c.fails('POST', answer, { texts: { contact_number: '98765 432' } })).toEqual({
      status: 400,
      code: 'INVALID_PHONE',
    });
    await c.ok('POST', answer, { texts: { contact_number: '98765 43210' } });
    await h.worker().drain();
    const [done] = await cards(path);
    expect(done).toMatchObject({ contactNumber: '+919876543210', website: { version: 1 } });
    expect((await c.ok('GET', path)).transcript.reviewedText).toContain('My number is 9876543210.');
  });

  it('saved unchanged, an incomplete number keeps its warning', async () => {
    understand([]);
    const { path } = await record(SAID.replace(NUMBER, '98765 4321'), LIVE.replace('9876543210', '98765321'));
    const [card] = await cards(path);
    const texts = { contact_number: card.unclear[0].heard };
    await c.ok('POST', `/api/businesses/${card.businessId}/unclear`, { texts });
    await h.worker().drain();
    const [done] = await cards(path);
    expect(done.website.version).toBe(1);
    expect(done.flags.map((f: { code: string }) => f.code)).toContain('CHECK_CONTACT');
  });

  it('holds only the owner it is about, and keeps the texts of both apart', async () => {
    const both = (x: string) => `${x}\nNext Business Owner.\n${OWNER_2}`;
    understand([FOUND]);
    const { path } = await record(both(SAID), both(LIVE));
    const [first, second] = await cards(path);
    expect(first).toMatchObject({ held: true, website: null });
    expect(second).toMatchObject({ businessName: 'ABC Industries', website: { version: 1 } });
    const texts = { business_name: 'A Much Longer Business Name' };
    await c.ok('POST', `/api/businesses/${first.businessId}/unclear`, { texts });
    await h.worker().drain();
    const business = await c.ok('GET', `/api/businesses/${second.businessId}`);
    expect(business.sourceText).toBe(OWNER_2);
    expect((await cards(path))[0].website.version).toBe(1);
  });

  it('a corrected statement is read again, and what a person typed stays', async () => {
    const passage = { about: 'passage', quote: 'gears', other: 'beers', from: 1, to: 1, near: 'beers' };
    understand([passage], readings('gears', 'beers', null, null));
    const { path } = await record();
    const [card] = await cards(path);
    // Not a name, number or the trade: the website is there already.
    expect(card.held).toBeUndefined();
    expect(card.website.version).toBe(1);
    expect(card.unclear).toHaveLength(1);
    const answer = `/api/businesses/${card.businessId}/unclear`;
    await c.ok('POST', answer, { texts: { 'passage-1': 'shafts' } });
    await h.worker().drain();
    const business = await c.ok('GET', `/api/businesses/${card.businessId}`);
    expect(business.data.products_services).toEqual(['shafts']);
    expect(business.name).toBe('Bhala Imitation');
    expect((await cards(path))[0].website.version).toBe(2);
  });

  it('works without the audio, and the website can be started by hand when it was not', async () => {
    understand([FOUND]);
    const { path } = await record();
    await c.ok('DELETE', `${path}/recordings`);
    const [card] = await cards(path);
    expect(card.unclear[0].clip).toBeNull();
    const { text } = h.ctx.providers;
    h.ctx.providers.text = null;
    const answer = `/api/businesses/${card.businessId}/unclear`;
    expect(await c.ok('POST', answer, {})).toEqual({ jobId: null });
    h.ctx.providers.text = text;
    expect((await cards(path))[0]).toMatchObject({ canMake: true, website: null });
    await c.ok('POST', `/api/businesses/${card.businessId}/website/generate`, {});
    await h.worker().drain();
    const [done] = await cards(path);
    expect(done.website.version).toBe(1);
    expect(done.canMake).toBeUndefined();
  });

  it('does not stop a meeting when nothing of this works', async () => {
    understand([]);
    const before = h.text.intercept;
    h.text.intercept = (task, user, n) => {
      if (task === 'unclear_parts') throw transient();
      return before(task, user, n);
    };
    const { path } = await record();
    expect((await cards(path))[0].website.version).toBe(1);
  });
});
