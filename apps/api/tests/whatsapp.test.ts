import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema.ts';
import { maskPhone } from '../src/providers/whatsapp.ts';
import { Client, harness, OWNER_1, OWNER_2, type Harness } from './helpers.ts';

// A local stand-in for Meta's Graph API: records each request and answers as told. No real Meta calls.
interface Seen {
  method: string;
  path: string;
  auth: string | undefined;
  body: unknown;
}
let graph: Server;
let graphUrl: string;
let seen: Seen[] = [];
let answer: (req: Seen) => { status: number; body: unknown } = () => ({ status: 500, body: {} });

const read = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => done(data));
  });

beforeAll(async () => {
  graph = createServer(async (req, res) => {
    const text = await read(req);
    const r: Seen = {
      method: req.method!,
      path: req.url!,
      auth: req.headers.authorization,
      body: text ? JSON.parse(text) : null,
    };
    seen.push(r);
    const { status, body } = answer(r);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise<void>((done) => graph.listen(0, '127.0.0.1', done));
  graphUrl = `http://127.0.0.1:${(graph.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => graph.close(() => done())));

const TOKEN = 'EAAG-test-token-never-logged';
const SECRET = 'app-secret-for-tests';
const VERIFY = 'verify-me-please';
const env = () => ({
  WHATSAPP_ACCESS_TOKEN: TOKEN,
  WHATSAPP_PHONE_NUMBER_ID: '1234567890',
  WHATSAPP_TEMPLATE_NAME: 'website_ready',
  WHATSAPP_TEMPLATE_LANGUAGE: 'en',
  WHATSAPP_GRAPH_URL: graphUrl,
  WHATSAPP_APP_SECRET: SECRET,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: VERIFY,
});
let wamids = 0;
const accepted = () => ({
  status: 200,
  body: {
    messaging_product: 'whatsapp',
    contacts: [{ input: '919825012345', wa_id: '919825012345' }],
    messages: [{ id: `wamid.TEST${++wamids}` }],
  },
});
const metaError =
  (code: number, status = 400) =>
  () => ({
    status,
    body: { error: { message: 'internal detail from Meta', type: 'OAuthException', code, fbtrace_id: 'x' } },
  });

let h: Harness;
let admin: Client;
afterEach(() => h.close());

describe('when the WhatsApp Business API is not set up', () => {
  beforeEach(async () => {
    h = await harness();
    admin = await Client.signUp(h, 'A');
  });

  it('says so, refuses to send, and has no webhook', async () => {
    seen = [];
    expect(await admin.ok('GET', '/api/whatsapp')).toEqual({
      configured: false,
      senderDisplay: null,
      webhooks: false,
    });
    const { results } = await admin.meeting(OWNER_1);
    const id = results.cards[0].website.id;
    expect(await admin.fails('POST', `/api/websites/${id}/whatsapp`, { to: '98250 12345' })).toEqual({
      status: 503,
      code: 'WHATSAPP_NOT_CONFIGURED',
    });
    // The wa.me path is unchanged: the link is still made.
    expect((await admin.ok('POST', `/api/websites/${id}/share`)).kind).toBe('share');
    expect((await h.app.inject('/api/webhooks/whatsapp?hub.mode=subscribe')).statusCode).toBe(404);
    expect(seen).toHaveLength(0);
  });
});

describe('sending from the WhatsApp Business number', () => {
  beforeEach(async () => {
    seen = [];
    answer = accepted;
    h = await harness(env());
    admin = await Client.signUp(h, 'A');
  });

  it('sends the approved template with owner name, business name and link, and stores the message', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const { businessId, website } = results.cards[0];
    const sent = await admin.ok('POST', `/api/websites/${website.id}/whatsapp`, { to: '98250 12345' });
    expect(sent).toMatchObject({ to: '+919825012345', status: 'sent', kind: 'share', businessId });
    expect(sent.url).toMatch(/^http:\/\/localhost:3000\/s\/[\w-]{43}$/);

    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({
      method: 'POST',
      path: '/v27.0/1234567890/messages',
      auth: `Bearer ${TOKEN}`,
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '919825012345',
        type: 'template',
        template: {
          name: 'website_ready',
          language: { code: 'en' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: 'Rahul' },
                { type: 'text', text: 'Prime Engineering' },
                { type: 'text', text: sent.url },
              ],
            },
          ],
        },
      },
    });
    const [row] = await h.ctx.db.system.select().from(t.whatsappMessages);
    expect(row).toMatchObject({ wamid: `wamid.TEST${wamids}`, status: 'sent', toNumber: '+919825012345' });

    // The same link as the share button; a given name is used, its first word.
    const again = await admin.ok('POST', `/api/websites/${website.id}/whatsapp`, {
      to: '+91 98250 12345',
      ownerName: 'Rahulbhai   Patel',
    });
    expect(again.url).toBe(sent.url);
    expect(
      (seen[1]!.body as { template: { components: { parameters: { text: string }[] }[] } }).template
        .components[0]!.parameters[0]!.text,
    ).toBe('Rahulbhai');

    const list = await admin.ok('GET', `/api/businesses/${businessId}/whatsapp`);
    expect(list.map((m: { id: string }) => m.id)).toEqual([again.id, sent.id]);
    expect(await admin.ok('GET', `/api/whatsapp/messages/${sent.id}`)).toMatchObject({ status: 'sent' });
    const actions = (await admin.ok('GET', '/api/admin/audit')).map((a: { action: string }) => a.action);
    expect(actions.filter((a: string) => a === 'website.whatsapp_sent')).toHaveLength(2);
  });

  it('collapses line breaks and tabs in template values', async () => {
    const { results } = await admin.meeting(OWNER_1);
    await admin.ok('POST', `/api/websites/${results.cards[0].website.id}/whatsapp`, {
      to: '9825012345',
      ownerName: '\n\tRahul\n',
    });
    const params = (seen[0]!.body as { template: { components: { parameters: { text: string }[] }[] } })
      .template.components[0]!.parameters;
    expect(params[0]!.text).toBe('Rahul');
  });

  it('checks the number before calling WhatsApp', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const url = `/api/websites/${results.cards[0].website.id}/whatsapp`;
    for (const to of ['12345', 'abc']) {
      expect(await admin.fails('POST', url, { to })).toEqual({ status: 400, code: 'INVALID_PHONE' });
    }
    expect(seen).toHaveLength(0);
  });

  it.each([
    [131026, 422, 'WHATSAPP_INVALID_NUMBER'],
    [132001, 502, 'WHATSAPP_TEMPLATE'],
    [132000, 502, 'WHATSAPP_TEMPLATE'],
    [132015, 502, 'WHATSAPP_TEMPLATE'],
    [190, 502, 'WHATSAPP_TOKEN'],
    [130429, 429, 'WHATSAPP_RATE_LIMITED'],
    [131056, 429, 'WHATSAPP_RATE_LIMITED'],
    [80007, 429, 'WHATSAPP_RATE_LIMITED'],
    [368, 502, 'WHATSAPP_SENDER'],
    [999999, 502, 'WHATSAPP_FAILED'],
  ])('maps Meta error %i to a calm message with code %s', async (metaCode, status, code) => {
    answer = metaError(metaCode);
    const warn = vi.fn();
    h.ctx.log.warn = warn;
    const { results } = await admin.meeting(OWNER_1);
    const res = await admin.raw('POST', `/api/websites/${results.cards[0].website.id}/whatsapp`, {
      to: '98250 12345',
    });
    expect(res.statusCode).toBe(status);
    const { error } = res.json();
    expect(error.code).toBe(code);
    expect(error.message).not.toMatch(/internal detail|OAuth|fbtrace/);
    const [row] = await h.ctx.db.system.select().from(t.whatsappMessages);
    expect(row).toMatchObject({ status: 'failed', errorCode: `${code}:${metaCode}`, wamid: null });
    // Logs carry a masked number and never the token.
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain(maskPhone('+919825012345'));
    expect(logged).not.toContain('9825012345');
    expect(logged).not.toContain(TOKEN);
  });

  it('reports a server that does not answer properly as a plain failure', async () => {
    answer = () => ({ status: 502, body: '<html>bad gateway</html>' });
    const { results } = await admin.meeting(OWNER_1);
    const res = await admin.fails('POST', `/api/websites/${results.cards[0].website.id}/whatsapp`, {
      to: '98250 12345',
    });
    expect(res).toEqual({ status: 502, code: 'WHATSAPP_FAILED' });
  });

  it('shows the sender number, asked once, and lets only administrators send a test', async () => {
    answer = (r) =>
      r.method === 'GET'
        ? { status: 200, body: { display_phone_number: '+91 98250 00000', id: '1234567890' } }
        : accepted();
    expect(await admin.ok('GET', '/api/whatsapp')).toEqual({
      configured: true,
      senderDisplay: '+91 98250 00000',
      webhooks: true,
    });
    await admin.ok('GET', '/api/whatsapp');
    expect(seen.filter((r) => r.method === 'GET')).toHaveLength(1);
    expect(seen[0]!.path).toBe('/v27.0/1234567890?fields=display_phone_number');
    expect(JSON.stringify(await admin.ok('GET', '/api/whatsapp'))).not.toContain(TOKEN);

    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect((await operator.fails('POST', '/api/whatsapp/test', { to: '98250 12345' })).status).toBe(403);
    const test = await admin.ok('POST', '/api/whatsapp/test', { to: '98250 12345' });
    expect(test).toMatchObject({ status: 'sent', websiteId: null, to: '+919825012345' });
    const params = (
      seen.at(-1)!.body as { template: { components: { parameters: { text: string }[] }[] } }
    ).template.components[0]!.parameters.map((p) => p.text);
    expect(params).toEqual(['A', 'A Org', 'http://localhost:3000']);
  });

  it('keeps organizations apart', async () => {
    const other = await Client.signUp(h, 'B');
    const { results } = await admin.meeting(OWNER_1);
    await other.meeting(OWNER_2);
    const { businessId, website } = results.cards[0];
    const sent = await admin.ok('POST', `/api/websites/${website.id}/whatsapp`, { to: '98250 12345' });
    expect(
      (await other.fails('POST', `/api/websites/${website.id}/whatsapp`, { to: '98250 12345' })).status,
    ).toBe(404);
    expect((await other.fails('GET', `/api/whatsapp/messages/${sent.id}`)).status).toBe(404);
    expect((await other.fails('GET', `/api/businesses/${businessId}/whatsapp`)).status).toBe(404);
    expect(seen).toHaveLength(1);
    // An operator sees only the sends of their own meetings.
    const operator = await admin.addUser('OPERATOR', 'op@example.com');
    expect((await operator.fails('GET', `/api/whatsapp/messages/${sent.id}`)).status).toBe(404);
  });

  describe('status webhook', () => {
    const sign = (raw: string, secret = SECRET) =>
      `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
    const statuses = (wamid: string, status: string, errors?: { code: number }[]) =>
      JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'WABA',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { display_phone_number: '15550000000', phone_number_id: '1234567890' },
                  statuses: [
                    {
                      id: wamid,
                      status,
                      timestamp: '1700000000',
                      recipient_id: '919825012345',
                      ...(errors && { errors }),
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
    const post = (raw: string, signature?: string) =>
      h.app.inject({
        method: 'POST',
        url: '/api/webhooks/whatsapp',
        headers: {
          'content-type': 'application/json',
          ...(signature && { 'x-hub-signature-256': signature }),
        },
        payload: raw,
      });

    it('answers the subscription check only with the right token', async () => {
      const ok = await h.app.inject(
        `/api/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=${VERIFY}`,
      );
      expect(ok.statusCode).toBe(200);
      expect(ok.body).toBe('12345');
      const wrong = await h.app.inject(
        '/api/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=nope',
      );
      expect(wrong.statusCode).toBe(403);
    });

    it('accepts only signed deliveries, and moves the status forward', async () => {
      const { results } = await admin.meeting(OWNER_1);
      const sent = await admin.ok('POST', `/api/websites/${results.cards[0].website.id}/whatsapp`, {
        to: '98250 12345',
      });
      const [row] = await h.ctx.db.system.select().from(t.whatsappMessages);
      const wamid = row!.wamid!;
      const status = async () => (await admin.ok('GET', `/api/whatsapp/messages/${sent.id}`)).status;

      const delivered = statuses(wamid, 'delivered');
      expect((await post(delivered)).statusCode).toBe(401);
      expect((await post(delivered, sign(delivered, 'wrong secret'))).statusCode).toBe(401);
      expect((await post(delivered, 'sha256=abc')).statusCode).toBe(401);
      expect(await status()).toBe('sent');

      expect((await post(delivered, sign(delivered))).statusCode).toBe(200);
      expect(await status()).toBe('delivered');
      const read = statuses(wamid, 'read');
      expect((await post(read, sign(read))).statusCode).toBe(200);
      expect(await status()).toBe('read');
      // Late or repeated receipts do not move it back.
      expect((await post(delivered, sign(delivered))).statusCode).toBe(200);
      expect(await status()).toBe('read');
      // Unknown ids are ignored.
      const unknown = statuses('wamid.OTHER', 'read');
      expect((await post(unknown, sign(unknown))).statusCode).toBe(200);
    });

    it('records a failed delivery with its calm message', async () => {
      const { results } = await admin.meeting(OWNER_1);
      const sent = await admin.ok('POST', `/api/websites/${results.cards[0].website.id}/whatsapp`, {
        to: '98250 12345',
      });
      const [row] = await h.ctx.db.system
        .select()
        .from(t.whatsappMessages)
        .where(eq(t.whatsappMessages.id, sent.id));
      const failed = statuses(row!.wamid!, 'failed', [{ code: 131026 }]);
      expect((await post(failed, sign(failed))).statusCode).toBe(200);
      expect(await admin.ok('GET', `/api/whatsapp/messages/${sent.id}`)).toMatchObject({
        status: 'failed',
        errorCode: 'WHATSAPP_INVALID_NUMBER',
        errorMessage: expect.stringMatching(/cannot receive WhatsApp messages/),
      });
    });
  });
});
