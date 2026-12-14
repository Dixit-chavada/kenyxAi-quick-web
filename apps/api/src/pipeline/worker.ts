import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { describeError } from '../errors.ts';
import { backoffMs } from '../retry.ts';
import { getSession, purgeRecordings, purgeTranscripts, setStatus } from '../services/sessions.ts';
import type { Job, JobRun, Outcome } from './job.ts';
import { runMeeting } from './meeting.ts';
import { runTranscription } from './transcription.ts';
import { runImage, runWebsite } from './website.ts';

const HANDLERS = {
  TRANSCRIPTION: runTranscription,
  MEETING: runMeeting,
  WEBSITE: runWebsite,
  IMAGE: runImage,
};
const SWEEP_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface WorkerOptions {
  pollMs?: number;
  leaseMs?: number;
  retryBaseMs?: number;
}

/**
 * A queue worker on top of PostgreSQL. A job is leased, the lease is renewed while it runs,
 * and a job whose worker disappeared is picked up again when the lease runs out.
 */
export class Worker {
  private stopped = false;
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private lastSweep = 0;
  private readonly pollMs: number;
  private readonly leaseMs: number;
  private readonly retryBaseMs: number;

  constructor(
    private readonly ctx: AppContext,
    options: WorkerOptions = {},
  ) {
    this.pollMs = options.pollMs ?? 1500;
    this.leaseMs = options.leaseMs ?? 60_000;
    this.retryBaseMs = options.retryBaseMs ?? 10_000;
  }

  start(): void {
    this.loop ??= this.run();
  }

  /** Lets the current job finish, then stops. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.wake?.();
    await this.loop;
  }

  private async run(): Promise<void> {
    while (!this.stopped) {
      let worked = false;
      try {
        if (Date.now() - this.lastSweep > SWEEP_MS) {
          this.lastSweep = Date.now();
          await this.sweep();
        }
        worked = await this.runOnce();
      } catch (err) {
        this.ctx.log.error({ err }, 'worker loop error');
      }
      if (!worked && !this.stopped) await this.idle();
    }
  }

  private idle(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, this.pollMs);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  /** Processes everything that is due. Used by tests. */
  async drain(): Promise<void> {
    while (await this.runOnce());
  }

  private async claim(): Promise<Job | undefined> {
    const j = t.processingJobs;
    const due = this.ctx.db.system
      .select({ id: j.id })
      .from(j)
      .where(
        or(
          and(eq(j.status, 'QUEUED'), sql`${j.runAfter} <= now()`),
          and(eq(j.status, 'RUNNING'), sql`${j.leaseUntil} < now()`),
        ),
      )
      .orderBy(j.createdAt)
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

  async runOnce(): Promise<boolean> {
    const job = await this.claim();
    if (!job) return false;
    const { log } = this.ctx;
    const j = t.processingJobs;
    let lost = false;
    const heartbeat = setInterval(() => {
      this.ctx.db.system
        .update(j)
        .set({ leaseUntil: new Date(Date.now() + this.leaseMs) })
        .where(and(eq(j.id, job.id), eq(j.leaseToken, job.leaseToken!)))
        .returning({ id: j.id })
        .then((rows) => {
          if (!rows.length) lost = true;
        })
        .catch((err: unknown) => log.error({ err, jobId: job.id }, 'job heartbeat failed'));
    }, this.leaseMs / 3);
    const run: JobRun = {
      ctx: this.ctx,
      job,
      assertOwned: () => {
        if (lost) throw new Error('This worker no longer owns the job');
      },
    };

    log.info({ jobId: job.id, kind: job.kind, attempt: job.attempts }, 'job started');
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
      clearInterval(heartbeat);
    }
    if (!lost) await this.finish(job, outcome, technicalError);
    return true;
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
    const purged = expired.length + unfinished.length + transcripts.length;
    if (purged) this.ctx.log.info({ purged }, 'retention sweep finished');
  }
}
