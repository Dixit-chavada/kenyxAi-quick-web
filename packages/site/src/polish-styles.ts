/*
 * Styles of the connected look (polish.tsx): heading markers (hd-*), card finishes (cd-*), label lists
 * (lb-*), what travels along the lines (fl-*), and the steps of a process as a flow of icon nodes in
 * each process style (pr-*). The static part is complete on its own; everything that moves is in the
 * motion block at the end and uses transform and opacity only.
 */
const GRIDS = ':is(.cards,.tiles,.bento,.points-grid)';
const LISTS = ':is(.cards,.tiles,.bento,.points-grid,.numbered,.rows)';
/** A label list long enough for two columns beside its spine */
const WIDE = '.lbl-tiles:not(.n1,.n2,.n3)';
const STEP_PLACES = Array.from({ length: 10 }, (_, n) => `.steps li:nth-child(${n + 1}){--at:${n}}`).join('');

export const POLISH_CSS = `
/* Lines and what travels along them. --wh/--wv draw a line across or down; --ph/--pv the traveller, on
   a layer as long as the line whose first quarter it fills, so that moving the layer by three quarters
   takes it from one end to the other. */
main{--wc:color-mix(in srgb,var(--accent) 42%,var(--line));
  --wh:linear-gradient(var(--wc),var(--wc)) 0 50%/100% 2px no-repeat;--wv:linear-gradient(var(--wc),var(--wc)) 50% 0/2px 100% no-repeat;
  --ph:linear-gradient(90deg,transparent,var(--accent)) 0 50%/25% 3px no-repeat;--pv:linear-gradient(transparent,var(--accent)) 50% 0/3px 25% no-repeat}
.fl-road{--wh:repeating-linear-gradient(90deg,var(--wc) 0 11px,transparent 11px 19px) 0 50%/100% 3px no-repeat;--wv:repeating-linear-gradient(var(--wc) 0 11px,transparent 11px 19px) 50% 0/3px 100% no-repeat;--ph:linear-gradient(var(--accent),var(--accent)) 12% 50%/16px 5px no-repeat;--pv:linear-gradient(var(--accent),var(--accent)) 50% 12%/5px 16px no-repeat}
.fl-drop{--ph:radial-gradient(circle,var(--accent) 0 4.5px,transparent 5.5px) 12% 50%/11px 11px no-repeat;--pv:radial-gradient(circle,var(--accent) 0 4.5px,transparent 5.5px) 50% 12%/11px 11px no-repeat}
.fl-belt{--wh:repeating-linear-gradient(90deg,var(--wc) 0 3px,transparent 3px 7px) 0 50%/100% 5px no-repeat;--wv:repeating-linear-gradient(var(--wc) 0 3px,transparent 3px 7px) 50% 0/5px 100% no-repeat;--ph:linear-gradient(var(--accent),var(--accent)) 12% 50%/10px 10px no-repeat;--pv:linear-gradient(var(--accent),var(--accent)) 50% 12%/10px 10px no-repeat}
.fl-thread{--wh:linear-gradient(var(--wc),var(--wc)) 0 50%/100% 1px no-repeat;--wv:linear-gradient(var(--wc),var(--wc)) 50% 0/1px 100% no-repeat;--ph:radial-gradient(circle,var(--accent) 0 2px,color-mix(in srgb,var(--accent) 30%,transparent) 2.5px 5px,transparent 5.5px) 12% 50%/11px 11px no-repeat;--pv:radial-gradient(circle,var(--accent) 0 2px,color-mix(in srgb,var(--accent) 30%,transparent) 2.5px 5px,transparent 5.5px) 50% 12%/11px 11px no-repeat}

.fl-crate{--bx:linear-gradient(var(--accent),var(--accent));--wh:linear-gradient(var(--wc),var(--wc)) 0 100%/100% 1.5px no-repeat,radial-gradient(circle,var(--wc) 0 1.5px,transparent 2px) 0 100%/9px 4px repeat-x;--wv:linear-gradient(var(--wc),var(--wc)) 50% 0/1.5px 100% no-repeat,radial-gradient(circle,var(--wc) 0 1.5px,transparent 2px) 50% 0/4px 9px repeat-y;--ph:linear-gradient(var(--sec-bg),var(--sec-bg)) 7px 50%/2px 9px no-repeat,var(--bx) 3px 50%/10px 10px no-repeat;--pv:linear-gradient(var(--sec-bg),var(--sec-bg)) 50% 7px/9px 2px no-repeat,var(--bx) 50% 3px/10px 10px no-repeat}
.fl-cutter{--ct:radial-gradient(circle,var(--accent) 0 1.5px,transparent 2px 3px,var(--accent) 3.5px 5px,transparent 5.5px);--wh:repeating-linear-gradient(90deg,var(--wc) 0 14px,transparent 14px 18px,var(--wc) 18px 21px,transparent 21px 25px) 0 50%/100% 2px no-repeat;--wv:repeating-linear-gradient(var(--wc) 0 14px,transparent 14px 18px,var(--wc) 18px 21px,transparent 21px 25px) 50% 0/2px 100% no-repeat;--ph:var(--ct) 2px 50%/11px 11px no-repeat;--pv:var(--ct) 50% 2px/11px 11px no-repeat}
.fl-care{--pl:linear-gradient(var(--accent),var(--accent));--ph:var(--pl) 2px 50%/11px 3px no-repeat,var(--pl) 6px 50%/3px 11px no-repeat;--pv:var(--pl) 50% 6px/11px 3px no-repeat,var(--pl) 50% 2px/3px 11px no-repeat}
.fl-dots{--dt:radial-gradient(circle,var(--wc) 0 1.6px,transparent 2.2px);--bl:radial-gradient(circle,var(--accent) 0 3.8px,transparent 4.8px);--wh:var(--dt) 0 50%/9px 5px repeat-x;--wv:var(--dt) 50% 0/5px 9px repeat-y;--ph:var(--bl) 2px 50%/10px 10px no-repeat;--pv:var(--bl) 50% 2px/10px 10px no-repeat}

/* Heading markers */
.hm{display:flex;align-items:center;gap:.75rem;margin-bottom:1.2rem;letter-spacing:0;line-height:1}
.hm-i{position:relative;display:grid;place-items:center;flex:none;width:2.75rem;height:2.75rem;border-radius:var(--badge-radius);color:var(--accent-ink);background:color-mix(in srgb,var(--accent) 12%,var(--sec-bg));border:1px solid color-mix(in srgb,var(--accent) 38%,var(--line))}
.hm-i svg{width:1.3rem;height:1.3rem}
.hm-l{position:relative;flex:none;width:7rem;height:11px;background:var(--wh)}
.hm-l::after{content:'';position:absolute;inset:0;background:var(--ph);opacity:0}
.hm-l i{display:none}
/* A node at the start of a wire that ends in a small ring */
.hd-node .hm{gap:.4rem;padding-left:5px}
.hd-node .hm-i{box-shadow:0 0 0 5px color-mix(in srgb,var(--accent) 9%,transparent)}
.hd-node .hm-l::before{content:'';position:absolute;right:-9px;top:50%;width:9px;height:9px;translate:0 -50%;border-radius:50%;border:2px solid var(--wc)}
/* A solid tile beside the heading */
.hd-tile h2:has(>.hm){display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:1.15rem}
.hd-tile .hm{margin:0;align-self:start}
.hd-tile .hm-i{width:3.5rem;height:3.5rem;border:0;color:var(--on-accent);background:var(--accent);box-shadow:0 14px 26px -14px var(--accent)}
.hd-tile .hm-i svg{width:1.75rem;height:1.75rem}
.hd-tile .hm-i::after{content:'';position:absolute;inset:0;border-radius:inherit;border:2px solid var(--accent);opacity:0}
.hd-tile .hm-l{display:none}
/* A ringed seal between two hairlines, over a centred heading */
.hd-seal .hm::before,.hd-seal .hm::after{content:'';width:clamp(2.5rem,9vw,7rem);height:1px;background:linear-gradient(90deg,transparent,var(--wc))}
.hd-seal .hm::after{background:linear-gradient(90deg,var(--wc),transparent)}
.hd-seal .hm::before{display:none}
.hd-seal .hm-i{width:3.1rem;height:3.1rem;margin:5px;border-radius:50%;background:var(--sec-bg);box-shadow:0 0 0 4px var(--sec-bg),0 0 0 5px color-mix(in srgb,var(--accent) 30%,var(--line))}
.hd-seal .hm-l{display:none}
.hd-seal .sec-head{display:grid;grid-template-columns:minmax(0,1fr);justify-items:center;text-align:center;gap:1.1rem}
.hd-seal .sec-head .lead{margin-top:0}
.hd-seal .sec-head .hm{justify-content:center}
.hd-seal .sec-head .hm::before{display:block}
.hd-seal .marquee .mq-track{justify-content:safe center}
.hd-seal .marquee .labels:not(.copy){justify-content:center}
/* A capsule with a small signal */
.hd-tag .hm{width:fit-content;margin-bottom:1.5rem;gap:.7rem;padding:.35rem .95rem .35rem .4rem;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent) 32%,var(--line));background:color-mix(in srgb,var(--accent) 9%,var(--sec-bg))}
.hd-tag .hm-i{width:2rem;height:2rem;border:0;border-radius:999px;color:var(--on-accent);background:var(--accent)}
.hd-tag .hm-i svg{width:1.05rem;height:1.05rem}
.hd-tag .hm-l{display:flex;align-items:center;gap:4px;width:auto;height:1.1rem;background:none}
.hd-tag .hm-l::after{content:none}
.hd-tag .hm-l i{display:block;width:4px;height:100%;border-radius:4px;background:var(--accent-ink);transform:scaleY(.4)}
.hd-tag .hm-l i:nth-child(2){transform:scaleY(.9)}
.hd-tag .hm-l i:nth-child(3){transform:scaleY(.6)}
/* A rail across the whole section, with the icon riding on it */
.hd-rail .sec h2:has(>.hm){max-width:none}
.hd-rail .hm{gap:0;margin-bottom:1.6rem}
.hd-rail .hm-i{width:3.4rem;height:2.5rem;border-radius:var(--radius)}
.hd-rail .hm-l{flex:1;width:auto}

/* Card finishes. --pt is the padding above a card's icon. */
.cards{--pt:1.75rem}.tiles,.bento{--pt:1.6rem}.points-grid{--pt:1.5rem}
${LISTS}>li{position:relative;isolation:isolate;overflow:hidden}
${LISTS}>li::before{pointer-events:none}
.cd-glow ${LISTS}>li::before{content:'';position:absolute;z-index:-1;right:-6rem;top:-6rem;width:17rem;height:17rem;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--tint,var(--accent)) 19%,transparent),transparent)}
.cd-wire ${GRIDS}>li::before{content:'';position:absolute;left:calc(var(--pt) + 3.5rem);right:0;top:calc(var(--pt) + 1.45rem - 4px);height:9px;background:radial-gradient(circle,transparent 0 2px,var(--wc) 2.5px 4px,transparent 4.5px) 0 50%/9px 9px no-repeat,linear-gradient(90deg,transparent 9px,var(--wc) 9px,color-mix(in srgb,var(--wc) 25%,transparent)) 0 50%/100% 1px no-repeat}
.cd-edge ${LISTS}>li::before{content:'';position:absolute;inset:0 auto 0 0;width:4px;background:linear-gradient(var(--tint,var(--accent)),color-mix(in srgb,var(--tint,var(--accent)) 35%,transparent))}
.cd-edge ${LISTS}>li .ico{color:var(--on-accent);background:var(--accent);border-color:transparent}
.cd-frame ${GRIDS}>li::before{--k:color-mix(in srgb,var(--accent) 65%,var(--line));content:'';position:absolute;inset:.6rem;background:linear-gradient(var(--k),var(--k)) 100% 0/1.1rem 1px no-repeat,linear-gradient(var(--k),var(--k)) 100% 0/1px 1.1rem no-repeat,linear-gradient(var(--k),var(--k)) 0 100%/1.1rem 1px no-repeat,linear-gradient(var(--k),var(--k)) 0 100%/1px 1.1rem no-repeat}
.cd-frame ${GRIDS}>li .ico{background:none;border-color:transparent;justify-items:start}
.cd-frame ${GRIDS}>li .ico svg{width:2.1rem;height:2.1rem;stroke-width:1.4}
.points-grid .ico{margin-bottom:.5rem}
.numbered li{grid-template-rows:auto 1fr}
.numbered .ico{grid-row:span 2;width:3.5rem;height:3.5rem}
/* The last of an odd number of panels takes the whole row */
.numbered>li:last-child:nth-child(odd){grid-column:1/-1}
.numbered .ico svg{width:1.7rem;height:1.7rem}

/* Steps: icon nodes joined by lines that a traveller runs along, one after another. Down a rail by
   default; each process style sets its own course where there is room. */
.steps{--nd:3.25rem;list-style:none;padding:0;margin-top:3rem;display:grid;grid-template-columns:minmax(0,1fr);gap:2rem}
.steps li{position:relative;display:grid;gap:.45rem;align-content:start;padding-left:4.75rem;min-height:var(--nd)}
.st-node{position:absolute;left:0;top:0;z-index:1;display:grid;place-items:center;width:var(--nd);height:var(--nd);border-radius:var(--badge-radius);background:linear-gradient(color-mix(in srgb,var(--accent) 12%,transparent),color-mix(in srgb,var(--accent) 12%,transparent)),var(--sec-bg);border:1px solid color-mix(in srgb,var(--accent) 50%,var(--line));color:var(--accent-ink);box-shadow:0 0 0 5px var(--sec-bg)}
.st-node svg{width:1.45rem;height:1.45rem}
.st-node::after{content:'';position:absolute;inset:-5px;border-radius:inherit;border:2px solid var(--accent);opacity:0}
.st-flow{position:absolute;left:calc(var(--nd) / 2 - 5.5px);top:calc(var(--nd) + .3rem);bottom:-1.7rem;width:11px;background:var(--wv);pointer-events:none}
.st-flow::after{content:'';position:absolute;inset:0;background:var(--pv);opacity:0}
.steps li:last-child .st-flow{display:none}
.steps h3{padding-top:.2rem}
/* Cards, each linked to the next */
.pr-cards .steps{gap:1.75rem}
.pr-cards .steps li{padding:1.5rem 1.5rem 1.6rem;border-radius:calc(var(--radius) + 4px)}
.pr-cards .st-node{position:relative;box-shadow:none;margin-bottom:.6rem}
.pr-cards .st-flow{left:calc(1.5rem + var(--nd) / 2 - 5.5px);top:100%;bottom:-1.75rem}
/* A run sheet: one line per step, its name and what happens side by side */
.pr-list .steps{--nd:2.75rem;gap:0}
/* The rule between two steps starts beside the nodes, so it never crosses their line */
.pr-list .steps li{padding-block:1.4rem;min-height:5.5rem;background:linear-gradient(var(--line),var(--line)) 4.75rem 100%/100% 1px no-repeat}
.pr-list .steps li:last-child{background:none}
.pr-list .st-node{top:1.1rem}
.pr-list .st-flow{top:calc(1rem + var(--nd) + 6px);bottom:calc(6px - 1rem)}
.pr-list .st-node svg{width:1.25rem;height:1.25rem}
/* A lit panel with solid nodes */
.pr-band .steps{margin-top:2.5rem;padding:clamp(1.4rem,3vw,2.5rem);border-radius:calc(var(--radius) + 10px);background:radial-gradient(60% 120% at 100% 0%,color-mix(in srgb,var(--pop2) 16%,transparent),transparent 70%),linear-gradient(120deg,color-mix(in srgb,var(--accent) 13%,var(--surface)),color-mix(in srgb,var(--accent) 4%,var(--bg)));border:1px solid color-mix(in srgb,var(--accent) 26%,var(--line));box-shadow:var(--card-shadow)}
.pr-band .st-node{border:0;color:var(--on-accent);background:var(--accent);box-shadow:0 0 0 5px color-mix(in srgb,var(--accent) 18%,transparent)}
@media (min-width:640px){
  .pr-cards .st-flow{left:100%;top:calc(1.5rem + var(--nd) / 2 - 5.5px);bottom:auto;width:1.75rem;height:11px;background:var(--wh)}
  .pr-cards .st-flow::after{background:var(--ph)}
}
@media (min-width:640px) and (max-width:1099px){
  .pr-cards .steps{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pr-cards .steps li:nth-child(2n) .st-flow{width:1.1rem;-webkit-mask-image:linear-gradient(90deg,#000,transparent);mask-image:linear-gradient(90deg,#000,transparent)}
  .pr-cards .steps li:nth-child(2n+3)::before{content:'';position:absolute;left:-1.1rem;top:calc(1.5rem + var(--nd) / 2 - 5.5px);width:1.1rem;height:11px;background:var(--wh);-webkit-mask-image:linear-gradient(90deg,transparent,#000);mask-image:linear-gradient(90deg,transparent,#000)}
}
@media (min-width:860px){
  .pr-list .steps li{grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);column-gap:3rem;align-items:center;align-content:center}
  .pr-list .steps h3{padding-top:0}
  .pr-list .steps p{max-width:none}
  /* Zig-zag: cards on both sides of a spine that carries the nodes. A card's ::before is the spine from
     its node to the next one, which starts level with this card's end. */
  .pr-zigzag .steps{position:relative;gap:1.25rem;max-width:66rem;margin-inline:auto}
  .pr-zigzag .steps li{width:calc(50% - 3.75rem);min-height:0;padding:1.4rem 1.6rem 1.5rem;border-radius:calc(var(--radius) + 6px);border:1px solid color-mix(in srgb,var(--accent) 24%,var(--line));background:linear-gradient(160deg,var(--card-1),var(--card-2));box-shadow:var(--card-shadow)}
  .pr-zigzag .steps li+li{margin-top:-2.25rem}
  .pr-zigzag .steps li:nth-child(even){justify-self:end}
  .pr-zigzag .st-node{top:1rem;left:auto;right:calc(-3.75rem - var(--nd) / 2 - 1px)}
  .pr-zigzag .steps li:nth-child(even) .st-node{right:auto;left:calc(-3.75rem - var(--nd) / 2 - 1px)}
  .pr-zigzag .steps li .st-flow{display:block;left:100%;right:auto;top:calc(1rem + var(--nd) / 2 - 5.5px);bottom:auto;width:calc(3.75rem - var(--nd) / 2 - 5px);height:11px;background:var(--wh)}
  .pr-zigzag .steps li:nth-child(even) .st-flow{left:auto;right:100%}
  .pr-zigzag .st-flow::after{content:none}
  .pr-zigzag .steps li:not(:last-child)::before,.pr-zigzag .steps li:not(:last-child)::after{content:'';position:absolute;right:calc(-3.75rem - 6.5px);top:calc(1rem + var(--nd));bottom:0;width:11px;background:var(--wv)}
  .pr-zigzag .steps li:nth-child(even):not(:last-child)::before,.pr-zigzag .steps li:nth-child(even):not(:last-child)::after{right:auto;left:calc(-3.75rem - 6.5px)}
  .pr-zigzag .steps li:not(:last-child)::after{background:var(--pv);opacity:0}
}
@media (min-width:1100px){
  /* Across the page, in rows of at most four. At the end of a full row the line runs out softly: the
     flow goes on in the next row. */
  body:not(.pr-list,.pr-zigzag) .steps{grid-template-columns:repeat(var(--cols,4),minmax(0,1fr))}
  body:not(.pr-list,.pr-zigzag,.pr-cards) .steps{gap:3rem 2.5rem}
  body:not(.pr-list,.pr-zigzag,.pr-cards) .steps li{padding:calc(var(--nd) + 1.25rem) 0 0}
  body:not(.pr-list,.pr-zigzag,.pr-cards) .st-flow{left:calc(var(--nd) + .7rem);right:-1.8rem;top:calc(var(--nd) / 2 - 5.5px);bottom:auto;width:auto;height:11px;background:var(--wh)}
  body:not(.pr-list,.pr-zigzag,.pr-cards) .st-flow::after{background:var(--ph)}
  body:not(.pr-list,.pr-zigzag,.pr-cards) :is(.cols-2 li:nth-child(2n),.cols-3 li:nth-child(3n),.cols-4 li:nth-child(4n)) .st-flow{right:0;-webkit-mask-image:linear-gradient(90deg,#000,transparent);mask-image:linear-gradient(90deg,#000,transparent)}
  .pr-cards :is(.cols-2 li:nth-child(2n),.cols-3 li:nth-child(3n),.cols-4 li:nth-child(4n)) .st-flow{width:1.1rem;-webkit-mask-image:linear-gradient(90deg,#000,transparent);mask-image:linear-gradient(90deg,#000,transparent)}
  /* ...and comes in again at the start of that row */
  body:not(.pr-list,.pr-zigzag,.pr-band) :is(.cols-2 li:nth-child(2n+3),.cols-3 li:nth-child(3n+4),.cols-4 li:nth-child(4n+5))::before{content:'';position:absolute;left:-1.1rem;top:calc(var(--nd) / 2 - 5.5px);width:1.1rem;height:11px;background:var(--wh);-webkit-mask-image:linear-gradient(90deg,transparent,#000);mask-image:linear-gradient(90deg,transparent,#000)}
  .pr-cards .steps li::before{margin-top:1.5rem}
}

/* Why us: the first point leads on a lit, dark card, wider where there are three with short texts */
.sec .points-grid>li:first-child{color:var(--on-deep);background:radial-gradient(70% 110% at 100% 0%,color-mix(in srgb,var(--accent) 42%,transparent),transparent 72%),var(--deep);border-color:color-mix(in srgb,var(--accent) 45%,var(--deep));--wc:color-mix(in srgb,var(--accent) 60%,var(--on-deep))}
.points-grid>li:first-child p{color:color-mix(in srgb,var(--on-deep) 86%,var(--deep))}
main .points-grid>li:first-child .ico{justify-items:center;color:var(--on-accent);background:var(--accent);border-color:transparent}
main .points-grid>li:first-child .ico svg{width:1.45rem;height:1.45rem}
@media (min-width:1100px){
  .points-grid:not(.even)>li:first-child:nth-last-child(3){flex-basis:calc(50% - .625rem)}
  .points-grid:not(.even)>li:first-child:nth-last-child(3)~li{flex-basis:calc(25% - .9375rem)}
  .points-grid:not(.even)>li:first-child:nth-last-child(3) h3{font-size:clamp(1.4rem,1.1rem + 1vw,1.9rem)}
}

/* Label lists: names wired to a spine */
.lb-hub .lbl-tiles{position:relative;grid-template-columns:minmax(0,1fr);gap:.8rem}
.lb-hub .lbl-tiles::before,.lb-hub .lbl-tiles::after{content:'';position:absolute;left:0;top:0;bottom:0;width:11px;background:var(--wv)}
.lb-hub .lbl-tiles::after{background:var(--pv);opacity:0}
.lb-hub .lbl-tiles li{display:flex;align-items:center;gap:.9rem;min-height:0;margin-left:2.6rem;padding:.7rem 1.1rem .7rem .7rem;overflow:visible}
.lb-hub .lbl-tiles li::after{left:calc(5.5px - 2.6rem);right:auto;top:calc(50% - 5.5px);width:calc(2.6rem - 6px);height:11px;border-radius:0;background:var(--wh)}
.lb-hub .lbl-tiles .ico{width:2.5rem;height:2.5rem}
.lb-hub .lbl-tiles .ico svg{width:1.25rem;height:1.25rem}
.lb-hub .lbl-tiles .lbl-label{font-size:1.1rem}
/* Label lists: a large ruled list */
.lb-list .lbl-tiles{grid-template-columns:minmax(0,1fr);gap:0 2.5rem;border-top:1px solid var(--line)}
.lb-list .lbl-tiles li{display:flex;align-items:center;gap:1rem;min-height:0;padding:1.1rem .25rem;border:0;border-bottom:1px solid var(--line);border-radius:0;background:none;box-shadow:none;overflow:visible}
.lb-list .lbl-tiles li::after{left:0;right:auto;top:auto;bottom:-1px;width:3.5rem;height:2px;border-radius:0;background:linear-gradient(90deg,var(--accent),transparent)}
.lb-list .lbl-tiles .ico{width:2.4rem;height:2.4rem;background:none;border:0}
.lb-list .lbl-tiles .ico svg{width:1.6rem;height:1.6rem}
.lb-list .lbl-tiles .lbl-label{font-size:clamp(1.15rem,1rem + .7vw,1.5rem)}
@media (min-width:640px){
  .lb-list ${WIDE}{grid-template-columns:repeat(2,minmax(0,1fr))}
  .lb-hub ${WIDE}{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:5.2rem}
  .lb-hub ${WIDE}::before,.lb-hub ${WIDE}::after{left:calc(50% - 5.5px)}
  .lb-hub ${WIDE} li{margin-left:0}
  .lb-hub ${WIDE} li:nth-child(odd){flex-direction:row-reverse;justify-content:flex-start;text-align:right;padding:.7rem .7rem .7rem 1.1rem}
  .lb-hub ${WIDE} li:nth-child(odd)::after{left:100%;width:2.6rem}
  .lb-hub ${WIDE} li:nth-child(even)::after{left:-2.6rem;width:2.6rem}
}
@media (min-width:860px){
  .hd-tile .sec-head:has(.lead){display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.75fr);align-items:center;column-gap:3rem}
  .hd-tile .sec-head .lead{margin-top:0}
  .head-row:not(:has(.lead)){grid-template-columns:minmax(0,1fr)}
}
@media (max-width:639px){
  /* On a phone a card's icon stands beside its title, where a wire would cross the words */
  .cd-wire .cards>li::before{content:none}
  .hd-tile h2:has(>.hm){column-gap:.9rem}
  .hd-tile .hm-i{width:2.9rem;height:2.9rem}
}

@media (prefers-reduced-motion:no-preference){
  @keyframes kx-runx{0%{opacity:0;transform:none}6%,88%{opacity:1}100%{opacity:0;transform:translateX(75%)}}
  @keyframes kx-runy{0%{opacity:0;transform:none}6%,94%{opacity:1}100%{opacity:0;transform:translateY(75%)}}
  @keyframes kx-ping{0%{opacity:.7;transform:scale(1)}55%,100%{opacity:0;transform:scale(1.45)}}
  @keyframes kx-beat{from{transform:scaleY(.3)}to{transform:scaleY(1)}}
  /* A step's turn is a short part of the cycle, one step after another; short lists go round faster */
  @keyframes kx-turn-x{0%{opacity:0;transform:none}2%,17%{opacity:1}19%,100%{opacity:0;transform:translateX(75%)}}
  @keyframes kx-turn-y{0%{opacity:0;transform:none}2%,17%{opacity:1}19%,100%{opacity:0;transform:translateY(75%)}}
  @keyframes kx-lit{0%{opacity:0;transform:scale(.9)}3%{opacity:.9}20%,100%{opacity:0;transform:scale(1.18)}}
  .steps{--cyc:11s}
  .steps:not(:has(>li:nth-child(5))){--cyc:6s}
  ${STEP_PLACES}
  .st-flow::after,.pr-zigzag .steps li::after{animation:kx-turn-y var(--cyc) linear infinite both;animation-delay:calc(var(--at,0) * 1.1s + .3s)}
  .st-node::after{animation:kx-lit var(--cyc) ease-out infinite both;animation-delay:calc(var(--at,0) * 1.1s)}
  .lb-hub .lbl-tiles::after{animation:kx-runy 5.5s linear infinite both}
  .hm-l::after{animation:kx-runx 4.5s cubic-bezier(.5,0,.4,1) infinite both}
  .hd-rail .hm-l::after{animation-duration:8s}
  .hd-tile .hm-i::after{animation:kx-ping 3.6s ease-out infinite}
  .hd-tag .hm-l i{animation:kx-beat .9s ease-in-out infinite alternate}
  .hd-tag .hm-l i:nth-child(2){animation-delay:-.35s}
  .hd-tag .hm-l i:nth-child(3){animation-delay:-.6s}
  ${GRIDS}>li:hover .ico{transform:rotate(-6deg) scale(1.06)}
  @media (min-width:640px){.pr-cards .st-flow::after{animation-name:kx-turn-x}}
  @media (min-width:1100px){body:not(.pr-list,.pr-zigzag) .st-flow::after{animation-name:kx-turn-x}}
}
`;
