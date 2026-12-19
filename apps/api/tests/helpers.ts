import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DemoAppDraft, OwnerExtraction, WebsiteDraft, WebsitePlan } from '@kenyx/shared';
import ffmpegPath from 'ffmpeg-static';
import pg from 'pg';
import sharp from 'sharp';
import { AudioTools } from '../src/audio.ts';
import { loadConfig } from '../src/config.ts';
import type { AppContext } from '../src/context.ts';
import { Database } from '../src/db/index.ts';
import { ProviderError } from '../src/errors.ts';
import { Worker, type WorkerOptions } from '../src/pipeline/worker.ts';
import type { AudioInput, Providers, StructuredRequest } from '../src/providers/types.ts';
import { LocalStorage } from '../src/providers/storage.ts';
import { buildServer } from '../src/server.ts';

// Deterministic stand-ins for the external providers. They exist only in the test folder;
// the application itself has no mock mode.

const silent = { info() {}, warn() {}, error() {} };
export const transient = (provider = 'Fake') =>
  new ProviderError(
    'transient',
    `${provider} is temporarily unavailable or busy.`,
    'secret technical detail',
  );

/** Reads the JSON payload our prompts place inside a tag. */
export function payload<T>(user: string, tag: string): T {
  const m = new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(user);
  if (!m) throw new Error(`no <${tag}> in prompt`);
  return JSON.parse(m[1]!.replaceAll('<\\/', '</')) as T;
}

const q = (value: string, quote = value) => ({ value, quote, confidence: 'high' as const });

/** What a client says in Gujarati, as speech-to-text writes it. */
export const GUJARATI_OWNER =
  'તમારું નામ શું છે? મારું નામ રાહુલ પટેલ છે. મારો નંબર 98765 43210 છે. મારી કંપનીનું નામ પ્રાઇમ એન્જિનિયરિંગ છે. અમે ગિયર અને શાફ્ટ બનાવીએ છીએ. અમે રાજકોટમાં છીએ.';

/** The English record of GUJARATI_OWNER, each value with the Gujarati words that support it. */
const gujaratiExtraction = (): OwnerExtraction => {
  const empty = fakeExtraction('');
  return {
    ...empty,
    owner: { full_name: q('Rahul Patel', 'રાહુલ પટેલ'), contact_number: q('98765 43210') },
    business: {
      ...empty.business,
      name: q('Prime Engineering', 'પ્રાઇમ એન્જિનિયરિંગ'),
      description: q('Makes gears and shafts', 'અમે ગિયર અને શાફ્ટ બનાવીએ છીએ'),
      products_services: [q('gears', 'ગિયર'), q('shafts', 'શાફ્ટ')],
      locations: [q('Rajkot', 'રાજકોટમાં')],
    },
  };
};

/** Understands scripted lines such as "My name is X." and "My business is Y." */
/**
 * The same record when GUJARATI_OWNER is shown typed in English letters, as the app does by
 * default ("Maru naam rahul patel chhe…"): the quotes are the typed words.
 */
const typedGujaratiExtraction = (): OwnerExtraction => {
  const empty = fakeExtraction('');
  return {
    ...empty,
    owner: { full_name: q('Rahul Patel', 'rahul patel'), contact_number: q('9876543210') },
    business: {
      ...empty.business,
      name: q('Prime Engineering', 'praim engineering'),
      description: q('Makes gears and shafts', 'Ame gear ane shaft banaviye chhiye'),
      products_services: [q('gears', 'gear'), q('shafts', 'shaft')],
      locations: [q('Rajkot', 'rajkotma')],
    },
  };
};

export function fakeExtraction(text: string): OwnerExtraction {
  if (text.includes('પ્રાઇમ')) return gujaratiExtraction();
  if (text.includes('praim engineering')) return typedGujaratiExtraction();
  const find = (re: RegExp) => {
    const m = re.exec(text);
    return m ? q(m[1]!.trim(), m[1]!.trim()) : null;
  };
  const list = (re: RegExp) => {
    const m = re.exec(text);
    return m ? m[1]!.split(/ and |, /).map((v) => q(v.trim())) : [];
  };
  const overlap = /\[overlapping\] ([^.]+)\./i.exec(text);
  return {
    owner: { full_name: find(/my name is ([^.\n]+)/i), contact_number: find(/my number is ([^.\n]+)/i) },
    business: {
      name: find(/my business is ([^.\n]+)/i),
      description: find(/(we make [^.\n]+)/i),
      industry: null,
      products_services: list(/we make ([^.\n]+)/i),
      target_customers: list(/we sell to ([^.\n]+)/i),
      locations: list(/we are in ([^.\n]+)/i),
      service_areas: [],
      business_history: null,
      differentiators: [],
      process_details: [],
      website_preferences: [],
      social_links: [],
      startup: (() => {
        const m = /(we plan to start [^.\n]+)/i.exec(text);
        return m ? q('startup', m[1]!.trim()) : null;
      })(),
    },
    uncertain_statements: overlap ? [{ quote: overlap[1]!, reason: 'Two people spoke at once' }] : [],
    contradictions: [],
    possibly_multiple_owners: false,
  };
}

export function fakePlan(): WebsitePlan {
  const image = { style: 'realistic', aspect_ratio: '16:9' as const };
  return {
    template_key: 'manufacturing',
    palette: 'primary',
    hero_layout: 'split',
    site_type: 'one_page',
    purpose: 'introduce the business',
    visual_direction: 'clean workshop',
    omitted_topics: [],
    images: [
      {
        ...image,
        asset_key: 'hero_main',
        purpose: 'homepage hero',
        visual_description: 'a lathe',
        alt_text: 'A lathe',
      },
      {
        ...image,
        asset_key: 'service_1',
        purpose: 'service',
        visual_description: 'metal parts',
        alt_text: 'Metal parts',
      },
    ],
  };
}

export function fakeDraft(user: string): WebsiteDraft {
  const name = payload<string>(user, 'business_name');
  const facts = payload<{ id: string; field: string; value: string }[]>(user, 'facts');
  const items = facts.filter((f) => f.field === 'products_services');
  const first = facts[0]!;
  return {
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: name,
        seo_description: `${name}: ${first.value}`,
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            // Says what is offered, as the design checks ask
            headline: items.length ? `${items.map((f) => f.value).join(', ')} by ${name}` : name,
            subheadline: first.value,
            image_key: 'hero_main',
            fact_ids: [first.id],
          },
          {
            type: 'services',
            heading: 'What we make',
            intro: null,
            image_key: 'service_1',
            fact_ids: [],
            items: items.map((f) => ({
              title: f.value,
              description: `We make ${f.value}. Share your drawing and we will confirm what we can make. We then agree the work with you.`,
              fact_ids: [f.id],
            })),
          },
          // A complete site, as the content prompt asks for: sections the AI adds are flagged.
          {
            type: 'about',
            heading: 'About us',
            paragraphs: [`${name} is a small workshop.`, 'We work from your drawing or a sample part.'],
            image_key: null,
            fact_ids: [first.id],
            suggested: true,
          },
          {
            type: 'process',
            heading: 'From your drawing to finished parts',
            intro: null,
            image_key: null,
            items: [
              { title: 'Send a drawing', description: 'Share a drawing or a sample part.', fact_ids: [] },
              { title: 'We confirm', description: 'We confirm what we can make.', fact_ids: [] },
            ],
            fact_ids: [first.id],
            suggested: true,
          },
          { type: 'cta', heading: 'Start with a drawing', text: 'Send us what you need.', fact_ids: [] },
          {
            type: 'differentiators',
            heading: 'Working from your drawing',
            intro: null,
            image_key: null,
            items: [{ title: 'Clear answers', description: 'We tell you what we can make.', fact_ids: [] }],
            fact_ids: [first.id],
            suggested: true,
          },
          {
            type: 'industries',
            heading: 'Industries we can serve',
            labels: ['Pumps', 'Valves'],
            fact_ids: [first.id],
            suggested: true,
          },
          {
            type: 'cta',
            heading: 'Plan your next batch of parts',
            text: 'Tell us the quantity you need.',
            fact_ids: [],
          },
          {
            type: 'faq',
            heading: 'Questions',
            intro: null,
            image_key: null,
            items: [
              'Can you work from a drawing?',
              'Do you take small orders?',
              'How do I ask for a quote?',
              'Can I visit?',
              'Can you work from a sample?',
              'How do we start?',
            ].map((title) => ({
              title,
              description: 'Share your drawing and we will confirm feasibility and a quote.',
              fact_ids: [],
            })),
            fact_ids: [first.id],
            suggested: true,
          },
          { type: 'contact', heading: 'Talk to us', text: 'Tell us what you need.', fact_ids: [] },
        ],
      },
    ],
  };
}

/** Demo software for the business named in the prompt: three modules and every kind of block. */
export function fakeDemo(user: string): DemoAppDraft {
  const name = payload<string>(user, 'business_name');
  const table = (title: string) => ({
    kind: 'table' as const,
    title,
    columns: ['Order', 'Customer', 'Amount', 'Status'],
    rows: [
      'OR-101 | Ramesh P. | ₹ 1,200 | Paid',
      'OR-102 | Kiran S. | ₹ 850 | Pending',
      'OR-103 | Customer 3 | ₹ 2,400 | Overdue',
    ],
  });
  return {
    app_name: `${name} Manager`,
    currency: '₹',
    modules: [
      {
        name: 'Orders',
        icon: 'cart',
        summary: 'Every order and its payment.',
        action: 'New order',
        blocks: [
          table('Recent orders'),
          {
            kind: 'kanban',
            title: 'Order stages',
            columns: ['New', 'Making', 'Ready'],
            rows: ['New | OR-104 | Gears', 'Making | OR-103 | Shafts', 'Ready | OR-101 | Bushes'],
          },
          {
            kind: 'form',
            title: 'New order',
            columns: [],
            rows: ['Customer | Ramesh P. | select', 'Date | 12 Dec | date', 'Amount | 1200 | number'],
          },
        ],
      },
      {
        name: 'Machines',
        icon: 'cpu',
        summary: 'What each machine is doing.',
        action: '',
        blocks: [
          {
            kind: 'board',
            title: 'Machine status',
            columns: [],
            rows: [
              'VMC 1 | Running | Job OR-103 | 72',
              'Lathe 2 | Idle | Waiting for material | 0',
              'Lathe 3 | Breakdown | Spindle check | 10',
            ],
          },
          {
            kind: 'schedule',
            title: 'This week',
            columns: ['Mon', 'Tue', 'Wed'],
            rows: ['Mon | 9:00 am | Setup | VMC 1', 'Wed | 2:00 pm | Service | Lathe 2'],
          },
          {
            kind: 'progress',
            title: 'Targets',
            columns: [],
            rows: ['Parts made | 820 | 1000', 'Hours used | 64 | 80'],
          },
        ],
      },
      {
        name: 'Customers',
        icon: 'users',
        summary: 'Customers and what they owe.',
        action: 'Add customer',
        blocks: [
          table('Customer list'),
          {
            kind: 'details',
            title: 'Customer',
            columns: [],
            rows: ['Name | Ramesh P.', 'Phone | 98xxxx', 'Balance | ₹ 2,400', 'Status | Active'],
          },
        ],
      },
    ],
    dashboard: [
      {
        kind: 'kpis',
        title: 'Key figures',
        columns: [],
        rows: [
          'Sales this month | ₹ 4,20,000 | +8% | vs last month',
          'Orders | 128 | +5% | this month',
          'Pending payments | ₹ 38,500 | -3% | 12 customers',
          'Machines running | 4 of 6 | | now',
        ],
      },
      {
        kind: 'line',
        title: 'Sales by month',
        columns: ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        rows: ['Sales | 310000 | 335000 | 360000 | 352000 | 389000 | 420000'],
      },
      {
        kind: 'donut',
        title: 'Sales by product',
        columns: [],
        rows: ['Gears | 180000', 'Shafts | 140000', 'Bushes | 100000'],
      },
      {
        kind: 'bar',
        title: 'Orders by week',
        columns: ['W1', 'W2', 'W3', 'W4'],
        rows: ['Orders | 28 | 34 | 31 | 35', 'Delivered | 26 | 30 | 30 | 33'],
      },
      {
        kind: 'timeline',
        title: 'Recent activity',
        columns: [],
        rows: [
          '10:42 am | Payment received | ₹ 12,400 from Ramesh P.',
          '9:15 am | Order dispatched | OR-099',
        ],
      },
    ],
    reports: [
      {
        kind: 'bar',
        title: 'Sales by month',
        columns: ['Oct', 'Nov', 'Dec'],
        rows: ['Sales | 352000 | 389000 | 420000'],
      },
      { kind: 'donut', title: 'Payments', columns: [], rows: ['Paid | 80', 'Pending | 20'] },
      {
        kind: 'table',
        title: 'Reports',
        columns: ['Report', 'Period', 'Last updated', 'Format'],
        rows: ['Sales register | Monthly | 1 Dec | PDF', 'GST summary | Monthly | 1 Dec | Excel'],
      },
    ],
    settings: ['GST rate | 18%', 'Payment reminder | After 7 days'],
    roles: ['Owner | Everything, including reports and settings', 'Supervisor | Orders and machines'],
    requirements: {
      problems: ['Job cards are kept on paper.'],
      priorities: ['Job tracking', 'Machine status'],
      nice_to_have: ['WhatsApp updates to customers'],
    },
  };
}

export class FakeText {
  readonly name = 'fake-text';
  readonly model = 'fake-1';
  readonly requests: { task: string; system: string; user: string }[] = [];
  /** Return a value to replace the scripted answer, throw to simulate a failure. */
  intercept: (task: string, user: string, callNumber: number) => unknown = () => undefined;

  async generate<T>({ task, system, user, schema }: StructuredRequest<T>) {
    this.requests.push({ task, system, user });
    const n = this.requests.filter((r) => r.task === task).length;
    const replaced = await this.intercept(task, user, n);
    const scripted = () =>
      task === 'owner_extraction'
        ? fakeExtraction(payload<string>(user, 'transcript_section'))
        : task === 'unclear_parts'
          ? { unclear: [] }
          : task === 'website_plan'
            ? fakePlan()
            : task === 'name_suggestions'
              ? {
                  suggestions: [
                    { name: 'Fresh Sip Rajkot', reason: 'Says what it offers and where' },
                    { name: 'Juice Junction', reason: 'Easy to say' },
                    { name: 'Campus Smoothies Pvt Ltd', reason: 'For students' },
                  ],
                }
              : task === 'demo_app'
                ? fakeDemo(user)
                : fakeDraft(user);
    return {
      output: schema.parse(replaced ?? scripted()),
      usage: { inputTokens: 10, outputTokens: 5 },
    };
  }
}

export class FakeStt {
  readonly name = 'fake-stt';
  readonly model = 'fake-1';
  maxSecondsPerRequest = 600;
  readonly calls: AudioInput[] = [];
  text: string | ((call: number) => string) = '';
  async transcribe(input: AudioInput) {
    this.calls.push(input);
    const text = typeof this.text === 'string' ? this.text : this.text(this.calls.length);
    return { text, language: 'gu', parts: [], raw: { text } };
  }
}

export class FakeImage {
  readonly name = 'fake-image';
  readonly model = 'fake-1';
  readonly prompts: string[] = [];
  fail: (prompt: string, call: number) => Error | null = () => null;
  async generateImage({ prompt }: { prompt: string }) {
    this.prompts.push(prompt);
    const err = this.fail(prompt, this.prompts.length);
    if (err) throw err;
    const background = { r: 40, g: 80, b: 120 };
    const data = await sharp({ create: { width: 320, height: 180, channels: 3, background } })
      .png()
      .toBuffer();
    return { data };
  }
}

let cachedAudio: Buffer | undefined;
/** A real WebM/Opus recording made with ffmpeg: tone, silence, tone. */
export function webmAudio(): Buffer {
  if (cachedAudio) return cachedAudio;
  const dir = mkdtempSync(join(tmpdir(), 'kenyx-test-'));
  const out = join(dir, 'a.webm');
  execFileSync(
    ffmpegPath as unknown as string,
    [
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='if(between(t,3,5),0,0.4*sin(440*2*PI*t))':d=8:s=48000",
      '-c:a',
      'libopus',
      '-y',
      out,
    ],
    { stdio: 'ignore' },
  );
  cachedAudio = readFileSync(out);
  rmSync(dir, { recursive: true });
  return cachedAudio;
}

export function wavClip(): Buffer {
  const samples = Buffer.alloc(3200);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  return Buffer.concat([header, samples]);
}

export interface Harness {
  ctx: AppContext;
  app: Awaited<ReturnType<typeof buildServer>>;
  text: FakeText;
  stt: FakeStt;
  image: FakeImage;
  worker: (options?: WorkerOptions) => Worker;
  close: () => Promise<void>;
}

/** The embedded database, or a new database on the server in TEST_DATABASE_URL. */
async function testDatabase() {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) return { db: await Database.open(undefined, 'memory://'), drop: async () => undefined };
  const name = `kenyx_test_${randomBytes(6).toString('hex')}`;
  const run = async (statement: string) => {
    const client = new pg.Client(server);
    await client.connect();
    await client.query(statement);
    await client.end();
  };
  await run(`create database ${name}`);
  const url = new URL(server);
  url.pathname = name;
  return {
    db: await Database.open(url.href, ''),
    drop: () => run(`drop database ${name} with (force)`),
  };
}

export async function harness(
  env: Record<string, string> = {},
  overrides: Partial<Providers> = {},
): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'kenyx-objects-'));
  const { db, drop } = await testDatabase();
  await db.migrate();
  const text = new FakeText();
  const stt = new FakeStt();
  const image = new FakeImage();
  const ctx: AppContext = {
    // Tests create their organizations by signing up, so sign-up is on here (it is off by default).
    config: loadConfig({ APP_ENV: 'test', ALLOW_SIGNUP: 'true', ...env }),
    db,
    storage: new LocalStorage(dir),
    providers: { text, stt, live: null, latin: null, image, research: null, ...overrides },
    audio: AudioTools.create(),
    log: silent,
  };
  const app = await buildServer(ctx, { logger: false });
  return {
    ctx,
    app,
    text,
    stt,
    image,
    worker: (options) => new Worker(ctx, { retryBaseMs: 0, ...options }),
    close: async () => {
      await app.close();
      await db.close();
      await drop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** A signed-in browser. */
export class Client {
  constructor(
    readonly h: Harness,
    private readonly cookie = '',
  ) {}

  async raw(method: Method, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const binary = Buffer.isBuffer(body);
    return this.h.app.inject({
      method,
      url,
      headers: {
        'x-kenyx-request': '1',
        ...(this.cookie && { cookie: this.cookie }),
        ...(binary && { 'content-type': 'application/octet-stream' }),
        ...headers,
      },
      ...(body !== undefined && { payload: body as object }),
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ok(method: Method, url: string, body?: unknown, headers?: Record<string, string>): Promise<any> {
    const res = await this.raw(method, url, body, headers);
    if (res.statusCode >= 300) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
    return res.json();
  }

  async fails(method: Method, url: string, body?: unknown, headers?: Record<string, string>) {
    const res = await this.raw(method, url, body, headers);
    return { status: res.statusCode, code: res.json().error?.code as string | undefined };
  }

  static fromSetCookie(h: Harness, header: unknown): Client {
    return new Client(h, String(header).split(';')[0]);
  }

  /**
   * A new organization. Most tests check the transcript before submitting, so its administrator
   * switches the review step on unless `review` is false (the default of a real organization).
   */
  static async signUp(h: Harness, label: string, review = true): Promise<Client> {
    const res = await new Client(h).raw('POST', '/api/auth/signup', {
      organization: `${label} Org`,
      name: `${label} Admin`,
      email: `${label}@example.com`.toLowerCase(),
      password: 'correct horse battery',
    });
    if (res.statusCode !== 200) throw new Error(res.body);
    const admin = Client.fromSetCookie(h, res.headers['set-cookie']);
    if (review) await admin.ok('PATCH', '/api/settings', { reviewBeforeGenerate: true });
    return admin;
  }

  async addUser(role: 'OPERATOR' | 'REVIEWER', email: string): Promise<Client> {
    const password = 'another long password';
    await this.ok('POST', '/api/admin/users', { name: role, email, password, role });
    const res = await new Client(this.h).raw('POST', '/api/auth/login', { email, password });
    return Client.fromSetCookie(this.h, res.headers['set-cookie']);
  }

  /** Records real audio and waits for the transcript, as the browser does. */
  async record(transcript: string): Promise<string> {
    this.h.stt.text = transcript;
    const { id } = await this.ok('POST', '/api/meeting-sessions', {});
    await this.recordInto(id);
    return id;
  }

  async recordInto(id: string): Promise<string> {
    const base = `/api/meeting-sessions/${id}`;
    const { recordingId } = await this.ok('POST', `${base}/start`, {
      mimeType: 'audio/webm;codecs=opus',
      consentConfirmed: true,
    });
    const audio = webmAudio();
    const cut = Math.floor(audio.length / 2);
    for (const [i, part] of [audio.subarray(0, cut), audio.subarray(cut)].entries()) {
      await this.ok('POST', `${base}/recordings/upload-part?recordingId=${recordingId}&sequence=${i}`, part);
    }
    await this.ok('POST', `${base}/stop`);
    await this.ok('POST', `${base}/recordings/complete`, { recordingId, expectedParts: 2 });
    await this.h.worker().drain();
    return recordingId;
  }

  async submit(id: string, key = `key-${id}`, confirm = true) {
    const s = await this.ok('GET', `/api/meeting-sessions/${id}`);
    return this.raw(
      'POST',
      `/api/meeting-sessions/${id}/submit`,
      {
        revision: s.transcript.revision,
        text: s.transcript.reviewedText,
        sections: s.transcript.sections.map((x: object) => ({ ...x, confirmed: confirm })),
        reviewConfirmed: true,
      },
      { 'idempotency-key': key },
    );
  }

  /** Records, submits and processes a meeting. Returns its results. */
  async meeting(transcript: string) {
    const id = await this.record(transcript);
    const { jobId } = (await this.submit(id)).json();
    await this.h.worker().drain();
    return {
      id,
      jobId: jobId as string,
      results: await this.ok('GET', `/api/meeting-sessions/${id}/results`),
    };
  }
}

export const OWNER_1 =
  'What is your name? My name is Rahul Patel. My number is 98765 43210. My business is Prime Engineering. We make gears and shafts. We are in Rajkot.';
export const OWNER_2 =
  'What is your name? My name is Amit Shah. I will not give a number. My business is ABC Industries. We make valves and pumps. We are in Surat.';
export const TWO_OWNERS = `${OWNER_1}\nNext Business Owner.\n${OWNER_2}`;
