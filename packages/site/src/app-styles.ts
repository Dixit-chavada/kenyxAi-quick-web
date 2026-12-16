/*
 * The stylesheet of the demo software, served from /site-assets/app.css. Like the websites it runs
 * no JavaScript and its Content-Security-Policy allows only same-origin stylesheets, fonts and
 * images: every effect is CSS, with no inline styles, url() or data: images.
 *
 * BASE is the complete, static design. MOTION adds entrances, chart drawing and hover, only when the
 * visitor has not asked for reduced motion, and only ever animates "from" a state, so stopping an
 * animation shows the finished screen.
 */

interface Colors {
  accent: string;
  onAccent: string;
  deep: string;
}

const hue = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return -1;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
/** Chart colours that stay apart from each other and from the brand colour. */
const POOL = ['#6366f1', '#f59e0b', '#10b981', '#ec4899', '#0ea5e9', '#8b5cf6', '#14b8a6', '#f43f5e'];
export function seriesColors(accent: string): string[] {
  const a = hue(accent);
  const far = POOL.filter((c) => {
    if (a < 0) return true;
    const d = Math.abs(hue(c) - a);
    return Math.min(d, 360 - d) > 32;
  });
  return [accent, ...far.slice(0, 5)];
}

const BASE = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body.app{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:400 .9375rem/1.5 var(--ui);-webkit-font-smoothing:antialiased;overflow-x:clip;
  --ui:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;
  --display:'Bricolage Grotesque Variable',var(--ui);
  --bg:#f4f6fa;--panel:#fff;--ink:#0f172a;--ink-2:#334155;--muted:#64748b;--line:#e5e8ef;--soft:#f1f4f9;
  --good:#059669;--good-bg:#ecfdf5;--warn:#b45309;--warn-bg:#fffbeb;--bad:#dc2626;--bad-bg:#fef2f2;--info:#2563eb;--info-bg:#eff6ff;
  --accent-ink:color-mix(in oklab,var(--accent) 62%,#0f172a);
  --accent-soft:color-mix(in srgb,var(--accent) 11%,#fff);
  --side:color-mix(in oklab,var(--deep) 82%,#020617);
  --radius:14px;--shadow:0 1px 2px rgb(15 23 42/.05),0 8px 24px -12px rgb(15 23 42/.12);
  --shadow-lg:0 2px 6px rgb(15 23 42/.06),0 24px 48px -20px rgb(15 23 42/.25);
  --ease:cubic-bezier(.2,.75,.2,1)}
svg{display:block}
h1,h2,h3,p,ul,ol,dl,dd{margin:0}
ul,ol{padding:0;list-style:none}
a{color:inherit}
a:focus-visible,button:focus-visible,[tabindex]:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 60%,transparent);outline-offset:2px;border-radius:8px}
.ic{width:1.15rem;height:1.15rem;flex:none}
.skip{position:absolute;left:-999px;top:0;background:var(--ink);color:#fff;padding:.7rem 1rem;z-index:60}
.skip:focus{left:0}
.s1{--c:var(--c1)}.s2{--c:var(--c2)}.s3{--c:var(--c3)}.s4{--c:var(--c4)}.s5{--c:var(--c5)}.s6{--c:var(--c6)}

/* Shell: dark sidebar, light workspace */
.shell{display:grid;grid-template-columns:264px minmax(0,1fr);min-height:100vh;background:linear-gradient(90deg,var(--side) 264px,transparent 264px)}
.side{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;gap:1.25rem;padding:1.25rem .9rem;background:var(--side);color:#e2e8f0;overflow-y:auto;scrollbar-width:thin}
.side::before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 50% at 0 0,color-mix(in srgb,var(--accent) 22%,transparent),transparent 60%)}
.side>*{position:relative}
.side-brand{display:flex;align-items:center;gap:.75rem;padding:.35rem .5rem;text-decoration:none}
.side-brand b{display:block;font:650 1.02rem/1.2 var(--display);color:#fff;letter-spacing:-.01em}
.side-brand small{display:block;font-size:.78rem;color:#94a3b8;margin-top:.1rem}
.logo{display:grid;place-items:center;flex:none;width:2.4rem;height:2.4rem;border-radius:11px;background:linear-gradient(135deg,var(--accent),color-mix(in oklab,var(--accent) 55%,#4f46e5));color:var(--on-accent);font:700 .95rem/1 var(--display);box-shadow:0 8px 20px -8px var(--accent),inset 0 1px 0 rgb(255 255 255/.25)}
.side-label{margin:.35rem .75rem .4rem;font-size:.7rem;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#64748b}
.side-nav ul{display:grid;gap:.15rem;margin-bottom:1rem}
.side-nav a{position:relative;display:flex;align-items:center;gap:.75rem;padding:.62rem .75rem;border-radius:10px;text-decoration:none;color:#cbd5e1;font-weight:500}
.side-nav a .ic{color:#94a3b8}
.side-nav a:hover{background:rgb(255 255 255/.06);color:#fff}
.side-nav a[aria-current=page]{background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 26%,transparent),rgb(255 255 255/.04));color:#fff}
.side-nav a[aria-current=page] .ic{color:var(--accent)}
.side-nav a[aria-current=page]::before{content:'';position:absolute;left:-.9rem;top:.55rem;bottom:.55rem;width:3px;border-radius:0 3px 3px 0;background:var(--accent)}
.side-foot{margin-top:auto}
.demo-card{display:grid;gap:.35rem;padding:.9rem;border-radius:12px;background:rgb(255 255 255/.05);border:1px solid rgb(255 255 255/.08)}
.demo-card b{display:flex;align-items:center;gap:.5rem;font-size:.85rem;color:#fff}
.demo-card b i,.demo-pill i{width:.5rem;height:.5rem;border-radius:50%;background:#f59e0b;box-shadow:0 0 0 3px rgb(245 158 11/.2)}
.demo-card small{font-size:.78rem;color:#94a3b8}
.demo-card a{display:inline-flex;align-items:center;gap:.4rem;margin-top:.25rem;font-size:.82rem;font-weight:600;color:#e2e8f0;text-decoration:none}
.demo-card a:hover{color:#fff;text-decoration:underline}
.demo-card a .ic{width:1rem;height:1rem}

.main{min-width:0;display:flex;flex-direction:column}
.topbar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:1rem;min-height:4.25rem;padding:.6rem 2rem;background:color-mix(in srgb,var(--bg) 82%,transparent);-webkit-backdrop-filter:saturate(1.5) blur(12px);backdrop-filter:saturate(1.5) blur(12px);border-bottom:1px solid var(--line)}
.tb-brand{display:none}
.tb-title{display:flex;align-items:center;gap:.5rem;min-width:0;margin-inline-end:auto;font-size:.9rem;white-space:nowrap}
.crumb{color:var(--muted);overflow:hidden;text-overflow:ellipsis}
.crumb-sep{color:#cbd5e1}
.tb-title b{font-weight:600}
.search{display:flex;align-items:center;gap:.6rem;width:min(30vw,320px);padding:.55rem .8rem;border-radius:10px;background:var(--panel);border:1px solid var(--line);color:var(--muted);font-size:.88rem}
.search span{flex:1;white-space:nowrap;overflow:hidden}
.search kbd{font:500 .72rem var(--ui);padding:.1rem .4rem;border-radius:6px;background:var(--soft);border:1px solid var(--line)}
.demo-pill{display:inline-flex;align-items:center;gap:.5rem;padding:.38rem .75rem;border-radius:999px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;font-size:.78rem;font-weight:600;white-space:nowrap}
.bell{position:relative;display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:10px;background:var(--panel);border:1px solid var(--line);color:var(--ink-2)}
.bell i{position:absolute;top:.5rem;right:.55rem;width:.45rem;height:.45rem;border-radius:50%;background:var(--bad);box-shadow:0 0 0 2px var(--panel)}
.who{display:flex;align-items:center;gap:.6rem;padding:.25rem .6rem .25rem .25rem;border-radius:999px;text-decoration:none;border:1px solid transparent}
.who:hover{background:var(--panel);border-color:var(--line)}
.who-t b{display:block;font-size:.85rem;line-height:1.2}
.who-t small{display:block;font-size:.75rem;color:var(--muted)}
.who>.ic{color:var(--muted);width:1rem;height:1rem}
.av{display:inline-grid;place-items:center;flex:none;width:2rem;height:2rem;border-radius:50%;background:color-mix(in srgb,var(--c) 16%,#fff);color:color-mix(in oklab,var(--c) 70%,#0f172a);font:650 .72rem/1 var(--ui);letter-spacing:.02em}
.av.big{width:3rem;height:3rem;font-size:1rem}
.mnav{display:none}

/* Page */
.content{width:100%;max-width:1440px;padding:1.75rem 2rem 2.5rem}
.phead{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:1rem 2rem;margin-bottom:1.5rem}
.phead-t{display:flex;align-items:flex-start;gap:1rem;min-width:0;flex:1 1 420px}
.phead-ic{display:grid;place-items:center;flex:none;width:3rem;height:3rem;border-radius:14px;background:var(--accent-soft);color:var(--accent-ink);border:1px solid color-mix(in srgb,var(--accent) 22%,transparent)}
.phead-ic .ic{width:1.4rem;height:1.4rem}
.phead h1{font:650 clamp(1.5rem,1.2rem + 1vw,2rem)/1.15 var(--display);letter-spacing:-.02em}
.phead p{margin-top:.35rem;color:var(--muted);max-width:62ch}
.pacts{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;padding:.62rem 1rem;border-radius:10px;border:1px solid transparent;background:var(--accent);color:var(--on-accent);font:600 .88rem/1.2 var(--ui);text-decoration:none;cursor:pointer;box-shadow:0 6px 16px -8px var(--accent),inset 0 1px 0 rgb(255 255 255/.2)}
.btn:hover{background:color-mix(in oklab,var(--accent) 88%,#000)}
.btn .ic{width:1rem;height:1rem}
.btn.ghost{background:var(--panel);color:var(--ink-2);border-color:var(--line);box-shadow:0 1px 2px rgb(15 23 42/.04)}
.btn.ghost:hover{background:var(--soft)}
.btn.wide{width:100%;padding:.85rem 1rem;font-size:.95rem}
.period{display:inline-flex;align-items:center;gap:.5rem;padding:.58rem .8rem;border-radius:10px;background:var(--panel);border:1px solid var(--line);font-size:.86rem;font-weight:500;color:var(--ink-2)}
.period .ic{width:1rem;height:1rem;color:var(--muted)}
.fine{margin-top:2rem;padding-top:1.25rem;border-top:1px dashed var(--line);font-size:.8rem;color:var(--muted);max-width:90ch}

/* Grid of blocks: twelve columns, every row filled */
.grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:1.25rem}
.sp-12{grid-column:span 12}.sp-8{grid-column:span 8}.sp-7{grid-column:span 7}.sp-6{grid-column:span 6}.sp-5{grid-column:span 5}.sp-4{grid-column:span 4}
.card{min-width:0;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:1.15rem 1.25rem 1.25rem}
.ch{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1rem}
.ch h2{font:600 1rem/1.3 var(--ui);letter-spacing:-.005em}
.ch-more{color:#94a3b8}
.ch-more .ic{width:1.1rem;height:1.1rem}

/* Key figures */
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:1.25rem}
.kpi{position:relative;overflow:hidden;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:1.1rem 1.2rem 0}
.kpi-top{display:flex;align-items:center;gap:.65rem}
.kpi-ic{display:grid;place-items:center;width:2.2rem;height:2.2rem;border-radius:10px;background:color-mix(in srgb,var(--c) 13%,#fff);color:color-mix(in oklab,var(--c) 75%,#0f172a)}
.kpi-ic .ic{width:1.1rem;height:1.1rem}
.kpi-l{font-size:.86rem;font-weight:500;color:var(--muted);line-height:1.3}
.kpi-v{margin-top:.85rem;font:650 clamp(1.45rem,1.2rem + .8vw,1.85rem)/1.1 var(--display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.kpi-f{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-top:.5rem;font-size:.8rem;color:var(--muted)}
.spark{width:calc(100% + 2.4rem);height:2.6rem;margin:auto -1.2rem 0;padding-top:.6rem;box-sizing:content-box}
.spark-l{fill:none;stroke:var(--accent);stroke-width:2}
.spark-a{fill:color-mix(in srgb,var(--accent) 10%,transparent)}
.delta{display:inline-flex;align-items:center;gap:.25rem;padding:.12rem .45rem;border-radius:6px;font-size:.78rem;font-weight:600;font-variant-numeric:tabular-nums}
.delta .ic{width:.85rem;height:.85rem}
.delta.up{background:var(--good-bg);color:var(--good)}
.delta.down{background:var(--bad-bg);color:var(--bad)}
.delta.flat{background:var(--soft);color:var(--ink-2)}

/* Charts: an SVG plot stretched to its box, labels in HTML so they keep their size */
.chart-sum{display:flex;flex-wrap:wrap;align-items:baseline;gap:.35rem .75rem;margin:-.35rem 0 1rem}
.chart-sum b{font:650 1.5rem/1.1 var(--display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.chart-sum>span:not(.delta){color:var(--muted);font-size:.85rem}
.chart{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto auto;column-gap:.6rem;flex:1}
.yax{position:relative;width:2.6rem;height:13.5rem;font-size:.72rem;color:var(--muted);font-variant-numeric:tabular-nums}
.yax span{position:absolute;right:0;transform:translateY(-50%)}
.yax .y0{top:0}.yax .y1{top:33.333%}.yax .y2{top:66.667%}.yax .y3{top:100%}
.plot{height:13.5rem;min-width:0}
.plot svg{width:100%;height:100%;overflow:visible}
.gridlines line{stroke:#e8ebf1;stroke-width:1;stroke-dasharray:3 4}
.gridlines line:last-child{stroke:#cbd2dc;stroke-dasharray:none}
.ln{fill:none;stroke:var(--c);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}
.st{stop-color:var(--c);stop-opacity:.28}.st0{stop-color:var(--c);stop-opacity:0}
.hit{fill:transparent}
.hit:hover{fill:color-mix(in srgb,var(--accent) 7%,transparent)}
.bar{fill:var(--c)}
.bar:hover{fill:color-mix(in oklab,var(--c) 80%,#000)}
.xax{grid-column:2;display:flex;justify-content:space-between;gap:.25rem;margin-top:.55rem;font-size:.72rem;color:var(--muted);white-space:nowrap}
.xax span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.xax.even{justify-content:space-around}
.xax.even span{flex:1;text-align:center}
.legend-inline{display:flex;flex-wrap:wrap;gap:.35rem .9rem;font-size:.78rem;color:var(--muted)}
.legend-inline li{display:flex;align-items:center;gap:.4rem}
.sw{display:inline-block;flex:none;width:.65rem;height:.65rem;border-radius:3px;background:var(--c)}
.donut-wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:1.25rem 1.5rem;flex:1}
.donut{position:relative;width:11.5rem;max-width:100%;aspect-ratio:1}
.donut svg{width:100%;height:100%;transform:rotate(0deg)}
.track{fill:none;stroke:var(--soft);stroke-width:5}
.seg{fill:none;stroke:var(--c);stroke-width:5}
.seg:hover{stroke-width:6}
.donut-c{position:absolute;inset:0;display:grid;place-content:center;text-align:center}
.donut-c b{font:650 1.45rem/1 var(--display);letter-spacing:-.02em}
.donut-c small{margin-top:.25rem;font-size:.75rem;color:var(--muted)}
.legend{display:grid;gap:.55rem;min-width:min(100%,11rem);flex:1}
.legend li{display:flex;align-items:center;gap:.55rem;font-size:.85rem}
.legend span{flex:1;color:var(--ink-2)}
.legend b{font-variant-numeric:tabular-nums}

/* Tables */
.tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem;margin:-.25rem 0 .9rem}
.tsearch{display:flex;align-items:center;gap:.5rem;min-width:min(100%,240px);padding:.5rem .75rem;border-radius:9px;border:1px solid var(--line);background:var(--soft);color:var(--muted);font-size:.85rem}
.tsearch .ic{width:1rem;height:1rem}
.chips{display:flex;flex-wrap:wrap;gap:.4rem}
.chip{display:inline-flex;align-items:center;gap:.35rem;padding:.32rem .7rem;border-radius:999px;border:1px solid var(--line);background:var(--panel);font-size:.8rem;font-weight:500;color:var(--ink-2)}
.chip i{font-style:normal;font-size:.72rem;color:var(--muted)}
.chip.on{background:var(--ink);border-color:var(--ink);color:#fff}
.chip.on i{color:#cbd5e1}
.chip.ghost .ic{width:.9rem;height:.9rem}
.tw{overflow-x:auto;margin:0 -1.25rem;border-top:1px solid var(--line);border-bottom:1px solid var(--line);scrollbar-width:thin}
table{width:100%;border-collapse:collapse;font-size:.875rem}
th{padding:.7rem 1.25rem;background:#f8fafc;text-align:left;font-size:.74rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);white-space:nowrap}
td{padding:.8rem 1.25rem;border-top:1px solid #eef1f5;color:var(--ink-2);white-space:nowrap}
td.first{font-weight:600;color:var(--ink)}
.num{text-align:right;font-variant-numeric:tabular-nums}
tbody tr:hover td{background:#f8fafc}
.person{display:inline-flex;align-items:center;gap:.6rem;font-weight:500;color:var(--ink)}
.person .av{width:1.75rem;height:1.75rem;font-size:.66rem}
.code{font:600 .82rem/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--accent-ink)}
.tfoot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem;padding-top:.85rem;font-size:.8rem;color:var(--muted)}
.pager{display:flex;gap:.3rem}
.pager span{padding:.25rem .6rem;border-radius:7px;border:1px solid var(--line);background:var(--panel)}
.pager .on{background:var(--accent-soft);border-color:color-mix(in srgb,var(--accent) 30%,transparent);color:var(--accent-ink);font-weight:600}
.badge{display:inline-flex;align-items:center;gap:.4rem;padding:.2rem .6rem;border-radius:999px;font-size:.76rem;font-weight:600;white-space:nowrap}
.badge i{width:.4rem;height:.4rem;border-radius:50%;background:currentColor}
.badge.good{background:var(--good-bg);color:var(--good)}
.badge.warn{background:var(--warn-bg);color:var(--warn)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}
.badge.info{background:var(--info-bg);color:var(--info)}

/* Status board */
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:.85rem}
.tile{position:relative;display:grid;gap:.5rem;align-content:start;padding:.9rem 1rem;border-radius:12px;border:1px solid var(--line);background:linear-gradient(180deg,#fff,#fafbfd)}
.tile::before{content:'';position:absolute;left:0;top:.9rem;bottom:.9rem;width:3px;border-radius:0 3px 3px 0;background:var(--info)}
.tile.t-good::before{background:var(--good)}.tile.t-warn::before{background:#f59e0b}.tile.t-bad::before{background:var(--bad)}
.tile-h{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4rem}
.tile-h b{font-size:.92rem}
.tile p{font-size:.82rem;color:var(--muted)}
.meter{display:flex;align-items:center;gap:.6rem}
.meter svg{flex:1;height:.45rem}
.meter span{font-size:.76rem;font-weight:600;color:var(--ink-2);font-variant-numeric:tabular-nums;min-width:2.4rem;text-align:right}
.mt{fill:#edf0f5}
.mf{fill:var(--accent)}
.mf.s1,.mf.s2,.mf.s3,.mf.s4,.mf.s5,.mf.s6{fill:var(--c)}
.mf.lowfill{fill:#f59e0b}
.t-good .mf{fill:var(--good)}.t-warn .mf{fill:#f59e0b}.t-bad .mf{fill:var(--bad)}

/* Kanban and schedule */
.kb,.sch{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(210px,1fr);gap:.85rem;overflow-x:auto;padding-bottom:.25rem;scrollbar-width:thin}
.kcol,.sday{display:flex;flex-direction:column;gap:.6rem;min-width:0;padding:.75rem;border-radius:12px;background:var(--soft)}
.kh,.sdh{display:flex;align-items:center;gap:.5rem;padding:.1rem .2rem .25rem;font-size:.82rem;font-weight:600}
.kh span,.sdh span{flex:1}
.kh em,.sdh em{font-style:normal;font-size:.72rem;padding:.05rem .45rem;border-radius:999px;background:var(--panel);color:var(--muted);border:1px solid var(--line)}
.kcard,.ev{display:grid;gap:.25rem;padding:.7rem .8rem;border-radius:10px;background:var(--panel);border:1px solid var(--line);box-shadow:0 1px 2px rgb(15 23 42/.04);border-left:3px solid var(--c)}
.kcard b,.ev b{font-size:.86rem;line-height:1.3}
.kcard p,.ev p{font-size:.78rem;color:var(--muted)}
.ev time{font-size:.72rem;font-weight:600;color:color-mix(in oklab,var(--c) 70%,#0f172a)}
.empty{padding:.6rem;border:1px dashed #d5dbe4;border-radius:10px;text-align:center;font-size:.78rem;color:#94a3b8}

/* Timeline, progress, details */
.tl{position:relative;display:grid;gap:1.05rem}
.sp-12 .tl{grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:1rem 2.5rem}
.sp-12 .tl::before{display:none}
.tl::before{content:'';position:absolute;left:.4rem;top:.4rem;bottom:.4rem;width:2px;background:#edf0f5}
.tl li{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.85rem;align-items:start}
.tl-dot{position:relative;width:.85rem;height:.85rem;margin-top:.2rem;border-radius:50%;background:var(--panel);border:3px solid var(--c)}
.tl b{display:block;font-size:.86rem;font-weight:600;line-height:1.35}
.tl p{font-size:.8rem;color:var(--muted)}
.tl time{font-size:.74rem;color:var(--muted);white-space:nowrap}
.pg{display:grid;gap:1rem}
.pg-h{display:flex;justify-content:space-between;gap:.75rem;margin-bottom:.4rem;font-size:.86rem}
.pg-h span{color:var(--ink-2)}
.pg-h b{font-variant-numeric:tabular-nums;white-space:nowrap}
.pg-h small{color:var(--muted);font-weight:500}
.pg .meter svg{height:.5rem}
.det-h{display:flex;align-items:center;gap:.85rem;padding-bottom:1rem;margin-bottom:.9rem;border-bottom:1px solid var(--line)}
.det-h b{display:block;font-size:1rem}
.det-h small{color:var(--muted);font-size:.8rem}
.dl{display:grid;gap:.7rem}
.dl div{display:flex;justify-content:space-between;gap:1rem;font-size:.86rem}
.dl dt{color:var(--muted)}
.dl dd{font-weight:600;text-align:right;color:var(--ink)}

/* Forms (read-only: a demo saves nothing) */
.form{display:flex;flex-direction:column;gap:1rem;flex:1}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:.9rem 1rem}
.fld{display:grid;gap:.35rem;font-size:.8rem;font-weight:600;color:var(--ink-2)}
.input{position:relative;display:flex;align-items:center}
.input input{width:100%;padding:.62rem .8rem;border-radius:9px;border:1px solid #d9dee7;background:#fff;color:var(--ink);font:500 .88rem/1.3 var(--ui);box-shadow:0 1px 2px rgb(15 23 42/.04)}
.input input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.input .ic{position:absolute;right:.7rem;width:1rem;height:1rem;color:var(--muted);pointer-events:none}
.input.select input,.input.date input{padding-right:2.2rem}
.form-acts{margin-top:auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:.6rem;padding-top:.4rem}
.hint{margin-inline-end:auto;font-size:.78rem;color:var(--muted)}

/* Sign-in */
body.login{background:#fff}
.auth{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);min-height:100vh}
.auth-art{position:relative;overflow:hidden;display:flex;flex-direction:column;gap:2.5rem;padding:2.5rem 3rem;background:var(--side);color:#e2e8f0;isolation:isolate}
.auth-art .demo-pill{align-self:flex-start;margin-top:auto}
.auth-brand{display:flex;align-items:center;gap:.8rem}
.auth-brand b{display:block;font:650 1.1rem/1.2 var(--display);color:#fff}
.auth-brand small{color:#94a3b8;font-size:.8rem}
.auth-copy h1{max-width:18ch;font:650 clamp(1.9rem,1.3rem + 2vw,2.8rem)/1.1 var(--display);letter-spacing:-.03em;color:#fff}
.auth-copy ul{display:grid;gap:1rem;margin-top:2rem;max-width:30rem}
.auth-copy li{display:flex;gap:.85rem;align-items:flex-start}
.auth-copy li .ic{margin-top:.15rem;padding:.45rem;width:2.2rem;height:2.2rem;border-radius:10px;background:rgb(255 255 255/.07);color:var(--accent)}
.auth-copy li b{display:block;color:#fff;font-size:.95rem}
.auth-copy li small{color:#94a3b8;font-size:.84rem}
.orb{position:absolute;z-index:-1;border-radius:50%;filter:blur(10px)}
.o1{width:30rem;height:30rem;right:-12rem;top:-10rem;background:radial-gradient(closest-side,color-mix(in srgb,var(--accent) 40%,transparent),transparent)}
.o2{width:24rem;height:24rem;left:-8rem;bottom:-10rem;background:radial-gradient(closest-side,rgb(99 102 241/.3),transparent)}
.auth-form{display:grid;place-items:center;padding:2.5rem 1.5rem;background:var(--bg)}
.auth-card{display:grid;gap:1rem;width:min(100%,25rem);padding:2rem;border-radius:18px;background:#fff;border:1px solid var(--line);box-shadow:var(--shadow-lg)}
.auth-card h2{font:650 1.6rem/1.2 var(--display);letter-spacing:-.02em}
.auth-card>p{color:var(--muted);font-size:.9rem;margin-top:-.5rem}
.auth-note{display:flex;align-items:center;gap:.5rem;font-size:.8rem;color:var(--muted)}
.auth-note .ic{width:1rem;height:1rem;color:var(--good)}
.auth-back{justify-self:center;font-size:.85rem;font-weight:600;color:var(--accent-ink)}

/* Tablets and phones: the sidebar becomes a top bar with a scrolling menu */
@media (max-width:1100px){
  .shell{grid-template-columns:228px minmax(0,1fr);background:linear-gradient(90deg,var(--side) 228px,transparent 228px)}
  .search{display:none}
  .sp-8,.sp-7,.sp-6,.sp-5,.sp-4{grid-column:span 12}
}
@media (max-width:860px){
  .shell{display:block}
  .side{display:none}
  .topbar{padding:.55rem 1rem;gap:.6rem;min-height:3.6rem}
  .tb-brand{display:flex;align-items:center;gap:.6rem;min-width:0;margin-inline-end:auto;text-decoration:none}
  .tb-brand .logo{width:2rem;height:2rem;font-size:.78rem;border-radius:9px}
  .tb-brand b{font:650 .98rem/1.2 var(--display);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tb-title,.who-t,.who>.ic{display:none}
  .demo-pill{padding:.3rem .6rem;font-size:.72rem}
  .bell{display:none}
  .mnav{display:block;position:sticky;top:3.6rem;z-index:25;background:var(--panel);border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
  .mnav::-webkit-scrollbar{display:none}
  .mnav ul{display:flex;gap:.25rem;padding:.5rem .75rem;width:max-content}
  .mnav a{display:flex;align-items:center;gap:.45rem;padding:.45rem .75rem;border-radius:999px;text-decoration:none;font-size:.85rem;font-weight:500;color:var(--ink-2);white-space:nowrap}
  .mnav a .ic{width:1rem;height:1rem;color:var(--muted)}
  .mnav a[aria-current=page]{background:var(--ink);color:#fff}
  .mnav a[aria-current=page] .ic{color:var(--accent)}
  .content{padding:1.1rem 1rem 2rem}
  .phead{margin-bottom:1.1rem}
  .phead-ic{width:2.6rem;height:2.6rem}
  .grid,.kpis{gap:.9rem}
  .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  .kpi{padding:.9rem .9rem 0}
  .kpi-v{font-size:1.3rem}
  .spark{width:calc(100% + 1.8rem);margin-inline:-.9rem}
  .card{padding:1rem}
  .tw{margin:0 -1rem}
  th,td{padding-inline:1rem}
  .yax,.plot{height:11rem}
  .xax.dense span:nth-child(even){visibility:hidden}
  .shell{background:none}
  .auth{grid-template-columns:1fr}
  .auth-art{padding:1.75rem 1.25rem;gap:1.5rem}
  .auth-copy ul{display:none}
}
@media (max-width:420px){
  .kpi-l{font-size:.8rem}
  .kpi-ic{display:none}
  .pacts{width:100%}
  .pacts .btn,.pacts .period{flex:1}
}
`;

const MOTION = `
@media (prefers-reduced-motion:no-preference){
  @keyframes rise{from{opacity:0;transform:translateY(14px)}}
  @keyframes fade{from{opacity:0}}
  @keyframes pop{from{opacity:0;transform:translateY(10px) scale(.96);filter:blur(3px)}}
  @keyframes wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
  @keyframes grow{from{transform:scaleY(0)}}
  @keyframes fill{from{transform:scaleX(0)}}
  @keyframes sweep{from{stroke-dasharray:0 100}}
  @keyframes pulse{0%{box-shadow:0 0 0 0 currentColor}70%{box-shadow:0 0 0 6px transparent}100%{box-shadow:0 0 0 0 transparent}}
  @keyframes blink{50%{opacity:.35}}
  .phead,.card,.kpi{animation:rise .6s var(--ease) both}
  .kpi:nth-child(2){animation-delay:.07s}.kpi:nth-child(3){animation-delay:.14s}.kpi:nth-child(4){animation-delay:.21s}
  .grid>:nth-child(2){animation-delay:.1s}.grid>:nth-child(3){animation-delay:.18s}.grid>:nth-child(4){animation-delay:.26s}
  .grid>:nth-child(5){animation-delay:.34s}.grid>:nth-child(6){animation-delay:.42s}.grid>:nth-child(n+7){animation-delay:.5s}
  .kpi-v{animation:pop .8s var(--ease) .25s both}
  .spark-l{animation:wipe 1.4s var(--ease) .35s both}
  .spark-a{animation:fade 1.2s ease .8s both}
  .ser{animation:wipe 1.5s var(--ease) .3s both}
  .ser.s2{animation-delay:.5s}
  .area{animation:fade 1s ease 1s both}
  .bar{transform-box:fill-box;transform-origin:50% 100%;animation:grow .9s var(--ease) both;transition:fill .2s}
  .bg:nth-child(2) .bar{animation-delay:.05s}.bg:nth-child(3) .bar{animation-delay:.1s}.bg:nth-child(4) .bar{animation-delay:.15s}
  .bg:nth-child(5) .bar{animation-delay:.2s}.bg:nth-child(6) .bar{animation-delay:.25s}.bg:nth-child(7) .bar{animation-delay:.3s}
  .bg:nth-child(8) .bar{animation-delay:.35s}.bg:nth-child(9) .bar{animation-delay:.4s}.bg:nth-child(10) .bar{animation-delay:.45s}
  .bg:nth-child(n+11) .bar{animation-delay:.5s}
  .seg{animation:sweep 1.2s var(--ease) .2s both;transition:stroke-width .2s}
  .seg:nth-of-type(3){animation-delay:.3s}.seg:nth-of-type(4){animation-delay:.4s}.seg:nth-of-type(5){animation-delay:.5s}.seg:nth-of-type(n+6){animation-delay:.6s}
  .donut-c{animation:fade .8s ease .6s both}
  .mf{transform-box:fill-box;transform-origin:0 50%;animation:fill 1.1s var(--ease) .3s both}
  .tl li,.kcard,.ev,tbody tr,.tile,.legend li{animation:rise .5s var(--ease) both}
  .tl li:nth-child(2),.kcard:nth-of-type(2),tbody tr:nth-child(2),.tile:nth-child(2),.legend li:nth-child(2){animation-delay:.06s}
  .tl li:nth-child(3),.kcard:nth-of-type(3),tbody tr:nth-child(3),.tile:nth-child(3),.legend li:nth-child(3){animation-delay:.12s}
  .tl li:nth-child(4),.kcard:nth-of-type(4),tbody tr:nth-child(4),.tile:nth-child(4),.legend li:nth-child(4){animation-delay:.18s}
  .tl li:nth-child(5),tbody tr:nth-child(5),.tile:nth-child(5),.legend li:nth-child(5){animation-delay:.24s}
  .tl li:nth-child(n+6),tbody tr:nth-child(n+6),.tile:nth-child(n+6),.legend li:nth-child(n+6){animation-delay:.3s}
  .badge.good i,.demo-pill i,.demo-card b i{animation:pulse 2.2s ease-out infinite}
  .bell i{animation:blink 2.4s ease-in-out infinite}
  .card,.kpi,.tile,.kcard,.ev{transition:transform .25s var(--ease),box-shadow .25s var(--ease),border-color .25s}
  .card:hover,.kpi:hover{transform:translateY(-2px);box-shadow:var(--shadow-lg)}
  .tile:hover,.kcard:hover,.ev:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}
  .side-nav a,.mnav a,.btn,.chip,.who,tbody td{transition:background-color .2s,color .2s,border-color .2s}
  .auth-copy li{animation:rise .6s var(--ease) both}
  .auth-copy li:nth-child(2){animation-delay:.08s}.auth-copy li:nth-child(3){animation-delay:.16s}.auth-copy li:nth-child(4){animation-delay:.24s}.auth-copy li:nth-child(5){animation-delay:.32s}
  .auth-card{animation:pop .7s var(--ease) both}
}
`;

/** The demo stylesheet with one colour rule per website palette, so the demo carries the brand. */
export function APP_STYLES(palettes: Record<string, Colors>): string {
  const themes = Object.entries(palettes).map(([name, p]) => {
    const c = seriesColors(p.accent);
    return `.ap-${name}{--accent:${p.accent};--on-accent:${p.onAccent};--deep:${p.deep};${c.map((x, i) => `--c${i + 1}:${x}`).join(';')}}`;
  });
  return [BASE, themes.join('\n'), MOTION].join('\n');
}
