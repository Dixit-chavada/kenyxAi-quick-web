/** @jsxRuntime automatic */
import type { ReactNode } from 'react';

/*
 * Line art of each trade, drawn inline so the CSP needs no image source, and animated only by the
 * stylesheet (so reduced motion stops it). Every motif sits on a 1200 x 600 canvas and is scaled to
 * cover its area. Classes the stylesheet animates:
 *   .ln    a faint structural line
 *   .draw  a line that draws itself in when the page opens
 *   .flow  a short light that travels along its path, over and over
 *   .spin / .spin-r  a part that turns slowly (clockwise / anticlockwise)
 * Paths with a travelling light use pathLength="1000" so every light has the same length.
 */
export const MOTIF_KEYS = [
  'circuit',
  'machine',
  'gears',
  'ecg',
  'petals',
  'network',
  'frame',
  'lathe',
  'blueprint',
  'signal',
  'terminal',
] as const;
export type MotifKey = (typeof MOTIF_KEYS)[number];

const round = (n: number) => Math.round(n * 10) / 10;

/** A spur gear as one closed path. */
function gearPath(cx: number, cy: number, r: number, teeth: number): string {
  const root = r * 0.84;
  const step = (Math.PI * 2) / teeth;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    for (const [angle, radius] of [
      [a, root],
      [a + step * 0.12, r],
      [a + step * 0.42, r],
      [a + step * 0.54, root],
    ] as const)
      pts.push(`${round(cx + Math.cos(angle) * radius)} ${round(cy + Math.sin(angle) * radius)}`);
  }
  return `M${pts.join('L')}Z`;
}

function Gear({
  x,
  y,
  r,
  teeth,
  reverse = false,
}: {
  x: number;
  y: number;
  r: number;
  teeth: number;
  reverse?: boolean;
}) {
  return (
    <g className={reverse ? 'spin-r' : 'spin'}>
      <path className="draw" pathLength={1000} d={gearPath(x, y, r, teeth)} />
      <circle className="ln" cx={x} cy={y} r={r * 0.55} />
      <circle className="ln" cx={x} cy={y} r={r * 0.16} />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3;
        return (
          <line
            key={i}
            className="ln"
            x1={round(x + Math.cos(a) * r * 0.16)}
            y1={round(y + Math.sin(a) * r * 0.16)}
            x2={round(x + Math.cos(a) * r * 0.55)}
            y2={round(y + Math.sin(a) * r * 0.55)}
          />
        );
      })}
    </g>
  );
}

/** An integrated circuit with pins on all four sides. */
function Chip({ x, y, w, h, pins }: { x: number; y: number; w: number; h: number; pins: number }) {
  const along = (len: number) => Array.from({ length: pins }, (_, i) => ((i + 1) * len) / (pins + 1));
  return (
    <g className="chip-art">
      <rect className="draw body" pathLength={1000} x={x} y={y} width={w} height={h} rx="8" />
      <rect className="ln" x={x + w * 0.16} y={y + h * 0.18} width={w * 0.68} height={h * 0.64} rx="4" />
      <circle className="ln" cx={x + 14} cy={y + 14} r="4" />
      {along(h).map((d) => (
        <g key={`v${d}`}>
          <line className="ln" x1={x - 12} y1={y + d} x2={x} y2={y + d} />
          <line className="ln" x1={x + w} y1={y + d} x2={x + w + 12} y2={y + d} />
        </g>
      ))}
      {along(w).map((d) => (
        <g key={`h${d}`}>
          <line className="ln" x1={x + d} y1={y - 12} x2={x + d} y2={y} />
          <line className="ln" x1={x + d} y1={y + h} x2={x + d} y2={y + h + 12} />
        </g>
      ))}
    </g>
  );
}

/** A path drawn as a faint trace with a light travelling along it. */
function Trace({ d, ends = [] }: { d: string; ends?: [number, number][] }) {
  return (
    <>
      <path className="ln trace" d={d} />
      <path className="flow" pathLength={1000} d={d} />
      {ends.map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} className="via" cx={cx} cy={cy} r="5" />
      ))}
    </>
  );
}

const MOTIFS: Record<MotifKey, ReactNode> = {
  terminal: (
    <>
      {/* A code window and a node graph: abstract bars, never readable text */}
      <rect className="draw" pathLength={1000} x="640" y="90" width="500" height="330" rx="14" />
      <path className="ln" d="M640 132H1140" />
      <circle className="ln" cx="666" cy="111" r="6" />
      <circle className="ln" cx="688" cy="111" r="6" />
      <circle className="ln" cx="710" cy="111" r="6" />
      <path
        className="ln"
        d="M676 170H760M776 170H900M700 202H820M836 202H1000M700 234H780M724 266H880M896 266H960M724 298H840M700 330H800M676 362H740"
      />
      <path className="flow" pathLength={1000} d="M676 170H760M776 170H900M700 202H820M836 202H1000" />
      <rect className="cursor" x="756" y="352" width="14" height="20" rx="2" />
      <path className="ln" d="M560 470L700 520L860 470L1020 540L1160 480M700 520V600M1020 540V600" />
      <path className="flow" pathLength={1000} d="M560 470L700 520L860 470L1020 540L1160 480" />
      <circle className="node" cx="560" cy="470" r="8" />
      <circle className="node hub" cx="700" cy="520" r="11" />
      <circle className="node" cx="860" cy="470" r="8" />
      <circle className="node hub" cx="1020" cy="540" r="11" />
      <circle className="node" cx="1160" cy="480" r="8" />
      <path className="ln" d="M80 120H300M80 150H240M80 180H280" opacity=".5" />
    </>
  ),
  lathe: (
    <>
      {/* A lathe: bed, headstock with chuck, workpiece, tool post and tailstock */}
      <rect className="draw" pathLength={1000} x="140" y="420" width="900" height="44" rx="4" />
      <path className="ln" d="M180 464V540M1000 464V540M150 540H1030" />
      <rect className="draw" pathLength={1000} x="160" y="250" width="190" height="170" rx="6" />
      <g className="spin">
        <circle className="draw" pathLength={1000} cx="390" cy="330" r="62" />
        <path className="ln" d="M390 268V300M336 361L364 345M444 361L416 345" />
        <circle className="ln" cx="390" cy="330" r="22" />
      </g>
      <rect className="ln" x="452" y="314" width="420" height="32" />
      <path className="ln" d="M520 314V346M600 314V346M700 314V346M800 314V346" />
      <path className="draw" pathLength={1000} d="M600 420V380H660V400L640 420M612 380L630 352" />
      <rect className="draw" pathLength={1000} x="890" y="286" width="130" height="134" rx="6" />
      <path className="ln" d="M872 330H890M940 286V250M1020 360H1080" />
      <path className="flow" pathLength={1000} d="M452 330H872" />
      <path className="ln" d="M452 200H872M452 190V210M872 190V210" />
    </>
  ),
  blueprint: (
    <>
      {/* A dimensioned part drawing: a stepped shaft in elevation and its end view */}
      <path
        className="draw"
        pathLength={1000}
        d="M160 250H300V210H560V230H760V270H900V330H760V370H560V390H300V350H160Z"
      />
      <path className="ln" d="M140 300H920" strokeDasharray="18 8 4 8" />
      <path className="ln" d="M300 210V390M560 210V390M760 230V370" />
      <path className="ln" d="M160 460V420M300 460V420M560 460V420M760 460V420M900 460V420" />
      <path className="ln" d="M160 450H900M168 444L160 450L168 456M892 444L900 450L892 456" />
      <path className="ln" d="M160 490H560M168 484L160 490L168 496M552 484L560 490L552 496" />
      <path className="ln" d="M90 250V350M84 258L90 250L96 258M84 342L90 350L96 342" />
      <circle className="draw" pathLength={1000} cx="1080" cy="300" r="90" />
      <circle className="ln" cx="1080" cy="300" r="50" />
      <path className="ln" d="M970 300H1190M1080 190V410" strokeDasharray="18 8 4 8" />
      <path className="flow" pathLength={1000} d="M160 450H900" />
      <rect className="ln" x="900" y="500" width="280" height="80" />
      <path className="ln" d="M900 530H1180M1040 500V580" />
    </>
  ),
  signal: (
    <>
      {/* Test-bench traces: a sine, a square wave and a pulse train on a scope grid */}
      <path className="ln" d="M0 150H1200M0 300H1200M0 450H1200" />
      <path
        className="draw"
        pathLength={1000}
        d="M0 150C50 90 100 90 150 150S250 210 300 150 400 90 450 150 550 210 600 150 700 90 750 150 850 210 900 150 1000 90 1050 150 1150 210 1200 150"
      />
      <path
        className="draw"
        pathLength={1000}
        d="M0 330H80V270H200V330H320V270H440V330H560V270H680V330H800V270H920V330H1040V270H1160V330H1200"
      />
      <path
        className="flow"
        pathLength={1000}
        d="M0 330H80V270H200V330H320V270H440V330H560V270H680V330H800V270H920V330H1040V270H1160V330H1200"
      />
      <path
        className="ln"
        d="M0 470H140V420H160V470H340V420H360V470H540V420H560V470H740V420H760V470H940V420H960V470H1200"
      />
      <path
        className="flow"
        pathLength={1000}
        d="M0 150C50 90 100 90 150 150S250 210 300 150 400 90 450 150 550 210 600 150 700 90 750 150 850 210 900 150 1000 90 1050 150 1150 210 1200 150"
      />
    </>
  ),
  circuit: (
    <>
      <Trace d="M0 118H250L310 178H700L742 220H808" ends={[[0, 118]]} />
      <Trace d="M0 298H180L240 240H560L604 248H808" />
      <Trace d="M0 470H120L170 420H288" ends={[[120, 470]]} />
      <Trace d="M402 432H520L560 392H660L704 290H808" />
      <Trace d="M940 188V110L990 60H1200" ends={[[1200, 60]]} />
      <Trace d="M992 236H1080L1120 196H1200" />
      <Trace d="M992 290H1060L1110 340V460L1150 500H1200" ends={[[1110, 400]]} />
      <Trace d="M900 332V420L860 460H560L520 500V600" ends={[[560, 460]]} />
      <Trace d="M345 482V540L385 580H760L800 540H1200" />
      <Trace d="M345 388V350L320 325H0" ends={[[160, 325]]} />
      <Trace d="M860 188V40L900 0" />
      <Chip x={820} y={200} w={160} h={120} pins={5} />
      <Chip x={300} y={400} w={90} h={70} pins={3} />
      <Chip x={1040} y={380} w={60} h={50} pins={2} />
    </>
  ),
  machine: (
    <>
      {/* A vertical machining centre: base, table, workpiece, column, spindle head and tool */}
      <rect className="draw" pathLength={1000} x="600" y="452" width="520" height="56" rx="4" />
      <rect className="draw" pathLength={1000} x="660" y="412" width="380" height="40" rx="3" />
      <rect className="ln" x="790" y="372" width="150" height="40" />
      <rect className="draw" pathLength={1000} x="990" y="110" width="96" height="342" rx="4" />
      <rect className="draw" pathLength={1000} x="790" y="140" width="200" height="86" rx="6" />
      <rect className="ln" x="846" y="226" width="44" height="74" />
      <path className="ln" d="M856 300H880L874 336H862Z" />
      <path className="ln" d="M1006 130V430M1070 130V430M680 432H1020M620 480H1100" />
      <path className="flow" pathLength={1000} d="M868 336V372" />
      {/* Dimension lines: ticks and arrows, no figures */}
      <path
        className="ln"
        d="M660 540H1040M660 530V550M1040 530V550M668 534L660 540L668 546M1032 534L1040 540L1032 546"
      />
      <path className="ln" d="M1140 110V452M1130 110H1150M1130 452H1150" />
      <Gear x={250} y={190} r={110} teeth={16} />
      <Gear x={418} y={318} r={74} teeth={11} reverse />
      <Gear x={1150} y={560} r={60} teeth={10} reverse />
      <circle className="ln" cx="250" cy="190" r="140" strokeDasharray="4 10" />
    </>
  ),
  gears: (
    <>
      {/* A wheel, a gear pair and a spanner */}
      <g className="spin">
        <circle className="draw" pathLength={1000} cx="930" cy="300" r="170" />
        <circle className="ln" cx="930" cy="300" r="128" />
        <circle className="ln" cx="930" cy="300" r="34" />
        {[0, 1, 2, 3, 4].map((i) => {
          const a = (i * 2 * Math.PI) / 5;
          return (
            <line
              key={i}
              className="ln"
              x1={round(930 + Math.cos(a) * 34)}
              y1={round(300 + Math.sin(a) * 34)}
              x2={round(930 + Math.cos(a) * 128)}
              y2={round(300 + Math.sin(a) * 128)}
            />
          );
        })}
      </g>
      <Gear x={240} y={200} r={100} teeth={15} />
      <Gear x={392} y={318} r={68} teeth={10} reverse />
      <path
        className="draw"
        pathLength={1000}
        d="M520 520L660 380A46 46 0 1 1 700 420L560 560A28 28 0 0 1 520 520Z"
      />
      <path className="flow" pathLength={1000} d="M0 560H380L420 520H1200" />
    </>
  ),
  ecg: (
    <>
      <path className="ln" d="M0 300H1200" />
      <path
        className="draw ecg"
        pathLength={1000}
        d="M0 300H170L190 280L210 300H250L268 150L290 440L312 230L330 300H560L580 280L600 300H640L658 150L680 440L702 230L720 300H950L970 280L990 300H1030L1048 150L1070 440L1092 230L1110 300H1200"
      />
      <path
        className="flow"
        pathLength={1000}
        d="M0 300H170L190 280L210 300H250L268 150L290 440L312 230L330 300H560L580 280L600 300H640L658 150L680 440L702 230L720 300H950L970 280L990 300H1030L1048 150L1070 440L1092 230L1110 300H1200"
      />
      {[
        [120, 120],
        [460, 520],
        [880, 110],
        [1120, 500],
      ].map(([x, y]) => (
        <path key={x} className="ln" d={`M${x! - 16} ${y}H${x! + 16}M${x} ${y! - 16}V${y! + 16}`} />
      ))}
    </>
  ),
  petals: (
    <>
      <g className="spin slow">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <ellipse
            key={i}
            className={i % 2 ? 'ln' : 'draw'}
            pathLength={1000}
            cx="940"
            cy="300"
            rx="170"
            ry="62"
            transform={`rotate(${i * 22.5} 940 300)`}
          />
        ))}
      </g>
      <circle className="ln" cx="940" cy="300" r="28" />
      <path
        className="draw"
        pathLength={1000}
        d="M60 560C220 420 300 300 280 120M280 120C380 220 380 380 60 560"
      />
      <path className="ln" d="M120 520C200 440 250 360 262 260" />
      <path className="flow" pathLength={1000} d="M0 470C300 380 520 520 760 420S1100 300 1200 360" />
    </>
  ),
  network: (
    <>
      {(
        [
          [140, 140, 380, 260],
          [380, 260, 640, 160],
          [380, 260, 520, 460],
          [640, 160, 900, 280],
          [520, 460, 900, 280],
          [900, 280, 1080, 120],
          [900, 280, 1100, 470],
          [640, 160, 760, 40],
          [140, 140, 200, 420],
          [200, 420, 520, 460],
        ] as const
      ).map(([a, b, c, d]) => (
        <Trace key={`${a}${b}${c}${d}`} d={`M${a} ${b}L${c} ${d}`} />
      ))}
      {(
        [
          [140, 140],
          [380, 260],
          [640, 160],
          [520, 460],
          [900, 280],
          [1080, 120],
          [1100, 470],
          [760, 40],
          [200, 420],
        ] as const
      ).map(([x, y], i) => (
        <circle key={i} className={i === 4 ? 'node hub' : 'node'} cx={x} cy={y} r={i === 4 ? 16 : 9} />
      ))}
    </>
  ),
  frame: (
    <>
      {/* A building frame going up, with a tower crane */}
      <path
        className="draw"
        pathLength={1000}
        d="M640 560V240H1000V560M640 480H1000M640 400H1000M640 320H1000M730 560V240M820 560V240M910 560V240"
      />
      <path className="ln" d="M640 480L730 400M730 480L820 400M820 480L910 400M910 480L1000 400" />
      <path
        className="draw"
        pathLength={1000}
        d="M300 560V90M340 560V90M300 90H340M220 90H1080M300 90L240 40H400L340 90"
      />
      <path
        className="ln"
        d="M300 140L340 180M340 140L300 180M300 240L340 280M340 240L300 280M300 340L340 380M340 340L300 380"
      />
      <path className="flow" pathLength={1000} d="M220 90H1080" />
      <path className="ln" d="M820 90V200M800 200H840V226H800Z" />
      <path className="ln" d="M0 560H1200" />
    </>
  ),
};

/** The motif for a template, or nothing. Decorative only. */
export function Motif({ name }: { name: MotifKey | null }) {
  if (!name) return null;
  return (
    <svg
      className={`motif motif-${name}`}
      viewBox="0 0 1200 600"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      {MOTIFS[name]}
    </svg>
  );
}
