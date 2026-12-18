/** @jsxRuntime automatic */
import type { OpsKind } from '@kenyx/shared';
import type { ReactNode } from 'react';
import { Count, Seq, Stages } from './live.tsx';

/*
 * "How work moves" panels: an animated illustration of a business's working day, chosen in code from
 * its trade and labelled with its own process steps or services. Tagged "Illustration"; the only
 * numbers in them are written here, marked as a sample, and never describe the business.
 */

const NOTES: Record<OpsKind, string> = {
  machining: 'An illustration of how a sample job moves through the shop. It shows no real figures.',
  production: 'An illustration of how production moves from stage to stage. It shows no real figures.',
  orders: 'An illustration of how an order moves. It shows no real orders.',
  pipeline: 'An illustration of how a release moves from build to launch. It shows no real figures.',
  appointments: 'An illustration of how booking works. The times shown are examples.',
  route: 'An illustration of how a delivery moves. It shows no real delivery.',
  workflow: 'An illustration of how your work moves, step by step.',
};

/** A short notice that slides in now and then; written in code, it reports nothing real. */
const TOASTS: Record<OpsKind, string> = {
  machining: 'Job completed ✓',
  production: 'Batch packed ✓',
  orders: 'New order',
  pipeline: 'Deploy complete ✓',
  appointments: 'Slot booked ✓',
  route: 'Status updated',
  workflow: 'Step completed ✓',
};

const MACHINE_STATES = ['Setup', 'Running', 'Inspection', 'Completed'];

/** Beside the trade's scene (`drawn`) a panel leaves out its own small drawing. */
type PanelProps = { steps: string[]; drawn: boolean };

function Machining({ steps, drawn }: PanelProps) {
  return (
    <div className="ops-split">
      <ul className="ops-machines">
        {steps.slice(0, 3).map((s, n) => (
          <li key={n} className={`o${n}`}>
            <span className="ops-ring" aria-hidden="true" />
            <span className="ops-machine">
              <strong>{s}</strong>
              <span className="ops-state">
                <Seq states={MACHINE_STATES} off={n} />
              </span>
              <span className="ops-track" aria-hidden="true">
                <span className="ops-fill" />
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="ops-part">
        {!drawn && (
          <svg viewBox="0 0 240 150" aria-hidden="true" focusable="false">
            <path className="part" d="M20 120V40h60l20-20h70l20 20h30v80z" />
            <circle className="part" cx="120" cy="80" r="22" />
            <path
              className="tool"
              d="M30 110V50h55l20-20h60l20 20h25v60H30M120 64a16 16 0 1 1 0 32a16 16 0 1 1 0-32"
            />
          </svg>
        )}
        <p className="ops-count">
          <span className="ops-sample">Sample job</span>
          <span>
            Parts finished: <Count name="parts" final="24" /> of 24
          </span>
        </p>
      </div>
    </div>
  );
}

function Orders({ steps }: { steps: string[] }) {
  return (
    <>
      <Stages steps={steps} />
      <div className="ops-meter">
        <span className="ops-muted">Stock on the shelf (example)</span>
        <span className="ops-track" aria-hidden="true">
          <span className="ops-fill stock" />
        </span>
      </div>
    </>
  );
}

function Pipeline({ steps }: { steps: string[] }) {
  return (
    <div className="ops-split">
      <div>
        <Stages steps={steps} className="done-mark" />
        <ul className="ops-log" aria-hidden="true">
          <li className="l0">{`${steps[0]} started`}</li>
          <li className="l1">{`${steps[1] ?? 'Checks'} running`}</li>
          <li className="l2">{`${steps.at(-1)} complete ✓`}</li>
        </ul>
      </div>
      <p className="ops-count">
        <span className="ops-sample">Sample run</span>
        <span>
          Checks passed: <Count name="checks" final="36" />
        </span>
      </p>
    </div>
  );
}

const TIMES = ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30'];
function Appointments({ steps }: { steps: string[] }) {
  return (
    <ul className="ops-slots">
      {TIMES.map((t, n) => (
        <li key={t} className={`o${n % 4}`}>
          <span className="ops-time">{t}</span>
          <span className="ops-muted">{steps[n % steps.length]}</span>
          <span className="ops-slot-state">
            <Seq states={['Open', 'Booked']} off={n} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Route({ steps, drawn }: PanelProps) {
  return (
    <div className="ops-split">
      {!drawn && (
        <svg className="ops-route" viewBox="0 0 320 160" aria-hidden="true" focusable="false">
          <path className="road" d="M20 130C90 20 170 160 300 30" />
          <circle className="stop" cx="20" cy="130" r="6" />
          <circle className="stop" cx="300" cy="30" r="6" />
          <circle className="marker" r="9" />
        </svg>
      )}
      <div>
        <p className="ops-state big">
          <Seq states={steps.slice(0, 4)} />
        </p>
        <Stages steps={steps} />
      </div>
    </div>
  );
}

function Production({ steps, drawn }: PanelProps) {
  return (
    <>
      <Stages steps={steps} />
      {!drawn && (
        <div className="ops-belt" aria-hidden="true">
          <span className="ops-items" />
        </div>
      )}
    </>
  );
}

/** For steps that show how the trade typically works rather than this business's own steps. */
const TRADE_NOTE =
  'How this kind of work is typically done: an illustration of the trade, not a record of this business.';

export function OpsPanel({
  kind,
  steps,
  title,
  trade = false,
  scene = null,
}: {
  kind: OpsKind;
  steps: string[];
  title: string;
  /** The steps are the trade's usual stages, not this business's own */
  trade?: boolean;
  /** The drawn scene of the trade (scenes.tsx), shown beside the steps */
  scene?: ReactNode;
}) {
  const body = (() => {
    switch (kind) {
      case 'machining':
        return <Machining steps={steps} drawn={!!scene} />;
      case 'orders':
        return <Orders steps={steps} />;
      case 'pipeline':
        return <Pipeline steps={steps} />;
      case 'appointments':
        return <Appointments steps={steps} />;
      case 'route':
        return <Route steps={steps} drawn={!!scene} />;
      case 'production':
        return <Production steps={steps} drawn={!!scene} />;
      case 'workflow':
        return <Stages steps={steps} />;
    }
  })();
  return (
    <figure className={`ops ops-${kind}`}>
      <div className="ops-top">
        <span className="ops-live" aria-hidden="true" />
        <span className="ops-title">{title}</span>
        <span className="mk-toast" aria-hidden="true">
          {TOASTS[kind]}
        </span>
        <span className="ops-tag">{trade ? 'Illustration of the trade' : 'Illustration'}</span>
      </div>
      <div className="ops-body">
        {scene ? (
          <div className="ops-with">
            {scene}
            <div>{body}</div>
          </div>
        ) : (
          body
        )}
      </div>
      <figcaption className="note">{trade ? TRADE_NOTE : NOTES[kind]}</figcaption>
    </figure>
  );
}

export const OPS_CSS = `
.ops{margin:2.25rem auto 0;max-width:1040px;border:1px solid color-mix(in srgb,var(--accent) 24%,var(--line));border-radius:calc(var(--radius) + 6px);background:linear-gradient(160deg,color-mix(in srgb,var(--surface) 94%,var(--accent)),var(--surface));box-shadow:var(--shadow-lg);overflow:hidden}
.ops-top{display:flex;align-items:center;gap:.7rem;padding:.65rem 1rem;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 70%,var(--surface))}
.ops-live{flex:none;width:.6rem;height:.6rem;border-radius:50%;background:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent)}
.ops-title{flex:1;min-width:0;font-size:.85rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ops-tag{flex:none;font-size:.7rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:.2rem .5rem;border:1px solid var(--line);border-radius:999px}
.ops-body{padding:clamp(1rem,2.5vw,1.75rem)}
.ops figcaption{margin:0;padding:0 clamp(1rem,2.5vw,1.75rem) 1.1rem;font-size:.9rem;color:var(--muted)}
.ops ul{list-style:none;margin:0;padding:0}
.ops-muted{color:var(--muted);font-size:.88rem}
.ops-split{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:1.5rem;align-items:center}
.ops-machines{display:grid;gap:.8rem}
.ops-machines li{display:flex;align-items:center;gap:.9rem;padding:.85rem 1rem;border:1px solid var(--line);border-radius:var(--radius);background:color-mix(in srgb,var(--bg) 55%,var(--surface))}
.ops-ring{flex:none;width:2.6rem;height:2.6rem;border-radius:50%;background:conic-gradient(var(--accent) 0 70%,color-mix(in srgb,var(--ink) 14%,transparent) 0);mask-image:radial-gradient(circle,transparent 52%,#000 54%)}
.ops-machine{display:flex;flex-direction:column;gap:.3rem;flex:1;min-width:0}
.ops-machine strong{color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ops-state{font-size:.85rem;font-weight:600;color:var(--accent-ink)}
.ops-state.big{font-family:var(--display);font-size:1.4rem;margin:0 0 1.2rem;color:var(--ink)}
.ops-track{position:relative;display:block;height:.45rem;border-radius:99px;background:color-mix(in srgb,var(--ink) 12%,transparent);overflow:hidden}
.ops-fill{position:absolute;inset:0;transform-origin:left;border-radius:inherit;background:linear-gradient(90deg,var(--accent),var(--accent-2))}
.ops-fill.stock{transform:scaleX(.6)}
.ops-part{display:flex;flex-direction:column;gap:.8rem;padding:1rem;border:1px dashed color-mix(in srgb,var(--accent) 35%,var(--line));border-radius:var(--radius);background:linear-gradient(var(--line) 1px,transparent 1px) 0 0/20px 20px,linear-gradient(90deg,var(--line) 1px,transparent 1px) 0 0/20px 20px}
.ops-part svg{width:100%;height:auto;max-height:12rem}
.ops-part .part{fill:none;stroke:color-mix(in srgb,var(--ink) 45%,transparent);stroke-width:2}
.ops-part .tool{fill:none;stroke:var(--accent);stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.ops-count{display:flex;flex-direction:column;gap:.2rem;margin:0;font-size:.95rem;color:var(--ink)}
.ops-count .cnt{font-family:var(--display);font-weight:700}
.ops-sample{align-self:flex-start;font-size:.7rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent-ink)}
.ops-meter{display:flex;flex-direction:column;gap:.45rem;margin-top:1.5rem}
.ops-log{margin-top:1.2rem!important;padding:.8rem 1rem!important;border-radius:var(--radius);background:color-mix(in srgb,var(--deep) 88%,var(--accent));color:var(--on-deep);font-family:ui-monospace,Consolas,monospace;font-size:.82rem;display:grid;gap:.3rem}
.ops-log li::before{content:'> ';color:color-mix(in srgb,var(--accent) 70%,var(--on-deep))}
.done-mark li:last-child .stage-name::before{content:'✓ ';color:var(--accent-ink)}
.ops-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.8rem}
.ops-slots li{display:flex;flex-direction:column;gap:.25rem;padding:.85rem 1rem;border:1px solid var(--line);border-radius:var(--radius);background:color-mix(in srgb,var(--bg) 55%,var(--surface))}
.ops-time{font-family:var(--display);font-size:1.2rem;font-weight:700;color:var(--ink)}
.ops-slot-state{align-self:flex-start;margin-top:.3rem;font-size:.78rem;font-weight:700;padding:.15rem .6rem;border-radius:999px;background:color-mix(in srgb,var(--accent) 20%,var(--surface));color:var(--ink)}
.ops-route{width:100%;height:auto}
.ops-route .road{fill:none;stroke:color-mix(in srgb,var(--accent) 55%,var(--line));stroke-width:4;stroke-dasharray:10 8;stroke-linecap:round}
.ops-route .stop{fill:var(--surface);stroke:var(--accent);stroke-width:3}
.ops-route .marker{fill:var(--accent);stroke:var(--surface);stroke-width:3;offset-path:path('M20 130C90 20 170 160 300 30');offset-distance:100%;offset-rotate:0deg}
.ops-belt{position:relative;height:1.6rem;margin-top:1.6rem;border-radius:99px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 8%,var(--surface));overflow:hidden}
.ops-items{position:absolute;inset:.3rem -60px .3rem 0;background:radial-gradient(circle,var(--accent) .32rem,transparent .36rem) 0 50%/60px 100% repeat-x}
@media (max-width:760px){
  .ops-split{grid-template-columns:1fr}
  .ops-slots{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (prefers-reduced-motion:no-preference){
  .ops-live{animation:kx-blink 1.1s ease-in-out infinite alternate}
  .ops-ring{animation:kx-orbit 2.4s linear infinite}
  .ops-machines .o1 .ops-ring{animation-duration:3.1s}
  .ops-machines .o2 .ops-ring{animation-duration:1.9s}
  .ops-machines .ops-fill{animation:kx-job 8.8s linear infinite}
  .ops-machines .o1 .ops-fill{animation-delay:-.8s}
  .ops-machines .o2 .ops-fill{animation-delay:-1.6s}
  @keyframes kx-job{from{transform:scaleX(.04)}}
  .ops-part .tool{stroke-dasharray:1000;animation:kx-path 7s linear infinite}
  @keyframes kx-path{from{stroke-dashoffset:1000}80%,to{stroke-dashoffset:0}}
  .ops-fill.stock{animation:kx-stock 8s ease-in-out infinite}
  @keyframes kx-stock{0%{transform:scaleX(.9)}70%{transform:scaleX(.3)}100%{transform:scaleX(.9)}}
  .ops-log li{transform-origin:left;animation:kx-logline 6s steps(12,end) infinite both}
  .ops-log .l1{animation-delay:1s}.ops-log .l2{animation-delay:2s}
  @keyframes kx-logline{0%{clip-path:inset(0 100% 0 0)}25%,100%{clip-path:inset(0 0 0 0)}}
  .ops-route .marker{animation:kx-route 6.4s ease-in-out infinite}
  @keyframes kx-route{from{offset-distance:0%}85%,to{offset-distance:100%}}
  .ops-route .road{animation:kx-road 1.2s linear infinite}
  @keyframes kx-road{to{stroke-dashoffset:-18}}
  .ops-items{animation:kx-belt 2.4s linear infinite}
  @keyframes kx-belt{to{transform:translateX(-60px)}}
}
`;
