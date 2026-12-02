// Paper stop-motion helpers, shared by any puppet character (not singer-specific).
//
// - Stepped time: visuals sample the clock at ~10 fps while the audio runs on.
// - Seeded jitter: each stepped frame nudges angles/positions by a small,
//   deterministic amount, so a given audio time always looks the same.
// - Lighting: one function that relights a palette colour for day/night/stage.
// - Paper pieces: drop shadow settings and the brass split pin drawn at joints.

import { recorderOf, TAG } from '../gl/light';

/** Default puppet frame rate. */
export const PAPER_FPS = 10;

/** Time snapped down to the paper frame grid. */
export function stepTime(t: number, fps = PAPER_FPS): number {
  return Math.floor(t * fps) / fps;
}

/** Integer frame index for time t. */
export function frameOf(t: number, fps = PAPER_FPS): number {
  return Math.floor(t * fps);
}

/** Deterministic hash of up to three integers to [0, 1). */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e37, 0x165667b1) ^ Math.imul((c | 0) + 0x7f4a, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Seeded jitter in [-amount, amount] for (frame, seed, channel). */
export function jitter(frame: number, seed: number, channel: number, amount: number): number {
  return (hash01(frame, seed, channel) * 2 - 1) * amount;
}

/** Seeded 2D offset for a frame, for nudging a whole puppet's position. */
export function jitter2(frame: number, seed: number, amount: number): [number, number] {
  return [jitter(frame, seed, 9001, amount), jitter(frame, seed, 9002, amount)];
}

/**
 * Adds seeded jitter to the numeric fields of any pose-like object.
 * `amounts` maps field name to max deviation; fields without an amount are untouched.
 * Works for any character's pose type.
 */
export function jitterNumbers<T extends object>(
  value: T,
  frame: number,
  seed: number,
  amounts: Partial<Record<keyof T, number>>,
  scale = 1,
): T {
  const out = { ...value } as Record<string, unknown>;
  const keys = Object.keys(amounts) as (keyof T & string)[];
  keys.forEach((key, i) => {
    const amt = amounts[key];
    const v = out[key];
    if (typeof v === 'number' && typeof amt === 'number') out[key] = v + jitter(frame, seed, i + 1, amt * scale);
  });
  return out as T;
}

/**
 * Samples a time-driven function the paper way: time stepped to `fps`, then the
 * result jittered with the frame index. Pure: same t gives same output.
 */
export function paperSample<T extends object>(
  t: number,
  fn: (steppedT: number) => T,
  opts: { fps?: number; seed?: number; amounts?: Partial<Record<keyof T, number>>; jitterScale?: number } = {},
): { value: T; frame: number; t: number } {
  const fps = opts.fps ?? PAPER_FPS;
  const frame = frameOf(t, fps);
  const st = frame / fps;
  let value = fn(st);
  if (opts.amounts) value = jitterNumbers(value, frame, opts.seed ?? 0, opts.amounts, opts.jitterScale ?? 1);
  return { value, frame, t: st };
}

// ---------------------------------------------------------------- lighting

/** A colour that gives off its own light (a screen, a glow stick): never relit, by day or night. */
export function emissive(ctx: CanvasRenderingContext2D, css: string): string {
  return recorderOf(ctx) ? `${css}${TAG}E` : css;
}

/** The per-channel multiply (0..~1.5) that `light` applies to a colour (lightRgb is linear in it). */
export function lightMultiplier(light?: Lighting): RGB {
  const w = lightRgb([255, 255, 255], light);
  return [w[0] / 255, w[1] / 255, w[2] / 255];
}

export type RGB = [number, number, number];

/**
 * How a scene lights its puppets.
 * - dayness: 1 = full daylight (colours as designed), 0 = night.
 * - nightColor: multiply colour used at dayness 0 (cool moonlight by default).
 * - tint / tintAmount: extra multiply colour, e.g. magenta stage wash.
 */
export interface Lighting {
  dayness?: number;
  nightColor?: string;
  tint?: string;
  tintAmount?: number;
}

const DEFAULT_NIGHT = '#4a4f8c';

export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToCss([r, g, b]: RGB, a = 1): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return a >= 1 ? `rgb(${c(r)},${c(g)},${c(b)})` : `rgba(${c(r)},${c(g)},${c(b)},${a})`;
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function mulRgb(a: RGB, b: RGB, gain = 1): RGB {
  return [(a[0] * b[0] * gain) / 255, (a[1] * b[1] * gain) / 255, (a[2] * b[2] * gain) / 255];
}

/** Relights one RGB colour. */
export function lightRgb(c: RGB, light?: Lighting): RGB {
  if (!light) return c;
  const day = light.dayness ?? 1;
  let out = c;
  if (day < 1) {
    // Night keeps a little saturation via a gamma-ish lift, so shapes stay readable.
    const night = mulRgb(c, hexToRgb(light.nightColor ?? DEFAULT_NIGHT), 1.15);
    out = mixRgb(night, c, day);
  }
  if (light.tint && (light.tintAmount ?? 1) > 0) {
    out = mixRgb(out, mulRgb(out, hexToRgb(light.tint), 1.35), light.tintAmount ?? 1);
  }
  return out;
}

/**
 * Returns a memoised hex -> css colour function for this lighting. Pass the context being drawn
 * into: on a WebGL recording context the colours come back unlit, tagged with the lighting, and
 * the GPU relights them (see gl/light.ts).
 */
export function makeLight(light?: Lighting, ctx?: CanvasRenderingContext2D): (hex: string) => string {
  const cache = new Map<string, string>();
  const rec = ctx ? recorderOf(ctx) : null;
  if (rec) {
    const id = rec.lightId(light);
    return hex => {
      let v = cache.get(hex);
      if (!v) { v = `${rgbToCss(hexToRgb(hex))}${TAG}${id}`; cache.set(hex, v); }
      return v;
    };
  }
  return hex => {
    let v = cache.get(hex);
    if (!v) {
      v = rgbToCss(lightRgb(hexToRgb(hex), light));
      cache.set(hex, v);
    }
    return v;
  };
}

// ---------------------------------------------------------------- paper pieces

/**
 * Sets the soft cut-paper drop shadow. `px` is device pixels per puppet unit
 * (shadow settings are in device space and ignore the canvas transform).
 */
export function setPaperShadow(ctx: CanvasRenderingContext2D, px: number, light?: Lighting) {
  const day = light?.dayness ?? 1;
  const a = 0.3 + 0.25 * (1 - day);
  ctx.shadowColor = day > 0.5 ? `rgba(70,40,20,${a})` : `rgba(5,5,25,${a})`;
  ctx.shadowBlur = Math.max(1, 4 * px);
  ctx.shadowOffsetX = 1.6 * px;
  ctx.shadowOffsetY = 2.6 * px;
}

export function noShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/** A brass split pin (paper fastener) at (x, y) in the current transform. */
export function drawSplitPin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, lit: (hex: string) => string) {
  ctx.beginPath();
  ctx.arc(x + r * 0.25, y + r * 0.35, r * 1.05, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,25,10,0.28)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = lit('#c9a24a');
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.15, y - r * 0.15, r * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = lit('#e8c96e');
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.38, r * 0.25, 0, Math.PI * 2);
  ctx.fillStyle = lit('#fff4c8');
  ctx.fill();
}
