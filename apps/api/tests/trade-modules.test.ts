import { demoAppSchema, demoPages, type DemoAppDraft, type OwnerExtraction } from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { assertRenders, buildDemoApp, wantsDemo } from '../src/pipeline/demo.ts';
import { readSoftwareNeed } from '../src/pipeline/extraction.ts';
import { saysManagement } from '../src/pipeline/management-need.ts';
import {
  DEMO_PROMPT_VERSION,
  DEMO_SYSTEM,
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM,
} from '../src/pipeline/prompts.ts';
import {
  detectTrade,
  fillMissing,
  guideFor,
  guideForPrompt,
  MAX_MODULES,
  missingModules,
  moduleDraft,
  TRADE_KEYS,
  TRADE_MODULES,
  type TradeKey,
} from '../src/pipeline/trade-modules.ts';
import { Client, fakeDemo, fakeExtraction, harness, OWNER_1, payload, type Harness } from './helpers.ts';

const fact = (field: string, value: string) => ({ field, value });
const says = (description: string, industry?: string, ...products: string[]) => [
  fact('description', description),
  ...(industry ? [fact('industry', industry)] : []),
  ...products.map((p) => fact('products_services', p)),
];
const names = (facts: ReturnType<typeof says>, needs?: { value: string; quote: string }[]) =>
  guideFor(facts, needs).modules.map((m) => m.name);
const need = (value: string, quote = value) => ({ value, quote });
const demoOf = (...modules: DemoAppDraft['modules']): DemoAppDraft => ({
  ...fakeDemo('<business_name>\n"Sample Traders"\n</business_name>'),
  modules,
});
const page = (name: string, title = `${name} list`): DemoAppDraft['modules'][number] => ({
  name,
  icon: 'layers',
  summary: `${name} of the business.`,
  action: '',
  blocks: [{ kind: 'table', title, columns: ['Name', 'Status'], rows: ['A | Active', 'B | Active'] }],
});

describe('which trade a business is', () => {
  it.each<[TradeKey, ReturnType<typeof says>]>([
    ['wholesale', says('Wholesale of grocery items', 'Wholesale')],
    ['wholesale', says('Holeshale business of cutlery')],
    ['wholesale', says('Distributor of CNC tools and inserts to factories')],
    ['wholesale', says('Milk distributor for a large dairy brand')],
    ['wholesale', says('Supplies plastic goods to shops in wholesale')],
    ['retail', says('Runs a kirana shop', 'Retail')],
    ['retail', says('Medical store in the main market')],
    ['machining', says('CNC and VMC machining job work', 'Engineering')],
    ['machining', says('Makes CNC turned parts for pump makers', 'Manufacturing')],
    ['manufacturing', says('Manufactures plastic buckets and sells them wholesale')],
    ['manufacturing', says('Makes wafers and namkeen')],
    ['transport', says('Transport service for factories', 'Transport')],
    ['dairy', says('Collects milk from farmers and sells ghee and curd', 'Dairy')],
    ['clinic', says('Dental clinic')],
    ['restaurant', says('Gujarati restaurant with dine-in')],
    ['services', says('Car repair garage')],
    ['services', says('AC repair and servicing at home')],
  ])('%s: %o', (trade, facts) => expect(detectTrade(facts)).toBe(trade));

  it.each([
    [says('Coaching classes for school students', 'Education')],
    [says('Sells and delivers products to customers')],
    [says('Supplies packing material to restaurants and clinics')],
    [says('Software for hospitals and transport companies')],
    [says('Runs a clinic and a restaurant')],
    [says('Sewing machines sold and explained')],
    [[]],
  ])('is the general one when unsure: %o', (facts) => expect(detectTrade(facts)).toBe('general'));

  it('lets the named trade decide between several words', () => {
    expect(detectTrade(says('Dairy with its own transport', 'Dairy'))).toBe('dairy');
  });
});

describe('the modules each trade needs', () => {
  it.each<[TradeKey, ReturnType<typeof says>, string[]]>([
    [
      'wholesale',
      says('Wholesale of grocery items'),
      ['Orders', 'Products and Prices', 'Stock', 'Purchases', 'Dispatch', 'Customers and Dues'],
    ],
    ['retail', says('Kirana shop'), ['Billing', 'Products', 'Stock', 'Purchases', 'Customers and Dues']],
    [
      'machining',
      says('CNC and VMC job work'),
      ['Job Cards', 'Machines', 'Clients and Quotes', 'Raw Material', 'Inspection', 'Dispatch and Bills'],
    ],
    [
      'manufacturing',
      says('Plastic goods factory'),
      ['Orders', 'Production', 'Raw Material', 'Finished Stock', 'Dispatch', 'Customers and Dues'],
    ],
    [
      'transport',
      says('Transport company'),
      ['Trips', 'Vehicles', 'Drivers', 'Trip Expenses', 'Freight Bills', 'Clients'],
    ],
    [
      'dairy',
      says('Dairy'),
      ['Milk Collection', 'Farmers', 'Orders', 'Products and Stock', 'Delivery Routes', 'Customers and Dues'],
    ],
    ['clinic', says('Eye clinic'), ['Appointments', 'Patients', 'Visits', 'Bills and Payments']],
    [
      'restaurant',
      says('Restaurant'),
      ['Orders', 'Tables', 'Menu', 'Kitchen Stock', 'Purchases', 'Bills and Payments'],
    ],
    [
      'services',
      says('Mobile repair service'),
      ['Jobs', 'Schedule', 'Customers', 'Quotes and Bills', 'Team', 'Spare Parts'],
    ],
    [
      'general',
      says('Coaching classes'),
      ['Orders', 'Customers and Dues', 'Products and Services', 'Bills and Payments'],
    ],
  ])('%s', (trade, facts, expected) => {
    expect(guideFor(facts).trade).toBe(trade);
    expect(names(facts)).toEqual(expected);
  });

  it('wholesale covers everything from price lists to payments due', () => {
    const covers = guideForPrompt(guideFor(says('Wholesale trader'))).modules.flatMap((m) => m.covers);
    for (const c of [
      'products',
      'price lists',
      'stock',
      'purchases',
      'suppliers',
      'customers',
      'customer orders',
      'dispatch',
      'payments due',
    ])
      expect(covers).toContain(c);
  });

  it('puts what the owner asked for first and keeps the rest', () => {
    const order = names(says('Wholesale of grocery items'), [
      need('Track stock in the godown'),
      need('Know which payments are due', 'udhari nu hisab nathi rehtu'),
    ]);
    expect(order.slice(0, 2)).toEqual(['Stock', 'Customers and Dues']);
    expect(order).toHaveLength(6);
  });

  it('leaves out what clearly does not fit, and only that', () => {
    expect(names(says('Cloud kitchen'))).not.toContain('Tables');
    expect(names(says('Dairy with own cows'))).not.toContain('Farmers');
    expect(names(says('Cleaning of offices'))).not.toContain('Spare Parts');
    expect(names(says('Clinic with its own pharmacy'))).toContain('Medicines');
    expect(names(says('Wholesale trader. We do not keep stock.'))).not.toContain('Stock');
    expect(names(says('Wholesale trader. We do not keep stock records properly.'))).toContain('Stock');
    // What the owner asked for wins over a statement in the facts
    expect(names(says('Cloud kitchen'), [need('Manage table reservations')])).toContain('Tables');
  });

  it('every entry fits the limits of the demo and draws', () => {
    for (const trade of TRADE_KEYS) {
      const { modules } = TRADE_MODULES[trade];
      expect(modules.length).toBeGreaterThanOrEqual(3);
      expect(modules.length).toBeLessThanOrEqual(MAX_MODULES);
      expect(new Set(modules.map((m) => m.name)).size).toBe(modules.length);
      const drafts = modules.map((m) => moduleDraft(m, says('x', 'y', 'Basmati rice'), '₹'));
      const { app, problems } = buildDemoApp(demoOf(...drafts), '₹');
      expect(problems, trade).toEqual([]);
      expect(app!.modules).toHaveLength(modules.length);
      for (const [i, m] of modules.entries()) {
        for (const row of m.rows)
          expect(row.split(' | '), `${trade} ${m.name}`).toHaveLength(m.fields.length);
        const kanban = app!.modules[i]!.blocks.find((b) => b.kind === 'kanban');
        expect(kanban?.rows.length ?? 0, `${trade} ${m.name}`).toBe(m.stages.length ? m.rows.length : 0);
        // Every module of the list is recognised as covering itself
        expect(missingModules({ modules: [app!.modules[i]!] }, { trade, modules: [m] })).toEqual([]);
      }
      expect(JSON.stringify(app)).not.toMatch(/\{[cp]\d?\}/);
    }
  });
});

describe('adding what the answer lacks', () => {
  const facts = says('Wholesale of grocery items', 'Wholesale', 'Basmati rice', 'Sugar');
  const guide = guideFor(facts);
  const fill = (draft: DemoAppDraft, g = guide) =>
    fillMissing(draft, buildDemoApp(draft, '₹').app!, g, facts, '₹');

  it('adds missing modules after the AI’s own, with the business’s products and sample rows', () => {
    const { draft, notes } = fill(demoOf(page('Orders'), page('Rate List'), page('Parties')));
    expect(draft.modules.map((m) => m.name)).toEqual([
      'Orders',
      'Rate List',
      'Parties',
      'Stock',
      'Purchases',
      'Dispatch',
    ]);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatch(/stock.*: added$/);
    const { app, problems } = buildDemoApp(draft, '₹');
    expect(problems).toEqual([]);
    expect(JSON.stringify(app!.modules[3])).toContain('Basmati rice');
  });
  it('never adds the same thing twice, whatever the AI called it', () => {
    const draft = demoOf(
      page('Sales Orders'),
      page('Inventory', 'Product list'),
      page('Suppliers'),
      page('Deliveries'),
      page('Udhaar Khata'),
    );
    const filled = fill(draft);
    expect(filled.draft.modules).toEqual(draft.modules);
    expect(filled.notes).toEqual([]);
  });
  it('never replaces the owner’s modules or goes over six', () => {
    const own = ['Salesmen', 'Schemes', 'Visits', 'Commission', 'Targets'].map((n) => page(n));
    const filled = fill(demoOf(...own));
    expect(filled.draft.modules.map((m) => m.name)).toEqual([...own.map((m) => m.name), 'Orders']);
    expect(filled.notes.filter((n) => n.endsWith('not added'))).toHaveLength(5);
    const full = demoOf(...own, page('Returns'));
    expect(fill(full).draft.modules).toEqual(full.modules);
  });
  it('adds nothing when the trade is not known', () => {
    const general = guideFor(says('Coaching classes'));
    const draft = demoOf(page('Batches'), page('Tests'), page('Attendance'));
    const filled = fill(draft, general);
    expect(filled.draft.modules).toEqual(draft.modules);
    expect(filled.notes.length).toBeGreaterThan(0);
  });
});

describe('a wish for something to manage the business', () => {
  it.each([
    'Mare holesale business chhe, management mate website joye chhe.',
    'Maro holeshale no business chhe. Management mate website joie chhe.',
    'mare ek mare holeshale business chhe to e management mane mare web site create karvi chhe',
    'Mare wholesale no dhandho chhe ane e sambhalva mate website banavvi chhe.',
    'Mari dukan chhe. Badhu manage karva mate software joiye chhe.',
    'Mera wholesale ka business hai, manage karne ke liye website chahiye.',
    'I have a wholesale business and need a website to manage it.',
    'We run a shop. I want a website for managing my business.',
    'મારે હોલસેલ બિઝનેસ છે. મેનેજમેન્ટ માટે વેબસાઇટ જોઈએ છે.',
    'મારી દુકાન છે, એ સંભાળવા માટે સોફ્ટવેર બનાવવું છે.',
    'मेरा होलसेल का बिज़नेस है, मैनेजमेंट के लिए वेबसाइट चाहिए।',
  ])('gives a website and an admin panel: %s', (section) => {
    // Even when the AI read nothing
    const r = readSoftwareNeed({ software: null, software_needs: [] }, section);
    expect(r.need).toBe('both');
    expect(wantsDemo(r)).toBe(true);
    expect(r.source).toBe('ai');
    expect(section).toContain(r.evidence[0]!.quote);
  });

  it.each([
    'Mare holesale business chhe. Mare website joie chhe.',
    'Mare wholesale business chhe, mare khali website joie chhe, management mate nathi joitu.',
    'I have a wholesale business. I only want a website. My brother uses software to manage the business and we need no software.',
    'Maro event management no business chhe. Management mate website joie chhe.',
    'Social media management mate website joie chhe, amari company chhe.',
    // The person asking the questions
    'Tamare business management mate website joie chhe?',
    'Mari dukan chhe. Tamare business manage karva mate software joie chhe. Na.',
    'Do you need software to manage your business? No, a website.',
    'મારે દુકાન છે. ફક્ત વેબસાઇટ જોઈએ છે.',
    'We make CNC machines and want a website to show our work.',
    'I want a website to run my shop online.',
    'We are a company that helps to manage property for owners, and need a website.',
    '',
  ])('stays a website: %s', (section) => {
    expect(saysManagement(section)).toBeNull();
    expect(readSoftwareNeed({ software: null, software_needs: [] }, section).need).toBe('website');
  });

  it('keeps the AI’s own clear reading, and ignores a product idea', () => {
    const section = 'Mare holesale business chhe, management mate software joie chhe, website nathi joiti.';
    const v = { value: 'software', quote: 'management mate software joie chhe', confidence: 'high' as const };
    const r = readSoftwareNeed({ software: v, software_needs: [] }, section);
    expect(r.need).toBe('software');
    expect(r.evidence).toHaveLength(1);
    const idea = { value: 'idea', quote: 'x', confidence: 'high' as const };
    const text = 'Mare business management mate ek app banavvi chhe, badha vepari vapri shake.';
    expect(readSoftwareNeed({ software: null, software_needs: [], startup: idea }, text).need).toBe(
      'website',
    );
  });

  it('is in the prompts, with their versions raised', () => {
    expect(EXTRACTION_SYSTEM).toContain('management mate website joie chhe');
    expect(EXTRACTION_PROMPT_VERSION).toBe('extract-v9');
    expect(DEMO_SYSTEM).toContain('usual_modules');
    expect(DEMO_PROMPT_VERSION).toBe('demo-v4');
  });
});

describe('demos made before', () => {
  it('a stored demo with three modules of its own is still valid and draws as it is', () => {
    const { app } = buildDemoApp(fakeDemo('<business_name>\n"Old Works"\n</business_name>'), '₹');
    const stored = JSON.parse(JSON.stringify(app)) as unknown;
    const parsed = demoAppSchema.parse(stored);
    expect(parsed).toEqual(app);
    expect(demoPages(parsed)).toHaveLength(7);
  });
});

describe('a wholesaler’s meeting, from the words to both parts', () => {
  const NEED = 'Mare holesale business chhe, management mate website joye chhe.';
  let h: Harness;
  let admin: Client;
  beforeEach(async () => {
    h = await harness();
    admin = await Client.signUp(h, 'W');
    h.text.intercept = (task, user) => {
      if (task !== 'owner_extraction') return undefined;
      const text = payload<string>(user, 'transcript_section');
      if (!text.includes(NEED)) return undefined;
      const base = fakeExtraction(text);
      const v = { value: 'Wholesale', quote: 'holesale business', confidence: 'high' as const };
      // The AI misses the need; the trade is read.
      const business: OwnerExtraction['business'] = {
        ...base.business,
        industry: v,
        description: { ...v, value: 'Wholesale business' },
        products_services: [],
        software: null,
        software_needs: [],
      };
      return { ...base, business };
    };
  });
  afterEach(() => h.close());

  it('makes the website and an admin panel with the wholesale modules, in one AI call', async () => {
    const { results } = await admin.meeting(`${OWNER_1} ${NEED}`);
    const card = results.cards[0];
    expect(card.website.demo).toBe(true);
    const asked = h.text.requests.filter((r) => r.task === 'demo_app');
    expect(asked).toHaveLength(1);
    const usual = payload<{ trade: string; modules: { name: string }[] }>(asked[0]!.user, 'usual_modules');
    expect(usual.trade).toBe('Wholesale and distribution');
    expect(usual.modules.map((m) => m.name)).toContain('Stock');
    const [version] = await h.ctx.db.system.select().from(t.websiteVersions);
    const app = version!.websiteSpecification.demo_app!;
    // The fake answers Orders, Machines and Customers; the gaps are filled up to six.
    expect(app.modules.map((m) => m.slug)).toEqual([
      'orders',
      'machines',
      'customers',
      'products-and-prices',
      'stock',
      'purchases',
    ]);
    assertRenders(version!.websiteSpecification);
    const html = await admin.raw('GET', `/api/websites/${card.website.id}/preview/app/stock`);
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain('sample data');
    const [prompt] = await h.ctx.db.system
      .select()
      .from(t.websitePrompts)
      .where(eq(t.websitePrompts.kind, 'DEMO'));
    expect(prompt!.promptVersion).toBe('demo-v4');
    expect(prompt!.validation.join(' ')).toContain('normally needs');
  });

  it('a wholesaler who only wants a website gets only a website', async () => {
    const { results } = await admin.meeting(
      `${OWNER_1} Mare holesale business chhe. Grahako mate website joie chhe.`,
    );
    expect(results.cards[0].website.demo).toBe(false);
    expect(h.text.requests.map((r) => r.task)).not.toContain('demo_app');
  });
});
