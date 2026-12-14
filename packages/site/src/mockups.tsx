/** @jsxRuntime automatic */
import type { MockupKind } from '@kenyx/shared';
import { columnsFor } from './layout.ts';
import { finalOf, Seq, statesOf } from './live.tsx';

/*
 * Sample screens of a digital product that does not exist yet: drawn in HTML and CSS, filled with
 * made-up sample rows, and always marked "Sample" so that nobody reads them as live data. A cell may
 * hold a short sequence ("182/4→186/4→192/5") that plays in place, like a live screen.
 */

/** Written in code, never by the AI: what a visitor needs to know about the screen below it. */
export const MOCKUP_NOTES: Record<MockupKind, string> = {
  scores: 'A sample of how live scores could look. Teams and scores are made up.',
  fixtures: 'A sample list of upcoming matches. Teams, dates and venues are made up.',
  table: 'A sample points table. Teams and numbers are made up.',
  games: 'A sample of the games screen. The games shown are ideas, not finished products.',
  listings: 'A sample of how listings could look. Every entry is made up.',
  dashboard: 'A sample dashboard. Every figure is made up.',
  articles: 'A sample of how articles could look. Headlines are made up.',
};

const cell = (row: string[], i: number) => row[i]?.trim() ?? '';
const LIVE = /\blive\b/i;
/** A cell that may change over time; off staggers rows so they do not change together. */
const Val = ({ text, off = 0 }: { text: string; off?: number }) => <Seq states={statesOf(text)} off={off} />;
const tidy = (s: string) => s.replace(LIVE, '').replace(/^[\s·|,-]+|[\s·|,-]+$/g, '');

/** A line of short items gliding sideways; the copy is hidden from assistive technology. */
function Ticker({ items, label }: { items: string[]; label: string }) {
  if (items.length < 2) return null;
  const list = (copy: boolean) => (
    <ul className={`mk-tick${copy ? ' copy' : ''}`} aria-hidden={copy ? 'true' : undefined}>
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
  return (
    <div className="mk-ticker" aria-label={label}>
      <span className="mk-ticker-tag" aria-hidden="true">
        {label}
      </span>
      <div className="mk-ticker-track">
        {list(false)}
        {list(true)}
      </div>
    </div>
  );
}

function Scores({ rows }: { rows: string[][] }) {
  const first = rows[0] ?? [];
  return (
    <>
      <ul className={`mk-scores fit cols-${columnsFor(rows.length)}`}>
        {rows.map((r, n) => {
          const status = statesOf(cell(r, 4));
          const live = status.some((s) => LIVE.test(s));
          const notes = status.map(tidy).filter(Boolean);
          const balls = cell(r, 5)
            .split(/[\s·,]+/)
            .filter((b) => /^(?:[0-6]|w|wd|nb)$/i.test(b))
            .slice(0, 6);
          return (
            <li key={n}>
              <div className="mk-team">
                <span className="mk-badge" aria-hidden="true">
                  {cell(r, 0).slice(0, 1)}
                </span>
                <span className="mk-name">{cell(r, 0)}</span>
                <strong>
                  <Val text={cell(r, 1)} off={n} />
                </strong>
              </div>
              <div className="mk-team">
                <span className="mk-badge b2" aria-hidden="true">
                  {cell(r, 2).slice(0, 1)}
                </span>
                <span className="mk-name">{cell(r, 2)}</span>
                <strong>
                  <Val text={cell(r, 3)} off={n} />
                </strong>
              </div>
              {balls.length ? (
                <ol className="mk-balls" aria-label="Recent balls (sample)">
                  {balls.map((b, i) => (
                    <li key={i} className={`b${i}${/^w$/i.test(b) ? ' w' : /^[46]$/.test(b) ? ' big' : ''}`}>
                      {b}
                    </li>
                  ))}
                </ol>
              ) : null}
              <p className="mk-status">
                {live ? <span className="mk-live">Live</span> : null}
                {notes.length ? <Seq states={notes} off={n} /> : null}
              </p>
            </li>
          );
        })}
      </ul>
      {first.length >= 4 ? (
        <div className="mk-meters">
          <div className="mk-meter">
            <span className="mk-muted">Chase progress</span>
            <span className="mk-track" aria-hidden="true">
              <span className="mk-fill chase" />
            </span>
          </div>
          <div className="mk-meter">
            <span className="mk-muted">
              Win prediction: {cell(first, 0)} or {cell(first, 2)}
            </span>
            <span className="mk-track two" aria-hidden="true">
              <span className="mk-fill swing" />
            </span>
          </div>
        </div>
      ) : null}
      <Ticker
        label="Scores"
        items={rows
          .filter((r) => r.length >= 4)
          .map((r) => `${cell(r, 0)} ${finalOf(cell(r, 1))} · ${cell(r, 2)} ${finalOf(cell(r, 3))}`)}
      />
    </>
  );
}

function Fixtures({ rows }: { rows: string[][] }) {
  return (
    <ul className="mk-fixtures">
      {rows.map((r, n) => (
        <li key={n}>
          <strong>{cell(r, 0)}</strong>
          <span>
            <Val text={cell(r, 1)} off={n} />
          </span>
          <span className="mk-muted">{cell(r, 2)}</span>
        </li>
      ))}
    </ul>
  );
}

function Table({ rows, heading }: { rows: string[][]; heading: string }) {
  const [head = [], ...body] = rows;
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => cell(r, i));
  return (
    <div className="mk-table-wrap">
      <table className="mk-table">
        <caption className="mk-sr">{`${heading} (sample)`}</caption>
        <thead>
          <tr>
            {pad(head).map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, n) => (
            <tr key={n}>
              {pad(r).map((c, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {c}
                  </th>
                ) : (
                  <td key={i}>
                    <Val text={c} off={n} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Games({ rows }: { rows: string[][] }) {
  return (
    <>
      <p className="mk-countdown">
        <span className="mk-pulse" aria-hidden="true" />
        Next question in <Count5 />
      </p>
      <ul className={`mk-games fit cols-${columnsFor(rows.length)}`}>
        {rows.map((r, n) => (
          <li key={n} className={`g${n % 4}`}>
            <span className="mk-art" aria-hidden="true">
              {cell(r, 0).slice(0, 1)}
            </span>
            <strong>{cell(r, 0)}</strong>
            {cell(r, 1) ? (
              <span className="mk-muted">
                <Val text={cell(r, 1)} off={n} />
              </span>
            ) : null}
            <span className="mk-btn">{cell(r, 2) || 'Play'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
const Count5 = () => (
  <>
    <span className="cnt cnt-down" aria-hidden="true" />
    <span className="mk-sr">0:05</span>
  </>
);

/** Listings and articles share one card: a picture block, a category and a title. */
function Cards({ rows, kind }: { rows: string[][]; kind: 'listings' | 'articles' }) {
  return (
    <>
      <ul className={`mk-cards mk-${kind} fit cols-${columnsFor(rows.length)}`}>
        {rows.map((r, n) => (
          <li key={n}>
            <span className={`mk-thumb t${n % 4}`} aria-hidden="true" />
            {cell(r, 1) ? <span className="mk-chip">{cell(r, 1)}</span> : null}
            <strong>{cell(r, 0)}</strong>
            {cell(r, 2) ? (
              <span className="mk-muted">
                <Val text={cell(r, 2)} off={n} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {kind === 'articles' ? <Ticker label="Headlines" items={rows.map((r) => cell(r, 0))} /> : null}
    </>
  );
}

const amount = (s: string) => {
  const n = parseFloat(finalOf(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Up to four figures on cards, and a bar chart of every row that has a number. */
function Dashboard({ rows }: { rows: string[][] }) {
  const kpis = rows.slice(0, 4);
  const bars = rows
    .map((r) => ({ label: cell(r, 0), value: amount(cell(r, 1)) }))
    .filter((b): b is { label: string; value: number } => b.value !== null && b.value > 0);
  const max = Math.max(...bars.map((b) => b.value), 1);
  return (
    <div className="mk-dash">
      <ul className={`mk-kpis fit cols-${columnsFor(kpis.length)}`}>
        {kpis.map((r, n) => (
          <li key={n}>
            <span className="mk-muted">{cell(r, 0)}</span>
            <strong>
              <Val text={cell(r, 1)} off={n} />
            </strong>
            {cell(r, 2) ? (
              <span className="mk-delta">
                <Val text={cell(r, 2)} off={n} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {bars.length >= 3 ? (
        <ul className="mk-bars" aria-label="Sample chart">
          {bars.map((b, n) => (
            <li key={n}>
              <span className={`mk-bar h${Math.max(1, Math.round((b.value / max) * 10))}`} />
              <span className="mk-muted">{b.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A short notice that slides in now and then, written in code; it reports nothing real. */
const TOASTS: Partial<Record<MockupKind, string>> = {
  dashboard: 'Task completed ✓',
  listings: 'New listing',
  articles: 'New story',
  fixtures: 'Schedule updated',
};

export function MockupScreen({
  kind,
  rows,
  heading,
  title,
}: {
  kind: MockupKind;
  rows: string[][];
  heading: string;
  title: string;
}) {
  const body = (() => {
    switch (kind) {
      case 'scores':
        return <Scores rows={rows} />;
      case 'fixtures':
        return <Fixtures rows={rows} />;
      case 'table':
        return <Table rows={rows} heading={heading} />;
      case 'games':
        return <Games rows={rows} />;
      case 'listings':
      case 'articles':
        return <Cards rows={rows} kind={kind} />;
      case 'dashboard':
        return <Dashboard rows={rows} />;
    }
  })();
  const toast = TOASTS[kind];
  return (
    <figure className={`mk mk-${kind}`}>
      <div className="mk-top">
        <span className="mk-dots" aria-hidden="true" />
        <span className="mk-title">{title}</span>
        {toast ? (
          <span className="mk-toast" aria-hidden="true">
            {toast}
          </span>
        ) : null}
        <span className="mk-tag">Sample</span>
      </div>
      <div className="mk-body">{body}</div>
      <figcaption className="note">{MOCKUP_NOTES[kind]}</figcaption>
    </figure>
  );
}

const heights = Array.from({ length: 10 }, (_, i) => `.mk-bar.h${i + 1}{height:${(i + 1) * 10}%}`).join('\n');

/** Styles for the sample screens; colours come from the site's palette variables. */
export const MOCKUP_CSS = `
.mk{margin:2.25rem auto 0;max-width:1040px;border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line));border-radius:calc(var(--radius) + 6px);background:linear-gradient(160deg,color-mix(in srgb,var(--surface) 92%,var(--accent)),var(--surface));box-shadow:var(--shadow-lg);overflow:hidden}
.mk-top{display:flex;align-items:center;gap:.75rem;padding:.7rem 1rem;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 70%,var(--surface))}
.mk-dots{flex:none;width:2.6rem;height:.7rem;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 80%,var(--ink)) .3rem,transparent .32rem) 0 50%/.9rem .7rem repeat-x}
.mk-title{flex:1;min-width:0;font-size:.85rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-tag{flex:none;font-size:.72rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:.25rem .6rem;border-radius:999px;border:1px dashed var(--accent-ink);color:var(--accent-ink)}
.mk-body{padding:clamp(1rem,2.5vw,1.75rem)}
.mk figcaption{margin:0;padding:0 clamp(1rem,2.5vw,1.75rem) 1.1rem;font-size:.9rem;color:var(--muted)}
.mk ul{list-style:none;margin:0;padding:0}
.mk strong{color:var(--ink)}
.mk-muted{color:var(--muted);font-size:.9rem}
.mk .fit{--gap:1rem;display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap)}
.mk-kpis.fit{--c:min(2,var(--cols))}
.mk-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.mk li{min-width:0}
.mk-scores li,.mk-games li,.mk-cards li,.mk-kpis li{border:1px solid var(--line);border-radius:var(--radius);background:color-mix(in srgb,var(--bg) 55%,var(--surface));padding:1rem}
.mk-team{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:.65rem;padding:.35rem 0}
.mk-team strong{font-family:var(--display);font-size:1.25rem;font-variant-numeric:tabular-nums}
.mk-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-badge{display:grid;place-items:center;width:2rem;height:2rem;border-radius:50%;font-weight:700;font-size:.9rem;background:var(--accent);color:var(--on-accent)}
.mk-badge.b2{background:var(--ink);color:var(--bg)}
.mk-status{display:flex;align-items:center;gap:.6rem;margin:.6rem 0 0;padding-top:.6rem;border-top:1px solid var(--line);font-size:.88rem;color:var(--muted)}
.mk-live{display:inline-flex;align-items:center;gap:.4rem;padding:.15rem .55rem;border-radius:999px;background:#c81e3a;color:#fff;font-size:.72rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.mk-live::before{content:'';width:.45rem;height:.45rem;border-radius:50%;background:#fff}
.mk-fixtures li{display:grid;grid-template-columns:2fr 1fr 1fr;gap:1rem;align-items:center;padding:.85rem .25rem;border-bottom:1px solid var(--line)}
.mk-fixtures li:last-child{border-bottom:0}
.mk-table-wrap{overflow-x:auto}
.mk-table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.mk-table th,.mk-table td{padding:.7rem .8rem;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap}
.mk-table th:first-child{text-align:left}
.mk-table thead th{font-size:.78rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600}
.mk-table tbody th{font-weight:600}
.mk-table tbody tr:first-child{background:color-mix(in srgb,var(--accent) 12%,transparent)}
.mk-games li{display:flex;flex-direction:column;gap:.55rem}
.mk-art{display:grid;place-items:center;aspect-ratio:16/9;border-radius:calc(var(--radius) - 4px);font-family:var(--display);font-size:2.4rem;font-weight:800;color:var(--on-accent);background:linear-gradient(135deg,var(--accent),var(--accent-2))}
.mk-games .g1 .mk-art{color:var(--ink);background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 35%,var(--surface)),color-mix(in srgb,var(--accent-2) 20%,var(--bg)))}
.mk-games .g2 .mk-art{background:linear-gradient(200deg,var(--accent-2),color-mix(in srgb,var(--accent) 75%,var(--ink)))}
.mk-games .g3 .mk-art{color:var(--bg);background:linear-gradient(60deg,var(--ink),color-mix(in srgb,var(--ink) 70%,var(--accent)))}
.mk-btn{align-self:flex-start;margin-top:auto;padding:.4rem 1rem;border-radius:var(--btn-radius);background:var(--accent);color:var(--on-accent);font-weight:700;font-size:.85rem}
.mk-cards li{display:flex;flex-direction:column;gap:.5rem}
.mk-thumb{display:block;aspect-ratio:16/10;border-radius:calc(var(--radius) - 4px);background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 45%,var(--surface)),color-mix(in srgb,var(--accent-2) 35%,var(--bg)))}
.mk-thumb.t1{background:linear-gradient(200deg,color-mix(in srgb,var(--accent-2) 45%,var(--surface)),color-mix(in srgb,var(--accent) 25%,var(--bg)))}
.mk-thumb.t2{background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 30%,var(--bg)),color-mix(in srgb,var(--accent) 55%,var(--surface)))}
.mk-thumb.t3{background:linear-gradient(160deg,color-mix(in srgb,var(--ink) 20%,var(--surface)),color-mix(in srgb,var(--accent-2) 40%,var(--bg)))}
.mk-articles .mk-thumb{aspect-ratio:2/1}
.mk-chip{align-self:flex-start;font-size:.74rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--accent-ink)}
.mk-kpis li{display:flex;flex-direction:column;gap:.3rem}
.mk-kpis strong{font-family:var(--display);font-size:1.7rem;font-variant-numeric:tabular-nums}
.mk-delta{font-size:.85rem;font-weight:600;color:var(--accent-ink)}
.mk-bars{display:flex;align-items:flex-end;gap:.8rem;height:12rem;margin-top:1.5rem!important;padding:1rem;border:1px solid var(--line);border-radius:var(--radius)}
.mk-bars li{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:.4rem;height:100%;text-align:center}
.mk-bar{display:block;width:100%;max-width:3rem;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,var(--accent),color-mix(in srgb,var(--accent) 45%,var(--accent-2)))}
${heights}
.mk-bars .mk-muted{font-size:.75rem;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:639px){
  .mk-games.fit,.mk-kpis.fit{--c:2}
  .mk-games .mk-art{aspect-ratio:4/3;font-size:1.8rem}
  .mk-games li,.mk-kpis li{padding:.75rem}
}
.mk-balls{display:flex;gap:.35rem;margin:.55rem 0 0;padding:0;list-style:none}
.mk-balls li{display:grid;place-items:center;width:1.7rem;height:1.7rem;border-radius:50%;font-size:.78rem;font-weight:700;border:1px solid var(--line);background:var(--surface);color:var(--ink)}
.mk-balls li.big{background:var(--accent);color:var(--on-accent);border-color:transparent}
.mk-balls li.w{background:#c81e3a;color:#fff;border-color:transparent}
.mk-meters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;margin-top:1.25rem}
.mk-meter{display:flex;flex-direction:column;gap:.45rem;min-width:0}
.mk-track{position:relative;display:block;height:.55rem;border-radius:99px;background:color-mix(in srgb,var(--ink) 12%,transparent);overflow:hidden}
.mk-track.two{background:color-mix(in srgb,var(--ink) 45%,var(--surface))}
.mk-fill{position:absolute;inset:0;transform-origin:left;border-radius:inherit;background:linear-gradient(90deg,var(--accent),var(--accent-2))}
.mk-fill.chase{transform:scaleX(.72)}
.mk-fill.swing{transform:scaleX(.56)}
.mk-ticker{display:flex;align-items:center;gap:.75rem;margin-top:1.25rem;padding:.55rem .8rem;border:1px solid var(--line);border-radius:var(--radius);background:color-mix(in srgb,var(--bg) 60%,var(--surface));overflow:hidden}
.mk-ticker-tag{flex:none;font-size:.72rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent-ink)}
.mk-ticker-track{display:flex;gap:2rem;min-width:0;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}
.mk .mk-tick{display:flex;flex:none;gap:2rem;white-space:nowrap;font-size:.9rem}
.mk .mk-tick li{border:0;padding:0;background:none;box-shadow:none}
.mk .mk-tick.copy{display:none}
.mk-countdown{display:flex;align-items:center;gap:.55rem;margin:0 0 1rem;font-size:.92rem;color:var(--muted)}
.mk-countdown .cnt{color:var(--ink);font-weight:700}
.mk-pulse{width:.55rem;height:.55rem;border-radius:50%;background:var(--accent)}
.mk-games li{position:relative;overflow:hidden}
.mk-toast{flex:none;font-size:.75rem;font-weight:600;padding:.25rem .65rem;border-radius:999px;background:color-mix(in srgb,var(--accent) 18%,var(--surface));color:var(--ink);border:1px solid color-mix(in srgb,var(--accent) 40%,var(--line))}
@media (max-width:560px){
  .mk-meters{grid-template-columns:1fr}
  .mk-toast{display:none}
  .mk-fixtures li{grid-template-columns:1fr;gap:.2rem}
  .mk-bars{gap:.4rem;height:10rem}
}
@media (prefers-reduced-motion:no-preference){
  .mk .mk-tick.copy{display:flex}
  .mk-tick{animation:kx-tick 26s linear infinite}
  @keyframes kx-tick{to{transform:translateX(calc(-100% - 2rem))}}
  .mk-ticker:hover .mk-tick{animation-play-state:paused}
  .mk-balls li{animation:kx-ball 6s var(--ease) infinite both}
  .mk-balls .b1{animation-delay:.5s}.mk-balls .b2{animation-delay:1s}.mk-balls .b3{animation-delay:1.5s}.mk-balls .b4{animation-delay:2s}.mk-balls .b5{animation-delay:2.5s}
  @keyframes kx-ball{0%{opacity:.2;transform:scale(.6)}8%,90%{opacity:1;transform:none}100%{opacity:.2}}
  .mk-fill.chase{animation:kx-chase 9s ease-in-out infinite alternate}
  @keyframes kx-chase{from{transform:scaleX(.35)}to{transform:scaleX(.82)}}
  .mk-fill.swing{animation:kx-swing 7s ease-in-out infinite alternate}
  @keyframes kx-swing{from{transform:scaleX(.44)}to{transform:scaleX(.63)}}
  .mk-pulse{animation:kx-blink .9s ease-in-out infinite alternate}
  .mk-games li::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,transparent 35%,color-mix(in srgb,var(--accent) 16%,transparent) 50%,transparent 65%);transform:translateX(-100%);animation:kx-shine 5s ease-in-out infinite}
  .mk-games li.g1::after{animation-delay:1.2s}.mk-games li.g2::after{animation-delay:2.4s}.mk-games li.g3::after{animation-delay:3.6s}
  @keyframes kx-shine{0%,55%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
  .mk-toast{animation:kx-toast 7s var(--ease) infinite both}
  @keyframes kx-toast{0%,12%{opacity:.2;transform:translateY(-40%)}20%,70%{opacity:1;transform:none}80%,100%{opacity:.2;transform:translateY(-40%)}}
  .mk-live::before{animation:kx-blink 1.2s ease-in-out infinite alternate}
  .mk-bar{transform-origin:bottom;animation:kx-bar 1.2s var(--ease) .2s both,kx-breathe 5s ease-in-out 1.4s infinite alternate}
  @keyframes kx-breathe{to{transform:scaleY(.9)}}
  .mk-bars li:nth-child(2n) .mk-bar{animation-delay:.35s}
  .mk-bars li:nth-child(3n) .mk-bar{animation-delay:.5s}
  @keyframes kx-blink{to{opacity:.25}}
  @keyframes kx-bar{from{transform:scaleY(.2)}}
}
@media (forced-colors:active){
  .mk-tag,.mk-live{border:1px solid CanvasText}
}
`;
