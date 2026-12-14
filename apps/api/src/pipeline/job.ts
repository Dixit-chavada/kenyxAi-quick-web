import type { ItemStatus, JobStage } from '@kenyx/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';

export type Job = typeof t.processingJobs.$inferSelect;
export type JobItem = typeof t.processingJobItems.$inferSelect;

/** Everything a job handler may touch. All database access is bound to the job's own tenant. */
export interface JobRun {
  ctx: AppContext;
  job: Job;
  /** Throws if this worker no longer owns the job. */
  assertOwned: () => void;
}

export interface Outcome {
  status: 'COMPLETED' | 'PARTIALLY_COMPLETED' | 'FAILED';
  /** Something failed for a temporary reason, so another automatic attempt makes sense. */
  retry: boolean;
  errorCode?: string;
  safeError?: string;
}

export const inTenant = async <T>(run: JobRun, fn: (tx: Tx) => Promise<T>): Promise<T> => {
  run.assertOwned();
  return run.ctx.db.tenant(run.job.tenantId, fn);
};

export async function setJobStage(run: JobRun, stage: JobStage): Promise<void> {
  await inTenant(run, (tx) =>
    tx.update(t.processingJobs).set({ currentStage: stage }).where(eq(t.processingJobs.id, run.job.id)),
  );
}

export async function updateItem(
  run: JobRun,
  itemId: string,
  patch: Partial<{
    status: ItemStatus;
    currentStage: JobStage;
    errorCode: string | null;
    safeErrorMessage: string | null;
    warnings: string[];
  }>,
): Promise<void> {
  await inTenant(run, (tx) =>
    tx.update(t.processingJobItems).set(patch).where(eq(t.processingJobItems.id, itemId)),
  );
}

/** Items that still need work, including ones that failed in an earlier attempt. */
export async function openItems(run: JobRun): Promise<JobItem[]> {
  return inTenant(run, (tx) =>
    tx
      .select()
      .from(t.processingJobItems)
      .where(
        and(
          eq(t.processingJobItems.jobId, run.job.id),
          inArray(t.processingJobItems.status, ['PENDING', 'RUNNING', 'FAILED']),
        ),
      )
      .orderBy(t.processingJobItems.sequenceNumber),
  );
}
