import {
  DEMO_BLOCKS,
  demoPages,
  websiteSpecSchema,
  type DemoApp,
  type DemoBlock,
  type WebsiteSpec,
} from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import { compact, endsPartway, isMoney, isSummed, niceTop, spans, toneOf } from '../src/app.tsx';
import { seriesColors } from '../src/app-styles.ts';
import {
  APP_CSS,
  APP_CSS_VERSION,
  PALETTE_COLORS,
  renderAppPage,
  renderSitePage,
  SITE_CSS,
} from '../src/index.tsx';

const block = (
  kind: DemoBlock['kind'],
  columns: string[],
  rows: string[][],
  title = `${kind} block`,
): DemoBlock => ({
  kind,
  title,
  columns,
  rows,
});
const ALL: DemoBlock[] = [
  block(
    'kpis',
    [],
    [
      ['Milk today', '1,240 L', '+6%', 'vs yesterday'],
      ['Payments due', '₹ 38,500', '-3%', '12 farmers'],
    ],
  ),
  block(
    'line',
    ['Jul', 'Aug', 'Sep'],
    [
      ['Cow milk', '100', '120', '130'],
      ['Buffalo milk', '80', '90', '95'],
    ],
  ),
  block('bar', ['W1', 'W2'], [['Orders', '28', '34']]),
  block(
    'donut',
    [],
    [
      ['Milk', '60'],
      ['Ghee', '40'],
    ],
  ),
  block(
    'table',
    ['Bill', 'Customer', 'Amount', 'Status'],
    [
      ['BL-101', 'Kiran S.', '₹ 2,976', 'Paid'],
      ['BL-102', 'Neha J.', '₹ 2,019', 'Overdue'],
    ],
  ),
  block(
    'board',
    [],
    [
      ['Route 1', 'Done', '54 homes', '100'],
      ['Route 2', 'In progress', '32 of 50', '64'],
    ],
  ),
  block(
    'kanban',
    ['New', 'Making'],
    [
      ['New', 'Order 1', 'Paneer'],
      ['Making', 'Order 2', 'Ghee'],
    ],
  ),
  block('schedule', ['Mon', 'Tue'], [['Mon', '7:00 am', 'Route 1', 'Station Road']]),
  block('timeline', [], [['10:42 am', 'Payment received', '₹ 12,400']]),
  block('progress', [], [['Collected', '418000', '482600']]),
  block(
    'details',
    [],
    [
      ['Customer', 'Kiran S.'],
      ['Status', 'Active'],
    ],
  ),
  block(
    'form',
    [],
    [
      ['Farmer', 'Ramesh P.', 'select'],
      ['Date', '26 Jun', 'date'],
      ['Litres', '12.5', 'number'],
    ],
  ),
];
const app: DemoApp = {
  app_name: 'Mahisagar Dairy Manager',
  currency: '₹',
  modules: [
    {
      slug: 'milk-collection',
      name: 'Milk Collection',
      icon: 'droplet',
      summary: 'Milk from each farmer.',
      action: 'Record collection',
      blocks: ALL.slice(4, 8),
    },
    {
      slug: 'home-delivery',
      name: 'Home Delivery',
      icon: 'truck',
      summary: 'Morning delivery.',
      action: null,
      blocks: ALL.slice(8),
    },
    {
      slug: 'products',
      name: 'Products',
      icon: 'package',
      summary: 'Dahi, paneer and ghee.',
      action: 'Add product',
      blocks: [ALL[4]!],
    },
  ],
  dashboard: ALL.slice(0, 4),
  reports: [ALL[2]!, ALL[3]!],
  settings: [{ label: 'Cow milk rate per fat point', value: '₹ 9.50' }],
  roles: [{ role: 'Owner', access: 'Everything' }],
};
const spec = (demo: DemoApp | null = app): WebsiteSpec =>
  websiteSpecSchema.parse({
    schema_version: 1,
    business_name: 'Mahisagar Dairy',
    theme: { template_key: 'agriculture', palette: 'primary', hero_layout: 'split' },
    contact: { phone: null },
    images: {},
    profile: { summary: null, area: 'Lunawada' },
    pages: [
      {
        slug: 'home',
        nav_label: 'Home',
        seo_title: 'Mahisagar Dairy',
        seo_description: 'Milk in Lunawada',
        sections: [
          {
            type: 'hero',
            eyebrow: null,
            headline: 'Fresh milk',
            subheadline: 'Lunawada',
            image_key: null,
            fact_ids: [],
          },
          { type: 'contact', heading: 'Contact', text: 'Call us.', fact_ids: [] },
        ],
      },
    ],
    ...(demo && { demo_app: demo }),
  });
const render = (page: string, basePath = '/sites/mahisagar') =>
  renderAppPage({ spec: spec(), page, basePath });

describe('demo software pages', () => {
  it('has a sign-in page, the dashboard, the business menus, reports and settings', () => {
    expect(demoPages(app)).toEqual([
      'login',
      'dashboard',
      'milk-collection',
      'home-delivery',
      'products',
      'reports',
      'settings',
    ]);
    for (const page of demoPages(app)) {
      const html = render(page);
      expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
      expect(html).toContain('Demo · sample data');
      expect(html).toContain('<meta name="robots" content="noindex, nofollow"/>');
      expect(html).not.toMatch(/<script|style="|javascript:|\son[a-z]+="/i);
      expect(html).toContain(`/site-assets/app.css?v=${APP_CSS_VERSION}`);
    }
  });

  it('lists Dashboard first, the business menus, then Reports and Settings, and marks the page shown', () => {
    const html = render('home-delivery');
    const side = /<nav aria-label="Menu" class="side-nav">([\s\S]*?)<\/nav>/.exec(html)![1]!;
    const labels = [...side.matchAll(/<span>([^<]+)<\/span><\/a>/g)].map((m) => m[1]);
    expect(labels).toEqual([
      'Dashboard',
      'Milk Collection',
      'Home Delivery',
      'Products',
      'Reports',
      'Settings',
    ]);
    expect(side).toContain('href="/sites/mahisagar/app/home-delivery" aria-current="page"');
    // The same menu scrolls along the top on phones.
    expect(html).toContain('class="mnav"');
    // Back to the website, and sign out to the demo sign-in page.
    expect(html).toContain('href="/sites/mahisagar"');
    expect(html).toContain('href="/sites/mahisagar/app/login"');
    expect(render('dashboard', '')).toContain('href="/"');
  });

  it('draws every kind of block, with charts in SVG', () => {
    const all = demoPages(app)
      .map((p) => render(p))
      .join('');
    for (const cls of [
      'kpis',
      'k-line',
      'k-bar',
      'k-donut',
      'k-table',
      'k-board',
      'k-kanban',
      'k-schedule',
      'k-timeline',
      'k-progress',
      'k-details',
      'k-form',
    ])
      expect(all, cls).toContain(cls);
    expect(DEMO_BLOCKS).toHaveLength(12);
    const dash = render('dashboard');
    expect(dash).toMatch(/<path class="ln" d="M0\.00 /);
    expect(dash).toContain('class="bar s1"');
    expect(dash).toMatch(/class="seg s1"[^>]*stroke-dasharray="59\.20 40\.80"/);
    // Hover shows the figures, without scripts.
    expect(dash).toContain('<title>Jul: Cow milk 100, Buffalo milk 80</title>');
    const table = render('milk-collection');
    expect(table).toContain('<span class="badge good"><i></i>Paid</span>');
    expect(table).toContain('<span class="badge bad"><i></i>Overdue</span>');
    expect(table).toContain('class="num"');
    expect(render('home-delivery')).toContain('Demo only: nothing is saved.');
  });

  it('builds settings from the business and the demo, and refuses unknown pages', () => {
    const html = render('settings');
    expect(html).toContain('value="Mahisagar Dairy"');
    expect(html).toContain('value="Lunawada"');
    expect(html).toContain('Cow milk rate per fat point');
    expect(html).toContain('Users and roles');
    expect(() => render('nothing')).toThrow('Unknown demo page');
    expect(() => renderAppPage({ spec: spec(null), page: 'dashboard', basePath: '' })).toThrow('no demo');
  });

  it('opens the dashboard from the sign-in page', () => {
    const html = render('login');
    expect(html).toContain('href="/sites/mahisagar/app/dashboard"');
    expect(html).toContain('No password is needed');
  });

  it('leaves the website exactly as it was', () => {
    const site = renderSitePage({
      spec: spec(),
      page: 'home',
      basePath: '/sites/mahisagar',
      assetUrl: () => null,
    });
    const plain = renderSitePage({
      spec: spec(null),
      page: 'home',
      basePath: '/sites/mahisagar',
      assetUrl: () => null,
    });
    expect(site).toBe(plain);
    expect(SITE_CSS).not.toContain('.side-nav');
  });
});

describe('demo layout and styles', () => {
  it('fills every row of the grid', () => {
    const sum = (blocks: DemoBlock[]) => {
      const s = spans(blocks);
      let row = 0;
      for (const n of s) {
        row += n;
        if (row > 12) throw new Error(`row overflows: ${s.join(',')}`);
        if (row === 12) row = 0;
      }
      return row;
    };
    for (let i = 0; i < ALL.length; i++)
      for (let j = i; j < ALL.length; j++) expect(sum([ALL[i]!, ALL[j]!, ...ALL.slice(j)])).toBe(0);
    expect(spans([ALL[1]!, ALL[3]!])).toEqual([8, 4]);
    expect(spans([ALL[8]!, ALL[9]!, ALL[10]!])).toEqual([4, 4, 4]);
    expect(spans([ALL[3]!])).toEqual([12]);
  });

  it('animates only without a reduced-motion request', () => {
    const still = APP_CSS.replace(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*?\n\}\n?/g, '');
    expect(still).not.toMatch(/animation|transition|@keyframes/);
    expect(APP_CSS).toContain('@media (prefers-reduced-motion:no-preference)');
    expect(APP_CSS).not.toMatch(/url\(|data:|@import/);
    // A colour rule for every website palette, so the demo carries the brand.
    for (const name of Object.keys(PALETTE_COLORS)) expect(APP_CSS).toContain(`.ap-${name}{`);
  });

  it('keeps chart colours apart from the brand colour', () => {
    const c = seriesColors('#6366f1');
    expect(c[0]).toBe('#6366f1');
    expect(c).not.toContain('#8b5cf6');
    expect(new Set(c).size).toBe(6);
  });

  const line = (title: string, columns: string[], rows: string[][]) =>
    renderAppPage({
      spec: spec({ ...app, dashboard: [ALL[0]!, block('line', columns, rows, title)] }),
      page: 'dashboard',
      basePath: '',
    });
  const MONTHS = ['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'];

  it('adds up amounts, and shows the latest value of rates, prices, shares and averages', () => {
    const rate = line('Sugar rate per 50 kg bag', MONTHS, [
      ['Wholesale rate', '2080', '2090', '2110', '2120', '2140', '2150'],
    ]);
    expect(rate).toContain('<b>2,150</b><span>Wholesale rate, latest</span>');
    expect(rate).not.toContain('12,690');
    expect(line('Monthly sales, rupees', ['Jan', 'Feb'], [['Sales', '1000', '1100']])).toContain(
      '<b>₹ 2,100</b><span>Sales, total</span>',
    );
    for (const [title, name] of [
      ['Machine utilisation', 'VMC 1'],
      ['On-time delivery', 'On time %'],
      ['Average order value, rupees', 'Value'],
      ['Milk yield per cow, litres', 'Yield'],
      ['Ghee', 'Selling price'],
    ] as const)
      expect(isSummed(title, name), title).toBe(false);
    for (const [title, name] of [
      ['Milk collected per day, litres', 'Cow milk'],
      ['Orders per month', 'Orders'],
      ['Corporate sales, rupees', 'Sales'],
      ['Parts made per week', 'Pieces'],
    ] as const)
      expect(isSummed(title, name), title).toBe(true);
  });

  it('does not compare a month that is only partly over with a full one', () => {
    const html = line('Monthly billing, rupees', MONTHS, [
      ['Billing', '520000', '585000', '548000', '612000', '668000', '180000'],
    ]);
    expect(html).not.toContain('-73.1%');
    expect(html).toContain('+9.2% in Jun');
    // The month itself is still drawn and labelled
    expect(html).toContain('<title>Jul: Billing 1,80,000</title>');
  });

  it('keeps ordinary declines as they are', () => {
    const decline = line('Monthly billing, rupees', MONTHS, [
      ['Billing', '520000', '585000', '548000', '612000', '668000', '401000'],
    ]);
    expect(decline).toContain('-40.0%');
    const steady = [100, 110, 105, 112];
    expect(endsPartway(MONTHS.slice(0, 5), [[...steady, 30]])).toBe(true);
    // One series holds up, figures that jump about anyway, days, and too few points to tell
    expect(
      endsPartway(MONTHS.slice(0, 5), [
        [...steady, 30],
        [...steady, 108],
      ]),
    ).toBe(false);
    expect(endsPartway(MONTHS.slice(0, 5), [[100, 40, 120, 90, 30]])).toBe(false);
    expect(endsPartway(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], [[...steady, 30]])).toBe(false);
    expect(endsPartway(['Jan', 'Feb', 'Mar'], [[100, 110, 30]])).toBe(false);
  });

  it('reads statuses and scales', () => {
    expect(toneOf('Paid')).toBe('good');
    expect(toneOf('Not paid')).toBe('bad');
    expect(toneOf('In progress')).toBe('warn');
    expect(toneOf('Overdue')).toBe('bad');
    expect(toneOf('VIP')).toBe('info');
    expect(niceTop(620)).toBe(750);
    expect(niceTop(4.2e5)).toBe(6e5);
    expect(niceTop(0)).toBe(3);
    // A lakh of rupees reads ₹6L; a lakh of litres is never mistaken for money.
    expect(isMoney('Sales this month by product, rupees')).toBe(true);
    expect(isMoney('Milk collected per day, litres')).toBe(false);
    expect(compact(6e5, '₹')).toBe('₹6L');
    expect(compact(2.5e7, '₹')).toBe('₹2.5Cr');
    expect(compact(6e5, '')).toBe('600k');
    expect(compact(0, '₹')).toBe('0');
  });
});
