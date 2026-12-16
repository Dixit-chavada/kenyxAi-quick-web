import { useEffect, useRef, useSyncExternalStore } from 'react';
import { recorder } from '../recorder/recorder.ts';
import { agents, dots, ribbon, type Area, type Scene } from './backdrops.ts';

/** calm: waiting. listen: follows the microphone. work: the server is busy. still: someone reads or decides. */
export type Mood = 'calm' | 'listen' | 'work' | 'still';

// What is on screen decides that the AI is at work, not how the page was reached: a meeting opened from a
// link or the admin panel, or a transcript sent on by itself, shows the orb without a recording before it.
let atWork = 0;
const told = new Set<() => void>();
const tell = () => told.forEach((changed) => changed());
const follow = (changed: () => void) => {
  told.add(changed);
  return () => void told.delete(changed);
};

/** Called by what shows the AI at work (the orb): while it is shown, the background works too. */
export function useShowsWork() {
  useEffect(() => {
    atWork++;
    tell();
    return () => {
      atWork--;
      tell();
    };
  }, []);
}

/** Whether something on screen shows the AI at work. */
export const useWorkShown = () => useSyncExternalStore(follow, () => atWork > 0);

const DRAWINGS = { a: agents, b: dots, c: ribbon };

/** Temporary, for choosing: ?bg=a|b|c, remembered until the tab is closed. */
function chosen(): keyof typeof DRAWINGS {
  const asked = new URLSearchParams(location.search).get('bg');
  if (asked && asked in DRAWINGS) sessionStorage.setItem('bg', asked);
  const kept = sessionStorage.getItem('bg');
  return kept && kept in DRAWINGS ? (kept as keyof typeof DRAWINGS) : 'a';
}

/** Frames per second: few while waiting, where everything moves slowly; more when it follows a voice or work. */
const FRAME_MS = { calm: 1000 / 15, listen: 1000 / 30, work: 1000 / 24, still: 1000 / 15 };
const MEASURE_MS = 400;
/** How softly the drawing ends before the text, in pixels, and how coarse that mask may be. */
const SOFT = 130;
const COARSE = 8;
/** Height from the top of the page that is cleared, for the logo and the account button. */
const TOP_CLEAR = 150;
/** Room beside the box from which the first drawing reaches it; with less, its paths come from below. */
const SIDE_ROOM = 110;

/** White over the text and the box with a soft edge, made once per layout and stretched over the page. */
function maskOf(w: number, h: number, { left, top, right, bottom }: Area, soft: number) {
  const mask = document.createElement('canvas');
  mask.width = Math.ceil(w / COARSE);
  mask.height = Math.ceil(h / COARSE);
  const ctx = mask.getContext('2d')!;
  const image = ctx.createImageData(mask.width, mask.height);
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const dx = Math.max(left - x * COARSE, 0, x * COARSE - right);
      const dy = Math.max(top - y * COARSE, 0, y * COARSE - bottom);
      const v = Math.max(0, 1 - Math.max(0, Math.hypot(dx, dy) - 16) / soft);
      image.data[(y * mask.width + x) * 4 + 3] = 255 * v * v * (3 - 2 * v);
    }
  }
  ctx.putImageData(image, 0, 0);
  return mask;
}

/** Decoration behind the client pages. Colours, strength and speed are tokens in styles.css. */
export function Backdrop({ mood }: { mood: Mood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(mood);
  const wake = useRef(() => {});

  useEffect(() => {
    now.current = mood;
    wake.current();
  }, [mood]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const name = chosen();
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const css = getComputedStyle(el);
    const token = (key: string) => css.getPropertyValue(`--bg-${key}`).trim();
    const colours = { blue: token('blue'), cyan: token('cyan'), yellow: token('yellow') };
    const glowing = document.documentElement.classList.contains('glow') && Number(token('glow')) > 0;
    const palette = glowing ? ['blue', 'cyan', 'violet', 'pink', 'amber'].map((c) => token(c)) : null;
    const strength = Number(token('strength'));
    const levels = new Array<number>(90).fill(0); // three seconds
    let speed = 0;
    let t = 20;
    let frame = 0;
    let last = 0;
    let measured = 0;
    let layout = '';
    let mask: HTMLCanvasElement | null = null;
    let pointer: Scene['pointer'] = null;
    let w = 0;
    let h = 0;
    let content: Area = { left: 0, top: 0, right: 0, bottom: 0 };
    let box: Area | null = null;
    let orb = false;
    let ring: number | null = null;

    const areaOf = (e: Element): Area => {
      const r = e.getBoundingClientRect();
      const top = r.top + window.scrollY;
      return { left: r.left, top, right: r.right, bottom: top + r.height };
    };
    const measure = () => {
      w = el.clientWidth;
      h = el.clientHeight;
      // Not laid out yet, or hidden: nothing to draw on.
      if (!(w > 0 && h > 0)) {
        layout = '';
        mask = null;
        return;
      }
      const main = document.querySelector('main');
      const parts = [...(main?.querySelector('.home') ?? main ?? document.body).children]
        .filter((e) => e !== el)
        .map(areaOf);
      const shown = parts.filter((p) => p.bottom > p.top);
      content = {
        left: Math.min(...shown.map((p) => p.left), w / 2),
        right: Math.max(...shown.map((p) => p.right), w / 2),
        top: Math.min(...shown.map((p) => p.top), h / 2),
        bottom: Math.max(...shown.map((p) => p.bottom), h / 2),
      };
      // The paths meet the box, or the orb that takes its place while the AI works
      const found = main?.querySelector('.orb-body, .box');
      box = found ? areaOf(found) : null;
      orb = !!found?.classList.contains('orb-body');
      const orbit = orb ? main?.querySelector('.orb-orbit')?.getBoundingClientRect() : null;
      ring = orbit ? orbit.width / 2 : null;
      const next = JSON.stringify([w, h, content, orb, ring]);
      if (next === layout) return;
      layout = next;
      const scale = Math.min(devicePixelRatio, 2);
      el.width = Math.round(w * scale);
      el.height = Math.round(h * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      mask = maskOf(w, h, content, w < 500 ? SOFT / 2 : SOFT);
    };
    // Between two measurements the loudness is interpolated, so drawings that read it along a line stay smooth.
    const heard = (ago: number) => {
      const at = Math.min(levels.length - 1, Math.max(0, ago * 30));
      const i = Math.floor(at);
      const next = levels[Math.min(levels.length - 1, i + 1)]!;
      return levels[i]! + (next - levels[i]!) * (at - i);
    };
    const draw = () => {
      if (!layout) return;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = strength;
      ctx.clearRect(0, 0, w, h);
      DRAWINGS[name]({
        ctx,
        w,
        h,
        t,
        heard,
        listening: now.current === 'listen',
        outward: now.current === 'work',
        content,
        box,
        pointer,
        colours,
        palette,
        orb,
        ring,
        still: still.matches,
      });
      // The paths of the first drawing end at the sides of the box by themselves; otherwise they fade like the others.
      if ((name === 'a' && box && box.left > SIDE_ROOM) || !mask) return;
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0, w, h);
      // The top line with the logo stays clean too.
      const top = ctx.createLinearGradient(0, 0, 0, TOP_CLEAR);
      top.addColorStop(0, '#fff');
      top.addColorStop(0.55, '#fff');
      top.addColorStop(1, 'rgb(255 255 255 / 0)');
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, w, TOP_CLEAR);
    };

    // Browsers stop these frames in a hidden tab.
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      const passed = time - last;
      if (passed < FRAME_MS[now.current] - 2) return;
      last = time;
      if (time - measured > MEASURE_MS) {
        measured = time;
        measure();
      }
      const listening = now.current === 'listen';
      const aim = Number(token(now.current));
      speed += (aim - speed) * 0.06;
      t += (Math.min(passed, 100) / 1000) * speed;
      const before = levels[0]!;
      const level = listening ? recorder.level : 0;
      levels.pop();
      levels.unshift(before + (level - before) * (level > before ? 0.5 : 0.12));
      draw();
      // Settled: nothing moves any more, so nothing is drawn any more.
      if (aim === 0 && speed < 0.01 && levels[0]! < 0.01 && !pointer) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const start = () => {
      if (still.matches) {
        measure();
        draw();
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    wake.current = start;

    const resized = new ResizeObserver(() => {
      measure();
      draw();
    });
    resized.observe(el);
    resized.observe(document.body);
    const move = (e: PointerEvent) => {
      if (name !== 'b' || e.pointerType !== 'mouse' || now.current === 'still') return;
      pointer = { x: e.clientX, y: e.clientY + window.scrollY };
    };
    const leave = () => (pointer = null);
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    still.addEventListener('change', start);
    measure();
    start();
    return () => {
      cancelAnimationFrame(frame);
      wake.current = () => {};
      resized.disconnect();
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      still.removeEventListener('change', start);
    };
  }, []);

  return <canvas ref={canvas} className="backdrop" data-mood={mood} aria-hidden />;
}

/** Soft colour in the corners of the page, under the drawing. Shown only with the glow (lib/glow.ts). */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden>
      <i />
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
