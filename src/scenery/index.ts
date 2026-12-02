/**
 * Festival scenery for The Crab.
 *
 * Draw order for a frame:
 *   drawBackdrop(ctx, w, h, p)        sky, clouds, hills, field, festival site, stage
 *   ...crowd, crabs and the singer...  (see stageSpot() and crowdArea())
 *   drawLightsOverlay(ctx, w, h, p)   spots, lasers, disco ball and reflections (additive)
 *   drawForeground(ctx, w, h, p)      grass, flowers, bunting, vignette
 *
 * Each call renders its layers into an offscreen canvas once per stop-motion frame (time quantised
 * to p.fps, default 10) and just blits on the in-between rAF frames. Params are sampled on the first
 * call of each stepped frame; if time is not moving (paused) any change to dayness or energy
 * re-renders straight away. The `layers` export draws single layers directly with no caching.
 */
import { ALL_LAYERS, DEFAULT_FPS, type LayerFlags, type SceneParams } from './types';
import { scenePalette } from './palette';
import { layout } from './layout';
import { css, clamp01 } from './color';
import { type RC, glowStats } from './paper';
import { bumpCanvas, staticCanvas } from '../gl/renderer';
import { isGL } from '../gl/recorder';
import { mulberry32 } from './rng';
import { drawSky, drawClouds } from './layers/sky';
import { drawHillsFar, drawHillsMid } from './layers/hills';
import { drawSite } from './layers/site';
import { drawStage } from './layers/stage';
import { drawSkyBeams, drawLightsAdd, drawDiscoBall } from './layers/lights';
import { drawForeground as drawFg, drawVignette } from './layers/foreground';

export type { SceneParams, LayerFlags, SceneView } from './types';
export { ALL_LAYERS, DEFAULT_FPS } from './types';
export { scenePalette, shade, shadeLit, lightsFor, BASE, FLAG_COLOURS, LIGHT_COLOURS, type Palette } from './palette';
export { stageSpot, crowdArea, layout, type StageSpot, type CrowdArea, type Layout } from './layout';
export type { RGB } from './color';

type Ctx = CanvasRenderingContext2D;

/** Build the render context for a set of params. */
export function makeRC(ctx: Ctx, w: number, h: number, p: SceneParams): RC {
  const fps = p.fps ?? DEFAULT_FPS;
  const frame = Math.floor(p.time * fps + 1e-6);
  const t = frame / fps;
  // With WebGL every colour change redraws the pieces it touches, so day turns to night in 32 steps.
  const dayness = isGL(ctx) ? Math.round(clamp01(p.dayness) * 32) / 32 : clamp01(p.dayness);
  const pal = scenePalette(dayness);
  const L = layout(w, h);
  const beat = Math.max(0, p.beat ?? (t * 125) / 60); // negative beats (pre-roll) would break colour indexing
  return {
    ctx, w, h, S: L.S, p: { ...p, dayness }, pal, L, frame, t, beat,
    pulse: clamp01(p.beatPulse), energy: clamp01(p.energy), lights: pal.lights,
    jitter: p.jitter ?? true, seed: p.seed ?? 1,
    shadowCss: css(pal.shadow, pal.shadowAlpha * 0.55),
  };
}

// ---------- offscreen surfaces ----------

interface Surf { c: HTMLCanvasElement; x: Ctx }
function surf(): Surf {
  const c = document.createElement('canvas');
  return { c, x: c.getContext('2d')! };
}
function fit(s: Surf, pw: number, ph: number) {
  if (s.c.width !== pw || s.c.height !== ph) { s.c.width = pw; s.c.height = ph; }
}
/** Output image size and the world -> device-pixel transform for one draw call. */
interface Geom { pw: number; ph: number; sx: number; sy: number; tx: number; ty: number; ps: number; tag: string }

function geom(ctx: Ctx, w: number, h: number, p: SceneParams): Geom {
  const v = p.view;
  if (v) {
    const pw = Math.max(1, Math.ceil(v.outW)), ph = Math.max(1, Math.ceil(v.outH));
    const sx = v.flip ? -v.scale : v.scale;
    return { pw, ph, sx, sy: v.scale, tx: v.tx, ty: v.ty, ps: v.scale, tag: `v${pw}x${ph}|${sx.toFixed(5)}|${v.tx.toFixed(2)}|${v.ty.toFixed(2)}` };
  }
  const ps = pixelScale(ctx);
  const pw = Math.max(1, Math.ceil(w * ps)), ph = Math.max(1, Math.ceil(h * ps));
  return { pw, ph, sx: ps, sy: ps, tx: 0, ty: 0, ps, tag: `${pw}x${ph}` };
}

function begin(s: Surf, pw: number, ph: number, g: Geom, clear = true) {
  fit(s, pw, ph);
  s.x.setTransform(1, 0, 0, 1, 0, 0);
  s.x.globalAlpha = 1;
  s.x.globalCompositeOperation = 'source-over';
  if (clear) s.x.clearRect(0, 0, pw, ph);
  s.x.setTransform(g.sx, 0, 0, g.sy, g.tx, g.ty);
}

const scratch = surf();
const glowSurf = surf();
/** Whether glowSurf may hold anything (it is only cleared, and only stamped, when a layer drew glows). */
let glowDirty = true;

let grainPattern: CanvasPattern | null = null;
let grainOwner: Ctx | null = null;
let grainCanvas: HTMLCanvasElement | null = null;
/** The paper grain tile (180 px square, seeded). */
function grainTile(): HTMLCanvasElement {
  if (!grainCanvas) {
    const n = document.createElement('canvas');
    n.width = n.height = 180;
    const nx = n.getContext('2d')!;
    const img = nx.createImageData(180, 180);
    const r = mulberry32(99);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r();
      const light = v > 0.5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 30;
      img.data[i + 3] = Math.round(Math.abs(v - 0.5) * 2 * (r() < 0.15 ? 34 : 13));
    }
    nx.putImageData(img, 0, 0);
    staticCanvas(n);
    grainCanvas = n;
  }
  return grainCanvas;
}
function grain(x: Ctx): CanvasPattern {
  if (!grainPattern || grainOwner !== x) {
    grainPattern = x.createPattern(grainTile(), 'repeat')!;
    grainOwner = x;
  }
  return grainPattern;
}

// ---------- WebGL: layers drawn straight into the frame ----------
// With a WebGL recording context the scenery isn't cached in canvases: every piece goes straight
// into the frame (the recorder caches pieces itself, and the GPU places them), each layer casts
// one soft shadow as a group, and glows are added after their layer, as the compositor does.

function setWorld(ctx: Ctx, g: Geom) { ctx.setTransform(g.sx, 0, 0, g.sy, g.tx, g.ty); }

interface GlowCall { img: CanvasImageSource; x: number; y: number; w: number; h: number; a: number }
/** Stands in for the glow surface: remembers the glows (world coordinates) to add afterwards. */
function glowCatcher(calls: GlowCall[]): Ctx {
  const c = {
    globalAlpha: 1, globalCompositeOperation: 'lighter',
    drawImage(img: CanvasImageSource, x: number, y: number, w: number, h: number) { calls.push({ img, x, y, w, h, a: c.globalAlpha }); },
  };
  return c as unknown as Ctx;
}
function addGlows(ctx: Ctx, g: Geom, calls: GlowCall[], alpha = 1) {
  if (!calls.length) return;
  ctx.save();
  setWorld(ctx, g);
  ctx.globalCompositeOperation = 'lighter';
  for (const k of calls) { ctx.globalAlpha = Math.min(1, k.a * alpha); ctx.drawImage(k.img, k.x, k.y, k.w, k.h); }
  ctx.restore();
}

type GLCtx = Ctx & { beginShadowGroup(css: string, blur: number, x: number, y: number): void; endShadowGroup(): void };

function compositeGL(ctx: Ctx, rc: RC, fn: (rc: RC) => void, g: Geom, shadow = true) {
  const calls: GlowCall[] = [];
  rc.ctx = ctx;
  rc.gctx = glowCatcher(calls);
  const ps = g.ps;
  if (shadow) (ctx as GLCtx).beginShadowGroup(css(rc.pal.shadow, rc.pal.shadowAlpha), rc.pal.shadowBlur * rc.S * ps, 4 * rc.S * ps, 7 * rc.S * ps);
  ctx.save();
  setWorld(ctx, g);
  fn(rc);
  ctx.restore();
  if (shadow) (ctx as GLCtx).endShadowGroup();
  rc.gctx = undefined;
  addGlows(ctx, g, calls);
}

function* backdropGL(ctx: Ctx, rc: RC, g: Geom, p: SceneParams): Generator<void> {
  const f = flagsOf(p);
  ctx.save();
  setWorld(ctx, g);
  rc.ctx = ctx;
  if (f.sky) drawSky(rc);
  else { ctx.fillStyle = '#3a3d48'; ctx.fillRect(0, 0, rc.w, rc.h); }
  ctx.restore();
  if (f.clouds) { compositeGL(ctx, rc, drawClouds, g); yield; }
  if (f.hills) { compositeGL(ctx, rc, drawHillsFar, g); compositeGL(ctx, rc, drawHillsMid, g); yield; }
  if (f.lights) { ctx.save(); setWorld(ctx, g); rc.ctx = ctx; drawSkyBeams(rc); ctx.restore(); }
  if (f.site) { compositeGL(ctx, rc, drawSite, g); yield; }
  if (f.stage) compositeGL(ctx, rc, drawStage, g);
  if (f.grain) {
    // Over the whole backdrop, which is opaque (so the same as the compositor's source-atop).
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = ctx.createPattern(grainTile(), 'repeat')!;
    ctx.fillRect(0, 0, g.pw, g.ph);
    ctx.restore();
  }
}

function applyGrain(s: Surf) {
  s.x.save();
  s.x.setTransform(1, 0, 0, 1, 0, 0);
  s.x.globalCompositeOperation = 'source-atop';
  s.x.fillStyle = grain(s.x);
  s.x.fillRect(0, 0, s.c.width, s.c.height);
  s.x.restore();
}

/** Render a layer into scratch, then stamp it onto dst with a soft paper drop shadow and its glows added on top. */
function composite(dst: Surf, rc: RC, fn: (rc: RC) => void, g: Geom, shadow = true, withGrain = false) {
  const pw = dst.c.width, ph = dst.c.height, ps = g.ps;
  begin(scratch, pw, ph, g);
  // Full-screen clears and copies are what slow devices struggle with, so skip the glow pass for
  // layers that drew no glows.
  const resized = glowSurf.c.width !== pw || glowSurf.c.height !== ph;
  begin(glowSurf, pw, ph, g, glowDirty && !resized);
  const glows0 = glowStats.n;
  const prev = rc.ctx;
  rc.ctx = scratch.x;
  rc.gctx = glowSurf.x;
  fn(rc);
  const glowed = glowStats.n !== glows0;
  glowDirty = glowed;
  rc.ctx = prev;
  rc.gctx = undefined;
  if (withGrain) applyGrain(scratch);
  const d = dst.x;
  d.save();
  d.setTransform(1, 0, 0, 1, 0, 0);
  if (shadow) {
    d.shadowColor = css(rc.pal.shadow, rc.pal.shadowAlpha);
    d.shadowBlur = rc.pal.shadowBlur * rc.S * ps;
    d.shadowOffsetX = 4 * rc.S * ps;
    d.shadowOffsetY = 7 * rc.S * ps;
  }
  d.drawImage(scratch.c, 0, 0);
  d.shadowColor = 'transparent';
  if (glowed) {
    d.globalCompositeOperation = 'lighter';
    d.drawImage(glowSurf.c, 0, 0);
  }
  d.restore();
}

// ---------- step cache ----------

interface Slot { surf: Surf; key: string; frame: number; params: string; time: number }
function slot(): Slot { return { surf: surf(), key: '', frame: -1, params: '', time: NaN }; }

function pixelScale(ctx: Ctx): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b) || 1;
}

function flagsOf(p: SceneParams): LayerFlags {
  return { ...ALL_LAYERS, ...p.layers };
}

/** Returns true when the slot must be re-rendered (and records the new state). */
function stale(s: Slot, g: Geom, p: SceneParams, rc: RC): boolean {
  const { pw, ph } = g;
  const f = flagsOf(p);
  const key = `${g.tag}|${rc.seed}|${rc.jitter}|${p.fps ?? DEFAULT_FPS}|${Object.values(f).join('')}`;
  const params = `${rc.p.dayness.toFixed(4)}|${rc.energy.toFixed(3)}`;
  const need = s.key !== key || s.frame !== rc.frame || (s.params !== params && s.time === p.time);
  if (need) {
    fit(s.surf, pw, ph);
    s.key = key; s.frame = rc.frame; s.params = params;
    // Drawn into a WebGL frame as a texture: re-upload it.
    bumpCanvas(s.surf.c);
  }
  s.time = p.time;
  return need;
}

const backdropSlot = slot();
const foregroundSlot = slot();
const addSlot = slot();
const solidSlot = slot();

/** Everything behind the crowd: sky, clouds, hills, field, festival site, sky searchlights and the stage. */
export function drawBackdrop(ctx: Ctx, w: number, h: number, p: SceneParams) {
  for (const _ of drawBackdropSteps(ctx, w, h, p)) { /* all of it */ }
}

/**
 * drawBackdrop in slices: when the cached backdrop is due a redraw, it yields between layers (each
 * a full-screen composite with a soft shadow), so a caller drawing ahead can spread them over
 * several display frames. On WebKit a frame waits for all the canvas work queued in it, and the
 * whole rebuild in one frame was a visible hitch. If the caller abandons it part-way, the slot is
 * left marked stale and is rebuilt next time.
 */
export function* drawBackdropSteps(ctx: Ctx, w: number, h: number, p: SceneParams): Generator<void> {
  const rc = makeRC(ctx, w, h, p);
  const s = backdropSlot;
  const g = geom(ctx, w, h, p);
  if (isGL(ctx)) { yield* backdropGL(ctx, rc, g, p); return; }
  if (stale(s, g, p, rc)) {
    const key = s.key;
    s.key = '';
    const f = flagsOf(p);
    const b = s.surf;
    begin(b, b.c.width, b.c.height, g);
    rc.ctx = b.x;
    if (f.sky) drawSky(rc);
    else { b.x.fillStyle = '#3a3d48'; b.x.fillRect(0, 0, w, h); }
    if (f.clouds) { composite(b, rc, drawClouds, g); yield; }
    if (f.hills) {
      composite(b, rc, drawHillsFar, g); yield;
      composite(b, rc, drawHillsMid, g); yield;
    }
    // composite() leaves rc.ctx as it found it, but the yields above let other drawing run.
    rc.ctx = b.x;
    b.x.setTransform(g.sx, 0, 0, g.sy, g.tx, g.ty);
    if (f.lights) drawSkyBeams(rc);
    if (f.site) { composite(b, rc, drawSite, g); yield; }
    if (f.stage) composite(b, rc, drawStage, g);
    if (f.grain) applyGrain(b);
    s.key = key;
  }
  blit(ctx, s.surf, w, h, 'source-over', !!p.view);
}

/** Grass, flowers and bunting in front of the crowd, then the vignette. Transparent elsewhere. */
export function drawForeground(ctx: Ctx, w: number, h: number, p: SceneParams) {
  const f = flagsOf(p);
  if (!f.foreground) return;
  const rc = makeRC(ctx, w, h, p);
  const s = foregroundSlot;
  const g = geom(ctx, w, h, p);
  if (isGL(ctx)) {
    // (No grain on the foreground with WebGL: the compositor lays it only over the foreground's pieces.)
    compositeGL(ctx, rc, drawFg, g, true);
    ctx.save();
    if (p.view) { ctx.setTransform(1, 0, 0, 1, 0, 0); drawVignette({ ...rc, ctx, w: g.pw, h: g.ph }); }
    else { setWorld(ctx, g); drawVignette({ ...rc, ctx }); }
    ctx.restore();
    return;
  }
  if (stale(s, g, p, rc)) {
    const b = s.surf;
    begin(b, b.c.width, b.c.height, g);
    composite(b, rc, drawFg, g, true, f.grain);
    if (p.view) {
      // The vignette belongs to the screen, not the world.
      b.x.setTransform(1, 0, 0, 1, 0, 0);
      drawVignette({ ...rc, ctx: b.x, w: b.c.width, h: b.c.height });
    } else {
      rc.ctx = b.x;
      drawVignette(rc);
    }
  }
  blit(ctx, s.surf, w, h, 'source-over', !!p.view);
}

/**
 * The disco ball itself, a solid paper object hanging in front of the canopy. drawLightsOverlay draws
 * it too unless told not to; call this directly (and pass { ball: false } to the overlay) to put
 * things such as the giant crab in front of the ball.
 */
export function drawDiscoBallLayer(ctx: Ctx, w: number, h: number, p: SceneParams) {
  if (!flagsOf(p).lights) return;
  const rc = makeRC(ctx, w, h, p);
  const g = geom(ctx, w, h, p);
  if (isGL(ctx)) { ctx.save(); setWorld(ctx, g); rc.ctx = ctx; drawDiscoBall(rc); ctx.restore(); return; }
  if (stale(solidSlot, g, p, rc)) {
    const b = solidSlot.surf;
    begin(b, b.c.width, b.c.height, g);
    rc.ctx = b.x;
    drawDiscoBall(rc);
  }
  blit(ctx, solidSlot.surf, w, h, 'source-over', !!p.view);
}

/** Show lights over the crowd: stage wash, spot cones, lasers, the disco ball and its reflections. */
export function drawLightsOverlay(ctx: Ctx, w: number, h: number, p: SceneParams, opts: { ball?: boolean } = {}) {
  const f = flagsOf(p);
  if (!f.lights) return;
  if (opts.ball !== false) drawDiscoBallLayer(ctx, w, h, p);
  const rc = makeRC(ctx, w, h, p);
  const g = geom(ctx, w, h, p);
  if (isGL(ctx)) {
    // Additive light adds up the same drawn straight in; glows take the overlay's alpha too.
    const calls: GlowCall[] = [];
    ctx.save();
    setWorld(ctx, g);
    ctx.globalAlpha = p.lightsAlpha ?? 1;
    rc.ctx = ctx;
    rc.gctx = glowCatcher(calls);
    drawLightsAdd(rc);
    rc.gctx = undefined;
    ctx.restore();
    addGlows(ctx, g, calls, p.lightsAlpha ?? 1);
    return;
  }
  if (stale(addSlot, g, p, rc)) {
    const b = addSlot.surf;
    begin(b, b.c.width, b.c.height, g);
    rc.ctx = b.x;
    drawLightsAdd(rc);
  }
  blit(ctx, addSlot.surf, w, h, 'lighter', !!p.view, p.lightsAlpha ?? 1);
}

/** Convenience: the whole scene, with an optional callback to draw characters between backdrop and lights. */
export function drawScene(ctx: Ctx, w: number, h: number, p: SceneParams, characters?: (ctx: Ctx) => void) {
  drawBackdrop(ctx, w, h, p);
  characters?.(ctx);
  drawLightsOverlay(ctx, w, h, p);
  drawForeground(ctx, w, h, p);
}

function blit(ctx: Ctx, s: Surf, w: number, h: number, op: GlobalCompositeOperation = 'source-over', screen = false, alpha = 1) {
  ctx.save();
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = alpha;
  if (screen) ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (screen) ctx.drawImage(s.c, 0, 0);
  else ctx.drawImage(s.c, 0, 0, w, h);
  ctx.restore();
}

/**
 * Individual layers as direct, uncached draws (no soft layer shadow). Useful for tests or for
 * interleaving characters between scenery layers.
 */
export const layers = {
  sky: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawSky(makeRC(ctx, w, h, p)),
  clouds: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawClouds(makeRC(ctx, w, h, p)),
  hillsFar: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawHillsFar(makeRC(ctx, w, h, p)),
  hillsMid: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawHillsMid(makeRC(ctx, w, h, p)),
  skyBeams: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawSkyBeams(makeRC(ctx, w, h, p)),
  site: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawSite(makeRC(ctx, w, h, p)),
  stage: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawStage(makeRC(ctx, w, h, p)),
  discoBall: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawDiscoBall(makeRC(ctx, w, h, p)),
  lights: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawLightsAdd(makeRC(ctx, w, h, p)),
  foreground: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawFg(makeRC(ctx, w, h, p)),
  vignette: (ctx: Ctx, w: number, h: number, p: SceneParams) => drawVignette(makeRC(ctx, w, h, p)),
};
