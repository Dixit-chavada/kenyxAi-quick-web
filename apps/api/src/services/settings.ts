import type { SettingsDto } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import type { Tx } from '../db/index.ts';
import * as t from '../db/schema.ts';
import { notFound } from '../errors.ts';

// Settings of one organization. Everyone in it may read them; administrators change them.

export async function tenantSettings(tx: Tx, tenantId: string): Promise<SettingsDto> {
  const [row] = await tx
    .select({ reviewBeforeGenerate: t.tenants.reviewBeforeGenerate })
    .from(t.tenants)
    .where(eq(t.tenants.id, tenantId));
  if (!row) throw notFound('Organization');
  return row;
}

export function getSettings(ctx: AppContext, actor: Actor): Promise<SettingsDto> {
  return ctx.db.tenant(actor.tenantId, (tx) => tenantSettings(tx, actor.tenantId));
}

/** `actor` must be an administrator; the route checks the role. */
export function updateSettings(ctx: AppContext, actor: Actor, patch: SettingsDto): Promise<SettingsDto> {
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    await tx
      .update(t.tenants)
      .set({ reviewBeforeGenerate: patch.reviewBeforeGenerate, updatedAt: new Date() })
      .where(eq(t.tenants.id, actor.tenantId));
    await audit(tx, actor.tenantId, actor.userId, 'settings.updated', 'tenant', actor.tenantId, {
      reviewBeforeGenerate: patch.reviewBeforeGenerate,
    });
    return tenantSettings(tx, actor.tenantId);
  });
}
