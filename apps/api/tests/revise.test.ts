import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { Client, harness, OWNER_1, TWO_OWNERS, type Harness } from './helpers.ts';

// "Revise the transcript" on the admin meeting page: allowed after a meeting finished or failed,
// refused in plain words while a job of the meeting is still queued or running.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'Revise');
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;
const detail = (id: string) => admin.ok('GET', `/api/meeting-sessions/${id}`);
const revise = (id: string) => admin.raw('POST', `/api/meeting-sessions/${id}/revise`);
const BUSY = /still being made\. Wait until they are finished, then revise the transcript\./;

const refuse = (fail: (user: string) => boolean) => {
  h.text.intercept = (task, user) => {
    if (task === 'owner_extraction' && fail(user)) throw new ProviderError('permanent', 'Refused.', 'x');
  };
};

/** A meeting whose processing failed for every owner. */
async function failedMeeting() {
  refuse(() => true);
  const id = await admin.record(OWNER_1);
  await admin.submit(id);
  await h.worker().drain();
  h.text.intercept = () => undefined;
  return id;
}

describe('revising the transcript', () => {
  it('opens a new version of a meeting whose processing failed, and the new one runs through', async () => {
    const id = await failedMeeting();
    const before = await detail(id);
    expect(before).toMatchObject({ status: 'PROCESSING_FAILED', jobRunning: false });

    expect((await revise(id)).statusCode).toBe(200);
    const s = await detail(id);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.transcript).toMatchObject({ version: 2, submitted: false });

    await admin.submit(id, 'second-submission-key');
    await h.worker().drain();
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.status).toBe('COMPLETED');
    expect(results.cards).toHaveLength(1);
  });

  it('opens a new version of a partly completed meeting', async () => {
    refuse((user) => user.includes('ABC Industries'));
    const id = await admin.record(TWO_OWNERS);
    await admin.submit(id);
    await h.worker().drain();
    expect((await detail(id)).status).toBe('PARTIALLY_COMPLETED');
    expect((await revise(id)).statusCode).toBe(200);
    expect((await detail(id)).status).toBe('REVIEW_READY');
  });

  it('refuses while the meeting job is still queued, saying what to do', async () => {
    const id = await admin.record(OWNER_1);
    await admin.submit(id); // not drained: the job waits in the queue
    expect(await detail(id)).toMatchObject({ status: 'SUBMITTED', jobRunning: true });
    const r = await revise(id);
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error.message).toMatch(BUSY);
    expect(await db().select().from(t.transcripts)).toHaveLength(1);
  });

  it('marks a retried meeting as working at once, so it cannot be revised under the running job', async () => {
    const id = await failedMeeting();
    const { latestJobId } = await detail(id);
    await admin.ok('POST', `/api/processing-jobs/${latestJobId}/retry`);
    // Before the worker picks the job up again.
    expect(await detail(id)).toMatchObject({ status: 'PROCESSING', jobRunning: true, failure: null });
    const r = await revise(id);
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error.message).toMatch(BUSY);

    await h.worker().drain();
    expect((await detail(id)).status).toBe('COMPLETED');
    expect((await revise(id)).statusCode).toBe(200);
  });

  it('refuses a failed meeting while another job of it is queued', async () => {
    const id = await failedMeeting();
    // Queued again for later, as a retry after a temporary error is.
    await db()
      .update(t.processingJobs)
      .set({ status: 'QUEUED', runAfter: new Date(Date.now() + 3_600_000) })
      .where(eq(t.processingJobs.kind, 'MEETING'));
    expect(await detail(id)).toMatchObject({ status: 'PROCESSING_FAILED', jobRunning: true });
    expect(JSON.parse((await revise(id)).body).error.message).toMatch(BUSY);
  });

  it('refuses a second revision and points to the version already open', async () => {
    const id = await failedMeeting();
    await revise(id);
    const r = await revise(id);
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error.message).toBe(
      'The transcript is already open for editing. Open the meeting to edit and submit it.',
    );
  });
});
