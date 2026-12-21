import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../src/errors.ts';
import type { TransliterationProvider } from '../src/providers/types.ts';
import { eq } from 'drizzle-orm';
import { deviceCookie, leadFromVoice, nameByPattern, sweepVoiceNotes } from '../src/services/leads.ts';
import { loudness } from '../src/services/wav-level.ts';
import { auditLogs, leadVoiceNotes, quickLeadLinks, users } from '../src/db/schema.ts';
import { Client, harness, webmAudio, type Harness } from './helpers.ts';

// Quick lead capture: name and number in seconds, the voice note and its audio, the list and export.

const latinNames: TransliterationProvider = {
  name: 'fake-latin',
  model: 'fake-1',
  async toLatin(text: string) {
    return { text: text.includes('રમેશ') ? 'Ramesh Patel' : text, usage: { inputTokens: 1, outputTokens: 1 } };
  },
};

let h: Harness;

/** A voice note as POST /api/leads/voice keeps it, without its rate limit */
async function recordedNote(email: string) {
  const [u] = await h.ctx.db.system.select().from(users).where(eq(users.email, email));
  const id = randomUUID();
  const storageKey = `${u!.tenantId}/lead-notes/${id}`;
  await h.ctx.storage.put(storageKey, webmAudio(), 'audio/webm');
  await h.ctx.db.system.insert(leadVoiceNotes).values({
    id,
    tenantId: u!.tenantId,
    createdBy: u!.id,
    storageKey,
    mimeType: 'audio/webm',
    expiresAt: new Date(Date.now() + 30 * 86_400_000),
  });
  return id;
}
let admin: Client;
let operator: Client;
let operator2: Client;
let reviewer: Client;
let other: Client;

beforeAll(async () => {
  h = await harness({}, { latin: latinNames });
  admin = await Client.signUp(h, 'Leads');
  operator = await admin.addUser('OPERATOR', 'op1@leads.example.com');
  operator2 = await admin.addUser('OPERATOR', 'op2@leads.example.com');
  reviewer = await admin.addUser('REVIEWER', 'rev@leads.example.com');
  other = await Client.signUp(h, 'OtherLeads');
});
afterAll(() => h.close());

describe('saving a lead', () => {
  it('recognises the number, tidies the name and remembers the event', async () => {
    const res = await operator.raw('POST', '/api/leads', {
      name: '  ramesh   PATEL ',
      phone: '098765-43210',
      event: ' Rajkot  Expo 2026 ',
    });
    expect(res.statusCode).toBe(201);
    const { lead, duplicate } = res.json();
    expect(duplicate).toBe(false);
    expect(lead).toMatchObject({
      name: 'Ramesh Patel',
      phone: '+919876543210',
      phoneAsHeard: '098765-43210',
      phoneCheck: false,
      event: 'Rajkot Expo 2026',
      source: 'typed',
      status: 'new',
      createdBy: 'OPERATOR',
      meetingId: null,
    });
  });

  it('never saves a number twice, and fills a missing name', async () => {
    const first = await operator.ok('POST', '/api/leads', { name: '', phone: '9825012345' });
    expect(first.lead.name).toBe('');
    const again = await operator.raw('POST', '/api/leads', { name: 'kiran shah', phone: '+91 98250 12345' });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ duplicate: true, lead: { id: first.lead.id, name: 'Kiran Shah' } });
    // A name already there is kept.
    const third = await operator.ok('POST', '/api/leads', { name: 'Someone Else', phone: '98250 12345' });
    expect(third.lead.name).toBe('Kiran Shah');
    const list = await admin.ok('GET', '/api/leads?search=98250');
    expect(list).toHaveLength(1);
  });

  it('keeps a number it cannot recognise as typed, marked for a check', async () => {
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'Amit', phone: '98765 4321' });
    expect(lead).toMatchObject({ phone: null, phoneAsHeard: '98765 4321', phoneCheck: true });
    // Two such leads are two leads: nothing to match them by.
    const second = await operator.raw('POST', '/api/leads', { name: 'Amit', phone: '98765 4321' });
    expect(second.statusCode).toBe(201);
  });

  it('writes a name in Gujarati script in English letters', async () => {
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'રમેશ પટેલ', phone: '9712345678' });
    expect(lead.name).toBe('Ramesh Patel');
  });

  it('asks for the number', async () => {
    expect(await operator.fails('POST', '/api/leads', { name: 'Only Name', phone: '  ' })).toMatchObject({
      status: 400,
    });
    expect(await new Client(h).fails('POST', '/api/leads', { name: 'X', phone: '9876500000' })).toMatchObject(
      {
        status: 401,
      },
    );
  });

  it('keeps names and numbers out of the audit trail', async () => {
    const rows = await h.ctx.db.system.select().from(auditLogs);
    const leadsAudit = rows.filter((a) => a.action.startsWith('lead.'));
    expect(leadsAudit.length).toBeGreaterThan(0);
    expect(JSON.stringify(leadsAudit)).not.toMatch(/Ramesh|98765|Kiran/);
  });
});

describe('leads the quick page saves by itself', () => {
  const voice = { source: 'voice' };
  const noteHeard = async (text: string) => {
    const id = await recordedNote('op1@leads.example.com');
    await h.ctx.db.system.update(leadVoiceNotes).set({ heardText: text }).where(eq(leadVoiceNotes.id, id));
    return id;
  };

  it('marks a doubtful one for a check, with a complete number too, and keeps its voice note', async () => {
    const noteId = await recordedNote('op1@leads.example.com');
    const { lead } = await operator.ok('POST', '/api/leads', {
      ...voice,
      name: '',
      phone: '97000 00001',
      noteId,
      check: true,
    });
    expect(lead).toMatchObject({ name: '', phone: '+919700000001', phoneCheck: true });
    expect(lead.audio).toBeTruthy();
    // Nobody can take a mark away that the number itself asks for
    const part = await operator.ok('POST', '/api/leads', { ...voice, phone: '97000 0001', check: false });
    expect(part.lead).toMatchObject({ phone: null, phoneAsHeard: '97000 0001', phoneCheck: true });
  });

  it('sent again because no answer came, or twice at once: one lead', async () => {
    const noteId = await recordedNote('op1@leads.example.com');
    const body = { ...voice, name: 'Twice', phone: '97000 432101', noteId, check: true };
    const [a, b] = await Promise.all([
      operator.ok('POST', '/api/leads', body),
      operator.ok('POST', '/api/leads', body),
    ]);
    const c = await operator.ok('POST', '/api/leads', body);
    expect(b.lead.id).toBe(a.lead.id);
    expect(c.lead.id).toBe(a.lead.id);
    expect(await admin.ok('GET', '/api/leads?search=97000432101')).toHaveLength(1);
  });

  it('the same digits said again make one lead, also when they are no mobile number', async () => {
    const say = async (name: string, phone: string) =>
      operator.ok('POST', '/api/leads', {
        ...voice,
        name,
        phone,
        noteId: await recordedNote('op1@leads.example.com'),
        check: true,
      });
    const first = await say('Hiren', '97111 22233 4');
    expect(await say('Hiren', '97111 222334')).toMatchObject({
      duplicate: true,
      lead: { id: first.lead.id },
    });
    // Another name, or other digits, is somebody else
    expect((await say('Mitesh', '97111 222334')).duplicate).toBe(false);
    expect((await say('Hiren', '97111 222335')).duplicate).toBe(false);
  });

  it('two numbers heard, the first known already: the other one is saved, marked', async () => {
    await operator.ok('POST', '/api/leads', { name: 'Known', phone: '9733300001' });
    const body = { ...voice, name: 'New Person', phone: '97333 00001', check: true };
    const { lead, duplicate } = await operator.ok('POST', '/api/leads', {
      ...body,
      noteId: await noteHeard('New Person 9733300001 athva 9733300002'),
    });
    expect(duplicate).toBe(false);
    expect(lead).toMatchObject({ phone: '+919733300002', phoneCheck: true, name: 'New Person' });
    // Both known: nothing new
    const again = await operator.ok('POST', '/api/leads', {
      ...body,
      noteId: await noteHeard('New Person 9733300001 athva 9733300002'),
    });
    expect(again).toMatchObject({ duplicate: true, lead: { name: 'Known', phoneCheck: false } });
  });
});

describe('who sees which lead', () => {
  it('operators see their own; reviewers and administrators see all; other organizations none', async () => {
    const { lead } = await operator2.ok('POST', '/api/leads', { name: 'Bhavna Joshi', phone: '9898989898' });
    const mine = (await operator2.ok('GET', '/api/leads')) as { id: string }[];
    expect(mine.map((l) => l.id)).toEqual([lead.id]);
    const theirs = (await operator.ok('GET', '/api/leads')) as { id: string }[];
    expect(theirs.map((l) => l.id)).not.toContain(lead.id);
    for (const c of [admin, reviewer]) {
      expect(((await c.ok('GET', '/api/leads')) as { id: string }[]).map((l) => l.id)).toContain(lead.id);
    }
    expect(await operator.fails('PATCH', `/api/leads/${lead.id}`, { status: 'contacted' })).toMatchObject({
      status: 404,
    });
    expect(await other.ok('GET', '/api/leads')).toEqual([]);
    expect(await other.fails('DELETE', `/api/leads/${lead.id}`)).toMatchObject({ status: 404 });
    // The same number in another organization is that organization's own lead.
    const res = await other.raw('POST', '/api/leads', { name: 'Bhavna', phone: '9898989898' });
    expect(res.statusCode).toBe(201);
  });

  it('counts per status, today and the events', async () => {
    const s = await admin.ok('GET', '/api/leads/summary');
    expect(s.counts.all).toBeGreaterThanOrEqual(5);
    expect(s.counts.new).toBe(s.counts.all - s.counts.contacted - s.counts.interviewed);
    expect(s.today).toBe(s.counts.all);
    expect(s.events).toContain('Rajkot Expo 2026');
    const op = await operator2.ok('GET', '/api/leads/summary');
    expect(op.counts.all).toBe(1);
    expect((await admin.ok('GET', '/api/leads?event=Rajkot%20Expo%202026')).length).toBe(1);
  });
});

describe('working with leads', () => {
  it('marks a lead contacted, then deletes it', async () => {
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'To Call', phone: '9000000001' });
    const updated = await operator.ok('PATCH', `/api/leads/${lead.id}`, { status: 'contacted' });
    expect(updated.status).toBe('contacted');
    expect(
      (await operator.ok('GET', '/api/leads?status=contacted')).map((l: { id: string }) => l.id),
    ).toEqual([lead.id]);
    await operator.ok('DELETE', `/api/leads/${lead.id}`);
    expect(await operator.fails('PATCH', `/api/leads/${lead.id}`, { status: 'new' })).toMatchObject({
      status: 404,
    });
  });

  it('starts an interview: a meeting with the name and number, linked back to the lead', async () => {
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'Nilesh Mehta', phone: '9824098240' });
    const { meetingId } = await operator.ok('POST', `/api/leads/${lead.id}/interview`);
    const meeting = await operator.ok('GET', `/api/meeting-sessions/${meetingId}`);
    expect(meeting).toMatchObject({ title: 'Nilesh Mehta · +91 98240 98240', status: 'IDLE' });
    const [row] = await operator.ok('GET', '/api/leads?search=Nilesh');
    expect(row).toMatchObject({ status: 'interviewed', meetingId });
    // Again: the same meeting, not a second one.
    expect(await operator.ok('POST', `/api/leads/${lead.id}/interview`)).toEqual({ meetingId });
    // Once the meeting is deleted, a new one is made.
    await admin.ok('DELETE', `/api/meeting-sessions/${meetingId}`);
    const next = await operator.ok('POST', `/api/leads/${lead.id}/interview`);
    expect(next.meetingId).not.toBe(meetingId);
  });

  it('exports CSV of what the person may see, safe for spreadsheets', async () => {
    await operator.ok('POST', '/api/leads', { name: 'Ravi', phone: '9123456780', event: '=HYPERLINK("x")' });
    const res = await admin.raw('GET', '/api/leads/export.csv');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"/);
    const body = res.body;
    expect(body.startsWith('\uFEFFName,Mobile,')).toBe(true);
    expect(body).toContain('+919123456780');
    expect(body).toContain(`"'=HYPERLINK(""x"")"`);
    expect(body).toContain('Bhavna Joshi');
    const own = (await operator2.raw('GET', '/api/leads/export.csv')).body;
    expect(own).toContain('Bhavna Joshi');
    expect(own).not.toContain('Ravi');
    expect((await other.raw('GET', '/api/leads/export.csv')).body).not.toContain('Ravi');
  });
});

describe('voice note', () => {
  let audio: Buffer;
  beforeAll(() => {
    audio = webmAudio();
  });
  const url = '/api/leads/voice?mimeType=' + encodeURIComponent('audio/webm;codecs=opus');

  it('fills name and number from what was said, and saves nothing', async () => {
    h.stt.text = 'Maru naam Suresh Patel chhe, number nav aath saat chha paanch chaar tran be ek shunya';
    h.text.intercept = (task) => (task === 'lead_name' ? { name: 'suresh patel' } : undefined);
    const before = (await operator.ok('GET', '/api/leads/summary')).counts.all;
    const result = await operator.ok('POST', url, audio);
    expect(result).toMatchObject({ name: 'Suresh Patel', phone: '+919876543210' });
    expect(result.heard).toContain('Suresh');
    expect((await operator.ok('GET', '/api/leads/summary')).counts.all).toBe(before);
    expect(h.text.requests.at(-1)!.task).toBe('lead_name');
  });

  it('logs what became of each voice note, without the name, the number or a word of it', async () => {
    const lines: string[] = [];
    const info = vi.spyOn(h.ctx.log, 'info').mockImplementation(((data: unknown, text?: string) => {
      lines.push(JSON.stringify([data, text]));
    }) as never);
    try {
      h.stt.text = 'Maru naam Suresh Patel chhe, number 98250 12345';
      h.text.intercept = (task) => (task === 'lead_name' ? { name: 'Suresh Patel' } : undefined);
      const heard = await operator.ok('POST', url, audio);
      await operator.ok('DELETE', `/api/leads/voice/${heard.noteId}?why=joined`);
    } finally {
      info.mockRestore();
      h.text.intercept = () => undefined;
    }
    const about = lines.filter((l) => l.includes('voice note'));
    expect(about.join('\n')).toContain('quick lead: voice note');
    expect(about.join('\n')).toContain('joined');
    expect(about.join('\n')).not.toMatch(/Suresh|Patel|98250|12345|naam/);
  });

  it('measures how loud a WAV is, and leaves other files alone', () => {
    const wav = (level: number) => {
      const b = Buffer.alloc(44 + 3200);
      b.write('RIFF', 0);
      b.write('WAVEfmt ', 8);
      b.writeUInt32LE(16, 16);
      b.writeUInt16LE(1, 20);
      b.writeUInt16LE(1, 22);
      b.writeUInt32LE(16_000, 24);
      b.writeUInt16LE(16, 34);
      b.write('data', 36);
      b.writeUInt32LE(3200, 40);
      for (let i = 0; i < 1600; i++) b.writeInt16LE(i % 2 ? level : -level, 44 + i * 2);
      return b;
    };
    expect(loudness(wav(3277))).toMatchObject({ level: -20, peak: -20 });
    expect(loudness(audio)).toBeNull();
  });

  // What people say at the stall, read without the model (the name by its pattern).
  it.each([
    [
      'Maru naam Ramesh Patel chhe, mobile number nav aath saat chha paanch chaar tran be ek shunya',
      { name: 'Ramesh Patel', phone: '+919876543210', number: '', check: false },
    ],
    [
      'મારું નામ રમેશ પટેલ છે. મારો નંબર નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય છે',
      { name: 'Ramesh Patel', phone: '+919876543210', check: false },
    ],
    [
      'मेरा नाम अमित शाह है, नंबर नौ आठ दो पांच शून्य एक दो तीन चार पांच',
      { name: 'Amit Shah', phone: '+919825012345', check: false },
    ],
    [
      'My name is Jignesh Desai, number is nine eight double two five zero one two three four',
      { name: 'Jignesh Desai', phone: '+919822501234', check: false },
    ],
    ['Kiran Shah 98250 triple four 56', { name: 'Kiran Shah', phone: '+919825044456', check: false }],
    [
      'Naam Suresh, number nine eight seven six five four three',
      { name: 'Suresh', phone: null, number: '98765 43', check: true },
    ],
    ['Mobile number 98765 43210', { name: null, phone: '+919876543210' }],
  ])('%s', async (said, expected) => {
    h.stt.text = said;
    h.text.intercept = () => {
      throw new ProviderError('transient', 'busy', 'busy');
    };
    try {
      expect(await operator.ok('POST', url, audio)).toMatchObject(expected);
    } finally {
      h.text.intercept = () => undefined;
    }
  });

  it('marks two different numbers or people; a few words are not a name when the model found none', async () => {
    const lead = { tenantId: '', userId: '' };
    const [u] = await h.ctx.db.system.select().from(users).where(eq(users.email, 'op1@leads.example.com'));
    Object.assign(lead, { tenantId: u!.tenantId, userId: u!.id });
    const say = (text: string, name: string | null, several = false) => {
      h.stt.text = text;
      h.text.intercept = (task) => (task === 'lead_name' ? { name, several } : undefined);
      return leadFromVoice(h.ctx, lead, { data: audio, mimeType: 'audio/webm' });
    };
    const two = await say('Ramesh 98765 43210, please write, Vikram 98250 12345', 'Ramesh', true);
    expect(two).toMatchObject({ phone: '+919876543210', check: true, several: ['number', 'name'] });
    // The same number said again is one number
    const again = await say('Ramesh 98765 43210, yes 98765 43210', 'Ramesh');
    expect(again).toMatchObject({ check: false });
    expect(again.several).toBeUndefined();
    expect(await say('Thank you', null)).toMatchObject({ name: null, phone: null, number: '' });
    // English digits in Gujarati spelling; the name of a business is not a person's
    expect(
      await say(
        'Company name is Shiv Industries, નંબર નાઇન એઇટ સેવન સિક્સ ફાઇવ ફોર થ્રી ટુ વન ઝીરો',
        'Shiv Industries',
      ),
    ).toMatchObject({ name: null, phone: '+919876543210' });
    // Eleven digits stay eleven, to be checked
    expect(await say('Ramesh, નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય બે', 'Ramesh')).toMatchObject({
      phone: null,
      number: '98765 432102',
      check: true,
    });
    expect(nameByPattern('Company name is Shiv Industries')).toBeNull();
    expect(nameByPattern('maru naam Ramesh Patel, company nu naam Shiv Industries')).toBe('Ramesh Patel');
    // Its own instructions repeated by speech-to-text: nobody said them
    const told = h.stt.calls.at(-1)!.about!;
    expect(told).toMatch(/trade fair/);
    expect(await say(told, 'Someone')).toMatchObject({ name: null, heard: '' });
    h.text.intercept = () => undefined;
  });

  it('takes the WAV clips of the page, and plays them', async () => {
    const wav = Buffer.alloc(44 + 32_000);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16_000, 24);
    wav.writeUInt32LE(32_000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(32_000, 40);
    h.stt.text = 'Naam Wav Test, number 9876512399';
    const [u] = await h.ctx.db.system.select().from(users).where(eq(users.email, 'op2@leads.example.com'));
    const who = { tenantId: u!.tenantId, userId: u!.id };
    const heard = await leadFromVoice(h.ctx, who, { data: wav, mimeType: 'audio/wav' });
    expect(h.stt.calls.at(-1)).toMatchObject({ mimeType: 'audio/wav', filename: 'lead.wav' });
    const { lead } = await operator2.ok('POST', '/api/leads', {
      name: heard.name,
      phone: heard.phone,
      source: 'voice',
      noteId: heard.noteId,
    });
    expect(lead.audio).toEqual({ durationSeconds: expect.any(Number) });
    const played = await operator2.raw('GET', `/api/leads/${lead.id}/audio`);
    expect(played.headers['content-type']).toMatch(/^audio\/wav/);
    await operator2.ok('DELETE', `/api/leads/${lead.id}`);
  });

  it('writes a name the model gave in Gujarati script in English letters', async () => {
    h.stt.text = 'મારું નામ રમેશ પટેલ છે, 98765 43210';
    h.text.intercept = (task) => (task === 'lead_name' ? { name: 'રમેશ પટેલ' } : undefined);
    expect(await operator.ok('POST', url, audio)).toMatchObject({
      name: 'Ramesh Patel',
      phone: '+919876543210',
    });
    h.text.intercept = () => undefined;
  });

  it('finds the name without the model when it is not available', async () => {
    h.stt.text = 'My name is Jignesh Desai and my number is 98250 44556';
    h.text.intercept = () => {
      throw new ProviderError('transient', 'busy', 'busy');
    };
    expect(await operator.ok('POST', url, audio)).toMatchObject({
      name: 'Jignesh Desai',
      phone: '+919825044556',
    });
    h.text.intercept = () => undefined;
  });

  it('says only that voice is not available when speech-to-text fails', async () => {
    const original = h.stt.transcribe.bind(h.stt);
    h.stt.transcribe = async () => {
      throw new ProviderError('config', 'No credit', 'insufficient_quota');
    };
    const res = await operator.raw('POST', url, audio);
    h.stt.transcribe = original;
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatchObject({
      code: 'VOICE_UNAVAILABLE',
      message: 'Voice is not available right now, please type.',
    });
    // The audio is kept, and goes with the lead the person types instead.
    const { noteId } = res.json().error.details;
    const { lead } = await operator.ok('POST', '/api/leads', {
      name: 'Typed After',
      phone: '9898011111',
      source: 'typed',
      noteId,
    });
    expect(lead.audio).not.toBeNull();
    expect(lead.heard).toBeNull();
    expect((await operator.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(200);
    expect(await operator.fails('POST', '/api/leads/voice?mimeType=text/plain', audio)).toMatchObject({
      status: 400,
    });
  });

  it('says the same without speech-to-text', async () => {
    const bare = await harness({}, { stt: null });
    try {
      const c = await Client.signUp(bare, 'NoVoice');
      expect(await c.fails('POST', url, audio)).toEqual({ status: 503, code: 'VOICE_UNAVAILABLE' });
      const wav = '/api/leads/voice?mimeType=audio%2Fwav';
      expect(await c.fails('POST', wav, audio)).toEqual({ status: 503, code: 'VOICE_UNAVAILABLE' });
      // Not audio at all: refused before anything is kept
      expect(await c.fails('POST', url, Buffer.alloc(2000, 1))).toMatchObject({ status: 400 });
    } finally {
      await bare.close();
    }
  });
});

describe('the audio of a voice lead', () => {
  const url = '/api/leads/voice?mimeType=' + encodeURIComponent('audio/webm;codecs=opus');
  const say = async (who: Client, phone: string) => {
    h.stt.text = `Maru naam Audio Test chhe, number ${phone}`;
    const heard = await who.ok('POST', url, webmAudio());
    const { lead } = await who.ok('POST', '/api/leads', {
      name: heard.name ?? '',
      phone: heard.phone,
      source: 'voice',
      noteId: heard.noteId,
    });
    return { lead, noteId: heard.noteId as string };
  };
  const note = async (id: string) =>
    (await h.ctx.db.system.select().from(leadVoiceNotes).where(eq(leadVoiceNotes.id, id)))[0];

  it('is kept privately with the lead, with what was heard', async () => {
    const { lead, noteId } = await say(operator, '9876500001');
    expect(lead.audio).toMatchObject({ durationSeconds: expect.any(Number) });
    expect(lead.heard).toContain('Audio Test');
    const stored = await note(noteId);
    expect(stored!.storageKey).toMatch(new RegExp(`/lead-notes/${noteId}$`));
    expect(stored!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    const res = await operator.raw('GET', `/api/leads/${lead.id}/audio`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^audio\/webm/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.rawPayload.equals(webmAudio())).toBe(true);
  });

  it('is played only by those who may see the lead', async () => {
    const { lead } = await say(operator, '9876500002');
    expect((await reviewer.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(200);
    expect((await admin.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(200);
    expect((await operator2.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(404);
    expect((await other.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(404);
    expect((await new Client(h).raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(401);
  });

  it('cannot be taken by another person for their lead', async () => {
    h.stt.text = 'Naam Someone, number 9876500003';
    const { noteId } = await operator.ok('POST', url, webmAudio());
    const { lead } = await operator2.ok('POST', '/api/leads', { name: 'X', phone: '9876500003', noteId });
    expect(lead.audio).toBeNull();
  });

  it('is deleted with the lead', async () => {
    const { lead, noteId } = await say(operator, '9876500004');
    const key = (await note(noteId))!.storageKey!;
    await operator.ok('DELETE', `/api/leads/${lead.id}`);
    expect(await note(noteId)).toBeUndefined();
    await expect(h.ctx.storage.get(key)).rejects.toThrow();
  });

  it('is deleted when its retention period is over; the lead stays', async () => {
    const { lead, noteId } = await say(operator, '9876500005');
    const key = (await note(noteId))!.storageKey!;
    await sweepVoiceNotes(h.ctx, new Date(Date.now() + 31 * 86_400_000));
    expect((await note(noteId))!.storageKey).toBeNull();
    await expect(h.ctx.storage.get(key)).rejects.toThrow();
    const [after] = await operator.ok('GET', '/api/leads?search=9876500005');
    expect(after).toMatchObject({ id: lead.id, audio: null });
    expect((await operator.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(404);
  });

  it('a note never saved as a lead is removed after a day', async () => {
    h.stt.text = 'Naam Nobody, number 9876500006';
    const { noteId } = await operator.ok('POST', url, webmAudio());
    await sweepVoiceNotes(h.ctx, new Date(Date.now() + 2 * 86_400_000));
    expect(await note(noteId)).toBeUndefined();
  });

  const recorded = (email: string) => recordedNote(email);
  it('a note left unsaved is discarded at once, only by the person who recorded it', async () => {
    const noteId = await recorded('op1@leads.example.com');
    const key = (await note(noteId))!.storageKey!;
    // Nobody else: not a colleague, not an administrator, not another organization, not a guest
    expect(await operator2.fails('DELETE', `/api/leads/voice/${noteId}`)).toMatchObject({ status: 403 });
    expect(await admin.fails('DELETE', `/api/leads/voice/${noteId}`)).toMatchObject({ status: 403 });
    expect(await other.fails('DELETE', `/api/leads/voice/${noteId}`)).toMatchObject({ status: 404 });
    expect((await new Client(h).raw('DELETE', `/api/leads/voice/${noteId}`)).statusCode).toBe(401);
    expect(await note(noteId)).toBeDefined();
    await operator.ok('DELETE', `/api/leads/voice/${noteId}`);
    expect(await note(noteId)).toBeUndefined();
    await expect(h.ctx.storage.get(key)).rejects.toThrow();
    // Gone: a second discard finds nothing, and a lead cannot take it any more
    expect(await operator.fails('DELETE', `/api/leads/voice/${noteId}`)).toMatchObject({ status: 404 });
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'C', phone: '9876500008', noteId });
    expect(lead.audio).toBeNull();
    expect(
      await operator.fails('DELETE', '/api/leads/voice/00000000-0000-4000-8000-000000000000'),
    ).toMatchObject({ status: 404 });
  });

  it('a note saved with a lead cannot be discarded that way', async () => {
    const noteId = await recorded('op1@leads.example.com');
    const { lead } = await operator.ok('POST', '/api/leads', { name: 'K', phone: '9876500009', noteId });
    expect(lead.audio).not.toBeNull();
    expect(await operator.fails('DELETE', `/api/leads/voice/${noteId}`)).toMatchObject({
      status: 409,
      code: 'NOTE_SAVED',
    });
    expect((await operator.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(200);
  });

  it('starting an interview leaves the audio with the lead', async () => {
    const { lead } = await say(operator, '9876500007');
    await operator.ok('POST', `/api/leads/${lead.id}/interview`);
    expect((await operator.raw('GET', `/api/leads/${lead.id}/audio`)).statusCode).toBe(200);
  });
});

describe('the Quick lead link', () => {
  const voiceUrl = (token: string) =>
    `/api/quick/${token}/voice?mimeType=` + encodeURIComponent('audio/webm;codecs=opus');
  const tokenOf = (url: string) => url.split('/q/')[1]!;

  it('is made, shown again, replaced and disabled by administrators only', async () => {
    expect(await admin.ok('GET', '/api/leads/quick-link')).toEqual({ link: null });
    for (const c of [operator, reviewer]) {
      expect(await c.fails('POST', '/api/leads/quick-link')).toMatchObject({ status: 403 });
      expect(await c.fails('GET', '/api/leads/quick-link')).toMatchObject({ status: 403 });
    }
    const first = await admin.ok('POST', '/api/leads/quick-link');
    expect(first.url).toMatch(/^http:\/\/[^/]+\/q\/[\w-]{43}$/);
    expect(await admin.ok('GET', '/api/leads/quick-link')).toEqual({ link: first });
    // Only a hash of the token is stored
    const rows = await h.ctx.db.system.select().from(quickLeadLinks);
    expect(JSON.stringify(rows)).not.toContain(tokenOf(first.url));
    const second = await admin.ok('POST', '/api/leads/quick-link');
    expect(second.url).not.toBe(first.url);
    // The old one: no longer active, at once
    expect(await new Client(h).fails('GET', `/api/quick/${tokenOf(first.url)}`)).toEqual({
      status: 410,
      code: 'LINK_NOT_ACTIVE',
    });
    expect(await new Client(h).ok('GET', `/api/quick/${tokenOf(second.url)}`)).toEqual({
      organization: 'Leads Org',
      voice: true,
    });
    await admin.ok('DELETE', '/api/leads/quick-link');
    expect(await admin.ok('GET', '/api/leads/quick-link')).toEqual({ link: null });
    expect(await new Client(h).fails('GET', `/api/quick/${tokenOf(second.url)}`)).toMatchObject({
      status: 410,
    });
    const actions = (await h.ctx.db.system.select().from(auditLogs)).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['lead_link.created', 'lead_link.rotated', 'lead_link.disabled']),
    );
  });

  it('a token that was never made says only that the link is not active', async () => {
    const guest = new Client(h);
    for (const token of ['x', 'a'.repeat(43), 'not a token at all']) {
      const res = await guest.raw('GET', `/api/quick/${encodeURIComponent(token)}`);
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toEqual({
        code: 'LINK_NOT_ACTIVE',
        message: 'This link is no longer active.',
      });
    }
    expect(
      await guest.fails('POST', `/api/quick/${'a'.repeat(43)}/leads`, { phone: '9876511111' }),
    ).toMatchObject({ status: 404 });
  });

  it('saves leads into its organization without signing in, and says nothing of other leads', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const token = tokenOf(url);
    const guest = new Client(h);
    // A number the organization has already: the answer is what was sent, not the lead saved before
    const res = await guest.raw('POST', `/api/quick/${token}/leads`, {
      name: 'someone new',
      phone: '+91 98250 12345',
      event: 'Rajkot Expo 2026',
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.json()).toEqual({
      id: expect.any(String),
      key: expect.any(String),
      name: 'Someone New',
      phone: '+919825012345',
      phoneAsHeard: '+91 98250 12345',
      phoneCheck: false,
    });
    const known = await admin.ok('GET', '/api/leads?search=9825012345');
    expect(res.body).not.toContain(known[0].id);
    expect(res.body).not.toMatch(/Kiran|duplicate|createdBy/);
    const fresh = await guest.ok('POST', `/api/quick/${token}/leads`, {
      name: 'Link Lead',
      phone: '9811122233',
      source: 'typed',
    });
    expect(fresh.name).toBe('Link Lead');
    // In its organization: administrators and reviewers see it, marked; operators see only their own
    const [saved] = await admin.ok('GET', '/api/leads?search=9811122233');
    expect(saved).toMatchObject({ name: 'Link Lead', viaLink: true, createdBy: null, source: 'typed' });
    expect(await reviewer.ok('GET', '/api/leads?search=9811122233')).toHaveLength(1);
    expect(await operator.ok('GET', '/api/leads?search=9811122233')).toEqual([]);
    expect(await other.ok('GET', '/api/leads?search=9811122233')).toEqual([]);
    const created = (await h.ctx.db.system.select().from(auditLogs)).filter(
      (a) => a.action === 'lead.created' && a.metadata.viaLink === true,
    );
    expect(created.length).toBeGreaterThan(0);
    expect(JSON.stringify(created)).not.toMatch(/Link Lead|98111/);
  });

  it('keeps the voice note with the lead said through it; only its own notes', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const token = tokenOf(url);
    const guest = new Client(h);
    h.stt.text = 'Maru naam Link Voice chhe, number 9811100001';
    const heard = await guest.ok('POST', voiceUrl(token), webmAudio());
    expect(heard).toMatchObject({ name: 'Link Voice', phone: '+919811100001' });
    const [stored] = await h.ctx.db.system
      .select()
      .from(leadVoiceNotes)
      .where(eq(leadVoiceNotes.id, heard.noteId));
    expect(stored).toMatchObject({ createdBy: null });
    expect(stored!.linkId).toBeTruthy();
    // A signed-in person cannot take or discard it, nor can the link take theirs
    expect(await operator.fails('DELETE', `/api/leads/voice/${heard.noteId}`)).toMatchObject({ status: 403 });
    const mine = await recordedNote('op1@leads.example.com');
    expect(await guest.fails('DELETE', `/api/quick/${token}/voice/${mine}`)).toMatchObject({ status: 404 });
    const taken = await guest.ok('POST', `/api/quick/${token}/leads`, {
      name: 'X',
      phone: '9811100009',
      noteId: mine,
    });
    expect(taken.name).toBe('X');
    expect((await admin.ok('GET', '/api/leads?search=9811100009'))[0].audio).toBeNull();
    await guest.ok('POST', `/api/quick/${token}/leads`, {
      name: heard.name,
      phone: heard.phone,
      source: 'voice',
      noteId: heard.noteId,
    });
    // Sent again because no answer came: one lead, and the answer says nothing of it
    await guest.ok('POST', `/api/quick/${token}/leads`, {
      name: heard.name,
      phone: heard.phone,
      source: 'voice',
      noteId: heard.noteId,
    });
    // Saved by itself with a doubt: marked
    const doubt = await guest.ok('POST', `/api/quick/${token}/leads`, {
      name: '',
      phone: '98111 00071',
      source: 'voice',
      check: true,
    });
    expect(doubt).toEqual({
      id: expect.any(String),
      key: expect.any(String),
      name: '',
      phone: '+919811100071',
      phoneAsHeard: '98111 00071',
      phoneCheck: true,
    });
    expect((await admin.ok('GET', '/api/leads?search=9811100071'))[0].phoneCheck).toBe(true);
    const [lead, ...more] = await admin.ok('GET', '/api/leads?search=9811100001');
    expect(more).toEqual([]);
    expect(lead).toMatchObject({ viaLink: true, source: 'voice', audio: expect.any(Object) });
    // Discarding a note of its own, not yet saved
    h.stt.text = 'Naam Gone, number 9811100002';
    const gone = await guest.ok('POST', voiceUrl(token), webmAudio());
    await guest.ok('DELETE', `/api/quick/${token}/voice/${gone.noteId}`);
    const [after] = await h.ctx.db.system
      .select()
      .from(leadVoiceNotes)
      .where(eq(leadVoiceNotes.id, gone.noteId));
    expect(after).toBeUndefined();
  });

  it('a field no person fills saves nothing', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const res = await new Client(h).raw('POST', `/api/quick/${tokenOf(url)}/leads`, {
      name: 'Bot',
      phone: '9811177777',
      website: 'http://spam.example',
    });
    expect(res.statusCode).toBe(201);
    expect(await admin.ok('GET', '/api/leads?search=9811177777')).toEqual([]);
  });

  it('still needs the application header like every other change', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const res = await h.app.inject({
      method: 'POST',
      url: `/api/quick/${tokenOf(url)}/leads`,
      payload: { phone: '9811188888' },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('the Quick lead link, limits', () => {
  it('voice through the link stops at the daily limit; saves are limited per address', async () => {
    const small = await harness({ QUICK_LEAD_DAILY_VOICE_LIMIT: '2' });
    try {
      const boss = await Client.signUp(small, 'Capped');
      const { url } = await boss.ok('POST', '/api/leads/quick-link');
      const token = url.split('/q/')[1]!;
      const guest = new Client(small);
      const voice = `/api/quick/${token}/voice?mimeType=` + encodeURIComponent('audio/webm;codecs=opus');
      small.stt.text = 'Naam Cap, number 9811100003';
      const first = await guest.ok('POST', voice, webmAudio());
      // Discarding does not give the clip back
      await guest.ok('DELETE', `/api/quick/${token}/voice/${first.noteId}`);
      await guest.ok('POST', voice, webmAudio());
      const calls = small.stt.calls.length;
      expect(await guest.fails('POST', voice, webmAudio())).toEqual({ status: 429, code: 'VOICE_LIMIT' });
      expect(small.stt.calls.length).toBe(calls);
      // Saves: sixty a minute from one address, for several phones on one Wi-Fi
      const codes: number[] = [];
      for (let i = 0; i < 61; i++) {
        codes.push(
          (
            await guest.raw('POST', `/api/quick/${token}/leads`, {
              phone: `98111${String(i).padStart(5, '0')}`,
            })
          ).statusCode,
        );
      }
      expect(codes.slice(0, 60).every((c) => c === 201)).toBe(true);
      expect(codes[60]).toBe(429);
    } finally {
      await small.close();
    }
  });
});

describe('a device that opened the Quick lead link', () => {
  const tokenOf = (url: string) => url.split('/q/')[1]!;
  const cookies = (res: { headers: Record<string, unknown> }) =>
    [res.headers['set-cookie'] ?? []].flat().map(String);
  const deviceSetCookie = (res: { headers: Record<string, unknown> }) =>
    cookies(res).find((c) => c.startsWith('kenyx_ql='));
  /** Opens the link as a fresh browser would; the device's client, with only its cookie */
  const openOn = async (url: string, harnessOf = h) => {
    const res = await new Client(harnessOf).raw('GET', `/api/quick/${tokenOf(url)}`);
    expect(res.statusCode).toBe(200);
    return new Client(harnessOf, deviceSetCookie(res)!.split(';')[0]);
  };
  const remembered = async () =>
    (await h.ctx.db.system.select().from(auditLogs)).filter(
      (a) => a.action === 'quick_link.device_remembered',
    );

  it('is remembered only by a working link, with an httpOnly cookie that names the link, not the token', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const before = (await remembered()).length;
    const res = await new Client(h).raw('GET', `/api/quick/${tokenOf(url)}`);
    const set = deviceSetCookie(res)!;
    expect(set).toMatch(/^kenyx_ql=v1\.[0-9a-f-]{36}\.\d+\.[\w-]{43};/);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Lax');
    expect(set).toContain('Path=/');
    expect(set).toContain(`Max-Age=${30 * 86_400}`);
    // Secure over https only (production), like the session cookie
    expect(set).not.toContain('Secure');
    expect(set).not.toContain(tokenOf(url));
    expect(res.headers['cache-control']).toBe('private, no-store');
    // The audit trail: once per device, naming the link and nothing else
    const device = new Client(h, set.split(';')[0]);
    await device.ok('GET', `/api/quick/${tokenOf(url)}`);
    const logged = await remembered();
    expect(logged.length).toBe(before + 1);
    expect(logged.at(-1)).toMatchObject({ actorUserId: null, resourceType: 'quick_lead_link', metadata: {} });
    // A token that does not work never sets it
    for (const token of ['a'.repeat(43), 'x']) {
      expect(deviceSetCookie(await new Client(h).raw('GET', `/api/quick/${token}`))).toBeUndefined();
    }
    await admin.ok('POST', '/api/leads/quick-link');
    const old = await new Client(h).raw('GET', `/api/quick/${tokenOf(url)}`);
    expect(old.statusCode).toBe(410);
    expect(deviceSetCookie(old)).toBeUndefined();
  });

  it('saves through the cookie with the same answers as the link; nothing without it', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const info = await device.raw('GET', '/api/quick/device');
    expect(info.statusCode).toBe(200);
    expect(info.json()).toEqual({ organization: 'Leads Org', voice: true });
    expect(info.headers['cache-control']).toBe('private, no-store');
    expect(info.headers['x-robots-tag']).toBe('noindex, nofollow');
    const res = await device.raw('POST', '/api/quick/device/leads', {
      name: 'device lead',
      phone: '9811144401',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(String),
      key: expect.any(String),
      name: 'Device Lead',
      phone: '+919811144401',
      phoneAsHeard: '9811144401',
      phoneCheck: false,
    });
    expect(res.headers['cache-control']).toBe('private, no-store');
    const [saved] = await admin.ok('GET', '/api/leads?search=9811144401');
    expect(saved).toMatchObject({ name: 'Device Lead', viaLink: true, createdBy: null });
    expect(await other.ok('GET', '/api/leads?search=9811144401')).toEqual([]);
    // A number already known: only what was sent comes back
    const again = await device.raw('POST', '/api/quick/device/leads', { name: 'x', phone: '9811144401' });
    expect(again.body).not.toContain(saved.id);
    expect(again.body).not.toMatch(/Device Lead|duplicate|createdBy/);
    // Voice, and discarding its own note
    h.stt.text = 'Naam Device Voice, number 9811144402';
    const heard = await device.ok(
      'POST',
      '/api/quick/device/voice?mimeType=' + encodeURIComponent('audio/webm;codecs=opus'),
      webmAudio(),
    );
    expect(heard).toMatchObject({ name: 'Device Voice', phone: '+919811144402' });
    await device.ok('DELETE', `/api/quick/device/voice/${heard.noteId}`);
    // The hidden field: nothing saved
    await device.ok('POST', '/api/quick/device/leads', { phone: '9811144403', website: 'spam' });
    expect(await admin.ok('GET', '/api/leads?search=9811144403')).toEqual([]);
    // Without the cookie: 401, nothing saved, nothing said
    const guest = new Client(h);
    for (const [method, path, body] of [
      ['GET', '/api/quick/device', undefined],
      ['POST', '/api/quick/device/leads', { phone: '9811144404' }],
      ['POST', '/api/quick/device/voice?mimeType=audio%2Fwebm', webmAudio()],
      ['DELETE', `/api/quick/device/voice/${randomUUID()}`, undefined],
    ] as const) {
      expect(await guest.fails(method, path, body)).toEqual({ status: 401, code: 'DEVICE_NOT_REMEMBERED' });
    }
    expect(await admin.ok('GET', '/api/leads?search=9811144404')).toEqual([]);
  });

  it('corrects and deletes its own lead through the cookie, with only the name or only the number', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const saved = '/api/quick/device/saved';
    const own = await device.ok('POST', '/api/quick/device/leads', { name: 'Cookie', phone: '9811144461' });
    const named = await device.ok('PATCH', saved, { key: own.key, name: 'Only Name' });
    expect(named).toMatchObject({ name: 'Only Name', phone: '+919811144461' });
    const moved = await device.ok('PATCH', saved, { key: named.key, phone: '9811144462' });
    expect(moved).toMatchObject({ name: 'Only Name', phone: '+919811144462' });
    expect((await device.ok('POST', saved, { keys: [moved.key] })).leads).toMatchObject([
      { name: 'Only Name', phone: '+919811144462' },
    ]);
    // The key without the cookie opens nothing
    expect(await new Client(h).fails('PATCH', saved, { key: moved.key, name: 'X' })).toMatchObject({
      status: 401,
    });
    await device.ok('POST', `${saved}/delete`, { key: moved.key });
    expect(await admin.ok('GET', '/api/leads?search=9811144462')).toEqual([]);
  });

  it('a cookie that is forged, of another link or expired opens nothing and is cleared', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const value = (device as unknown as { cookie: string }).cookie.split('=')[1]!;
    const [, linkId, expires] = value.split('.');
    for (const forged of [
      `v1.${randomUUID()}.${expires}.${value.split('.')[3]}`,
      `v1.${linkId}.${Number(expires) + 1}.${value.split('.')[3]}`,
      `v1.${linkId}.${expires}.${'A'.repeat(43)}`,
      deviceCookie(h.ctx, linkId!, Date.now() - 31 * 86_400_000).value,
      'nonsense',
    ]) {
      const res = await new Client(h, `kenyx_ql=${forged}`).raw('GET', '/api/quick/device');
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('LINK_NOT_ACTIVE');
      expect(deviceSetCookie(res)).toMatch(/^kenyx_ql=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/);
    }
  });

  it('stops at once when the link is rotated or disabled', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    await device.ok('GET', '/api/quick/device');
    const { url: next } = await admin.ok('POST', '/api/leads/quick-link');
    const rotated = await device.raw('POST', '/api/quick/device/leads', { phone: '9811144405' });
    expect(rotated.statusCode).toBe(410);
    expect(deviceSetCookie(rotated)).toMatch(/^kenyx_ql=;/);
    expect(await device.fails('GET', '/api/quick/device')).toEqual({ status: 410, code: 'LINK_NOT_ACTIVE' });
    expect(await admin.ok('GET', '/api/leads?search=9811144405')).toEqual([]);
    // Opening the new link remembers the device again; disabling stops it
    const again = await openOn(next);
    await again.ok('GET', '/api/quick/device');
    await admin.ok('DELETE', '/api/leads/quick-link');
    expect(await again.fails('GET', '/api/quick/device')).toEqual({ status: 410, code: 'LINK_NOT_ACTIVE' });
    expect(await again.fails('POST', '/api/quick/device/leads', { phone: '9811144406' })).toMatchObject({
      status: 410,
    });
  });

  it('forgetting the device removes only the cookie, and needs the application header', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const forged = await h.app.inject({ method: 'DELETE', url: '/api/quick/device' });
    expect(forged.statusCode).toBe(403);
    const res = await device.raw('DELETE', '/api/quick/device');
    expect(res.statusCode).toBe(200);
    expect(deviceSetCookie(res)).toMatch(/^kenyx_ql=;/);
    // The link itself keeps working
    expect((await new Client(h).raw('GET', `/api/quick/${tokenOf(url)}`)).statusCode).toBe(200);
  });

  it('still needs the application header like every other change', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const cookie = (device as unknown as { cookie: string }).cookie;
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/quick/device/leads',
      headers: { cookie },
      payload: { phone: '9811144407' },
    });
    expect(res.statusCode).toBe(403);
    const foreign = await h.app.inject({
      method: 'POST',
      url: '/api/quick/device/leads',
      headers: { cookie, 'x-kenyx-request': '1', origin: 'https://evil.example' },
      payload: { phone: '9811144407' },
    });
    expect(foreign.statusCode).toBe(403);
    expect(await admin.ok('GET', '/api/leads?search=9811144407')).toEqual([]);
  });

  it('a session comes first: a signed-in person with the cookie saves as themselves', async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const device = await openOn(url);
    const email = 'both@leads.example.com';
    await admin.ok('POST', '/api/admin/users', {
      name: 'Both Ways',
      email,
      password: 'another long password',
      role: 'OPERATOR',
    });
    const login = await new Client(h).raw('POST', '/api/auth/login', {
      email,
      password: 'another long password',
    });
    const session = cookies(login)
      .find((c) => c.startsWith('kenyx_session='))!
      .split(';')[0];
    const both = new Client(h, `${session}; ${(device as unknown as { cookie: string }).cookie}`);
    expect(await both.ok('GET', '/api/auth/me')).toMatchObject({ email });
    const { lead } = await both.ok('POST', '/api/leads', { name: 'Session Lead', phone: '9811144408' });
    expect(lead).toMatchObject({ createdBy: 'Both Ways', viaLink: false });
  });
});

describe('correcting and deleting a saved lead', () => {
  const make = async (c: Client, name: string, phone: string) =>
    (await c.ok('POST', '/api/leads', { name, phone })).lead;

  it('changes the name and number; a corrected number is no longer marked', async () => {
    const lead = await make(operator, 'Wrong Name', '98111 5550');
    expect(lead).toMatchObject({ phone: null, phoneCheck: true });
    const named = await operator.ok('PATCH', `/api/leads/${lead.id}`, { name: 'right   NAME' });
    expect(named).toMatchObject({ name: 'Right Name', phone: null, phoneCheck: true, status: 'new' });
    const fixed = await operator.ok('PATCH', `/api/leads/${lead.id}`, { phone: '98111 55501' });
    expect(fixed).toMatchObject({ name: 'Right Name', phone: '+919811155501', phoneCheck: false });
    // The status alone, as the Leads page sends it, leaves both
    expect(await operator.ok('PATCH', `/api/leads/${lead.id}`, { status: 'contacted' })).toMatchObject({
      name: 'Right Name',
      phone: '+919811155501',
      status: 'contacted',
    });
    const logged = (await h.ctx.db.system.select().from(auditLogs)).filter(
      (a) => a.action === 'lead.edited' && a.resourceId === lead.id,
    );
    expect(logged).toHaveLength(2);
    expect(JSON.stringify(logged)).not.toMatch(/Right|98111/);
  });

  it('refuses a number that is not complete, or that another lead has', async () => {
    const first = await make(operator, 'First', '9811155511');
    const second = await make(operator, 'Second', '9811155512');
    const at = `/api/leads/${second.id}`;
    expect(await operator.fails('PATCH', at, { phone: '98111' })).toEqual({
      status: 400,
      code: 'PHONE_INVALID',
    });
    expect(await operator.fails('PATCH', at, { name: 'Changed', phone: '9811155511' })).toEqual({
      status: 409,
      code: 'PHONE_TAKEN',
    });
    const rows = await operator.ok('GET', '/api/leads?search=98111555');
    expect(rows.find((l: { id: string }) => l.id === second.id)).toMatchObject({ name: 'Second' });
    expect(rows.find((l: { id: string }) => l.id === first.id)).toMatchObject({ phone: '+919811155511' });
  });

  it('only for those who see the lead; the latest few can be asked for', async () => {
    const lead = await make(operator, 'Mine', '9811155521');
    expect(await operator2.fails('PATCH', `/api/leads/${lead.id}`, { name: 'X' })).toMatchObject({
      status: 404,
    });
    expect(await other.fails('PATCH', `/api/leads/${lead.id}`, { name: 'X' })).toMatchObject({ status: 404 });
    expect(await admin.ok('PATCH', `/api/leads/${lead.id}`, { name: 'By Admin' })).toMatchObject({
      name: 'By Admin',
    });
    const latest = await operator.ok('GET', '/api/leads?limit=2');
    expect(latest).toHaveLength(2);
    expect(latest[0].id).toBe(lead.id);
  });
});

describe('the leads a device saved through the link', () => {
  let at: string;
  let guest: Client;
  /** Another phone with the same link */
  let second: Client;
  type Own = { id: string; key: string; name: string; phone: string | null; phoneCheck: boolean };
  const open = async () => {
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    at = `/api/quick/${url.split('/q/')[1]}`;
    guest = new Client(h);
    second = new Client(h);
  };
  const add = (c: Client, name: string, phone: string, more = {}): Promise<Own> =>
    c.ok('POST', `${at}/leads`, { name, phone, ...more });
  const listed = async (c: Client, keys: string[]): Promise<Own[]> =>
    (await c.ok('POST', `${at}/saved`, { keys })).leads;
  const inDb = (phone: string) => admin.ok('GET', `/api/leads?search=${phone}`);
  beforeAll(open);

  it('are listed, corrected and deleted by the key only that device has', async () => {
    const a = await add(guest, 'Own One', '9811166601');
    const b = await add(guest, 'Own Two', '98111 6660', { source: 'voice' });
    const rows = await listed(guest, [b.key, a.key]);
    expect(rows.map((r) => [r.id, r.name, r.phoneCheck])).toEqual([
      [b.id, 'Own Two', true],
      [a.id, 'Own One', false],
    ]);
    const fixed = await guest.ok('PATCH', `${at}/saved`, {
      key: b.key,
      name: 'own second',
      phone: '98111 66602',
    });
    expect(fixed).toMatchObject({ id: b.id, name: 'Own Second', phone: '+919811166602', phoneCheck: false });
    expect((await inDb('9811166602'))[0]).toMatchObject({ name: 'Own Second', phoneCheck: false });
    expect(await guest.fails('PATCH', `${at}/saved`, { key: b.key, phone: '98111' })).toEqual({
      status: 400,
      code: 'PHONE_INVALID',
    });
    await guest.ok('POST', `${at}/saved/delete`, { key: a.key });
    expect(await inDb('9811166601')).toEqual([]);
    expect(await listed(guest, [b.key, a.key])).toHaveLength(1);
    const logged = (await h.ctx.db.system.select().from(auditLogs)).filter(
      (x) => ['lead.edited', 'lead.deleted'].includes(x.action) && x.metadata.viaLink,
    );
    expect(logged.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(logged)).not.toMatch(/Own|98111/);
  });

  it('are out of reach for another device with the same link', async () => {
    const mine = await add(guest, 'Secret Person', '9811166611');
    const [row] = await inDb('9811166611');
    expect(await listed(second, [])).toEqual([]);
    const other = await add(second, 'Other Phone', '9811166612');
    // What it can know or guess opens nothing: the ids, its own key, a changed one
    const changed = `${mine.key.slice(0, 60)}${mine.key[60] === 'A' ? 'B' : 'A'}${mine.key.slice(61)}`;
    for (const key of [row.id, mine.id, changed, other.key.slice(0, 40) + mine.key.slice(40), 'x']) {
      expect(await listed(second, [key])).toEqual([]);
      expect(await second.fails('PATCH', `${at}/saved`, { key, name: 'Taken' })).toMatchObject({
        status: 404,
      });
      expect(await second.fails('POST', `${at}/saved/delete`, { key })).toMatchObject({ status: 404 });
    }
    // The key says nothing to who reads it
    expect(Buffer.from(mine.key, 'base64url').toString('latin1')).not.toMatch(/Secret|98111/);
    expect((await inDb('9811166611'))[0]).toMatchObject({ name: 'Secret Person' });
  });

  it('a number somebody saved before: that lead is not read, changed or deleted, nor is it said', async () => {
    await admin.ok('POST', '/api/leads', { name: 'Team Lead', phone: '9811166621' });
    const fresh = await add(guest, 'Fresh', '9811166622');
    const ghost = await add(guest, 'Guess', '9811166621');
    // Nothing tells the two answers apart
    expect(Object.keys(ghost)).toEqual(Object.keys(fresh));
    expect(ghost.key).toHaveLength(fresh.key.length);
    const [shown] = await listed(guest, [ghost.key]);
    expect(shown).toMatchObject({ id: ghost.id, name: 'Guess', phone: '+919811166621' });
    // … also not how the number is written back
    const [plain, taken] = [await add(guest, 'A', '098111-66625'), await add(guest, 'B', '098111-66621')];
    for (const r of await listed(guest, [plain.key, taken.key])) {
      expect(r).toMatchObject({ phoneAsHeard: expect.stringMatching(/^098111-6662\d$/) });
    }
    const renamed = await guest.ok('PATCH', `${at}/saved`, { key: shown!.key, name: 'Renamed' });
    expect(renamed).toMatchObject({ id: ghost.id, name: 'Renamed' });
    await guest.ok('POST', `${at}/saved/delete`, { key: renamed.key });
    expect(await inDb('9811166621')).toMatchObject([{ name: 'Team Lead', viaLink: false }]);
    // With another number it is a lead of this device
    const moved = await guest.ok('PATCH', `${at}/saved`, { key: ghost.key, phone: '9811166623' });
    expect(moved).toMatchObject({ id: ghost.id, name: 'Guess', phone: '+919811166623' });
    expect(await inDb('9811166623')).toMatchObject([{ name: 'Guess', viaLink: true }]);
    expect(await inDb('9811166621')).toHaveLength(1);
  });

  it('corrected to a number another lead has: kept for the team to check, without saying so', async () => {
    const own = await add(guest, 'Corrected', '9811166631');
    const now = await guest.ok('PATCH', `${at}/saved`, { key: own.key, phone: '9811166621' });
    expect(now).toMatchObject({ id: own.id, phone: '+919811166621', phoneCheck: false });
    expect(await listed(guest, [now.key])).toMatchObject([{ phone: '+919811166621', phoneCheck: false }]);
    const rows = await inDb('Corrected');
    expect(rows).toMatchObject([{ phone: null, phoneAsHeard: '9811166621', phoneCheck: true }]);
    expect((await inDb('Team Lead'))[0]).toMatchObject({ phone: '+919811166621' });
  });

  it('the same number twice on this device is one row, the one that opens the lead', async () => {
    const one = await add(guest, 'Twice', '9811166641');
    const two = await add(guest, 'Twice', '9811166641');
    const rows = await listed(guest, [two.key, one.key]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(one.id);
    await guest.ok('POST', `${at}/saved/delete`, { key: rows[0]!.key });
    expect(await inDb('9811166641')).toEqual([]);
  });

  it('is left to the team once they work on it', async () => {
    const own = await add(guest, 'Called', '9811166651');
    const [row] = await inDb('9811166651');
    await admin.ok('PATCH', `/api/leads/${row.id}`, { status: 'contacted' });
    for (const [method, path] of [
      ['PATCH', `${at}/saved`],
      ['POST', `${at}/saved/delete`],
    ] as const) {
      expect(await guest.fails(method, path, { key: own.key })).toEqual({
        status: 409,
        code: 'LEAD_IN_WORK',
      });
    }
    expect(await inDb('9811166651')).toHaveLength(1);
  });

  it('ends when the link is replaced or disabled, also for a device that opens the new one', async () => {
    const own = await add(guest, 'Before', '9811166661');
    const old = at;
    await open();
    expect(await guest.fails('POST', `${old}/saved`, { keys: [own.key] })).toMatchObject({ status: 410 });
    expect(await listed(guest, [own.key])).toEqual([]);
    expect(await guest.fails('PATCH', `${at}/saved`, { key: own.key, name: 'X' })).toMatchObject({
      status: 404,
    });
    await admin.ok('DELETE', '/api/leads/quick-link');
    expect(await guest.fails('POST', `${at}/saved/delete`, { key: own.key })).toMatchObject({ status: 410 });
    expect(await inDb('9811166661')).toHaveLength(1);
    expect(await new Client(h).fails('POST', '/api/quick/device/saved', { keys: [] })).toMatchObject({
      status: 401,
    });
  });
});

describe('a remembered device, limits', () => {
  it('shares the per-address limits, the per-link limits and the daily voice cap with the link', async () => {
    const small = await harness({ QUICK_LEAD_DAILY_VOICE_LIMIT: '2' });
    try {
      const boss = await Client.signUp(small, 'DeviceCap');
      const { url } = await boss.ok('POST', '/api/leads/quick-link');
      const token = url.split('/q/')[1]!;
      const opened = await new Client(small).raw('GET', `/api/quick/${token}`);
      const device = new Client(
        small,
        [opened.headers['set-cookie']]
          .flat()
          .map(String)
          .find((c) => c.startsWith('kenyx_ql='))!
          .split(';')[0],
      );
      const mime = '?mimeType=' + encodeURIComponent('audio/webm;codecs=opus');
      small.stt.text = 'Naam Cap, number 9811100003';
      await device.ok('POST', `/api/quick/${token}/voice${mime}`, webmAudio());
      await device.ok('POST', `/api/quick/device/voice${mime}`, webmAudio());
      const calls = small.stt.calls.length;
      expect(await device.fails('POST', `/api/quick/device/voice${mime}`, webmAudio())).toEqual({
        status: 429,
        code: 'VOICE_LIMIT',
      });
      expect(small.stt.calls.length).toBe(calls);
      // Saves: sixty a minute from one address, through the token and the cookie together
      const codes: number[] = [];
      for (let i = 0; i < 60; i++) {
        const path = i % 2 ? '/api/quick/device/leads' : `/api/quick/${token}/leads`;
        codes.push(
          (await device.raw('POST', path, { phone: `98112${String(i).padStart(5, '0')}` })).statusCode,
        );
      }
      expect(codes.every((c) => c === 201)).toBe(true);
      expect(await device.fails('POST', '/api/quick/device/leads', { phone: '9811299999' })).toEqual({
        status: 429,
        code: 'RATE_LIMITED',
      });
      expect(await device.fails('POST', `/api/quick/${token}/leads`, { phone: '9811299998' })).toEqual({
        status: 429,
        code: 'RATE_LIMITED',
      });
    } finally {
      await small.close();
    }
  });
});

describe('the note of a lead', () => {
  const post = (who: Client, body: object) => who.ok('POST', '/api/leads', body);

  it('is saved tidied, with its lines; optional; blank is none', async () => {
    const { lead } = await post(operator, {
      name: 'Noted',
      phone: '9000100001',
      note: '  Wants a catalogue\r\nCall after 6 pm\u0000 \n ',
    });
    expect(lead.note).toBe('Wants a catalogue\nCall after 6 pm');
    for (const [phone, more] of [
      ['9000100002', {}],
      ['9000100003', { note: ' \n ' }],
      ['9000100004', { note: null }],
    ] as const) {
      expect((await post(operator, { name: 'Plain', phone, ...more })).lead.note).toBeNull();
    }
  });

  it('is refused past 500 characters, and nothing is saved', async () => {
    const at = { name: 'Long', phone: '9000100005' };
    expect(await operator.fails('POST', '/api/leads', { ...at, note: 'x'.repeat(501) })).toMatchObject({
      status: 400,
    });
    expect(await operator.ok('GET', '/api/leads?search=9000100005')).toEqual([]);
    // The space around it does not count
    const { lead } = await post(operator, { ...at, note: ` ${'x'.repeat(500)} ` });
    expect(lead.note).toHaveLength(500);
  });

  it('of a number saved again goes under the one before, once, within a limit', async () => {
    const at = { name: 'Again', phone: '9000100006' };
    await post(operator, at);
    expect((await post(operator, { ...at, note: 'First' })).lead.note).toBe('First');
    const both = await post(operator, { ...at, note: 'Second' });
    expect(both).toMatchObject({ duplicate: true, lead: { note: 'First\nSecond' } });
    expect((await post(operator, { ...at, note: ' First ' })).lead.note).toBe('First\nSecond');
    expect((await post(operator, at)).lead.note).toBe('First\nSecond');
    // Part of a word that is there is not the same text
    expect((await post(operator, { ...at, note: 'Sec' })).lead.note).toBe('First\nSecond\nSec');
    let note = '';
    for (const c of 'abcde') note = (await post(operator, { ...at, note: c.repeat(500) })).lead.note;
    expect(note).toHaveLength(2000);
    expect(note.startsWith('First\nSecond\nSec\naaa')).toBe(true);
  });

  it('of a voice note sent twice is there once; the same digits said again add theirs', async () => {
    const noteId = await recordedNote('op1@leads.example.com');
    const sent = { name: 'Twice', phone: '9000100007', source: 'voice', noteId, note: 'Red banner' };
    await post(operator, sent);
    expect((await post(operator, sent)).lead.note).toBe('Red banner');
    const half = { name: 'Half', phone: '90001 000', source: 'voice', check: true };
    await post(operator, { ...half, note: 'One' });
    expect(await post(operator, { ...half, note: 'Two' })).toMatchObject({
      duplicate: true,
      lead: { note: 'One\nTwo' },
    });
  });

  it('of somebody else’s lead is added to, but not shown to an operator who only knows the number', async () => {
    const at = { name: 'Shared', phone: '9000100008' };
    await post(operator, { ...at, note: 'Private remark' });
    const again = await post(operator2, { ...at, note: 'Came again' });
    expect(again).toMatchObject({ duplicate: true, lead: { note: null } });
    const [seen] = await admin.ok('GET', '/api/leads?search=9000100008');
    expect(seen.note).toBe('Private remark\nCame again');
  });

  it('is added, changed and cleared by those who may change the lead', async () => {
    const { lead } = await post(operator, { name: 'Edited', phone: '9000100009' });
    const url = `/api/leads/${lead.id}`;
    expect((await operator.ok('PATCH', url, { note: ' Asked for a price ' })).note).toBe('Asked for a price');
    // Longer than one note: several were added one under the other
    expect((await reviewer.ok('PATCH', url, { note: 'y'.repeat(2000) })).note).toHaveLength(2000);
    expect(await admin.fails('PATCH', url, { note: 'y'.repeat(2001) })).toMatchObject({ status: 400 });
    // Something else changed leaves it
    expect((await admin.ok('PATCH', url, { status: 'contacted' })).note).toHaveLength(2000);
    for (const who of [operator2, other]) {
      expect(await who.fails('PATCH', url, { note: 'Mine' })).toMatchObject({ status: 404 });
    }
    expect((await admin.ok('PATCH', url, { note: '  ' })).note).toBeNull();
  });

  it('is found by the search, and is in the CSV, safe for spreadsheets', async () => {
    const formulas = ['=1+1', '+1+cmd|x', '-2+3', '@SUM(A1)'];
    for (const [i, f] of formulas.entries()) {
      await post(operator, { name: 'Sheet', phone: `900010002${i}`, note: f });
    }
    await post(operator, { name: 'Sheet', phone: '9000100030', note: 'Says "yes", maybe\nsecond line' });
    const found = await operator.ok('GET', '/api/leads?search=SECOND%20LINE');
    expect(found.map((l: { phone: string }) => l.phone)).toEqual(['+919000100030']);
    const { body } = await operator.raw('GET', '/api/leads/export.csv?search=Sheet');
    const rows = body.split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatch(/,Note$/);
    for (const f of formulas)
      expect(
        rows.some((r) => r.endsWith(`,'${f}`)),
        f,
      ).toBe(true);
    expect(rows.some((r) => r.endsWith(',"Says ""yes"", maybe\nsecond line"'))).toBe(true);
  });

  it('is taken through the link and the device, which are never told what was there', async () => {
    // Its own server: the others have used up the links an address may make in a minute
    const own = await harness();
    const admin = await Client.signUp(own, 'Stall');
    const { url } = await admin.ok('POST', '/api/leads/quick-link');
    const token = url.split('/q/')[1];
    const opened = await new Client(own).raw('GET', `/api/quick/${token}`);
    const visitor = Client.fromSetCookie(own, opened.headers['set-cookie']);
    await post(admin, { name: 'Known', phone: '9000100010', note: 'Secret remark' });
    for (const [i, base] of [`/api/quick/${token}`, '/api/quick/device'].entries()) {
      const fresh = await visitor.raw('POST', `${base}/leads`, {
        name: 'Fresh',
        phone: `900010004${i}`,
        note: ' From the stall ',
      });
      const known = await visitor.raw('POST', `${base}/leads`, {
        name: 'Known',
        phone: '9000100010',
        note: `Visit ${i}`,
      });
      // The same answer for both: neither the note nor that there was one
      expect([fresh.statusCode, known.statusCode]).toEqual([201, 201]);
      expect(Object.keys(known.json())).toEqual(Object.keys(fresh.json()));
      expect(known.json().key).toHaveLength(fresh.json().key.length);
      expect(known.body + fresh.body).not.toMatch(/note|remark|Visit|stall/i);
      const saved = await visitor.raw('POST', `${base}/saved`, {
        keys: [fresh.json().key, known.json().key],
      });
      expect(saved.body).not.toMatch(/note|remark|Visit|stall/i);
      expect(
        await visitor.fails('POST', `${base}/leads`, { phone: '9000100050', note: 'x'.repeat(501) }),
      ).toMatchObject({ status: 400 });
      const [lead] = await admin.ok('GET', `/api/leads?search=900010004${i}`);
      expect(lead).toMatchObject({ note: 'From the stall', viaLink: true });
    }
    const [lead] = await admin.ok('GET', '/api/leads?search=9000100010');
    expect(lead.note).toBe('Secret remark\nVisit 0\nVisit 1');
    const audited = await own.ctx.db.system.select().from(auditLogs);
    expect(JSON.stringify(audited)).not.toMatch(/remark|Visit|From the stall/);
    await own.close();
  });

  it('is never in the audit trail', async () => {
    const rows = JSON.stringify(await h.ctx.db.system.select().from(auditLogs));
    expect(rows).toContain('noteChanged');
    expect(rows).not.toMatch(/catalogue|Asked for|remark|Red banner|From the stall|yyyy/);
  });
});

describe('nothing is public', () => {
  it('answers no lead request without sign-in', async () => {
    // Its own server: the tests above have used up the minute's requests of this address
    const fresh = await harness();
    const guest = new Client(fresh);
    for (const [method, url] of [
      ['GET', '/api/leads'],
      ['GET', '/api/leads/summary'],
      ['GET', '/api/leads/export.csv'],
      ['POST', '/api/leads/voice?mimeType=audio%2Fwebm'],
      ['GET', '/api/leads/quick-link'],
      ['POST', '/api/leads/quick-link'],
    ] as const) {
      expect(
        (await guest.raw(method, url, method === 'POST' ? Buffer.alloc(200, 1) : undefined)).statusCode,
      ).toBe(401);
    }
    expect((await guest.raw('GET', '/api/public/lead-forms/anything')).statusCode).toBe(404);
    expect((await guest.raw('GET', '/api/lead-links')).statusCode).toBe(404);
    await fresh.close();
  });
});
