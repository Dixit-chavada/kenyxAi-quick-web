import { setTimeout as sleep } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema.ts';
import type { Job } from '../src/pipeline/job.ts';
import { Worker, type WorkerOptions } from '../src/pipeline/worker.ts';
import { Client, harness, OWNER_1, TWO_OWNERS, webmAudio, type Harness } from './helpers.ts';

// Several jobs at once: a second customer never waits for the first customer's websites.

const site = vi.hoisted(() => ({ calls: [] as { used: unknown[]; result: unknown }[] }));
vi.mock('@kenyx/site', async (load) => {
  const real = await load<typeof import('@kenyx/site')>();
  return {
    ...real,
    chooseDesign: (...args: Parameters<typeof real.chooseDesign>) => {
      const result = real.chooseDesign(...args);
      site.calls.push({ used: args[2], result });
      return result;
    },
  };
});

let h: Harness;
let admin: Client;
const workers: Worker[] = [];
const gates: (() => void)[] = [];

beforeEach(async () => {
  site.calls.length = 0;
  h = await harness();
  // The default of a real organization: websites are made right after the transcript.
  admin = await Client.signUp(h, 'Worker', false);
});
afterEach(async () => {
  gates.forEach((open) => open());
  gates.length = 0;
  await Promise.all(workers.splice(0).map((w) => w.stop()));
  await h.close();
});

const db = () => h.ctx.db.system;
const start = (options: WorkerOptions = {}) => {
  const w = h.worker({ pollMs: 20, ...options });
  workers.push(w);
  w.start();
  return w;
};
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  gates.push(open);
  return { opened, open };
}
const owner = (i: number) =>
  `My name is Person ${i}. My number is 98765 4321${i}. My business is Shop ${i} Works. We make gears and shafts. We are in Rajkot.`;
const typed = async (text: string) =>
  (await admin.ok('POST', '/api/meeting-sessions/typed', { text })).id as string;
const jobsOf = (id: string) =>
  db().select().from(t.processingJobs).where(eq(t.processingJobs.meetingSessionId, id));
const job = async (id: string, kind: Job['kind']) => (await jobsOf(id)).find((j) => j.kind === kind);
const running = async () =>
  (await db().select().from(t.processingJobs)).filter((j) => j.status === 'RUNNING').length;
const status = async (id: string) => (await admin.ok('GET', `/api/meeting-sessions/${id}`)).status;
const POLL = { timeout: 20_000, interval: 20 };

/** Owner extraction waits until the gate opens, and counts how many wait at once. */
function holdExtraction() {
  const g = gate();
  const held = { now: 0, max: 0 };
  h.text.intercept = async (task) => {
    if (task !== 'owner_extraction') return undefined;
    held.now++;
    held.max = Math.max(held.max, held.now);
    await g.opened;
    held.now--;
    return undefined;
  };
  return { ...g, held };
}

describe('running several jobs at once', () => {
  it('honours the concurrency limit and keeps one slot for transcriptions', async () => {
    const { held, open } = holdExtraction();
    const ids = [];
    for (let i = 1; i <= 5; i++) ids.push(await typed(owner(i)));
    start({ concurrency: 3 });
    // Two slots take websites; the third only takes transcriptions.
    await expect.poll(() => held.now, POLL).toBe(2);
    await sleep(300);
    expect(held.max).toBe(2);
    expect(await running()).toBeLessThanOrEqual(3);
    open();
    for (const id of ids) await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    expect(held.max).toBe(2);
    const all = await db().select().from(t.processingJobs);
    expect(all.every((j) => j.status === 'COMPLETED' && j.attempts === 1)).toBe(true);
  }, 60_000);

  it('with a concurrency of 1 runs one job at a time', async () => {
    const { held, open } = holdExtraction();
    const ids = [await typed(owner(1)), await typed(owner(2))];
    start({ concurrency: 1 });
    await expect.poll(() => held.now, POLL).toBe(1);
    await sleep(300);
    expect(await running()).toBe(1);
    open();
    for (const id of ids) await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    expect(held.max).toBe(1);
  }, 60_000);

  it('starts a transcription queued after long website jobs at once', async () => {
    const { held } = holdExtraction();
    const first = [await typed(owner(1)), await typed(owner(2))];
    start({ concurrency: 3 });
    await expect.poll(() => held.now, POLL).toBe(2); // both website slots are busy
    const later = await typed(owner(3));
    await expect.poll(async () => (await job(later, 'TRANSCRIPTION'))?.status, POLL).toBe('COMPLETED');
    // Sent on and waiting for a free slot, while the first two still run.
    expect((await job(later, 'MEETING'))?.status).toBe('QUEUED');
    for (const id of first) expect((await job(id, 'MEETING'))?.status).toBe('RUNNING');
  }, 60_000);

  it('claims transcriptions before older website jobs', async () => {
    const one = await typed(owner(1));
    await h.worker().runOnce(); // its transcription; the meeting job is now queued
    const two = await typed(owner(2));
    await h.worker().runOnce();
    expect((await job(two, 'TRANSCRIPTION'))?.status).toBe('COMPLETED');
    expect((await job(one, 'MEETING'))?.status).toBe('QUEUED');
  });

  it('never runs a job twice, with two workers and many jobs', async () => {
    const ids = [];
    for (let i = 1; i <= 6; i++) ids.push(await typed(owner(i)));
    start({ concurrency: 3 });
    start({ concurrency: 3 });
    for (const id of ids) await expect.poll(() => status(id), { ...POLL, timeout: 60_000 }).toBe('COMPLETED');
    const all = await db().select().from(t.processingJobs);
    expect(all).toHaveLength(12);
    expect(all.every((j) => j.status === 'COMPLETED' && j.attempts === 1)).toBe(true);
    const extractions = h.text.requests.filter((r) => r.task === 'owner_extraction');
    expect(extractions).toHaveLength(6);
    expect(h.text.requests.filter((r) => r.task === 'website_content')).toHaveLength(6);
    expect(await db().select().from(t.websiteVersions)).toHaveLength(6);
    const audits = (await db().select().from(t.auditLogs)).map((a) => a.action);
    expect(audits.filter((a) => a === 'meeting.auto_submitted')).toHaveLength(6);
    expect(audits.filter((a) => a === 'website.generated')).toHaveLength(6);
    // Each generated website records the tokens its plan and content used (10 in, 5 out per fake call)
    const generated = (await db().select().from(t.auditLogs)).filter((a) => a.action === 'website.generated');
    for (const { metadata: m } of generated) {
      expect(m.aiCalls).toBeGreaterThanOrEqual(2);
      expect(m.inputTokens).toBe((m.aiCalls as number) * 10);
      expect(m.outputTokens).toBe((m.aiCalls as number) * 5);
    }
  }, 120_000);

  it("one job's error does not stop the others", async () => {
    h.text.intercept = (task, user) => {
      if (task === 'owner_extraction' && user.includes('Person 1')) throw new Error('boom');
      return undefined;
    };
    const [bad, good] = [await typed(owner(1)), await typed(owner(2))];
    start({ concurrency: 3 });
    await expect.poll(() => status(bad), POLL).toBe('PROCESSING_FAILED');
    await expect.poll(() => status(good), POLL).toBe('COMPLETED');
    const later = await typed(owner(3));
    await expect.poll(() => status(later), POLL).toBe('COMPLETED');
  }, 60_000);
});

describe('leases', () => {
  it('renews the lease, so a long job is never taken by another worker', async () => {
    const { held, open } = holdExtraction();
    const id = await typed(owner(1));
    await h.worker().runOnce(); // the transcription
    start({ concurrency: 2, leaseMs: 300 });
    await expect.poll(() => held.now, POLL).toBe(1);
    const other = h.worker({ leaseMs: 300 });
    // Several lease periods pass; the job stays with its worker.
    for (let i = 0; i < 8; i++) {
      await sleep(150);
      expect(await other.runOnce()).toBe(false);
    }
    open();
    await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    expect((await job(id, 'MEETING'))?.attempts).toBe(1);
  }, 60_000);

  it('recovers the job of a crashed worker after its lease runs out', async () => {
    const id = await typed(owner(1));
    await h.worker().runOnce();
    let hang = true;
    h.text.intercept = (task) =>
      task === 'owner_extraction' && hang ? new Promise(() => undefined) : undefined;
    // A process that froze: it never renews its lease and never finishes.
    class Frozen extends Worker {
      protected override renewLease(): Promise<boolean> {
        return new Promise(() => undefined);
      }
    }
    void new Frozen(h.ctx, { leaseMs: 300 }).runOnce();
    await expect.poll(() => h.text.requests.length, POLL).toBe(1);
    hang = false;
    expect((await job(id, 'MEETING'))?.status).toBe('RUNNING');
    start({ concurrency: 2, leaseMs: 300 });
    await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    const meeting = await job(id, 'MEETING');
    expect(meeting?.attempts).toBe(2);
    expect(await db().select().from(t.businesses)).toHaveLength(1);
  }, 60_000);

  it('a cancelled transcription stays cancelled although its worker was still running', async () => {
    const g = gate();
    const transcribe = h.stt.transcribe.bind(h.stt);
    let inside = false;
    h.stt.transcribe = async (input) => {
      inside = true;
      await g.opened;
      return transcribe(input);
    };
    h.stt.text = OWNER_1;
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const base = `/api/meeting-sessions/${id}`;
    const { recordingId } = await admin.ok('POST', `${base}/start`, {
      mimeType: 'audio/webm;codecs=opus',
      consentConfirmed: true,
    });
    await admin.ok(
      'POST',
      `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=0`,
      webmAudio(),
    );
    await admin.ok('POST', `${base}/stop`);
    await admin.ok('POST', `${base}/recordings/complete`, { recordingId, expectedParts: 1 });
    start({ concurrency: 3, leaseMs: 300 });
    await expect.poll(() => inside, POLL).toBe(true); // the worker is inside the transcription
    expect(await admin.ok('POST', `${base}/cancel`)).toEqual({ ok: true });
    await sleep(400); // a heartbeat notices
    g.open();
    await sleep(500);
    await Promise.all(workers.splice(0).map((w) => w.stop()));
    const s = await admin.ok('GET', base);
    expect(s).toMatchObject({ status: 'CANCELLED', transcript: null });
    const jobs = await jobsOf(id);
    expect(jobs.map((j) => [j.kind, j.status])).toEqual([['TRANSCRIPTION', 'FAILED']]);
    expect(jobs[0]!.safeErrorMessage).toBe('The recording was cancelled.');
    const actions = (await db().select().from(t.auditLogs)).map((a) => a.action);
    expect(actions).not.toContain('meeting.auto_submitted');
    expect(h.text.requests).toHaveLength(0);
  }, 60_000);
});

describe('stopping', () => {
  it('waits for running jobs and claims nothing new', async () => {
    const { held, open } = holdExtraction();
    const id = await typed(owner(1));
    const w = start({ concurrency: 3 });
    await expect.poll(() => held.now, POLL).toBe(1);
    let stopped = false;
    const stopping = w.stop().then(() => (stopped = true));
    const later = await typed(owner(2));
    await sleep(300);
    expect(stopped).toBe(false);
    open();
    await stopping;
    expect(await status(id)).toBe('COMPLETED');
    expect((await job(later, 'TRANSCRIPTION'))?.status).toBe('QUEUED');
    expect(await w.runOnce()).toBe(false);
  }, 60_000);
});

describe('website designs generated at the same time', () => {
  it('two owners of one meeting still get different designs, each choice seeing the other', async () => {
    const g = gate();
    let waiting = 0;
    h.text.intercept = async (task, _user, n) => {
      if (task !== 'website_content' || n > 2) return undefined;
      waiting++;
      await g.opened; // both owners reach the design choice at the same moment
      return undefined;
    };
    const id = await typed(TWO_OWNERS);
    start({ concurrency: 3 });
    await expect.poll(() => waiting, POLL).toBe(2);
    g.open();
    await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    expect(site.calls).toHaveLength(2);
    const [first, second] = site.calls as [
      { result: { palette: string; hero: string } },
      { used: { design: unknown; sameMeeting: boolean }[]; result: { palette: string; hero: string } },
    ];
    expect(second.used).toContainEqual(expect.objectContaining({ design: first.result, sameMeeting: true }));
    expect(second.result.palette).not.toBe(first.result.palette);
    expect(second.result.hero).not.toBe(first.result.hero);
  }, 60_000);

  it('two meetings at once: the later choice sees the earlier one', async () => {
    const g = gate();
    let waiting = 0;
    h.text.intercept = async (task, _user, n) => {
      if (task !== 'website_content' || n > 2) return undefined;
      waiting++;
      await g.opened;
      return undefined;
    };
    const ids = [await typed(owner(1)), await typed(owner(2))];
    start({ concurrency: 3 });
    await expect.poll(() => waiting, POLL).toBe(2);
    g.open();
    for (const id of ids) await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    const [first, second] = site.calls as { used: { design: unknown }[]; result: unknown }[];
    expect(second!.used).toContainEqual(expect.objectContaining({ design: first!.result }));
  }, 60_000);
});

describe('timing', () => {
  /** Two meetings whose AI calls take a while; returns when each started and finished. */
  async function twoMeetings(concurrency: number) {
    h.text.intercept = async (task) => {
      if (task === 'owner_extraction' || task === 'website_content') await sleep(400);
      return undefined;
    };
    const t0 = Date.now();
    const ids = [await typed(owner(1)), await typed(owner(2))];
    start({ concurrency });
    for (const id of ids) await expect.poll(() => status(id), POLL).toBe('COMPLETED');
    return Promise.all(
      ids.map(async (id) => {
        const m = (await job(id, 'MEETING'))!;
        return { started: m.startedAt!.getTime() - t0, finished: m.completedAt!.getTime() - t0 };
      }),
    );
  }

  it('a second meeting starts before the first finishes with concurrency 3, not with 1', async () => {
    const one = await twoMeetings(1);
    expect(one[1]!.started).toBeGreaterThanOrEqual(one[0]!.finished - 50);
    await Promise.all(workers.splice(0).map((w) => w.stop()));
    await h.close();
    h = await harness();
    admin = await Client.signUp(h, 'Worker', false);
    const three = await twoMeetings(3);
    expect(three[1]!.started).toBeLessThan(three[0]!.finished);
    if (process.env.WORKER_TIMING) console.log(JSON.stringify({ concurrency1: one, concurrency3: three }));
  }, 120_000);
});
