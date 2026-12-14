import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { typed } from '../src/providers/typed.ts';
import { Client, GUJARATI_OWNER, harness, OWNER_1, OWNER_2, type Harness } from './helpers.ts';

// Typing about the business instead of speaking: the same websites as after a recording.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'Typed', false);
});
afterEach(() => h.close());

const INDIC = /[ऀ-ॿ઀-૿]/u;
const db = () => h.ctx.db.system;
const create = (c: Client, text: string, key?: string) =>
  c.raw('POST', '/api/meeting-sessions/typed', { text }, key ? { 'idempotency-key': key } : {});

describe('a meeting from typed text', () => {
  it('makes the websites right away, with no recording and no speech service', async () => {
    h.ctx.providers.stt = null;
    h.ctx.providers.live = null;
    const text = `${OWNER_1}\nNext Business Owner.\n${OWNER_2}`;
    const res = await create(admin, text);
    expect(res.statusCode).toBe(201);
    const { id } = res.json();
    let s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'TRANSCRIPTION_FINALIZATION', recordings: [] });
    expect(s.transcriptionStage).toBe('FINISHING_TRANSCRIPT');
    // No AI call before the text is final.
    expect(h.text.requests).toHaveLength(0);
    await h.worker().drain();
    s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.status).toBe('COMPLETED');
    expect(s.transcript).toMatchObject({ originalText: text, provider: 'typed', submitted: true });
    expect(s.transcript.sections).toHaveLength(2);
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.cards.map((c: { businessName: string }) => c.businessName)).toEqual([
      'Prime Engineering',
      'ABC Industries',
    ]);
    const actions = (await db().select().from(t.auditLogs)).map((a) => a.action);
    expect(actions).toContain('meeting.typed_created');
    expect(actions).toContain('meeting.auto_submitted');
  });

  it('waits in review when the organization reviews first', async () => {
    await admin.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true });
    const { id } = (await create(admin, OWNER_1)).json();
    await h.worker().drain();
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'REVIEW_READY', submittedAt: null, autoSubmitBlocked: null });
    expect(s.transcript.reviewedText).toBe(typed(OWNER_1));
    expect(h.text.requests).toHaveLength(0);
    expect((await admin.submit(id)).statusCode).toBe(202);
  });

  it('writes Gujarati script in English letters and keeps what was typed as the original', async () => {
    const { id } = (await create(admin, GUJARATI_OWNER)).json();
    await h.worker().drain();
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.transcript.originalText).toBe(GUJARATI_OWNER);
    expect(s.transcript.reviewedText).toBe(typed(GUJARATI_OWNER));
    expect(s.transcript.reviewedText).not.toMatch(INDIC);
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.cards[0]).toMatchObject({
      businessName: 'Prime Engineering',
      contactNumber: '+919876543210',
    });
  });

  it('uses Claude for the English letters, paragraph by paragraph, and says when it could not', async () => {
    const calls: { text: string; context: string[] }[] = [];
    h.ctx.providers.latin = {
      name: 'fake-latin',
      model: 'fake',
      toLatin: async (text, context) => {
        calls.push({ text, context });
        if (text.includes('અમે')) throw new Error('down');
        return { text: typed(text), usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    const { id } = (await create(admin, `${GUJARATI_OWNER}\nઅમે રાજકોટમાં છીએ.`)).json();
    await h.worker().drain();
    expect(calls.map((c) => c.context.length)).toEqual([0, 1]);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.transcript.reviewedText).not.toMatch(INDIC);
    // One paragraph is only machine-typed: a person checks before anything is made.
    expect(s.status).toBe('REVIEW_READY');
    expect(s.autoSubmitBlocked).toMatchObject({ code: 'TEXT_NOT_CONVERTED' });
  });

  it('refuses too little or too much text', async () => {
    const short = await create(admin, '   too short    ');
    expect(short.statusCode).toBe(400);
    expect(short.json().error.code).toBe('TEXT_TOO_SHORT');
    const long = await create(admin, 'x'.repeat(20_001));
    expect(long.statusCode).toBe(400);
    expect(long.json().error.code).toBe('TEXT_TOO_LONG');
    expect((await admin.raw('POST', '/api/meeting-sessions/typed', {})).statusCode).toBe(400);
    expect(
      (await new Client(h).raw('POST', '/api/meeting-sessions/typed', { text: OWNER_1 })).statusCode,
    ).toBe(401);
    expect(await db().select().from(t.meetingSessions)).toHaveLength(0);
  });

  it('creates one meeting when the same request is sent twice', async () => {
    const key = 'typed-key-0123456789';
    const [a, b] = await Promise.all([create(admin, OWNER_1, key), create(admin, OWNER_1, key)]);
    expect(a.json().id).toBe(b.json().id);
    expect((await create(admin, OWNER_1, key)).json().id).toBe(a.json().id);
    expect(await db().select().from(t.meetingSessions)).toHaveLength(1);
    await h.worker().drain();
    const jobs = await db().select().from(t.processingJobs).where(eq(t.processingJobs.kind, 'MEETING'));
    expect(jobs).toHaveLength(1);
    // Another key makes another meeting.
    expect((await create(admin, OWNER_1, 'typed-key-other-012345')).json().id).not.toBe(a.json().id);
  });

  it('belongs to its organization', async () => {
    const { id } = (await create(admin, OWNER_1)).json();
    const other = await Client.signUp(h, 'Other', false);
    expect((await other.fails('GET', `/api/meeting-sessions/${id}`)).status).toBe(404);
    // The same key in another organization is another meeting.
    const key = 'shared-key-0123456789';
    const mine = (await create(admin, OWNER_1, key)).json().id;
    const theirs = (await create(other, OWNER_1, key)).json().id;
    expect(mine).not.toBe(theirs);
    expect((await other.fails('GET', `/api/meeting-sessions/${mine}`)).status).toBe(404);
  });
});
