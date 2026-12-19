import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { providerHttpError } from '../src/errors.ts';
import { writeNumbers } from '../src/providers/numbers.ts';
import {
  Client,
  fakeDraft,
  fakeExtraction,
  GUJARATI_OWNER,
  harness,
  OWNER_1,
  OWNER_2,
  transient,
  TWO_OWNERS,
  wavClip,
  webmAudio,
  type Harness,
} from './helpers.ts';

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'A');
});
afterEach(() => h.close());

const db = () => h.ctx.db.system;

describe('recording and transcript', () => {
  it('saves real audio, transcribes it after Stop and lets the operator edit', async () => {
    const id = await admin.record(TWO_OWNERS);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.status).toBe('REVIEW_READY');
    expect(s.transcript.originalText).toBe(TWO_OWNERS);
    expect(s.transcript.sections).toHaveLength(2);
    expect(s.recordings[0].durationSeconds).toBeGreaterThan(7.5);
    const audio = await admin.raw('GET', `/api/recordings/${s.recordings[0].id}/audio`);
    expect(audio.rawPayload.equals(webmAudio())).toBe(true);

    const text = TWO_OWNERS.replace('ABC Industries', 'ABC Valves');
    const saved = await admin.ok('PATCH', `/api/meeting-sessions/${id}/transcript`, {
      revision: s.transcript.revision,
      text,
      sections: [],
    });
    expect(saved.revision).toBe(s.transcript.revision + 1);
    const after = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(after.transcript.reviewedText).toBe(text);
    expect(after.transcript.originalText).toBe(TWO_OWNERS);
    const stale = { revision: s.transcript.revision, text: 'lost update', sections: [] };
    expect(await admin.fails('PATCH', `/api/meeting-sessions/${id}/transcript`, stale)).toEqual({
      status: 409,
      code: 'TRANSCRIPT_CHANGED',
    });
  });

  it('requires consent, allows one active recording and reports missing chunks', async () => {
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const base = `/api/meeting-sessions/${id}`;
    const start = { mimeType: 'audio/webm', consentConfirmed: false };
    expect((await admin.fails('POST', `${base}/start`, start)).code).toBe('CONSENT_REQUIRED');
    const { recordingId } = await admin.ok('POST', `${base}/start`, { ...start, consentConfirmed: true });
    expect((await admin.fails('POST', `${base}/start`, { ...start, consentConfirmed: true })).code).toBe(
      'INVALID_STATE',
    );
    const part = (n: number) => `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=${n}`;
    await admin.ok('POST', part(0), webmAudio());
    await admin.ok('POST', part(0), webmAudio()); // a resend is harmless
    await admin.ok('POST', `${base}/stop`);
    const incomplete = await admin.raw('POST', `${base}/recordings/complete`, {
      recordingId,
      expectedParts: 2,
    });
    expect(incomplete.json().error).toMatchObject({ code: 'CHUNKS_MISSING', details: { missing: [1] } });
    await admin.ok('POST', `${base}/recordings/complete`, {
      recordingId,
      expectedParts: 2,
      acceptMissing: true,
    });
    const s = await admin.ok('GET', base);
    expect(s.recordings[0].sizeBytes).toBe(webmAudio().length);
    expect(s.errorMessage).toMatch(/parts were lost/);
  });

  it('rejects an upload that is not audio', async () => {
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const base = `/api/meeting-sessions/${id}`;
    const { recordingId } = await admin.ok('POST', `${base}/start`, {
      mimeType: 'audio/webm',
      consentConfirmed: true,
    });
    await admin.ok(
      'POST',
      `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=0`,
      Buffer.from('not audio at all'),
    );
    await admin.ok('POST', `${base}/stop`);
    expect((await admin.fails('POST', `${base}/recordings/complete`, { recordingId })).code).toBe(
      'AUDIO_UNREADABLE',
    );
    expect((await admin.ok('GET', base)).status).toBe('AUDIO_UPLOAD_FAILED');
  });

  it('stores live text once as interim and replaces it with the final pass', async () => {
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const base = `/api/meeting-sessions/${id}`;
    const { recordingId } = await admin.ok('POST', `${base}/start`, {
      mimeType: 'audio/webm',
      consentConfirmed: true,
    });
    h.stt.text = 'prime enginering';
    const live = `${base}/live-segments?recordingId=${recordingId}&sequence=0&startMs=0&endMs=4000`;
    expect(await admin.ok('POST', live, wavClip())).toEqual({ text: 'prime enginering' });
    await admin.ok('POST', live, wavClip());
    expect(h.stt.calls).toHaveLength(1);

    h.stt.text = OWNER_1;
    const upload = `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=0`;
    await admin.ok('POST', upload, webmAudio());
    await admin.ok('POST', `${base}/stop`);
    await admin.ok('POST', `${base}/recordings/complete`, { recordingId });
    await h.worker().drain();
    const { transcript } = await admin.ok('GET', base);
    // The reviewed text writes the phone number as one number ("98765 43210" was said).
    expect(transcript.reviewedText).toBe(writeNumbers(OWNER_1));
    expect(transcript.segments.map((s: { isInterim: boolean }) => s.isInterim)).toEqual([true, false]);
  });

  it('cuts long recordings at silence and resumes without repeating finished pieces', async () => {
    h.stt.maxSecondsPerRequest = 5;
    let failing = true;
    h.stt.text = (n) => {
      if (n === 2 && failing) throw new Error('worker crashed');
      return n === 1 ? 'first half.' : 'second half.';
    };
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    const originalWorker = h.worker;
    h.worker = () => ({ drain: async () => void (await originalWorker().runOnce()) }) as never;
    await admin.recordInto(id);
    expect((await admin.ok('GET', `/api/meeting-sessions/${id}`)).status).toBe('TRANSCRIPTION_FINALIZATION');
    failing = false;
    await originalWorker().drain();
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.transcript.originalText).toBe('first half.\nsecond half.');
    expect(h.stt.calls).toHaveLength(3); // piece 1, piece 2 (crash), piece 2
  });

  it('keeps the audio and offers retry or manual text when transcription fails', async () => {
    h.stt.text = '';
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    await admin.recordInto(id);
    let s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'TRANSCRIPTION_FAILED', recordings: [{ audioAvailable: true }] });
    expect((await admin.fails('POST', `/api/meeting-sessions/${id}/start`, {})).status).toBe(400);
    h.stt.text = OWNER_1;
    await admin.ok('POST', `/api/meeting-sessions/${id}/transcription`);
    await h.worker().drain();
    s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'REVIEW_READY', transcript: { originalText: OWNER_1 } });

    // Without any speech-to-text provider the operator can still type the transcript.
    h.ctx.providers.stt = null;
    const { id: second } = await admin.ok('POST', '/api/meeting-sessions', {});
    await admin.recordInto(second);
    s = await admin.ok('GET', `/api/meeting-sessions/${second}`);
    expect(s.status).toBe('TRANSCRIPTION_FAILED');
    expect(s.errorMessage).toMatch(/not set up/);
    await admin.ok('POST', `/api/meeting-sessions/${second}/transcript/manual`);
    expect((await admin.ok('GET', `/api/meeting-sessions/${second}`)).status).toBe('REVIEW_READY');
  });

  it('appends a second recording to the reviewed text', async () => {
    const id = await admin.record(OWNER_1);
    h.stt.text = 'Next Business Owner. My name is Amit Shah. My business is ABC Industries. We make valves.';
    await admin.recordInto(id);
    const { transcript } = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(transcript.reviewedText.startsWith(writeNumbers(OWNER_1))).toBe(true);
    expect(transcript.sections).toHaveLength(2);
  });
});

describe('submission', () => {
  it('runs no AI, image or research call before the explicit submit', async () => {
    const id = await admin.record(TWO_OWNERS);
    await h.worker().drain();
    expect(h.text.requests).toHaveLength(0);
    expect(h.image.prompts).toHaveLength(0);
    expect(await db().select().from(t.businesses)).toHaveLength(0);
    expect((await admin.submit(id)).statusCode).toBe(202);
    await h.worker().drain();
    expect(h.text.requests.length).toBeGreaterThan(0);
  });

  it('refuses to submit while recording', async () => {
    const { id } = await admin.ok('POST', '/api/meeting-sessions', {});
    await admin.ok('POST', `/api/meeting-sessions/${id}/start`, {
      mimeType: 'audio/webm',
      consentConfirmed: true,
    });
    const res = await admin.submit(id);
    expect(res.json().error.code).toBe('TRANSCRIPT_NOT_READY');
  });

  it('creates exactly one job however often it is sent', async () => {
    const id = await admin.record(OWNER_1);
    const results = await Promise.all([1, 2, 3].map(() => admin.submit(id)));
    expect(new Set(results.map((r) => r.json().jobId)).size).toBe(1);
    const other = await admin.submit(id, 'a-different-key-12345');
    expect(other.json().error.code).toBe('ALREADY_SUBMITTED');
    const jobs = await db().select().from(t.processingJobs).where(eq(t.processingJobs.kind, 'MEETING'));
    expect(jobs).toHaveLength(1);
  });

  it('keeps the transcript when submission fails', async () => {
    const id = await admin.record(OWNER_1);
    h.ctx.providers.text = null;
    expect((await admin.submit(id)).json().error.code).toBe('TEXT_AI_NOT_CONFIGURED');
    h.ctx.providers.text = h.text;
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({ status: 'REVIEW_READY', transcript: { reviewedText: writeNumbers(OWNER_1) } });
    expect((await admin.submit(id)).statusCode).toBe(202);
  });

  it('makes the submitted transcript immutable, in the database too', async () => {
    const id = await admin.record(OWNER_1);
    await admin.submit(id);
    const edit = { revision: 1, text: 'changed', sections: [] };
    expect((await admin.fails('PATCH', `/api/meeting-sessions/${id}/transcript`, edit)).code).toBe(
      'TRANSCRIPT_LOCKED',
    );
    await expect(db().update(t.transcripts).set({ reviewedText: 'tampered' })).rejects.toThrow();
  });
});

describe('owners and businesses', () => {
  it('scenario A: one owner with a contact number', async () => {
    const { id, results } = await admin.meeting(OWNER_1);
    expect(results.status).toBe('COMPLETED');
    expect(results.cards).toHaveLength(1);
    expect(results.cards[0]).toMatchObject({
      ownerName: 'Rahul Patel',
      contactNumber: '+919876543210',
      businessName: 'Prime Engineering',
      website: { status: 'AWAITING_REVIEW', publishedVersion: null },
    });
    expect((await admin.ok('GET', `/api/meeting-sessions/${id}`)).ownerCount).toBe(1);
    expect((await h.app.inject(`/sites/${results.cards[0].website.slug}`)).statusCode).toBe(404);
  });

  it('scenario B: a missing contact number stays null and never reaches the website', async () => {
    const { results } = await admin.meeting(OWNER_1.replace('My number is 98765 43210. ', ''));
    const [owner] = await db().select().from(t.businessOwners);
    expect(owner).toMatchObject({ contactNumberOriginal: null, contactNumberNormalized: null });
    const site = results.cards[0].website;
    const html = (await admin.raw('GET', `/api/websites/${site.id}/preview`)).body;
    expect(html).not.toContain('tel:');
    expect(html).not.toContain('Talk to us');
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(business.flags).toEqual([]);
  });

  it('scenario C: several owners give separate records and isolated AI input', async () => {
    const { results } = await admin.meeting(TWO_OWNERS);
    expect(results.cards.map((c: { businessName: string }) => c.businessName)).toEqual([
      'Prime Engineering',
      'ABC Industries',
    ]);
    expect(results.cards[1].contactNumber).toBeNull();
    for (const r of h.text.requests) {
      const prompt = r.system + r.user;
      const one = /Prime Engineering|Rahul|gears/.test(prompt);
      const two = /ABC Industries|Amit|valves/.test(prompt);
      expect(one && two).toBe(false);
    }
    const reading = ['owner_extraction', 'unclear_parts'];
    const websitePrompts = h.text.requests.filter((r) => !reading.includes(r.task));
    expect(websitePrompts.some((r) => /98765|Rahul/.test(r.user))).toBe(false);
    const slugs = results.cards.map((c: { website: { slug: string } }) => c.website.slug);
    expect(new Set(slugs).size).toBe(2);
  });

  it('scenario D: a corrected name flows through, and history is kept', async () => {
    const id = await admin.record(OWNER_1.replace('Prime Engineering', 'Crime Engineering'));
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    await admin.ok('PATCH', `/api/meeting-sessions/${id}/transcript`, {
      revision: s.transcript.revision,
      text: OWNER_1,
      sections: [],
    });
    await admin.submit(id);
    await h.worker().drain();
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.cards[0].businessName).toBe('Prime Engineering');
    const [tr] = await db().select().from(t.transcripts);
    expect(tr!.originalText).toContain('Crime Engineering');
    expect(tr!.submittedChecksum).toHaveLength(64);
  });

  it('scenario E: overlapping speech is set aside, not assigned', async () => {
    const { results } = await admin.meeting(`${OWNER_1} [overlapping] we also export to Dubai.`);
    expect(results.unassigned).toEqual([
      { text: 'we also export to Dubai', reason: 'Two people spoke at once' },
    ]);
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(business.facts.some((f: { value: string }) => /Dubai/.test(f.value))).toBe(false);
    expect(business.reviewRequired).toBe(true);
  });

  it('drops values the transcript does not support and flags unconfirmed boundaries', async () => {
    h.text.intercept = (task) => {
      if (task !== 'owner_extraction') return undefined;
      const v = (value: string, quote = value) => ({ value, quote, confidence: 'high' });
      return {
        owner: { full_name: v('Rahul Patel'), contact_number: v('99999 99999') },
        business: {
          name: v('Prime Engineering'),
          description: v('Award-winning exporter', 'we won many awards'),
          industry: null,
          products_services: [v('gears')],
          target_customers: [],
          locations: [],
          service_areas: [],
          business_history: null,
          differentiators: [],
          process_details: [],
          website_preferences: [],
          social_links: [],
        },
        uncertain_statements: [],
        contradictions: [],
        possibly_multiple_owners: false,
      };
    };
    const id = await admin.record(OWNER_1);
    await admin.submit(id, undefined, false);
    await h.worker().drain();
    const { cards } = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    const codes = cards[0].flags.map((f: { code: string }) => f.code);
    expect(cards[0]).toMatchObject({ description: null, contactNumber: null });
    expect(codes).toEqual(expect.arrayContaining(['UNSUPPORTED', 'CHECK_CONTACT', 'BOUNDARY']));
  });

  // Before missing details were asked, such a business got no website until a person added a name. The
  // name is not required any more: the trade alone names it, flagged until a person confirms the name.
  it('names a business without a name, owner or place by its trade, blocked until the name is confirmed', async () => {
    const { results } = await admin.meeting('We make gears and shafts.');
    expect(results.cards[0]).toMatchObject({ businessName: 'Engineering Works', reviewRequired: true });
    expect(results.cards[0].missing).toBeUndefined();
    const websiteId = results.cards[0].website.id;
    expect((await admin.fails('POST', `/api/websites/${websiteId}/approve`, { version: 1 })).code).toBe(
      'APPROVAL_BLOCKED',
    );
    const id = results.cards[0].businessId;
    await admin.ok('PATCH', `/api/businesses/${id}`, { dataVersion: 1, name: 'Patel Gears' });
    await h.worker().drain();
    expect((await admin.ok('GET', `/api/businesses/${id}/website`)).businessName).toBe('Patel Gears');
  });

  it('gives a business whose name was not said a provisional name from facts, blocked until confirmed', async () => {
    const { results } = await admin.meeting('My name is Rahul Patel. We make gears and shafts.');
    // The trade as customers name it (gears and shafts: an engineering works), at most four words
    expect(results.cards[0]).toMatchObject({ businessName: 'Rahul Patel Engineering', reviewRequired: true });
    const websiteId = results.cards[0].website.id;
    expect((await admin.fails('POST', `/api/websites/${websiteId}/approve`, { version: 1 })).code).toBe(
      'APPROVAL_BLOCKED',
    );
  });

  it('creates no record for a section without business information', async () => {
    const { results, jobId } = await admin.meeting(
      `${OWNER_1}\nNext business owner.\nThank you all, goodbye now.`,
    );
    expect(results.cards).toHaveLength(1);
    expect(results.unassigned[0].reason).toMatch(/No usable/);
    expect((await admin.ok('GET', `/api/processing-jobs/${jobId}`)).items[1].status).toBe('SKIPPED');
  });
});

describe('failures, retries and restarts', () => {
  it('scenario F: retries a temporary outage without duplicates', async () => {
    h.text.intercept = (task, _user, n) => {
      if (task === 'owner_extraction' && n <= 4) throw transient();
      return undefined;
    };
    const { results, jobId } = await admin.meeting(OWNER_1);
    expect(results.status).toBe('COMPLETED');
    expect(await db().select().from(t.businesses)).toHaveLength(1);
    expect(await db().select().from(t.websites)).toHaveLength(1);
    expect((await admin.ok('GET', `/api/processing-jobs/${jobId}`)).attempts).toBeGreaterThan(1);
  }, 30_000);

  it('finishes one owner when the other fails, then resumes only the failed one', async () => {
    h.text.intercept = (task, user) => {
      if (task === 'website_content' && user.includes('ABC Industries')) {
        throw Object.assign(new Error('boom'), {});
      }
      return undefined;
    };
    const { id, results, jobId } = await admin.meeting(TWO_OWNERS);
    expect(results.status).toBe('PARTIALLY_COMPLETED');
    expect(results.cards.map((c: { website: { version: number } }) => c.website.version)).toEqual([1, 0]);
    const job = await admin.ok('GET', `/api/processing-jobs/${jobId}`);
    expect(job).toMatchObject({ canRetry: true, items: [{ status: 'COMPLETED' }, { status: 'FAILED' }] });
    expect(JSON.stringify(job)).not.toContain('boom');

    h.text.intercept = () => undefined;
    const before = h.text.requests.length;
    const scenes = () => h.image.prompts.filter((p) => p.includes('illustrative scene')).length;
    const images = scenes();
    await admin.ok('POST', `/api/processing-jobs/${jobId}/retry`);
    await h.worker().drain();
    const after = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(after.status).toBe('COMPLETED');
    expect(h.text.requests.length - before).toBe(1); // only the missing content call
    expect(scenes()).toBe(images); // only the product photos, which the new content names
    expect(await db().select().from(t.businesses)).toHaveLength(2);
  }, 30_000);

  it('continues after the backend died in the middle of a job', async () => {
    const id = await admin.record(TWO_OWNERS);
    await admin.submit(id);
    let hang = true;
    h.text.intercept = (task) => (task === 'website_plan' && hang ? new Promise(() => undefined) : undefined);
    // This worker stops renewing its lease and never returns, like a killed process.
    void h.worker({ leaseMs: 600_000 }).runOnce();
    await expect
      .poll(() => h.text.requests.filter((r) => r.task === 'website_plan').length, { timeout: 10_000 })
      .toBe(2);
    expect(await h.worker().runOnce()).toBe(false); // the lease protects a running job
    hang = false;
    await db()
      .update(t.processingJobs)
      .set({ leaseUntil: new Date(0) });
    await h.worker().drain();
    const results = await admin.ok('GET', `/api/meeting-sessions/${id}/results`);
    expect(results.status).toBe('COMPLETED');
    expect(await db().select().from(t.businesses)).toHaveLength(2);
    expect(h.text.requests.filter((r) => r.task === 'owner_extraction')).toHaveLength(2);
  }, 30_000);

  it('uses a neutral placeholder when images fail and can regenerate one later', async () => {
    h.image.fail = () => transient('Fake image service');
    const { results } = await admin.meeting(OWNER_1);
    const site = results.cards[0].website;
    let detail = await admin.ok('GET', `/api/websites/${site.id}`);
    expect(detail.assets.every((a: { status: string }) => a.status === 'FAILED')).toBe(true);
    expect(detail.warnings.join()).toMatch(/placeholder/);
    expect(JSON.stringify(detail)).not.toContain('secret technical detail');
    const html = (await admin.raw('GET', `/api/websites/${site.id}/preview`)).body;
    expect(html).toContain('pic-none');
    expect(html).not.toContain('<img');

    h.image.fail = () => null;
    const business = results.cards[0].businessId;
    await admin.ok('POST', `/api/businesses/${business}/website/generate`, { assetKey: 'hero_main' });
    await h.worker().drain();
    detail = await admin.ok('GET', `/api/websites/${site.id}`);
    expect(detail.version).toBe(2);
    const hero = detail.assets.find((a: { key: string }) => a.key === 'hero_main');
    expect(hero.status).toBe('READY');
    expect((await admin.raw('GET', hero.url)).headers['content-type']).toBe('image/webp');
  }, 30_000);

  it('says plainly when photos failed for lack of credit, and makes only those photos again', async () => {
    h.image.fail = () =>
      providerHttpError('OpenAI Images', 429, '{"error":{"code":"insufficient_quota","message":"quota"}}');
    const { results } = await admin.meeting(OWNER_1);
    const site = results.cards[0].website;
    const business = results.cards[0].businessId;
    let detail = await admin.ok('GET', `/api/websites/${site.id}`);
    const failed = detail.assets.length;
    expect(failed).toBeGreaterThan(0);
    expect(detail.photos).toEqual({
      failed,
      reason: 'Photos could not be made: the image service has no credit.',
      action: 'Add credit, then make the photos again.',
    });
    // The page draws art where the photos are missing, never an empty box. At the top that is a scene of
    // the trade or the shapes with its icon; the random business id picks the layout of the cards below.
    const html = (await admin.raw('GET', `/api/websites/${site.id}/preview`)).body;
    expect(html).toMatch(
      /class="(?:scn|art)\b[^"]*\bpic-none\b[^"]*" aria-hidden="true"><svg\b[^>]*>(?:<\/?[a-z]+\b[^>]*>){3}/,
    );
    expect(html).not.toContain('<img');
    const textCalls = h.text.requests.length;

    h.image.fail = () => null;
    await admin.ok('POST', `/api/businesses/${business}/website/photos`);
    await h.worker().drain();
    detail = await admin.ok('GET', `/api/websites/${site.id}`);
    expect(detail.version).toBe(2);
    expect(detail.photos).toBeNull();
    expect(detail.assets.every((a: { status: string }) => a.status === 'READY')).toBe(true);
    expect(detail.warnings.join()).not.toMatch(/placeholder/);
    // Only the image step ran again: no new writing
    expect(h.text.requests.length).toBe(textCalls);
    // Nothing left to make
    expect(await admin.fails('POST', `/api/businesses/${business}/website/photos`)).toEqual({
      status: 409,
      code: 'NO_FAILED_PHOTOS',
    });
  }, 30_000);

  it('revising the transcript replaces businesses instead of duplicating them', async () => {
    const { id } = await admin.meeting(OWNER_1);
    await admin.ok('POST', `/api/meeting-sessions/${id}/revise`);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.transcript).toMatchObject({ version: 2, submitted: false });
    await admin.submit(id, 'second-submission-key');
    await h.worker().drain();
    expect((await admin.ok('GET', `/api/meeting-sessions/${id}/results`)).cards).toHaveLength(1);
    expect(await db().select().from(t.transcripts)).toHaveLength(2);
  });
});

describe('Gujarati shown in English letters (the default)', () => {
  it('extracts each owner from the typed transcript and keeps the script as the original', async () => {
    const said = `${GUJARATI_OWNER}\nNext Business Owner.\n${OWNER_2}`;
    const { id, results } = await admin.meeting(said);
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s.transcript.originalText).toBe(said);
    expect(s.transcript.reviewedText).toContain('Maru naam rahul patel chhe.');
    expect(s.transcript.reviewedText).not.toMatch(/[\u0900-\u097F\u0A80-\u0AFF]/u);
    expect(results.cards).toHaveLength(2);
    expect(results.cards[0]).toMatchObject({
      ownerName: 'Rahul Patel',
      businessName: 'Prime Engineering',
      contactNumber: '+919876543210',
    });
    expect(results.cards[1]).toMatchObject({ businessName: 'ABC Industries' });
  });
});

describe('Gujarati in, English out', () => {
  // These meetings keep the script they were spoken in; Gujarati typed in English letters is
  // covered by its own test below and in the live tests.
  beforeEach(() => {
    h.ctx.config.LATIN_SCRIPT = false;
  });
  const published = async (results: { cards: { website: { id: string } }[] }) => {
    const url = `/api/websites/${results.cards[0]!.website.id}/preview/home`;
    return (await admin.raw('GET', url)).body;
  };

  it('keeps what was said in Gujarati and creates an English record and website', async () => {
    const { results } = await admin.meeting(GUJARATI_OWNER);
    expect(results.cards[0]).toMatchObject({
      ownerName: 'Rahul Patel',
      businessName: 'Prime Engineering',
      contactNumber: '+919876543210',
    });
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    expect(business.sourceText).toBe(writeNumbers(GUJARATI_OWNER));
    const fact = business.facts.find((f: { field: string }) => f.field === 'locations');
    expect(fact).toMatchObject({ value: 'Rajkot', quote: 'રાજકોટમાં' });
    // Writing a spoken name in English letters is a judgement, so a person confirms it.
    expect(business.flags.map((f: { code: string }) => f.code)).toContain('CHECK_SPELLING');
    const html = await published(results);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Prime Engineering');
    expect(html).not.toMatch(/[\u0900-\u0dff]/);
  });

  it('understands Gujarati typed in English letters and writes an English website', async () => {
    const said =
      'Tamaru naam shu chhe? Maru naam Ramesh Patel chhe. Maro number 9876543210 chhe. Mara business nu naam Prime Engineering chhe. Ame CNC ane VMC machines banaviye chhiye. Ame Rajkot ma chhiye.';
    h.text.intercept = (task) => {
      if (task !== 'owner_extraction') return undefined;
      const empty = fakeExtraction('');
      const quoted = (value: string, quote: string) => ({ value, quote, confidence: 'high' as const });
      return {
        ...empty,
        owner: {
          full_name: quoted('Ramesh Patel', 'Ramesh Patel'),
          contact_number: quoted('9876543210', '9876543210'),
        },
        business: {
          ...empty.business,
          name: quoted('Prime Engineering', 'Prime Engineering'),
          description: quoted('Makes CNC and VMC machines', 'Ame CNC ane VMC machines banaviye chhiye'),
          products_services: [quoted('CNC machines', 'CNC'), quoted('VMC machines', 'VMC machines')],
          locations: [quoted('Rajkot', 'Rajkot ma')],
        },
      };
    };
    const { results } = await admin.meeting(said);
    const extraction = h.text.requests.find((r) => r.task === 'owner_extraction')!;
    expect(extraction.system).toMatch(/Maru naam Ramesh Patel chhe/);
    expect(extraction.user).toContain('banaviye chhiye');
    expect(results.cards[0]).toMatchObject({
      ownerName: 'Ramesh Patel',
      businessName: 'Prime Engineering',
      contactNumber: '+919876543210',
    });
    const business = await admin.ok('GET', `/api/businesses/${results.cards[0].businessId}`);
    // Quotes stay as said, in English letters; the values are English.
    expect(business.facts.find((f: { field: string }) => f.field === 'description')).toMatchObject({
      value: 'Makes CNC and VMC machines',
      quote: 'Ame CNC ane VMC machines banaviye chhiye',
    });
    const html = await published(results);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Prime Engineering');
  });

  it('never shows text that was left untranslated', async () => {
    h.text.intercept = (task, user) => {
      if (task !== 'website_content') return undefined;
      const draft = fakeDraft(user);
      const hero = draft.pages[0]!.sections[0]!;
      if (hero.type === 'hero') hero.subheadline = 'અમે ગિયર બનાવીએ છીએ.';
      return draft;
    };
    const { results } = await admin.meeting(GUJARATI_OWNER);
    const repair = h.text.requests.filter((r) => r.task === 'website_content')[1]!;
    expect(repair.user).toContain('is not written in English');
    const html = await published(results);
    expect(html).toContain('Makes gears and shafts');
    expect(html).not.toMatch(/[\u0900-\u0dff]/);
  });

  it('asks for an English spelling when the business name is typed in Gujarati', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const id = results.cards[0].businessId;
    const { dataVersion } = await admin.ok('GET', `/api/businesses/${id}`);
    await admin.ok('PATCH', `/api/businesses/${id}`, { dataVersion, name: 'પ્રાઇમ' });
    const res = await admin.raw('POST', `/api/businesses/${id}/website/generate`, { assetKey: null });
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('English letters');
  });
});

describe('truthful content', () => {
  it('repairs an unsupported claim, and removes it when the repair fails too', async () => {
    h.text.intercept = (task, user) => {
      if (task !== 'website_content') return undefined;
      const draft = fakeDraft(user);
      const hero = draft.pages[0]!.sections[0]!;
      if (hero.type === 'hero') {
        hero.headline = 'The leading gear maker since 1985';
        hero.subheadline = 'We make gears. ISO 9001 certified. Call 99999 88888.';
      }
      return draft;
    };
    const { results } = await admin.meeting(OWNER_1);
    const content = h.text.requests.filter((r) => r.task === 'website_content');
    expect(content).toHaveLength(2);
    expect(content[1]!.user).toContain('problems_found_by_the_checker');
    const html = (await admin.raw('GET', `/api/websites/${results.cards[0].website.id}/preview`)).body;
    // Visible text only: asset ids and drawing coordinates are random or numeric and may contain "1985".
    const text = html.replace(/<[^>]*>/g, ' ');
    expect(text).not.toMatch(/leading|1985|ISO|99999/);
    expect(html).toContain('We make gears.');
    // The renderer sets the last word of a headline in an accent span; the text is unchanged.
    expect(html.replace(/<span class="hl">([^<]*)<\/span>/g, '$1')).toContain('<h1>Prime Engineering</h1>');
  });

  it('marks every image prompt as illustrative and free of logos', async () => {
    await admin.meeting(OWNER_1);
    for (const p of h.image.prompts) {
      expect(p).toMatch(/generic illustrative scene|generic illustration of the kind of product/);
      expect(p).toMatch(/No text, letters, numbers, (?:labels, )?logos/);
    }
  });
});

describe('review and publishing', () => {
  it('publishes only an approved version and keeps it fixed while a new one is prepared', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { businessId, ownerId, website } = results.cards[0];
    const url = `/api/websites/${website.id}`;
    const publicUrl = `/sites/${website.slug}`;
    expect((await admin.fails('POST', `${url}/publish`)).code).toBe('NOT_APPROVED');
    expect((await admin.fails('POST', `${url}/approve`, { version: 7 })).code).toBe('VERSION_CHANGED');
    await admin.ok('POST', `${url}/approve`, { version: 1 });
    await admin.ok('POST', `${url}/publish`);

    const page = await h.app.inject(publicUrl);
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.body).not.toMatch(/<script|noindex|98765/);
    expect(page.body).toContain('rel="canonical"');
    const image = /src="(\/sites\/[^"]+)"/.exec(page.body)![1]!;
    expect((await h.app.inject(image)).headers['content-type']).toBe('image/webp');

    // Showing the phone number is a separate decision and needs approval again.
    await admin.ok('PATCH', `/api/business-owners/${ownerId}`, { contactPublic: true });
    expect(await admin.ok('GET', url)).toMatchObject({
      status: 'AWAITING_REVIEW',
      version: 2,
      publishedVersion: 1,
    });
    expect((await h.app.inject(publicUrl)).body).not.toContain('tel:');
    expect((await admin.raw('GET', `${url}/preview`)).body).toContain('tel:+919876543210');
    expect((await admin.fails('POST', `${url}/publish`)).code).toBe('NOT_APPROVED');
    await admin.ok('POST', `${url}/approve`, { version: 2 });
    await admin.ok('POST', `${url}/publish`);
    expect((await h.app.inject(publicUrl)).body).toContain('tel:+919876543210');

    expect((await admin.fails('DELETE', `/api/businesses/${businessId}`)).code).toBe('WEBSITE_PUBLISHED');
    await admin.ok('POST', `${url}/unpublish`);
    expect((await h.app.inject(publicUrl)).statusCode).toBe(404);
    expect((await h.app.inject(image)).statusCode).toBe(404);
    const actions = (await admin.ok('GET', '/api/admin/audit')).map((a: { action: string }) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'website.approved',
        'website.published',
        'website.unpublished',
        'meeting.submitted',
      ]),
    );
  });

  it('blocks approval while data is unconfirmed or newer than the website', async () => {
    const { results } = await admin.meeting(`${OWNER_1} [overlapping] something unclear.`);
    const { businessId, website } = results.cards[0];
    const approve = () => admin.fails('POST', `/api/websites/${website.id}/approve`, { version: 1 });
    expect((await approve()).code).toBe('APPROVAL_BLOCKED');
    const b = await admin.ok('GET', `/api/businesses/${businessId}`);
    await admin.ok('PATCH', `/api/businesses/${businessId}`, {
      dataVersion: b.dataVersion,
      confirmReview: true,
    });
    await admin.ok('PATCH', `/api/businesses/${businessId}`, {
      dataVersion: b.dataVersion,
      data: { ...b.data, locations: ['Jamnagar'] },
    });
    const detail = await admin.ok('GET', `/api/websites/${website.id}`);
    expect(detail.contentStale).toBe(true);
    expect((await approve()).code).toBe('APPROVAL_BLOCKED');
    await admin.ok('POST', `/api/businesses/${businessId}/website/generate`, {});
    await h.worker().drain();
    await admin.ok('POST', `/api/websites/${website.id}/approve`, { version: 2 });
  });

  it('enforces roles: operators cannot approve, publish, administer or see others’ meetings', async () => {
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    const { id, results } = await operator.meeting(OWNER_1);
    const url = `/api/websites/${results.cards[0].website.id}`;
    expect((await operator.fails('POST', `${url}/approve`, { version: 1 })).status).toBe(403);
    expect((await operator.fails('POST', `${url}/publish`)).status).toBe(403);
    expect((await operator.fails('GET', '/api/admin/users')).status).toBe(403);
    const reviewer = await admin.addUser('REVIEWER', 'rev@example.com');
    await reviewer.ok('POST', `${url}/approve`, { version: 1 });

    const colleague = await admin.addUser('OPERATOR', 'op2@example.com');
    expect((await colleague.fails('GET', `/api/meeting-sessions/${id}`)).status).toBe(404);
    expect((await colleague.fails('GET', url)).status).toBe(404);
    expect(await colleague.ok('GET', '/api/meeting-sessions')).toEqual([]);
  });
});

describe('retention and deletion', () => {
  it('removes expired audio and transcripts', async () => {
    const { id } = await admin.meeting(OWNER_1);
    await db()
      .update(t.recordings)
      .set({ retentionExpiresAt: new Date(0) });
    await db()
      .update(t.transcripts)
      .set({ retentionExpiresAt: new Date(0) });
    const key = (await db().select().from(t.recordings))[0]!.storageKey!;
    await h.worker().sweep();
    await expect(h.ctx.storage.get(key)).rejects.toThrow();
    const s = await admin.ok('GET', `/api/meeting-sessions/${id}`);
    expect(s).toMatchObject({
      transcript: { originalText: '', reviewedText: '' },
      recordings: [{ status: 'PURGED' }],
    });
    const facts = await db().select().from(t.businessFacts);
    expect(facts.every((f) => f.sourceQuote === null)).toBe(true);
  });

  it('deleting the last business also removes private audio and transcript', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const res = await admin.ok('DELETE', `/api/businesses/${results.cards[0].businessId}`);
    expect(res).toEqual({ privateRecordsRemoved: true });
    expect((await db().select().from(t.transcripts))[0]).toMatchObject({
      status: 'PURGED',
      reviewedText: '',
    });
    expect((await db().select().from(t.recordings))[0]!.storageKey).toBeNull();
  });

  it('deletes a whole meeting', async () => {
    const { id } = await admin.meeting(TWO_OWNERS);
    await admin.ok('DELETE', `/api/meeting-sessions/${id}`);
    expect(await db().select().from(t.businesses)).toHaveLength(0);
    expect(await db().select().from(t.transcripts)).toHaveLength(0);
  });
});
