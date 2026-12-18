/** @jsxRuntime automatic */
import { createHash } from 'node:crypto';
import { demoPages, type AppIconKey, type DemoApp, type DemoBlock, type WebsiteSpec } from '@kenyx/shared';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppIcon } from './app-icons.tsx';
import { APP_STYLES } from './app-styles.ts';
import { PALETTE_COLORS, TEMPLATES } from './templates.ts';

/*
 * Demo software: an admin panel with sample data, drawn as static HTML and inline SVG with no
 * scripts, under the same Content-Security-Policy as the websites. Every screen says the figures are
 * sample data. The AI only chose and filled the blocks; every element and colour here is ours.
 */

const ASSETS = '/site-assets';
export const APP_CSS = APP_STYLES(PALETTE_COLORS);
export const APP_CSS_VERSION = createHash('sha256').update(APP_CSS).digest('hex').slice(0, 10);
export { demoPages };

export interface AppRenderInput {
  spec: WebsiteSpec;
  /** A page of the demo: login, dashboard, a module's slug, reports or settings */
  page: string;
  /** Path the website is served under, without a trailing slash; the demo is under `${basePath}/app` */
  basePath: string;
}

// ---------- Numbers ----------

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const intl = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const fmt = (n: number, cur: string) => (cur === '₹' ? inr : intl).format(n);
/** Whether a chart counts money, so its scale carries the currency. */
export const isMoney = (title: string) =>
  /[₹$€£]|\b(?:rupees?|rs|inr|sales|revenue|income|amount|payments?|bills?|billing|fees?|donations?|costs?|expenses?|profit|spend|earnings|value|price)\b/i.test(
    title,
  );
/**
 * Short axis labels. Money in rupees: ₹1.2L and ₹3Cr. Anything else (litres, orders): 12k and 1.5M,
 * so a lakh of litres is never read as rupees.
 */
export function compact(n: number, cur: string): string {
  const a = Math.abs(n);
  const r = (x: number) => String(Math.round(x * 10) / 10);
  if (!n) return '0';
  if (cur === '₹') {
    if (a >= 1e7) return `₹${r(n / 1e7)}Cr`;
    if (a >= 1e5) return `₹${r(n / 1e5)}L`;
    if (a >= 1e3) return `₹${r(n / 1e3)}k`;
    return `₹${r(n)}`;
  }
  const v = a >= 1e6 ? `${r(n / 1e6)}M` : a >= 1e3 ? `${r(n / 1e3)}k` : r(n);
  return `${cur}${v}`;
}
/** The top of a chart's scale: three equal steps of 1, 2, 2.5 or 5 times a power of ten. */
export function niceTop(max: number): number {
  if (max <= 0) return 3;
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return step * 3;
}
const num = (s: string | undefined) => Number(s) || 0;

// ---------- Words that set a tone or an icon ----------

type Tone = 'good' | 'warn' | 'bad' | 'info';
const BAD =
  /overdue|cancel|fail|breakdown|absent|out of stock|reject|lost|late|stopp|maintenance|critical|sick|unpaid|not paid|blocked|expired|returned|short/i;
const GOOD =
  /paid|done|deliver|complet|active|running|present|approv|in stock|received|ready|dispatch|closed|won|success|healthy|confirmed|passed|collected|available|settled|on time|ok\b/i;
const WARN =
  /pending|due|progress|partial|idle|wait|schedul|low|draft|open|new|hold|process|prepar|leave|review|quoted|setup|follow|planned|booked|upcoming|trial/i;
export function toneOf(status: string): Tone {
  if (BAD.test(status)) return 'bad';
  if (GOOD.test(status)) return 'good';
  if (WARN.test(status)) return 'warn';
  return 'info';
}
const KPI_ICONS: [RegExp, AppIconKey][] = [
  [
    /revenue|sales|income|amount|payment|collection|earning|due|outstanding|profit|fee|donation|₹|value|bill/i,
    'wallet',
  ],
  [/order|booking|appointment|enquir|quote|invoice/i, 'cart'],
  [/customer|client|farmer|student|member|patient|donor|visitor|staff|people/i, 'users'],
  [/stock|item|product|inventory|kg|litre|\bl\b|milk|yield|unit/i, 'package'],
  [/deliver|dispatch|route|trip/i, 'truck'],
  [/machine|job|work|task|utili/i, 'activity'],
  [/attendance|class|batch|session|day/i, 'calendar'],
];
const kpiIcon = (label: string, i: number): AppIconKey =>
  KPI_ICONS.find(([re]) => re.test(label))?.[1] ??
  (['chart', 'activity', 'users', 'package'] as const)[i % 4]!;

const initials = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'D';

/** A cell that is a figure: right-aligned, with tabular digits. */
const NUMERIC =
  /^[-+]?\s*(?:₹|\$|£|€|rs\.?)?\s*[\d,]+(?:\.\d+)?\s*(?:%|l|kg|g|km|hrs?|h|min|pcs|nos|units?|litres?|ltr|cr|k)?$/i;
const PERSON =
  /customer|client|name|farmer|student|party|member|donor|patient|staff|employee|driver|operator|teacher|vendor|supplier|buyer|guest/i;
const CODE = /^(?:#|[A-Z]{1,4}-)\w*\d/;

// ---------- Layout ----------

type Size = 'full' | 'major' | 'half' | 'minor';
function sizeOf(b: DemoBlock): Size {
  switch (b.kind) {
    case 'kpis':
    case 'table':
    case 'kanban':
    case 'schedule':
      return 'full';
    case 'line':
    case 'form':
      return 'major';
    case 'bar':
      return b.columns.length > 7 ? 'major' : 'half';
    case 'board':
      return b.rows.length > 4 ? 'full' : 'major';
    default:
      return 'minor';
  }
}
/**
 * Column spans on a 12-column grid, so every row is filled: blocks that do not take a whole row are
 * paired (8 and 4, 6 and 6, 7 and 5) or set three across, and one left alone takes the row.
 */
export function spans(blocks: DemoBlock[]): number[] {
  const sizes = blocks.map(sizeOf);
  const out: number[] = [];
  let i = 0;
  while (i < sizes.length) {
    const a = sizes[i]!;
    if (a === 'full') {
      out.push(12);
      i++;
      continue;
    }
    const b = sizes[i + 1];
    const c = sizes[i + 2];
    if (a === 'minor' && b === 'minor' && c === 'minor') {
      out.push(4, 4, 4);
      i += 3;
      continue;
    }
    if (!b || b === 'full') {
      out.push(12);
      i++;
      continue;
    }
    const pair = `${a}+${b}`;
    const split: Record<string, [number, number]> = {
      'major+minor': [8, 4],
      'minor+major': [4, 8],
      'major+half': [7, 5],
      'half+major': [5, 7],
    };
    out.push(...(split[pair] ?? [6, 6]));
    i += 2;
  }
  return out;
}

// ---------- Blocks ----------

interface Ctx {
  app: DemoApp;
  cur: string;
  /** Ids inside one page's SVGs must be unique */
  uid: () => string;
}

function Card({
  block,
  span,
  children,
  extra,
}: {
  block: DemoBlock;
  span: number;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className={`card k-${block.kind} sp-${span}`}>
      <header className="ch">
        <h2>{block.title}</h2>
        {extra ?? (
          <span className="ch-more" aria-hidden="true">
            <AppIcon name="more" />
          </span>
        )}
      </header>
      {children}
    </section>
  );
}

function Spark({ seed, up }: { seed: string; up: boolean }) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pts = Array.from({ length: 9 }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    const wobble = ((h >>> 8) % 100) / 100 - 0.5;
    const trend = up ? i / 8 : 1 - i / 8;
    return [i * 12.5, 26 - (trend * 18 + wobble * 8 + 2)] as const;
  });
  const d = pts
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${Math.max(2, Math.min(28, y)).toFixed(1)}`)
    .join(' ');
  return (
    <svg
      className="spark"
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={`${d} L100 30 L0 30 Z`} className="spark-a" />
      <path d={d} className="spark-l" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Kpis({ block }: { block: DemoBlock }) {
  return (
    <section className="kpis sp-12" aria-label={block.title}>
      {block.rows.map(([label = '', value = '', change = '', note = ''], i) => {
        const down = /^\s*-/.test(change) || /^\s*−/.test(change);
        const up = /^\s*\+/.test(change);
        return (
          <div className="kpi" key={i}>
            <div className="kpi-top">
              <span className={`kpi-ic s${(i % 6) + 1}`}>
                <AppIcon name={kpiIcon(label, i)} />
              </span>
              <span className="kpi-l">{label}</span>
            </div>
            <div className="kpi-v">{value}</div>
            <div className="kpi-f">
              {change && (
                <span className={`delta ${down ? 'down' : up ? 'up' : 'flat'}`}>
                  {(up || down) && <AppIcon name={down ? 'down' : 'up'} />}
                  {change}
                </span>
              )}
              {note && <span className="kpi-n">{note}</span>}
            </div>
            <Spark seed={label} up={!down} />
          </div>
        );
      })}
    </section>
  );
}

function Legend({ names }: { names: string[] }) {
  if (names.length < 2) return null;
  return (
    <ul className="legend-inline">
      {names.map((n, i) => (
        <li key={n}>
          <i className={`sw s${i + 1}`} />
          {n}
        </li>
      ))}
    </ul>
  );
}

/** Y-axis labels at the top, two thirds, one third and zero of the scale. */
function YAxis({ top, cur }: { top: number; cur: string }) {
  return (
    <div className="yax" aria-hidden="true">
      {[1, 2 / 3, 1 / 3, 0].map((f, i) => (
        <span key={i} className={`y${i}`}>
          {compact(top * f, cur)}
        </span>
      ))}
    </div>
  );
}
const Grid = () => (
  <g className="gridlines">
    {[0, 100 / 3, 200 / 3, 100].map((y) => (
      <line key={y} x1="0" x2="100" y1={y} y2={y} vectorEffect="non-scaling-stroke" />
    ))}
  </g>
);

/** Figures that are never added up over time: rates, prices, shares, averages and levels. */
const NOT_SUMMED =
  /%|\b(?:rates?|pric(?:e|es|ing)|mrp|averages?|avg|mean|median|percent(?:age)?|margin|ratio|utili[sz]ation|occupancy|efficiency|temperature|rating|in stock|stock levels?|balance|outstanding)\b|\bper (?:[\d.]+ ?)?(?:kg|kilo|g|gram|quintal|ton(?:ne)?|l|lit(?:re|er)|ml|bag|box|carton|case|tin|pack(?:et)?|piece|pcs?|unit|item|dozen|met(?:re|er)|km|sq ?ft|hour|order|bill|visit|trip|customer|client|patient|student|cow|animal|head|person)\b/i;
export const isSummed = (title: string, series: string): boolean =>
  !NOT_SUMMED.test(title) && !NOT_SUMMED.test(series);

const PERIOD =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|w(?:ee)?k? ?\d+)\b/i;
/**
 * Whether the last month or week looks only partly over, so comparing it with a full one would
 * mislead: after steady periods (no step above 30%), every series falls by more than half at once.
 * An ordinary decline, or a fall in figures that go up and down anyway, is never taken for one.
 */
export function endsPartway(labels: string[], series: number[][]): boolean {
  if (labels.length < 4 || !labels.every((l) => PERIOD.test(l.trim()))) return false;
  return series.every((values) => {
    const full = values.slice(0, -1);
    const steady = full.every((v, i) => v > 0 && (i === 0 || Math.abs(v / full[i - 1]! - 1) <= 0.3));
    return steady && values.at(-1)! < full.at(-1)! * 0.5;
  });
}

function LineChart({ block, span, ctx }: { block: DemoBlock; span: number; ctx: Ctx }) {
  const labels = block.columns;
  const series = block.rows.map((r) => ({ name: r[0]!, values: r.slice(1).map(num) }));
  const top = niceTop(Math.max(...series.flatMap((s) => s.values)));
  const x = (i: number) => (labels.length < 2 ? 50 : (i / (labels.length - 1)) * 100);
  const y = (v: number) => 100 - (v / top) * 100;
  const ids = series.map(() => ctx.uid());
  const first = series[0]!;
  const summed = isSummed(block.title, first.name);
  const figure = summed ? first.values.reduce((a, b) => a + b, 0) : (first.values.at(-1) ?? 0);
  // The change compares full periods: a month that is only partly over is drawn but not compared.
  const partway =
    summed &&
    endsPartway(
      labels,
      series.map((s) => s.values),
    );
  const full = partway ? first.values.slice(0, -1) : first.values;
  const last = full.at(-1) ?? 0;
  const prev = full.at(-2) ?? last;
  const change = prev ? ((last - prev) / prev) * 100 : 0;
  return (
    <Card block={block} span={span} extra={<Legend names={series.map((s) => s.name)} />}>
      <div className="chart-sum">
        <b>{isMoney(block.title) ? `${ctx.cur} ${fmt(figure, ctx.cur)}` : fmt(figure, ctx.cur)}</b>
        <span>{summed ? `${first.name}, total` : `${first.name}, latest`}</span>
        {prev > 0 && (
          <span className={`delta ${change < 0 ? 'down' : 'up'}`}>
            <AppIcon name={change < 0 ? 'down' : 'up'} />
            {`${change >= 0 ? '+' : ''}${change.toFixed(1)}%${partway ? ` in ${labels.at(-2)}` : ''}`}
          </span>
        )}
      </div>
      <div className="chart">
        <YAxis top={top} cur={isMoney(block.title) ? ctx.cur : ''} />
        <div className="plot">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${block.title}: line chart`}
          >
            <defs>
              {ids.map((id, si) => (
                <linearGradient key={id} id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" className={`st s${si + 1}`} />
                  <stop offset="1" className={`st0 s${si + 1}`} />
                </linearGradient>
              ))}
            </defs>
            <Grid />
            {series.map((s, si) => {
              const pts = s.values.map((v, i) => `${x(i).toFixed(2)} ${y(v).toFixed(2)}`);
              return (
                <g key={si} className={`ser s${si + 1}`}>
                  {/* Only the first series is filled, so a second one never hides it */}
                  {si === 0 && (
                    <path
                      className="area"
                      d={`M0 100 L${pts.join(' L')} L100 100 Z`}
                      fill={`url(#${ids[si]})`}
                    />
                  )}
                  <path className="ln" d={`M${pts.join(' L')}`} vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
            {labels.map((l, i) => (
              <rect
                key={i}
                className="hit"
                x={Math.max(0, x(i) - 50 / Math.max(1, labels.length - 1))}
                width={100 / Math.max(1, labels.length - 1)}
                y="0"
                height="100"
              >
                <title>{`${l}: ${series.map((s) => `${s.name} ${fmt(s.values[i] ?? 0, ctx.cur)}`).join(', ')}`}</title>
              </rect>
            ))}
          </svg>
        </div>
        <div className={labels.length > 6 ? 'xax dense' : 'xax'} aria-hidden="true">
          {labels.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      </div>
    </Card>
  );
}

function BarChart({ block, span, ctx }: { block: DemoBlock; span: number; ctx: Ctx }) {
  const labels = block.columns;
  const series = block.rows.map((r) => ({ name: r[0]!, values: r.slice(1).map(num) }));
  const top = niceTop(Math.max(...series.flatMap((s) => s.values)));
  const slot = 100 / labels.length;
  const group = slot * 0.62;
  const w = group / series.length;
  return (
    <Card block={block} span={span} extra={<Legend names={series.map((s) => s.name)} />}>
      <div className="chart">
        <YAxis top={top} cur={isMoney(block.title) ? ctx.cur : ''} />
        <div className="plot">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${block.title}: bar chart`}
          >
            <Grid />
            <g className="bars">
              {labels.map((l, i) => (
                <g key={i} className="bg">
                  {series.map((s, si) => {
                    const v = s.values[i] ?? 0;
                    const h = (v / top) * 100;
                    return (
                      <rect
                        key={si}
                        className={`bar s${si + 1}`}
                        x={(i * slot + (slot - group) / 2 + si * w + w * 0.06).toFixed(2)}
                        width={(w * 0.88).toFixed(2)}
                        y={(100 - h).toFixed(2)}
                        height={h.toFixed(2)}
                      >
                        <title>{`${l} · ${s.name}: ${fmt(v, ctx.cur)}`}</title>
                      </rect>
                    );
                  })}
                </g>
              ))}
            </g>
          </svg>
        </div>
        <div className={labels.length > 6 ? 'xax even dense' : 'xax even'} aria-hidden="true">
          {labels.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      </div>
    </Card>
  );
}

function Donut({ block, span, ctx }: { block: DemoBlock; span: number; ctx: Ctx }) {
  const parts = block.rows.map((r) => ({ label: r[0]!, value: num(r[1]) }));
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  let at = 0;
  return (
    <Card block={block} span={span}>
      <div className="donut-wrap">
        <div className="donut">
          <svg viewBox="0 0 42 42" role="img" aria-label={`${block.title}: share of the total`}>
            <circle className="track" cx="21" cy="21" r="15.9155" />
            {parts.map((p, i) => {
              const pct = (p.value / total) * 100;
              const seg = (
                <circle
                  key={i}
                  className={`seg s${i + 1}`}
                  cx="21"
                  cy="21"
                  r="15.9155"
                  strokeDasharray={`${Math.max(0.1, pct - 0.8).toFixed(2)} ${(100 - Math.max(0.1, pct - 0.8)).toFixed(2)}`}
                  strokeDashoffset={(25 - at).toFixed(2)}
                >
                  <title>{`${p.label}: ${fmt(p.value, ctx.cur)} (${pct.toFixed(0)}%)`}</title>
                </circle>
              );
              at += pct;
              return seg;
            })}
          </svg>
          <div className="donut-c">
            <b>{compact(total, isMoney(block.title) ? ctx.cur : '')}</b>
            <small>Total</small>
          </div>
        </div>
        <ul className="legend">
          {parts.map((p, i) => (
            <li key={i}>
              <i className={`sw s${i + 1}`} />
              <span>{p.label}</span>
              <b>{`${((p.value / total) * 100).toFixed(0)}%`}</b>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

const Badge = ({ text }: { text: string }) => (
  <span className={`badge ${toneOf(text)}`}>
    <i />
    {text}
  </span>
);

function Table({ block, span }: { block: DemoBlock; span: number }) {
  const statusCol = block.columns.findIndex((c) => /status|stage|state/i.test(c));
  const personCol = block.columns.findIndex((c, i) => i < 3 && PERSON.test(c));
  const statuses = statusCol < 0 ? [] : [...new Set(block.rows.map((r) => r[statusCol]!).filter(Boolean))];
  const numeric = block.columns.map((_, ci) => {
    const vals = block.rows.map((r) => r[ci] ?? '').filter(Boolean);
    return vals.length > 0 && vals.every((v) => NUMERIC.test(v));
  });
  return (
    <Card block={block} span={span}>
      <div className="tools">
        <span className="tsearch">
          <AppIcon name="search" />
          <span>{block.title.length <= 26 ? `Search ${block.title.toLowerCase()}` : 'Search…'}</span>
        </span>
        <div className="chips" aria-hidden="true">
          <span className="chip on">
            All <i>{block.rows.length}</i>
          </span>
          {statuses.slice(0, 4).map((s) => (
            <span className="chip" key={s}>
              {s} <i>{block.rows.filter((r) => r[statusCol] === s).length}</i>
            </span>
          ))}
          <span className="chip ghost">
            <AppIcon name="filter" />
            Filter
          </span>
        </div>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label={block.title}>
        <table>
          <thead>
            <tr>
              {block.columns.map((c, i) => (
                <th key={i} className={numeric[i] ? 'num' : undefined} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((cell, ci) => (
                  <td key={ci} className={numeric[ci] ? 'num' : ci === 0 ? 'first' : undefined}>
                    {ci === statusCol && cell ? (
                      <Badge text={cell} />
                    ) : ci === personCol && cell ? (
                      <span className="person">
                        <span className={`av s${(ri % 6) + 1}`}>{initials(cell)}</span>
                        {cell}
                      </span>
                    ) : ci === 0 && CODE.test(cell) ? (
                      <span className="code">{cell}</span>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="tfoot">
        <span>{`Showing 1–${block.rows.length} of ${block.rows.length}`}</span>
        <span className="pager" aria-hidden="true">
          <span>Previous</span>
          <span className="on">1</span>
          <span>Next</span>
        </span>
      </footer>
    </Card>
  );
}

function Board({ block, span }: { block: DemoBlock; span: number }) {
  return (
    <Card block={block} span={span}>
      <div className="tiles">
        {block.rows.map(([name = '', status = '', detail = '', pct = ''], i) => (
          <div className={`tile t-${toneOf(status)}`} key={i}>
            <div className="tile-h">
              <b>{name}</b>
              <Badge text={status} />
            </div>
            {detail && <p>{detail}</p>}
            {pct !== '' && (
              <div className="meter">
                <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <rect className="mt" width="100" height="6" rx="3" />
                  <rect className="mf" width={num(pct)} height="6" rx="3" />
                </svg>
                <span>{`${num(pct)}%`}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Kanban({ block, span }: { block: DemoBlock; span: number }) {
  return (
    <Card block={block} span={span}>
      <div className="kb" tabIndex={0} role="region" aria-label={block.title}>
        {block.columns.map((stage, si) => {
          const cards = block.rows.filter((r) => r[0] === stage);
          return (
            <div className="kcol" key={si}>
              <div className="kh">
                <i className={`sw s${si + 1}`} />
                <span>{stage}</span>
                <em>{cards.length}</em>
              </div>
              {cards.map((c, i) => (
                <div className={`kcard s${si + 1}`} key={i}>
                  <b>{c[1]}</b>
                  {c[2] && <p>{c[2]}</p>}
                </div>
              ))}
              {!cards.length && <p className="empty">Nothing here</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Schedule({ block, span }: { block: DemoBlock; span: number }) {
  return (
    <Card block={block} span={span}>
      <div className="sch" tabIndex={0} role="region" aria-label={block.title}>
        {block.columns.map((day, di) => {
          const events = block.rows.filter((r) => r[0] === day);
          return (
            <div className="sday" key={di}>
              <div className="sdh">
                <span>{day}</span>
                <em>{events.length}</em>
              </div>
              {events.map((e, i) => (
                <div className={`ev s${((di + i) % 6) + 1}`} key={i}>
                  {e[1] && <time>{e[1]}</time>}
                  <b>{e[2]}</b>
                  {e[3] && <p>{e[3]}</p>}
                </div>
              ))}
              {!events.length && <p className="empty">Free</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Timeline({ block, span }: { block: DemoBlock; span: number }) {
  return (
    <Card block={block} span={span}>
      <ol className="tl">
        {block.rows.map(([when = '', what = '', detail = ''], i) => (
          <li key={i}>
            <span className={`tl-dot s${(i % 6) + 1}`} aria-hidden="true" />
            <div>
              <b>{what}</b>
              {detail && <p>{detail}</p>}
            </div>
            {when && <time>{when}</time>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Progress({ block, span, ctx }: { block: DemoBlock; span: number; ctx: Ctx }) {
  return (
    <Card block={block} span={span}>
      <ul className="pg">
        {block.rows.map(([label = '', value = '0', target = '1'], i) => {
          const pct = Math.max(0, Math.min(100, (num(value) / Math.max(1, num(target))) * 100));
          return (
            <li key={i}>
              <div className="pg-h">
                <span>{label}</span>
                <b>
                  {fmt(num(value), ctx.cur)}
                  <small>{` / ${fmt(num(target), ctx.cur)}`}</small>
                </b>
              </div>
              <div className="meter">
                <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <rect className="mt" width="100" height="8" rx="4" />
                  <rect
                    className={`mf ${pct < 25 ? 'lowfill' : `s${(i % 6) + 1}`}`}
                    width={pct.toFixed(1)}
                    height="8"
                    rx="4"
                  />
                </svg>
                <span>{`${pct.toFixed(0)}%`}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Details({ block, span }: { block: DemoBlock; span: number }) {
  const [first, ...rest] = block.rows;
  return (
    <Card block={block} span={span}>
      <div className="det-h">
        {/* A code such as F-014 makes poor initials; the name in the title reads better. */}
        <span className="av big s1">
          {initials(
            first?.[1] && !/\d/.test(first[1]) ? first[1] : (block.title.split(':').at(-1) ?? block.title),
          )}
        </span>
        <div>
          <b>{first?.[1]}</b>
          <small>{first?.[0]}</small>
        </div>
      </div>
      <dl className="dl">
        {rest.map(([k = '', v = ''], i) => (
          <div key={i}>
            <dt>{k}</dt>
            <dd>{toneOf(v) !== 'info' && v.length < 24 ? <Badge text={v} /> : v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Form({ block, span }: { block: DemoBlock; span: number }) {
  return (
    <Card block={block} span={span}>
      <div className="form">
        <div className="fields">
          {block.rows.map(([label = '', value = '', type = 'text'], i) => (
            <label className="fld" key={i}>
              <span>{label}</span>
              <span className={`input ${type}`}>
                <input type="text" value={value} readOnly aria-readonly="true" />
                {type === 'select' && <AppIcon name="chevron" />}
                {type === 'date' && <AppIcon name="calendar" />}
              </span>
            </label>
          ))}
        </div>
        <div className="form-acts">
          <span className="hint">Demo only: nothing is saved.</span>
          <button type="button" className="btn ghost">
            Cancel
          </button>
          <button type="button" className="btn">
            Save
          </button>
        </div>
      </div>
    </Card>
  );
}

function Block({ block, span, ctx }: { block: DemoBlock; span: number; ctx: Ctx }) {
  switch (block.kind) {
    case 'kpis':
      return <Kpis block={block} />;
    case 'line':
      return <LineChart block={block} span={span} ctx={ctx} />;
    case 'bar':
      return <BarChart block={block} span={span} ctx={ctx} />;
    case 'donut':
      return <Donut block={block} span={span} ctx={ctx} />;
    case 'table':
      return <Table block={block} span={span} />;
    case 'board':
      return <Board block={block} span={span} />;
    case 'kanban':
      return <Kanban block={block} span={span} />;
    case 'schedule':
      return <Schedule block={block} span={span} />;
    case 'timeline':
      return <Timeline block={block} span={span} />;
    case 'progress':
      return <Progress block={block} span={span} ctx={ctx} />;
    case 'details':
      return <Details block={block} span={span} />;
    case 'form':
      return <Form block={block} span={span} />;
  }
}

function Blocks({ blocks, ctx }: { blocks: DemoBlock[]; ctx: Ctx }) {
  const s = spans(blocks);
  return (
    <div className="grid">
      {blocks.map((b, i) => (
        <Block key={i} block={b} span={s[i]!} ctx={ctx} />
      ))}
    </div>
  );
}

// ---------- Pages ----------

interface PageInfo {
  title: string;
  lead: string;
  icon: AppIconKey;
  actions: ReactNode;
  body: ReactNode;
}

const Btn = ({
  children,
  ghost,
  icon,
}: {
  children: ReactNode;
  ghost?: boolean;
  icon?: 'plus' | 'download';
}) => (
  <button type="button" className={ghost ? 'btn ghost' : 'btn'} title="Demo only">
    {icon && <AppIcon name={icon} />}
    {children}
  </button>
);
const Period = ({ label }: { label: string }) => (
  <span className="period" aria-hidden="true">
    <AppIcon name="calendar" />
    {label}
    <AppIcon name="chevron" />
  </span>
);

function settingsBlocks(spec: WebsiteSpec, app: DemoApp): DemoBlock[] {
  const profile: DemoBlock = {
    kind: 'form',
    title: 'Business profile',
    columns: [],
    rows: [
      ['Business name', spec.business_name, 'text'],
      ...(spec.profile?.area ? [['Area', spec.profile.area, 'text']] : []),
      ['Currency', app.currency === '₹' ? 'Indian rupee (₹)' : app.currency, 'select'],
      ['Financial year', 'April to March', 'select'],
      ['Language', 'English', 'select'],
    ],
  };
  const own: DemoBlock[] = app.settings.length
    ? [
        {
          kind: 'form',
          title: `${app.app_name} settings`,
          columns: [],
          rows: app.settings.map((s) => [s.label, s.value, 'text']),
        },
      ]
    : [];
  const roles: DemoBlock[] = app.roles.length
    ? [
        {
          kind: 'table',
          title: 'Users and roles',
          columns: ['Role', 'What they can do', 'Status'],
          rows: app.roles.map((r) => [r.role, r.access, 'Active']),
        },
      ]
    : [];
  return [profile, ...own, ...roles];
}

function pageInfo(spec: WebsiteSpec, app: DemoApp, slug: string, ctx: Ctx): PageInfo | null {
  if (slug === 'dashboard')
    return {
      title: 'Dashboard',
      lead: `How ${spec.business_name} could look at its day, in one place. Every figure here is sample data.`,
      icon: 'grid',
      actions: (
        <>
          <Period label="This month" />
          <Btn ghost icon="download">
            Export
          </Btn>
        </>
      ),
      body: <Blocks blocks={app.dashboard} ctx={ctx} />,
    };
  if (slug === 'reports')
    return {
      title: 'Reports',
      lead: `Reports ${spec.business_name} could download at any time, shown with sample data.`,
      icon: 'chart',
      actions: (
        <>
          <Period label="This year" />
          <Btn icon="download">Download</Btn>
        </>
      ),
      body: <Blocks blocks={app.reports} ctx={ctx} />,
    };
  if (slug === 'settings')
    return {
      title: 'Settings',
      lead: 'Business details, preferences and who can use the software.',
      icon: 'settings',
      actions: <Btn>Save changes</Btn>,
      body: <Blocks blocks={settingsBlocks(spec, app)} ctx={ctx} />,
    };
  const m = app.modules.find((x) => x.slug === slug);
  if (!m) return null;
  return {
    title: m.name,
    lead: m.summary,
    icon: m.icon,
    actions: (
      <>
        <Btn ghost icon="download">
          Export
        </Btn>
        {m.action && <Btn icon="plus">{m.action}</Btn>}
      </>
    ),
    body: <Blocks blocks={m.blocks} ctx={ctx} />,
  };
}

function paletteOf(spec: WebsiteSpec): string {
  const d = spec.design?.palette;
  if (d && d in PALETTE_COLORS) return d;
  return TEMPLATES[spec.theme.template_key].palettes[spec.theme.palette];
}

function Head({ title, app }: { title: string; app: DemoApp }) {
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex, nofollow" />
      <title>{`${title} · ${app.app_name} (demo)`}</title>
      <link rel="stylesheet" href={`${ASSETS}/fonts/bricolage-grotesque/index.css`} />
      <link rel="stylesheet" href={`${ASSETS}/app.css?v=${APP_CSS_VERSION}`} />
    </head>
  );
}

const DemoPill = () => (
  <span className="demo-pill">
    <i />
    Demo · sample data
  </span>
);

function Login({
  spec,
  app,
  href,
  site,
}: {
  spec: WebsiteSpec;
  app: DemoApp;
  href: (p: string) => string;
  site: string;
}) {
  return (
    <html lang="en">
      <Head title="Sign in" app={app} />
      <body className={`app login ap-${paletteOf(spec)}`}>
        <main className="auth" id="main">
          <section className="auth-art" aria-label={app.app_name}>
            <div className="auth-brand">
              <span className="logo">{initials(spec.business_name)}</span>
              <span>
                <b>{app.app_name}</b>
                <small>{spec.business_name}</small>
              </span>
            </div>
            <div className="auth-copy">
              <h1>{`Run ${spec.business_name} from one screen`}</h1>
              <ul>
                {app.modules.slice(0, 5).map((m) => (
                  <li key={m.slug}>
                    <AppIcon name={m.icon} />
                    <span>
                      <b>{m.name}</b>
                      <small>{m.summary}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <DemoPill />
            <span className="orb o1" aria-hidden="true" />
            <span className="orb o2" aria-hidden="true" />
          </section>
          <section className="auth-form">
            <div className="auth-card">
              <h2>Sign in</h2>
              <p>This is a demo with sample data. No password is needed.</p>
              <label className="fld">
                <span>Email or phone</span>
                <span className="input">
                  <input type="text" value="owner@demo" readOnly aria-readonly="true" />
                </span>
              </label>
              <label className="fld">
                <span>Password</span>
                <span className="input">
                  <input type="password" value="demo-password" readOnly aria-readonly="true" />
                  <AppIcon name="lock" />
                </span>
              </label>
              <a className="btn wide" href={href('dashboard')}>
                Open the demo dashboard
              </a>
              <p className="auth-note">
                <AppIcon name="shield" />
                Nothing is saved and no real data is shown.
              </p>
              <a className="auth-back" href={site}>
                Back to the website
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}

/**
 * Renders one page of a website's demo software to static HTML. Throws for a page the demo does
 * not have, or a website without a demo.
 */
export function renderAppPage({ spec, page: slug, basePath }: AppRenderInput): string {
  const app = spec.demo_app;
  if (!app) throw new Error('This website has no demo software');
  const href = (p: string) => `${basePath}/app/${p}`;
  const site = basePath || '/';
  if (slug === 'login')
    return `<!DOCTYPE html>${renderToStaticMarkup(<Login spec={spec} app={app} href={href} site={site} />)}`;
  let n = 0;
  const ctx: Ctx = { app, cur: app.currency, uid: () => `g${++n}` };
  const info = pageInfo(spec, app, slug, ctx);
  if (!info) throw new Error(`Unknown demo page "${slug}"`);
  const menu: { slug: string; name: string; icon: AppIconKey }[] = [
    { slug: 'dashboard', name: 'Dashboard', icon: 'grid' },
    ...app.modules.map((m) => ({ slug: m.slug, name: m.name, icon: m.icon })),
  ];
  const general: typeof menu = [
    { slug: 'reports', name: 'Reports', icon: 'chart' },
    { slug: 'settings', name: 'Settings', icon: 'settings' },
  ];
  const item = (m: (typeof menu)[number]) => (
    <li key={m.slug}>
      <a href={href(m.slug)} aria-current={m.slug === slug ? 'page' : undefined}>
        <AppIcon name={m.icon} />
        <span>{m.name}</span>
      </a>
    </li>
  );
  const logo = <span className="logo">{initials(spec.business_name)}</span>;
  const html = renderToStaticMarkup(
    <html lang="en">
      <Head title={info.title} app={app} />
      <body className={`app ap-${paletteOf(spec)}`}>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <div className="shell">
          <aside className="side">
            <a className="side-brand" href={href('dashboard')}>
              {logo}
              <span>
                <b>{app.app_name}</b>
                <small>{spec.business_name}</small>
              </span>
            </a>
            <nav aria-label="Menu" className="side-nav">
              <p className="side-label">Menu</p>
              <ul>{menu.map(item)}</ul>
              <p className="side-label">General</p>
              <ul>{general.map(item)}</ul>
            </nav>
            <div className="side-foot">
              <div className="demo-card">
                <b>
                  <i />
                  Demo software
                </b>
                <small>Every name and figure is sample data.</small>
                <a href={site}>
                  <AppIcon name="globe" />
                  View the website
                </a>
              </div>
            </div>
          </aside>
          <div className="main">
            <header className="topbar">
              <a className="tb-brand" href={href('dashboard')} aria-label={`${app.app_name}, dashboard`}>
                {logo}
                <b>{app.app_name}</b>
              </a>
              <div className="tb-title">
                <span className="crumb">{app.app_name}</span>
                <span className="crumb-sep" aria-hidden="true">
                  /
                </span>
                <b>{info.title}</b>
              </div>
              <span className="search" aria-hidden="true">
                <AppIcon name="search" />
                <span>Search anything…</span>
                <kbd>Ctrl K</kbd>
              </span>
              <DemoPill />
              <span className="bell" aria-hidden="true">
                <AppIcon name="bell" />
                <i />
              </span>
              <a className="who" href={href('login')} title="Sign out of the demo">
                <span className="av s1">DU</span>
                <span className="who-t">
                  <b>Demo user</b>
                  <small>Owner</small>
                </span>
                <AppIcon name="logout" />
              </a>
            </header>
            <nav className="mnav" aria-label="Menu on small screens">
              <ul>{[...menu, ...general].map(item)}</ul>
            </nav>
            <main className="content" id="main">
              <div className="phead">
                <div className="phead-t">
                  <span className="phead-ic" aria-hidden="true">
                    <AppIcon name={info.icon} />
                  </span>
                  <div>
                    <h1>{info.title}</h1>
                    <p>{info.lead}</p>
                  </div>
                </div>
                <div className="pacts">{info.actions}</div>
              </div>
              {info.body}
              <p className="fine">
                {`Demo software made for ${spec.business_name}. Every name, number and record on this screen is sample data for illustration, not the business's own records. Buttons do not save anything.`}
              </p>
            </main>
          </div>
        </div>
      </body>
    </html>,
  );
  return `<!DOCTYPE html>${html}`;
}
