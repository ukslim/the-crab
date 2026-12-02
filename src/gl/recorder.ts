// A Canvas 2D context that draws with WebGL: drop-in for the drawing code of the puppets, props
// and scenes.
//
// The drawing code runs unchanged against it. Every fill, stroke and text is recorded in the local
// coordinates of the transform it was drawn under, and consecutive drawing under one transform is
// a "part" (a new part starts at each piece with a drop shadow, as canvas draws each piece's
// shadow just before the piece). A part is identified by a hash of its local geometry, colours
// and line styles: the first time it is seen it is drawn with Canvas 2D into the texture atlas
// (with its blurred shadow silhouette beside it), and after that it is only a quad for the GPU,
// placed by the part's transform. Puppets move by transforms (pose, jitter, camera), so a frame of
// a crowd is a few new parts at most and thousands of quads.
//
// Lighting is applied on the GPU (see light.ts), so a lit puppet's parts are the same whatever
// the light. Layers drawn with drawImage (the cached scenery) become textured quads. Clips under
// the part's own transform are drawn into the part; axis-aligned rectangles from outside it clip on
// the GPU; any other clip is drawn into the part (correct, but cached per placement).

import { M as PM, L as PL, Q as PQ, C as PC, A as PA, E as PE, R as PR, Z as PZ, RR as PRR, T as PT, replayPath, pathBounds, pushRoundRect, cmdLength, PATH_DATA, installRecordablePath2D, type RecordedPath } from './path';
import { RECORDER, TAG, type LightSink } from './light';
import { Atlas, PAGE, type AtlasPage } from './atlas';
import { Frame, GLRenderer, OP_NORMAL, OP_ADD, OP_MULTIPLY, MODE_TEX, MODE_SHADOW, MODE_SOLID, isStatic } from './renderer';
import { lightMultiplier, type Lighting } from '../singer/paper';

type Mat = number[];
type RGBA = [number, number, number, number];

// Paths built by drawing code must be readable: install before any drawing happens.
installRecordablePath2D();

// ---------------------------------------------------------------- colours

const scratch = document.createElement('canvas').getContext('2d')!;
const rgbaCache = new Map<string, RGBA>();
/** A CSS colour as 0..1 RGBA (unpremultiplied). */
function rgba(css: string): RGBA {
  let v = rgbaCache.get(css);
  if (v) return v;
  scratch.fillStyle = '#000';
  scratch.fillStyle = css;
  const n = scratch.fillStyle as string;
  if (n[0] === '#') v = [parseInt(n.slice(1, 3), 16) / 255, parseInt(n.slice(3, 5), 16) / 255, parseInt(n.slice(5, 7), 16) / 255, 1];
  else {
    const m = n.match(/[\d.]+/g) ?? ['0', '0', '0', '0'];
    v = [+m[0] / 255, +m[1] / 255, +m[2] / 255, m[3] !== undefined ? +m[3] : 1];
  }
  rgbaCache.set(css, v);
  return v;
}

/** A colour without its alpha, and the alpha (so a fading colour is one cached piece). */
const opaqueCache = new Map<string, { css: string; a: number }>();
function opaque(css: string) {
  let v = opaqueCache.get(css);
  if (!v) {
    const c = rgba(css);
    v = c[3] >= 1 ? { css, a: 1 } : { css: `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`, a: c[3] };
    opaqueCache.set(css, v);
  }
  return v;
}

/** Light ids: -2 untagged and -1 emissive (both drawn unlit), >= 0 a lighting. */
interface Tagged { css: string; light: number }
const tagCache = new Map<string, Tagged>();
function untag(s: string): Tagged {
  let t = tagCache.get(s);
  if (t) return t;
  const i = s.indexOf(TAG);
  if (i < 0) t = { css: s, light: -2 };
  else { const k = s.slice(i + 1); t = { css: s.slice(0, i), light: k === 'E' ? -1 : +k }; }
  tagCache.set(s, t);
  return t;
}

// ---------------------------------------------------------------- hashing

let h1 = 0, h2 = 0;
function hInit() { h1 = 0x811c9dc5 | 0; h2 = 0x2545f491 | 0; }
function hInt(v: number) {
  h1 = Math.imul(h1 ^ v, 0x01000193);
  h2 = Math.imul(h2 ^ v, 0x5bd1e995);
  h2 ^= h2 >>> 15;
}
function hNum(v: number) { hInt(Math.round(v * 1024) | 0); }
const strHash = new Map<string, number>();
function hStr(s: string) {
  let v = strHash.get(s);
  if (v === undefined) {
    v = 0x9e3779b9 | 0;
    for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 0x01000193);
    strHash.set(s, v);
  }
  hInt(v);
}
function hPath(d: ArrayLike<number>) { for (let i = 0; i < d.length; i++) hNum(d[i]); hInt(d.length); }

/** Hash and bounds of a path's commands, kept for paths that are reused (Path2D objects). */
interface PathInfo { len: number; h1: number; h2: number; b: number[] }
const pathInfo = new WeakMap<number[], PathInfo>();
function infoOf(d: number[]): PathInfo {
  let v = pathInfo.get(d);
  if (!v || v.len !== d.length) {
    const s1 = h1, s2 = h2;
    hInit(); hPath(d);
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    pathBounds(d, b);
    v = { len: d.length, h1, h2, b };
    pathInfo.set(d, v);
    h1 = s1; h2 = s2;
  }
  return v;
}
const objIds = new WeakMap<object, number>();
let nextObj = 1;
function objId(o: object) { let v = objIds.get(o); if (!v) { v = nextObj++; objIds.set(o, v); } return v; }

// ---------------------------------------------------------------- matrices

const I: Mat = [1, 0, 0, 1, 0, 0];
const mul = (m: Mat, a: number, b: number, c: number, d: number, e: number, f: number): Mat =>
  [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
const eqM = (a: Mat, b: Mat) => a === b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5]);
function inv(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}
/** t = inv(to) * from: maps coordinates in `from`'s frame into `to`'s. */
const rel = (to: Mat, from: Mat) => { const v = inv(to); return mul(v, from[0], from[1], from[2], from[3], from[4], from[5]); };

/** Path commands re-expressed through matrix t (curves exact; arcs, ellipses and rects as polylines). */
function transformPath(d: ArrayLike<number>, t: Mat): number[] {
  const out: number[] = [];
  const X = (x: number, y: number) => t[0] * x + t[2] * y + t[4], Y = (x: number, y: number) => t[1] * x + t[3] * y + t[5];
  let cx = 0, cy = 0, started = false;
  const pt = (op: number, x: number, y: number) => { out.push(op, X(x, y), Y(x, y)); cx = x; cy = y; started = true; };
  for (let i = 0; i < d.length; i += cmdLength(d, i)) {
    const op = d[i];
    switch (op) {
      case PM: pt(PM, d[i + 1], d[i + 2]); break;
      case PL: pt(PL, d[i + 1], d[i + 2]); break;
      case PQ: out.push(PQ, X(d[i + 1], d[i + 2]), Y(d[i + 1], d[i + 2]), X(d[i + 3], d[i + 4]), Y(d[i + 3], d[i + 4])); cx = d[i + 3]; cy = d[i + 4]; break;
      case PC: out.push(PC, X(d[i + 1], d[i + 2]), Y(d[i + 1], d[i + 2]), X(d[i + 3], d[i + 4]), Y(d[i + 3], d[i + 4]), X(d[i + 5], d[i + 6]), Y(d[i + 5], d[i + 6])); cx = d[i + 5]; cy = d[i + 6]; break;
      case PZ: out.push(PZ); break;
      case PA: case PE: {
        const isE = op === PE;
        const x = d[i + 1], y = d[i + 2], rx = d[i + 3], ry = isE ? d[i + 4] : rx, rot = isE ? d[i + 5] : 0;
        let a0 = d[i + (isE ? 6 : 4)], a1 = d[i + (isE ? 7 : 5)];
        const ccw = !!d[i + (isE ? 8 : 6)];
        let sweep = a1 - a0;
        if (!ccw && sweep < 0) sweep = sweep % (2 * Math.PI) + 2 * Math.PI;
        if (ccw && sweep > 0) sweep = sweep % (2 * Math.PI) - 2 * Math.PI;
        if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
        const n = Math.max(8, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
        const cr = Math.cos(rot), sr = Math.sin(rot);
        for (let k = 0; k <= n; k++) {
          const a = a0 + (sweep * k) / n;
          const ex = rx * Math.cos(a), ey = ry * Math.sin(a);
          pt(k === 0 && !started ? PM : PL, x + ex * cr - ey * sr, y + ex * sr + ey * cr);
        }
        a0 = 0; void a0;
        break;
      }
      case PR: case PRR: {
        const x = d[i + 1], y = d[i + 2], w = d[i + 3], h = d[i + 4];
        pt(PM, x, y); pt(PL, x + w, y); pt(PL, x + w, y + h); pt(PL, x, y + h); out.push(PZ); pt(PM, x, y);
        break;
      }
      case PT: pt(PL, d[i + 1], d[i + 2]); pt(PL, d[i + 3], d[i + 4]); break;
    }
  }
  void cx; void cy;
  return out;
}

// ---------------------------------------------------------------- styles

class RecGradient {
  stops: number[] = [];
  colours: string[] = [];
  light = -2;
  constructor(readonly kind: 0 | 1, readonly args: number[]) {}
  addColorStop(o: number, c: string) {
    const t = untag(c);
    this.stops.push(o); this.colours.push(t.css);
    if (t.light !== -2 && this.light === -2) this.light = t.light;
  }
  /** The stops' colours scaled so the most opaque is opaque; `scale` is what they were scaled by. */
  private norm: { colours: string[]; scale: number } | null = null;
  normalised() {
    if (!this.norm) {
      const cs = this.colours.map(c => rgba(c));
      const scale = Math.max(0, ...cs.map(c => c[3]));
      // (Relative alphas in 1/64ths, so rounding in the colour strings doesn't make a new piece.)
      const colours = scale > 0 ? cs.map(c => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${Math.round((c[3] / scale) * 64) / 64})`) : this.colours;
      this.norm = { colours, scale };
    }
    return this.norm;
  }
  make(ctx: CanvasRenderingContext2D): CanvasGradient {
    const a = this.args;
    const g = this.kind === 0 ? ctx.createLinearGradient(a[0], a[1], a[2], a[3]) : ctx.createRadialGradient(a[0], a[1], a[2], a[3], a[4], a[5]);
    const cs = this.normalised().colours;
    this.stops.forEach((o, i) => g.addColorStop(o, cs[i]));
    return g;
  }
  hash() { hInt(this.kind + 7); for (const v of this.args) hNum(v); const cs = this.normalised().colours; this.stops.forEach((o, i) => { hNum(o); hStr(cs[i]); }); }
}

/** A repeating image fill: drawn as a tiling texture when it fills a rectangle. */
class RecPattern {
  constructor(readonly image: CanvasImageSource, readonly rep: string | null) {}
  private real = new WeakMap<object, CanvasPattern | null>();
  make(ctx: CanvasRenderingContext2D) {
    let p = this.real.get(ctx);
    if (p === undefined) { p = ctx.createPattern(this.image, this.rep); this.real.set(ctx, p); }
    return p;
  }
}

type Style = string | RecGradient | RecPattern;

interface Clip { d: number[]; rule: CanvasFillRule; m: Mat; rect: number[] | null }

interface State {
  m: Mat;
  fill: Style; stroke: Style;
  lw: number; cap: CanvasLineCap; join: CanvasLineJoin; miter: number; dash: number[]; dashOff: number;
  alpha: number; op: number; opName: GlobalCompositeOperation;
  shColor: string; shBlur: number; shX: number; shY: number;
  font: string; align: CanvasTextAlign; baseline: CanvasTextBaseline;
  clips: Clip[];
}

const KIND_FILL = 0, KIND_STROKE = 1, KIND_FILLTEXT = 2, KIND_STROKETEXT = 3;

interface Piece {
  kind: number;
  d: number[];
  rule: CanvasFillRule;
  style: Style;
  light: number;
  lw: number; cap: CanvasLineCap; join: CanvasLineJoin; miter: number; dash: number[]; dashOff: number;
  alpha: number;
  text: string; font: string; align: CanvasTextAlign; baseline: CanvasTextBaseline; maxW: number;
  clips: { d: number[]; rule: CanvasFillRule }[] | null;
  /** Local bounds. */
  b: number[];
  h1: number; h2: number;
}

interface Shadow { css: string; blur: number; x: number; y: number }

interface Part {
  m: Mat; op: number; clip: number[] | null; light: number; alpha: number;
  pieces: Piece[]; shadow: Shadow | null; b: number[];
}

interface Entry {
  page: AtlasPage;
  /** Frame it was last drawn in (for working-set statistics). */
  used?: number;
  /** What it is (debugging). */
  desc?: string;
  u0: number; v0: number; u1: number; v1: number;
  x0: number; y0: number; x1: number; y1: number;
  s: null | { u0: number; v0: number; u1: number; v1: number; x0: number; y0: number; x1: number; y1: number };
}

/** Raster scale buckets: steps of 2^(1/4), so a part is drawn at most ~19% larger than shown. */
const bucketIdx = (s: number) => Math.ceil(Math.log2(Math.max(1 / 64, s)) * 4);
const fromIdx = (i: number) => Math.pow(2, i / 4);
/** Pixels per frame for drawing sharper copies of parts already held at a lower resolution. */
const UPGRADE_PX = 120_000;
/** Largest part drawn into the atlas, in pixels (bigger ones are drawn at a lower resolution). */
const MAX_PX = 1800;
const OFF = 4 * PAGE;

const fresh = (): State => ({
  m: I, fill: '#000', stroke: '#000', lw: 1, cap: 'butt', join: 'miter', miter: 10, dash: [], dashOff: 0,
  alpha: 1, op: OP_NORMAL, opName: 'source-over', shColor: 'rgba(0,0,0,0)', shBlur: 0, shX: 0, shY: 0,
  font: '10px sans-serif', align: 'start', baseline: 'alphabetic', clips: [],
});

export class GLRecorder implements LightSink {
  readonly [RECORDER] = this;
  readonly canvas = { width: 1, height: 1 };
  private st: State = fresh();
  private stack: State[] = [];
  private path: number[] = [];
  private pathM: Mat | null = null;
  private part: Part | null = null;
  private frame: Frame | null = null;
  private cache = new Map<string, Entry>();
  private lights: number[][] = [];
  private lightKeys = new Map<string, number>();
  readonly stats = { parts: 0, misses: 0, missPx: 0, solids: 0, images: 0 };
  /** Debugging: the largest new parts of recent frames (pixels, bounds, what). */
  readonly big: string[] = [];
  private warned = new Set<string>();
  /** Atlas pixels of new parts this frame. */
  private newPx = 0;
  /**
   * How much bigger than now things will be drawn soon (a camera pushing in): parts are drawn into
   * the atlas at that size, so they stay the same pieces while the camera moves. Reset each frame.
   */
  rasterBoost = 1;

  constructor(public renderer: GLRenderer, public atlas: Atlas) { this.attach(renderer, atlas); }

  /** Uses a (new) renderer and atlas, forgetting every cached piece (after the context was lost). */
  attach(renderer: GLRenderer, atlas: Atlas) {
    this.renderer = renderer;
    this.atlas = atlas;
    this.cache.clear();
    atlas.onRecycle = keys => { for (const k of keys) this.cache.delete(k); };
    // Live area: the pieces on a page drawn in the last 30 frames.
    atlas.liveArea = page => {
      let a = 0;
      for (const k of page.keys) {
        const e = this.cache.get(k);
        if (e && e.page === page && (e.used ?? 0) > atlas.frame - 30) a += (e.u1 - e.u0) * (e.v1 - e.v0);
      }
      return a;
    };
  }

  // ---------------------------------------------------------------- frames

  /** Starts recording into `frame` for a target of w x h device pixels (`warm`: only to fill the atlas). */
  begin(frame: Frame, w: number, h: number, warm = false) {
    this.frame = frame;
    frame.reset(w, h);
    this.canvas.width = w; this.canvas.height = h;
    this.st = fresh(); this.stack = []; this.path = []; this.pathM = null; this.part = null;
    this.lights = []; this.lightKeys.clear();
    this.newPx = 0;
    this.rasterBoost = 1;
    this.atlas.beginFrame(!warm);
    this.renderer.frame++;
  }

  /** Finishes the frame: the last part, and new atlas pieces sent to the GPU. */
  end() {
    this.flushPart();
    this.atlas.upload();
    this.frame = null;
  }

  /** Debugging: the biggest atlas entries the last frame drew from. */
  biggest(n = 20) {
    return [...this.cache].filter(([, e]) => e.used === this.atlas.frame)
      .map(([k, e]) => [(e.u1 - e.u0) * (e.v1 - e.v0) * PAGE * PAGE, k[0] === 'i' ? `image ${k}` : e.desc] as [number, string])
      .sort((a, b) => b[0] - a[0]).slice(0, n).map(([a, d]) => `${(a / 1e3).toFixed(0)}k ${d}`);
  }

  /** Debugging: the atlas area (pixels) the last frame drew from, by kind. */
  workingSet() {
    const out: Record<string, number> = { parts: 0, shadows: 0, images: 0, count: 0 };
    for (const [k, e] of this.cache) {
      if (e.used !== this.atlas.frame) continue;
      const a = (e.u1 - e.u0) * (e.v1 - e.v0) * PAGE * PAGE;
      out.count++;
      if (k[0] === 'i') out.images += a; else out.parts += a;
      if (e.s) out.shadows += (e.s.u1 - e.s.u0) * (e.s.v1 - e.s.v0) * PAGE * PAGE;
    }
    return out;
  }

  lightId(light: object | undefined): number {
    const l = light as Lighting | undefined;
    const key = l ? `${l.dayness ?? 1}|${l.nightColor ?? ''}|${l.tint ?? ''}|${l.tintAmount ?? 1}` : '-';
    let id = this.lightKeys.get(key);
    if (id === undefined) { id = this.lights.length; this.lights.push(lightMultiplier(l)); this.lightKeys.set(key, id); }
    return id;
  }

  private warn(what: string) {
    if (this.warned.has(what)) return;
    this.warned.add(what);
    console.warn(`[gl] ${what}`);
  }

  // ---------------------------------------------------------------- state

  save() { this.stack.push({ ...this.st }); }
  restore() { const s = this.stack.pop(); if (s) this.st = s; }
  get fillStyle(): Style { return this.st.fill; }
  set fillStyle(v: Style) { this.st.fill = v; }
  get strokeStyle(): Style { return this.st.stroke; }
  set strokeStyle(v: Style) { this.st.stroke = v; }
  get lineWidth() { return this.st.lw; }
  set lineWidth(v: number) { if (v > 0 && isFinite(v)) this.st.lw = v; }
  get lineCap() { return this.st.cap; }
  set lineCap(v: CanvasLineCap) { this.st.cap = v; }
  get lineJoin() { return this.st.join; }
  set lineJoin(v: CanvasLineJoin) { this.st.join = v; }
  get miterLimit() { return this.st.miter; }
  set miterLimit(v: number) { this.st.miter = v; }
  get lineDashOffset() { return this.st.dashOff; }
  set lineDashOffset(v: number) { this.st.dashOff = v; }
  setLineDash(d: number[]) { this.st.dash = [...d]; }
  getLineDash() { return [...this.st.dash]; }
  get globalAlpha() { return this.st.alpha; }
  set globalAlpha(v: number) { if (v >= 0 && v <= 1) this.st.alpha = v; }
  get globalCompositeOperation() { return this.st.opName; }
  set globalCompositeOperation(v: GlobalCompositeOperation) {
    this.st.opName = v;
    this.st.op = v === 'lighter' ? OP_ADD : v === 'multiply' ? OP_MULTIPLY : OP_NORMAL;
    if (v !== 'source-over' && v !== 'lighter' && v !== 'multiply') this.warn(`composite ${v} drawn as source-over`);
  }
  get shadowColor() { return this.st.shColor; }
  set shadowColor(v: string) { this.st.shColor = v; }
  get shadowBlur() { return this.st.shBlur; }
  set shadowBlur(v: number) { this.st.shBlur = v; }
  get shadowOffsetX() { return this.st.shX; }
  set shadowOffsetX(v: number) { this.st.shX = v; }
  get shadowOffsetY() { return this.st.shY; }
  set shadowOffsetY(v: number) { this.st.shY = v; }
  get font() { return this.st.font; }
  set font(v: string) { this.st.font = v; }
  get textAlign() { return this.st.align; }
  set textAlign(v: CanvasTextAlign) { this.st.align = v; }
  get textBaseline() { return this.st.baseline; }
  set textBaseline(v: CanvasTextBaseline) { this.st.baseline = v; }
  imageSmoothingEnabled = true;
  imageSmoothingQuality: ImageSmoothingQuality = 'low';
  filter = 'none';

  // ---------------------------------------------------------------- transforms

  translate(x: number, y: number) { const m = this.st.m; this.st.m = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  scale(x: number, y: number) { const m = this.st.m; this.st.m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; }
  rotate(a: number) { const c = Math.cos(a), s = Math.sin(a); this.st.m = mul(this.st.m, c, s, -s, c, 0, 0); }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) { this.st.m = mul(this.st.m, a, b, c, d, e, f); }
  setTransform(a?: number | DOMMatrix2DInit, b?: number, c?: number, d?: number, e?: number, f?: number) {
    if (a === undefined) this.st.m = I;
    else if (typeof a === 'number') this.st.m = [a, b!, c!, d!, e!, f!];
    else this.st.m = [a.a ?? a.m11 ?? 1, a.b ?? a.m12 ?? 0, a.c ?? a.m21 ?? 0, a.d ?? a.m22 ?? 1, a.e ?? a.m41 ?? 0, a.f ?? a.m42 ?? 0];
  }
  resetTransform() { this.st.m = I; }
  getTransform() { const m = this.st.m; return new DOMMatrix([m[0], m[1], m[2], m[3], m[4], m[5]]); }

  // ---------------------------------------------------------------- paths

  beginPath() { this.path = []; this.pathM = null; }
  private cmd(...v: number[]) {
    if (!this.pathM) this.pathM = this.st.m;
    if (eqM(this.pathM, this.st.m)) this.path.push(...v);
    else this.path.push(...transformPath(v, rel(this.pathM, this.st.m)));
  }
  moveTo(x: number, y: number) { this.cmd(PM, x, y); }
  lineTo(x: number, y: number) { this.cmd(PL, x, y); }
  quadraticCurveTo(a: number, b: number, x: number, y: number) { this.cmd(PQ, a, b, x, y); }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) { this.cmd(PC, a, b, c, d, x, y); }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) { this.cmd(PA, x, y, r, a0, a1, ccw ? 1 : 0); }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw?: boolean) { this.cmd(PE, x, y, rx, ry, rot, a0, a1, ccw ? 1 : 0); }
  rect(x: number, y: number, w: number, h: number) { this.cmd(PR, x, y, w, h); }
  roundRect(x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) { const v: number[] = []; pushRoundRect(v, x, y, w, h, radii); this.cmd(...v); }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number) { this.cmd(PT, x1, y1, x2, y2, r); }
  closePath() { if (this.pathM) this.path.push(PZ); }

  /** The current path (or a Path2D) in the local coordinates of the current transform. */
  private localPath(p?: Path2D): number[] | null {
    if (p) {
      const d = (p as RecordedPath)[PATH_DATA];
      if (!d) { this.warn('a Path2D built from a string or another path is not drawn'); return null; }
      return d;
    }
    if (!this.pathM || !this.path.length) return null;
    return eqM(this.pathM, this.st.m) ? this.path : transformPath(this.path, rel(this.st.m, this.pathM));
  }

  clip(a?: Path2D | CanvasFillRule, b?: CanvasFillRule) {
    const path = typeof a === 'object' ? a : undefined;
    const rule = (typeof a === 'string' ? a : b) ?? 'nonzero';
    const d = this.localPath(path);
    if (!d) return;
    const m = this.st.m;
    let rect: number[] | null = null;
    // An axis-aligned rectangle under a transform without rotation: a device-space rectangle.
    if (d.length === 5 && d[0] === PR && Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9) {
      const xa = m[0] * d[1] + m[4], xb = m[0] * (d[1] + d[3]) + m[4], ya = m[3] * d[2] + m[5], yb = m[3] * (d[2] + d[4]) + m[5];
      rect = [Math.min(xa, xb), Math.min(ya, yb), Math.max(xa, xb), Math.max(ya, yb)];
    }
    this.st.clips = [...this.st.clips, { d: d === this.path ? [...d] : d, rule, m, rect }];
  }

  // ---------------------------------------------------------------- drawing

  fill(a?: Path2D | CanvasFillRule, b?: CanvasFillRule) {
    const path = typeof a === 'object' ? a : undefined;
    const rule = (typeof a === 'string' ? a : b) ?? 'nonzero';
    const d = this.localPath(path);
    if (d) this.piece(KIND_FILL, d === this.path ? [...d] : d, rule, this.st.fill, '', Infinity, !!path && d === (path as RecordedPath)[PATH_DATA]);
  }
  stroke(p?: Path2D) {
    const d = this.localPath(p);
    if (d) this.piece(KIND_STROKE, d === this.path ? [...d] : d, 'nonzero', this.st.stroke, '', Infinity, !!p && d === (p as RecordedPath)[PATH_DATA]);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const s = this.st;
    if (typeof s.fill === 'string' && !this.hasShadow() && !s.clips.some(c => !c.rect)) { this.solid(x, y, w, h, s.fill); return; }
    if (s.fill instanceof RecPattern && s.fill.rep === 'repeat' && !this.hasShadow()) { this.tiles(x, y, w, h, s.fill); return; }
    this.piece(KIND_FILL, [PR, x, y, w, h], 'nonzero', s.fill);
  }
  strokeRect(x: number, y: number, w: number, h: number) { this.piece(KIND_STROKE, [PR, x, y, w, h], 'nonzero', this.st.stroke); }
  fillText(text: string, x: number, y: number, maxW?: number) { this.piece(KIND_FILLTEXT, [x, y], 'nonzero', this.st.fill, text, maxW); }
  strokeText(text: string, x: number, y: number, maxW?: number) { this.piece(KIND_STROKETEXT, [x, y], 'nonzero', this.st.stroke, text, maxW); }
  measureText(text: string) { scratch.font = this.st.font; scratch.textAlign = this.st.align; scratch.textBaseline = this.st.baseline; return scratch.measureText(text); }

  clearRect(x: number, y: number, w: number, h: number) {
    // Clearing the whole target starts the frame afresh; partial clears aren't supported.
    const m = this.st.m;
    const x0 = m[0] * x + m[4], y0 = m[3] * y + m[5], x1 = m[0] * (x + w) + m[4], y1 = m[3] * (y + h) + m[5];
    if (Math.min(x0, x1) <= 0 && Math.min(y0, y1) <= 0 && Math.max(x0, x1) >= this.canvas.width && Math.max(y0, y1) >= this.canvas.height) {
      this.part = null;
      this.frame?.reset(this.canvas.width, this.canvas.height);
    } else this.warn('partial clearRect ignored');
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number) { return new RecGradient(0, [x0, y0, x1, y1]) as unknown as CanvasGradient; }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) { return new RecGradient(1, [x0, y0, r0, x1, y1, r1]) as unknown as CanvasGradient; }
  createPattern(img: CanvasImageSource, rep: string | null) { return new RecPattern(img, rep) as unknown as CanvasPattern; }

  /** Everything drawn until endShadowGroup casts one soft shadow together (device px). */
  beginShadowGroup(css: string, blur: number, x: number, y: number) {
    this.flushPart();
    const c = rgba(css), a = c[3] * this.st.alpha;
    this.frame?.groupStart(c[0] * a, c[1] * a, c[2] * a, a, x, y, blur);
  }
  endShadowGroup() { this.flushPart(); this.frame?.groupEnd(); }

  drawImage(src: CanvasImageSource, ...a: number[]) {
    this.flushPart();
    const s = src as TexImageSource & { width: number; height: number };
    const W = s.width, H = s.height;
    if (!W || !H) return;
    let sx = 0, sy = 0, sw = W, sh = H, dx: number, dy: number, dw: number, dh: number;
    if (a.length === 2) { [dx, dy] = a; dw = W; dh = H; }
    else if (a.length === 4) [dx, dy, dw, dh] = a;
    else [sx, sy, sw, sh, dx, dy, dw, dh] = a;
    if (isStatic(s)) { this.imagePart(s, sx, sy, sw, sh, dx, dy, dw, dh); return; }
    if (this.st.clips.some(c => !c.rect)) this.warn('drawImage under a shaped clip is clipped to nothing extra');
    const tex = this.renderer.sourceTexture(s);
    const m = this.st.m, al = this.st.alpha;
    this.frame!.quad(tex.tex, -1, this.st.op, MODE_TEX, dx, dy, dx + dw, dy + dh, m[0], m[1], m[2], m[3], m[4], m[5],
      sx / W, sy / H, (sx + sw) / W, (sy + sh) / H, al, al, al, al, this.clipRect());
    this.stats.images++;
  }

  /** A picture that never changes (a glow sprite): kept in the atlas at the size it is drawn. */
  private imagePart(img: TexImageSource & { width: number; height: number }, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
    const m = this.st.m, al = this.st.alpha;
    if (al <= 0) return;
    const pw = Math.abs(dw) * Math.hypot(m[0], m[1]), ph = Math.abs(dh) * Math.hypot(m[2], m[3]);
    if (pw < 0.25 || ph < 0.25) return;
    // Never bigger than the picture itself: the GPU magnifies a soft sprite perfectly well.
    const bx = Math.min(bucketIdx(Math.min(MAX_PX, pw)), bucketIdx(sw)), by = Math.min(bucketIdx(Math.min(MAX_PX, ph)), bucketIdx(sh));
    const key = `i${objId(img)}.${sx}.${sy}.${sw}.${sh}.${bx}.${by}`;
    let e = this.cache.get(key);
    if (!e) {
      const w = Math.ceil(fromIdx(bx)), h = Math.ceil(fromIdx(by));
      const r = this.atlas.add(w, h, key, ctx => ctx.drawImage(img as CanvasImageSource, sx, sy, sw, sh, 0, 0, w, h));
      e = { page: r.page, u0: r.x / PAGE, v0: r.y / PAGE, u1: (r.x + w) / PAGE, v1: (r.y + h) / PAGE, x0: 0, y0: 0, x1: 1, y1: 1, s: null };
      this.cache.set(key, e);
      this.stats.misses++; this.stats.missPx += w * h; this.newPx += w * h;
    }
    this.atlas.touch(e.page);
    e.used = this.atlas.frame;
    this.frame!.quad(null, e.page.layer, this.st.op, MODE_TEX, dx, dy, dx + dw, dy + dh, m[0], m[1], m[2], m[3], m[4], m[5],
      e.u0, e.v0, e.u1, e.v1, al, al, al, al, this.clipRect());
    this.stats.images++;
  }

  getImageData(): ImageData { throw new Error('getImageData on a WebGL recording context'); }
  isPointInPath() { return false; }

  // ---------------------------------------------------------------- parts

  private hasShadow() {
    const s = this.st;
    return (s.shBlur > 0 || s.shX !== 0 || s.shY !== 0) && rgba(untag(s.shColor).css)[3] > 0;
  }

  /** The device clip rectangle from clips that are rectangles (null: none). */
  private clipRect(): number[] | null {
    let r: number[] | null = null;
    for (const c of this.st.clips) {
      if (!c.rect) continue;
      r = r ? [Math.max(r[0], c.rect[0]), Math.max(r[1], c.rect[1]), Math.min(r[2], c.rect[2]), Math.min(r[3], c.rect[3])] : c.rect;
    }
    return r;
  }

  private tiles(x: number, y: number, w: number, h: number, p: RecPattern) {
    this.flushPart();
    const img = p.image as TexImageSource & { width: number; height: number };
    const tex = this.renderer.sourceTexture(img, true);
    const m = this.st.m, al = this.st.alpha, W = img.width, H = img.height;
    this.frame!.quad(tex.tex, -1, this.st.op, MODE_TEX, x, y, x + w, y + h, m[0], m[1], m[2], m[3], m[4], m[5],
      x / W, y / H, (x + w) / W, (y + h) / H, al, al, al, al, this.clipRect());
  }

  private solid(x: number, y: number, w: number, h: number, style: string) {
    this.flushPart();
    const t = untag(style);
    const c = rgba(t.css);
    let r = c[0], g = c[1], b = c[2];
    if (t.light >= 0) { const L = this.lights[t.light]; r = Math.min(1, r * L[0]); g = Math.min(1, g * L[1]); b = Math.min(1, b * L[2]); }
    const a = c[3] * this.st.alpha, m = this.st.m;
    this.frame!.quad(null, -1, this.st.op, MODE_SOLID, x, y, x + w, y + h, m[0], m[1], m[2], m[3], m[4], m[5], 0, 0, 1, 1, r * a, g * a, b * a, a, this.clipRect());
    this.stats.solids++;
  }

  private piece(kind: number, d: number[], rule: CanvasFillRule, style: Style, text = '', maxW = Infinity, reused = false) {
    const s = this.st;
    let light = -2;
    let st: Style = style;
    // A colour's own alpha (or a gradient's overall alpha) goes with the piece's alpha, applied on
    // the GPU, so a light that pulses on the beat is the same piece throughout.
    let aScale = 1;
    if (typeof style === 'string') { const t = untag(style); const o = opaque(t.css); st = o.css; aScale = o.a; light = t.light; }
    else if (style instanceof RecGradient) { light = style.light; aScale = style.normalised().scale; }
    if (aScale <= 0 || s.alpha <= 0) return;
    // Clips under this transform are drawn into the piece; rectangles elsewhere clip on the GPU;
    // other shapes are re-expressed here (cached per placement).
    let clips: Piece['clips'] = null;
    for (const c of s.clips) {
      if (c.rect && !eqM(c.m, s.m)) continue;
      (clips ??= []).push({ d: eqM(c.m, s.m) ? c.d : transformPath(c.d, rel(s.m, c.m)), rule: c.rule });
    }
    void reused;
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    if (kind === KIND_FILLTEXT || kind === KIND_STROKETEXT) {
      const mt = this.measureText(text);
      const sc = isFinite(maxW) && mt.width > maxW ? maxW / mt.width : 1;
      b[0] = d[0] - mt.actualBoundingBoxLeft * sc; b[2] = d[0] + mt.actualBoundingBoxRight * sc;
      b[1] = d[1] - mt.actualBoundingBoxAscent; b[3] = d[1] + mt.actualBoundingBoxDescent;
    } else if (reused) { const bi = infoOf(d).b; b[0] = bi[0]; b[1] = bi[1]; b[2] = bi[2]; b[3] = bi[3]; }
    else pathBounds(d, b);
    if (!(b[2] >= b[0]) || !(b[3] >= b[1])) return;
    if (kind === KIND_STROKE || kind === KIND_STROKETEXT) {
      const pad = s.lw * (s.join === 'miter' ? 1.5 : 0.75) + (s.cap === 'square' ? s.lw : 0);
      b[0] -= pad; b[1] -= pad; b[2] += pad; b[3] += pad;
    }
    if (clips) for (const c of clips) {
      const cb = [Infinity, Infinity, -Infinity, -Infinity];
      pathBounds(c.d, cb);
      b[0] = Math.max(b[0], cb[0]); b[1] = Math.max(b[1], cb[1]); b[2] = Math.min(b[2], cb[2]); b[3] = Math.min(b[3], cb[3]);
    }
    if (!(b[2] > b[0]) || !(b[3] > b[1])) return;

    if (reused) { const pi = infoOf(d); hInit(); hInt(pi.h1); hInt(pi.h2); } else { hInit(); hPath(d); }
    hInt(kind); hStr(rule);
    if (typeof st === 'string') hStr(st); else if (st instanceof RecGradient) st.hash(); else { hInt(objId(st.image as object)); hStr(st.rep ?? ''); }
    if (kind !== KIND_FILL) { hNum(s.lw); hStr(s.cap); hStr(s.join); hNum(s.miter); for (const v of s.dash) hNum(v); hNum(s.dashOff); }
    if (text) { hStr(text); hStr(s.font); hStr(s.align); hStr(s.baseline); hNum(isFinite(maxW) ? maxW : -1); }
    if (clips) for (const c of clips) { hPath(c.d); hStr(c.rule); }
    const pc: Piece = {
      kind, d, rule, style: st, light, lw: s.lw, cap: s.cap, join: s.join, miter: s.miter, dash: s.dash, dashOff: s.dashOff,
      alpha: s.alpha * aScale, text, font: s.font, align: s.align, baseline: s.baseline, maxW, clips, b, h1, h2,
    };

    const shadow = this.hasShadow();
    const clip = this.clipRect();
    const p = this.part;
    // A colour not lit by makeLight is drawn unlit (as on a canvas: a highlight, a glint), so it
    // doesn't share a part with lit colours; except a dark one (an edge line, a shade), which
    // relighting barely changes and which would otherwise double the parts of every puppet.
    const darkUnlit = light === -2 && dark(st);
    const sameLight = !p || p.light === light || (darkUnlit && p.light >= 0);
    if (p && !shadow && eqM(p.m, s.m) && p.op === s.op && sameLight && sameRect(p.clip, clip)) {
      p.pieces.push(pc);
      p.b[0] = Math.min(p.b[0], b[0]); p.b[1] = Math.min(p.b[1], b[1]); p.b[2] = Math.max(p.b[2], b[2]); p.b[3] = Math.max(p.b[3], b[3]);
      return;
    }
    this.flushPart();
    this.part = {
      m: s.m, op: s.op, clip, light, alpha: pc.alpha, pieces: [pc], b: [...b],
      shadow: shadow ? { css: untag(s.shColor).css, blur: s.shBlur, x: s.shX, y: s.shY } : null,
    };
  }

  /** Draws the part being built: from the atlas (drawing it there first if it's new). */
  private flushPart() {
    const p = this.part;
    if (!p || !this.frame) return;
    this.part = null;
    const m = p.m;
    const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
    if (sx < 1e-6 || sy < 1e-6) return;
    // Off screen (a close shot leaves most of a crowd out of frame): nothing to draw or keep.
    {
      const b = p.b, W = this.canvas.width, H = this.canvas.height;
      const margin = p.shadow ? p.shadow.blur * 1.5 + Math.abs(p.shadow.x) + Math.abs(p.shadow.y) : 0;
      // Device bounds of the local box: centre plus the half-extents through the matrix.
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, hx = (b[2] - b[0]) / 2, hy = (b[3] - b[1]) / 2;
      const dcx = m[0] * cx + m[2] * cy + m[4], dcy = m[1] * cx + m[3] * cy + m[5];
      const ex = Math.abs(m[0]) * hx + Math.abs(m[2]) * hy, ey = Math.abs(m[1]) * hx + Math.abs(m[3]) * hy;
      const x0 = dcx - ex, x1 = dcx + ex, y0 = dcy - ey, y1 = dcy + ey;
      const c = p.clip;
      if (x1 + margin < Math.max(0, c ? c[0] : 0) || y1 + margin < Math.max(0, c ? c[1] : 0) ||
        x0 - margin > Math.min(W, c ? c[2] : W) || y0 - margin > Math.min(H, c ? c[3] : H)) return;
    }
    // One resolution step for the part, from its larger scale, the same on both axes: the GPU's
    // transform does any stretching. (Keying on the aspect would make a new piece every frame for
    // anything rotating inside a stretched figure, an arm, say, whose axes' scales turn with it.)
    const smax = Math.max(sx, sy) * this.rasterBoost;
    const rx = 1, ry = 1;
    const ix = bucketIdx(smax);
    // Too big for the atlas (or much bigger than the screen, so mostly out of frame): a lower
    // resolution along the long side only (a long thin laser keeps its width).
    const maxPx = Math.min(MAX_PX, 0.75 * Math.max(this.canvas.width, this.canvas.height));
    const over = (len: number) => { const k = len * fromIdx(ix) / maxPx; return k > 1 ? Math.ceil(Math.log2(k) * 4) : 0; };
    let cx = over((p.b[2] - p.b[0]) * rx), cy = over((p.b[3] - p.b[1]) * ry);
    // Big flat fills and gradients (a band of sky, a hill, a light beam) at half resolution: there
    // is nothing in them to lose but a slightly softer edge, and they would fill the atlas. A
    // rectangle's edges are the quad's own, so a rectangle of gradient can go to a quarter.
    const area = (p.b[2] - p.b[0]) * rx * (p.b[3] - p.b[1]) * ry * fromIdx(ix) * fromIdx(ix);
    if (area > 200_000 && p.pieces.every(pc => pc.kind === KIND_FILL && !(pc.style instanceof RecPattern))) {
      const rects = p.pieces.every(pc => pc.d.length === 5 && pc.d[0] === PR && !pc.clips);
      const drop = rects && p.pieces.every(pc => pc.style instanceof RecGradient) ? 8 : 4;
      cx += drop; cy += drop;
    }
    const blurU = p.shadow ? p.shadow.blur / ((sx + sy) / 2) : 0;
    // The part's alpha is its most opaque piece's; the others are drawn into the atlas relative to it
    // (canvas ignores a globalAlpha above 1, so the ratio must not exceed 1).
    let top = 0;
    for (const pc of p.pieces) if (pc.alpha > top) top = pc.alpha;
    const shadowAlpha = p.pieces[0].alpha;
    p.alpha = top;
    hInit();
    for (const pc of p.pieces) { hInt(pc.h1); hInt(pc.h2); hNum(pc.alpha / (top || 1)); }
    if (p.shadow) hInt(Math.round(blurU * 8) + 1);
    const base = `${(h1 >>> 0).toString(36)}.${(h2 >>> 0).toString(36)}`;
    const keyAt = (dx: number) => `${base}.${ix + dx}.${rx}.${ry}.${cx}.${cy}`;
    // The part at this resolution; else a sharper copy (up to 2x, mipmapped); else, while this frame has
    // drawn enough already (a zoom moves everything across resolution steps at once), a slightly
    // softer one, to be redrawn sharp in a later frame.
    let e = this.cache.get(keyAt(0)) ?? this.cache.get(keyAt(1)) ?? this.cache.get(keyAt(2)) ?? this.cache.get(keyAt(3)) ?? this.cache.get(keyAt(4));
    if (!e && this.newPx > UPGRADE_PX) e = this.cache.get(keyAt(-1)) ?? this.cache.get(keyAt(-2));
    if (!e) e = this.raster(p, keyAt(0), fromIdx(ix - cx) * rx, fromIdx(ix - cy) * ry, Math.round(blurU * 8) / 8);
    this.atlas.touch(e.page);
    e.used = this.atlas.frame;
    this.stats.parts++;

    const L = e.page.layer;
    const al = p.alpha;
    if (p.shadow && e.s) {
      const c = rgba(p.shadow.css), a = c[3] * shadowAlpha;
      const s = e.s;
      this.frame.quad(null, L, p.op, MODE_SHADOW, s.x0, s.y0, s.x1, s.y1, m[0], m[1], m[2], m[3], m[4] + p.shadow.x, m[5] + p.shadow.y,
        s.u0, s.v0, s.u1, s.v1, c[0] * a, c[1] * a, c[2] * a, a, p.clip);
    }
    let r = 1, g = 1, b = 1;
    if (p.light >= 0) { const L = this.lights[p.light]; r = L[0]; g = L[1]; b = L[2]; }
    this.frame.quad(null, L, p.op, MODE_TEX, e.x0, e.y0, e.x1, e.y1, m[0], m[1], m[2], m[3], m[4], m[5],
      e.u0, e.v0, e.u1, e.v1, r * al, g * al, b * al, al, p.clip);
  }

  /** Adds a part to the atlas (drawn with Canvas 2D at the next upload), and its shadow silhouette if it has one. */
  private raster(p: Part, key: string, qx: number, qy: number, blurU: number): Entry {
    const pad = 1.5;
    const x0 = p.b[0] - pad / qx, y0 = p.b[1] - pad / qy;
    const w = Math.ceil((p.b[2] - p.b[0]) * qx + 2 * pad), h = Math.ceil((p.b[3] - p.b[1]) * qy + 2 * pad);
    const base = p.alpha || 1;
    const pieces = p.pieces;
    const r = this.atlas.add(w, h, key, ctx => {
      ctx.transform(qx, 0, 0, qy, -x0 * qx, -y0 * qy);
      for (const pc of pieces) drawPiece(ctx, pc, pc.alpha / base);
    });
    const e: Entry = {
      page: r.page, u0: r.x / PAGE, v0: r.y / PAGE, u1: (r.x + r.w) / PAGE, v1: (r.y + r.h) / PAGE,
      x0, y0, x1: x0 + r.w / qx, y1: y0 + r.h / qy, s: null,
      desc: `${p.pieces.length}p k${p.pieces[0].kind} ${typeof p.pieces[0].style === 'string' ? p.pieces[0].style : 'grad/pattern'} op${p.op} ${r.w}x${r.h} q${qx.toFixed(2)},${qy.toFixed(2)} b=${p.b.map(v => v.toFixed(0)).join(',')} m=${p.m.map(v => v.toFixed(2)).join(',')}`,
    };
    this.stats.misses++; this.stats.missPx += r.w * r.h; this.newPx += r.w * r.h;
    if ((this as unknown as { logMisses?: string[] }).logMisses) {
      const pc = p.pieces[0];
      (this as unknown as { logMisses: string[] }).logMisses.push(`${p.pieces.length}p k${pc.kind} ${typeof pc.style === 'string' ? pc.style : 'grad'} d=${pc.d.slice(0, 7).map(v => +v.toFixed(2)).join(',')} sh=${!!p.shadow} q=${qx.toFixed(2)} px=${r.w * r.h}`);
    }
    if (r.w * r.h > 100000) {
      const pc = p.pieces[0];
      this.big.push(`${r.w}x${r.h} pieces=${p.pieces.length} kind=${pc.kind} style=${typeof pc.style === 'string' ? pc.style : pc.style instanceof RecGradient ? 'gradient' : 'pattern'} op=${p.op} b=${p.b.map(v => v.toFixed(0)).join(',')} q=${qx.toFixed(2)},${qy.toFixed(2)}`);
      if (this.big.length > 60) this.big.shift();
    }

    if (p.shadow) {
      // The blurred silhouette of the first piece (the one with the shadow), drawn by the canvas's
      // own shadow: the piece is drawn far off to the side and only its shadow lands in the region.
      // Held at half resolution: it is blurred anyway.
      const p0 = p.pieces[0];
      const hx = qx / 2, hy = qy / 2;
      const q = (hx + hy) / 2;
      const spread = 1.5 * blurU + 1 / q;
      const sx0 = p0.b[0] - spread - pad / hx, sy0 = p0.b[1] - spread - pad / hy;
      const sw = Math.ceil((p0.b[2] - p0.b[0] + 2 * spread) * hx + 2 * pad), sh = Math.ceil((p0.b[3] - p0.b[1] + 2 * spread) * hy + 2 * pad);
      const rs = this.atlas.add(sw, sh, key, ctx => {
        ctx.transform(hx, 0, 0, hy, -sx0 * hx - OFF, -sy0 * hy);
        ctx.shadowColor = '#000';
        ctx.shadowBlur = blurU * q;
        ctx.shadowOffsetX = OFF;
        ctx.shadowOffsetY = 0;
        drawPiece(ctx, p0, 1);
      });
      if (rs.page === r.page) e.s = { u0: rs.x / PAGE, v0: rs.y / PAGE, u1: (rs.x + rs.w) / PAGE, v1: (rs.y + rs.h) / PAGE, x0: sx0, y0: sy0, x1: sx0 + rs.w / hx, y1: sy0 + rs.h / hy };
      this.stats.missPx += rs.w * rs.h; this.newPx += rs.w * rs.h;
    }
    this.cache.set(key, e);
    return e;
  }
}

/** A style dark enough that relighting it makes no visible difference. */
function dark(st: Style): boolean {
  if (typeof st !== 'string') return false;
  const c = rgba(st);
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] < 0.3;
}

const sameRect = (a: number[] | null, b: number[] | null) => a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]);

/** Draws one recorded piece on a real canvas, in its local coordinates. */
function drawPiece(ctx: CanvasRenderingContext2D, pc: Piece, alpha: number) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (pc.clips) for (const c of pc.clips) { ctx.beginPath(); replayPath(c.d, ctx); ctx.clip(c.rule); }
  const style = pc.style instanceof RecGradient || pc.style instanceof RecPattern ? pc.style.make(ctx) ?? '#000' : pc.style;
  if (pc.kind === KIND_FILL) {
    ctx.fillStyle = style;
    ctx.beginPath(); replayPath(pc.d, ctx); ctx.fill(pc.rule);
  } else if (pc.kind === KIND_STROKE) {
    ctx.strokeStyle = style;
    ctx.lineWidth = pc.lw; ctx.lineCap = pc.cap; ctx.lineJoin = pc.join; ctx.miterLimit = pc.miter;
    if (pc.dash.length) { ctx.setLineDash(pc.dash); ctx.lineDashOffset = pc.dashOff; }
    ctx.beginPath(); replayPath(pc.d, ctx); ctx.stroke();
  } else {
    ctx.font = pc.font; ctx.textAlign = pc.align; ctx.textBaseline = pc.baseline;
    const mw = isFinite(pc.maxW) ? pc.maxW : undefined;
    if (pc.kind === KIND_FILLTEXT) { ctx.fillStyle = style; ctx.fillText(pc.text, pc.d[0], pc.d[1], mw); }
    else { ctx.strokeStyle = style; ctx.lineWidth = pc.lw; ctx.strokeText(pc.text, pc.d[0], pc.d[1], mw); }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- the paper surface

/** True for a WebGL recording context (code that batches drawing itself should draw straight in). */
export function isGL(ctx: unknown): boolean { return !!(ctx as { [RECORDER]?: unknown })?.[RECORDER]; }

/**
 * A canvas the paper world is drawn on with WebGL: record a frame into `ctx` between begin() and
 * end(), then present() puts it on screen. Returns null where WebGL2 isn't available.
 */
export function createGLPaper(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, depth: false, stencil: false });
  if (!gl) return null;
  let renderer = new GLRenderer(canvas, gl);
  let atlas = new Atlas(gl);
  const rec = new GLRecorder(renderer, atlas);
  const frames = [new Frame(), new Frame()];
  const warmFrame = new Frame();
  let cur = 0, ready: Frame | null = null;
  // iPads drop a WebGL context under memory pressure or in the background: keep it restorable, and
  // when it comes back start again with a new renderer and an empty atlas (the next frame redraws).
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    renderer = new GLRenderer(canvas, gl);
    atlas = new Atlas(gl);
    rec.attach(renderer, atlas);
    ready = null;
  });
  return {
    get renderer() { return renderer; },
    get atlas() { return atlas; },
    rec,
    ctx: rec as unknown as CanvasRenderingContext2D,
    /** Starts recording a frame for the canvas's current size. */
    begin() { cur ^= 1; rec.begin(frames[cur], canvas.width, canvas.height); return rec as unknown as CanvasRenderingContext2D; },
    /** Finishes the recorded frame (it is shown at the next present). */
    end() { rec.end(); ready = frames[cur]; },
    /**
     * Records a frame that is never shown, only to draw its new pieces into the atlas ahead of time
     * (a deterministic page can warm up the frames to come). end() it before the next begin().
     */
    warm: {
      begin() { rec.begin(warmFrame, canvas.width, canvas.height, true); return rec as unknown as CanvasRenderingContext2D; },
      end() { rec.end(); },
    },
    /** Draws the last finished frame on the canvas. */
    present() { if (ready) { renderer.atlasTex = atlas.tex; renderer.draw(ready); } },
  };
}
export type GLPaper = NonNullable<ReturnType<typeof createGLPaper>>;
