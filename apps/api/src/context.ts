import type { Role } from '@kenyx/shared';
import { noteCall } from './ai-status.ts';
import type { AudioTools } from './audio.ts';
import type { Config } from './config.ts';
import type { Database, Tx } from './db/index.ts';
import * as t from './db/schema.ts';
import type { ObjectStorage, Providers, TokenUsage } from './providers/types.ts';

export interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface AppContext {
  config: Config;
  db: Database;
  storage: ObjectStorage;
  providers: Providers;
  audio: AudioTools;
  log: Logger;
}

/** The signed-in person. The tenant always comes from here, never from the request. */
export interface Actor {
  userId: string;
  tenantId: string;
  role: Role;
}

type AuditMeta = Record<string, string | number | boolean | null>;

/** Metadata must never contain names, phone numbers or transcript text. */
export async function audit(
  tx: Tx,
  tenantId: string,
  actorUserId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null,
  metadata: AuditMeta = {},
): Promise<void> {
  await tx.insert(t.auditLogs).values({ tenantId, actorUserId, action, resourceType, resourceId, metadata });
}

interface UsageTarget {
  tenantId: string;
  operation: string;
  jobId?: string | null;
  businessId?: string | null;
}
interface UsageResult {
  usage?: TokenUsage;
  images?: number;
  audioSeconds?: number;
}

/** Never throws: a failed record must not undo work that was done. */
export async function recordUsage(
  ctx: AppContext,
  provider: { name: string; model: string },
  target: UsageTarget,
  success: boolean,
  latencyMs: number,
  m: UsageResult,
): Promise<void> {
  try {
    await ctx.db.tenant(target.tenantId, (tx) =>
      tx.insert(t.providerUsage).values({
        tenantId: target.tenantId,
        jobId: target.jobId ?? null,
        businessId: target.businessId ?? null,
        operation: target.operation,
        provider: provider.name,
        model: provider.model,
        success,
        inputTokens: m.usage?.inputTokens ?? 0,
        outputTokens: m.usage?.outputTokens ?? 0,
        images: m.images ?? 0,
        audioSeconds: m.audioSeconds ?? 0,
        latencyMs,
      }),
    );
  } catch (err) {
    ctx.log.error({ err, operation: target.operation }, 'could not record provider usage');
  }
  // The AI account answered: it works (Settings > AI accounts). Failures are read in `metered`.
  if (success) await noteCall(ctx.db, ctx.log, provider.name, { ok: true });
}

/** Runs a provider call and records what it used, whether it worked or not. */
export async function metered<T>(
  ctx: AppContext,
  provider: { name: string; model: string },
  target: UsageTarget,
  call: () => Promise<T>,
  measure: (result: T) => UsageResult,
): Promise<T> {
  const started = Date.now();
  const record = (success: boolean, m: UsageResult) =>
    recordUsage(ctx, provider, target, success, Date.now() - started, m);
  try {
    const result = await call();
    await record(true, measure(result));
    return result;
  } catch (err) {
    await record(false, {});
    // Out of credit, key refused or too many requests, for Settings > AI accounts. Never throws.
    await noteCall(ctx.db, ctx.log, provider.name, { ok: false, err });
    throw err;
  }
}
