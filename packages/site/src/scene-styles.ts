/*
 * Styles of the trade scenes (scenes.tsx). Colours come from the website's palette, mixed with white,
 * steel and its deep colour so machines keep their form on every palette, light or dark. Everything
 * outside the motion block is a complete still picture; the motion block moves transform and opacity only.
 */
const CYCLE = '13s';

export const SCENE_CSS = `
.scn{--ac:var(--accent);--wl:color-mix(in srgb,var(--pop1) 11%,#fbfaf7);--bd:color-mix(in srgb,var(--deep) 78%,var(--ac));--ct:color-mix(in srgb,var(--ac) 22%,#d9ae78);position:relative;overflow:hidden;isolation:isolate;background:var(--wl)}
.dk .scn{--wl:color-mix(in srgb,var(--pop1) 8%,color-mix(in srgb,var(--deep) 76%,#66717f));--bd:color-mix(in srgb,var(--deep) 62%,#4a5563)}
.scn>svg{position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;overflow:visible;padding:0;margin:0;background:none;border-radius:0;box-shadow:none;fill:none;stroke:none;color:var(--bd)}
.scn .xw{fill:var(--wl)}.scn .xf{fill:color-mix(in srgb,var(--deep) 24%,var(--wl))}.scn .xk{fill:color-mix(in srgb,var(--deep) 36%,var(--wl))}
.dk .scn .xf{fill:color-mix(in srgb,#000 30%,var(--wl))}.dk .scn .xk{fill:color-mix(in srgb,#fff 10%,var(--wl))}
.scn .xv{stroke:color-mix(in srgb,var(--deep) 13%,var(--wl));stroke-width:2}.dk .scn .xv{stroke:color-mix(in srgb,#fff 9%,var(--wl))}
.scn .xv2{fill:#fff;opacity:.6}.dk .scn .xv2{opacity:.14}
.scn .xa{fill:var(--ac)}.scn .xa2{fill:color-mix(in srgb,var(--ac) 72%,var(--deep))}.scn .xb{fill:var(--bd)}
.scn .xl{fill:color-mix(in srgb,var(--ac) 5%,#f3f5f7)}.scn .xm{fill:color-mix(in srgb,var(--deep) 22%,#cdd3da)}
.dk .scn .xl{fill:color-mix(in srgb,var(--ac) 8%,#dfe4ea)}.dk .scn .xm{fill:color-mix(in srgb,var(--deep) 34%,#b4bcc6)}
.scn .xd{fill:color-mix(in srgb,var(--deep) 60%,#14181d)}.scn .xn{fill:color-mix(in srgb,var(--deep) 46%,#27303a)}.scn .xn2{fill:color-mix(in srgb,var(--pop3) 22%,#fff1d6)}
.scn .xs{fill:#c3ccd6}.scn .xs2{fill:#94a1af}.scn .xt{fill:#8794a3}.scn .xh{fill:#fff}.scn .xc{fill:color-mix(in srgb,var(--ac) 45%,#ffe2a6)}
.scn .xo{fill:color-mix(in srgb,var(--ac) 75%,#fff)}
.scn .xe{fill:var(--ct)}.scn .xe2{fill:color-mix(in srgb,var(--ct) 84%,#4b2f14)}.scn .xe3{fill:color-mix(in srgb,var(--ct) 70%,#fff)}.scn .xp{fill:#f3e3c6;opacity:.8}
.scn .xg{fill:color-mix(in srgb,var(--pop2) 14%,#cfe4ee)}.scn .xg2{fill:color-mix(in srgb,var(--pop2) 10%,#e6f1f5)}.scn .xz{fill:color-mix(in srgb,var(--pop2) 14%,#d9eef8)}
.dk .scn .xz{fill:color-mix(in srgb,var(--deep) 45%,#7fa3bd)}
.scn .xy{fill:#fff;opacity:.13}.scn .xy2{fill:#fff;opacity:.16}.scn .xy3{fill:color-mix(in srgb,var(--ac) 40%,#fff3c9);opacity:.3}.scn .xy4{fill:#fff;opacity:.4}
.scn .xq{fill:color-mix(in srgb,var(--deep) 80%,#000);opacity:.18}.scn .xq2{fill:#000;opacity:.35}
.scn .xr{fill:color-mix(in srgb,var(--pop2) 26%,var(--wl))}.scn .xr2{fill:color-mix(in srgb,var(--deep) 30%,var(--wl))}.scn .xr3{fill:color-mix(in srgb,var(--pop2) 25%,#5d9a5f)}.scn .xu{fill:color-mix(in srgb,var(--pop3) 20%,#ffc95c)}
.dk .scn .xr2{fill:color-mix(in srgb,#fff 13%,var(--wl))}
.scn .x1{fill:#dc5348}.scn .x2{fill:#eab04a}.scn .x3{fill:#43bd74}.scn .x4{fill:var(--pop2)}
.scn [class^='xl-']{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.scn .xl-d{stroke:color-mix(in srgb,var(--deep) 60%,#39434e);stroke-opacity:.5;stroke-width:1.5}.scn .xl-m{stroke:color-mix(in srgb,var(--deep) 25%,#b4bdc7);stroke-width:2}
.scn .xl-i{stroke:#fff;stroke-opacity:.16;stroke-width:1.5}.scn .xl-t{stroke:#3c4753;stroke-opacity:.55;stroke-width:1.8;stroke-linecap:butt}
.scn .xl-s{stroke:#8794a3;stroke-width:3}.scn .xl-s4{stroke:#8794a3;stroke-width:8}.scn .xl-s6{stroke:#8794a3;stroke-width:6}
.scn .xl-a{stroke:var(--ac);stroke-width:2.2}.dk .scn .xl-a,.scn .xn~.xl-a{stroke:color-mix(in srgb,var(--ac) 72%,#fff)}
.scn .xl-a2{stroke:var(--ac);stroke-width:5}.scn .xl-w{stroke:color-mix(in srgb,var(--pop2) 25%,#e8f6ff);stroke-width:2}.scn .xl-h{stroke:#fff;stroke-width:2.2}
.scn .xl-g{stroke:color-mix(in srgb,var(--deep) 30%,#a5b6c2);stroke-width:1.6}.scn .xl-b{stroke:color-mix(in srgb,var(--ac) 45%,var(--wl));stroke-width:2.5}
.scn .xj{fill:color-mix(in srgb,var(--pop1) 18%,transparent)}.scn .xj2{fill:color-mix(in srgb,var(--pop2) 18%,transparent)}.scn .xj3{fill:color-mix(in srgb,var(--pop3) 18%,transparent)}
.scn .xi{color:color-mix(in srgb,var(--ac) 45%,#14181d);overflow:visible}.scn .xi-on{color:var(--on-accent);overflow:visible}
.scn .xi svg,.scn .xi-on svg{width:100%;height:100%;padding:0;margin:0;background:none;box-shadow:none;border-radius:0}
/* The still picture: every machine half way through its work */
.s-head{transform:translateX(38px)}.s-stock{transform:scaleX(.46);transform-origin:168px 0}
.s-tool{transform:translateX(-24px)}.s-bite{transform:scaleX(.46);transform-origin:374px 0}
.s-c1{transform:translate(9px,-5px)}.s-c2{transform:translate(14px,3px)}.s-c3{transform:translate(5px,-11px)}.s-c4{transform:translate(-8px,-4px)}
.s-lift{transform:translateY(52px)}.s-box{transform:translateY(52px)}.s-box.s-late{transform:translate(62px,104px)}
.s-roll,.s-wheel{transform-box:fill-box;transform-origin:center}.s-fill{transform:scaleY(.6);transform-origin:0 64px}
.s-press{transform:translateY(10px)}.s-sweep{transform:translateX(86px)}
.s-doorl{transform:translateX(-26px)}.s-doorr{transform:translateX(26px)}
.s-back{transform-origin:176px 214px}.s-arm{transform-origin:290px 40px}.s-lamphead{transform-origin:214px 62px}
.s-run{transform:translateX(26px)}.s-run2{transform:translateX(-20px)}.s-orbit{transform-origin:240px 170px}.s-beat{transform-origin:448px 98px}
/* Where a scene stands: behind a full hero's words it keeps clear of them */
.pic.scn::after{content:none}
.hero-full .scn::after{content:none}
.hero-full .scn>svg{top:auto;bottom:0;left:auto;right:0;width:46%;height:94%}
.hero-full:has(.scn)::after{background:linear-gradient(90deg,var(--deep) 49%,color-mix(in srgb,var(--deep) 45%,transparent) 55%,transparent 62%)}
.hero-full:has(.scn) .copy{max-width:min(36rem,42vw)}
/* A scene needs no floating chips around it */
.stage:has(.scn) .chip,.collage:has(.scn) .chip{display:none}
.scn-band{position:relative;margin:clamp(1.25rem,2.5vw,2rem) 0 clamp(1.75rem,3.5vw,2.75rem);border:1px solid color-mix(in srgb,var(--accent) 24%,var(--line));border-radius:calc(var(--radius) + 6px);overflow:hidden;box-shadow:var(--shadow-lg)}
.scn-band .scn{aspect-ratio:21/9}
.scn-band .ops-tag{position:absolute;right:.8rem;bottom:.8rem;background:color-mix(in srgb,var(--surface) 92%,transparent);color:var(--ink)}
.ops-with{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:clamp(1rem,2.5vw,1.75rem);align-items:center}
.ops-with .scn{aspect-ratio:48/36;border-radius:var(--radius)}
.ops-with .ops-split{grid-template-columns:1fr}.ops-with .ops-slots{grid-template-columns:repeat(2,minmax(0,1fr))}
@media (max-width:859px){
  .hero-full:has(.scn){display:block;min-height:0;padding-top:0;background:var(--deep)}
  .hero-full .pic.scn{position:relative;inset:auto;z-index:0;height:auto;aspect-ratio:48/34}
  .hero-full .scn>svg{inset:0;width:100%;height:100%}
  .hero-full:has(.scn)::after{content:none}
  .hero-full:has(.scn) .wrap{padding-top:2rem}
  .hero-full:has(.scn) .copy{max-width:none;padding-block-start:0}
  .ops-with{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:639px){.scn-band .scn{aspect-ratio:48/34}.scn-band .ops-tag{right:50%;bottom:.4rem;translate:50% 0}}
@media (prefers-reduced-motion:no-preference){
  .s-turn{animation:sc-turn .28s linear infinite}
  #sx-bar~g .s-turn{animation-duration:.4s;--g:10px}#sx-chuck~g .s-turn{--g:12px}
  @keyframes sc-turn{to{transform:translateY(var(--g,6px))}}
  .s-lamp{animation:sc-lamp 1.4s ease-in-out infinite alternate}
  @keyframes sc-lamp{from{opacity:.35}}
  .s-ride80{animation:sc-ride 4.6s linear infinite}
  @keyframes sc-ride{to{transform:translateX(80px)}}
  .s-head{animation:sc-head ${CYCLE} linear infinite}
  @keyframes sc-head{0%,4%{transform:translate(0,-30px)}8%{transform:translate(0,0)}56%{transform:translate(76px,0)}61%{transform:translate(76px,-30px)}74%,100%{transform:translate(0,-30px)}}
  .s-stock{animation:sc-stock ${CYCLE} linear infinite}
  @keyframes sc-stock{0%,9.900%{transform:scaleX(1)}54%,78%{transform:scaleX(0)}78.100%,100%{transform:scaleX(1)}}
  .s-pallet{animation:sc-pallet ${CYCLE} ease-in-out infinite}
  @keyframes sc-pallet{0%,62%{transform:translateX(0)}78%{transform:translateX(150px)}78.100%{transform:translateX(-150px)}95%,100%{transform:translateX(0)}}
  .s-head :is(.s-chips,.s-cool){animation:sc-cut ${CYCLE} linear infinite}
  @keyframes sc-cut{0%,9%{opacity:0}10%,55%{opacity:1}56%,100%{opacity:0}}
  .s-tool{animation:sc-tool ${CYCLE} linear infinite}
  @keyframes sc-tool{0%{transform:translate(14px,20px)}8%{transform:translate(4px,0)}58%{transform:translate(-45px,0)}62%{transform:translate(-45px,20px)}72%,100%{transform:translate(14px,20px)}}
  .s-bite{animation:sc-bite ${CYCLE} linear infinite}
  @keyframes sc-bite{0%,12%{transform:scaleX(1)}57%,80%{transform:scaleX(0)}80.100%,100%{transform:scaleX(1)}}
  .s-bar{animation:sc-bar ${CYCLE} ease-in-out infinite}
  @keyframes sc-bar{0%,66%{transform:translateX(0)}80%,81%{transform:translateX(92px)}96%,100%{transform:translateX(0)}}
  .s-tool .s-chips{animation:sc-cut2 ${CYCLE} linear infinite}
  @keyframes sc-cut2{0%,11%{opacity:0}12%,57%{opacity:1}58%,100%{opacity:0}}
  .s-c1,.s-c2,.s-c3,.s-c4{animation:sc-c1 .5s linear infinite}
  .s-c2{animation-name:sc-c2;animation-duration:.62s;animation-delay:-.2s}.s-c3{animation-name:sc-c3;animation-duration:.44s;animation-delay:-.3s}.s-c4{animation-name:sc-c4;animation-duration:.7s;animation-delay:-.1s}
  @keyframes sc-c1{from{transform:none;opacity:1}60%{transform:translate(17px,-9px) rotate(160deg)}to{transform:translate(27px,9px) rotate(300deg);opacity:0}}
  @keyframes sc-c2{from{transform:none;opacity:1}50%{transform:translate(12px,-14px) rotate(120deg)}to{transform:translate(21px,14px) rotate(340deg);opacity:0}}
  @keyframes sc-c3{from{transform:none;opacity:1}to{transform:translate(8px,-20px) rotate(200deg);opacity:0}}
  @keyframes sc-c4{from{transform:none;opacity:1}to{transform:translate(-18px,-10px) rotate(-200deg);opacity:0}}
  .s-d1{animation:sc-drop .45s linear infinite}.s-d2{animation:sc-drop .6s linear -.3s infinite}
  @keyframes sc-drop{from{transform:translate(9px,-10px)}60%{transform:none;opacity:1}to{transform:translate(-7px,5px);opacity:0}}
  .s-lift{animation:sc-lift 5s ease-in-out infinite}
  @keyframes sc-lift{0%,14%{transform:none}48%,58%{transform:translateY(104px)}94%,100%{transform:none}}
  .s-box,.s-box.s-late{animation:sc-box 10s linear infinite}.s-box.s-late{animation-delay:-5s}
  @keyframes sc-box{0%{transform:translateX(-42px);opacity:0}1%{opacity:1}6%,7%{transform:none;animation-timing-function:ease-in-out}24%,25%{transform:translateY(104px)}78%{transform:translate(186px,104px);animation-timing-function:ease-in}84%{transform:translate(192px,124px);opacity:1}84.100%,100%{transform:translate(192px,124px);opacity:0}}
  .s-roll{animation:sc-spin 1.1s linear infinite}
  @keyframes sc-spin{to{transform:rotate(360deg)}}
  .s-scan{animation:sc-scan 5s linear infinite}
  @keyframes sc-scan{0%,72%{opacity:.08}76%,98%{opacity:.55}100%{opacity:.08}}
  .s-wheel{animation:sc-spin .9s linear infinite}
  .s-far{animation:sc-road 46s linear infinite}.s-near{animation:sc-road 15s linear infinite}
  @keyframes sc-road{to{transform:translateX(-480px)}}
  .s-dash{animation:sc-dash .75s linear infinite}
  @keyframes sc-dash{to{transform:translateX(-80px)}}
  .s-bob{animation:sc-bob .55s ease-in-out infinite alternate}
  @keyframes sc-bob{from{transform:translateY(.8px)}to{transform:translateY(-.8px)}}
  .s-wind{animation:sc-wind 1.5s linear infinite}
  @keyframes sc-wind{from{transform:translateX(70px);opacity:0}40%{opacity:.8}to{transform:translateX(-60px);opacity:0}}
  .s-index{animation:sc-index 3.2s ease-in-out infinite}
  @keyframes sc-index{0%,68%{transform:none}100%{transform:translateX(70px)}}
  .s-rollers{animation:sc-index2 3.2s ease-in-out infinite}
  @keyframes sc-index2{0%,68%{transform:none}100%{transform:translateX(56px)}}
  .s-fill{animation:sc-fill 3.2s linear infinite}
  @keyframes sc-fill{0%,8%{transform:scaleY(0)}60%,100%{transform:scaleY(1)}}
  .s-pour{animation:sc-pour 3.2s linear infinite}
  @keyframes sc-pour{0%,7%{opacity:0}9%,59%{opacity:1}61%,100%{opacity:0}}
  .s-press{animation:sc-press 3.2s ease-in-out infinite}
  @keyframes sc-press{0%,12%{transform:none}32%,40%{transform:translateY(14px)}58%,100%{transform:none}}
  .s-cap{animation:sc-cap 3.2s step-end infinite}
  @keyframes sc-cap{0%{opacity:0}32%,100%{opacity:1}}
  .s-wave{animation:sc-wave 2.6s linear infinite}
  @keyframes sc-wave{to{transform:translateX(40px)}}
  .s-sweep{animation:sc-sweep 3.4s linear infinite}
  @keyframes sc-sweep{from{transform:translateX(-28px)}to{transform:translateX(114px)}}
  .s-beat{animation:sc-beat .85s ease-in-out infinite alternate}
  @keyframes sc-beat{from{transform:scale(.82)}to{transform:scale(1.12)}}
  .s-back{animation:sc-back 11s ease-in-out infinite}
  @keyframes sc-back{0%,18%{transform:rotate(13deg)}42%,74%{transform:none}96%,100%{transform:rotate(13deg)}}
  .s-arm{animation:sc-arm 11s ease-in-out infinite}
  @keyframes sc-arm{0%,18%{transform:rotate(-7deg)}46%,74%{transform:rotate(2deg)}98%,100%{transform:rotate(-7deg)}}
  .s-lamphead{animation:sc-head2 11s ease-in-out infinite}
  @keyframes sc-head2{0%,18%{transform:rotate(-10deg)}46%,74%{transform:none}98%,100%{transform:rotate(-10deg)}}
  .s-glow{animation:sc-glow 11s ease-in-out infinite}
  @keyframes sc-glow{0%,34%{opacity:.03}48%,76%{opacity:.34}90%,100%{opacity:.03}}
  .s-doorl{animation:sc-doorl 8s ease-in-out infinite}.s-doorr{animation:sc-doorr 8s ease-in-out infinite}
  @keyframes sc-doorl{0%,20%{transform:none}32%,66%{transform:translateX(-46px)}80%,100%{transform:none}}
  @keyframes sc-doorr{0%,20%{transform:none}32%,66%{transform:translateX(46px)}80%,100%{transform:none}}
  .s-bulb{animation:sc-bulb 1.2s step-end infinite}.s-b1{animation-delay:-.8s}.s-b2{animation-delay:-.4s}
  @keyframes sc-bulb{0%{opacity:1}34%,100%{opacity:.25}}
  .s-item{animation:sc-item 8s ease-out infinite both}.s-i1{animation-delay:.35s}.s-i2{animation-delay:.7s}.s-i3{animation-delay:1.05s}.s-i4{animation-delay:1.4s}
  @keyframes sc-item{0%{transform:translateY(-10px);opacity:0}6%,92%{transform:none;opacity:1}100%{opacity:0}}
  .s-cloud{animation:sc-cloud 24s ease-in-out infinite alternate}
  @keyframes sc-cloud{from{transform:translateX(-30px)}to{transform:translateX(40px)}}
  .s-run,.s-run2{animation:sc-in1 3.6s linear infinite}.s-r1{animation-delay:-1.2s}.s-r2{animation-delay:-2.4s}
  .s-run.s-r0{animation-name:sc-in0}.s-run.s-r1{animation-name:sc-in1}.s-run.s-r2{animation-name:sc-in2}
  .s-run2.s-r0{animation-name:sc-out0}.s-run2.s-r1{animation-name:sc-out1}.s-run2.s-r2{animation-name:sc-out2}
  @keyframes sc-in0{0%{transform:none;opacity:0}8%{opacity:1}28%{transform:translate(47px,0)}66%{transform:translate(47px,100px)}92%{opacity:1}100%{transform:translate(92px,100px);opacity:0}}
  @keyframes sc-in1{0%{transform:none;opacity:0}12%,88%{opacity:1}100%{transform:translateX(92px);opacity:0}}
  @keyframes sc-in2{0%{transform:none;opacity:0}8%{opacity:1}28%{transform:translate(47px,0)}66%{transform:translate(47px,-100px)}92%{opacity:1}100%{transform:translate(92px,-100px);opacity:0}}
  @keyframes sc-out0{0%{transform:translate(-92px,100px);opacity:0}8%{opacity:1}34%{transform:translate(-47px,100px)}72%{transform:translate(-47px,0)}92%{opacity:1}100%{transform:none;opacity:0}}
  @keyframes sc-out1{0%{transform:translateX(-92px);opacity:0}12%,88%{opacity:1}100%{transform:none;opacity:0}}
  @keyframes sc-out2{0%{transform:translate(-92px,-100px);opacity:0}8%{opacity:1}34%{transform:translate(-47px,-100px)}72%{transform:translate(-47px,0)}92%{opacity:1}100%{transform:none;opacity:0}}
  .s-orbit{animation:sc-spin 18s linear infinite}.s-back2{animation-duration:30s;animation-direction:reverse}
  .s-tile{animation:sc-lamp 2.4s ease-in-out infinite alternate}
}
`;
