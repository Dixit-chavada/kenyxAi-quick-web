import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { Client, harness, TWO_OWNERS, type Harness } from './helpers.ts';

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'A');
});
afterEach(() => h.close());

const designOf = async (websiteId: string) => {
  const rows = await h.ctx.db.system
    .select({ spec: t.websiteVersions.websiteSpecification, version: t.websiteVersions.version })
    .from(t.websiteVersions)
    .where(eq(t.websiteVersions.websiteId, websiteId));
  return rows.sort((a, b) => b.version - a.version)[0]!.spec.design!;
};

describe('website designs', () => {
  it('gives the owners of one meeting different looks, and a regeneration a fresh one', async () => {
    const { results } = await admin.meeting(TWO_OWNERS);
    const [a, b] = results.cards.map((c: { website: { id: string } }) => c.website.id) as [string, string];
    const [da, db] = [await designOf(a), await designOf(b)];
    expect(da.palette).not.toBe(db.palette);
    expect(da.hero).not.toBe(db.hero);

    const page = (await admin.raw('GET', `/api/websites/${a}/preview`)).body;
    expect(page).toContain(`pal-${da.palette} f-${da.fonts}`);

    await admin.ok('POST', `/api/businesses/${results.cards[0].businessId}/website/generate`, {});
    await h.worker().drain();
    const again = await designOf(a);
    expect(`${again.palette}|${again.hero}|${again.fonts}`).not.toBe(`${da.palette}|${da.hero}|${da.fonts}`);
  }, 60_000);
});
