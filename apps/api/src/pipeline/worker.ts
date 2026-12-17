import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { describeError } from '../errors.ts';
import { backoffMs } from '../retry.ts';
import { sweepVoiceNotes } from '../services/leads.ts';
import { getSession, purgeRecordings, purgeTranscripts, setStatus } from '../services/sessions.ts';
import type { Job, JobRun, Outcome } from './job.ts';
import { runMeeting } from './meeting.ts';
import { runTranscription } from './transcription.ts';
import { runDemo } from './demo.ts';
import { runImage, runWebsite } from './website.ts';

const HANDLERS = {
  TRANSCRIPTION: runTranscription,
  MEETING: runMeeting,
  WEBSITE: runWebsite,
  IMAGE: runImage,
  DEMO: runDemo,
};
const SWEEP_MS = 3_600_000;
const DAY_MS = 86_400_000;

type Kind = Job['kind'];
/** Jobs that take seconds and keep a person waiting on the screen. */
const SHORT: Kind[] = ['TRANSCRIPTION'];

export interface WorkerOptions {
  pollMs?: number;
  leaseMs?: number;
  retryBaseMs?: number;
  /** Jobs run at the same time. Default: WORKER_CONCURRENCY. */
  concurrency?: number;
}

/**
 * A queue worker on top of PostgreSQL. A job is leased, the lease is renewed while it runs,
 * and a job whose worker disappeared is picked up again when the lease runs out.
 *
 * Several slots run jobs at the same time, each claiming on its own with SKIP LOCKED, so no job
 * runs twice, also across processes. Short jobs (transcription) are claimed first, and with more
 * than one slot the first slot takes only short jobs: a person waiting for a transcript never waits
 * behind websites that take minutes.
 */
export class Worker {
  private stopped = false;
  private slots: Promise<void>[] | null = null;
  private readonly wakers = new Set<() => void>();
  private lastSweep = 0;
  private sweeping: Promise<void> | null = null;
  private readonly pollMs: number;
  private readonly leaseMs: number;
  private readonly retryBaseMs: number;
  readonly concurrency: number;

  constructor(
    private readonly ctx: AppContext,
    options: WorkerOptions = {},
  ) {
    this.pollMs = options.pollMs ?? 1500;
    this.leaseMs = options.leaseMs ?? 60_000;
    this.retryBaseMs = options.retryBaseMs ?? 10_000;
    this.concurrency = Math.max(1, Math.min(16, options.concurrency ?? ctx.config.WORKER_CONCURRENCY));
  }

  start(): void {
    if (this.slots || this.stopped) return;
    // The embedded database serialises transactions itself, and no job holds one across a
    // provider call, so concurrent jobs are safe there too: only their database steps take turns.
    this.ctx.log.info(
      { concurrency: this.concurrency, embeddedDatabase: this.ctx.db.embedded },
      'worker slots started',
    );
    this.slots = Array.from({ length: this.concurrency }, (_, slot) =>
      this.runSlot(slot, this.concurrency > 1 && slot === 0 ? SHORT : undefined),
    );
  }

  /** Claims nothing new, lets every running job finish, then returns. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.wakeAll();
    await Promise.all(this.slots ?? []);
    await this.sweeping;
  }

  private async runSlot(slot: number, kinds: Kind[] | undefined): Promise<void> {
    while (!this.stopped) {
      let worked = false;
      try {
        if (Date.now() - this.lastSweep > SWEEP_MS) {
          this.lastSweep = Date.now();
          // In the background: a slot must not sit on retention work while jobs wait.
          this.sweeping = this.sweep().catch((err: unknown) =>
            this.ctx.log.error({ err }, 'retention sweep failed'),
          );
        }
        worked = await this.runOnce(kinds, slot);
      } catch (err) {
        this.ctx.log.error({ err, slot }, 'worker loop error');
      }
      if (!worked && !this.stopped) await this.idle();
    }
  }

  private idle(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, this.pollMs);
      this.wakers.add(done);
    });
  }

  private wakeAll(): void {
    for (const wake of [...this.wakers]) wake();
  }

  /** Processes everything that is due, one job after another. Used by tests. */
  async drain(): Promise<void> {
    while (await this.runOnce());
  }

  private async claim(kinds?: Kind[]): Promise<Job | undefined> {
    const j = t.processingJobs;
    const due = this.ctx.db.system
      .select({ id: j.id })
      .from(j)
      .where(
        and(
          or(
            and(eq(j.status, 'QUEUED'), sql`${j.runAfter} <= now()`),
            and(eq(j.status, 'RUNNING'), sql`${j.leaseUntil} < now()`),
          ),
          kinds ? inArray(j.kind, kinds) : undefined,
        ),
      )
      // Short jobs first, then the oldest.
      .orderBy(sql`case when ${j.kind} in ('TRANSCRIPTION') then 0 else 1 end`, j.createdAt)
      .limit(1)
      .for('update', { skipLocked: true });
    const [job] = await this.ctx.db.system
      .update(j)
      .set({
        status: 'RUNNING',
        attempts: sql`${j.attempts} + 1`,
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() + this.leaseMs),
        startedAt: sql`coalesce(${j.startedAt}, now())`,
      })
      .where(eq(j.id, sql`(${due})`))
      .returning();
    return job;
  }

  /** Claims and runs one job. `kinds` limits what is claimed. */
  async runOnce(kinds?: Kind[], slot = 0): Promise<boolean> {
    if (this.stopped) return false;
    const job = await this.claim(kinds);
    if (!job) return false;
    // There may be more: idle slots look now instead of at their next poll.
    this.wakeAll();
    const { log } = this.ctx;
    let lost = false;
    let running = true;
    let timer: NodeJS.Timeout | undefined;
    // Renews the lease while the job runs. A job cancelled or taken over by another worker
    // stops at its next step (assertOwned).
    const heartbeat = async () => {
      try {
        if (!(await this.renewLease(job)) && running) {
          lost = true;
          log.warn({ jobId: job.id, kind: job.kind }, 'job no longer owned; stopping at the next step');
        }
      } catch (err) {
        log.error({ err, jobId: job.id }, 'job heartbeat failed');
      }
      if (running && !lost) timer = setTimeout(() => void heartbeat(), this.leaseMs / 3);
    };
    timer = setTimeout(() => void heartbeat(), this.leaseMs / 3);
    const run: JobRun = {
      ctx: this.ctx,
      job,
      assertOwned: () => {
        if (lost) throw new Error('This worker no longer owns the job');
      },
    };

    log.info({ jobId: job.id, kind: job.kind, attempt: job.attempts, slot }, 'job started');
    let outcome: Outcome;
    let technicalError: string | null = null;
    try {
      // A job that keeps killing its worker must not be retried for ever.
      outcome =
        job.attempts > this.ctx.config.JOB_MAX_ATTEMPTS
          ? {
              status: 'FAILED',
              retry: false,
              errorCode: 'TOO_MANY_ATTEMPTS',
              safeError: 'Processing stopped unexpectedly several times.',
            }
          : await HANDLERS[job.kind](run);
    } catch (err) {
      const e = describeError(err);
      technicalError = e.technical.slice(0, 4000);
      log.error({ err, jobId: job.id, kind: job.kind }, 'job failed');
      outcome = { status: 'FAILED', retry: e.transient, errorCode: e.code, safeError: e.safe };
    } finally {
      running = false;
      clearTimeout(timer);
    }
    if (!lost) await this.finish(job, outcome, technicalError);
    return true;
  }

  /** Extends the lease of a running job. False when this worker no longer owns it. */
  protected async renewLease(job: Job): Promise<boolean> {
    const j = t.processingJobs;
    const rows = await this.ctx.db.system
      .update(j)
      .set({ leaseUntil: new Date(Date.now() + this.leaseMs) })
      .where(and(eq(j.id, job.id), eq(j.leaseToken, job.leaseToken!), eq(j.status, 'RUNNING')))
      .returning({ id: j.id });
    return rows.length > 0;
  }

  private async finish(job: Job, outcome: Outcome, technicalError: string | null): Promise<void> {
    const j = t.processingJobs;
    const again =
      outcome.status !== 'COMPLETED' && outcome.retry && job.attempts < this.ctx.config.JOB_MAX_ATTEMPTS;
    const delay = again ? backoffMs(job.attempts, this.retryBaseMs, 300_000) : 0;
    await this.ctx.db.tenant(job.tenantId, async (tx) => {
      const updated = await tx
        .update(j)
        .set({
          status: again ? 'QUEUED' : outcome.status,
          runAfter: new Date(Date.now() + delay),
          leaseToken: null,
          leaseUntil: null,
          errorCode: outcome.errorCode ?? null,
          safeErrorMessage: outcome.safeError ?? null,
          technicalError,
          completedAt: again ? null : new Date(),
        })
        .where(and(eq(j.id, job.id), eq(j.leaseToken, job.leaseToken!)))
        .returning({ id: j.id });
      if (!updated.length || again) return;

      const session = await getSession(tx, { tenantId: job.tenantId }, job.meetingSessionId, true);
      const safeErrorMessage = outcome.safeError ?? null;
      if (job.kind === 'TRANSCRIPTION' && outcome.status === 'FAILED') {
        // A meeting from typed text has no recording.
        if (job.recordingId) {
          await tx
            .update(t.recordings)
            .set({ uploadStatus: 'FAILED' })
            .where(eq(t.recordings.id, job.recordingId));
        }
        await setStatus(tx, session, 'TRANSCRIPTION_FAILED', { safeErrorMessage });
      }
      if (job.kind === 'MEETING') {
        const to = outcome.status === 'FAILED' ? 'PROCESSING_FAILED' : outcome.status;
        await setStatus(tx, session, to, { safeErrorMessage });
      }
    });
    const status = again ? 'RETRYING' : outcome.status;
    this.ctx.log.info({ jobId: job.id, kind: job.kind, status }, 'job finished');
  }

  /** Deletes audio and transcripts whose retention period is over. */
  async sweep(): Promise<void> {
    const { system } = this.ctx.db;
    const now = new Date();
    const r = t.recordings;
    const columns = { id: r.id, tenantId: r.tenantId, storageKey: r.storageKey };
    const expired = await system
      .select(columns)
      .from(r)
      .where(and(lt(r.retentionExpiresAt, now), isNotNull(r.storageKey)))
      .limit(500);
    // Recordings that were never finished have no expiry date of their own.
    const cutoff = new Date(now.getTime() - this.ctx.config.RECORDING_RETENTION_DAYS * DAY_MS);
    const unfinished = await system
      .select(columns)
      .from(r)
      .where(
        and(
          lt(r.createdAt, cutoff),
          notInArray(r.uploadStatus, ['PURGED', 'SAVED', 'TRANSCRIBING', 'TRANSCRIBED']),
        ),
      )
      .limit(500);
    for (const rec of [...expired, ...unfinished]) await purgeRecordings(this.ctx, rec.tenantId, [rec]);

    const transcripts = await system
      .select({ id: t.transcripts.id, tenantId: t.transcripts.tenantId })
      .from(t.transcripts)
      .where(and(lt(t.transcripts.retentionExpiresAt, now), eq(t.transcripts.status, 'SUBMITTED')))
      .limit(500);
    for (const tr of transcripts) {
      await this.ctx.db.tenant(tr.tenantId, (tx) => purgeTranscripts(tx, [tr.id]));
    }
    // Voice notes of quick leads, like recordings
    const notes = await sweepVoiceNotes(this.ctx, now);
    const purged = expired.length + unfinished.length + transcripts.length + notes;
    if (purged) this.ctx.log.info({ purged }, 'retention sweep finished');
  }
}
