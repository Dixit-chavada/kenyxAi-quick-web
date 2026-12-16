import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { Client, harness, OWNER_1, OWNER_2, type Harness } from './helpers.ts';

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'A');
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;
const path = (url: string) => new URL(url).pathname;
/** A visitor without a session: no cookie at all. */
const visit = (url: string) => h.app.inject({ method: 'GET', url });

describe('sending the website link', () => {
  it('gives an unpublished version a link that opens without sign-in, and reuses it', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const site = results.cards[0].website;
    const link = await admin.ok('POST', `/api/websites/${site.id}/share`);
    expect(link.kind).toBe('share');
    expect(link.url).toMatch(/^http:\/\/localhost:3000\/s\/[\w-]{43}$/);
    const days = (Date.parse(link.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    // Only a hash of the token is stored.
    const [row] = await db().select().from(t.websiteShares);
    const token = path(link.url).split('/')[2]!;
    expect(row!.tokenHash).not.toContain(token);
    expect(row!.version).toBe(1);

    const page = await visit(path(link.url));
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Prime Engineering');
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(page.headers['cache-control']).toBe('private, no-store');
    expect(page.body).toContain('noindex');
    expect(page.body).not.toMatch(/<script|\/api\/|rel="canonical"/);

    // Images come through the link, never through signed-in asset addresses.
    const image = /src="(\/s\/[^"]+)"/.exec(page.body)![1]!;
    expect(image.startsWith(`/s/${token}/images/`)).toBe(true);
    const img = await visit(image);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');

    // Pressing the button again sends the same link.
    const again = await admin.ok('POST', `/api/websites/${site.id}/share`);
    expect(again.url).toBe(link.url);
    expect(await db().select().from(t.websiteShares)).toHaveLength(1);
    expect((await visit(`/s/${token}/no-such-page`)).statusCode).toBe(404);

    const actions = (await admin.ok('GET', '/api/admin/audit')).map((a: { action: string }) => a.action);
    expect(actions.filter((a: string) => a === 'website.shared')).toHaveLength(2);
  });

  it('links to the pages of a multi-page website inside the link', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const id = results.cards[0].website.id;
    // The test writer makes one page; a second one is added to the stored version.
    const [v] = await db().select().from(t.websiteVersions).where(eq(t.websiteVersions.websiteId, id));
    const spec = v!.websiteSpecification;
    const about = { ...spec.pages[0]!, slug: 'about', nav_label: 'About us' };
    await db()
      .update(t.websiteVersions)
      .set({ websiteSpecification: { ...spec, pages: [...spec.pages, about] } })
      .where(eq(t.websiteVersions.id, v!.id));

    const link = await admin.ok('POST', `/api/websites/${id}/share`);
    const base = path(link.url);
    const home = (await visit(base)).body;
    expect(home).toContain(`href="${base}/about"`);
    expect(home).not.toContain('/api/websites/');
    const page = await visit(`${base}/about`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`href="${base}"`);
  });

  it('shows the exact version the link was made for', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { ownerId, website } = results.cards[0];
    const first = await admin.ok('POST', `/api/websites/${website.id}/share`);
    // A new version: the old link keeps showing version 1, a new link is made for version 2.
    await admin.ok('PATCH', `/api/business-owners/${ownerId}`, { contactPublic: true });
    expect((await admin.ok('GET', `/api/websites/${website.id}`)).version).toBe(2);
    expect((await visit(path(first.url))).body).not.toContain('tel:');
    const second = await admin.ok('POST', `/api/websites/${website.id}/share`);
    expect(second.url).not.toBe(first.url);
    expect((await visit(path(second.url))).body).toContain('tel:+919876543210');
  });

  it('sends the public address once published', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { website } = results.cards[0];
    await admin.ok('POST', `/api/websites/${website.id}/approve`, { version: 1 });
    await admin.ok('POST', `/api/websites/${website.id}/publish`);
    expect(await admin.ok('POST', `/api/websites/${website.id}/share`)).toEqual({
      url: `http://localhost:3000/sites/${website.slug}`,
      expiresAt: null,
      kind: 'published',
    });
    expect(await db().select().from(t.websiteShares)).toHaveLength(0);
  });

  it('stops working when expired or revoked, with a plain page and no detail', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { website } = results.cards[0];
    const first = await admin.ok('POST', `/api/websites/${website.id}/share`);
    await db()
      .update(t.websiteShares)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    const expired = await visit(path(first.url));
    expect(expired.statusCode).toBe(410);
    expect(expired.headers['content-type']).toContain('text/html');
    expect(expired.body).toContain('This link has expired. Ask for a new one.');
    expect(expired.body).not.toContain(website.id);
    expect(expired.body).not.toContain('Prime');

    // An expired link is not sent again; a new one is made.
    const second = await admin.ok('POST', `/api/websites/${website.id}/share`);
    expect(second.url).not.toBe(first.url);
    expect((await visit(path(second.url))).statusCode).toBe(200);

    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect((await operator.fails('DELETE', `/api/websites/${website.id}/share`)).status).toBe(403);
    await admin.ok('DELETE', `/api/websites/${website.id}/share`);
    const revoked = await visit(path(second.url));
    expect(revoked.statusCode).toBe(410);
    const image = await visit(`${path(second.url)}/images/hero_main/1.webp`);
    expect(image.statusCode).toBe(410);
    const actions = (await admin.ok('GET', '/api/admin/audit')).map((a: { action: string }) => a.action);
    expect(actions).toContain('website.share_revoked');

    for (const bad of ['/s/nope', `/s/${'a'.repeat(43)}`, `/s/${'a'.repeat(43)}/about`]) {
      const res = await visit(bad);
      expect.soft(res.statusCode, bad).toBe(404);
      expect.soft(res.body, bad).not.toContain('NOT_FOUND');
    }
  });

  it('keeps organizations apart and needs sign-in and the request header', async () => {
    const other = await Client.signUp(h, 'B');
    const mine = await admin.meeting(OWNER_1);
    const theirs = await other.meeting(OWNER_2);
    const myId = mine.results.cards[0].website.id;
    const theirId = theirs.results.cards[0].website.id;
    expect((await other.fails('POST', `/api/websites/${myId}/share`)).status).toBe(404);
    expect((await other.fails('DELETE', `/api/websites/${myId}/share`)).status).toBe(404);
    expect((await new Client(h).fails('POST', `/api/websites/${myId}/share`)).status).toBe(401);
    const noHeader = await h.app.inject({ method: 'POST', url: `/api/websites/${myId}/share` });
    expect(noHeader.statusCode).toBe(403);

    // A token shows its own website only.
    const mineLink = await admin.ok('POST', `/api/websites/${myId}/share`);
    const theirLink = await other.ok('POST', `/api/websites/${theirId}/share`);
    const a = (await visit(path(mineLink.url))).body;
    const b = (await visit(path(theirLink.url))).body;
    expect(a).toContain('Prime Engineering');
    expect(a).not.toContain('ABC Industries');
    expect(b).toContain('ABC Industries');
    expect(b).not.toContain('Prime Engineering');

    // An operator may send the websites of meetings they can see.
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect((await operator.fails('POST', `/api/websites/${myId}/share`)).status).toBe(404);
    const own = await operator.meeting(OWNER_1);
    const link = await operator.ok('POST', `/api/websites/${own.results.cards[0].website.id}/share`);
    expect(link.kind).toBe('share');
  });

  it('gives the owner number only when nobody is asked to check it', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { businessId, website } = results.cards[0];
    const site = await admin.ok('GET', `/api/websites/${website.id}`);
    expect(site.ownerPhone).toBe('+919876543210');

    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'CHECK_CONTACT', field: 'contact_number', message: 'Please confirm.' }] })
      .where(eq(t.businesses.id, businessId));
    expect((await admin.ok('GET', `/api/websites/${website.id}`)).ownerPhone).toBeNull();
    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'CHECK_HEARD_NUMBER', field: 'contact_number', message: 'Check.' }] })
      .where(eq(t.businesses.id, businessId));
    expect((await admin.ok('GET', `/api/websites/${website.id}`)).ownerPhone).toBeNull();

    const other = await admin.meeting(OWNER_2);
    const noNumber = await admin.ok('GET', `/api/websites/${other.results.cards[0].website.id}`);
    expect(noNumber.ownerPhone).toBeNull();
  });

  it('uses a number saved through the existing owner edit, which clears the check, with no new version', async () => {
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    const { results } = await operator.meeting(OWNER_2);
    const { businessId, ownerId, website } = results.cards[0];
    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'CHECK_HEARD_NUMBER', field: 'contact_number', message: 'Check.' }] })
      .where(eq(t.businesses.id, businessId));
    expect((await operator.ok('GET', `/api/websites/${website.id}`)).ownerPhone).toBeNull();
    // What the Send on WhatsApp form does with the number typed in
    await operator.ok('PATCH', `/api/business-owners/${ownerId}`, { contactNumber: '+919825012345' });
    const site = await operator.ok('GET', `/api/websites/${website.id}`);
    expect(site.ownerPhone).toBe('+919825012345');
    // The number is not shown on the website unless someone decides so, so no version is made.
    expect(site.version).toBe(1);
    expect((await operator.ok('GET', `/api/businesses/${businessId}`)).flags).toEqual([]);
  });
});
