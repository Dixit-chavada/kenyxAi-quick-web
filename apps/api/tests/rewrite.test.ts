import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { numberNow } from '../src/services/rewrite.ts';
import { purgeTranscripts } from '../src/services/sessions.ts';
import { Client, harness, OWNER_1, OWNER_2, transient, TWO_OWNERS } from './helpers.ts';
import type { Harness } from './helpers.ts';

/** What a person typed word for word: it has to give a website and demo software. */
const HARDWARE =
  'maru name dixit chhe, mara business nu name patel hardware chhe, tema ame hardware ne lagta badha tools rakhiye chhe pachhi nutt, bolt, temaj  kheti na ojar ne e badhu ame rakhiye chhe pachhi PVC ne lagtu pan rakhiye ane plumbing related saman pan rakhiye chhe';
const ASKS =
  ' ane mare aa badhu manage karva mate ek software ni pan jarur chhe je mane daily manage ment mate help kare jema billing, reports ne badhu manage ment thatu hovu joia';

describe('the number after the text was written anew', () => {
  const owner = { contactNumberOriginal: '98765 43210', contactNumberNormalized: '+919876543210' };
  const now = (text: string, said = 'My number is 98765 43210.') => numberNow(said, text, owner);

  it('is the one new number in its place', () => {
    expect(now('My number is 98250 12345.')).toBe('9825012345');
  });
  it('stays while it is still there, or when nothing or too much took its place', () => {
    expect(now('My own number is 98765 43210, not 98250 12345.')).toBeUndefined();
    expect(now('I have no number.')).toBeUndefined();
    expect(now('My number is 98250 12345 or 98250 54321.')).toBeUndefined();
    expect(now('My number is 98250 12345.', 'No number was said.')).toBeUndefined();
  });
  it('is never completed', () => {
    expect(() => now('My number is 98250 1234.')).toThrow(/10 digits/);
  });
});

describe('correcting the recognised text on the results screen', () => {
  let h: Harness;
  let c: Client;
  beforeEach(async () => {
    h = await harness();
    c = await Client.signUp(h, 'Edit');
  });
  afterEach(() => h.close());

  const results = async (id: string) => (await c.ok('GET', `/api/meeting-sessions/${id}/results`)).cards;
  const business = (id: string) => c.ok('GET', `/api/businesses/${id}`);
  const send = async (id: string, edit: object) =>
    c.ok('POST', `/api/businesses/${id}/rewrite`, {
      dataVersion: (await business(id)).dataVersion,
      ...edit,
    });
  const refused = async (id: string, edit: object, by = c) =>
    by.fails('POST', `/api/businesses/${id}/rewrite`, {
      dataVersion: (await business(id)).dataVersion,
      ...edit,
    });
  const siteJobs = () =>
    h.ctx.db.system.select().from(t.processingJobs).where(eq(t.processingJobs.kind, 'WEBSITE'));

  it('reads the details from the corrected text and makes a new version of the same website', async () => {
    const { id, results: first } = await c.meeting(OWNER_1);
    const [card] = first.cards;
    const text = OWNER_1.replace('Prime Engineering', 'Prima Engineering')
      .replace('Rahul Patel', 'Rahul Pathak')
      .replace('gears and shafts', 'gears and rollers')
      .replace('98765 43210', '98250 12345');
    await send(card.businessId, { text });
    const [during] = await results(id);
    expect(during).toMatchObject({ generating: true, website: { id: card.website.id, version: 1 } });
    await h.worker().drain();

    const cards = await results(id);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      businessId: card.businessId,
      businessName: 'Prima Engineering',
      ownerName: 'Rahul Pathak',
      contactNumber: '+919825012345',
      website: { id: card.website.id, version: 2 },
    });
    const b = await business(card.businessId);
    expect(b.data.products_services).toEqual(['gears', 'rollers']);
    expect(b.sourceText).toContain('gears and rollers');
    // What was submitted is as it was; the meeting shows the correction.
    const [tr] = await h.ctx.db.system
      .select()
      .from(t.transcripts)
      .where(eq(t.transcripts.meetingSessionId, id));
    expect(tr!.reviewedText).toContain('Prime Engineering');
    expect(tr!.reviewedText).not.toContain('Prima');
    expect((await c.ok('GET', `/api/meeting-sessions/${id}`)).transcript.reviewedText).toContain('Prima');
    // Which fields, never what was written
    const audits = await h.ctx.db.system.select().from(t.auditLogs);
    const entry = audits.filter((a) => a.action === 'business.text_edited');
    expect(entry).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toMatch(/Prima|Pathak|98250/);
  });

  it('lets what was typed beside the text win, now and at the next edit', async () => {
    const { id, results: first } = await c.meeting(OWNER_1);
    const { businessId } = first.cards[0];
    await send(businessId, {
      text: OWNER_1.replace('gears and shafts', 'gears and rollers'),
      name: 'Patel Hardware',
      products: ['Door locks', ' Hinges ', ''],
      contactNumber: '98250 12345',
    });
    await h.worker().drain();
    const b = await business(businessId);
    expect(b).toMatchObject({ name: 'Patel Hardware', contactNormalized: '+919825012345' });
    expect(b.data.products_services).toEqual(['Door locks', 'Hinges']);
    // Another place of the text: only what is new there is added to the list that was typed.
    await send(businessId, { text: `${b.sourceText} We make hooks.`.replace('gears and rollers', 'hooks') });
    await h.worker().drain();
    const after = await business(businessId);
    expect(after).toMatchObject({ name: 'Patel Hardware', contactNormalized: '+919825012345' });
    expect(after.data.products_services).toEqual(['Door locks', 'Hinges', 'hooks']);
    expect((await results(id))[0].website.version).toBe(3);
  });

  it('changes only this owner, and keeps the next one apart', async () => {
    const { id, results: first } = await c.meeting(TWO_OWNERS);
    const [one, two] = first.cards;
    const before = await business(two.businessId);
    expect((await business(one.businessId)).sourceText).not.toContain('Amit Shah');
    await send(one.businessId, {
      text: `${OWNER_1} We have worked here for a very long time.\nNext Business Owner.\nMore words.`.replace(
        'Prime Engineering',
        'Prima Engineering',
      ),
    });
    await h.worker().drain();
    const cards = await results(id);
    expect(cards.map((x: { businessName: string }) => x.businessName)).toEqual([
      'Prima Engineering',
      'ABC Industries',
    ]);
    expect(cards.map((x: { website: { version: number } }) => x.website.version)).toEqual([2, 1]);
    const after = await business(two.businessId);
    expect(after).toEqual(before);
    expect(after.sourceText).toBe(OWNER_2);
    // Still two parts in the meeting
    const { transcript } = await c.ok('GET', `/api/meeting-sessions/${id}`);
    expect(transcript.sections).toHaveLength(2);
    const [, part] = transcript.sections;
    expect(transcript.reviewedText.slice(part.start, part.end)).toContain('Amit Shah');
    expect(transcript.reviewedText.slice(0, part.start)).not.toContain('Amit Shah');
  });

  it('keeps the website, the published one, sent links and the edit when the new version fails', async () => {
    const { id, results: first } = await c.meeting(OWNER_1);
    const [card] = first.cards;
    const { url } = await c.ok('POST', `/api/websites/${card.website.id}/share`, {});
    const link = new URL(url).pathname;
    const sent = (await c.raw('GET', link)).body;
    h.text.intercept = (task) => {
      if (task === 'website_draft' || task === 'website_plan') throw transient();
      return undefined;
    };
    await send(card.businessId, { text: OWNER_1.replace('Prime', 'Prima') });
    await h.worker().drain();
    const [failed] = await results(id);
    expect(failed).toMatchObject({ updateFailed: true, website: { id: card.website.id, version: 1 } });
    expect(failed.generating).toBeUndefined();
    expect((await business(card.businessId)).sourceText).toContain('Prima Engineering');

    h.text.intercept = () => undefined;
    await c.ok('POST', `/api/businesses/${card.businessId}/website/generate`, {});
    await h.worker().drain();
    const [done] = await results(id);
    expect(done).toMatchObject({ businessName: 'Prima Engineering', website: { version: 2 } });
    expect(done.updateFailed).toBeUndefined();
    // The link sent before still opens the version it was made for.
    const again = await c.raw('GET', link);
    expect([again.statusCode, again.body === sent]).toEqual([200, true]);
  });

  it('starts one job for a double click, and none when something is wrong', async () => {
    const { results: first } = await c.meeting(OWNER_1);
    const { businessId } = first.cards[0];
    const { dataVersion } = await business(businessId);
    const before = await business(businessId);
    for (const [edit, code] of [
      [{}, 'NOTHING_CHANGED'],
      [{ text: before.sourceText }, 'NOTHING_CHANGED'],
      [{ text: '  ' }, 'TEXT_REQUIRED'],
      [{ name: ' ' }, 'NAME_REQUIRED'],
      [{ name: 'Other', contactNumber: '98250 123' }, 'INVALID_PHONE'],
      [{ text: OWNER_1.replace('43210', '4321') }, 'INVALID_PHONE'],
      [{ name: 'Other', dataVersion: dataVersion + 1 }, 'BUSINESS_CHANGED'],
    ] as const) {
      expect((await refused(businessId, edit)).code, JSON.stringify(edit)).toBe(code);
    }
    expect(await business(businessId)).toEqual(before);
    expect(await siteJobs()).toHaveLength(0);

    const click = () =>
      c.raw('POST', `/api/businesses/${businessId}/rewrite`, { dataVersion, name: 'Prima Engineering' });
    const codes = (await Promise.all([click(), click()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([202, 409]);
    expect((await refused(businessId, { name: 'Third' })).code).toBe('ALREADY_GENERATING');
    expect((await business(businessId)).name).toBe('Prima Engineering');
    expect(await siteJobs()).toHaveLength(1);
  });

  it('is only for those who may see the meeting', async () => {
    const { results: first } = await c.meeting(OWNER_1);
    const { businessId } = first.cards[0];
    const other = await c.addUser('OPERATOR', 'other@example.com');
    const stranger = await Client.signUp(h, 'Stranger');
    for (const who of [other, stranger]) {
      expect((await refused(businessId, { name: 'Mine now' }, who)).status).toBe(404);
    }
    expect((await refused(businessId, { name: 'Mine now' }, new Client(h))).status).toBe(401);
    expect((await business(businessId)).name).toBe('Prime Engineering');
  });

  it('edits the details when the text was deleted', async () => {
    const { id, results: first } = await c.meeting(OWNER_1);
    const { businessId } = first.cards[0];
    const section = (await h.ctx.db.system.select().from(t.ownerSections))[0]!;
    await h.ctx.db.system.transaction((tx) => purgeTranscripts(tx as never, [section.transcriptId]));
    expect((await business(businessId)).sourceText).toBeNull();
    expect((await refused(businessId, { text: 'New words' })).code).toBe('TEXT_DELETED');
    await send(businessId, { name: 'Patel Hardware', products: ['Locks'] });
    await h.worker().drain();
    expect((await results(id))[0]).toMatchObject({
      businessName: 'Patel Hardware',
      website: { version: 2 },
    });
    expect((await business(businessId)).data.products_services).toEqual(['Locks']);
  });

  describe('demo software', () => {
    const DETAILS = ' My name is Dixit. My business is Patel Hardware. We make nuts and bolts.';
    const PLAIN = HARDWARE + '.' + DETAILS;
    const FULL = HARDWARE + ASKS + '.' + DETAILS;
    const demos = () => h.text.requests.filter((r) => r.task === 'demo_app').length;
    const typed = async (text: string) => {
      const { id } = await c.ok(
        'POST',
        '/api/meeting-sessions/typed',
        { text },
        { 'idempotency-key': randomUUID() },
      );
      await h.worker().drain();
      await c.submit(id);
      await h.worker().drain();
      return { id, card: (await results(id))[0] };
    };

    it('is made for the exact text, the first time and again after an edit', async () => {
      const { id, card } = await typed(FULL);
      expect(card).toMatchObject({ withSoftware: true, website: { version: 1, demo: true } });
      expect(card.demoMissing).toBeUndefined();
      const { sourceText } = await business(card.businessId);
      await send(card.businessId, { text: sourceText.replace('nuts', 'nuts, hinges') });
      expect((await results(id))[0]).toMatchObject({ generating: true, withSoftware: true });
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 2, demo: true });
      expect((await business(card.businessId)).software).toMatchObject({ need: 'both', source: 'ai' });
    });

    it('is made when the request was added in the edit, also after "website only" was chosen', async () => {
      const { id, card } = await typed(PLAIN);
      expect(card.website).toMatchObject({ version: 1, demo: false });
      expect([card.withSoftware, card.demoMissing]).toEqual([undefined, undefined]);
      await c.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'website' });
      const { sourceText } = await business(card.businessId);
      // Other words do not undo the choice.
      await send(card.businessId, { text: `${sourceText} We are in Rajkot.` });
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 2, demo: false });
      await send(card.businessId, { text: `${sourceText} ${ASKS}`.replace(DETAILS, '') + DETAILS });
      expect((await results(id))[0]).toMatchObject({ generating: true, withSoftware: true });
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 3, demo: true });
    });

    it('follows the choice in the dialog, and goes when its words are gone', async () => {
      const { id, card } = await typed(FULL);
      await send(card.businessId, { software: 'website' });
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 2, demo: false });
      await send(card.businessId, { software: 'both' });
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 3, demo: true });
      const other = await typed(FULL);
      await send(other.card.businessId, { text: PLAIN });
      await h.worker().drain();
      expect((await results(other.id))[0].website).toMatchObject({ version: 2, demo: false });
    });

    it('reaches a business that was stored without it, by regenerating or alone', async () => {
      const { id, card } = await typed(FULL);
      const forget = async () => {
        await c.ok('PATCH', `/api/businesses/${card.businessId}/software`, { need: 'website' });
        await h.ctx.db.system.update(t.businesses).set({ software: null });
      };
      await forget();
      const [old] = await results(id);
      expect(old).toMatchObject({ withSoftware: true, demoMissing: 'new', website: { demo: false } });
      await c.ok('POST', `/api/businesses/${card.businessId}/website/generate`, {});
      await h.worker().drain();
      expect((await results(id))[0].website.demo).toBe(true);
      await forget();
      const stranger = await Client.signUp(h, 'Stranger');
      const path = `/api/businesses/${card.businessId}/make-demo`;
      expect((await stranger.fails('POST', path, {})).status).toBe(404);
      const before = (await results(id))[0].website.version;
      await c.ok('POST', path, {});
      expect((await results(id))[0]).toMatchObject({ demoMaking: true });
      await h.worker().drain();
      const [done] = await results(id);
      expect(done.website).toMatchObject({ version: before + 1, demo: true });
      expect([done.demoMaking, done.demoMissing]).toEqual([undefined, undefined]);
    });

    it('says so when it failed, can be made alone, and the old one stays when a new one fails', async () => {
      const fail = (on: boolean) => {
        h.text.intercept = (task) => {
          if (on && task === 'demo_app') throw new Error('no demo today');
          return undefined;
        };
      };
      const lines: string[] = [];
      h.ctx.log = {
        ...h.ctx.log,
        info: (o: object) => void lines.push(JSON.stringify(o)),
      } as never;
      fail(true);
      const { id, card } = await typed(FULL);
      expect(card).toMatchObject({ demoMissing: 'failed', website: { version: 1, demo: false } });
      expect(lines.some((l) => l.includes('"demo":"failed"') && l.includes('reason'))).toBe(true);
      fail(false);
      await c.ok('POST', `/api/businesses/${card.businessId}/make-demo`, {});
      await h.worker().drain();
      expect((await results(id))[0].website).toMatchObject({ version: 2, demo: true });
      fail(true);
      const made = demos();
      await send(card.businessId, { name: 'Patel Hardware Mart' });
      await h.worker().drain();
      expect(demos()).toBeGreaterThan(made);
      const [kept] = await results(id);
      expect(kept.website).toMatchObject({ version: 3, demo: true });
      expect(kept.demoMissing).toBeUndefined();
      expect(lines.some((l) => l.includes('"demo":"kept"'))).toBe(true);
    });
  });
});
