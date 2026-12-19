import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { writeNumbers } from '../src/providers/numbers.ts';
import { autoSubmit } from '../src/services/sessions.ts';
import { typed } from '../src/providers/typed.ts';
import {
  Client,
  fakeExtraction,
  GUJARATI_OWNER,
  harness,
  OWNER_1,
  TWO_OWNERS,
  type Harness,
} from './helpers.ts';

// Without the review setting, the websites are made right after Stop.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'Auto', false);
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;
const meetingJobs = (id: string) =>
  db()
    .select()
    .from(t.processingJobs)
    .where(eq(t.processingJobs.meetingSessionId, id))
    .then((jobs) => jobs.filter((j) => j.kind === 'MEETING'));
const audits = (action: string) => db().select().from(t.auditLogs).where(eq(t.auditLogs.action, action));

describe('the review setting', () => {
  it('is off by default and only an administrator may change it', async () => {
    expect(await admin.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: false });
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    const reviewer = await admin.addUser('REVIEWER', 'rv@example.com');
    expect(await operator.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: false });
    for (const c of [operator, reviewer]) {
      expect(await c.fails('PATCH', '/api/settings', { reviewBeforeGenerate: true })).toMatchObject({
        status: 403,
      });
    }
    expect(await admin.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true })).toEqual({
      reviewBeforeGenerate: true,
    });
    expect(await operator.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: true });
    expect(await audits('settings.updated')).toHaveLength(1);
    expect((await admin.fails('PATCH', '/api/settings', { reviewBeforeGenerate: 'yes' })).status).toBe(400);
    expect((await new Client(h).fails('GET', '/api/settings')).status).toBe(401);
  });

  it('belongs to one organization', async () => {
    const other = await Client.signUp(h, 'Other', false);
    await admin.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true });
    expect(await other.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: false });
    await other.ok('PATCH', '/api/settings', { reviewBeforeGenerate: false });
    expect(await admin.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: true });
    // The database refuses a change to another organization's row as well.
    const [mine] = await db().select().from(t.users).where(eq(t.users.email, 'other@example.com'));
    const [theirs] = await db().select().from(t.users).where(eq(t.users.email, 'auto@example.com'));
    await h.ctx.db.tenant(mine!.tenantId, (tx) =>
      tx.update(t.tenants).set({ reviewBeforeGenerate: false }).where(eq(t.tenants.id, theirs!.tenantId)),
    );
    expect(await admin.ok('GET', '/api/settings')).toEqual({ reviewBeforeGenerate: true });
  });
});

/** Records with whatever `h.stt.text` was set to. */
async function recordWithStt(): Promise<string> {
  const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
  await admin.recordInto(id);
  return id;
}

describe('websites right after Stop', () => {
  it('submits the finished transcript once, by the person who stopped the recording', async () => {
    let seenBeforeFinal = -1;
    h.stt.text = () => {
      // The transcript is not final yet: no AI call of any kind has been made.
      seenBeforeFinal = h.text.requests.length + h.image.prompts.length;
      return TWO_OWNERS;
    };
    const id = await recordWithStt();
    expect(seenBeforeFinal).toBe(0);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.autoSubmitBlocked).toBeNull();
    expect(s.submittedAt).not.toBeNull();
    expect(s.transcript.submitted).toBe(true);
    expect(s.transcript.reviewedText).toBe(writeNumbers(TWO_OWNERS));
    // The automatic split, with its boundaries accepted.
    expect(s.transcript.sections).toHaveLength(2);
    expect(s.transcript.sections.every((x: { confirmed: boolean }) => x.confirmed)).toBe(true);
    const jobs = await meetingJobs(id);
    expect(jobs).toHaveLength(1);
    const [log] = await audits('meeting.auto_submitted');
    const [me] = await db().select().from(t.users).where(eq(t.users.email, 'auto@example.com'));
    expect(log).toMatchObject({ actorUserId: me!.id, resourceId: id });
    expect(await audits('meeting.submitted')).toHaveLength(0);
    // The websites were made without anybody pressing Submit.
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.cards).toHaveLength(2);

    // The transcription job running again (after a crash at the wrong moment) changes nothing.
    await db()
      .update(t.processingJobs)
      .set({ status: 'QUEUED', runAfter: new Date() })
      .where(eq(t.processingJobs.kind, 'TRANSCRIPTION'));
    await h.worker().drain();
    expect(await meetingJobs(id)).toHaveLength(1);
    expect((await admin.ok('GET', `/api/meeting-sessions/${id}`)).transcript.submitted).toBe(true);
    // Running it again changes nothing.
    await autoSubmit(h.ctx, me!.tenantId, id, me!.id);
    expect(await meetingJobs(id)).toHaveLength(1);
  });

  it('submits once when the transcription job is retried', async () => {
    let calls = 0;
    h.stt.text = () => {
      // Three failures use up the retries inside one run, so the job itself runs again.
      if (++calls <= 3) throw new ProviderError('transient', 'busy', 'busy');
      return OWNER_1;
    };
    const id = await recordWithStt();
    expect(calls).toBe(4);
    const [transcription] = await db()
      .select()
      .from(t.processingJobs)
      .where(eq(t.processingJobs.kind, 'TRANSCRIPTION'));
    expect(transcription!.attempts).toBeGreaterThan(1);
    expect(await meetingJobs(id)).toHaveLength(1);
    expect(await audits('meeting.auto_submitted')).toHaveLength(1);
  });

  it('reports the stage of the transcription job while it waits or runs', async () => {
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const base = `/api/meeting-sessions/${id}`;
    h.stt.text = OWNER_1;
    // Record without letting the worker run.
    const { recordingId } = await admin.ok('POST', `${base}/start`, {
      mimeType: 'audio/webm;codecs=opus',
      consentConfirmed: true,
    });
    const { webmAudio } = await import('./helpers.ts');
    await admin.ok(
      'POST',
      `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=0`,
      webmAudio(),
    );
    await admin.ok('POST', `${base}/stop`);
    await admin.ok('POST', `${base}/recordings/complete`, { recordingId, expectedParts: 1 });
    expect((await admin.ok('GET', base)).transcriptionStage).toBe('FINISHING_TRANSCRIPT');
    await h.worker().drain();
    expect((await admin.ok('GET', base)).transcriptionStage).toBeNull();
  });

  it('leaves the meeting in review, with the reason, when it cannot be sent on', async () => {
    h.ctx.providers.text = null;
    const id = await admin.record(OWNER_1);
    let s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.autoSubmitBlocked).toMatchObject({ code: 'TEXT_AI_NOT_CONFIGURED' });
    expect(s.autoSubmitBlocked.message).toMatch(/not set up/);
    expect(await meetingJobs(id)).toHaveLength(0);
    // A person fixes it and submits by hand; the reason goes away.
    h.ctx.providers.text = h.text;
    expect((await admin.submit(id)).statusCode).toBe(202);
    s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.autoSubmitBlocked).toBeNull();

    // Nothing was recognised: nothing to send on.
    const empty = await admin.record('');
    s = await admin.ok('GET', `/api/meeting-sessions/${empty}`);
    expect(s.status).not.toBe('SUBMITTED');
    expect(await meetingJobs(empty)).toHaveLength(0);
  });

  it('does not send on text still in Gujarati script', async () => {
    h.ctx.providers.latin = {
      name: 'fake-latin',
      model: 'fake',
      toLatin: async () => {
        throw new ProviderError('transient', 'down', 'down');
      },
    };
    const id = await admin.record(GUJARATI_OWNER);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.autoSubmitBlocked).toMatchObject({ code: 'TEXT_NOT_CONVERTED' });
    expect(await meetingJobs(id)).toHaveLength(0);
    // Shown in the instant transliteration, never in Gujarati script.
    expect(s.transcript.reviewedText).toBe(typed(GUJARATI_OWNER));
    // Submitted by hand as it is: the business says which passage Claude could not write.
    h.text.intercept = (task) => {
      if (task !== 'owner_extraction') return undefined;
      const empty = fakeExtraction('');
      const quoted = (value: string, quote: string) => ({ value, quote, confidence: 'high' as const });
      return {
        ...empty,
        owner: { full_name: quoted('Rahul Patel', 'rahul patel'), contact_number: null },
        business: {
          ...empty.business,
          name: quoted('Prime Engineering', 'praim engineering'),
          description: quoted('Makes gears and shafts', 'gear ane shaft banaviye chhiye'),
        },
      };
    };
    expect((await admin.submit(id)).statusCode).toBe(202);
    await h.worker().drain();
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(business.flags.map((f: { code: string }) => f.code)).toContain('CHECK_HEARD_TEXT');
    expect(business.reviewRequired).toBe(true);
  });

  it('keeps the review step when the setting is on', async () => {
    await admin.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true });
    const id = await admin.record(OWNER_1);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'REVIEW_READY', autoSubmitBlocked: null, submittedAt: null });
    expect(await meetingJobs(id)).toHaveLength(0);
    expect(h.text.requests).toHaveLength(0);
  });

  it('does not submit when transcription fails', async () => {
    h.ctx.providers.stt = null;
    const id = await admin.record(OWNER_1);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.status).toBe('TRANSCRIPTION_FAILED');
    expect(await meetingJobs(id)).toHaveLength(0);
  });

  it('carries a misheard number to the business, where it blocks approval until confirmed', async () => {
    // Recognition heard 98765 43210; the text in English letters says ...43211, also when asked again.
    const said = `${OWNER_1.replace('My number is 98765 43210.', 'મારો નંબર 98765 43210 છે.')}`;
    h.ctx.providers.latin = {
      name: 'fake-latin',
      model: 'fake',
      toLatin: async () => ({
        text: OWNER_1.replace('98765 43210', '98765 43211'),
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    };
    h.stt.text = said;
    const id = await recordWithStt();
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    const { businessId, unclear, website: none } = results.cards[0];
    // Two whole numbers that differ: the person who ran the meeting is asked, with the other as a choice.
    expect(none).toBeNull();
    expect(unclear).toMatchObject([{ about: 'contact_number', choices: ['9876543210'] }]);
    const job = await admin.ok('GET', `/api/processing-jobs/${(await meetingJobs(id))[0]!.id}`);
    expect(job.items[0].warnings.join(' ')).toMatch(/misheard a number/);
    expect(job.items[0].status).toBe('COMPLETED_WITH_WARNINGS');
    await admin.ok('POST', `/api/businesses/${businessId}/unclear`, {});
    await h.worker().drain();
    const { website } = (await admin.ok('GET', `/api/meeting-sessions/${id}/results`)).cards[0];

    const business = await admin.ok('GET', `/api/businesses/${businessId}`);
    const heard = business.flags.filter((f: { code: string }) => f.code === 'CHECK_HEARD_NUMBER');
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ field: 'contact_number' });
    expect(heard[0].message).toMatch(/misheard a number.*contact number/);
    expect(business.reviewRequired).toBe(true);

    const approve = () => admin.raw('POST', `/api/websites/${website.id}/approve`, { version: 1 });
    const refused = await approve();
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe('APPROVAL_BLOCKED');
    // A person checks the number in Business details and confirms.
    await admin.ok('PATCH', `/api/businesses/${businessId}`, {
      dataVersion: business.dataVersion,
      confirmReview: true,
    });
    expect((await approve()).statusCode).toBe(200);
  });
});
