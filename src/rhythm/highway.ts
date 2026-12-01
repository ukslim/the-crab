// The highway: three paper lanes laid over the crowd from the singer's feet to the rings your Crab
// Team holds up, the crabs crowd-surfing down them, bunting for holds, the CRAB! / TEAM! cards, and
// the bits of paper that fly when you hit something.
//
// This canvas is redrawn every display frame (positions come straight from the audio clock, so the
// timing reads smoothly), but the crabs' legs and wobble still step at 12 fps like everything else.

import { drawClawdia, CLAWDIA_REST } from '../props/clawdia';
import { hash01 } from '../singer';
import type { Note } from './chart';
import type { View } from './scene';

export const LANE_COLOURS = ['#ff5fc8', '#ffd23f', '#4fd8ff'];
const PAPER = '#fbf6ea';
const CRAB_RED = '#e8452a';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface P { x: number; y: number; s: number }

/** Screen point on the highway: `off` lanes from the centre (-1.5..1.5), `z` from 0 (hit line) to 1 (far end). */
export function project(V: View, off: number, z: number): P {
  const k = 1 / V.farS - 1;
  const d = Math.max(0.3, 1 + k * z);
  const s = 1 / d;
  const yV = (V.farY - V.farS * V.hitY) / (1 - V.farS);
  return { x: V.xC + off * V.laneW * s, y: yV + (V.hitY - yV) * s, s };
}

// ---------------------------------------------------------------- crab sprites

/** Clawdia without her poles, pre-cut at the size the notes need: two paints, four leg frames, claws shut and open. */
export class Sprites {
  private cache = new Map<string, HTMLCanvasElement>();
  private w = 0;
  /** CSS width of a crab at the hit line. */
  base = 0;
  resize(V: View) {
    const w = Math.ceil(V.laneW * 0.86 * V.dpr * 1.25);
    if (w !== this.w) { this.w = w; this.cache.clear(); }
    this.base = V.laneW * 0.86;
  }
  /** Sprite canvas (440 x 380 crab units, body centre at 220, 240). */
  get(paint: 'red' | 'pink', leg: number, open: boolean): HTMLCanvasElement {
    const key = `${paint}${leg}${open ? 1 : 0}`;
    let c = this.cache.get(key);
    if (!c) {
      c = document.createElement('canvas');
      const u = this.w / 440;
      c.width = this.w; c.height = Math.ceil(380 * u);
      const x = c.getContext('2d')!;
      drawClawdia(x, 220 * u, 240 * u, u, {
        ...CLAWDIA_REST, poles: false, paint, legs: leg * Math.PI / 2, clawOpen: open ? 0.85 : 0.25, clawUp: open ? 0.95 : 0.55, lookY: 0.7, lookX: 0,
      }, undefined, leg);
      this.cache.set(key, c);
    }
    return c;
  }
}

/** Draws a crab sprite with its body centre at (x, y), `w` CSS px wide. */
function drawCrab(ctx: CanvasRenderingContext2D, sp: Sprites, x: number, y: number, w: number, paint: 'red' | 'pink', frame: number, open: boolean, rot = 0, alpha = 1) {
  const img = sp.get(paint, ((frame % 4) + 4) % 4, open);
  const h = w * img.height / img.width;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(img, -w / 2, -h * (240 / 380), w, h);
  ctx.restore();
}

// ---------------------------------------------------------------- effects

interface Fx {
  kind: 'fly' | 'fall' | 'ring' | 'bit' | 'beam';
  t0: number; life: number;
  x: number; y: number; s: number;
  vx: number; vy: number; rot: number; vr: number;
  colour: string; paint: 'red' | 'pink'; lane: number;
}
const fx: Fx[] = [];
const mk = (f: Partial<Fx> & Pick<Fx, 'kind' | 't0' | 'life'>): Fx => ({ x: 0, y: 0, s: 1, vx: 0, vy: 0, rot: 0, vr: 0, colour: '#fff', paint: 'red', lane: 1, ...f });

export const effects = {
  clear() { fx.length = 0; },
  /** A crab bopped back towards the stage. */
  fly(now: number, V: View, lane: number, paint: 'red' | 'pink', size: number, seed: number) {
    const p = project(V, lane - 1, 0);
    fx.push(mk({ kind: 'fly', t0: now, life: 0.6, x: p.x, y: p.y, s: size, vx: (hash01(seed, 1) - 0.5) * V.laneW * 1.2, rot: 0, vr: (hash01(seed, 2) < 0.5 ? -1 : 1) * (5 + 4 * hash01(seed, 3)), paint, lane }));
  },
  /** A missed crab tumbling into the crowd. */
  fall(now: number, V: View, lane: number, paint: 'red' | 'pink', size: number, seed: number) {
    const p = project(V, lane - 1, -0.05);
    fx.push(mk({ kind: 'fall', t0: now, life: 0.7, x: p.x, y: p.y, s: size, vx: (hash01(seed, 4) - 0.5) * 160, vy: -120, vr: (hash01(seed, 5) - 0.5) * 8, paint }));
  },
  ring(now: number, V: View, lane: number, colour: string) {
    const p = project(V, lane - 1, 0);
    fx.push(mk({ kind: 'ring', t0: now, life: 0.32, x: p.x, y: p.y, s: V.laneW, colour }));
  },
  beam(now: number, lane: number) { fx.push(mk({ kind: 'beam', t0: now, life: 0.16, lane })); },
  /** Paper confetti, from a point. */
  burst(now: number, x: number, y: number, n: number, spread: number, seed: number) {
    const cols = [CRAB_RED, PAPER, ...LANE_COLOURS, '#7dff6a'];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (hash01(seed, i, 1) - 0.5) * 2.6;
      const v = spread * (0.5 + hash01(seed, i, 2));
      fx.push(mk({
        kind: 'bit', t0: now, life: 0.8 + 0.5 * hash01(seed, i, 3), x: x + (hash01(seed, i, 6) - 0.5) * spread * 0.6, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: hash01(seed, i, 4) * 6, vr: (hash01(seed, i, 5) - 0.5) * 20,
        s: spread * 0.05 * (0.7 + 0.6 * hash01(seed, i, 7)), colour: cols[i % cols.length],
      }));
    }
  },
};

/** Lane flashes go under the notes ('under'), everything else over them. */
function drawFx(ctx: CanvasRenderingContext2D, V: View, sp: Sprites, now: number, frame: number, pass: 'under' | 'over') {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    const k = (now - f.t0) / f.life;
    if (k >= 1 || k < -0.5) { fx.splice(i, 1); continue; }
    if (k < 0 || (f.kind === 'beam') !== (pass === 'under')) continue;
    const t = now - f.t0;
    if (f.kind === 'fly') {
      const far = project(V, (f.lane - 1) * 0.6, 0.85);
      const x = lerp(f.x, far.x + f.vx, k), y = lerp(f.y, far.y, k) - Math.sin(Math.PI * k) * V.laneW * 1.4;
      drawCrab(ctx, sp, x, y, f.s * lerp(1, 0.3, k), f.paint, frame, true, f.vr * t, 1 - clamp01((k - 0.7) / 0.3));
    } else if (f.kind === 'fall') {
      const x = f.x + f.vx * t, y = f.y + f.vy * t + 1400 * t * t;
      drawCrab(ctx, sp, x, y, f.s, f.paint, frame, false, f.vr * t, 0.75 * (1 - k));
    } else if (f.kind === 'ring') {
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = f.colour; ctx.lineWidth = Math.max(2, f.s * 0.06 * (1 - k));
      ctx.beginPath(); ctx.ellipse(f.x, f.y, f.s * (0.42 + 0.5 * k), f.s * (0.17 + 0.22 * k), 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } else if (f.kind === 'beam') {
      const a = project(V, f.lane - 1.5, 0), b = project(V, f.lane - 0.5, 0), c = project(V, f.lane - 0.5, 0.75), d = project(V, f.lane - 1.5, 0.75);
      const g = ctx.createLinearGradient(0, a.y, 0, c.y);
      g.addColorStop(0, hexA(LANE_COLOURS[f.lane], 0.45 * (1 - k)));
      g.addColorStop(1, hexA(LANE_COLOURS[f.lane], 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
    } else {
      const x = f.x + f.vx * t, y = f.y + f.vy * t + 900 * t * t;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(f.rot + f.vr * t);
      ctx.globalAlpha = 1 - clamp01((k - 0.6) / 0.4);
      ctx.fillStyle = f.colour;
      ctx.fillRect(-f.s, -f.s * 0.6, f.s * 2, f.s * 1.2);
      ctx.restore();
    }
  }
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(a).toFixed(3)})`;
}

// ---------------------------------------------------------------- the highway

export interface NoteView {
  note: Note;
  /** '' still to play, 'holding' while a hold is held, 'dropped' a hold let go early. Others are not drawn. */
  state: '' | 'holding' | 'dropped';
  paint: 'red' | 'pink';
  /** Size factor (the fourteen-metre crab). */
  size: number;
}

export interface HighwayState {
  /** Game time (seconds on the song clock, offset applied). */
  T: number;
  /** Seconds of travel from the far end to the hit line. */
  approach: number;
  /** Beat times in range, for the beat lines: [time, isBar]. */
  beats: [number, boolean][];
  notes: NoteView[];
  pressed: boolean[];
  /** 0..1 beat pulse, and the 12 fps paper frame. */
  pulse: number;
  frame: number;
  /** 0..1 how dark it is (lanes glow more at night). */
  night: number;
  /** Fade the whole highway (title / fail). */
  alpha: number;
  /** Real-time clock for effects. */
  now: number;
}

export function drawHighway(ctx: CanvasRenderingContext2D, V: View, sp: Sprites, h: HighwayState) {
  const { dpr } = V;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = h.alpha;
  const zOf = (t: number) => (t - h.T) / h.approach;
  const zNear = -0.08;

  // Backing, so the lanes read over a busy crowd.
  const A = project(V, -1.5, 1), B = project(V, 1.5, 1), C = project(V, 1.5, zNear), D = project(V, -1.5, zNear);
  const back = ctx.createLinearGradient(0, A.y, 0, C.y);
  back.addColorStop(0, 'rgba(25,12,30,0)');
  back.addColorStop(0.2, `rgba(25,12,30,${0.5 + 0.1 * h.night})`);
  back.addColorStop(1, `rgba(25,12,30,${0.62 + 0.1 * h.night})`);
  ctx.fillStyle = back;
  ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.lineTo(D.x, D.y); ctx.closePath(); ctx.fill();

  // Lanes: coloured paper strips, fading out towards the stage.
  for (let i = 0; i < 3; i++) {
    const a = project(V, i - 1.5 + 0.06, 1), b = project(V, i - 0.5 - 0.06, 1), c = project(V, i - 0.5 - 0.06, zNear), d = project(V, i - 1.5 + 0.06, zNear);
    const g = ctx.createLinearGradient(0, a.y, 0, c.y);
    g.addColorStop(0, hexA(LANE_COLOURS[i], 0));
    g.addColorStop(0.25, hexA(LANE_COLOURS[i], 0.16 + 0.06 * h.night));
    g.addColorStop(1, hexA(LANE_COLOURS[i], (h.pressed[i] ? 0.5 : 0.3) + 0.08 * h.night));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  }
  // Paper edges along the lanes.
  const edge = ctx.createLinearGradient(0, A.y, 0, C.y);
  edge.addColorStop(0, 'rgba(255,250,235,0)');
  edge.addColorStop(0.3, 'rgba(255,250,235,0.55)');
  edge.addColorStop(1, 'rgba(255,250,235,0.85)');
  ctx.strokeStyle = edge;
  for (const off of [-1.5, -0.5, 0.5, 1.5]) {
    const f = project(V, off, 1), n = project(V, off, zNear);
    ctx.lineWidth = Math.abs(off) > 1 ? 3 : 1.5;
    ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(n.x, n.y); ctx.stroke();
  }
  // Beat lines across the highway (bars stronger).
  ctx.lineCap = 'round';
  for (const [t, bar] of h.beats) {
    const z = zOf(t);
    if (z < 0 || z > 1) continue;
    const l = project(V, -1.5, z), r = project(V, 1.5, z);
    ctx.strokeStyle = `rgba(255,250,235,${(bar ? 0.5 : 0.22) * clamp01((1 - z) / 0.3)})`;
    ctx.lineWidth = (bar ? 3 : 1.5) * l.s;
    ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(r.x, r.y); ctx.stroke();
  }

  drawFx(ctx, V, sp, h.now, h.frame, 'under');

  // The rings at the hit line.
  for (let i = 0; i < 3; i++) {
    const p = project(V, i - 1, 0);
    const rx = V.laneW * 0.42, ry = V.laneW * 0.17;
    const pr = h.pressed[i];
    ctx.save();
    // A flat offset shadow (no blur: this is drawn every frame).
    ctx.fillStyle = 'rgba(20,10,10,0.3)';
    ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 4, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pr ? hexA(LANE_COLOURS[i], 0.55) : 'rgba(255,250,235,0.16)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(3, V.laneW * 0.05) * (1 + 0.15 * h.pulse);
    ctx.strokeStyle = LANE_COLOURS[i];
    ctx.stroke();
    ctx.lineWidth = Math.max(1, V.laneW * 0.012);
    ctx.strokeStyle = PAPER;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Notes, far to near.
  for (let i = h.notes.length - 1; i >= 0; i--) {
    const nv = h.notes[i];
    const n = nv.note;
    const z = zOf(n.t);
    const fadeIn = clamp01((1 - z) / 0.12);
    if (n.kind === 'shout') { drawCard(ctx, V, n, z, fadeIn); continue; }
    if (n.kind === 'hold') {
      const z0 = nv.state === 'holding' ? 0 : z;
      const z1 = Math.min(1, zOf(n.te));
      drawBunting(ctx, V, n.lane, Math.max(z0, nv.state === 'holding' ? 0 : -0.3), z1, h, n.id, nv.state === 'dropped' ? 0.35 : fadeIn);
      if (nv.state === 'dropped') continue;
    }
    const zc = nv.state === 'holding' ? 0 : z;
    if (zc > 1 || zc < -0.3) continue;
    const p = project(V, n.lane - 1, zc);
    const w = sp.base * p.s * nv.size;
    // Moving crabs keep still on the page (no stepped wobble); only their legs and claws go at 12 fps.
    const open = Math.floor(h.frame / 3 + n.id) % 2 === 0;
    const lift = nv.state === 'holding' ? Math.sin(h.now * 30) * 3 : 0;
    drawCrab(ctx, sp, p.x, p.y - w * 0.12 + lift, w, nv.paint, h.frame + n.id, open, 0, fadeIn);
  }
  drawFx(ctx, V, sp, h.now, h.frame, 'over');
  ctx.globalAlpha = 1;
}

/** A CRAB! / TEAM! card across all three lanes. */
function drawCard(ctx: CanvasRenderingContext2D, V: View, n: Note, z: number, alpha: number) {
  if (z > 1 || z < -0.3) return;
  const p = project(V, 0, z);
  const big = n.big ? 1.35 : 1;
  const w = V.laneW * 3 * 0.94 * p.s * (n.big ? 1.05 : 1), hgt = V.laneW * 0.42 * p.s * big;
  const rot = (n.id % 2 ? 1 : -1) * 2.5 * Math.PI / 180;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(p.x, p.y - hgt * 0.35);
  ctx.rotate(rot);
  ctx.fillStyle = 'rgba(30,15,10,0.4)';
  ctx.beginPath(); ctx.roundRect(-w / 2 + 3 * p.s, -hgt / 2 + 5 * p.s, w, hgt, 4 * p.s); ctx.fill();
  ctx.fillStyle = n.big ? '#ffe066' : PAPER;
  ctx.beginPath(); ctx.roundRect(-w / 2, -hgt / 2, w, hgt, 4 * p.s); ctx.fill();
  ctx.lineWidth = Math.max(2, 4 * p.s);
  ctx.strokeStyle = CRAB_RED;
  ctx.beginPath(); ctx.roundRect(-w / 2 + 5 * p.s, -hgt / 2 + 5 * p.s, w - 10 * p.s, hgt - 10 * p.s, 3 * p.s); ctx.stroke();
  ctx.fillStyle = CRAB_RED;
  const fs = Math.min(hgt * 0.62, w / Math.max(4, n.word.length) * 1.5);
  ctx.font = `800 ${fs.toFixed(1)}px "Avenir Next", "Trebuchet MS", system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(n.word, 0, hgt * 0.04);
  ctx.restore();
}

/** A hold: a string of bunting along the lane from z0 to z1. */
function drawBunting(ctx: CanvasRenderingContext2D, V: View, lane: number, z0: number, z1: number, h: HighwayState, seed: number, alpha: number) {
  if (z1 <= z0) return;
  const pts: P[] = [];
  const N = Math.max(4, Math.ceil((z1 - z0) * 26));
  for (let i = 0; i <= N; i++) pts.push(project(V, lane - 1, lerp(z0, z1, i / N)));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = PAPER; ctx.lineWidth = Math.max(1.5, 3 * pts[0].s);
  ctx.beginPath();
  pts.forEach((p, i) => { const y = p.y - V.laneW * 0.1 * p.s; if (i) ctx.lineTo(p.x, y); else ctx.moveTo(p.x, y); });
  ctx.stroke();
  const cols = [LANE_COLOURS[lane], PAPER, CRAB_RED];
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[i + 1];
    const w = V.laneW * 0.22 * a.s;
    const sw = Math.sin(h.now * 6 + i) * 0.15;
    const ya = a.y - V.laneW * 0.1 * a.s, yb = b.y - V.laneW * 0.1 * b.s;
    ctx.fillStyle = cols[(i + seed) % 3];
    ctx.beginPath();
    ctx.moveTo(a.x - w / 2, ya); ctx.lineTo(a.x + w / 2, ya);
    ctx.lineTo(lerp(a.x, b.x, 0.5) + w * sw, lerp(ya, yb, 0.5) + w * 0.5);
    ctx.closePath(); ctx.fill();
  }
  // A flag at the end.
  const e = pts[pts.length - 1];
  ctx.fillStyle = LANE_COLOURS[lane];
  ctx.fillRect(e.x - 2 * e.s, e.y - V.laneW * 0.5 * e.s, 4 * e.s, V.laneW * 0.4 * e.s);
  ctx.beginPath(); ctx.moveTo(e.x + 2 * e.s, e.y - V.laneW * 0.5 * e.s); ctx.lineTo(e.x + V.laneW * 0.22 * e.s, e.y - V.laneW * 0.4 * e.s); ctx.lineTo(e.x + 2 * e.s, e.y - V.laneW * 0.3 * e.s); ctx.fill();
  ctx.restore();
}
