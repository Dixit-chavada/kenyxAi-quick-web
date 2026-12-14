import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { Client, harness, OWNER_1, webmAudio, type Harness } from './helpers.ts';

// The red ✕ while recording: the speaker wants to start over.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'Cancel', false);
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;

/** Starts a meeting and uploads one part, as the recorder does. */
async function recording(c: Client) {
  const { id } = await c.ok('POST', '/api/meeting-sessions', {});
  const base = `/api/meeting-sessions/${id}`;
  const { recordingId } = await c.ok('POST', `${base}/start`, {
    mimeType: 'audio/webm;codecs=opus',
    consentConfirmed: true,
  });
  await c.ok('POST', `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=0`, webmAudio());
  return { id, base, recordingId };
}

describe('cancelling a recording', () => {
  it('after Stop, before the transcript is final: the job stops and nothing is submitted', async () => {
    h.stt.text = OWNER_1;
    const { id, base, recordingId } = await recording(admin);
    await admin.ok('POST', `${base}/stop`);
    await admin.ok('POST', `${base}/recordings/complete`, { recordingId, expectedParts: 1 });
    expect((await admin.ok('GET', base)).status).toBe('TRANSCRIPTION_FINALIZATION');
    const [rec] = await db().select().from(t.recordings).where(eq(t.recordings.id, recordingId));
    const audioKey = rec!.storageKey!;

    expect(await admin.ok('POST', `${base}/cancel`)).toEqual({ ok: true });
    await h.worker().drain();
    const s = await admin.ok('GET', base);
    expect(s).toMatchObject({ status: 'CANCELLED', transcript: null, latestJobId: null });
    const jobs = await db().select().from(t.processingJobs).where(eq(t.processingJobs.meetingSessionId, id));
    expect(jobs.map((j) => [j.kind, j.status])).toEqual([['TRANSCRIPTION', 'FAILED']]);
    expect(h.stt.calls).toHaveLength(0);
    expect(h.text.requests).toHaveLength(0);
    // The audio is gone, in storage too.
    await expect(h.ctx.storage.get(audioKey)).rejects.toThrow();
    const actions = (await db().select().from(t.auditLogs)).map((a) => a.action);
    expect(actions).toContain('meeting.cancelled');
    expect(actions).not.toContain('meeting.auto_submitted');
    // Idempotent.
    expect(await admin.ok('POST', `${base}/cancel`)).toEqual({ ok: true });
    const after = (await db().select().from(t.auditLogs)).map((a) => a.action);
    expect(after.filter((a) => a === 'meeting.cancelled')).toHaveLength(1);
  });

  it('while recording, without a live connection', async () => {
    const { base, recordingId } = await recording(admin);
    expect(await admin.ok('POST', `${base}/cancel`)).toEqual({ ok: true });
    const upload = `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=1`;
    expect((await admin.fails('POST', upload, webmAudio())).code).toBe('RECORDING_CLOSED');
    expect((await admin.fails('POST', `${base}/stop`)).status).toBe(409);
  });

  it('is refused once the meeting was submitted', async () => {
    const id = await admin.record(OWNER_1);
    const base = `/api/meeting-sessions/${id}`;
    expect((await admin.ok('GET', base)).submittedAt).not.toBeNull();
    expect(await admin.fails('POST', `${base}/cancel`)).toEqual({ status: 409, code: 'CANNOT_CANCEL' });
  });

  it('belongs to the person who recorded, reviewers and administrators', async () => {
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    const other = await admin.addUser('OPERATOR', 'op2@example.com');
    const reviewer = await admin.addUser('REVIEWER', 'rv@example.com');
    const mine = await recording(operator);
    expect(await other.fails('POST', `${mine.base}/cancel`)).toEqual({ status: 403, code: 'FORBIDDEN' });
    expect(await operator.ok('POST', `${mine.base}/cancel`)).toEqual({ ok: true });
    const theirs = await recording(other);
    expect(await reviewer.ok('POST', `${theirs.base}/cancel`)).toEqual({ ok: true });
    // Another organization does not see it at all.
    const stranger = await Client.signUp(h, 'Stranger', false);
    const third = await recording(admin);
    expect((await stranger.fails('POST', `${third.base}/cancel`)).status).toBe(404);
    expect((await admin.ok('GET', third.base)).status).toBe('RECORDING');
  });
});
