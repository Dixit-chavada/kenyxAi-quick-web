// Three drawings for the background of the client pages, for comparison: ?bg=a, ?bg=b, ?bg=c.
// When one is chosen, the other two and the switch in Backdrop.tsx go.

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Scene {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** Seconds, running faster or slower with the mood. */
  t: number;
  /** Loudness now, and a few seconds back: `heard(0)` is now. 0 to 1. */
  heard: (secondsAgo: number) => number;
  listening: boolean;
  /** Websites are being created: things leave the box instead of reaching it. */
  outward: boolean;
  /** The text and the box, which stay clean, and the box alone. */
  content: Area;
  box: Area | null;
  pointer: { x: number; y: number } | null;
  colours: { blue: string; cyan: string; yellow: string };
  /** With the glow on: the colours the pulses take turns in. */
  palette: string[] | null;
  /** The target is the round orb, not the box: the paths stop short of it and fade into its light. */
  orb: boolean;
  /** Radius of the orb's dotted orbit on screen, when the target is the orb */
  ring: number | null;
  /** A single still picture, for reduced motion: nothing lights up. */
  still: boolean;
}

const TAU = Math.PI * 2;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
const rgba = (rgb: string, a: number) => `rgb(${rgb} / ${clamp(a).toFixed(3)})`;
/** A fixed, even-looking number from 0 to 1 for each index. */
const scatter = (i: number) => Math.abs(Math.sin(i * 12.9898 + 1) * 43758.5453) % 1;

// ---------- A: agents at work ----------

/** How long a node stays lit after a pulse, in the drawing's seconds (shorter while working). */
const NODE_GLOW = 0.8;

type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point];

const along = ([a, b, c, d]: Curve, p: number): Point => {
  const q = 1 - p;
  const k = [q * q * q, 3 * q * q * p, 3 * q * p * p, p * p * p] as const;
  return [
    k[0] * a[0] + k[1] * b[0] + k[2] * c[0] + k[3] * d[0],
    k[0] * a[1] + k[1] * b[1] + k[2] * c[1] + k[3] * d[1],
  ];
};

/** From the sides where there is room for it, otherwise from below. */
/** How far outside the orb's dotted orbit the paths end. */
const ORBIT_CLEAR = 12;

function curves(s: Scene): { curve: Curve; back: boolean }[] {
  const { w, h, t, box, content, orb } = s;
  const list: { curve: Curve; back: boolean }[] = [];
  const goal = box ?? content;
  const room = goal.left;
  if (room > 110) {
    // Towards the orb the paths gather round its middle instead of meeting a straight edge.
    const mid = (goal.top + goal.bottom) / 2;
    const spread = orb ? (goal.bottom - goal.top) * 0.28 : (goal.bottom - goal.top) / 2;
    const top = Math.max(mid - spread, 0);
    const bottom = Math.min(mid + spread, h);
    const count = h > 700 ? 7 : 5;
    for (const back of [true, false]) {
      const n = back ? count - 1 : count;
      for (let i = 0; i < n; i++) {
        const share = n === 1 ? 0.5 : i / (n - 1);
        const from = h * (0.15 + 0.74 * share) + Math.sin(t * 0.35 + i * 1.7) * 7;
        const to = top + (bottom - top) * (back ? 0.2 + 0.6 * share : 0.16 + 0.68 * share);
        // At the orb a path ends just outside the dotted orbit, wherever its height meets the ring.
        // The orbit as measured on screen; the orb itself if it has none
        const ring = s.ring ?? (goal.right - goal.left) / 2;
        const end = orb
          ? (goal.left + goal.right) / 2 - Math.sqrt(Math.max(0, ring * ring - (to - mid) ** 2)) - ORBIT_CLEAR
          : room - (box ? 0 : 24);
        const half: Curve = [
          [-20, from],
          [room * 0.5, from],
          [room * 0.46, to],
          [end, to],
        ];
        list.push({ curve: half, back });
        list.push({ curve: half.map(([x, y]) => [w - x, y] as const) as unknown as Curve, back });
      }
    }
    return list;
  }
  if (h - content.bottom < 90) return list;
  const n = w < 500 ? 5 : 7;
  for (let i = 0; i < n; i++) {
    const side = (i / (n - 1)) * 2 - 1;
    const from = w / 2 + side * w * 0.62;
    const to = w / 2 + side * (goal.right - goal.left) * 0.36;
    const gap = h - content.bottom;
    list.push({
      back: i % 2 === 1,
      curve: [
        [from, h + 20],
        [from, h - gap * 0.5],
        [to, h - gap * 0.45],
        [to, content.bottom + (box && box.bottom > content.bottom - 4 ? 0 : 14)],
      ],
    });
  }
  return list;
}

export function agents(s: Scene) {
  const { ctx, t, colours, box, listening, outward, heard } = s;
  const all = curves(s);
  ctx.lineCap = 'round';
  all.forEach(({ curve, back }, i) => {
    const [a, b, c, d] = curve;
    const line = ctx.createLinearGradient(a[0], a[1], d[0], d[1]);
    const k = back ? 0.45 : 1;
    line.addColorStop(0, rgba(colours.blue, 0.05 * k));
    line.addColorStop(0.45, rgba(colours.blue, 0.3 * k));
    // Towards the orb a path fades out over its last stretch; at the box it meets the edge.
    line.addColorStop(s.orb ? 0.92 : 0.9, rgba(colours.blue, (s.orb ? 0.38 : 0.42) * k));
    line.addColorStop(1, rgba(colours.blue, box && !s.orb ? 0.42 * k : 0));
    ctx.strokeStyle = line;
    ctx.lineWidth = back ? 1 : 1.5;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.bezierCurveTo(...b, ...c, ...d);
    ctx.stroke();
    if (back) return;

    // A light pulse with a tail. Voices make it brighter, and more of them follow each other.
    const pair = Math.floor(i / 2);
    const colour = s.palette
      ? s.palette[pair % s.palette.length]!
      : pair % 3 === 1
        ? colours.cyan
        : colours.blue;
    const pulses = listening || outward ? 2 : 1;
    const rate = 0.085 + 0.02 * scatter(pair);
    // One relay node per path, somewhere in its middle third, staggered between neighbours.
    const node = 0.34 + 0.3 * scatter(pair + 9);
    let lit = 0;
    for (let n = 0; n < pulses; n++) {
      const turn = (t * rate + scatter(i + 40) + n / pulses) % 1;
      const head = outward ? 1 - turn : turn;
      // A pulse fades as it nears the end; towards the orb over longer, as if its light took it in.
      const fade = smooth(turn * 6) * smooth((1 - turn) * (s.orb ? 12 : 8));
      const strength = fade * (listening ? 0.45 + 0.55 * heard((1 - turn) * 1.2) : 0.9);
      // How long ago, in the drawing's seconds, this pulse passed the node
      const ago = (outward ? node - head : head - node) / rate;
      if (ago >= 0 && !s.still) lit = Math.max(lit, (1 - ago / NODE_GLOW) * Math.min(1, strength * 1.3));
      const tail = outward ? 0.13 : -0.13;
      const parts = 12;
      for (let j = 0; j < parts; j++) {
        const p = clamp(head + (tail * (parts - j)) / parts);
        const q = clamp(head + (tail * (parts - j - 1)) / parts);
        ctx.strokeStyle = rgba(colour, (strength * (j + 1)) / parts);
        ctx.lineWidth = 1 + (1.8 * (j + 1)) / parts;
        ctx.beginPath();
        ctx.moveTo(...along(curve, p));
        ctx.lineTo(...along(curve, q));
        ctx.stroke();
      }
      const [x, y] = along(curve, head);
      ctx.fillStyle = rgba(colour, strength * 0.2);
      ctx.beginPath();
      ctx.arc(x, y, 8 + (listening ? heard(0) * 5 : 0), 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba(colour, strength);
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, TAU);
      ctx.fill();
    }

    // The node: hollow at rest; filled, glowing and ringed in the pulse's colour for a moment after one passes.
    const [x, y] = along(curve, node);
    const g = clamp(lit);
    if (g > 0.01) {
      ctx.fillStyle = rgba(colour, 0.22 * g);
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(colour, 0.5 * g);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 4.5 + (1 - g) * 10, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, TAU);
    ctx.fill();
    if (g > 0.01) {
      ctx.fillStyle = rgba(colour, g);
      ctx.fill();
    }
    ctx.strokeStyle = rgba(g > 0.4 ? colour : pair === 2 ? colours.yellow : colours.blue, 0.85);
    ctx.lineWidth = 2;
    ctx.stroke();
    // A small port where the path meets the box
    if (box && !s.orb) {
      ctx.fillStyle = rgba(colours.blue, 0.6);
      ctx.beginPath();
      ctx.arc(...d, 2.5, 0, TAU);
      ctx.fill();
    }
  });
}

// ---------- B: living dot field ----------

const SHADES = 10;

export function dots({ ctx, w, h, t, colours, content, box, listening, outward, heard, pointer }: Scene) {
  const step = w < 500 ? 20 : 24;
  const cx = w / 2;
  const goal = box ?? content;
  const cy = (goal.top + Math.min(goal.bottom, h)) / 2;
  const halfW = (goal.right - goal.left) / 2;
  const halfH = (Math.min(goal.bottom, h) - goal.top) / 2;
  // Dots of one colour and shade are drawn in one go.
  const layers = new Map<string, Path2D>();
  const offset = (cx % step) - step;
  for (let gx = offset; gx < w + step; gx += step) {
    for (let gy = step / 2; gy < h + step; gy += step) {
      const dx = Math.abs(gx - cx);
      const away = Math.hypot(Math.max(0, dx - halfW), Math.max(0, Math.abs(gy - cy) - halfH));
      let wave: number;
      if (listening) wave = smooth(heard(away / 420) * 1.25) * smooth(1.1 - away / 1100);
      else if (outward) wave = smooth(Math.sin(away * 0.012 - t * 1.1) * 0.9);
      else {
        wave = smooth(
          0.5 * Math.sin(dx * 0.0052 - gy * 0.0034 - t * 0.42) +
            0.5 * Math.sin(dx * 0.0029 + gy * 0.0061 + t * 0.27) +
            0.08,
        );
      }
      const near = pointer ? smooth(1 - Math.hypot(gx - pointer.x, gy - pointer.y) / 150) : 0;
      const value = Math.max(wave, near * 0.9);
      const shade = Math.round(value * SHADES);
      const pick = scatter(gx * 0.71 + gy * 3.13);
      const name = shade === 0 ? 'blue' : pick > 0.965 ? 'yellow' : pick > 0.62 ? 'cyan' : 'blue';
      const key = `${name} ${shade}`;
      let path = layers.get(key);
      if (!path) layers.set(key, (path = new Path2D()));
      const r = 1.15 + 1.75 * (shade / SHADES);
      path.moveTo(gx + r, gy);
      path.arc(gx, gy, r, 0, TAU);
    }
  }
  for (const [key, path] of layers) {
    const [name, shade] = key.split(' ') as [keyof typeof colours, string];
    const v = Number(shade) / SHADES;
    ctx.fillStyle = rgba(colours[name], 0.2 + 0.75 * v);
    ctx.fill(path);
  }
}

// ---------- C: voice ribbon ----------

export function ribbon({ ctx, w, h, t, colours, content, listening, outward, heard }: Scene) {
  const room = h - content.bottom;
  // Below the text if there is space, otherwise at the lower edge and cleared behind the text.
  const middle = room > 120 ? content.bottom + room * 0.56 : h - 80;
  const reach = room > 120 ? Math.min(room * 0.36, 150) : 60;
  const loud = listening ? heard(0) : 0;
  const height = reach * (listening ? 0.34 + 0.66 * loud : outward ? 0.75 : 0.6);
  const count = w < 500 ? 9 : 16;
  const paint = (rgb: string, a: number) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    for (const [at, k] of [
      [0, 0],
      [0.16, 0.75],
      [0.5, 1],
      [0.84, 0.75],
      [1, 0],
    ] as const) {
      g.addColorStop(at, rgba(rgb, a * k));
    }
    return g;
  };
  const [blue, cyan] = [colours.blue, colours.cyan].map((c) => c.split(' ').map(Number)) as [
    number[],
    number[],
  ];
  const step = Math.max(8, w / 160);
  for (let i = 0; i < count; i++) {
    const p = i / (count - 1);
    const accent = i === Math.round(count * 0.62);
    const mixed = blue.map((v, k) => Math.round(v + (cyan[k]! - v) * p)).join(' ');
    ctx.strokeStyle = paint(accent ? colours.yellow : mixed, accent ? 0.95 : 0.75 - 0.3 * Math.abs(p - 0.35));
    ctx.lineWidth = accent ? 2 : 1.4;
    ctx.beginPath();
    for (let x = 0; x <= w + step; x += step) {
      const u = (x - w / 2) / Math.max(w, 700);
      // Distance from the middle, rounded at zero: both halves mirror each other and flow outwards.
      const d = Math.sqrt(u * u + 0.0025);
      const swell = Math.exp(-((u * 2.3) ** 2));
      const main = Math.sin(d * 7.2 - t * 0.5 + p * 1.5);
      const fine = Math.sin(d * 13 - t * 0.36 + p * 2.6) * 0.35;
      const twist = Math.sin(d * 4.1 - t * 0.22) * (p - 0.5) * 0.9;
      const voice = listening ? Math.sin(d * 34 - t * 3 + p * 1.2) * 0.22 * heard(d * 1.4) : 0;
      const y = middle + height * (0.3 + 0.7 * swell) * ((main + fine) * 0.62 + twist + voice);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
