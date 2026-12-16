import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { ProviderError, providerHttpError } from '../src/errors.ts';
import { Client, harness, OWNER_1, TWO_OWNERS, type Harness } from './helpers.ts';

// The meetings list names the businesses heard and says in plain words why a meeting failed.

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'List');
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;
const list = (search = '') =>
  admin.ok('GET', `/api/meeting-sessions${search ? `?search=${encodeURIComponent(search)}` : ''}`);
const row = async (id: string) => (await list()).find((m: { id: string }) => m.id === id);

/** What Anthropic answers when the account has no credit, with a request id that must never be shown. */
const NO_CREDIT = providerHttpError(
  'Claude',
  400,
  '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."},"request_id":"req_011CXsecret"}',
);

describe('businesses in the meetings list', () => {
  it('names each business with its place, stores the place, and keeps the title', async () => {
    const { id } = await admin.meeting(TWO_OWNERS);
    const m = await row(id);
    expect(m.businesses).toEqual([
      {
        name: 'Prime Engineering',
        area: 'Rajkot',
        provisional: false,
        owner: 'Rahul Patel',
        mobile: '+91 98765 43210',
        mobileUnsure: false,
      },
      {
        name: 'ABC Industries',
        area: 'Surat',
        provisional: false,
        owner: 'Amit Shah',
        mobile: null,
        mobileUnsure: false,
      },
    ]);
    expect(m.failure).toBeNull();
    // The title is never rewritten; the list decides what to show.
    const stored = await db().select().from(t.meetingSessions).where(eq(t.meetingSessions.id, id));
    expect(m.title).toBe(stored[0]!.title);
    const areas = await db().select({ area: t.businesses.area }).from(t.businesses);
    expect(areas.map((a) => a.area).sort()).toEqual(['Rajkot', 'Surat']);
    // The meeting page has them too.
    const detail = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(detail.businesses).toEqual(m.businesses);
  });

  it('reads the place of a business made before the place was stored', async () => {
    const { id } = await admin.meeting(OWNER_1);
    await db().update(t.businesses).set({ area: null });
    expect((await row(id)).businesses).toMatchObject([
      { name: 'Prime Engineering', area: 'Rajkot', provisional: false },
    ]);
  });

  it('stores the place again when a person corrects the locations', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const businessId = results.cards[0].businessId;
    const b = await admin.ok('GET', `/api/businesses/${businessId}`);
    await admin.ok('PATCH', `/api/businesses/${businessId}`, {
      dataVersion: b.dataVersion,
      data: { ...b.data, locations: ['Plot 12, Metoda GIDC, Rajkot, Gujarat'] },
    });
    const [stored] = await db().select().from(t.businesses).where(eq(t.businesses.id, businessId));
    expect(stored!.area).toBe('Metoda GIDC, Rajkot');
  });

  it('finds meetings by business name and place as well as by title', async () => {
    const { id } = await admin.meeting(TWO_OWNERS);
    expect((await list('abc indus')).map((m: { id: string }) => m.id)).toEqual([id]);
    expect((await list('surat')).map((m: { id: string }) => m.id)).toEqual([id]);
    expect(await list('Ahmedabad')).toEqual([]);
  });

  it('marks a name nobody has confirmed', async () => {
    const { id } = await admin.meeting(OWNER_1);
    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'NAME_NOT_CONFIRMED', field: 'business_name', message: 'Confirm it.' }] });
    expect((await row(id)).businesses[0]).toMatchObject({ name: 'Prime Engineering', provisional: true });
  });

  it('keeps a renamed title', async () => {
    const { id } = await admin.meeting(OWNER_1);
    await admin.ok('PATCH', `/api/meeting-sessions/${id}`, { title: 'Visit to Rahul' });
    const m = await row(id);
    expect(m.title).toBe('Visit to Rahul');
    expect(m.businesses[0].name).toBe('Prime Engineering');
  });
});

describe('owners, businesses and numbers in the meetings list', () => {
  const owners = async (id: string) =>
    (await row(id)).businesses.map((b: Record<string, unknown>) => [
      b.name,
      b.owner,
      b.mobile,
      b.mobileUnsure,
    ]);

  it('lists every owner in the order they spoke, with business, name and number', async () => {
    const three = `${TWO_OWNERS}\nNext Business Owner.\nWhat is your name? My name is Mehul Desai. My number is 99099 88776. My business is Desai Tiles. We make floor tiles. We are in Morbi.`;
    const { id } = await admin.meeting(three);
    expect((await row(id)).ownerCount).toBe(3);
    expect(await owners(id)).toEqual([
      ['Prime Engineering', 'Rahul Patel', '+91 98765 43210', false],
      ['ABC Industries', 'Amit Shah', null, false],
      ['Desai Tiles', 'Mehul Desai', '+91 99099 88776', false],
    ]);
  });

  it('shows an incomplete number as it was heard, marked to check', async () => {
    const { id } = await admin.meeting(OWNER_1.replace('98765 43210', '98765 432'));
    expect(await owners(id)).toEqual([['Prime Engineering', 'Rahul Patel', '98765 432', true]]);
  });

  it('marks a number recognition may have misheard, and shows a corrected owner and number', async () => {
    const { id } = await admin.meeting(OWNER_1);
    const [b] = await db().select().from(t.businesses);
    await db()
      .update(t.businesses)
      .set({
        flags: [
          ...b!.flags,
          { code: 'CHECK_HEARD_NUMBER', field: 'contact_number', message: 'Check the number.' },
        ],
      });
    expect((await owners(id))[0]).toEqual(['Prime Engineering', 'Rahul Patel', '+91 98765 43210', true]);
    // A number flag about other numbers says nothing about the mobile number.
    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'CHECK_HEARD_NUMBER', message: 'Check the numbers.' }] });
    expect((await owners(id))[0]![3]).toBe(false);
    // What a reviewer corrects is what the list shows.
    await db()
      .update(t.businessOwners)
      .set({ fullName: 'Rahul K. Patel', contactNumberNormalized: '+919825012345' });
    expect((await owners(id))[0]).toEqual(['Prime Engineering', 'Rahul K. Patel', '+91 98250 12345', false]);
  });

  it('reads rows made by earlier versions: no area, no name but a suggestion, no name at all', async () => {
    const { id } = await admin.meeting(TWO_OWNERS);
    const [prime, abc] = await db().select().from(t.businesses).orderBy(t.businesses.createdAt);
    // Before names were written back: the name only among the suggestions.
    await db()
      .update(t.businesses)
      .set({
        name: null,
        area: null,
        flags: [],
        nameSuggestions: [{ name: 'Patel Gears', reason: 'From the trade' }] as never,
      })
      .where(eq(t.businesses.id, prime!.id));
    // No name at all and no number: the owner is still listed.
    await db().update(t.businesses).set({ name: '  ', area: null }).where(eq(t.businesses.id, abc!.id));
    const m = await row(id);
    expect(m.businesses).toEqual([
      expect.objectContaining({
        name: 'Patel Gears',
        area: 'Rajkot',
        provisional: true,
        owner: 'Rahul Patel',
      }),
      expect.objectContaining({ name: null, area: 'Surat', owner: 'Amit Shah', mobile: null }),
    ]);
    expect(m.ownerCount).toBe(2);
  });

  it('shows the owners of a typed meeting', async () => {
    const res = await admin.raw(
      'POST',
      '/api/meeting-sessions/typed',
      { text: OWNER_1 },
      { 'idempotency-key': 'typed-owner-list-0001' },
    );
    const { id } = res.json();
    await h.worker().drain();
    await admin.submit(id);
    await h.worker().drain();
    const m = await row(id);
    expect(m.title).toMatch(/^Typed /);
    expect(await owners(id)).toEqual([['Prime Engineering', 'Rahul Patel', '+91 98765 43210', false]]);
  });

  it('after a revised transcript, shows only the owners of the new version', async () => {
    h.text.intercept = (task, user) => {
      if (task === 'owner_extraction' && user.includes('ABC Industries')) {
        throw new ProviderError('permanent', 'Refused.', 'x');
      }
    };
    const id = await admin.record(TWO_OWNERS);
    await admin.submit(id);
    await h.worker().drain();
    expect(await owners(id)).toEqual([['Prime Engineering', 'Rahul Patel', '+91 98765 43210', false]]);
    h.text.intercept = () => undefined;
    await admin.ok('POST', `/api/meeting-sessions/${id}/revise`);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    // Same length, so the owner sections keep their places.
    const text = s.transcript.reviewedText.replace('Prime Engineering', 'Shree Engineering');
    const res = await admin.raw(
      'POST',
      `/api/meeting-sessions/${id}/submit`,
      {
        revision: s.transcript.revision,
        text,
        sections: s.transcript.sections.map((x: object) => ({ ...x, confirmed: true })),
        reviewConfirmed: true,
      },
      { 'idempotency-key': `revised-${id}` },
    );
    expect(res.statusCode).toBeLessThan(300);
    await h.worker().drain();
    expect(await owners(id)).toEqual([
      ['Shree Engineering', 'Rahul Patel', '+91 98765 43210', false],
      ['ABC Industries', 'Amit Shah', null, false],
    ]);
    const archived = await db().select().from(t.businesses).where(eq(t.businesses.status, 'ARCHIVED'));
    expect(archived.map((b) => b.name)).toEqual(['Prime Engineering']);
    expect((await row(id)).ownerCount).toBe(2);
  });

  it('finds meetings by owner name, business name and mobile number digits', async () => {
    const { id } = await admin.meeting(TWO_OWNERS);
    const other = (await admin.meeting(OWNER_1.replace('98765 43210', '99099 88776'))).id;
    const ids = async (q: string) => (await list(q)).map((m: { id: string }) => m.id).sort();
    expect(await ids('amit sh')).toEqual([id]);
    expect(await ids('ABC Indus')).toEqual([id]);
    expect(await ids('98765')).toEqual([id]);
    expect(await ids('+91 98765-43210')).toEqual([id]);
    expect(await ids('99099 887')).toEqual([other]);
    expect(await ids('rahul')).toEqual([id, other].sort());
    // Too few digits to mean a number; an archived owner is not found.
    expect(await ids('91')).toEqual([]);
    await db()
      .update(t.businesses)
      .set({ status: 'ARCHIVED' })
      .where(eq(t.businesses.meetingSessionId, other));
    expect(await ids('99099')).toEqual([]);
  });

  it('shows owners and numbers only to people who can see the meeting', async () => {
    const { id } = await admin.meeting(OWNER_1);
    const operator = await admin.addUser('OPERATOR', 'op-list@example.com');
    const theirs = await operator.ok('GET', '/api/meeting-sessions');
    expect(theirs.map((m: { id: string }) => m.id)).not.toContain(id);
    expect(await operator.ok('GET', '/api/meeting-sessions?search=98765')).toEqual([]);
    expect(await operator.ok('GET', '/api/meeting-sessions?search=Rahul')).toEqual([]);
    // Their own meeting shows its owner and number to them.
    operator.h.stt.text = OWNER_1;
    const { id: own } = await operator.ok('POST', '/api/meeting-sessions', {});
    await operator.recordInto(own);
    await operator.submit(own);
    await h.worker().drain();
    const mine = await operator.ok('GET', '/api/meeting-sessions');
    expect(mine.map((m: { id: string }) => m.id)).toEqual([own]);
    expect(mine[0].businesses[0]).toMatchObject({ owner: 'Rahul Patel', mobile: '+91 98765 43210' });
    // Reviewers see the whole organization.
    const reviewer = await admin.addUser('REVIEWER', 'rev-list@example.com');
    expect((await reviewer.ok('GET', '/api/meeting-sessions?search=98765')).length).toBe(2);
  });
});

describe('listening to a meeting from the list', () => {
  it('lists the stored recording of a recorded meeting, also when transcription failed', async () => {
    const { id } = await admin.meeting(OWNER_1);
    const [rec] = await db().select().from(t.recordings);
    const m = await row(id);
    expect(m.audio).toEqual([{ id: rec!.id, durationSeconds: rec!.durationSeconds }]);
    // The same player endpoint the meeting page uses.
    const res = await admin.raw('GET', `/api/recordings/${m.audio[0].id}/audio`);
    expect(res.statusCode).toBe(200);

    h.stt.transcribe = async () => {
      throw new ProviderError('permanent', 'Refused.', 'x');
    };
    const failed = await admin.record(OWNER_1);
    const f = await row(failed);
    expect(f.status).toBe('TRANSCRIPTION_FAILED');
    expect(f.audio).toHaveLength(1);
  });

  it('has nothing to play for a typed meeting or once retention removed the audio', async () => {
    const typed = await admin.raw(
      'POST',
      '/api/meeting-sessions/typed',
      { text: OWNER_1 },
      { 'idempotency-key': 'typed-audio-list-0001' },
    );
    expect((await row(typed.json().id)).audio).toEqual([]);

    const { id } = await admin.meeting(OWNER_1);
    expect((await row(id)).audio).toHaveLength(1);
    await db()
      .update(t.recordings)
      .set({ retentionExpiresAt: new Date(0) });
    await h.worker().sweep();
    expect((await row(id)).audio).toEqual([]);
  });

  it('finds the audio of meetings made before the list could play it, in every state', async () => {
    // Finished, processing failed, waiting for review: all recorded the usual way.
    const { id: done } = await admin.meeting(OWNER_1);
    h.text.intercept = (task) => {
      if (task === 'owner_extraction') throw new ProviderError('permanent', 'Refused.', 'x');
    };
    const failed = await admin.record(OWNER_1);
    await admin.submit(failed);
    await h.worker().drain();
    h.text.intercept = () => undefined;
    const review = await admin.record(OWNER_1);
    const cancelled = await admin.record(OWNER_1);
    expect((await admin.raw('POST', `/api/meeting-sessions/${cancelled}/cancel`)).statusCode).toBe(200);
    // Rows of an earlier version: no retention date stored.
    await db().update(t.recordings).set({ retentionExpiresAt: null });
    const statuses = new Map<string, string>();
    for (const id of [done, failed, review]) {
      const m = await row(id);
      statuses.set(id, m.status);
      expect(m.audio, m.status).toHaveLength(1);
    }
    expect([...statuses.values()]).toEqual(
      expect.arrayContaining(['COMPLETED', 'PROCESSING_FAILED', 'REVIEW_READY']),
    );
    // Cancelling deletes the audio by design, so a cancelled meeting has nothing to play.
    expect(await row(cancelled)).toMatchObject({ status: 'CANCELLED', audio: [] });
  });

  it('plays every recording of a meeting with several, and none whose upload never finished', async () => {
    const { id } = await admin.meeting(OWNER_1);
    const [first] = await db().select().from(t.recordings);
    // A second, older-style attempt in the same meeting, and one that never finished uploading.
    const [second] = await db()
      .insert(t.recordings)
      .values({
        tenantId: first!.tenantId,
        meetingSessionId: id,
        storageKey: first!.storageKey,
        mimeType: first!.mimeType,
        durationSeconds: 42,
        uploadStatus: 'TRANSCRIBED',
        createdAt: new Date(first!.createdAt.getTime() + 60_000),
      })
      .returning();
    await db()
      .insert(t.recordings)
      .values({
        tenantId: first!.tenantId,
        meetingSessionId: id,
        mimeType: first!.mimeType,
        uploadStatus: 'FAILED',
        createdAt: new Date(first!.createdAt.getTime() + 120_000),
      });
    expect((await row(id)).audio.map((a: { id: string }) => a.id)).toEqual([first!.id, second!.id]);
    // Past its retention date, before the sweep: nothing to play any more.
    await db()
      .update(t.recordings)
      .set({ retentionExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(t.recordings.id, second!.id));
    expect((await row(id)).audio.map((a: { id: string }) => a.id)).toEqual([first!.id]);
  });

  it('offers the recording only to people who can see the meeting', async () => {
    const { id } = await admin.meeting(OWNER_1);
    const recordingId = (await row(id)).audio[0].id;
    const operator = await admin.addUser('OPERATOR', 'op-audio@example.com');
    const theirs = await operator.ok('GET', '/api/meeting-sessions');
    expect(JSON.stringify(theirs)).not.toContain(recordingId);
    expect((await operator.raw('GET', `/api/recordings/${recordingId}/audio`)).statusCode).toBe(404);
  });
});

describe('what the admin tabs count', () => {
  it('counts meetings per state and lists names and websites waiting, for whoever may see them', async () => {
    const { id: done } = await admin.meeting(TWO_OWNERS);
    const review = await admin.record(OWNER_1);
    const summary = await admin.ok('GET', '/api/meeting-sessions/summary');
    expect(summary.counts).toEqual({ COMPLETED: 1, REVIEW_READY: 1 });
    expect(review).toBeTruthy();
    // Every finished website waits for a decision; none has an unconfirmed name yet.
    expect(summary.websites.map((w: { businessName: string }) => w.businessName).sort()).toEqual([
      'ABC Industries',
      'Prime Engineering',
    ]);
    expect(summary.websites[0]).toMatchObject({ status: 'AWAITING_REVIEW' });
    expect(summary.names).toEqual([]);
    const [prime] = await db().select().from(t.businesses).where(eq(t.businesses.name, 'Prime Engineering'));
    await db()
      .update(t.businesses)
      .set({ flags: [{ code: 'NAME_NOT_CONFIRMED', field: 'business_name', message: 'Confirm it.' }] })
      .where(eq(t.businesses.id, prime!.id));
    // The rows also carry what the Overview shows beside the name (mobile, place, meeting).
    expect((await admin.ok('GET', '/api/meeting-sessions/summary')).names).toEqual([
      expect.objectContaining({
        businessId: prime!.id,
        sessionId: done,
        businessName: 'Prime Engineering',
        ownerName: 'Rahul Patel',
        nameUnconfirmed: true,
      }),
    ]);
    // Archived businesses are not waiting for anyone.
    await db().update(t.businesses).set({ status: 'ARCHIVED' });
    const after = await admin.ok('GET', '/api/meeting-sessions/summary');
    expect([after.names, after.websites]).toEqual([[], []]);

    // An operator counts only their own meetings.
    const operator = await admin.addUser('OPERATOR', 'op-summary@example.com');
    expect(await operator.ok('GET', '/api/meeting-sessions/summary')).toEqual({
      counts: {},
      names: [],
      websites: [],
    });
  });
});

describe('why a meeting failed', () => {
  it('says that the AI service has no credit left, without the provider’s words or ids', async () => {
    h.text.intercept = (task) => {
      if (task === 'owner_extraction') throw NO_CREDIT;
    };
    const id = await admin.record(OWNER_1);
    await admin.submit(id);
    await h.worker().drain();
    const m = await row(id);
    expect(m.status).toBe('PROCESSING_FAILED');
    expect(m.failure).toEqual({
      reason: 'The AI service (Claude) has no credit left.',
      action: 'Add credit to the Anthropic account, then try again.',
    });
    const detail = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(detail.failure).toEqual(m.failure);
    // Not retried: more attempts cannot help until someone adds credit.
    expect(h.text.requests.filter((r) => r.task === 'owner_extraction')).toHaveLength(1);
    const everything = JSON.stringify([
      await list(),
      detail,
      await admin.ok('GET', `/api/processing-jobs/${detail.latestJobId}`),
    ]);
    expect(everything).not.toMatch(/credit balance|req_011|invalid_request_error|Plans & Billing/);
  });

  it('explains a failure stored before the cause was recorded', async () => {
    h.text.intercept = (task) => {
      if (task === 'owner_extraction') throw NO_CREDIT;
    };
    const id = await admin.record(OWNER_1);
    await admin.submit(id);
    await h.worker().drain();
    // What earlier versions stored for the same failure: only a generic message.
    await db()
      .update(t.processingJobItems)
      .set({ errorCode: 'PROVIDER_PERMANENT', safeErrorMessage: 'Claude could not process this request.' });
    expect((await row(id)).failure).toEqual({
      reason: 'The AI service (Claude) refused the request.',
      action:
        'Check the Anthropic account (credit and limits), then try again. The server log has the exact cause.',
    });
  });

  it('says which owners failed when the others are ready', async () => {
    h.text.intercept = (task, user) => {
      if (task === 'owner_extraction' && user.includes('ABC Industries')) throw NO_CREDIT;
    };
    const id = await admin.record(TWO_OWNERS);
    await admin.submit(id);
    await h.worker().drain();
    const m = await row(id);
    expect(m.status).toBe('PARTIALLY_COMPLETED');
    expect(m.failure.reason).toBe(
      '1 of 2 owners could not be completed. The AI service (Claude) has no credit left.',
    );
  });

  it('explains a failed transcription from its technical error, never showing it', async () => {
    h.stt.transcribe = async () => {
      throw new ProviderError(
        'config',
        'OpenAI rejected the configured credentials. Ask an administrator to check the API key.',
        'OpenAI HTTP 401: {"error":{"message":"Incorrect API key provided: sk-proj-abcdef123456"}}',
      );
    };
    const id = await admin.record(OWNER_1);
    const m = await row(id);
    expect(m.status).toBe('TRANSCRIPTION_FAILED');
    expect(m.failure).toEqual({
      reason: 'The transcription service (OpenAI) did not accept the API key.',
      action: 'Ask an administrator to check the API key in the server settings, then try again.',
    });
    expect(JSON.stringify(await list())).not.toMatch(/sk-proj|Incorrect API key/);
  });

  it('shows the reason only to people who can see the meeting', async () => {
    h.text.intercept = (task) => {
      if (task === 'owner_extraction') throw NO_CREDIT;
    };
    const id = await admin.record(OWNER_1);
    await admin.submit(id);
    await h.worker().drain();
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect(
      (await operator.ok('GET', '/api/meeting-sessions')).map((m: { id: string }) => m.id),
    ).not.toContain(id);
    expect((await operator.fails('GET', `/api/meeting-sessions/${id}`)).status).toBe(404);
  });
});
