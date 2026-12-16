import type { PublishingDto, PublishingRow } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError } from '../src/errors.ts';
import { Client, harness, OWNER_1, OWNER_2, type Harness } from './helpers.ts';

// The Publishing page lists every website that was generated successfully, at its latest version,
// by stage, with counts over everything the person may see. Approval and publishing stay as strict.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'Pub');
});
afterEach(() => h.close());

const STEEL =
  'What is your name? My name is Jignesh Desai. My number is 98250 44556. My business is Shreenathji Steel. We make steel doors and grills. We are in Vadodara.';

const publishing = (c: Client = admin): Promise<PublishingDto> => c.ok('GET', '/api/publishing');
const named = (rows: PublishingRow[]) => rows.map((r) => r.businessName).sort();

describe('publishing list', () => {
  it('lists generated websites by stage, latest version only, without failed or unfinished ones', async () => {
    // The steel business's website cannot be made: its first generation fails.
    h.text.intercept = (task, user) => {
      if (task !== 'owner_extraction' && user.includes('Shreenathji')) {
        throw new ProviderError('permanent', 'Refused.', 'x');
      }
    };
    const { results } = await admin.meeting(
      `${OWNER_1}\nNext Business Owner.\n${OWNER_2}\nNext Business Owner.\n${STEEL}`,
    );
    h.text.intercept = () => undefined;
    const card = (name: string) =>
      results.cards.find((c: { businessName: string }) => c.businessName === name);
    const prime = card('Prime Engineering');
    const abc = card('ABC Industries');
    const steel = card('Shreenathji Steel');
    expect(steel.website?.version ?? 0).toBe(0);

    let list = await publishing();
    expect(named(list.rows)).toEqual(['ABC Industries', 'Prime Engineering']);
    expect(list.counts).toEqual({ review: 2, approved: 0, online: 0 });
    const row = list.rows.find((r) => r.businessName === 'Prime Engineering')!;
    expect(row).toMatchObject({
      stage: 'review',
      version: 1,
      businessId: prime.businessId,
      ownerName: 'Rahul Patel',
      mobile: '+91 98765 43210',
      flagCount: 0,
      nameUnconfirmed: false,
      publicUrl: null,
    });
    expect(Date.parse(row.generatedAt!)).not.toBeNaN();
    expect(typeof row.sessionId).toBe('string');

    // Still being made for the first time: not listed either.
    await admin.ok('POST', `/api/businesses/${steel.businessId}/website/generate`, {});
    expect(named((await publishing()).rows)).toEqual(['ABC Industries', 'Prime Engineering']);
    await h.worker().drain();
    list = await publishing();
    expect(named(list.rows)).toEqual(['ABC Industries', 'Prime Engineering', 'Shreenathji Steel']);
    expect(list.counts).toEqual({ review: 3, approved: 0, online: 0 });

    // Publishing still needs the approved current version.
    const url = `/api/websites/${prime.website.id}`;
    expect((await admin.fails('POST', `${url}/publish`)).code).toBe('NOT_APPROVED');
    await admin.ok('POST', `${url}/approve`, { version: 1 });
    list = await publishing();
    expect(list.counts).toEqual({ review: 2, approved: 1, online: 0 });
    expect(list.rows.find((r) => r.id === prime.website.id)!.stage).toBe('approved');
    await admin.ok('POST', `${url}/publish`);
    list = await publishing();
    expect(list.counts).toEqual({ review: 2, approved: 0, online: 1 });
    expect(list.rows.find((r) => r.id === prime.website.id)).toMatchObject({
      stage: 'online',
      publicUrl: expect.stringContaining('/sites/'),
    });

    // A new version: one row, at the latest version, still online with the published one.
    await admin.ok('PATCH', `/api/business-owners/${prime.ownerId}`, { contactPublic: true });
    list = await publishing();
    const prime2 = list.rows.filter((r) => r.businessId === prime.businessId);
    expect(prime2).toHaveLength(1);
    expect(prime2[0]).toMatchObject({ version: 2, publishedVersion: 1, stage: 'online' });
    expect((await admin.fails('POST', `${url}/publish`)).code).toBe('NOT_APPROVED');

    // A business a corrected transcript replaced is left out, unless it is still online.
    await h.ctx.db.system
      .update(t.businesses)
      .set({ status: 'ARCHIVED' })
      .where(eq(t.businesses.id, abc.businessId));
    await h.ctx.db.system
      .update(t.businesses)
      .set({ status: 'ARCHIVED' })
      .where(eq(t.businesses.id, prime.businessId));
    list = await publishing();
    expect(named(list.rows)).toEqual(['Prime Engineering', 'Shreenathji Steel']);
    expect(list.counts).toEqual({ review: 1, approved: 0, online: 1 });
  });

  it('marks points to check and an unconfirmed name', async () => {
    await admin.meeting(`${OWNER_1} [overlapping] something unclear.`);
    await admin.meeting(
      'What is your name? My name is Nayna Joshi. My number is 98980 11223. We make khakhra and thepla. We are in Bhavnagar.',
    );
    const { rows } = await publishing();
    const prime = rows.find((r) => r.businessName === 'Prime Engineering')!;
    expect(prime.flagCount).toBeGreaterThan(0);
    const nayna = rows.find((r) => r.ownerName === 'Nayna Joshi')!;
    expect(nayna.nameUnconfirmed).toBe(true);
    expect(nayna.stage).toBe('review');
    expect(typeof nayna.meetingTitle).toBe('string');
    expect(Date.parse(nayna.meetingAt)).not.toBeNaN();

    // The Overview rows get the same facts, and the meeting of each website
    const summary = await admin.ok('GET', '/api/meeting-sessions/summary');
    const site = summary.websites.find(
      (w: { businessName: string }) => w.businessName === 'Prime Engineering',
    );
    expect(site).toMatchObject({
      sessionId: prime.sessionId,
      ownerName: 'Rahul Patel',
      mobile: '+91 98765 43210',
      area: 'Rajkot',
      meetingTitle: prime.meetingTitle,
      meetingAt: prime.meetingAt,
    });
    expect(site.flagCount).toBeGreaterThan(0);
    const name = summary.names.find((n: { ownerName: string }) => n.ownerName === 'Nayna Joshi');
    expect(name).toMatchObject({ nameUnconfirmed: true, mobile: '+91 98980 11223', area: 'Bhavnagar' });
  });

  it('shows operators their own websites only, in the rows and in the counts', async () => {
    await admin.meeting(OWNER_1);
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    await operator.meeting(OWNER_2);
    const own = await publishing(operator);
    expect(named(own.rows)).toEqual(['ABC Industries']);
    expect(own.counts).toEqual({ review: 1, approved: 0, online: 0 });
    const all = await publishing();
    expect(named(all.rows)).toEqual(['ABC Industries', 'Prime Engineering']);
    expect(all.counts).toEqual({ review: 2, approved: 0, online: 0 });
    // Operators still cannot approve or publish from here.
    const site = all.rows.find((r) => r.businessName === 'ABC Industries')!;
    expect((await operator.fails('POST', `/api/websites/${site.id}/approve`, { version: 1 })).status).toBe(
      403,
    );
    expect((await operator.fails('POST', `/api/websites/${site.id}/publish`)).status).toBe(403);
  });
});
