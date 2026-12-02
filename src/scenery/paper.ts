import type { SceneParams } from './types';
import type { Palette } from './palette';
import type { Layout } from './layout';
import { rnd, mulberry32 } from './rng';
import { css, type RGB } from './color';
import { staticCanvas } from '../gl/renderer';

export type Pt = [number, number];
type Ctx = CanvasRenderingContext2D;

/** Render context handed to every layer: the params plus everything derived from them. */
export interface RC {
  ctx: Ctx;
  w: number; h: number; S: number;
  p: SceneParams;
  pal: Palette;
  L: Layout;
  /** Stepped frame number and stepped time (seconds). */
  frame: number; t: number;
  /** Beat count (fractional), stepped. */
  beat: number;
  pulse: number; energy: number;
  /** Show-light presence 0..1 (from dayness). */
  lights: number;
  jitter: boolean; seed: number;
  /** Hard paper shadow colour for within-layer overlaps. */
  shadowCss: string;
  /** Where glows go. The compositor points this at a separate additive surface so glows cast no paper shadow. */
  gctx?: Ctx;
}

// ---------- geometry ----------

/** Subdivide a polygon and nudge each point sideways: a hand-cut paper edge. Stable for a given seed. */
export function wobblePts(pts: Pt[], seed: number, amp: number, seg: number, closed = true): Pt[] {
  const r = mulberry32(seed);
  const out: Pt[] = [];
  const n = pts.length;
  const edges = closed ? n : n - 1;
  for (let i = 0; i < edges; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.max(1, Math.round(len / seg));
    const nx = -dy / len, ny = dx / len;
    for (let j = 0; j < k; j++) {
      const f = j / k;
      const o = (r() - 0.5) * 2 * amp;
      out.push([a[0] + dx * f + nx * o, a[1] + dy * f + ny * o]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

export function toPath(pts: Pt[], path = new Path2D(), closed = true): Path2D {
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
  if (closed) path.closePath();
  return path;
}

/** A wobbly hand-cut path from a polygon. amp and seg are in pixels. */
export function cut(pts: Pt[], seed: number, amp: number, seg: number, path?: Path2D): Path2D {
  return toPath(wobblePts(pts, seed, amp, seg), path);
}

export function circlePts(cx: number, cy: number, r: number, n = Math.max(10, Math.round(r / 3))): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

export function ellipsePts(cx: number, cy: number, rx: number, ry: number, n = 24, a0 = 0, a1 = Math.PI * 2): Pt[] {
  const out: Pt[] = [];
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
  const m = full ? n : n + 1;
  for (let i = 0; i < m; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

export function rectPts(x: number, y: number, w: number, h: number): Pt[] {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** Wobbly circle path. */
export function cutCircle(cx: number, cy: number, r: number, seed: number, S: number, path?: Path2D): Path2D {
  return cut(circlePts(cx, cy, r, Math.max(9, Math.round(r / (6 * S)))), seed, 1.1 * S, 1e9, path);
}

export function cutRect(x: number, y: number, w: number, h: number, seed: number, S: number, path?: Path2D): Path2D {
  return cut(rectPts(x, y, w, h), seed, 1.0 * S, 16 * S, path);
}

// ---------- geometry cache ----------

const geo = new Map<string, Path2D>();
let geoKey = '';

/** Memoise a static path for the current canvas size and seed. */
export function geom(rc: RC, key: string, build: () => Path2D): Path2D {
  const k = `${rc.w}x${rc.h}|${rc.seed}`;
  if (k !== geoKey) { geo.clear(); geoKey = k; }
  let g = geo.get(key);
  if (!g) { g = build(); geo.set(key, g); }
  return g;
}

// ---------- drawing ----------

/** True when drawing into a WebGL recording context (see gl/recorder.ts). */
const isGL = (c: Ctx) => !!(c as unknown as Record<symbol, unknown>)[Symbol.for('crab.glRecorder')];
/** True when the scenery is being drawn with WebGL. */
export const glMode = (rc: RC) => isGL(rc.ctx);

/**
 * Time for an animated shape (a fluttering flag). With WebGL a shape that changes is a new piece to
 * draw, so there it loops through n shapes over one `period` of the motion instead; elsewhere it
 * is the stepped time.
 */
export function shapeTime(rc: RC, period: number, n = 8): number {
  return isGL(rc.ctx) ? ((rc.frame % n) / n) * period : rc.t;
}

/** The frame number for a shape's hand-cut wobble seed, looping with shapeTime under WebGL. */
export function shapeFrame(rc: RC, n = 8): number {
  return isGL(rc.ctx) ? rc.frame % n : rc.frame;
}

const ZERO: [number, number, number] = [0, 0, 0];

/** Per-piece stop-motion jitter for the current frame: [dx, dy, rotation]. */
export function jit(rc: RC, id: number, amt = 1, rot = amt): [number, number, number] {
  if (!rc.jitter || amt === 0) return ZERO;
  const f = rc.frame, s = rc.seed;
  return [
    (rnd(s, id, f, 1) - 0.5) * 2.6 * rc.S * amt,
    (rnd(s, id, f, 2) - 0.5) * 2.6 * rc.S * amt,
    (rnd(s, id, f, 3) - 0.5) * 0.014 * rot,
  ];
}

/** Draw a group of paths in a local frame at (x, y) that jitters as one paper piece. */
export function group(rc: RC, id: number, x: number, y: number, fn: (c: Ctx) => void, amt = 1, rot = amt, angle = 0) {
  const c = rc.ctx;
  const [dx, dy, r] = jit(rc, id, amt, rot);
  c.save();
  c.translate(x + dx, y + dy);
  if (r + angle) c.rotate(r + angle);
  fn(c);
  c.restore();
}

/** Fill a path, optionally with a hard offset paper shadow under it (sh = shadow strength in offset units). */
export function fillS(rc: RC, path: Path2D, fill: string | CanvasGradient | CanvasPattern, sh = 0) {
  const c = rc.ctx;
  if (sh) {
    c.save();
    c.translate(sh * rc.S * 2.2, sh * rc.S * 3.2);
    c.fillStyle = rc.shadowCss;
    c.fill(path);
    c.restore();
  }
  c.fillStyle = fill;
  c.fill(path);
}

/** Stroke a wobbly polyline (a thin paper strip or string). */
export function strip(rc: RC, pts: Pt[], seed: number, width: number, colour: string, amp = 0.8) {
  const c = rc.ctx;
  const path = toPath(wobblePts(pts, seed, amp * rc.S, 14 * rc.S, false), new Path2D(), false);
  c.lineWidth = width;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = colour;
  c.stroke(path);
}

// ---------- glow sprites ----------

const sprites = new Map<string, HTMLCanvasElement>();

function sprite(c: RGB): HTMLCanvasElement {
  const key = c.map(Math.round).join(',');
  let s = sprites.get(key);
  if (!s) {
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const x = s.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, css(c, 1));
    g.addColorStop(0.25, css(c, 0.5));
    g.addColorStop(0.6, css(c, 0.12));
    g.addColorStop(1, css(c, 0));
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    staticCanvas(s);
    sprites.set(key, s);
  }
  return s;
}

/** Counts glows drawn into a glow surface, so a layer that drew none can skip compositing it. */
export const glowStats = { n: 0 };

/** Soft additive glow at (x, y). */
export function glow(rc: RC, x: number, y: number, r: number, c: RGB, a: number) {
  if (a <= 0.003 || r <= 0) return;
  if (rc.gctx) glowStats.n++;
  const ctx = rc.gctx ?? rc.ctx;
  const prevA = ctx.globalAlpha, prevOp = ctx.globalCompositeOperation;
  ctx.globalAlpha = Math.min(1, a);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(sprite(c), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = prevA;
  ctx.globalCompositeOperation = prevOp;
}

/** Catenary-ish sag between two points, sampled into n+1 points. */
export function sagPts(x0: number, y0: number, x1: number, y1: number, sag: number, n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    out.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f + sag * 4 * f * (1 - f)]);
  }
  return out;
}
