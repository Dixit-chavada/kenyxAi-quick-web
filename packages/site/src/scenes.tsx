/** @jsxRuntime automatic */
import type { WebsiteSpec } from '@kenyx/shared';
import type { ReactNode } from 'react';
import { Glyph, lookOf, tradeOf, wordsOf, type GlyphKey } from './trades.tsx';

/*
 * A drawn scene of the owner's trade at work: a machine shop, a wholesale godown, a truck on the road,
 * a dairy filling line, a clinic room, a shop front, and a neutral workflow for every other business.
 * Inline SVG in the website's own colours, moved by CSS transforms and opacity only (scene-styles.ts).
 * Decoration: hidden from assistive technology, without words, figures or claims about the business.
 *
 * The drawings use a 480 x 340 box that is always shown whole. Walls, floors and belts run far past it,
 * so a wide or a tall frame shows more of the same room and never an empty margin. At rest (and with
 * reduced motion) each scene is a complete still picture. A page shows at most one scene, so the ids
 * below are unique.
 */

export const SCENE_KEYS = [
  'machining',
  'wholesale',
  'transport',
  'dairy',
  'clinic',
  'shop',
  'neutral',
] as const;
export type SceneKey = (typeof SCENE_KEYS)[number];

const SHOP = /\b(?:shops?|stores?|showrooms?|super ?markets?|marts?|kirana|retail(?:ers?)?)\b/i;

/** The scene of a business; neutral unless its own words clearly name a trade that has one. */
export function sceneOf(spec: WebsiteSpec): SceneKey {
  const words = wordsOf(spec);
  const trade = tradeOf(words);
  switch (trade) {
    case 'machining':
    case 'wholesale':
    case 'transport':
    case 'dairy':
    case 'clinic':
      return trade;
    case null:
      return spec.theme.template_key === 'retail' && SHOP.test(words) ? 'shop' : 'neutral';
    default:
      return 'neutral';
  }
}

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

/** A wall and a floor that fill any frame, with light panels along the wall. */
function Room({ floor, children }: { floor: number; children?: ReactNode }) {
  return (
    <>
      <rect className="xw" x="-900" y="-900" width="2280" height={900 + floor} />
      {children}
      <rect className="xf" x="-900" y={floor} width="2280" height="900" />
      <rect className="xk" x="-900" y={floor - 6} width="2280" height="6" />
    </>
  );
}

/** Lines that slide behind a window: seen from the side, a turning part. */
function Turning({
  id,
  x,
  y,
  w,
  h,
  gap,
}: {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  gap: number;
}) {
  return (
    <>
      <clipPath id={id}>
        <rect x={x} y={y} width={w} height={h} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <path
          className="xl-t s-turn"
          d={times(Math.ceil(h / gap) + 2)
            .map((i) => `M${x} ${y + (i - 1) * gap}h${w}`)
            .join('')}
        />
      </g>
    </>
  );
}

// ---------- Machine shop ----------

const Chips = ({ x, y }: { x: number; y: number }) => (
  <g className="s-chips" transform={`translate(${x} ${y})`}>
    <path className="xc s-c1" d="M0 0l4-3 1 3z" />
    <path className="xc s-c2" d="M0 0q4-5 6 0" />
    <path className="xc s-c3" d="M0 0l3-4 2 3z" />
    <path className="xc s-c4" d="M0 0q-3-5-6-1" />
  </g>
);

/** Parts riding a belt in front of the machines: blanks go into the gauge, finished parts come out. */
function PartsBelt() {
  const at = (from: number, to: number) => times(Math.round((to - from) / 80)).map((i) => from + i * 80);
  return (
    <>
      <clipPath id="sx-in">
        <rect x="-700" y="260" width="1004" height="60" />
      </clipPath>
      <clipPath id="sx-out">
        <rect x="304" y="260" width="900" height="60" />
      </clipPath>
      <rect className="xd" x="-900" y="306" width="2280" height="9" rx="4" />
      <rect className="xa" x="-900" y="306" width="2280" height="2" />
      <path
        className="xl-d"
        d={times(16)
          .map((i) => `M${-560 + i * 110} 315v60`)
          .join('')}
      />
      <g clipPath="url(#sx-in)">
        <g className="s-ride80">
          {at(-336, 384).map((x) => (
            <path key={x} className="xs" d={`M${x} 284h30v22h-30z`} />
          ))}
        </g>
      </g>
      <g clipPath="url(#sx-out)">
        <g className="s-ride80">
          {at(224, 864).map((x) => (
            <g key={x}>
              <path className="xs" d={`M${x} 296h5v-6h6v-8h8v8h6v6h5v10h-30z`} />
              <path className="xh" d={`M${x + 11} 282h3v24h-3z`} />
            </g>
          ))}
        </g>
      </g>
      <path className="xm" d="M282 262a6 6 0 0 1 6-6h32a6 6 0 0 1 6 6v66h-44z" />
      <rect className="xa" x="282" y="268" width="44" height="4" />
      <circle className="xo s-lamp" cx="304" cy="286" r="5" />
    </>
  );
}

function Machining() {
  return (
    <>
      <Room floor={288}>
        {[-560, -300, 560, 820].map((x) => (
          <path key={x} className="xv" d={`M${x} 60h150v86h-150zM${x + 75} 60v86M${x} 103h150`} />
        ))}
        <path className="xv" d="M-900 24H1380M-900 34H1380" />
      </Room>
      {/* A tool trolley and a bar rack beyond the two machines */}
      <path className="xm" d="M-112 178h88v104h-88z" />
      <path
        className="xl-d"
        d="M-112 204h88M-112 230h88M-112 256h88M-76 191h16M-76 217h16M-76 243h16M-76 269h16"
      />
      <path className="xl-d" d="M506 150v134M616 150v134M506 188h110M506 226h110M506 262h110" />
      <path
        className="xs"
        d="M496 180h130v7H496zM496 172h130v6H496zM496 218h130v7H496zM496 254h130v7H496zM496 246h130v6H496z"
      />
      <ellipse className="xq" cx="246" cy="290" rx="252" ry="7" />

      {/* Vertical machining centre: cabinet, window, spindle head over the moving table, control panel */}
      <path className="xl-m" d="M270 66V44" />
      <rect className="x1" x="264" y="20" width="12" height="9" rx="2" />
      <rect className="x2" x="264" y="30" width="12" height="9" rx="2" />
      <rect className="x3 s-lamp" x="264" y="40" width="12" height="9" rx="2" />
      <rect className="xl" x="22" y="62" width="276" height="222" rx="9" />
      <path className="xb" d="M22 71a9 9 0 0 1 9-9h258a9 9 0 0 1 9 9v13H22z" />
      <rect className="xa" x="22" y="84" width="276" height="4" />
      <path className="xm" d="M22 252h276v23a9 9 0 0 1-9 9H31a9 9 0 0 1-9-9z" />
      <path className="xl-d" d="M44 262h60M44 268h60M44 274h60M234 96v148" />
      <rect className="xd" x="38" y="98" width="188" height="144" rx="7" />
      <clipPath id="sx-vmc">
        <rect x="42" y="102" width="180" height="136" rx="4" />
      </clipPath>
      <g clipPath="url(#sx-vmc)">
        <path className="xn" d="M42 102h180v136H42z" />
        <path className="xl-i" d="M66 102v110M90 102v110M174 102v110M198 102v110" />
        <path className="xm" d="M108 102h48v102h-48z" />
        <path className="xl-d" d="M116 102v102M148 102v102" />
        <path className="xh" d="M54 104h156v3H54z" />
        <path className="xy" d="M54 107h156l12 131H42z" />
        <rect className="xt" x="42" y="118" width="180" height="9" />
        <path className="xl-d" d="M42 122.500h180" />
        <rect className="xt" x="42" y="216" width="180" height="9" />
        <path className="xd" d="M42 225h180v13H42z" />
        <path className="xl-d" d="M42 220h180" />
        <g className="s-pallet">
          <path className="xt" d="M84 208h102v8H84z" />
          <path className="xb" d="M90 186h12v22H90zM168 186h12v22h-12z" />
          <path className="xs" d="M102 184h66v24h-66z" />
          <path className="xh" d="M102 184h66v2h-66z" />
          <circle className="xd" cx="122" cy="197" r="4.500" />
          <circle className="xd" cx="148" cy="197" r="4.500" />
          <path className="xs2 s-stock" d="M102 174h66v10h-66z" />
        </g>
        <g className="s-head">
          <path className="xt" d="M85 60h26v52H85z" />
          <rect className="xl" x="72" y="106" width="52" height="38" rx="4" />
          <path className="xa" d="M72 126h52v4H72z" />
          <path className="xt" d="M86 144h24v8H86z" />
          <path className="xb" d="M89 152h18l-3 8H92z" />
          <path className="xs" d="M94 160h8v24h-8z" />
          <Turning id="sx-mill" x={94} y={162} w={8} h={22} gap={6} />
          <path className="xl-s" d="M124 134l8 14-8 14" />
          <g className="s-cool">
            <path className="xl-w" d="M123 163l-17 17" />
            <circle className="xo s-d1" cx="106" cy="181" r="1.800" />
            <circle className="xo s-d2" cx="109" cy="181" r="1.400" />
          </g>
          <Chips x={102} y={181} />
        </g>
      </g>
      <path className="xy2" d="M52 102h34l-58 136H42V126z" />
      <rect className="xt" x="229" y="148" width="4" height="46" rx="2" />
      <rect className="xd" x="242" y="98" width="46" height="96" rx="5" />
      <rect className="xn" x="247" y="104" width="36" height="30" rx="2" />
      <path className="xl-a" d="M251 128v-12h8l4-5h8l3 5h5v12z" />
      <circle className="xo s-lamp" cx="263" cy="111" r="2" />
      <path
        className="xt"
        d="M248 142h8v6h-8zM261 142h8v6h-8zM274 142h8v6h-8zM248 152h8v6h-8zM261 152h8v6h-8zM274 152h8v6h-8z"
      />
      <circle className="x1" cx="255" cy="176" r="7" />
      <circle className="xt" cx="275" cy="176" r="6" />
      <path className="xl-d" d="M275 176v-5" />

      {/* Lathe: chuck and bar turning, a tool on the cross slide cutting the bar down */}
      <rect className="xl" x="314" y="108" width="158" height="176" rx="8" />
      <path className="xb" d="M314 116a8 8 0 0 1 8-8h142a8 8 0 0 1 8 8v10H314z" />
      <rect className="xa" x="314" y="126" width="158" height="4" />
      <path className="xm" d="M314 252h158v24a8 8 0 0 1-8 8H322a8 8 0 0 1-8-8z" />
      <rect className="xd" x="324" y="138" width="112" height="104" rx="6" />
      <clipPath id="sx-lathe">
        <rect x="328" y="142" width="104" height="96" rx="3" />
      </clipPath>
      <g clipPath="url(#sx-lathe)">
        <path className="xn" d="M328 142h104v96H328z" />
        <path className="xy" d="M338 142h84l10 96H328z" />
        <path className="xm" d="M328 160h14v52h-14z" />
        <g className="s-bar">
          <path className="xs" d="M352 178h66v20h-66zM352 170h22v36h-22z" />
          <path className="xs2 s-bite" d="M374 170h44v36h-44z" />
          <Turning id="sx-bar" x={352} y={178} w={66} h={20} gap={10} />
        </g>
        <path className="xt" d="M342 158h16v60h-16z" />
        <path className="xb" d="M358 160h9v14h-9zM358 202h9v14h-9z" />
        <Turning id="sx-chuck" x={342} y={158} w={16} h={60} gap={12} />
        <g className="s-tool">
          <path className="xa" d="M418 198l9 2v7h-7z" />
          <path className="xb" d="M420 203h10v20h-10z" />
          <path className="xm" d="M404 221h44v12h-44z" />
          <path className="xl-d" d="M404 227h44" />
          <Chips x={416} y={197} />
        </g>
        <path className="xt" d="M328 233h104v5H328z" />
      </g>
      <path className="xy2" d="M334 142h22l-28 62v-56z" />
      <rect className="xd" x="443" y="138" width="22" height="70" rx="4" />
      <rect className="xn" x="446" y="142" width="16" height="16" rx="1" />
      <path className="xl-a" d="M448 154h4v-4h4v-4h4" />
      <path className="xt" d="M447 164h5v5h-5zM456 164h5v5h-5zM447 173h5v5h-5zM456 173h5v5h-5z" />
      <circle className="x1" cx="454" cy="194" r="5" />
      <PartsBelt />
    </>
  );
}

// ---------- Wholesale ----------

/** A taped carton standing on (x, y), in one of three shades. */
function Carton({
  x,
  y,
  w = 30,
  h = 26,
  k = 0,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  k?: number;
}) {
  return (
    <>
      <path className={['xe', 'xe2', 'xe3'][k % 3]} d={`M${x} ${y - h}h${w}v${h}h${-w}z`} />
      <path className="xp" d={`M${x + w / 2 - 3} ${y - h}h6v${Math.round(h * 0.4)}h-6z`} />
      <path className="xh" d={`M${x + 4} ${y - 8}h${Math.round(w * 0.28)}v4h${-Math.round(w * 0.28)}z`} />
    </>
  );
}

const SHELF: readonly (readonly [number, number, number, number])[] = [
  // x, width, height, shade, across one 160-wide bay
  [8, 34, 30, 0],
  [44, 28, 24, 1],
  [74, 34, 34, 2],
  [112, 38, 27, 0],
];

/** One bay of racking; `picked` leaves the place empty from which the lift takes its cartons. */
function Rack({ x, picked }: { x: number; picked?: boolean }) {
  return (
    <>
      {[128, 184, 240, 292].map((y, row) =>
        SHELF.map(([dx, w, h, k], i) =>
          picked && row === 0 && i === 3 ? null : (
            <Carton
              key={`${row}-${i}`}
              x={x + (row % 2 ? 160 - dx - w : dx)}
              y={y}
              w={w}
              h={h + (row % 2) * 4}
              k={k + row}
            />
          ),
        ),
      )}
      <path className="xa" d={`M${x} 128h160v6H${x}zM${x} 184h160v6H${x}zM${x} 240h160v6H${x}z`} />
      <path className="xb" d={`M${x - 4} 66h8v228h-8zM${x + 156} 66h8v228h-8z`} />
      <path className="xl-i" d={`M${x} 74v212M${x + 160} 74v212`} strokeDasharray="3 7" />
    </>
  );
}

function Wholesale() {
  return (
    <>
      <Room floor={294}>
        <path className="xv" d="M-900 30H1380M-900 42H1380" />
        {times(12).map((i) => (
          <path key={i} className="xv" d={`M${-860 + i * 180} 42l40-12 40 12`} />
        ))}
        {/* The loading bay, open to the day */}
        <path className="xm" d="M330 84h330v204H330z" />
        <path className="xz" d="M340 96h310v192H340z" />
        <path className="xl-d" d="M340 96h310M340 104h310M340 112h310" />
      </Room>
      {[-512, -342, -172].map((x) => (
        <Rack key={x} x={x} />
      ))}
      <Rack x={-2} picked />
      <ellipse className="xq" cx="200" cy="297" rx="250" ry="7" />

      {/* Small goods truck, its body open over the side wall */}
      <path className="xd" d="M362 266h116v8H362z" />
      <path className="xb" d="M364 170h3v66h-3zM433 170h3v66h-3zM364 170h72v3h-72z" />
      <Carton x={394} y={250} w={38} h={30} k={1} />
      <Carton x={398} y={220} w={30} h={24} k={2} />

      {/* Lift: takes cartons off the top shelf down to the belt */}
      <path className="xt" d="M172 52h5v244h-5zM204 52h5v244h-5zM168 46h45v8h-45z" />
      <path className="xl-d" d="M174.500 60v230M206.500 60v230" strokeDasharray="2 5" />
      <g className="s-box">
        <Carton x={176} y={128} w={32} h={27} k={0} />
      </g>
      <g className="s-box s-late">
        <Carton x={176} y={128} w={32} h={27} k={2} />
      </g>
      <g className="s-lift">
        <path className="xa" d="M166 128h48v6h-48z" />
        <path className="xb" d="M166 134h8v10h-8zM206 134h8v10h-8z" />
      </g>

      {/* Roller belt with a label scanner, running to the truck */}
      <path className="xl-s" d="M222 244v50M286 244v50M350 244v50M222 280h128" />
      <rect className="xb" x="214" y="232" width="150" height="14" rx="3" />
      <path className="xa" d="M214 232h150v2H214z" />
      {times(9).map((i) => (
        <g key={i} transform={`translate(${223 + i * 16.5} 240)`}>
          <g className="s-roll">
            <circle className="xt" r="5" />
            <path className="xl-d" d="M-4 0h8" />
          </g>
        </g>
      ))}
      <path className="xd" d="M272 168h44v10h-34v66h-10z" />
      <circle className="x3 s-lamp" cx="278" cy="186" r="2.500" />
      <path className="xy3 s-scan" d="M298 178h12l12 54h-36z" />

      {/* Truck side wall, cab and wheels in front of the load */}
      <path className="xl" d="M360 232h80v34h-80z" />
      <path className="xa" d="M360 240h80v5h-80z" />
      <path className="xl-d" d="M386 232v34M412 232v34" />
      <path className="xa" d="M440 266v-74q0-6 6-6h18q6 0 8 6l7 28q1 3 1 8v38z" />
      <path className="xg" d="M448 194h14q4 0 5 4l5 22h-24z" />
      <path className="xl-d" d="M445 190v72M449 232h7" />
      <path className="xh" d="M474 240h6v8h-6z" />
      <path className="xb" d="M472 258h12v8h-12z" />
      {[384, 458].map((x) => (
        <g key={x}>
          <circle className="xd" cx={x} cy="278" r="17" />
          <circle className="xt" cx={x} cy="278" r="8" />
          <circle className="xb" cx={x} cy="278" r="2.500" />
        </g>
      ))}
      {/* A pallet jack with the next order, waiting in front */}
      <path className="xq" d="M30 322h118v5H30z" />
      <Carton x={60} y={312} w={40} h={32} k={1} />
      <Carton x={101} y={312} w={38} h={26} k={0} />
      <Carton x={74} y={280} w={34} h={24} k={2} />
      <path className="xb" d="M44 312h100v5H44z" />
      <path className="xl-a2" d="M48 314L30 262h-8" />
      <circle className="xd" cx="50" cy="320" r="6" />
      <circle className="xd" cx="136" cy="320" r="4" />
    </>
  );
}

// ---------- Transport ----------

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 268)`}>
      <circle className="xd" r="23" />
      <circle className="xl-i" r="19" />
      <g className="s-wheel">
        <circle className="xt" r="12.500" />
        <path className="xd" d="M-2-10h4v5h-4zM-2 5h4v5h-4zM-10-2h5v4h-5zM5-2h5v4H5z" />
        <circle className="xb" r="4" />
      </g>
    </g>
  );
}

function Transport() {
  return (
    <>
      <rect className="xw" x="-900" y="-900" width="2280" height="1200" />
      <circle className="xu" cx="392" cy="66" r="30" />
      <circle className="xy" cx="392" cy="66" r="50" />
      <g className="s-far">
        {[-480, 0, 480, 960].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path className="xr" d="M0 236v-50q60-52 118-18 44-46 104-4 60-34 104 6 70-50 154 16v50z" />
            <path
              className="xv2"
              d="M54 62q4-14 18-10 10-14 24-2 14-2 14 12zM232 92q4-12 16-9 9-12 21-1 12-2 12 10z"
            />
          </g>
        ))}
      </g>
      <g className="s-near">
        {[-480, 0, 480, 960].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path className="xr2" d="M0 240v-26h26v-38h40v38h14v-58h34v58h16v26zM300 240v-44h52v-18h30v62z" />
            <path
              className="xw"
              d="M34 184h6v6h-6zM48 184h6v6h-6zM34 198h6v6h-6zM48 198h6v6h-6zM87 164h6v6h-6zM100 164h6v6h-6zM87 180h6v6h-6zM100 180h6v6h-6zM310 206h8v8h-8zM328 206h8v8h-8zM360 190h6v6h-6zM360 206h6v6h-6z"
            />
            <path className="xb" d="M183 214h4v26h-4zM239 210h4v30h-4zM433 212h4v28h-4z" />
            <path
              className="xr3"
              d="M168 208a17 17 0 1 1 34 0zM224 204a17 20 0 1 1 34 0zM416 206a19 19 0 1 1 38 0z"
            />
          </g>
        ))}
      </g>
      <path className="xf" d="M-900 240h2280v900H-900z" />
      <path className="xd" d="M-900 254h2280v62H-900z" />
      <path className="xh" d="M-900 257h2280v2H-900zM-900 311h2280v2H-900z" />
      <g className="s-dash">
        <path
          className="xh"
          d={times(28)
            .map((i) => `M${-800 + i * 80} 298h40v4h-40z`)
            .join('')}
        />
      </g>
      <ellipse className="xq2" cx="232" cy="291" rx="196" ry="6" />

      <g className="s-bob">
        {/* Container body */}
        <path className="xb" d="M50 244h346v12H50z" />
        <rect className="xl" x="44" y="98" width="256" height="148" rx="5" />
        <path className="xh" d="M44 103a5 5 0 0 1 5-5h246a5 5 0 0 1 5 5v5H44z" />
        <path
          className="xl-m"
          d={times(11)
            .map((i) => `M${66 + i * 22} 112v124`)
            .join('')}
        />
        <path className="xa" d="M44 190l256-46v34L44 224z" />
        <path className="xa2" d="M44 230l256-46v8L44 238z" />
        <path className="xl-d" d="M50 104v136M44 238h256" />
        <path className="x1" d="M44 226h5v12h-5z" />
        {/* Cab */}
        <path className="xb" d="M300 224h10v22h-10z" />
        <path className="xa" d="M308 246V130q0-8 8-8h40q10 0 14 9l17 42q11 4 11 15v58z" />
        <path className="xg" d="M346 134h10q5 0 7 5l13 32h-30z" />
        <path className="xg" d="M316 134h24v37h-24z" />
        <path className="xy2" d="M352 134h8l12 30h-8z" />
        <path className="xl-d" d="M343 128v112M312 176h62M318 184h9" />
        <path className="xa2" d="M308 208h90v8h-90z" />
        <path className="xb" d="M316 122q4-18 24-18h16l4 18z" />
        <path className="xb" d="M378 148h5v18h-5z" />
        <path className="xh" d="M388 192h10v12h-10z" />
        <path className="xt" d="M384 232h18v16h-18z" />
        <path className="xm" d="M196 250h68v14h-68z" />
        <path className="xb" d="M66 250q22-18 44 0zM118 250q22-18 44 0zM330 250q23-20 46 0z" />
      </g>
      <Wheel x={88} />
      <Wheel x={140} />
      <Wheel x={353} />
      <path className="xl-w s-wind" d="M-30 140h46M-66 170h58M-20 206h34" />
    </>
  );
}

// ---------- Dairy ----------

const BOTTLE = 'M-6 0h12v9q0 5 5 10t5 13v28q0 4-4 4h-24q-4 0-4-4v-28q0-8 5-13t5-10z';

/** One place on the filling line. Every cycle each bottle moves to the next place, so the line runs on. */
function Bottle({ place }: { place: number }) {
  // 0 is empty, 1 under the filler, 2 under the capper, the rest are done
  const milk = place === 1 ? 'xh s-fill' : 'xh';
  return (
    <g transform={`translate(${170 + place * 70} 182)`}>
      <path className="xg2" d={BOTTLE} />
      {place > 0 && (
        <g clipPath="url(#sx-bottle)">
          <rect className={milk} x="-16" y="14" width="32" height="50" />
        </g>
      )}
      <path className="xl-g" d={BOTTLE} />
      <path className="xa" d="M-16 37h32v14h-32z" />
      <path className="xh" d="M0 39q5 5 0 9-5-4 0-9z" />
      {place > 1 && (
        <rect className={place === 2 ? 'xa2 s-cap' : 'xa2'} x="-8" y="-4" width="16" height="8" rx="2" />
      )}
    </g>
  );
}

function Dairy() {
  return (
    <>
      <clipPath id="sx-bottle">
        <path d={BOTTLE} />
      </clipPath>
      <Room floor={294}>
        <path
          className="xv"
          d={
            times(19)
              .map((i) => `M${-900 + i * 120} 206v82`)
              .join('') + 'M-900 206H1380M-900 247H1380'
          }
        />
        {/* The farm outside */}
        {[-330, 296, 640].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path className="xl" d="M-6 20h152v84H-6z" />
            <path className="xz" d="M0 26h140v72H0z" />
            <circle className="xu" cx="106" cy="46" r="10" />
            <path className="xr" d="M0 98V76q36-26 74-4 34-20 66 2v24z" />
            <path className="xr3" d="M0 98V86q50-14 140 2v10z" />
            <path className="xl-h" d="M70 26v72" />
          </g>
        ))}
      </Room>
      <ellipse className="xq" cx="80" cy="296" rx="72" ry="6" />

      {/* Belt and bottles */}
      <path className="xl-s" d="M170 258v36M310 258v36M450 258v36M590 258v36M730 258v36" />
      <rect className="xb" x="60" y="246" width="1320" height="14" rx="4" />
      <path className="xa" d="M60 246h1320v2H60z" />
      <g className="s-rollers">
        <path
          className="xt"
          d={times(48)
            .map((i) => `M${70 + i * 28} 251h12v5h-12z`)
            .join('')}
        />
      </g>
      <g className="s-index">
        {times(11).map((i) => (
          <Bottle key={i} place={i - 1} />
        ))}
      </g>

      {/* Filler and capper on one frame */}
      <path className="xt" d="M196 112h8v134h-8zM344 112h8v134h-8z" />
      <rect className="xl" x="186" y="106" width="176" height="26" rx="5" />
      <path className="xa" d="M186 124h176v4H186z" />
      <circle className="x3 s-lamp" cx="350" cy="115" r="3" />
      <path className="xt" d="M230 132h20v18h-20zM235 150h10v16h-10z" />
      <rect className="xh s-pour" x="238" y="166" width="4" height="42" />
      <g className="s-press">
        <path className="xt" d="M305 120h10v34h-10z" />
        <path className="xb" d="M299 150h22v16q0 3-3 3h-16q-3 0-3-3z" />
      </g>

      {/* Milk tank, with a pipe to the filler */}
      <path className="xl-s4" d="M112 96h84q8 0 8 8v4" />
      <path className="xt" d="M34 246h10v48H34zM116 246h10v48h-10z" />
      <path className="xs" d="M24 106q0-24 56-24t56 24v128q0 18-18 18H42q-18 0-18-18z" />
      <path className="xy4" d="M36 100q4-8 14-10v158h-8q-6 0-6-12z" />
      <path className="xl-d" d="M24 110q56 16 112 0M24 226q56 16 112 0" />
      <path className="xb" d="M70 58h20v18H70zM64 76h32v7H64z" />
      <rect className="xd" x="62" y="132" width="36" height="80" rx="18" />
      <clipPath id="sx-tank">
        <rect x="65" y="135" width="30" height="74" rx="15" />
      </clipPath>
      <g clipPath="url(#sx-tank)">
        <path className="xn" d="M65 135h30v74H65z" />
        <path className="xh s-wave" d="M5 162q10-8 20 0t20 0 20 0 20 0 20 0 20 0v60H5z" />
      </g>
      <circle className="xh" cx="114" cy="140" r="9" />
      <path className="xl-a" d="M114 140l4-5" />

      {/* Milk cans */}
      {[
        [150, 1],
        [-46, 1.15],
        [-92, 1],
      ].map(([x, s]) => (
        <g key={x} transform={`translate(${x} 318) scale(${s})`}>
          <ellipse className="xq" cx="18" cy="0" rx="26" ry="4" />
          <path className="xt" d="M0 0v-32q0-7 7-10v-6h22v6q7 3 7 10V0z" />
          <path className="xs" d="M4-56h28v8H4z" />
          <path className="xl-d" d="M0-28h36M0-8h36" />
          <path className="xy4" d="M5-30h5V-2H5z" />
        </g>
      ))}
    </>
  );
}

// ---------- Clinic ----------

const TRACE = 'h16l4-5 4 5h8l4-22 5 34 4-12h8l5-7 5 7h17';

function Clinic() {
  return (
    <>
      <Room floor={288}>
        {[-420, -232, -44, 560].map((x) => (
          <g key={x}>
            <path className="xl" d={`M${x} 46h112v104H${x}z`} />
            <path className="xz" d={`M${x + 6} 52h47v92h-47zM${x + 59} 52h47v92h-47z`} />
            <path className="xy2" d={`M${x + 14} 144l28-92h12l-28 92z`} />
          </g>
        ))}
        <path className="xv" d="M-900 212H1380" />
      </Room>
      {/* A plant, and a cabinet with a medical cross */}
      <path className="xr3" d="M-6 226q-20-26-8-46 14 14 12 40 6-30 24-34 0 26-20 42z" />
      <path className="xa" d="M-18 252h36l-5 36h-26z" transform="translate(0 2)" />
      <path className="xl" d="M508 190h120v98H508z" />
      <path className="xl-m" d="M568 190v98M560 236v12M576 236v12" />
      <g transform="translate(124 76)">
        <circle className="xl" r="27" />
        <circle className="xy3 s-lamp" r="34" />
        <path className="xa" d="M-5-16H5V-5h11V5H5v11H-5V5h-11V-5h11z" />
      </g>
      <ellipse className="xq" cx="206" cy="291" rx="132" ry="6" />

      {/* Examination lamp on a jointed arm, over the chair */}
      <path className="xt" d="M286-900h8V40h-8z" />
      <g className="s-arm">
        <path className="xl-s6" d="M290 40l-76 22" />
        <circle className="xb" cx="290" cy="40" r="8" />
        <g className="s-lamphead">
          <path className="xy s-glow" d="M184 94l-58 108h122l-28-96z" />
          <circle className="xb" cx="214" cy="62" r="6" />
          <path className="xl-s6" d="M214 62l-8 20" />
          <path className="xl" d="M176 88q2-16 28-12t24 20l-2 8-50-10z" />
          <path className="xh" d="M180 94l44 9-3 5-41-9z" />
        </g>
      </g>

      {/* Reclining treatment chair */}
      <path className="xm" d="M150 278h104q8 0 8 8v4H142v-4q0-8 8-8z" />
      <path className="xt" d="M190 240h24v40h-24z" />
      <path className="xb" d="M182 262h40v18h-40z" />
      <g className="s-back">
        <path className="xa2" d="M172 222l-58-50q-6-6 0-12l4-4q6-5 12 0l60 48z" />
        <path className="xa" d="M172 214l-56-48q-4-5 1-9t10-1l60 48z" />
        <path className="xh" d="M106 160l14-14q4-3 8 0l8 8q3 3 0 7l-13 13q-4 3-8 0l-9-8q-3-3 0-6z" />
      </g>
      <path className="xa2" d="M166 226h118l34 34q4 5-2 8l-8 2-32-26H172q-10 0-6-18z" />
      <path className="xa" d="M164 214q0-8 8-8h100q8 0 13 5l34 36q4 6-3 8l-6 1-33-30H172q-8 0-8-12z" />
      <path className="xb" d="M196 196h48q5 0 5 5t-5 5h-48q-5 0-5-5t5-5z" />
      <path className="xt" d="M214 204h8v14h-8z" />

      {/* Instrument trolley with a monitor */}
      <ellipse className="xq" cx="404" cy="291" rx="68" ry="5" />
      <path className="xt" d="M400 168h8v34h-8z" />
      <rect className="xd" x="342" y="84" width="126" height="88" rx="8" />
      <clipPath id="sx-ecg">
        <rect x="349" y="91" width="112" height="74" rx="3" />
      </clipPath>
      <g clipPath="url(#sx-ecg)">
        <path className="xn" d="M349 91h112v74H349z" />
        <path className="xl-i" d="M349 109h112M349 128h112M349 147h112M377 91v74M405 91v74M433 91v74" />
        <path className="xl-a" d={`M345 130${TRACE}${TRACE}`} />
        <path className="xl-w" d="M345 154q8-9 16 0t16 0 16 0 16 0 16 0 16 0 16 0 16 0" />
        <path className="xn s-sweep" d="M349 91h26v74h-26z" />
      </g>
      <g className="s-beat">
        <path className="xo" d="M448 104c-5-4-6-8-3-10q2-1 3 1 1-2 3-1c3 2 2 6-3 10z" />
      </g>
      <path className="xt" d="M352 202h104v6H352z" />
      <path className="xl" d="M358 208h92v66h-92z" />
      <path className="xl-m" d="M358 230h92M358 252h92M394 219h20M394 241h20M394 263h20" />
      <path className="xa" d="M358 208h92v3h-92z" />
      <circle className="xd" cx="368" cy="280" r="7" />
      <circle className="xd" cx="440" cy="280" r="7" />
      <path className="xg2" d="M358 184h14v18h-14zM376 190h12v12h-12z" />
      <path className="xl-g" d="M358 184h14v18h-14zM376 190h12v12h-12z" />
      <path className="xa" d="M361 178h8v6h-8zM379 185h6v5h-6zM358 190h14v6h-14z" />
      <path className="xl-s" d="M424 200l18-12M430 202l20-8" />

      {/* Stool */}
      <path className="xb" d="M34 226h52q6 0 6 6t-6 6H34q-6 0-6-6t6-6z" />
      <path className="xt" d="M57 238h6v34h-6z" />
      <path className="xl-s" d="M60 270l-24 14M60 270l24 14M60 270v16" />
      <path className="xd" d="M32 282h8v7h-8zM80 282h8v7h-8zM56 284h8v6h-8z" />
    </>
  );
}

// ---------- Shop ----------

function Shop() {
  const strip = 360 / 12;
  return (
    <>
      <rect className="xw" x="-900" y="-900" width="2280" height="1200" />
      <g className="s-cloud">
        <path
          className="xv2"
          d="M20 44q4-16 20-12 12-16 28-2 16-2 16 14zM380 34q4-14 18-10 10-14 24-2 14-2 14 12z"
        />
      </g>
      <path
        className="xr"
        d="M-900 288V150h150v-40h120v60h110v-34h140v30h130v-50h120v80h60v92zM430 288V130h130v36h110v-60h130v50h120v-30h460v162z"
      />
      <path className="xf" d="M-900 288h2280v900H-900z" />
      <path className="xk" d="M-900 288h2280v5H-900z" />
      <path className="xl-d" d="M-900 322H1380" />
      {/* Building, sign board and awning */}
      <path className="xl" d="M54 44h372v244H54z" />
      <path className="xm" d="M46 34h388v12H46zM54 278h372v10H54z" />
      <rect className="xb" x="76" y="56" width="328" height="42" rx="5" />
      <path className="xh" d="M150 72h150v5H150zM150 82h96v4h-96z" opacity=".75" />
      <circle className="xa" cx="112" cy="77" r="15" />
      <path className="xl-h" d="M105 74h14l2 11h-18zM108 74q0-6 4-6t4 6" />
      {times(10).map((i) => (
        <circle key={i} className={`xo s-bulb s-b${i % 3}`} cx={87 + i * 34} cy="61" r="2" />
      ))}

      {/* Window with shelves that fill up */}
      <rect className="xb" x="72" y="142" width="196" height="128" rx="3" />
      <path className="xn2" d="M78 148h184v116H78z" />
      <path className="xy" d="M104 148h18l20 116H84zM200 148h18l26 116h-62z" />
      <path className="xt" d="M78 196h184v5H78zM78 240h184v5H78z" />
      {[
        'M88 168h20v28H88zM92 162h12v6H92z',
        'M118 174h30v22h-30z',
        'M158 164h14v32h-14zM161 158h8v6h-8z',
        'M182 170h26v26h-26z',
        'M220 176h30v20h-30z',
        'M88 214h32v26H88z',
        'M132 220h14v20h-14zM135 214h8v6h-8z',
        'M154 212h26v28h-26z',
        'M190 218h28v22h-28z',
        'M228 210h18v30h-18zM232 204h10v6h-10z',
      ].map((d, i) => (
        <g key={i} className={`s-item s-i${i % 5}`}>
          <path className={['xa', 'xe', 'x4', 'xe2', 'xa2'][i % 5]} d={d} />
        </g>
      ))}
      <path
        className="xh"
        d="M92 178h12v8H92zM126 182h14v6h-14zM160 176h10v8h-10zM96 222h16v8H96zM161 220h12v8h-12zM231 220h12v8h-12z"
        opacity=".8"
      />
      <path className="xy2" d="M96 148h22l-40 92v-52zM146 148h10l-50 116H92z" />

      {/* Door: slides open now and then onto a lit room */}
      <rect className="xb" x="286" y="138" width="116" height="150" rx="3" />
      <path className="xn2" d="M292 144h104v144H292z" />
      <path className="xy" d="M330 144h28l38 144H292z" />
      <path className="xt" d="M318 244h52v6h-52zM322 250h44v38h-44z" />
      <path className="xa" d="M330 228h24v16h-24z" />
      <clipPath id="sx-door">
        <rect x="292" y="144" width="104" height="144" />
      </clipPath>
      <g clipPath="url(#sx-door)">
        <g className="s-doorl">
          <path className="xg" d="M292 144h52v144h-52z" />
          <path className="xl-s" d="M293 145h50v142h-50zM337 208v26" />
          <path className="xy2" d="M300 144h14l-22 70v-40z" />
        </g>
        <g className="s-doorr">
          <path className="xg" d="M344 144h52v144h-52z" />
          <path className="xl-s" d="M345 145h50v142h-50zM351 208v26" />
          <path className="xy2" d="M372 144h12l-40 112v-34z" />
        </g>
      </g>
      <ellipse className="xq" cx="240" cy="143" rx="184" ry="5" />
      {times(12).map((i) => (
        <path
          key={i}
          className={i % 2 ? 'xh' : 'xa'}
          d={`M${60 + i * strip} 100h${strip}l${i < 6 ? -2 : 2} 34a14 9 0 0 1-${strip} 0z`}
        />
      ))}

      {/* A delivery scooter and parcels outside */}
      <ellipse className="xq" cx="92" cy="324" rx="66" ry="5" />
      <path className="xe" d="M40 262h38v32H40z" />
      <path className="xp" d="M56 262h6v12h-6z" />
      <path
        className="xa"
        d="M42 296h52q8 0 12-8l10-30h10l8 40q2 12-10 12h-14l-6-4H66q-2-12-16-12-8 0-8 2z"
      />
      <path className="xb" d="M78 286h26q4 0 4 4v4H78z" />
      <path className="xl-s" d="M122 260l-6-16h-10M132 300l4 10" />
      <circle className="xh" cx="126" cy="262" r="4" />
      {[52, 132].map((x) => (
        <g key={x}>
          <circle className="xd" cx={x} cy="311" r="12" />
          <circle className="xt" cx={x} cy="311" r="5" />
        </g>
      ))}
      <Carton x={338} y={326} w={34} h={28} k={0} />
      <Carton x={373} y={326} w={26} h={20} k={2} />
    </>
  );
}

// ---------- Any other business ----------

/** Work coming in, going through and coming out: the trade's own icons around its sign. */
function Neutral({ icon, icons }: { icon: GlyphKey; icons: readonly GlyphKey[] }) {
  const tile = (x: number, y: number, name: GlyphKey, cls: string) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <rect className="xq" x="-25" y="-19" width="58" height="50" rx="13" />
      <rect className="xl" x="-29" y="-25" width="58" height="50" rx="13" />
      <rect className={`${cls} s-tile`} x="-29" y="-25" width="58" height="50" rx="13" />
      <svg className="xi" x="-13" y="-13" width="26" height="26">
        <Glyph name={name} />
      </svg>
    </g>
  );
  const pick = (n: number) => icons[n % icons.length]!;
  return (
    <>
      <rect className="xw" x="-900" y="-900" width="2280" height="2140" />
      <path
        className="xv"
        d={times(40)
          .map((i) => `M${-870 + i * 60} -700v1740M-900 ${-690 + i * 44}h2280`)
          .join('')}
      />
      <circle className="xy" cx="240" cy="170" r="210" />
      <circle className="xy" cx="240" cy="170" r="140" />
      <path
        className="xl-b"
        d="M89 70h41q14 0 14 14v72q0 14 14 14h32M89 170h101M89 270h41q14 0 14-14v-72q0-14 14-14M391 70h-41q-14 0-14 14v72q0 14-14 14h-32M391 170H290M391 270h-41q-14 0-14-14v-72q0-14-14-14"
      />
      <path className="xl-b" d="M31 70H-900M31 170H-900M31 270H-900M449 70h900M449 170h900M449 270h900" />
      {[70, 170, 270].map((y, i) => (
        <g key={y}>
          <g className={`s-run s-r${i}`}>
            <rect className="xo" x="89" y={y - 4} width="16" height="8" rx="4" />
          </g>
          <g className={`s-run2 s-r${i}`}>
            <rect className="xo" x="375" y={y - 4} width="16" height="8" rx="4" />
          </g>
        </g>
      ))}
      <g className="s-orbit">
        <circle className="xl-a" cx="240" cy="170" r="84" strokeDasharray="60 28" />
        <circle className="xo" cx="240" cy="86" r="6" />
        <circle className="xo" cx="167.300" cy="212" r="4" />
      </g>
      <g className="s-orbit s-back2">
        <circle className="xl-b" cx="240" cy="170" r="70" strokeDasharray="4 9" />
      </g>
      <circle className="xq" cx="240" cy="178" r="56" />
      <circle className="xl" cx="240" cy="170" r="56" />
      <circle className="xa" cx="240" cy="170" r="46" />
      <circle className="xy4" cx="228" cy="156" r="26" />
      <svg className="xi-on" x="214" y="144" width="52" height="52">
        <Glyph name={icon} />
      </svg>
      {tile(60, 70, pick(0), 'xj')}
      {tile(60, 170, pick(1), 'xj2')}
      {tile(60, 270, pick(2), 'xj3')}
      {tile(420, 70, pick(3), 'xj2')}
      {tile(420, 170, pick(4), 'xj3')}
      {tile(420, 270, pick(5), 'xj')}
    </>
  );
}

/** The scene of this business. `className` places it (hero picture, workflow panel, band). */
export function Scene({
  spec,
  icon,
  icons = [],
  className = '',
}: {
  spec: WebsiteSpec;
  /** The business's sign and the icons of its work, for the neutral scene */
  icon: GlyphKey;
  icons?: readonly GlyphKey[];
  className?: string;
}) {
  const key = sceneOf(spec);
  const around = [...new Set([...icons, ...lookOf(spec).spare])].filter((k) => k !== icon);
  const drawing = {
    machining: <Machining />,
    wholesale: <Wholesale />,
    transport: <Transport />,
    dairy: <Dairy />,
    clinic: <Clinic />,
    shop: <Shop />,
    neutral: <Neutral icon={icon} icons={around} />,
  }[key];
  return (
    <div className={`scn scn-${key} ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 480 340" focusable="false">
        {drawing}
      </svg>
    </div>
  );
}
