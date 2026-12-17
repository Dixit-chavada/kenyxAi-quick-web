import { MARQUEE_STEPS } from './layout.ts';
import { LIVE_CSS } from './live.tsx';
import { MOCKUP_CSS } from './mockups.tsx';
import { OPS_CSS } from './ops.tsx';
import { themeCss } from './templates.ts';

/*
 * One stylesheet for every generated site, served from /site-assets/site.css. The sites run no
 * JavaScript and their Content-Security-Policy allows only same-origin stylesheets, fonts and images,
 * so every effect here is CSS: no inline styles, no url() and no data: images.
 *
 * Motion is layered so it can never hide content:
 * - BASE is the complete, static design. Everything is visible without any animation.
 * - MOTION adds entrance, hover and ambient animation, only when the visitor has not asked for
 *   reduced motion. Animations only ever start "from" a state, so stopping them shows the page.
 * - SCROLL adds scroll-driven reveals, only where the browser supports view timelines.
 */
const BASE = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-padding-top:6rem}
html{--body:'Anek Latin Variable',system-ui,sans-serif;--wrapw:min(100% - 2.5rem,1200px);--gl:color-mix(in srgb,var(--ink) 6%,transparent)}
body{margin:0;background:var(--bg);color:var(--ink);font:400 1.0625rem/1.65 var(--body);overflow-wrap:break-word;overflow-x:clip;-webkit-font-smoothing:antialiased;
  --pc:color-mix(in srgb,var(--ink) 7%,transparent);--pd:color-mix(in srgb,var(--ink) 16%,transparent);
  --glow:color-mix(in srgb,var(--accent) 24%,transparent);--glow-2:color-mix(in srgb,var(--accent) 12%,transparent);
  --accent-2:color-mix(in oklab,var(--accent) 70%,var(--deep));
  --accent-ink:color-mix(in oklab,var(--accent) 82%,var(--ink));
  --sec-bg:var(--bg);
  --pop1:var(--accent);--pop2:var(--accent-2);--pop3:var(--accent);
  --depth-a:8%;--depth-b:5%;--card-edge:34%;
  --card-1:color-mix(in srgb,var(--bg) 60%,#fff);--card-2:color-mix(in srgb,var(--surface) 45%,var(--bg));
  --card-shadow:0 18px 40px -26px color-mix(in srgb,var(--deep) 40%,transparent);
  --shadow:0 1px 2px color-mix(in srgb,var(--deep) 7%,transparent),0 14px 34px -16px color-mix(in srgb,var(--deep) 28%,transparent);
  --shadow-lg:0 2px 4px color-mix(in srgb,var(--deep) 6%,transparent),0 40px 80px -36px color-mix(in srgb,var(--deep) 45%,transparent);
  --ease:cubic-bezier(.2,.75,.2,1)}
img,svg{display:block;max-width:100%}
h1,h2,h3,p,ul,ol{margin:0}
h1,h2,h3{font-family:var(--display);font-weight:var(--weight);line-height:1.1;text-wrap:balance}
/* Headings break between words, never inside one ("buf-falo"); a word too long for the line still wraps (overflow-wrap). */
h1,h2,h3,.eyebrow,.btn{-webkit-hyphens:manual;hyphens:manual}
h1{font-size:clamp(2.25rem,1.4rem + 3.6vw,4.25rem);letter-spacing:var(--h-track)}
h2{font-size:clamp(2rem,1.25rem + 2.6vw,3.5rem);letter-spacing:var(--h-track);line-height:1.05}
h3{font-size:clamp(1.15rem,1.08rem + .35vw,1.4rem);line-height:1.25;letter-spacing:-.005em}
p{text-wrap:pretty}
:lang(gu) h1,:lang(hi) h1,:lang(gu) h2,:lang(hi) h2{letter-spacing:0;line-height:1.3}
a{color:inherit}
a:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:2px}
::selection{background:color-mix(in srgb,var(--accent) 22%,transparent)}
.wrap{width:var(--wrapw);margin-inline:auto}
.skip{position:absolute;left:-999px;top:0;background:var(--ink);color:var(--bg);padding:.75rem 1rem;z-index:60}
.skip:focus{left:0}

/* Header: sticky and translucent */
.top{position:sticky;top:0;z-index:40;background:color-mix(in srgb,var(--bg) 84%,transparent);-webkit-backdrop-filter:saturate(1.6) blur(14px);backdrop-filter:saturate(1.6) blur(14px);border-bottom:1px solid color-mix(in srgb,var(--line) 75%,transparent)}
.top .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem 1.5rem;min-height:4.25rem;padding-block:.65rem}
.brand{flex:0 1 auto;display:flex;align-items:center;gap:.7rem;min-width:0;margin-inline-end:auto;text-decoration:none;font-family:var(--display);font-weight:var(--weight);font-size:1.25rem;line-height:1.2;letter-spacing:-.01em}
.brand .name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;max-width:30ch}
.brand.long{font-size:1.05rem}
.mark{position:relative;flex:none;width:1.15rem;height:1.15rem;border-radius:var(--badge-radius);background:linear-gradient(135deg,var(--accent),var(--accent-2));box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 14%,transparent)}
.mark::after{content:'';position:absolute;inset:30%;border-radius:inherit;background:var(--bg);opacity:.9}
.top nav{order:3;flex:1 0 100%;min-width:0;margin-inline:-1.25rem;overflow-x:auto;scrollbar-width:none;-webkit-mask-image:linear-gradient(90deg,transparent,#000 1.25rem,#000 calc(100% - 1.25rem),transparent);mask-image:linear-gradient(90deg,transparent,#000 1.25rem,#000 calc(100% - 1.25rem),transparent)}
.top nav::-webkit-scrollbar{display:none}
.nav{display:flex;gap:.15rem;list-style:none;padding:0 1.25rem}
.nav li:first-child{margin-inline-start:auto}
.nav a{display:block;white-space:nowrap;max-width:20em;overflow:hidden;text-overflow:ellipsis;padding:.4rem .8rem;border-radius:999px;text-decoration:none;font-size:.97rem;font-weight:500;color:var(--muted)}
.nav a:hover{color:var(--ink);background:color-mix(in srgb,var(--ink) 6%,transparent)}
.nav a[aria-current=page]{color:var(--ink);background:color-mix(in srgb,var(--accent) 13%,transparent)}
.nav a:focus-visible{outline-offset:-3px;border-radius:999px}
.top .num{display:none}
.progress{display:none}

/* Buttons */
.btn{position:relative;display:inline-flex;align-items:center;gap:.65rem;overflow:hidden;isolation:isolate;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--on-accent);padding:.95rem 1.6rem;border-radius:var(--btn-radius);text-decoration:none;font-weight:600;line-height:1.3;box-shadow:0 12px 26px -14px var(--accent),inset 0 1px 0 rgb(255 255 255/.18)}
.btn svg{width:1.1em;height:1.1em;flex:none}
.btn::after{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(110deg,transparent 35%,rgb(255 255 255/.16) 50%,transparent 65%);transform:translateX(-120%)}
.btn-sm{flex:none;white-space:nowrap;padding:.55rem 1.05rem;font-size:.95rem;gap:.5rem;box-shadow:none}

/* Decorative backdrop: behind the text, never over it */
.fx{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.fx-grid{position:absolute;inset:-96px;-webkit-mask-image:radial-gradient(ellipse 60% 70% at 72% 32%,#000 0%,transparent 72%);mask-image:radial-gradient(ellipse 60% 70% at 72% 32%,#000 0%,transparent 72%)}
.fx-glow{position:absolute;width:min(80vw,920px);aspect-ratio:1;right:-22%;top:-38%;border-radius:50%;background:radial-gradient(closest-side,var(--glow),transparent)}
.fx-glow-2{width:min(60vw,640px);right:auto;left:-20%;top:auto;bottom:-45%;background:radial-gradient(closest-side,var(--glow-2),transparent)}
.fx-scan{position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,transparent,var(--line) 15%,var(--line) 85%,transparent);overflow:hidden}
.fx-scan::after{content:'';position:absolute;left:0;top:0;width:30%;height:100%;background:linear-gradient(90deg,transparent,var(--accent),transparent);transform:translateX(-100%)}

/* Line art of the trade */
.motif{position:absolute;inset:0;width:100%;height:100%;stroke:var(--pd);stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round;-webkit-mask-image:radial-gradient(ellipse 80% 90% at 62% 45%,#000 25%,transparent 80%);mask-image:radial-gradient(ellipse 80% 90% at 62% 45%,#000 25%,transparent 80%)}
.motif .ln{stroke:var(--pd)}
.motif .draw{stroke:color-mix(in srgb,var(--accent) 50%,var(--pd));stroke-width:1.5}
.motif .flow{stroke:var(--accent);stroke-width:2.5;stroke-dasharray:55 945;filter:drop-shadow(0 0 5px var(--accent))}
.motif .via{fill:var(--bg);stroke:color-mix(in srgb,var(--accent) 60%,var(--pd));stroke-width:1.5}
.motif .chip-art .body{fill:color-mix(in srgb,var(--surface) 75%,transparent)}
.motif .node{fill:var(--bg);stroke:color-mix(in srgb,var(--accent) 70%,var(--pd));stroke-width:1.5}
.motif .hub{fill:color-mix(in srgb,var(--accent) 22%,var(--bg))}
.motif .spin,.motif .spin-r{transform-box:fill-box;transform-origin:center}
/* Motifs never pass behind text: each layout's mask is fully transparent over its text area and
   shows the drawing only where there is no copy (beside it, below it, or in the outer margins). */
.hero-split .motif,.hero-collage .motif{-webkit-mask-image:linear-gradient(90deg,transparent 0 calc(50% + var(--wrapw) * .04),#000 calc(50% + var(--wrapw) * .04 + 6rem));mask-image:linear-gradient(90deg,transparent 0 calc(50% + var(--wrapw) * .04),#000 calc(50% + var(--wrapw) * .04 + 6rem))}
.hero-framed .motif{-webkit-mask-image:linear-gradient(90deg,#000 0 calc(50% - 35rem),transparent calc(50% - 31rem) calc(50% + 31rem),#000 calc(50% + 35rem));mask-image:linear-gradient(90deg,#000 0 calc(50% - 35rem),transparent calc(50% - 31rem) calc(50% + 31rem),#000 calc(50% + 35rem))}
/* The stacked hero sets its text across the whole column, so its drawing would always cross the words. */
.hero-stacked .motif{display:none}
.hero-full .motif{opacity:.55;-webkit-mask-image:linear-gradient(90deg,transparent 0 calc(50% - var(--wrapw) / 2 + 64rem),#000 calc(50% - var(--wrapw) / 2 + 72rem));mask-image:linear-gradient(90deg,transparent 0 calc(50% - var(--wrapw) / 2 + 64rem),#000 calc(50% - var(--wrapw) / 2 + 72rem))}
.page-head .motif{opacity:.8;-webkit-mask-image:linear-gradient(90deg,transparent 0 calc(50% + var(--wrapw) * .1),#000 calc(50% + var(--wrapw) * .1 + 8rem));mask-image:linear-gradient(90deg,transparent 0 calc(50% + var(--wrapw) * .1),#000 calc(50% + var(--wrapw) * .1 + 8rem))}
.contact .motif{opacity:.8;-webkit-mask-image:linear-gradient(90deg,#000 0 calc(50% - 38rem),transparent calc(50% - 32rem) calc(50% + 32rem),#000 calc(50% + 38rem));mask-image:linear-gradient(90deg,#000 0 calc(50% - 38rem),transparent calc(50% - 32rem) calc(50% + 32rem),#000 calc(50% + 38rem))}
@media (max-width:859px){
  /* On phones the copy spans the whole width: no drawing behind it */
  .hero .motif,.contact .motif,.page-head .motif{display:none}
}
.hero-full .motif .chip-art .body,.hero-full .motif .via,.hero-full .motif .node{fill:none}
.contact .motif .chip-art .body,.contact .motif .via,.contact .motif .node{fill:var(--deep)}

/* Other pictures of the site, tilted behind the hero picture */
.deck{z-index:-1;top:9%;bottom:9%;width:68%;overflow:hidden;border-radius:calc(var(--radius) + 10px);border:1px solid var(--line);box-shadow:var(--shadow-lg)}
.deck img{width:100%;height:100%;object-fit:cover;filter:saturate(.85) brightness(.8)}
.deck-1{right:-9%;rotate:6deg}
.deck-2{left:-9%;rotate:-5deg}

/* Hero */
.hero{position:relative;isolation:isolate;overflow:hidden}
.hero .copy{position:relative;display:grid;gap:1.5rem;justify-items:start;align-content:center}
.hero h1{font-size:clamp(2.5rem,1.25rem + 5vw,5.25rem);line-height:1.02;max-width:16ch}
.hero h1.long{font-size:clamp(1.8rem,1.3rem + 2.6vw,3.6rem);line-height:1.08;max-width:24ch}
.hero .sub{font-size:clamp(1.1rem,1rem + .45vw,1.32rem);line-height:1.6;color:var(--muted);max-width:36em}
.eyebrow{display:inline-flex;align-items:center;gap:.65rem;color:var(--muted);font-size:.8rem;font-weight:600;line-height:1.45;text-transform:uppercase;letter-spacing:.18em}
.eyebrow svg{flex:none;width:1.1rem;height:1.1rem;color:var(--accent-ink)}
.pulse{position:relative;flex:none;width:.5rem;height:.5rem;border-radius:50%;background:var(--accent)}
.pulse::after{content:'';position:absolute;inset:0;border-radius:50%;border:1px solid var(--accent);opacity:0}
.rule{display:block;width:3.5rem;height:3px;border-radius:3px;background:linear-gradient(90deg,var(--accent),var(--accent-2) 60%,transparent)}
/* One word of a headline in the accent gradient */
.hl{background:linear-gradient(100deg,var(--accent),var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.hero-full .hl,.contact .hl{background-image:linear-gradient(100deg,color-mix(in oklab,var(--accent) 62%,#fff),color-mix(in oklab,var(--accent) 38%,#fff))}

.halo{position:relative;border-radius:calc(var(--radius) + 10px);padding:clamp(6px,.8vw,10px);background:color-mix(in srgb,var(--surface) 55%,var(--bg));border:1px solid color-mix(in srgb,var(--line) 80%,transparent);box-shadow:var(--shadow-lg)}
.halo::before{content:'';position:absolute;inset:-1px;border-radius:inherit;padding:1px;background:conic-gradient(from var(--spin,200deg),transparent 0 62%,var(--accent) 80%,transparent 96%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);pointer-events:none}
.halo .pic{border-radius:calc(var(--radius) + 4px)}

.hero-split .wrap{display:grid;grid-template-columns:minmax(0,1fr);gap:2.75rem;padding-block:clamp(2.5rem,7vw,6rem) clamp(3.5rem,8vw,7rem)}
.hero-split .pic{aspect-ratio:4/3}
.hero-framed .wrap{display:grid;grid-template-columns:minmax(0,1fr);gap:clamp(2.5rem,5vw,4rem);padding-block:clamp(3rem,8vw,7rem) clamp(3.5rem,8vw,6.5rem)}
.hero-framed .copy{justify-items:center;text-align:center;margin-inline:auto;max-width:62rem}
.hero-framed h1{margin-inline:auto}
.hero-framed .sub{margin-inline:auto}
.hero-framed .pic{aspect-ratio:4/3}
.hero-framed .fx-grid{-webkit-mask-image:radial-gradient(ellipse 70% 55% at 50% 22%,#000 0%,transparent 75%);mask-image:radial-gradient(ellipse 70% 55% at 50% 22%,#000 0%,transparent 75%)}
.hero-framed .fx-glow{right:auto;left:50%;top:-50%;translate:-50% 0}

.hero-full{display:grid;grid-template-columns:minmax(0,1fr);align-items:end;min-height:min(88svh,820px);background:var(--deep);color:#fff;--pc:rgb(255 255 255/.08);--pd:rgb(255 255 255/.16);--line:rgb(255 255 255/.22)}
.hero-full .pic{position:absolute;inset:0;z-index:-3;border-radius:0;height:100%}
.hero-full::after{content:'';position:absolute;inset:0;z-index:-2;background:linear-gradient(to top,rgb(0 0 0/.86) 0%,rgb(0 0 0/.6) 42%,rgb(0 0 0/.18) 100%),linear-gradient(90deg,rgb(0 0 0/.45),transparent 70%)}
.hero-full .fx-grid{-webkit-mask-image:linear-gradient(to top,#000,transparent 70%);mask-image:linear-gradient(to top,#000,transparent 70%)}
.hero-full .fx-glow{right:auto;left:-25%;top:auto;bottom:-60%}
.hero-full .fx-glow-2{display:none}
.hero-full .copy{padding-block:8rem clamp(3rem,7vw,6rem);max-width:62rem}
.hero-full .sub{color:rgb(255 255 255/.9)}
.hero-full .eyebrow{color:rgb(255 255 255/.88)}
.hero-full .eyebrow svg{color:#fff}
.hero-full .pulse,.hero-full .pulse::after{background:#fff;border-color:#fff}
.hero-full .btn:focus-visible{outline-color:#fff}

/* Pictures */
.pic{position:relative;overflow:hidden;border-radius:var(--radius);background:var(--surface)}
.pic img{width:100%;height:100%;object-fit:cover}
/* A picture that is missing is drawn as art in the palette's colours (ART below) */

/* Sections */
.sec{position:relative;padding-block:clamp(4rem,9vw,7.5rem);background:var(--sec-bg)}
.sec+.sec:where(:not(.alt):not(.contact):not(.cta-band)){padding-top:0}
.cta-band+.sec{padding-top:clamp(4rem,9vw,7.5rem)}
.alt{--sec-bg:var(--surface);background:radial-gradient(70% 60% at 100% 0%,color-mix(in srgb,var(--pop1) 10%,transparent),transparent 70%),radial-gradient(50% 60% at 0% 100%,color-mix(in srgb,var(--pop2) 9%,transparent),transparent 70%),var(--surface)}
.alt+.sec:not(.alt):not(.contact){padding-top:clamp(4rem,9vw,7.5rem)}
.sec h2{max-width:20em}
main{counter-reset:sec}
.sec:not(.contact){counter-increment:sec}
.sec h2::before{content:counter(sec,decimal-leading-zero);content:counter(sec,decimal-leading-zero) / '';display:block;width:fit-content;padding-right:3.25rem;margin-bottom:1.1rem;font:600 .8rem/1 'Anek Latin Variable',system-ui,sans-serif;letter-spacing:.2em;color:var(--accent-ink);background:linear-gradient(90deg,var(--accent),transparent) right center/2.5rem 1px no-repeat;transform-origin:left}
/* Faint structural columns, as on a drawing board */
.sec::before,.fx::after{content:'';position:absolute;top:0;bottom:0;left:50%;width:var(--wrapw);translate:-50% 0;pointer-events:none;border-inline:1px solid var(--gl);background:linear-gradient(90deg,transparent calc(25% - 1px),var(--gl) 0 25%,transparent 0 calc(50% - 1px),var(--gl) 0 50%,transparent 0 calc(75% - 1px),var(--gl) 0 75%,transparent 0);display:none}
.sec>.wrap{position:relative}
.contact::before{content:none}
.lead{color:var(--muted);max-width:42em;margin-top:1.1rem;font-size:1.2rem}
.two{display:grid;gap:2rem}
.prose{display:grid;gap:1.1rem;max-width:40em;font-size:1.125rem}
.two .pic{aspect-ratio:4/3;box-shadow:var(--shadow-lg)}
.wide{aspect-ratio:21/9;margin-top:2.5rem;box-shadow:var(--shadow)}

.rows{counter-reset:r;list-style:none;padding:0;margin-top:2.75rem;border-top:1px solid var(--line)}
.rows li{counter-increment:r;position:relative;display:grid;grid-template-columns:2.75rem minmax(0,1fr);gap:.45rem 1rem;padding:1.6rem .25rem;border-bottom:1px solid var(--line)}
.rows li::before{content:counter(r,decimal-leading-zero);content:counter(r,decimal-leading-zero) / '';grid-row:span 2;font:600 .85rem/2.1 var(--display);color:var(--accent-ink);letter-spacing:.06em;font-variant-numeric:tabular-nums}
.rows li::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:2px;background:linear-gradient(90deg,var(--accent),transparent 70%);transform:scaleX(0);transform-origin:left}
.rows h3,.rows p{grid-column:2}
.rows p,.cards p,.steps p,.points p{color:var(--muted);max-width:42em}

.cards{counter-reset:c;list-style:none;padding:0;margin-top:2.75rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:1.25rem}
.cards li{counter-increment:c;position:relative;overflow:hidden;isolation:isolate;display:grid;gap:.65rem;align-content:start;padding:1.75rem 1.75rem 2rem;border-radius:calc(var(--radius) + 4px);background:var(--bg);border:1px solid color-mix(in srgb,var(--line) 80%,transparent);box-shadow:0 1px 2px color-mix(in srgb,var(--deep) 5%,transparent)}
.cards li::before{content:counter(c,decimal-leading-zero);content:counter(c,decimal-leading-zero) / '';display:grid;place-items:center;width:2.6rem;height:2.6rem;margin-bottom:.65rem;border-radius:var(--badge-radius);background:color-mix(in srgb,var(--accent) 11%,transparent);color:var(--accent-ink);font:600 .85rem/1 var(--display);font-variant-numeric:tabular-nums}
.cards li::after{content:'';position:absolute;inset:0 0 auto;height:3px;background:linear-gradient(90deg,var(--accent),var(--accent-2));transform:scaleX(0);transform-origin:left}

.steps{counter-reset:s;list-style:none;padding:0;margin-top:3rem;display:grid;gap:2.25rem}
.steps li{counter-increment:s;position:relative;display:grid;gap:.5rem;align-content:start;padding-left:4.25rem;min-height:3rem}
.steps li::before{content:counter(s);content:counter(s) / '';position:absolute;left:0;top:-.2rem;z-index:1;display:grid;place-items:center;width:3rem;height:3rem;border-radius:var(--badge-radius);background:var(--sec-bg);border:1px solid color-mix(in srgb,var(--accent) 45%,var(--line));color:var(--accent-ink);font:var(--weight) 1.15rem/1 var(--display);box-shadow:0 0 0 6px var(--sec-bg),0 0 24px -4px var(--glow)}
.steps li::after{content:'';position:absolute;left:1.5rem;top:3.1rem;bottom:-2.1rem;width:1px;background:linear-gradient(var(--accent),var(--line))}
.steps li:last-child::after{display:none}

.points{list-style:none;padding:0;display:grid;gap:.75rem}
.points li{position:relative;display:grid;gap:.35rem;padding:1.15rem 1.25rem 1.25rem 3.85rem;border-radius:calc(var(--radius) + 2px);border:1px solid transparent}
.points li::before{content:'';position:absolute;left:1.15rem;top:1.3rem;width:1.65rem;height:1.65rem;border-radius:var(--badge-radius);background:color-mix(in srgb,var(--accent) 13%,transparent)}
.points li::after{content:'';position:absolute;left:1.77rem;top:1.62rem;width:.42rem;height:.75rem;border:solid var(--accent-ink);border-width:0 2px 2px 0;transform:rotate(45deg)}

.labels{list-style:none;padding:0;margin-top:2.25rem;display:flex;flex-wrap:wrap;gap:.7rem}
.labels li{display:inline-flex;align-items:center;gap:.6rem;padding:.6rem 1.15rem;border:1px solid var(--line);border-radius:var(--btn-radius);background:color-mix(in srgb,var(--bg) 70%,transparent);font-size:1.05rem;line-height:1.3}
.labels li::before{content:'';flex:none;width:.45rem;height:.45rem;border-radius:50%;background:linear-gradient(135deg,var(--accent),var(--accent-2))}
.lbl-split{display:grid;gap:2rem}
.lbl-head{display:grid;gap:1.1rem;align-content:start}
.lbl-tiles{list-style:none;padding:0;margin:0;display:grid;gap:1rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,13.5rem),1fr))}
.lbl-tiles li{position:relative;display:grid;align-content:space-between;gap:1.6rem;min-height:9rem;padding:1.4rem 1.4rem 1.3rem;border:1px solid color-mix(in srgb,var(--accent) 20%,var(--line));border-radius:var(--radius,1rem);background:linear-gradient(160deg,color-mix(in srgb,var(--surface,var(--bg)) 92%,transparent),color-mix(in srgb,var(--accent) 8%,var(--sec-bg,var(--bg))));box-shadow:0 1px 2px color-mix(in srgb,var(--ink) 6%,transparent);overflow:hidden}
.lbl-tiles li::after{content:'';position:absolute;right:-2.5rem;top:-2.5rem;width:6rem;height:6rem;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 16%,transparent),transparent 70%);pointer-events:none}
.lbl-tiles .lbl-label{font-family:var(--display);font-weight:var(--weight);font-size:1.2rem;line-height:1.25;color:var(--ink)}
.few .lbl-tiles{grid-template-columns:repeat(auto-fill,minmax(min(100%,15rem),1fr))}
.few .lbl-tiles li{min-height:11rem}
@media (max-width:599px){.lbl-tiles li,.few .lbl-tiles li{min-height:0;grid-template-columns:auto 1fr;align-items:center;align-content:center;gap:1rem;padding:1rem 1.1rem}.lbl-tiles .lbl-label{font-size:1.08rem}}
@media (min-width:860px){.lbl-split{grid-template-columns:minmax(0,.9fr) minmax(0,1.5fr);gap:clamp(2.5rem,6vw,5rem);align-items:center}.lbl-split.few{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)}}

.gallery{margin-top:2.5rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:1rem}
.gallery .pic{aspect-ratio:4/3}
.gallery-1 .pic{aspect-ratio:16/9}
.note{color:var(--muted);font-size:.95rem;margin-top:1.1rem}

.page-head{position:relative;isolation:isolate;overflow:hidden;padding-block:clamp(3.5rem,8vw,6.5rem) clamp(2.5rem,5vw,4rem)}

.page-head+.sec{padding-top:clamp(1rem,3vw,2rem)}

/* Closing band and footer */
.contact{isolation:isolate;overflow:hidden;background:var(--deep);color:var(--on-deep);--gl:color-mix(in srgb,var(--on-deep) 7%,transparent);--pc:color-mix(in srgb,var(--on-deep) 8%,transparent);--pd:color-mix(in srgb,var(--on-deep) 16%,transparent);--glow:color-mix(in srgb,var(--accent) 42%,transparent);--glow-2:color-mix(in srgb,var(--accent) 22%,transparent);--line:color-mix(in srgb,var(--on-deep) 20%,transparent)}
.contact .wrap{display:grid;gap:1.4rem;justify-items:center;text-align:center}
.contact h2{font-size:clamp(2rem,1.3rem + 3vw,3.75rem);max-width:18em}
.contact h2::before{display:none}
.contact p{max-width:38em;font-size:1.2rem;color:color-mix(in srgb,var(--on-deep) 86%,var(--deep))}
.contact .btn{margin-top:.6rem;padding:1.05rem 1.9rem;font-size:1.08rem}
.contact .btn:focus-visible{outline-color:var(--on-deep)}
.contact .fx-grid{-webkit-mask-image:radial-gradient(ellipse 65% 80% at 50% 50%,#000,transparent 75%);mask-image:radial-gradient(ellipse 65% 80% at 50% 50%,#000,transparent 75%)}
.contact .fx-glow{right:auto;left:50%;top:-70%;translate:-50% 0}
.contact .fx-scan{top:0;bottom:auto}

.foot{position:relative;background:radial-gradient(50% 90% at 0% 0%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 70%),radial-gradient(40% 80% at 100% 100%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 70%),var(--deep);color:var(--on-deep);font-size:.97rem;--soft:color-mix(in srgb,var(--on-deep) 84%,var(--deep))}
.foot::before{content:'';position:absolute;inset:0 0 auto;height:1px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--accent) 70%,var(--on-deep)),transparent)}
.foot .wrap{display:grid;gap:2.75rem;padding-block:clamp(3rem,6vw,4.75rem) 1.75rem}
.foot-grid{display:grid;gap:2.5rem}
.foot-brand{display:grid;gap:1rem;align-content:start}
.foot .brand{margin:0;font-size:1.4rem}
.foot .brand .name{display:-webkit-box;-webkit-line-clamp:4;white-space:normal;max-width:26ch}
.foot .mark::after{background:var(--deep)}
.foot-sum{max-width:34em;color:var(--soft);line-height:1.65}
.foot-area{display:flex;gap:.6rem;align-items:flex-start;color:var(--soft)}
.foot-area svg{flex:none;width:1.15em;height:1.15em;margin-top:.22em;color:var(--on-deep)}
.foot .foot-h{margin-bottom:1rem;font:600 .78rem/1.3 'Anek Latin Variable',system-ui,sans-serif;text-transform:uppercase;letter-spacing:.16em;color:var(--soft)}
.foot-nav ul{list-style:none;padding:0;display:grid;gap:.65rem}
.foot-nav ul.cols{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:1.75rem}
.foot-nav a{display:inline-block;text-decoration:none;color:var(--soft)}
.foot-nav a:hover{color:var(--on-deep);text-decoration:underline;text-underline-offset:4px}
.foot-contact{display:grid;gap:1rem;justify-items:start;align-content:start}
.foot-call{display:inline-flex;align-items:center;gap:.6rem;color:var(--on-deep);text-decoration:none;font:var(--weight) 1.3rem/1.25 var(--display);letter-spacing:-.01em}
.foot-call svg{width:1em;height:1em}
.foot-call:hover{text-decoration:underline;text-underline-offset:5px}
.btn-foot{padding:.7rem 1.35rem}
.foot-cta{justify-self:start;gap:.55rem;margin-top:.25rem}
.foot-cta svg{width:1.05rem;height:1.05rem}
.foot a:focus-visible{outline-color:var(--on-deep)}
.foot-base{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 2rem;justify-content:space-between;padding-top:1.5rem;border-top:1px solid color-mix(in srgb,var(--on-deep) 16%,transparent);color:var(--soft);font-size:.9rem}
.foot-base a{color:inherit;text-underline-offset:4px}
.foot-base a:hover{color:var(--on-deep)}
.top-anchor{position:absolute;top:0;left:0;width:1px;height:1px}
/* Back to top: stays at the right edge of the window */
.to-top{position:fixed;right:1.5rem;bottom:1.5rem;z-index:44;display:grid;place-items:center;width:3rem;height:3rem;border-radius:999px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--on-accent);text-decoration:none;box-shadow:0 12px 26px -12px var(--accent),0 0 0 4px color-mix(in srgb,var(--bg) 60%,transparent)}
.to-top svg{width:1.25rem;height:1.25rem}
.to-top:focus-visible{outline:3px solid var(--ink);outline-offset:4px}
@media (max-width:859px){body:has(.fab) .to-top{bottom:5.25rem;right:1rem}}
@media print{.to-top{display:none}}

/* Call button that stays in reach on phones */
.fab{position:fixed;right:1rem;bottom:1rem;z-index:45;display:inline-flex;align-items:center;gap:.5rem;padding:.85rem 1.25rem;border-radius:999px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--on-accent);font-weight:700;line-height:1.2;text-decoration:none;box-shadow:0 14px 30px -10px var(--accent),0 0 0 4px color-mix(in srgb,var(--bg) 70%,transparent)}
.fab svg{width:1.15rem;height:1.15rem}
.fab:focus-visible{outline:3px solid var(--ink);outline-offset:4px}
body:has(.fab) .foot-base{padding-bottom:4.5rem}

/* Icon badges on items */
.ico{display:grid;place-items:center;flex:none;width:2.9rem;height:2.9rem;border-radius:var(--badge-radius);background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 17%,transparent),color-mix(in srgb,var(--accent) 6%,transparent));border:1px solid color-mix(in srgb,var(--accent) 22%,transparent);color:var(--accent-ink)}
.ico svg{width:1.45rem;height:1.45rem}
.cards li.has-ico::before,.rows li.has-ico::before{display:none}
.cards .ico{margin-bottom:.65rem}
.rows .ico{grid-row:span 2;width:2.5rem;height:2.5rem}
.rows .ico svg{width:1.25rem;height:1.25rem}

/* Text and picture side by side */
.media{display:grid;gap:2.5rem}
.media-side{display:grid;gap:1.1rem;align-content:start}
.media-side .lead{margin-top:0}
.media-pic{aspect-ratio:4/3;margin-top:.9rem;box-shadow:var(--shadow-lg)}
.media .rows,.media .cards{margin-top:0}
.media .cards{grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))}
/* Bento with a picture: heading and picture in a row above the full-width grid */
.media-top{display:grid;gap:1.75rem 3rem}
.media-copy{display:grid;gap:1.1rem;align-content:start}
.media-copy .lead{margin-top:0}
.media-top .media-pic{aspect-ratio:16/9;margin-top:0}
/* The big bento cell: a drawing of its icon fills the space above its text */
.b-art{display:none}

/* Design variants. A design sets classes on <body>: pr-* (process), fq-* (questions), and the
   list class of services (rows, cards, numbered, tiles); colours, fonts and shapes come from
   custom properties in the theme CSS. */
.numbered{counter-reset:n;list-style:none;padding:0;margin-top:2.75rem;display:grid;gap:1.25rem}
.numbered li{counter-increment:n;display:grid;grid-template-columns:auto minmax(0,1fr);gap:.35rem 1.25rem;padding:1.6rem 1.5rem;border-radius:calc(var(--radius) + 6px)}
.numbered li::before{content:counter(n,decimal-leading-zero);content:counter(n,decimal-leading-zero) / '';grid-row:span 3;font:var(--weight) clamp(2.2rem,1.6rem + 2vw,3.4rem)/.9 var(--display);letter-spacing:-.04em;background:linear-gradient(160deg,var(--accent),var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent}
.numbered li.has-ico::before{content:none}
.numbered .ico{grid-row:span 3}
.numbered p{color:var(--muted)}
.numbered h3,.numbered p{grid-column:2}
.tiles{list-style:none;padding:0;margin-top:2.75rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:calc(var(--radius) + 4px);overflow:hidden}
.tiles li{display:grid;gap:.55rem;align-content:start;padding:1.6rem;background:var(--sec-bg)}
.tiles .ico{margin-bottom:.5rem}
.tiles p{color:var(--muted);font-size:.98rem}
.pr-cards .steps li{padding:1.5rem 1.5rem 1.6rem;border:1px solid var(--line);border-radius:calc(var(--radius) + 4px);background:color-mix(in srgb,var(--bg) 60%,transparent)}
.pr-cards .steps li::before{position:static;margin-bottom:.75rem;box-shadow:none}
.pr-cards .steps li::after{display:none}
.pr-list .steps{grid-template-columns:minmax(0,1fr);max-width:48rem;gap:0}
.pr-list .steps li{padding:1.4rem 0 1.4rem 4.25rem;border-top:1px solid var(--line)}
.pr-list .steps li::before{top:1.2rem}
.pr-list .steps li::after{display:none}
.fq-lines .sec .faq{gap:0;border-top:1px solid var(--line)}
.fq-lines .sec .faq details{border:0;border-bottom:1px solid var(--line);border-radius:0;background:none;box-shadow:none}
.fq-lines .faq summary{padding-inline:0}
.fq-lines .faq details p{padding-inline:0}

/* Hero: stacked (headline across the page, a wide picture band below) */
.hero-stacked .wrap{display:grid;gap:1.5rem;padding-block:clamp(3rem,8vw,6.5rem) clamp(2rem,5vw,3.5rem)}
.hero-stacked h1{max-width:20ch;font-size:clamp(2.6rem,1.2rem + 5.4vw,6rem)}
.hero-stacked .band{position:relative}
.hero-stacked .band .pic{border-radius:0;aspect-ratio:16/9;max-height:72vh;width:100%}
/* Hero: collage (copy beside an offset group of pictures) */
.hero-collage .wrap{display:grid;grid-template-columns:minmax(0,1fr);gap:2.75rem;padding-block:clamp(2.5rem,7vw,6rem)}
.collage{position:relative;display:grid;grid-template-columns:1.25fr 1fr;grid-template-rows:1fr 1fr;gap:clamp(.6rem,1.2vw,1rem);min-height:clamp(18rem,40vw,34rem)}
.collage .pic{border-radius:calc(var(--radius) + 8px);box-shadow:var(--shadow-lg);height:100%}
.collage .c1{grid-row:span 2}
.collage .c2{translate:0 -6%}
.collage .c3{translate:0 6%}
.collage-2 .c2{grid-row:span 2;translate:0 8%}
.collage-1{grid-template-columns:1fr}
.collage .chip-icon{left:-1rem;top:auto;bottom:12%}

/* Grids sized to their item count (layout.ts): centred wrapping rows, never an empty cell */
.fit{--gap:1.25rem;--c:1}
.cards.fit,.tiles.fit,.catalog.fit,.bento.fit{display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap);background:none;border:0;overflow:visible}
.fit>li{flex:0 0 calc((100% - (var(--c) - 1) * var(--gap)) / var(--c));min-width:0}
.cols-1{--cols:1}.cols-2{--cols:2}.cols-3{--cols:3}.cols-4{--cols:4}
.bento{list-style:none;padding:0;margin-top:2.75rem}
.bento li{display:grid;gap:.55rem;align-content:start;padding:1.6rem;background:var(--sec-bg)}
.bento .ico{margin-bottom:.5rem}
.bento p{color:var(--muted);font-size:.98rem}
.tiles.fit>li,.bento.fit>li{border:1px solid var(--line);border-radius:calc(var(--radius) + 4px)}
.b-big h3{font-size:clamp(1.35rem,1.1rem + 1vw,1.9rem)}
.bento .b-art{flex:1 1 auto;min-height:8rem;margin-bottom:.6rem;border-radius:calc(var(--radius) + 2px)}
.b-big,.b-wide{background:radial-gradient(90% 120% at 0% 0%,color-mix(in srgb,var(--accent) 14%,transparent),transparent 60%),var(--sec-bg)}

/* Tools and technologies: a plain wrapped row of chips; it glides as a marquee only where motion is
   allowed and the row is longer than its column (the mq-<rem> class, layout.ts) */
.marquee{position:relative;margin-top:2rem;container-type:inline-size}
.mq-track{display:flex;gap:.7rem}
.marquee .labels{margin:0;flex-wrap:wrap}
.marquee .copy{display:none}
.labels.tech li{font-family:var(--display);font-weight:var(--weight);font-size:1.1rem;padding:.75rem 1.3rem;background:color-mix(in srgb,var(--surface) 70%,transparent)}

/* Call-to-action band */
.cta-band{isolation:isolate;overflow:hidden;background:radial-gradient(60% 140% at 100% 50%,color-mix(in srgb,var(--pop1) 30%,transparent),transparent 70%),radial-gradient(40% 120% at 0% 100%,color-mix(in srgb,var(--pop2) 22%,transparent),transparent 70%),linear-gradient(120deg,var(--deep),color-mix(in oklab,var(--deep) 62%,var(--accent)));box-shadow:inset 0 1px 0 color-mix(in srgb,var(--accent) 45%,transparent),inset 0 -1px 0 color-mix(in srgb,var(--accent) 30%,transparent);color:var(--on-deep);--pc:color-mix(in srgb,var(--on-deep) 8%,transparent);--pd:color-mix(in srgb,var(--on-deep) 16%,transparent);--line:color-mix(in srgb,var(--on-deep) 20%,transparent);--gl:color-mix(in srgb,var(--on-deep) 7%,transparent);padding-block:clamp(3rem,6vw,4.5rem)}
.cta-band::before{content:none}
.cta-band .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1.5rem 3rem}
.cta-band .cta-copy{display:grid;gap:.6rem;max-width:44rem}
.cta-band h2{font-size:clamp(1.6rem,1.2rem + 1.6vw,2.5rem)}
.cta-band h2::before{display:none}
.cta-band p{color:color-mix(in srgb,var(--on-deep) 86%,var(--deep));font-size:1.1rem}
.cta-band .btn:focus-visible{outline-color:var(--on-deep)}
.cta-band .motif{opacity:.6;-webkit-mask-image:linear-gradient(90deg,transparent 0 55%,#000 85%);mask-image:linear-gradient(90deg,transparent 0 55%,#000 85%)}

/* Depth on every page, light or dark: layered glows in the sections, lit cards with a gradient
   border, a soft light beam in the hero. The strengths come from custom properties; dark palettes set
   their own in the theme CSS. A dark page is never a flat black field. */
.sec:not(.contact):not(.cta-band){background:radial-gradient(55% 45% at 0% 0%,color-mix(in srgb,var(--accent) var(--depth-a),transparent),transparent 70%),radial-gradient(45% 40% at 100% 100%,color-mix(in srgb,var(--pop2) var(--depth-b),transparent),transparent 70%),var(--sec-bg)}
.sec.alt:not(.contact):not(.cta-band){background:radial-gradient(55% 50% at 100% 0%,color-mix(in srgb,var(--pop1) calc(var(--depth-a) + 4%),transparent),transparent 70%),radial-gradient(45% 50% at 0% 100%,color-mix(in srgb,var(--pop3) calc(var(--depth-b) + 4%),transparent),transparent 70%),var(--sec-bg)}
.sec :is(.cards,.tiles,.bento,.numbered,.rows) li,.sec .catalog>li:not(.has-pic),.sec .points li,.sec .faq details,.pr-cards .steps li{background:linear-gradient(160deg,var(--card-1),var(--card-2)) padding-box,linear-gradient(140deg,color-mix(in srgb,var(--accent) var(--card-edge),transparent),color-mix(in srgb,var(--line) 80%,transparent) 40%,color-mix(in srgb,var(--accent) calc(var(--card-edge) / 2),transparent)) border-box;border:1px solid transparent;box-shadow:var(--card-shadow),inset 0 1px 0 color-mix(in srgb,#fff 7%,transparent)}
.fx::before{content:'';position:absolute;inset:-20% -40%;background:linear-gradient(105deg,transparent 40%,color-mix(in srgb,var(--accent) 10%,transparent) 50%,transparent 60%);pointer-events:none}
.sec .labels li{background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 10%,var(--sec-bg)),color-mix(in srgb,var(--sec-bg) 80%,transparent));border-color:color-mix(in srgb,var(--accent) 22%,var(--line))}
/* A light wash behind the hero, so a light page opens with colour rather than a blank field */
.hero:not(.hero-full){background:radial-gradient(70% 70% at 88% 8%,color-mix(in srgb,var(--accent) 14%,transparent),transparent 70%),linear-gradient(180deg,var(--bg),color-mix(in srgb,var(--surface) 55%,var(--bg)))}
/* Pictures: larger radius, a thin ring, a soft tint and a darker foot */
.two .pic,.media-pic,.gallery .pic,.collage .pic{border-radius:calc(var(--radius) + 10px);box-shadow:0 0 0 1px color-mix(in srgb,var(--line) 70%,transparent),var(--shadow-lg)}
.two .pic:not(.pic-none)::after,.media-pic:not(.pic-none)::after,.gallery .pic::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,color-mix(in srgb,var(--deep) 32%,transparent),transparent 45%),linear-gradient(135deg,color-mix(in srgb,var(--accent) 12%,transparent),transparent 40%)}
/* Rows are stacked wide panels: number badge, large title, description beside it */
.sec .rows{border-top:0;display:grid;gap:.9rem}
.sec .rows li{padding:1.5rem 1.6rem;border-radius:calc(var(--radius) + 6px);align-items:center}
.sec .rows li::before{display:grid;place-items:center;width:2.6rem;height:2.6rem;border-radius:var(--badge-radius);background:color-mix(in srgb,var(--accent) 12%,transparent);line-height:1}
/* A row with an icon shows the icon in the number's place, never both */
.sec .rows li.has-ico::before{display:none}
.sec .rows h3{font-size:clamp(1.15rem,1.05rem + .5vw,1.45rem)}

/* Questions and answers */
.faq{display:grid;gap:.75rem}
.faq details{border:1px solid var(--line);border-radius:calc(var(--radius) + 4px);background:color-mix(in srgb,var(--bg) 70%,transparent)}
.alt .faq details{background:var(--bg)}
.faq details[open]{border-color:color-mix(in srgb,var(--accent) 38%,var(--line))}
.faq summary{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1.1rem 1.3rem;cursor:pointer;list-style:none;border-radius:inherit}
.faq summary::-webkit-details-marker{display:none}
.faq summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.faq summary h3{font-size:clamp(1.05rem,1rem + .25vw,1.2rem)}
.faq-mark{position:relative;flex:none;width:1.9rem;height:1.9rem;border-radius:var(--badge-radius);background:color-mix(in srgb,var(--accent) 13%,transparent)}
.faq-mark::before,.faq-mark::after{content:'';position:absolute;left:50%;top:50%;width:.75rem;height:2px;border-radius:2px;background:var(--accent-ink);translate:-50% -50%}
.faq-mark::after{rotate:90deg}
.faq details[open] .faq-mark::after{rotate:0deg}
.faq details p{padding:0 1.3rem 1.3rem;color:var(--muted);max-width:44em}

/* Catalog of categories */
.head-row{display:grid;gap:1rem}
.head-row .lead{margin-top:0}
.catalog{list-style:none;padding:0;margin-top:2.75rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:1.25rem}
.catalog>li{position:relative;display:flex;flex-direction:column;overflow:hidden;isolation:isolate;border-radius:calc(var(--radius) + 6px);background:var(--bg);border:1px solid color-mix(in srgb,var(--line) 85%,transparent);box-shadow:var(--shadow)}
.catalog>li::after{content:'';position:absolute;inset:auto 0 0;height:3px;background:linear-gradient(90deg,var(--accent),var(--accent-2));transform:scaleX(0);transform-origin:left}
.cat-pic{aspect-ratio:4/3;border-radius:0}
/* A catalog card with a picture: the picture fills it, the caption sits on a gradient */
.catalog>li.has-pic{min-height:clamp(20rem,30vw,25rem);justify-content:flex-end;background:var(--deep);color:#fff;border-color:transparent}
.catalog>li.has-pic .cat-pic{position:absolute;inset:0;z-index:-2;height:100%;aspect-ratio:auto}
.catalog>li.has-pic::before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(to top,rgb(0 0 0/.88) 0%,rgb(0 0 0/.5) 40%,rgb(0 0 0/0) 72%)}
.catalog>li.has-pic .cat-body p{color:rgb(255 255 255/.88)}
.cat-body{display:grid;gap:.5rem;padding:1.35rem 1.5rem 1.6rem}
.cat-body p{color:var(--muted)}
.cat-ico{flex:none;height:9rem}

/* Hero picture in layers: offset plate, dot field, orbit ring and two floating glass chips */
.stage{position:relative;isolation:isolate}
.deco{position:absolute;pointer-events:none}
.deco-plate{inset:clamp(12px,1.6vw,22px) calc(clamp(12px,1.6vw,22px) * -1) calc(clamp(12px,1.6vw,22px) * -1) clamp(12px,1.6vw,22px);z-index:-1;border-radius:calc(var(--radius) + 10px);background:linear-gradient(135deg,color-mix(in srgb,var(--pop2) 30%,transparent),color-mix(in srgb,var(--pop3) 12%,transparent))}
.deco-dots{left:-2rem;bottom:-2rem;z-index:-1;width:8rem;height:8rem;background:radial-gradient(circle,var(--accent) 1.4px,transparent 1.9px) 0 0/14px 14px;opacity:.4}
.deco-ring{right:-2.25rem;top:-2.25rem;z-index:-1;width:7.5rem;aspect-ratio:1;border-radius:50%;border:1.5px dashed color-mix(in srgb,var(--accent) 55%,transparent)}
.chip{z-index:2;display:flex;align-items:center;padding:.7rem;border-radius:calc(var(--radius) + 8px);background:color-mix(in srgb,var(--bg) 80%,transparent);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);border:1px solid color-mix(in srgb,var(--line) 75%,transparent);box-shadow:var(--shadow)}
.chip-icon{left:-1rem;top:14%;color:var(--accent-ink)}
.chip-icon svg{width:1.7rem;height:1.7rem}
.chip-lines{right:-.75rem;bottom:12%;display:grid;grid-template-columns:auto auto;align-items:center;gap:.35rem .65rem;padding:.8rem 1rem}
.chip-lines .pulse{grid-row:span 3}
.chip-lines i{display:block;height:.4rem;border-radius:99px;background:color-mix(in srgb,var(--ink) 14%,transparent);transform-origin:left}
.chip-lines i:nth-of-type(1){width:4.5rem;background:linear-gradient(90deg,var(--accent),var(--accent-2))}
.chip-lines i:nth-of-type(2){width:3.4rem}
.chip-lines i:nth-of-type(3){width:2.3rem}

@media (max-width:639px){
  .catalog>li:not(.has-pic) .cat-ico{height:7rem}
  .catalog>li:not(.has-pic) .cat-body{padding:1.1rem 1.2rem 1.3rem}
  .cards li.has-ico{grid-template-columns:auto minmax(0,1fr);column-gap:1rem;padding:1.25rem}
  .cards li.has-ico .ico{grid-row:span 2;margin:0}
}
@media (max-width:859px){
  /* The floating call button serves phones; the header keeps to one row. */
  body:has(.fab) .top .btn-sm{display:none}
}
@media (min-width:640px){
  .fit{--c:min(2,var(--cols))}
  .steps{grid-template-columns:repeat(2,minmax(0,1fr));gap:2.75rem 2.5rem}
  .steps li::after{display:none}
}
@media (min-width:860px){
  .top .wrap{flex-wrap:nowrap}
  .top nav{order:0;flex:1 1 auto;margin:0}
  .top .brand{flex:none}
  .brand .name{-webkit-line-clamp:1;display:block;white-space:nowrap;text-overflow:ellipsis;max-width:min(34ch,32vw)}
  .hero-split .wrap{grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);gap:clamp(3rem,5vw,5.5rem);align-items:center}
  .hero-split .pic{aspect-ratio:1/1}
  .hero-split h1{font-size:clamp(2.75rem,1rem + 4vw,4.75rem)}
  .hero-split h1.long{font-size:clamp(2rem,1rem + 2.2vw,3.25rem)}
  .hero-framed .pic{aspect-ratio:16/8}
  .hero-stacked .copy{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-items:end;column-gap:4rem}
  .hero-stacked .copy>.eyebrow,.hero-stacked .copy>.rule,.hero-stacked .copy>h1{grid-column:1/-1}
  .hero-stacked .copy>.btn{grid-column:2;justify-self:start}
  .hero-stacked .copy>.sub{grid-column:2}
  .hero-collage .wrap{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);align-items:center;gap:clamp(3rem,5vw,5rem)}
  .numbered{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pr-list .steps{grid-template-columns:repeat(2,minmax(0,1fr));max-width:none;column-gap:3rem}
  .two{grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:clamp(3rem,6vw,5.5rem);align-items:start}
  .two-pic{align-items:center}
  .two-pic.flip>.pic{order:2}
  .media{grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:clamp(3rem,5vw,5rem);align-items:start}
  /* Beside a picture the list has about half the page: one card a row until it has room for two, a
     single column of numbered items, and rows with the description under the title */
  .media .fit{--c:1}
  .media .numbered{grid-template-columns:minmax(0,1fr)}
  .media .rows li{grid-template-columns:2.75rem minmax(0,1fr);gap:.45rem 1rem}
  .media .rows li::before,.media .rows .ico{grid-row:span 2}
  .media .rows h3,.media .rows p{grid-column:2}
  .media-top{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);align-items:center;column-gap:clamp(3rem,5vw,5rem)}
  .media-top.flip .media-pic{order:-1}
  .media-side{position:sticky;top:6.5rem}
  .media.flip .media-side{order:2}
  .head-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:end;gap:3rem}
  .catalog-2{grid-template-columns:repeat(2,minmax(0,1fr))}
  .catalog-3{grid-template-columns:repeat(3,minmax(0,1fr))}
  .catalog-4{grid-template-columns:repeat(4,minmax(0,1fr))}
  .foot-grid{grid-template-columns:minmax(0,1.35fr) minmax(0,1.25fr) minmax(0,.9fr);gap:clamp(2.5rem,5vw,4.5rem)}
  .fab{display:none}
  body:has(.fab) .foot-base{padding-bottom:0}
  .chip-icon{left:-1.75rem}
  .chip-lines{right:-1.5rem}
  .sec-differentiators h2,.sec-faq .two>h2,.sec-about .two:not(.two-pic)>h2{position:sticky;top:7rem;align-self:start}
  .rows li{grid-template-columns:4rem minmax(0,1fr) minmax(0,1.5fr);gap:.5rem 2.5rem;padding-block:1.9rem}
  .rows li::before,.rows .ico{grid-row:auto}
  .rows h3,.rows p{grid-column:auto}
  .gallery{grid-template-columns:repeat(12,minmax(0,1fr))}
  .gallery .pic{grid-column:span 6}
  .gallery-1 .pic{grid-column:1/-1}
  .gallery-3 .pic,.gallery-6 .pic,.gallery-5 .pic:nth-child(n+3),.gallery-7 .pic:nth-child(-n+3){grid-column:span 4}
  .gallery-3 .pic:first-child,.gallery-6 .pic:first-child{grid-column:span 8;grid-row:span 2;aspect-ratio:auto}
  .gallery-7 .pic:nth-child(n+4),.gallery-8 .pic{grid-column:span 3}
}
@media (min-width:1200px){
  .top .num{display:inline}
  .sec::before,.fx::after{display:block}
}
@media (min-width:1100px){
  .fit{--c:var(--cols)}
  .media .fit{--c:min(2,var(--cols))}
  .media .fit.uneven{--c:1}
  .bento.fit{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-flow:dense}
  .bento.fit>li{flex:none}
  .bento .b-wide{grid-column:span 2}
  .bento .b-big{grid-column:span 2;grid-row:span 2;display:flex;flex-direction:column}
  .bento .b-big .b-art{display:grid}
  .bento .b-big>.ico{display:none}
  /* Steps in rows of at most four, as many as layout.ts gives them; no joining line off a row's end */
  .steps{grid-template-columns:repeat(var(--cols,4),minmax(0,1fr))}
  .steps.cols-2 li:nth-child(2n)::after,.steps.cols-3 li:nth-child(3n)::after,.steps.cols-4 li:nth-child(4n)::after{display:none}
  .steps li{padding:4.5rem 0 0}
  .steps li::before{top:0}
  .steps li::after{display:block;left:4rem;right:-1.75rem;top:1.5rem;bottom:auto;width:auto;height:1px;background:linear-gradient(90deg,var(--accent),var(--line))}
  .steps li:last-child::after{display:none}
}
@media (min-width:1440px){
  html{--wrapw:min(100% - 5rem,1280px)}
}
@media (forced-colors:active){
  .hl{color:CanvasText;background:none}
  .fx{display:none}
}
@media print{
  .top{position:static}
  .fx,.progress,.fab,.deco{display:none}
}
`;

/*
 * Layouts a design chooses per website (designs.ts), so that two sites with the same sections look
 * different: process as zig-zag or a band of steps, services as showcase cards, the about section as
 * a pull quote or a panel, the "why us" points as a grid. Also the contact card of call-to-action
 * bands and the footer's right column. Static; motion is added at the end, only without a request
 * for reduced motion.
 */
const VARIANTS = `
/* Process: a band of steps in one row, joined by chevrons */
.pr-band .steps{display:flex;flex-wrap:wrap;gap:1.25rem 2.5rem;margin-top:2.5rem;padding:clamp(1.25rem,3vw,2.25rem);border-radius:calc(var(--radius) + 8px);background:linear-gradient(120deg,color-mix(in srgb,var(--accent) 10%,var(--surface)),color-mix(in srgb,var(--accent) 3%,var(--bg)));border:1px solid color-mix(in srgb,var(--accent) 22%,var(--line))}
.pr-band .steps li{flex:1 1 13rem;min-width:0;min-height:0;padding:0;display:grid;gap:.45rem;align-content:start}
.pr-band .steps li::before{position:static;width:2.5rem;height:2.5rem;margin-bottom:.35rem;box-shadow:none;background:var(--bg)}
.pr-band .steps li::after{content:'';display:block;position:absolute;left:auto;right:-1.6rem;top:.9rem;bottom:auto;width:.6rem;height:.6rem;border:solid var(--accent-ink);border-width:2px 2px 0 0;background:none;transform:rotate(45deg)}
.pr-band .steps li:last-child::after{display:none}

/* Services: large cards, each with an illustrated header */
.showcase{list-style:none;padding:0;margin-top:2.75rem}
.showcase li{display:flex;flex-direction:column;overflow:hidden;border-radius:calc(var(--radius) + 8px);border:1px solid color-mix(in srgb,var(--line) 85%,transparent);background:linear-gradient(160deg,var(--card-1),var(--card-2));box-shadow:var(--card-shadow)}
.sc-art{flex:none;height:8.5rem}
.sc-body{display:grid;gap:.5rem;padding:1.4rem 1.5rem 1.6rem}
.sc-body p{color:var(--muted)}
.media .showcase{margin-top:0}

/* About: a pull quote */
.pull{margin:0;padding-left:1.35rem;border-left:3px solid var(--accent);font:var(--weight) clamp(1.3rem,1.05rem + 1vw,1.85rem)/1.38 var(--display);letter-spacing:-.01em;color:var(--ink);max-width:32em}
.story-quote:not(.two){display:grid;gap:1.75rem}
.story-quote .prose{align-content:start}
/* About: a highlighted panel */
.story-panel{position:relative;display:grid;gap:2rem;padding:clamp(1.5rem,4vw,3.25rem);border-radius:calc(var(--radius) + 12px);border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line));background:radial-gradient(80% 120% at 0% 0%,color-mix(in srgb,var(--accent) 12%,transparent),transparent 60%),color-mix(in srgb,var(--surface) 72%,var(--bg));box-shadow:var(--shadow-lg)}
.story-panel .prose{max-width:none}
.story-panel .pic{aspect-ratio:4/3;box-shadow:var(--shadow)}

/* Why us: a grid of numbered cards */
.points-grid{counter-reset:pg;list-style:none;padding:0;margin-top:2.5rem}
.points-grid li{counter-increment:pg;position:relative;display:grid;gap:.5rem;align-content:start;padding:1.5rem 1.6rem 1.7rem;border-radius:calc(var(--radius) + 6px);border:1px solid color-mix(in srgb,var(--accent) 20%,var(--line));background:linear-gradient(160deg,var(--card-1),var(--card-2));box-shadow:var(--card-shadow)}
.points-grid li::before{content:counter(pg,decimal-leading-zero);content:counter(pg,decimal-leading-zero) / '';font:var(--weight) clamp(1.9rem,1.5rem + 1.4vw,2.6rem)/1 var(--display);letter-spacing:-.04em;background:linear-gradient(160deg,var(--accent),var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:.35rem}
.points-grid p{color:var(--muted)}
.showcase.fit,.points-grid.fit{display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap)}

/* Call-to-action band: a contact card beside the copy, so the band is never half empty */
.cta-card{flex:0 1 25rem;min-width:0;display:grid;gap:.85rem;justify-items:start;padding:1.4rem 1.5rem 1.5rem;border-radius:calc(var(--radius) + 8px);background:color-mix(in srgb,var(--on-deep) 9%,var(--deep));border:1px solid color-mix(in srgb,var(--on-deep) 20%,transparent);box-shadow:0 24px 50px -30px rgb(0 0 0/.6)}
.cta-band .cta-card p{font-size:1rem}
.cta-band .cta-name{display:flex;align-items:center;gap:.65rem;font:var(--weight) 1.2rem/1.25 var(--display);color:var(--on-deep)}
.cta-card .mark::after{background:var(--deep)}
.cta-area{display:flex;gap:.55rem;align-items:flex-start}
.cta-area svg{flex:none;width:1.1em;height:1.1em;margin-top:.22em;color:var(--on-deep)}
.cta-offers{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:.45rem;max-width:100%}
.cta-offers li{max-width:100%;padding:.35rem .8rem;border-radius:999px;border:1px solid color-mix(in srgb,var(--on-deep) 24%,transparent);color:var(--on-deep);font-size:.92rem;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cta-card .btn{margin-top:.2rem}
.cta-alt .wrap{flex-direction:row-reverse}

/* Footer: the right column */
.foot-h-next{margin-top:.5rem}
.foot-offers{list-style:none;padding:0;display:grid;gap:.55rem}
.foot-offers a,.foot-offers li{color:var(--soft);text-decoration:none}
.foot-offers a:hover{color:var(--on-deep);text-decoration:underline;text-underline-offset:4px}
.foot-contact .foot-area{margin:0}

@media (max-width:639px){
  .pr-band .steps{flex-direction:column;gap:2rem}
  .pr-band .steps li{flex-basis:auto}
  .pr-band .steps li::after{right:auto;left:1rem;top:auto;bottom:-1.25rem;transform:rotate(135deg)}
}
@media (max-width:859px){
  /* On phones the copy spans the band: no drawing behind it */
  .cta-band .motif{display:none}
  .cta-card{flex-basis:100%}
  .cta-alt .wrap{flex-direction:row}
}
@media (min-width:860px){
  .pr-zigzag .steps{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:1.25rem;max-width:64rem;margin-inline:auto}
  .pr-zigzag .steps::before{content:'';position:absolute;left:50%;top:.5rem;bottom:.5rem;width:1px;background:linear-gradient(var(--accent),var(--line))}
  .pr-zigzag .steps li{width:calc(50% - 2.5rem);min-height:0;padding:1.35rem 1.5rem 1.5rem 4.6rem;border:1px solid color-mix(in srgb,var(--accent) 20%,var(--line));border-radius:calc(var(--radius) + 4px);background:linear-gradient(160deg,var(--card-1),var(--card-2));box-shadow:var(--card-shadow)}
  .pr-zigzag .steps li:nth-child(even){justify-self:end}
  .pr-zigzag .steps li::before{left:1.1rem;top:1.15rem;width:2.6rem;height:2.6rem;box-shadow:none}
  .pr-zigzag .steps li::after,.pr-zigzag .steps li:last-child::after{display:block;content:'';position:absolute;top:1.95rem;bottom:auto;left:auto;right:-2.9rem;width:.8rem;height:.8rem;border-radius:50%;background:var(--accent);box-shadow:0 0 0 4px var(--sec-bg)}
  .pr-zigzag .steps li:nth-child(even)::after{right:auto;left:-2.9rem}
  .story-quote:not(.two){grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);column-gap:clamp(3rem,6vw,5rem);align-items:start}
  .story-quote:not(.two)>h2{grid-column:1/-1}
  .story-quote.solo>.pull{grid-column:1/-1}
  .story-panel{grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);align-items:start;column-gap:clamp(2.5rem,5vw,4.5rem)}
  .story-panel.has-pic{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);align-items:center}
  .foot-grid.c2{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)}
  .foot-grid.c1{grid-template-columns:minmax(0,1fr)}
}
@media (min-width:1100px){
  .pr-band .steps li{padding:0}
  .pr-band .steps li::before{top:auto}
}
@media (prefers-reduced-motion:no-preference){
  .showcase li{transition:transform .35s var(--ease),box-shadow .35s var(--ease)}
  .showcase li:hover{transform:translateY(-5px);box-shadow:var(--shadow-lg)}
  .points-grid li{transition:border-color .3s,transform .35s var(--ease)}
  .points-grid li:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}
}
@media (hover:none){
  .showcase li:hover,.points-grid li:hover{transform:none}
}
`;

/*
 * Product listings: category chips that filter the cards (radio buttons and CSS, no script), facts
 * about a product as small tags, and ways to ask about it. A featured row links to the full list.
 */
const FILTERS = Array.from({ length: 8 }, (_, n) => n + 1);
const PRODUCTS = `
.btn-line{background:transparent;color:inherit;box-shadow:inset 0 0 0 1.5px color-mix(in srgb,currentColor 55%,transparent)}
.btn-line::after{display:none}
.acts{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem}
.hero-framed .acts{justify-content:center}
.cat-filter{position:relative}
.cat-filter>input{position:absolute;top:0;left:0;width:1px;height:1px;margin:0;opacity:0;pointer-events:none}
.chips{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-top:2rem}
.chips-h{margin-right:.35rem;font-size:.9rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.chips label{cursor:pointer;padding:.5rem 1.05rem;border-radius:999px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-weight:600;font-size:.95rem;line-height:1.2}
.chips label:hover{border-color:color-mix(in srgb,var(--accent) 55%,var(--line))}
.cat-filter .catalog{margin-top:1.5rem}
.f0:checked~.chips .l0,${FILTERS.map((n) => `.f${n}:checked~.chips .l${n}`).join(',')}{background:var(--accent-ink);border-color:var(--accent-ink);color:var(--bg)}
.f0:focus-visible~.chips .l0,${FILTERS.map((n) => `.f${n}:focus-visible~.chips .l${n}`).join(',')}{outline:2px solid var(--accent);outline-offset:3px}
${FILTERS.map((n) => `.f${n}:checked~.catalog>li:not(.k${n})`).join(',')}{display:none}
.cat-tag{font-size:.78rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--accent-ink)}
.attrs{display:flex;flex-wrap:wrap;gap:.4rem;list-style:none;padding:0;margin:.15rem 0 0}
.attrs li{padding:.25rem .65rem;border-radius:999px;background:color-mix(in srgb,var(--accent) 10%,transparent);border:1px solid color-mix(in srgb,var(--accent) 22%,transparent);font-size:.85rem;font-weight:600;color:var(--ink)}
.cat-act{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:auto;padding-top:.6rem}
.act{display:inline-flex;align-items:center;gap:.45rem;padding:.55rem .9rem;border-radius:var(--btn-radius);border:1px solid color-mix(in srgb,var(--accent) 45%,var(--line));color:var(--accent-ink);font-weight:600;font-size:.92rem;line-height:1.2;text-decoration:none}
.act svg{width:1.05em;height:1.05em;flex:none}
.act:hover{background:color-mix(in srgb,var(--accent) 10%,transparent)}
.act:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.catalog.prod>li{min-height:0}
.catalog.prod>li:not(.has-pic) .cat-ico{height:7.5rem}
.catalog.prod>li .cat-body{flex:1;align-content:start}
.catalog.prod>li.has-pic{justify-content:flex-start;background:var(--bg);color:var(--ink);border-color:color-mix(in srgb,var(--line) 85%,transparent)}
.catalog.prod>li.has-pic::before{display:none}
.catalog.prod>li.has-pic .cat-pic{position:relative;inset:auto;z-index:auto;height:auto;aspect-ratio:4/3}
.catalog.prod>li.has-pic .cat-body p{color:var(--muted)}
.catalog.prod>li.has-pic .cat-body .cat-tag{color:var(--accent-ink)}
.more{margin-top:2.25rem;text-align:center}
/* A card whose picture is missing among picture cards keeps the picture's place, drawn as art */
.catalog>li.has-pic .cat-ico.cat-pic{place-items:start center;padding-top:16%}
.catalog.prod>li.has-pic .cat-ico.cat-pic{place-items:center;padding-top:0}
.cat-note{margin-top:1.5rem;text-align:center;color:var(--muted);font-size:.95rem}
.featured .cat-body>p:not(.cat-tag){display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
@media (max-width:859px){
  .catalog.prod>li:not(.has-pic){flex-direction:column}
  .catalog.prod>li:not(.has-pic) .cat-ico{width:auto;height:7rem;min-height:0}
  .chips{gap:.4rem}
  .chips label{padding:.45rem .85rem;font-size:.9rem}
}
/* On a phone a product card leads with its name: a low band of art above it */
@media (max-width:639px){
  .catalog.prod>li:not(.has-pic) .cat-ico{height:5.25rem}
  .catalog.prod>li:not(.has-pic) .cat-body{padding:.95rem 1.2rem 1.2rem}
  .catalog.prod{gap:.9rem}
}
@media (prefers-reduced-motion:no-preference){
  .chips label,.act{transition:background-color .25s,border-color .25s,color .25s}
}
`;

const MOTION = `
@property --spin{syntax:'<angle>';inherits:false;initial-value:200deg}
@media (prefers-reduced-motion:no-preference){
  .to-top{transition:box-shadow .2s}
  .to-top:hover{box-shadow:0 16px 34px -10px var(--accent),0 0 0 6px color-mix(in srgb,var(--bg) 60%,transparent)}
  @supports (animation-timeline:scroll()){
    .to-top{animation:kx-totop linear both;animation-timeline:scroll(root);animation-range:200px 500px}
    @keyframes kx-totop{from{opacity:0;transform:translateY(12px);visibility:hidden}to{opacity:1;transform:none;visibility:visible}}
  }
  html{scroll-behavior:smooth}
  @keyframes kx-up{from{opacity:.25;transform:translateY(22px)}}
  @keyframes kx-fade{from{opacity:0}}
  @keyframes kx-unveil{from{clip-path:inset(0 0 45% 0);transform:translateY(24px)}}
  @keyframes kx-zoom{from{opacity:.4;transform:scale(1.08)}}
  @keyframes kx-burns{to{transform:scale(1.09) translate(-1.5%,-1%)}}
  @keyframes kx-drift{to{transform:translate3d(48px,-48px,0)}}
  @keyframes kx-float{to{transform:translate3d(-6%,8%,0) scale(1.08)}}
  @keyframes kx-scan{to{transform:translateX(340%)}}
  @keyframes kx-pulse{0%{transform:scale(1);opacity:.8}100%{transform:scale(3.2);opacity:0}}
  @keyframes kx-spin{to{--spin:560deg}}
  @keyframes kx-grow{from{transform:scaleX(0)}}

  .hero .copy>*{animation:kx-up .9s var(--ease) both}
  .hero .copy>:nth-child(2){animation-delay:.08s}
  .hero .copy>:nth-child(3){animation-delay:.18s}
  .hero .copy>:nth-child(4){animation-delay:.28s}
  .hero .rule{animation:kx-grow 1.1s var(--ease) .1s both;transform-origin:left}
  .hero-framed .rule{transform-origin:center}
  .halo{animation:kx-up 1.1s var(--ease) .15s both}
  @keyframes kx-pop{from{opacity:0;transform:scale(.85) translateY(12px)}}
  @keyframes kx-bob{to{transform:translateY(-10px)}}
  @keyframes kx-type{from{transform:scaleX(.3)}}
  @keyframes kx-ring{from{opacity:.75;transform:scale(1)}to{opacity:0;transform:scale(1.4)}}
  @keyframes kx-orbit{to{transform:rotate(1turn)}}
  .deco-plate{animation:kx-fade 1.4s var(--ease) .5s both}
  @keyframes kx-draw{from{stroke-dashoffset:1000}}
  @keyframes kx-flow{from{stroke-dashoffset:1000}to{stroke-dashoffset:0}}
  @keyframes kx-fan{from{opacity:0;rotate:0deg;scale:.94}}
  .motif .draw{stroke-dasharray:1000;animation:kx-draw 2.8s cubic-bezier(.6,0,.3,1) .3s both}
  .motif .flow{animation:kx-flow 5.5s linear infinite}
  .motif .flow:nth-of-type(3n+1){animation-duration:7s;animation-delay:-2s}
  .motif .flow:nth-of-type(3n+2){animation-duration:4.5s;animation-delay:-3.5s}
  .motif .flow:nth-of-type(4n){animation-delay:-1s}
  .motif .spin{animation:kx-orbit 26s linear infinite}
  .motif .spin-r{animation:kx-orbit 18s linear infinite reverse}
  .motif .slow{animation-duration:90s}
  .deck{animation:kx-fan 1.4s var(--ease) .6s both}
  .collage .pic{animation:kx-unveil 1.3s cubic-bezier(.7,0,.2,1) both}
  .collage .c2{animation-delay:.2s}
  .collage .c3{animation-delay:.35s}
  .collage .pic img,.hero-stacked .band img{animation:kx-burns 26s ease-in-out 1.2s infinite alternate}
  .hero-stacked .band .pic{animation:kx-zoom 1.4s var(--ease) .3s both}
  .tiles li{transition:background-color .3s}
  .tiles li:hover,.bento li:hover{background:color-mix(in srgb,var(--accent) 6%,var(--sec-bg))}
  .bento li{transition:background-color .3s,transform .35s var(--ease)}
  .bento li:hover{transform:translateY(-4px)}
  .deco-dots{animation:kx-fade 1.6s var(--ease) .7s both}
  .deco-ring{animation:kx-orbit 40s linear infinite}
  .chip{animation:kx-pop .8s var(--ease) 1s both,kx-bob 5.5s ease-in-out 1.8s infinite alternate}
  .chip-lines{animation-delay:1.25s,2.4s}
  .chip-lines i{animation:kx-type 2.2s var(--ease) infinite alternate}
  .chip-lines i:nth-of-type(2){animation-delay:.35s}
  .chip-lines i:nth-of-type(3){animation-delay:.7s}
  .fab::before{content:'';position:absolute;inset:0;border-radius:inherit;border:2px solid var(--accent);animation:kx-ring 2.8s ease-out infinite}
  .catalog>li{transition:transform .4s var(--ease),box-shadow .4s var(--ease),border-color .4s}
  .catalog>li:hover{transform:translateY(-6px);box-shadow:var(--shadow-lg);border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}
  .catalog>li::after{transition:transform .6s var(--ease)}
  .catalog>li:hover::after{transform:scaleX(1)}
  .cat-pic img,.media-pic img{transition:transform 1.2s var(--ease)}
  .catalog>li:hover .cat-pic img,.media-pic:hover img{transform:scale(1.06)}
  .art-badge{transition:transform .5s var(--ease)}
  .catalog>li:hover .art-badge,.showcase li:hover .art-badge,.bento li:hover .art-badge{transform:rotate(-6deg) scale(1.06)}
  .art-shapes{transition:transform 1.2s var(--ease)}
  .catalog>li:hover .a-blob,.showcase li:hover .a-blob{translate:-14px 10px}
  .a-blob{transition:translate 1.2s var(--ease)}
  .art-hero .a-bubble{animation:kx-rise-b 9s ease-in-out infinite alternate}
  .art-hero .a-bubble:nth-of-type(odd){animation-duration:12s;animation-delay:-4s}
  @keyframes kx-rise-b{to{translate:0 -14px}}
  .art-chip{animation:kx-bob 5.5s ease-in-out 1.2s infinite alternate}
  .art-chip-2{animation-delay:-2s}
  .ico{transition:transform .4s var(--ease)}
  .cards li:hover .ico,.rows li:hover .ico{transform:rotate(-6deg) scale(1.06)}
  .foot-nav a{transition:transform .25s var(--ease),color .25s}
  .faq-mark::after{transition:rotate .3s var(--ease)}
  @keyframes kx-marquee{to{transform:translateX(calc(-100% - .7rem))}}
  @keyframes kx-beam{from{transform:translateX(-30%)}to{transform:translateX(30%)}}
${MARQUEE_STEPS.map(
  (w) =>
    `  @container (max-width:${w}rem){.mq-${w} .mq-track{overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent);mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}.mq-${w} .labels{flex-wrap:nowrap;flex:none;animation:kx-marquee 38s linear infinite}.mq-${w} .copy{display:flex}.mq-${w} .mq-track:hover .labels{animation-play-state:paused}}`,
).join('\n')}
  .fx::before{animation:kx-beam 12s ease-in-out infinite alternate}
  .rows li{transition:background-color .3s}
  .rows li:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
  .faq details{transition:border-color .3s}
  .foot-nav a:hover{transform:translateX(3px)}
  .halo .pic{animation:kx-unveil 1.3s cubic-bezier(.7,0,.2,1) .25s both}
  .halo::before{animation:kx-spin 9s linear infinite}
  .hero .pic img{animation:kx-burns 26s ease-in-out 1.2s infinite alternate;will-change:transform}
  .hero-full .pic{animation:kx-zoom 1.8s var(--ease) both}
  .page-head h1{animation:kx-up .9s var(--ease) both}

  .fx-grid{animation:kx-drift 28s linear infinite alternate}
  .fx-glow{animation:kx-float 16s ease-in-out infinite alternate}
  .fx-glow-2{animation-duration:21s;animation-direction:alternate-reverse}
  .fx-scan::after{animation:kx-scan 7s cubic-bezier(.6,0,.4,1) 1.5s infinite}
  .pulse::after{animation:kx-pulse 2.4s ease-out infinite}

  .btn{transition:transform .3s var(--ease),box-shadow .3s var(--ease)}
  .btn:hover{transform:translateY(-2px);box-shadow:0 18px 34px -14px var(--accent),inset 0 1px 0 rgb(255 255 255/.18)}
  .btn:hover::after{transform:translateX(120%);transition:transform .9s var(--ease)}
  .btn:active{transform:translateY(0)}
  .nav a{transition:background-color .2s,color .2s}
  .cards li{transition:transform .35s var(--ease),box-shadow .35s var(--ease),border-color .35s}
  .cards li:hover{transform:translateY(-5px);box-shadow:var(--shadow);border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}
  .cards li::after,.rows li::after{transition:transform .6s var(--ease)}
  .cards li:hover::after,.rows li:hover::after{transform:scaleX(1)}
  .rows h3{transition:transform .35s var(--ease)}
  .rows li:hover h3{transform:translateX(6px)}
  .points li{transition:background-color .3s,border-color .3s}
  .points li:hover{background:color-mix(in srgb,var(--accent) 5%,var(--sec-bg));border-color:color-mix(in srgb,var(--accent) 18%,var(--line))}
  .labels li{transition:transform .3s var(--ease),border-color .3s,box-shadow .3s}
  .labels li:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent) 45%,var(--line));box-shadow:var(--shadow)}
  .lbl-tiles li{transition:transform .3s var(--ease),border-color .3s,box-shadow .3s}
  .lbl-tiles li:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--accent) 45%,var(--line));box-shadow:var(--shadow)}
  .gallery .pic img,.two .pic img{transition:transform 1.2s var(--ease)}
  .gallery .pic:hover img,.two .pic:hover img{transform:scale(1.045)}
}
@media (hover:none){
  .cards li:hover,.labels li:hover,.lbl-tiles li:hover,.btn:hover,.catalog>li:hover{transform:none}
}
`;

/* Scroll-driven reveals: each element rises as it enters the viewport. They finish once the element
   has fully entered, so even the last element on a page always ends visible. */
const SCROLL = `
@supports (animation-timeline:view()){
  @media (prefers-reduced-motion:no-preference){
    @keyframes kx-rise{from{opacity:.2;transform:translateY(32px)}}
    @keyframes kx-reveal{from{clip-path:inset(12% 6% 12% 6% round var(--radius));opacity:.2}}
    @keyframes kx-settle{from{transform:scale(1.12)}}
    @keyframes kx-shadow{to{box-shadow:0 12px 30px -22px color-mix(in srgb,var(--deep) 55%,transparent)}}
    .sec h2,.lead,.prose>p,.sec li,.note,.contact p,.contact .btn{animation:kx-rise 1ms var(--ease) both;animation-timeline:view();animation-range:entry 5% entry 90%}
    .sec h2::before{animation:kx-grow 1ms var(--ease) both;animation-timeline:view();animation-range:entry 40% cover 35%}
    .cards li:nth-child(3n+2),.steps li:nth-child(even),.labels li:nth-child(3n+2){animation-range:entry 15% entry 100%}
    .cards li:nth-child(3n),.labels li:nth-child(3n){animation-range:entry 25% entry 100%}
    .wide,.two .pic,.gallery .pic,.media-pic{animation:kx-reveal 1ms var(--ease) both;animation-timeline:view();animation-range:entry 0% entry 80%}
    .wide img,.two .pic img,.media-pic img{animation:kx-settle 1ms linear both;animation-timeline:view();animation-range:cover 0% cover 100%}
    .top{animation:kx-shadow 1ms linear both;animation-timeline:scroll(root);animation-range:0 120px}
  }
}
@supports (animation-timeline:scroll()){
  @media (prefers-reduced-motion:no-preference){
    @keyframes kx-progress{from{transform:scaleX(0)}to{transform:scaleX(1)}}
    .progress{display:block;position:absolute;left:0;right:0;bottom:-1px;height:2px;background:linear-gradient(90deg,var(--accent),var(--accent-2));transform-origin:left;animation:kx-progress 1ms linear both;animation-timeline:scroll(root)}
  }
}
`;

/*
 * Art drawn where a photo is missing (sections.tsx, Art): the palette's three decoration colours
 * (--pop1..3, templates.ts) in a gradient with soft shapes, bubbles and a wave, the item's icon large on
 * a light disc. .art-v1..3 turn the colours and .art-s1..4 mirror the shapes, so cards side by side
 * differ. Icon badges and label tiles take the same turning colours. After the base rules, so these win.
 */
const ART = `
.art{--a1:var(--pop1);--a2:var(--pop2);--a3:var(--pop3);position:relative;display:grid;place-items:center;overflow:hidden;isolation:isolate;color:color-mix(in srgb,var(--a1) 42%,#111);background:radial-gradient(55% 70% at 92% 4%,color-mix(in srgb,var(--a3) 45%,transparent),transparent 70%),linear-gradient(140deg,color-mix(in srgb,var(--a1) 62%,#fff),color-mix(in srgb,var(--a1) 94%,#000))}
.art-v2{--a1:var(--pop2);--a2:var(--pop3);--a3:var(--pop1)}
.art-v3{--a1:var(--pop3);--a2:var(--pop1);--a3:var(--pop2)}
.dk .art{background:radial-gradient(55% 70% at 92% 4%,color-mix(in srgb,var(--a3) 45%,transparent),transparent 70%),linear-gradient(140deg,color-mix(in srgb,var(--a1) 85%,var(--deep)),color-mix(in srgb,var(--a1) 55%,var(--deep)))}
.art .art-shapes{position:absolute;inset:0;z-index:-1;width:100%;height:100%;max-width:none;padding:0;margin:0;background:none;border-radius:0;box-shadow:none}
.art-s2 .art-shapes{transform:scaleX(-1)}
.art-s3 .art-shapes{transform:scaleY(-1)}
.art-s4 .art-shapes{transform:scale(-1,-1)}
.a-blob{fill:color-mix(in srgb,var(--a3) 70%,#fff);opacity:.5}
.a-blob2{fill:var(--a2);opacity:.55}
.a-wave{fill:rgb(255 255 255/.2)}
.a-wave2{fill:var(--a2);opacity:.28}
.a-ring{fill:none;stroke:rgb(255 255 255/.6);stroke-width:2;stroke-dasharray:3 7}
.a-ring2{stroke:rgb(255 255 255/.4)}
.a-bubble{fill:rgb(255 255 255/.55)}
.art-badge{display:grid;place-items:center;height:clamp(3rem,56%,7.5rem);aspect-ratio:1;border-radius:50%;background:rgb(255 255 255/.94);box-shadow:0 0 0 clamp(5px,.7vw,10px) rgb(255 255 255/.25),0 18px 40px -16px color-mix(in srgb,var(--a1) 55%,#000)}
.art .art-badge svg{width:46%;height:46%;padding:0;background:none;box-shadow:none;border-radius:0}
.art-chip{position:absolute;display:grid;place-items:center;width:clamp(2.5rem,12%,3.6rem);aspect-ratio:1;border-radius:calc(var(--radius) + 8px);background:rgb(255 255 255/.9);box-shadow:0 14px 30px -14px rgb(0 0 0/.45);color:color-mix(in srgb,var(--a2) 45%,#111)}
.art .art-chip svg{width:50%;height:50%}
.art-chip-1{left:11%;top:13%;rotate:-8deg}
.art-chip-2{right:10%;bottom:14%;rotate:7deg;color:color-mix(in srgb,var(--a3) 45%,#111)}
.art-chip-3{right:12%;top:12%;rotate:5deg}
.art-hero .art-badge{height:clamp(5rem,34%,10rem)}
.hero-full .art-badge,.hero-full .art-chip-1{display:none}
/* Over art, the full hero darkens only behind its copy (left and foot), in the palette's deep colour */
.hero-full:has(.art-hero)::after{background:linear-gradient(90deg,color-mix(in srgb,var(--deep) 94%,transparent) 0%,color-mix(in srgb,var(--deep) 82%,transparent) 38%,color-mix(in srgb,var(--deep) 10%,transparent) 72%,transparent),linear-gradient(to top,color-mix(in srgb,var(--deep) 60%,transparent),transparent 40%)}
@media (max-width:859px){.hero-full:has(.art-hero)::after{background:linear-gradient(to top,color-mix(in srgb,var(--deep) 95%,transparent) 0%,color-mix(in srgb,var(--deep) 80%,transparent) 60%,color-mix(in srgb,var(--deep) 35%,transparent))}}
.hero-full .art-chip-2{bottom:auto;top:46%}
.hero-stacked .art-hero .art-badge{height:clamp(5rem,30%,9rem)}
.b-art.art{display:none}
.bento .b-big .b-art.art{display:grid}
.sc-art.art{border-bottom:1px solid color-mix(in srgb,var(--a1) 30%,var(--line))}
.sc-art .art-badge,.cat-ico .art-badge{height:clamp(3rem,60%,5.25rem)}
.b-art .art-badge{height:clamp(4rem,46%,7rem)}
@media (max-width:639px){.art-chip-3{display:none}}

/* Icon badges and label tiles turn through the palette's three colours */
:is(.cards,.tiles,.bento,.rows,.numbered,.lbl-tiles)>li:nth-child(3n+1){--tint:var(--pop1)}
:is(.cards,.tiles,.bento,.rows,.numbered,.lbl-tiles)>li:nth-child(3n+2){--tint:var(--pop2)}
:is(.cards,.tiles,.bento,.rows,.numbered,.lbl-tiles)>li:nth-child(3n){--tint:var(--pop3)}
:is(.cards,.tiles,.bento,.rows,.numbered,.lbl-tiles)>li .ico{background:linear-gradient(135deg,color-mix(in srgb,var(--tint) 26%,transparent),color-mix(in srgb,var(--tint) 9%,transparent));border-color:color-mix(in srgb,var(--tint) 34%,transparent);color:color-mix(in srgb,var(--tint) 52%,var(--ink))}
.lbl-tiles li::after{width:7rem;height:7rem;background:radial-gradient(circle,color-mix(in srgb,var(--tint) 30%,transparent),transparent 70%)}
.lbl-tiles li{border-color:color-mix(in srgb,var(--tint) 26%,var(--line));background:linear-gradient(160deg,color-mix(in srgb,var(--surface,var(--bg)) 92%,transparent),color-mix(in srgb,var(--tint) 10%,var(--sec-bg,var(--bg))))}
`;

export const siteCss = (): string =>
  `${BASE}\n${VARIANTS}\n${PRODUCTS}\n${ART}\n${LIVE_CSS}\n${MOCKUP_CSS}\n${OPS_CSS}\n${MOTION}\n${SCROLL}\n${themeCss()}`;
