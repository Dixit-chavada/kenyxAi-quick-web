/** @jsxRuntime automatic */
/*
 * Building blocks for panels that look alive without JavaScript: values that change over time,
 * counters, and stages that light up in turn. Everything is CSS keyframes, only for visitors who
 * have not asked for reduced motion; without motion each one shows its final state.
 */

/** The states of one sample cell: "182/4→186/4→192/5" (or "->"), at most four. */
export const statesOf = (cell: string): string[] =>
  cell
    .split(/\s*(?:→|->)\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
/** The value a cell ends on, which is what a static page and assistive technology show. */
export const finalOf = (cell: string) => statesOf(cell).at(-1) ?? '';

/** A value that changes in place; all states share one grid cell, so nothing moves around it. */
export function Seq({ states, off = 0 }: { states: string[]; off?: number }) {
  if (states.length < 2) return <>{states[0] ?? ''}</>;
  return (
    <span className={`seq n${states.length} o${off % 4}`}>
      {states.map((v, i) => (
        <span key={i} className={`i${i}`} aria-hidden={i < states.length - 1 ? 'true' : undefined}>
          {v}
        </span>
      ))}
    </span>
  );
}

/** A number that counts in CSS (registered custom property and a counter); the final value is text. */
export function Count({ name, final }: { name: 'parts' | 'checks' | 'down'; final: string }) {
  return (
    <>
      <span className={`cnt cnt-${name}`} aria-hidden="true" />
      <span className="mk-sr">{final}</span>
    </>
  );
}

/** Stages in a row that light up one after another, then start again. */
export function Stages({ steps, className = '' }: { steps: string[]; className?: string }) {
  return (
    <ol className={`stages n${steps.length} ${className}`}>
      {steps.map((s, i) => (
        <li key={i} className={`i${i}`}>
          <span className="node" aria-hidden="true" />
          <span className="stage-name">{s}</span>
        </li>
      ))}
    </ol>
  );
}

const STEP = 2.2; // seconds a state is shown
const seqKeyframes = [2, 3, 4]
  .map((n) => {
    const w = 100 / n;
    // Each state fades in while the one before fades out, so a value is never blank
    return `@keyframes kx-seq${n}{0%{opacity:0}4%,${w.toFixed(1)}%{opacity:1}${(w + 4).toFixed(1)}%,100%{opacity:0}}
  .seq.n${n}>span{animation-name:kx-seq${n};animation-duration:${(STEP * n).toFixed(1)}s}`;
  })
  .join('\n  ');
/** Stage i of n lights at i/n of the cycle and stays lit until the cycle ends. */
const stageKeyframes = [2, 3, 4, 5, 6]
  .flatMap((n) =>
    Array.from({ length: n }, (_, i) => {
      const on = ((i / n) * 88).toFixed(1);
      const lit = ((i / n) * 88 + 3).toFixed(1);
      return `@keyframes kx-st${n}-${i}{0%,${on}%{opacity:0}${lit}%,94%{opacity:1}100%{opacity:0}}
  .stages.n${n} .i${i} .node::after,.stages.n${n} .i${i} .stage-name::after{animation:kx-st${n}-${i} ${(n * 1.6).toFixed(1)}s linear infinite}`;
    }),
  )
  .join('\n  ');

export const LIVE_CSS = `
@property --kx-n{syntax:'<integer>';inherits:false;initial-value:0}
.seq{display:inline-grid;vertical-align:bottom}
.seq>span{grid-area:1/1}
.seq>span:not(:last-child){visibility:hidden}
.cnt{font-variant-numeric:tabular-nums}
.cnt{counter-reset:kx var(--kx-n)}
.cnt::after{content:counter(kx)}
.cnt-parts{--kx-n:24}
.cnt-checks{--kx-n:36}
.cnt-down{--kx-n:5}
.cnt-down::after{content:'0:0' counter(kx)}
.stages{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(var(--n,4),minmax(0,1fr));gap:.5rem;position:relative}
.stages.n2{--n:2}.stages.n3{--n:3}.stages.n4{--n:4}.stages.n5{--n:5}.stages.n6{--n:6}
.stages li{position:relative;display:flex;flex-direction:column;align-items:center;gap:.55rem;text-align:center;min-width:0}
.stages li:not(:last-child)::before{content:'';position:absolute;top:.85rem;left:calc(50% + 1.1rem);right:calc(-50% + 1.1rem);height:2px;background:color-mix(in srgb,var(--accent) 45%,var(--line))}
.stages .node{position:relative;width:1.7rem;height:1.7rem;border-radius:50%;border:2px solid color-mix(in srgb,var(--accent) 55%,var(--line));background:var(--surface)}
.stages .node::after{content:'';position:absolute;inset:3px;border-radius:50%;background:var(--accent);box-shadow:0 0 14px color-mix(in srgb,var(--accent) 60%,transparent)}
.stages .stage-name{position:relative;font-size:.88rem;line-height:1.3;color:var(--ink);overflow-wrap:anywhere}
.stages .stage-name::after{content:'';position:absolute;left:15%;right:15%;bottom:-.35rem;height:2px;border-radius:2px;background:var(--accent)}
@media (max-width:560px){
  .stages{grid-template-columns:1fr;gap:.9rem}
  .stages li{flex-direction:row;text-align:left}
  .stages li:not(:last-child)::before{top:1.7rem;bottom:-.9rem;left:.8rem;right:auto;width:2px;height:auto}
  .stages .stage-name::after{display:none}
}
@media (prefers-reduced-motion:no-preference){
  .seq>span,.seq>span:not(:last-child){visibility:visible;opacity:0;animation-timing-function:linear;animation-iteration-count:infinite;animation-delay:calc(${STEP}s * var(--i,0) - var(--off,0s))}
  .seq>.i1{--i:1}.seq>.i2{--i:2}.seq>.i3{--i:3}
  .seq.o1{--off:.8s}.seq.o2{--off:1.6s}.seq.o3{--off:2.4s}
  ${seqKeyframes}
  @keyframes kx-count{from{--kx-n:0}}
  @keyframes kx-down{from{--kx-n:5}to{--kx-n:0}}
  .cnt-parts{animation:kx-count 14s steps(24,end) infinite}
  .cnt-checks{animation:kx-count 9s steps(36,end) infinite}
  .cnt-down{animation:kx-down 6s steps(5,end) infinite}
  ${stageKeyframes}
}
`;
