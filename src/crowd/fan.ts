// Festival crowd: split-pin paper puppets from a mix-and-match character creator.
//
// randomFan(seed) assembles a person from parts (hair, hat, top and pattern,
// legs, shoes, face details, accessories, props) with seeded, weighted picks.
// The named ARCHETYPES (bucket, glitter, beard, claws = the Crab Team, steward)
// are presets laid over a random base, used where the story needs a type.
//
// Units: origin at the ground between the feet, y down, a figure is about 280
// units tall at scale 1. Angle conventions match the singer: shoulder 0 = arm
// hanging down, positive = raised outward, 180 = straight up; elbow positive
// keeps rotating the same way. See crowd.html for a demo of every part.

import { drawClawdia, CLAWDIA_REST } from '../props/clawdia';
import { type Lighting, makeLight, emissive, setPaperShadow, noShadow, drawSplitPin, hash01 } from '../singer/paper';

export const HAIR_STYLES = ['short', 'long', 'bun', 'curly', 'shaved', 'bob', 'afro', 'mohawk', 'pigtails', 'ponytail', 'spiky', 'bald', 'braids'] as const;
export const HATS = ['none', 'bucket', 'cap', 'beanie', 'sunhat', 'cowboy', 'bandana', 'visor', 'glowband', 'flowerband', 'claws'] as const;
export const PATTERNS = ['plain', 'stripes', 'dots', 'tiedye', 'check', 'zigzag', 'star', 'floral', 'sequin', 'band', 'hivis'] as const;
export const LEGS = ['shorts', 'trousers', 'skirt', 'dungarees'] as const;
export const SHOES = ['wellies', 'trainers', 'boots', 'sandals'] as const;
export const GLASSES = ['none', 'sun', 'round', 'heart'] as const;
export const PAINTS = ['none', 'stripes', 'stars', 'heart'] as const;
export const ACCESSORIES = ['none', 'bumbag', 'backpack', 'lei', 'scarf', 'wristbands'] as const;
export const PROPS = ['none', 'pint', 'phone', 'flag', 'card', 'crab'] as const;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type Hat = (typeof HATS)[number];
export type TopPattern = (typeof PATTERNS)[number];
export type LegStyle = (typeof LEGS)[number];
export type Shoes = (typeof SHOES)[number];
export type Glasses = (typeof GLASSES)[number];
export type FacePaint = (typeof PAINTS)[number];
export type Accessory = (typeof ACCESSORIES)[number];
export type Prop = (typeof PROPS)[number];
export type FanMouth = 'smile' | 'grin' | 'shout' | 'oo' | 'flat';
export type FanEyes = 'open' | 'happy' | 'closed' | 'wide';

export interface FanLook {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  top: string;
  top2: string;
  pattern: TopPattern;
  sleeves: 'short' | 'long' | 'none';
  bottom: string;
  legs: LegStyle;
  shoes: Shoes;
  boots: string;
  hat: Hat;
  hatColor: string;
  beard: boolean;
  moustache: boolean;
  freckles: boolean;
  earrings: boolean;
  glasses: Glasses;
  paint: FacePaint;
  glitter: boolean;
  acc: Accessory;
  accColor: string;
  prop: Prop;
  /** Width factor ~0.85..1.2. */
  build: number;
  /** Height factor ~0.88..1.1. */
  height: number;
}

export interface FanPose {
  bob: number;
  lean: number;
  head: number;
  shoulderL: number; elbowL: number;
  shoulderR: number; elbowR: number;
  mouth: FanMouth;
  eyes: FanEyes;
  /** -1..1 where the eyes look sideways. */
  look: number;
}

export const FAN_HEIGHT = 280;

export const SKINS = ['#f2c9a8', '#e0a986', '#c98e6a', '#a86f4c', '#7d4f35', '#f6d7bf', '#5e3a26', '#d9a27e', '#8d5a3b'];
const HAIR_NATURAL = ['#2b1d14', '#5a3a22', '#8b5a2b', '#d9a441', '#1a1a1a', '#b5452f', '#e8d6a8', '#7a7a7a', '#3b2a20', '#c8c8c8'];
const HAIR_DYED = ['#ff6fb5', '#4cc9f0', '#7bd389', '#9b5de5', '#ff8c42', '#2ec4b6'];
export const TOPS = ['#2e86ab', '#f6ae2d', '#e94f37', '#3bb273', '#7768ae', '#f2f2f2', '#1b998b', '#ff7aa2', '#264653', '#ffd166',
  '#8ecae6', '#c1121f', '#606c38', '#ffafcc', '#023047', '#fb8500', '#b5838d', '#e9edc9', '#3d405b', '#f4a261'];
const BOTTOMS = ['#3d5a80', '#2f3e46', '#6b705c', '#264653', '#7f5539', '#4a4e69', '#a3b18a', '#e5989b', '#1d3557', '#d4a373'];
const SHOE_COLS = ['#2a9d8f', '#e63946', '#1d3557', '#f4a261', '#3a5a40', '#222222', '#9b5de5', '#ffb703', '#f1faee', '#ef476f'];
const GLOW = ['#39ff14', '#ff3df2', '#00f0ff', '#fff200'];

const pick = <T,>(arr: readonly T[], v: number): T => arr[Math.floor(v * arr.length) % arr.length];
/** Weighted pick: weights listed in the same order as the items. */
function wpick<T>(items: readonly T[], weights: number[], v: number): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = v * total;
  for (let i = 0; i < items.length; i++) { x -= weights[i]; if (x < 0) return items[i]; }
  return items[items.length - 1];
}

/** A random festival-goer, assembled from parts. Deterministic in seed. */
export function randomFan(seed: number): FanLook {
  const r = (k: number) => hash01(seed, k, 4242);
  const top = pick(TOPS, r(12));
  let top2 = pick(TOPS, r(13));
  if (top2 === top) top2 = '#f8f1e0';
  const facial = r(30);
  return {
    skin: pick(SKINS, r(10)),
    hair: r(11) < 0.12 ? pick(HAIR_DYED, r(41)) : pick(HAIR_NATURAL, r(42)),
    hairStyle: wpick(HAIR_STYLES, [12, 10, 6, 7, 3, 6, 5, 2, 4, 6, 4, 3, 4], r(20)),
    top, top2,
    pattern: wpick(PATTERNS, [20, 10, 6, 7, 6, 4, 4, 5, 3, 5, 0], r(21)),
    sleeves: wpick(['short', 'long', 'none'] as const, [5, 2, 3], r(22)),
    bottom: pick(BOTTOMS, r(14)),
    legs: wpick(LEGS, [8, 6, 4, 2], r(23)),
    shoes: wpick(SHOES, [9, 6, 3, 2], r(24)),
    boots: pick(SHOE_COLS, r(16)),
    hat: wpick(HATS, [40, 8, 6, 6, 6, 3, 5, 3, 4, 4, 0], r(25)),
    hatColor: pick(TOPS, r(17)),
    beard: facial < 0.14,
    moustache: facial >= 0.14 && facial < 0.2,
    freckles: r(31) < 0.2,
    earrings: r(32) < 0.22,
    glasses: wpick(GLASSES, [14, 4, 2, 1], r(33)),
    paint: wpick(PAINTS, [16, 2, 2, 1], r(34)),
    glitter: r(35) < 0.14,
    acc: wpick(ACCESSORIES, [10, 3, 3, 2, 1, 2], r(36)),
    accColor: pick(TOPS, r(37)),
    prop: wpick(PROPS, [20, 3, 2, 1, 0, 0], r(38)),
    build: 0.86 + 0.32 * r(18),
    height: 0.88 + 0.22 * r(19),
  };
}

export interface Archetype {
  id: string;
  base: Partial<FanLook>;
  /** Fields re-rolled per duplicate. */
  vary: (r: (k: number) => number, look: FanLook) => void;
}

/** Story presets laid over a random base. */
export const ARCHETYPES: Archetype[] = [
  {
    // Bucket hat, striped tee, pint in hand.
    id: 'bucket',
    base: { hairStyle: 'short', hat: 'bucket', pattern: 'stripes', sleeves: 'short', legs: 'shorts', prop: 'pint', glasses: 'none' },
    vary: (r, l) => { l.hatColor = pick(['#f1e3c6', '#3d5a80', '#e9c46a', '#2a9d8f'], r(1)); l.build = 1.05 + 0.1 * r(2); },
  },
  {
    // Long hair, glitter cheeks, sunglasses, phone held up.
    id: 'glitter',
    base: { hairStyle: 'long', hat: 'none', pattern: 'tiedye', sleeves: 'none', legs: 'shorts', glitter: true, glasses: 'sun', prop: 'phone', beard: false, moustache: false },
    vary: (r, l) => { l.hairStyle = r(3) < 0.5 ? 'long' : 'bob'; l.build = 0.9 + 0.06 * r(2); l.height = 0.94 + 0.05 * r(4); },
  },
  {
    // Beard, beanie, rain jacket colours.
    id: 'beard',
    base: { hairStyle: 'short', hat: 'beanie', beard: true, moustache: false, pattern: 'plain', sleeves: 'long', legs: 'trousers', prop: 'none' },
    vary: (r, l) => {
      l.top = pick(['#f4d03f', '#e76f51', '#90be6d', '#4cc9f0'], r(1));
      l.hatColor = pick(['#e63946', '#264653', '#f4a261'], r(2));
      l.build = 1.08 + 0.08 * r(3);
      if (r(4) < 0.4) l.prop = 'flag';
    },
  },
  {
    // The Crab Team: claw headband and a red tee.
    id: 'claws',
    base: { hairStyle: 'curly', hat: 'claws', pattern: 'plain', sleeves: 'short', top: '#e63946', legs: 'shorts', prop: 'none', hatColor: '#e63946', glasses: 'none' },
    vary: (r, l) => { l.hairStyle = pick(['curly', 'bun', 'short', 'afro', 'pigtails'], r(1)); l.top = pick(['#e63946', '#d62828', '#f25c54'], r(2)); },
  },
  {
    // Steward: hi-vis tabard and cap.
    id: 'steward',
    base: {
      hairStyle: 'short', hat: 'cap', pattern: 'hivis', sleeves: 'long', top: '#d8f34a', top2: '#c0c0c0', hatColor: '#1d3557',
      bottom: '#1d1d2b', legs: 'trousers', shoes: 'boots', boots: '#151515', prop: 'none', acc: 'none', glasses: 'none', paint: 'none', glitter: false,
    },
    vary: (r, l) => { l.build = 1 + 0.12 * r(2); },
  },
];

/** A seeded person: an archetype preset over a random base, or fully random ('random'). */
export function makeFan(arch: Archetype | string, seed: number): FanLook {
  const look = randomFan(seed);
  if (arch === 'random') return look;
  const a = typeof arch === 'string' ? ARCHETYPES.find(x => x.id === arch)! : arch;
  Object.assign(look, a.base);
  if (look.top2 === look.top) look.top2 = '#f8f1e0';
  a.vary((k: number) => hash01(seed, k, 4242), look);
  return look;
}

// ---------------------------------------------------------------- poses

export const FAN_IDLE: FanPose = {
  bob: 0, lean: 0, head: 0, shoulderL: 10, elbowL: -12, shoulderR: 10, elbowR: -12,
  mouth: 'smile', eyes: 'open', look: 0,
};

export const FAN_MOVES = ['sway', 'bounce', 'clap', 'armsUp', 'jump', 'pump', 'look', 'phone', 'hips', 'hold', 'cheer', 'card', 'gaze', 'heart', 'stick', 'still', 'singalong', 'slow'] as const;
export type FanMove = (typeof FAN_MOVES)[number];

const frac = (x: number) => x - Math.floor(x);
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Dance pose for a fan. `beat` is the global beat count, `phase` (0..1) offsets
 * them so the crowd does not move in lockstep, `seed` varies arm angles.
 */
export function fanMove(move: FanMove, beat: number, phase = 0, seed = 0): FanPose {
  const b = beat + phase * 0.35;
  const s = Math.sin(Math.PI * b);
  const up = 0.5 - 0.5 * Math.cos(2 * Math.PI * b);
  const v = (k: number) => hash01(seed, k, 99) - 0.5;
  const p: FanPose = { ...FAN_IDLE, head: 4 * v(1) };
  switch (move) {
    case 'sway':
      p.lean = 6 * s; p.head = 6 * s; p.bob = 2 * up;
      p.shoulderL = 20 + 8 * s; p.elbowL = -40; p.shoulderR = 20 - 8 * s; p.elbowR = -40;
      break;
    case 'bounce':
      p.bob = 7 * up; p.head = 3 * s;
      p.shoulderL = 24 + 6 * up; p.elbowL = -70 - 20 * up; p.shoulderR = 24 + 6 * up; p.elbowR = -70 - 20 * up;
      break;
    case 'clap': {
      const k = frac(b / 2) * 2;
      const c = 1 - sstep(0, 0.4, Math.abs(k - 1));
      p.bob = 3 * up;
      p.shoulderL = 30 - 6 * c; p.elbowL = -80 - 50 * c; p.shoulderR = 30 - 6 * c; p.elbowR = -80 - 50 * c;
      p.mouth = c > 0.6 ? 'grin' : 'smile';
      break;
    }
    case 'armsUp':
      p.bob = 4 * up; p.lean = 4 * s; p.head = -6 + 4 * s;
      p.shoulderL = 160 + 12 * s + 10 * v(2); p.elbowL = 10; p.shoulderR = 160 - 12 * s + 10 * v(3); p.elbowR = 10;
      p.mouth = 'grin'; p.eyes = 'happy';
      break;
    case 'jump': {
      const k = frac(b);
      const h = k < 0.6 ? Math.sin(Math.PI * k / 0.6) : 0;
      p.bob = 26 * h - 3;
      p.shoulderL = 150 + 20 * h; p.elbowL = 15; p.shoulderR = 150 + 20 * h; p.elbowR = 15;
      p.mouth = h > 0.3 ? 'grin' : 'smile'; p.eyes = 'happy';
      break;
    }
    case 'pump': {
      const u = 1 - sstep(0, 0.5, frac(b));
      p.bob = 4 * u;
      p.shoulderL = 20; p.elbowL = -60;
      p.shoulderR = 130 + 40 * u; p.elbowR = 30 - 60 * (1 - u);
      p.mouth = u > 0.5 ? 'grin' : 'smile';
      break;
    }
    case 'cheer':
      p.bob = 5 * up; p.head = -5;
      p.shoulderL = 140 + 25 * up; p.elbowL = 20; p.shoulderR = 145 + 25 * (1 - up); p.elbowR = 20;
      p.mouth = 'shout'; p.eyes = 'happy';
      break;
    case 'look': {
      // Hand shading the eyes, head scanning left and right on the beat.
      const side = Math.floor(b) % 2 === 0 ? 1 : -1;
      const t = sstep(0, 0.35, frac(b));
      const look = side * (2 * t - 1);
      p.head = 10 * look; p.look = look; p.lean = 4 * look;
      p.shoulderR = 150; p.elbowR = 112;
      p.shoulderL = 18; p.elbowL = -50;
      p.mouth = 'oo'; p.eyes = 'wide';
      break;
    }
    case 'phone':
      p.bob = 2 * up;
      p.shoulderR = 150 + 3 * s; p.elbowR = 22;
      p.shoulderL = 14; p.elbowL = -30;
      break;
    case 'card':
      p.bob = 1.5 * up; p.head = -10; p.look = -0.6;
      p.shoulderL = 160; p.elbowL = 6;
      p.shoulderR = 16; p.elbowR = -30;
      p.mouth = 'oo'; p.eyes = 'wide';
      break;
    case 'hips':
      p.bob = 1.5 * up; p.head = 3 * s;
      p.shoulderL = 38; p.elbowL = -110; p.shoulderR = 38; p.elbowR = -110;
      p.mouth = 'flat';
      break;
    case 'hold':
      // Both hands up on a pole (Clawdia's bearers).
      p.bob = 3 * up; p.lean = 3 * s;
      p.shoulderL = 168; p.elbowL = -14; p.shoulderR = 168; p.elbowR = -14;
      p.head = -8;
      break;
    case 'heart':
      // Hand on heart, swaying gently.
      p.lean = 3 * s; p.head = 5 * s - 4; p.eyes = 'happy';
      p.shoulderR = 40; p.elbowR = -150; p.shoulderL = 12; p.elbowL = -20;
      break;
    case 'stick':
      // Waving a crab on a stick.
      p.bob = 3 * up; p.lean = 4 * s; p.head = 4 * s;
      p.shoulderR = 145 + 18 * s; p.elbowR = 10 - 10 * s;
      p.shoulderL = 25; p.elbowL = -60 - 20 * up;
      p.mouth = 'grin'; p.eyes = 'happy';
      break;
    case 'still':
      p.shoulderL = 8; p.elbowL = -8; p.shoulderR = 8; p.elbowR = -8; p.mouth = 'flat';
      break;
    case 'slow': {
      // Half-time sway for the bridge.
      const h = Math.sin(Math.PI * b / 2);
      p.lean = 5 * h; p.head = 6 * h; p.shoulderL = 18 + 6 * h; p.elbowL = -30; p.shoulderR = 18 - 6 * h; p.elbowR = -30;
      break;
    }
    case 'singalong':
      // Arms up, swaying together over two beats.
      p.lean = 8 * s; p.head = 8 * s - 4; p.bob = 2 * up;
      p.shoulderL = 150 + 16 * s; p.elbowL = 12; p.shoulderR = 150 - 16 * s; p.elbowR = 12;
      p.eyes = 'happy'; p.mouth = 'grin';
      break;
    case 'gaze':
      // Looking up at something overhead.
      p.head = -2; p.eyes = 'wide'; p.mouth = 'oo'; p.look = 0;
      p.shoulderL = 14; p.elbowL = -20; p.shoulderR = 14; p.elbowR = -20;
      break;
  }
  return p;
}

export function lerpFan(a: FanPose, b: FanPose, t: number): FanPose {
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    bob: l(a.bob, b.bob), lean: l(a.lean, b.lean), head: l(a.head, b.head),
    shoulderL: l(a.shoulderL, b.shoulderL), elbowL: l(a.elbowL, b.elbowL),
    shoulderR: l(a.shoulderR, b.shoulderR), elbowR: l(a.elbowR, b.elbowR),
    mouth: t < 0.5 ? a.mouth : b.mouth, eyes: t < 0.5 ? a.eyes : b.eyes, look: l(a.look, b.look),
  };
}

/** Paper wobble for the stop-motion frame. */
export function jitterFan(p: FanPose, frame: number, seed: number, amount = 1): FanPose {
  const j = (k: number, a: number) => (hash01(frame, seed, k) - 0.5) * 2 * a * amount;
  return {
    ...p,
    bob: p.bob + j(1, 0.8), lean: p.lean + j(2, 1.2), head: p.head + j(3, 2),
    shoulderL: p.shoulderL + j(4, 2.5), elbowL: p.elbowL + j(5, 3),
    shoulderR: p.shoulderR + j(6, 2.5), elbowR: p.elbowR + j(7, 3),
  };
}

const D2R = Math.PI / 180;

/** World position of a fan's hand (where props are held) for a figure drawn with drawFan(x, y, scale). */
export function fanHandPos(x: number, y: number, scale: number, look: FanLook, pose: FanPose, side: -1 | 1 = 1): [number, number] {
  const sx = scale * (look.height * 0.5 + 0.5), sy = scale * look.height;
  const sA = (side < 0 ? pose.shoulderL : pose.shoulderR) * D2R;
  const eA = (side < 0 ? pose.elbowL : pose.elbowR) * D2R;
  const ux = side * (33 * look.build - 7), uy = -205 - pose.bob;
  const hx = ux + side * (52 * Math.sin(sA) + 52 * Math.sin(sA + eA));
  const hy = uy + 52 * Math.cos(sA) + 52 * Math.cos(sA + eA);
  return [x + hx * sx, y + hy * sy];
}

// ---------------------------------------------------------------- drawing

export interface DrawFanOptions {
  light?: Lighting;
  facing?: 'front' | 'back';
  shadow?: boolean;
  /** Seed for small per-figure details (pattern offsets, glitter). */
  seed?: number;
  /** For props: phone screen colour. */
  screen?: string;
  /** 0..1: how dark it is, so glowing things glow. */
  night?: number;
}

type Lit = (hex: string) => string;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  const r = c((n >> 16) & 255), g = c((n >> 8) & 255), b = c(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.6, y - r * 1.4, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.6, y - r * 1.4, x + r * 1.6, y - r * 0.2, x, y + r);
  ctx.closePath();
}

/** Draws a fan with feet centred on (x, y). Respects and restores the caller's transform. */
export function drawFan(
  ctx: CanvasRenderingContext2D, x: number, y: number, scale: number,
  look: FanLook, pose: FanPose, opts: DrawFanOptions = {},
): void {
  const lit = makeLight(opts.light, ctx);
  const back = opts.facing === 'back';
  const seed = opts.seed ?? 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * (look.height * 0.5 + 0.5), scale * look.height);
  const m = ctx.getTransform();
  const px = Math.hypot(m.a, m.b);
  const sh = () => (opts.shadow === false ? noShadow(ctx) : setPaperShadow(ctx, px * 0.8, opts.light));
  const edge = 'rgba(60,30,20,0.25)';
  const stroke = () => { noShadow(ctx); ctx.strokeStyle = edge; ctx.lineWidth = 1.2; ctx.stroke(); };
  const bw = look.build;
  const lift = -pose.bob;

  drawLegs(ctx, look, lit, sh, stroke, bw, lift);

  // Upper body, lifted by bob and tipped by lean.
  ctx.save();
  ctx.translate(0, -120 + lift);
  ctx.rotate(pose.lean * D2R * 0.5);
  ctx.translate(0, 120);

  // Hips: shorts, trousers top, or a flared skirt.
  sh();
  ctx.fillStyle = lit(look.bottom);
  if (look.legs === 'skirt') {
    ctx.beginPath(); ctx.moveTo(-30 * bw, -134); ctx.lineTo(30 * bw, -134); ctx.lineTo(42 * bw, -74); ctx.quadraticCurveTo(0, -68, -42 * bw, -74); ctx.closePath(); ctx.fill(); stroke();
  } else {
    rr(ctx, -31 * bw, -134, 62 * bw, look.legs === 'shorts' ? 46 : 22, 8); ctx.fill(); stroke();
  }

  const shY = -212, shX = 33 * bw;
  const headY = -250;
  // Hair that hangs behind the body.
  if (!back) drawHairBehind(ctx, look, lit, sh, headY, pose.head);
  // Backpack seen from behind sits under the head but over the torso; from the front only straps show.

  // Torso.
  sh();
  const torso = new Path2D();
  torso.moveTo(-shX + 6, shY);
  torso.quadraticCurveTo(-shX - 2, shY + 2, -shX, shY + 14);
  torso.lineTo(-30 * bw, -128);
  torso.lineTo(30 * bw, -128);
  torso.lineTo(shX, shY + 14);
  torso.quadraticCurveTo(shX + 2, shY + 2, shX - 6, shY);
  torso.closePath();
  ctx.fillStyle = lit(look.top);
  ctx.fill(torso);
  noShadow(ctx);
  ctx.save();
  ctx.clip(torso);
  drawPattern(ctx, look, lit, seed, shX, back);
  if (look.legs === 'dungarees') {
    // Bib and straps.
    ctx.fillStyle = lit(look.bottom);
    if (!back) ctx.fillRect(-18 * bw, -178, 36 * bw, 52);
    ctx.fillRect(-16 * bw, shY - 4, 7, 40); ctx.fillRect(9 * bw, shY - 4, 7, 40);
    ctx.fillStyle = lit('#d9b44a');
    if (!back) { ctx.beginPath(); ctx.arc(-12 * bw, -174, 2.5, 0, Math.PI * 2); ctx.arc(12 * bw, -174, 2.5, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
  ctx.strokeStyle = edge; ctx.lineWidth = 1.2; ctx.stroke(torso);
  if (!back && look.sleeves !== 'none' && look.pattern !== 'hivis') {
    ctx.beginPath(); ctx.arc(0, shY - 2, 11, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 2; ctx.stroke();
  }
  drawAccessory(ctx, look, lit, sh, stroke, back, bw, shX, shY);

  // Head (drawn before the arms so raised arms pass in front).
  ctx.save();
  ctx.translate(0, shY + 2);
  ctx.rotate(pose.head * D2R);
  ctx.translate(0, -(shY + 2));
  drawHead(ctx, look, pose, lit, back, headY, sh, stroke, seed, opts.night ?? 0);
  ctx.restore();

  // Arms.
  for (const side of [-1, 1] as const) {
    const sA = (side < 0 ? pose.shoulderL : pose.shoulderR) * D2R;
    const eA = (side < 0 ? pose.elbowL : pose.elbowR) * D2R;
    drawArm(ctx, look, lit, side, side * (shX - 7), shY + 7, sA, eA, sh, stroke, side > 0 ? look.prop : 'none', opts);
  }
  ctx.restore();
  ctx.restore();
}

function drawLegs(ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, sh: () => void, stroke: () => void, bw: number, lift: number) {
  const bare = look.legs === 'shorts' || look.legs === 'skirt';
  for (const sx of [-1, 1]) {
    const lx = sx * 13 * bw;
    sh();
    if (bare) {
      ctx.fillStyle = lit(look.skin);
      // (The bob is a translation, not geometry: drawn with WebGL, a leg is the same piece every frame.)
      ctx.save(); ctx.translate(0, lift * 0.3); rr(ctx, lx - 9, -96, 18, 80, 6); ctx.fill(); ctx.restore();
    } else {
      ctx.fillStyle = lit(look.bottom);
      ctx.save(); ctx.translate(0, lift * 0.5); rr(ctx, lx - 10.5, -128, 21, 112, 6); ctx.fill(); stroke(); ctx.restore();
    }
    sh();
    ctx.fillStyle = lit(look.boots);
    switch (look.shoes) {
      case 'wellies':
        rr(ctx, lx - 11, -44, 22, 44, 5); ctx.fill();
        ctx.beginPath(); ctx.ellipse(lx + sx * 3, -4, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
        stroke();
        break;
      case 'boots':
        rr(ctx, lx - 11, -28, 22, 28, 5); ctx.fill();
        ctx.beginPath(); ctx.ellipse(lx + sx * 3, -4, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
        stroke();
        noShadow(ctx); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(lx - 11, -6, 22, 3);
        break;
      case 'trainers':
        ctx.beginPath(); ctx.ellipse(lx + sx * 3, -7, 15, 8, 0, Math.PI, 2 * Math.PI); ctx.fill();
        ctx.fillRect(lx - 12 + sx * 3, -8, 24, 5);
        stroke();
        noShadow(ctx); ctx.fillStyle = lit('#f8f8f2'); ctx.fillRect(lx - 13 + sx * 3, -4, 26, 4);
        break;
      case 'sandals':
        ctx.fillStyle = lit(look.skin);
        ctx.beginPath(); ctx.ellipse(lx + sx * 3, -5, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
        noShadow(ctx); ctx.fillStyle = lit(look.boots);
        ctx.fillRect(lx - 12 + sx * 3, -2, 24, 3); ctx.fillRect(lx - 6 + sx * 3, -9, 4, 7); ctx.fillRect(lx + 3 + sx * 3, -9, 4, 7);
        break;
    }
  }
}

function drawHairBehind(ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, sh: () => void, hy: number, head: number) {
  ctx.save();
  ctx.translate(0, hy + 6);
  ctx.rotate(head * D2R * 0.6);
  ctx.translate(0, -(hy + 6));
  sh();
  ctx.fillStyle = lit(look.hair);
  if (look.hairStyle === 'long') { rr(ctx, -27, hy - 18, 54, 78, 18); ctx.fill(); }
  if (look.hairStyle === 'braids') {
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(s * 21, hy + 10 + i * 10, 5.5, 6.5, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
}

function drawPattern(ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, seed: number, shX: number, back: boolean) {
  const c2 = lit(look.top2);
  switch (look.pattern) {
    case 'stripes':
      ctx.fillStyle = c2;
      for (let y = -206; y < -128; y += 16) ctx.fillRect(-shX - 4, y, shX * 2 + 8, 7);
      break;
    case 'dots':
      ctx.fillStyle = c2;
      for (let y = -204; y < -128; y += 14) for (let x = -shX; x < shX; x += 14) {
        ctx.beginPath(); ctx.arc(x + ((y / 14) % 2) * 7, y, 3, 0, Math.PI * 2); ctx.fill();
      }
      break;
    case 'tiedye': {
      const cols = [look.top2, '#ff7aa2', '#ffd166', '#4cc9f0'];
      for (let i = 5; i >= 0; i--) {
        ctx.beginPath(); ctx.arc(6 * (hash01(seed, i) - 0.5), -172, 10 + i * 11, 0, Math.PI * 2);
        ctx.fillStyle = lit(cols[i % cols.length]); ctx.globalAlpha = 0.55; ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'check':
      ctx.fillStyle = c2; ctx.globalAlpha = 0.45;
      for (let y = -212; y < -128; y += 16) ctx.fillRect(-shX - 4, y, shX * 2 + 8, 8);
      for (let x = -shX - 4; x < shX + 4; x += 16) ctx.fillRect(x, -214, 8, 90);
      ctx.globalAlpha = 1;
      break;
    case 'zigzag':
      ctx.strokeStyle = c2; ctx.lineWidth = 5; ctx.lineJoin = 'round';
      for (const y0 of [-188, -160]) {
        ctx.beginPath();
        for (let x = -shX - 4, i = 0; x < shX + 8; x += 9, i++) ctx.lineTo(x, y0 + (i % 2 ? 7 : -7));
        ctx.stroke();
      }
      break;
    case 'star':
      if (!back) { ctx.fillStyle = c2; star(ctx, 0, -172, 17); ctx.fill(); }
      break;
    case 'floral':
      for (let i = 0; i < 9; i++) {
        const fx = -shX + 2 * shX * hash01(seed, i, 61), fy = -206 + 74 * hash01(seed, i, 62);
        ctx.fillStyle = i % 2 ? c2 : lit('#fff6e0');
        for (let k = 0; k < 5; k++) { const a = k * Math.PI * 0.4; ctx.beginPath(); ctx.arc(fx + Math.cos(a) * 4, fy + Math.sin(a) * 4, 3, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = lit('#f4c430'); ctx.beginPath(); ctx.arc(fx, fy, 2, 0, Math.PI * 2); ctx.fill();
      }
      break;
    case 'sequin':
      for (let y = -208; y < -128; y += 6) for (let x = -shX; x < shX; x += 6) {
        const v = hash01(seed, x * 7 + y, 63);
        ctx.fillStyle = v > 0.7 ? 'rgba(255,255,255,0.65)' : v > 0.4 ? c2 : 'rgba(0,0,0,0.12)';
        ctx.beginPath(); ctx.arc(x + (y % 12 ? 3 : 0), y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      break;
    case 'band':
      // A band-tee graphic: a circle with a lightning bolt (no words).
      if (!back) {
        ctx.fillStyle = c2; ctx.beginPath(); ctx.arc(0, -172, 17, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = lit(look.top);
        ctx.beginPath(); ctx.moveTo(3, -186); ctx.lineTo(-7, -170); ctx.lineTo(0, -170); ctx.lineTo(-3, -158); ctx.lineTo(8, -175); ctx.lineTo(1, -175); ctx.closePath(); ctx.fill();
      }
      break;
    case 'hivis':
      ctx.fillStyle = c2;
      ctx.fillRect(-shX - 4, -176, shX * 2 + 8, 7);
      ctx.fillRect(-shX - 4, -152, shX * 2 + 8, 7);
      break;
  }
}

function drawAccessory(ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, sh: () => void, stroke: () => void, back: boolean, bw: number, shX: number, shY: number) {
  const c = lit(look.accColor);
  switch (look.acc) {
    case 'bumbag':
      sh(); ctx.fillStyle = c;
      ctx.fillRect(-30 * bw, -140, 60 * bw, 4);
      if (!back) { rr(ctx, -16, -150, 32, 18, 7); ctx.fill(); stroke(); noShadow(ctx); ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(-12, -146, 24, 2); }
      break;
    case 'backpack':
      if (back) {
        sh(); ctx.fillStyle = c;
        rr(ctx, -24 * bw, shY + 10, 48 * bw, 64, 12); ctx.fill(); stroke();
        noShadow(ctx); ctx.fillStyle = 'rgba(0,0,0,0.15)'; rr(ctx, -16 * bw, shY + 40, 32 * bw, 22, 6); ctx.fill();
      } else {
        noShadow(ctx); ctx.fillStyle = c;
        ctx.fillRect(-shX + 10, shY, 7, 48); ctx.fillRect(shX - 17, shY, 7, 48);
      }
      break;
    case 'lei':
      if (!back) {
        noShadow(ctx);
        const cols = ['#ff7aa2', '#ffd166', '#ff8c42', '#c77dff'];
        for (let i = 0; i <= 10; i++) {
          const a = Math.PI * (0.08 + 0.84 * i / 10);
          ctx.fillStyle = lit(cols[i % 4]);
          ctx.beginPath(); ctx.arc(Math.cos(a) * 18, shY + 4 + Math.sin(a) * 22, 4.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      break;
    case 'scarf':
      sh(); ctx.fillStyle = c;
      rr(ctx, -16, shY - 6, 32, 12, 6); ctx.fill();
      if (!back) { rr(ctx, 4, shY + 2, 10, 40, 4); ctx.fill(); }
      stroke();
      break;
  }
}

function drawHead(
  ctx: CanvasRenderingContext2D, look: FanLook, pose: FanPose, lit: Lit,
  back: boolean, hy: number, sh: () => void, stroke: () => void, seed: number, night: number,
) {
  const hs = look.hairStyle;
  const hair = lit(look.hair);
  // Neck.
  sh(); ctx.fillStyle = lit(shade(look.skin, -0.12));
  rr(ctx, -7, hy + 14, 14, 22, 4); ctx.fill();
  // Volume behind the head.
  sh(); ctx.fillStyle = hair;
  if (hs === 'afro') { ctx.beginPath(); ctx.arc(0, hy - 6, 35, 0, Math.PI * 2); ctx.fill(); }
  if (hs === 'bun') { ctx.beginPath(); ctx.arc(0, hy - 30, 13, 0, Math.PI * 2); ctx.fill(); }
  if (hs === 'curly') {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.95 + i * 0.14);
      ctx.beginPath(); ctx.arc(Math.cos(a) * 25, hy - 4 + Math.sin(a) * 25, 11, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (hs === 'pigtails') for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 31, hy + 4, 9, 14, s * 0.4, 0, Math.PI * 2); ctx.fill(); }
  if (hs === 'ponytail' && !back) { ctx.beginPath(); ctx.ellipse(18, hy + 18, 7, 18, -0.3, 0, Math.PI * 2); ctx.fill(); }
  if (hs === 'bob' || (back && hs === 'long')) { rr(ctx, -28, hy - 26, 56, back && hs === 'long' ? 76 : 50, 20); ctx.fill(); }
  if (back && hs === 'braids') for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(s * 12, hy + 14 + i * 10, 5.5, 6.5, 0, 0, Math.PI * 2); ctx.fill(); }

  // Face / back of head.
  sh();
  const bareBack = hs === 'shaved' || hs === 'bald' || hs === 'mohawk';
  ctx.fillStyle = back && !bareBack ? hair : lit(look.skin);
  ctx.beginPath(); ctx.ellipse(0, hy, 23, 26, 0, 0, Math.PI * 2); ctx.fill(); stroke();
  if (back) {
    ctx.fillStyle = lit(shade(look.skin, -0.05));
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 23, hy + 2, 4, 7, 0, 0, Math.PI * 2); ctx.fill(); }
    noShadow(ctx); ctx.fillStyle = hair;
    if (hs === 'mohawk') ctx.fillRect(-5, hy - 40, 10, 44);
    if (hs === 'ponytail') { ctx.beginPath(); ctx.ellipse(0, hy + 22, 7, 20, 0, 0, Math.PI * 2); ctx.fill(); }
    if (hs === 'shaved') { ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.ellipse(0, hy - 4, 23, 22, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
  } else {
    ctx.fillStyle = lit(look.skin);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 23, hy + 2, 4.5, 7, 0, 0, Math.PI * 2); ctx.fill(); }
    if (look.earrings) {
      ctx.strokeStyle = lit('#e0b84a'); ctx.lineWidth = 1.6;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 24, hy + 11, 3, 0, Math.PI * 2); ctx.stroke(); }
    }
    drawFrontHair(ctx, look, hair, hy);
    drawFace(ctx, look, pose, lit, hy, seed);
  }
  drawHat(ctx, look, lit, back, hy, sh, stroke, pose, night);
}

function drawFrontHair(ctx: CanvasRenderingContext2D, look: FanLook, hair: string, hy: number) {
  const hs = look.hairStyle;
  noShadow(ctx);
  ctx.fillStyle = hair;
  switch (hs) {
    case 'bald': return;
    case 'shaved':
      ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.ellipse(0, hy - 12, 23, 15, 0, Math.PI, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
      return;
    case 'mohawk':
      ctx.beginPath(); ctx.moveTo(-6, hy - 22); ctx.lineTo(-4, hy - 44); ctx.lineTo(0, hy - 50); ctx.lineTo(4, hy - 44); ctx.lineTo(6, hy - 22); ctx.closePath(); ctx.fill();
      return;
    case 'spiky':
      ctx.beginPath(); ctx.moveTo(-24, hy - 10);
      for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; const rad = i % 2 ? 36 : 24; ctx.lineTo(Math.cos(a) * rad * (i % 2 ? 0.8 : 1), hy - 10 + Math.sin(a) * rad * 0.9); }
      ctx.closePath(); ctx.fill();
      return;
    case 'afro':
      ctx.beginPath(); ctx.ellipse(0, hy - 16, 26, 14, 0, Math.PI, 2 * Math.PI); ctx.fill();
      return;
  }
  ctx.beginPath(); ctx.ellipse(0, hy - 14, 24, 14, 0, Math.PI, 2 * Math.PI); ctx.fill();
  if (hs === 'long' || hs === 'bob') {
    ctx.beginPath(); ctx.ellipse(-12, hy - 12, 14, 9, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-26, hy - 14, 7, 34); ctx.fillRect(19, hy - 14, 7, 34);
  }
  if (hs === 'braids') { ctx.fillRect(-25, hy - 14, 6, 20); ctx.fillRect(19, hy - 14, 6, 20); }
}

function drawFace(ctx: CanvasRenderingContext2D, look: FanLook, pose: FanPose, lit: Lit, hy: number, seed: number) {
  const ink = lit('#2a1a14');
  const ex = 9, ey = hy - 1, lx = pose.look * 2.2;
  // Cheeks.
  ctx.fillStyle = 'rgba(240,110,110,0.28)';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 13, hy + 8, 5, 3.4, 0, 0, Math.PI * 2); ctx.fill(); }
  if (look.freckles) {
    ctx.fillStyle = 'rgba(120,60,30,0.45)';
    for (let i = 0; i < 8; i++) { const s = i < 4 ? -1 : 1; ctx.beginPath(); ctx.arc(s * (7 + 8 * hash01(seed, i, 71)), hy + 4 + 5 * hash01(seed, i, 72), 0.9, 0, Math.PI * 2); ctx.fill(); }
  }
  if (look.glitter) {
    const cols = ['#ff7aa2', '#4cc9f0', '#ffd166', '#c77dff'];
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = cols[i % 4];
      const s = i < 5 ? -1 : 1;
      ctx.beginPath(); ctx.arc(s * (11 + 6 * hash01(seed, i, 1)), hy + 2 + 8 * hash01(seed, i, 2), 1.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  switch (look.paint) {
    case 'stripes':
      ctx.fillStyle = lit('#4cc9f0');
      for (let i = 0; i < 2; i++) { ctx.save(); ctx.translate(-14, hy + 4 + i * 5); ctx.rotate(-0.4); ctx.fillRect(-6, -1.2, 12, 2.4); ctx.restore(); }
      break;
    case 'stars': ctx.fillStyle = lit('#ffd166'); star(ctx, 14, hy + 6, 4.5); ctx.fill(); break;
    case 'heart': ctx.fillStyle = lit('#ff4d6d'); heart(ctx, -14, hy + 6, 3.5); ctx.fill(); break;
  }
  // Eyes.
  ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const x = s * ex;
    if (pose.eyes === 'happy') { ctx.beginPath(); ctx.arc(x, ey + 2, 4, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    else if (pose.eyes === 'closed') { ctx.beginPath(); ctx.moveTo(x - 4, ey + 1); ctx.lineTo(x + 4, ey + 1); ctx.stroke(); }
    else if (pose.eyes === 'wide') {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(x, ey, 4.6, 5.2, 0, 0, Math.PI * 2); ctx.fill();
      // (Where the eyes look is a translation, so a pupil is the same piece wherever it looks.)
      ctx.fillStyle = ink; ctx.save(); ctx.translate(lx, 0); ctx.beginPath(); ctx.arc(x, ey - 1, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else { ctx.save(); ctx.translate(lx * 0.6, 0); ctx.beginPath(); ctx.ellipse(x, ey, 2.4, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  }
  // Brows.
  ctx.lineWidth = 1.8;
  const browUp = pose.eyes === 'wide' || pose.mouth === 'shout' ? 3 : 0;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 5, ey - 8 - browUp); ctx.lineTo(s * 13, ey - 9 - browUp * 1.3); ctx.stroke(); }
  // Glasses (wide eyes peek over sunglasses, so skip those then).
  if (look.glasses === 'sun' && pose.eyes !== 'wide') {
    ctx.fillStyle = lit('#1d1d2b');
    for (const s of [-1, 1]) { rr(ctx, s * ex - 7, ey - 5, 14, 10, 4); ctx.fill(); }
    ctx.fillRect(-3, ey - 3, 6, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-ex - 4, ey - 3, 4, 2); ctx.fillRect(ex - 4, ey - 3, 4, 2);
  } else if (look.glasses === 'heart' && pose.eyes !== 'wide') {
    ctx.fillStyle = lit('#ff4d8d');
    for (const s of [-1, 1]) { heart(ctx, s * ex, ey, 5.5); ctx.fill(); }
    ctx.fillRect(-3, ey - 2, 6, 2);
  } else if (look.glasses === 'round') {
    ctx.strokeStyle = lit('#3a2a1a'); ctx.lineWidth = 1.5;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * ex, ey, 6, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-3, ey - 1); ctx.lineTo(3, ey - 1); ctx.stroke();
  }
  // Nose.
  ctx.strokeStyle = 'rgba(80,40,20,0.45)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(1, hy + 5, 2.5, -0.2 * Math.PI, 0.6 * Math.PI); ctx.stroke();
  // Beard (the mouth is drawn on top of it).
  if (look.beard) {
    ctx.fillStyle = lit(look.hair);
    ctx.beginPath(); ctx.moveTo(-22, hy + 2); ctx.quadraticCurveTo(-20, hy + 34, 0, hy + 36); ctx.quadraticCurveTo(20, hy + 34, 22, hy + 2);
    ctx.quadraticCurveTo(10, hy + 12, 0, hy + 11); ctx.quadraticCurveTo(-10, hy + 12, -22, hy + 2); ctx.fill();
  }
  drawMouth(ctx, pose.mouth, lit, ink, hy + 15);
  if (look.moustache) {
    ctx.fillStyle = lit(look.hair);
    ctx.beginPath(); ctx.moveTo(0, hy + 9); ctx.quadraticCurveTo(-8, hy + 7, -11, hy + 13); ctx.quadraticCurveTo(-5, hy + 12, 0, hy + 12);
    ctx.quadraticCurveTo(5, hy + 12, 11, hy + 13); ctx.quadraticCurveTo(8, hy + 7, 0, hy + 9); ctx.fill();
  }
}

/**
 * Mouths. Open mouths are a lip-shaped hole: the dark inside is filled first, teeth and tongue are
 * clipped to it (so they sit behind the lips), then the lip line is drawn over the edge.
 */
function drawMouth(ctx: CanvasRenderingContext2D, mouth: FanMouth, lit: Lit, ink: string, my: number) {
  ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const inside = lit('#5a1a1a');
  const open = (shape: Path2D, teeth: [number, number, number, number] | null, tongue: [number, number, number, number] | null) => {
    ctx.fillStyle = inside;
    ctx.fill(shape);
    ctx.save();
    ctx.clip(shape);
    if (tongue) { ctx.fillStyle = lit('#e05a6a'); ctx.beginPath(); ctx.ellipse(tongue[0], tongue[1], tongue[2], tongue[3], 0, 0, Math.PI * 2); ctx.fill(); }
    if (teeth) { ctx.fillStyle = '#fbf7ef'; ctx.fillRect(teeth[0], teeth[1], teeth[2], teeth[3]); }
    ctx.restore();
    ctx.lineWidth = 1.6;
    ctx.stroke(shape);
  };
  switch (mouth) {
    case 'smile': ctx.beginPath(); ctx.arc(0, my - 4, 6, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); break;
    case 'flat': ctx.beginPath(); ctx.moveTo(-5, my); ctx.lineTo(5, my); ctx.stroke(); break;
    case 'oo': {
      const p = new Path2D(); p.ellipse(0, my, 3, 4, 0, 0, Math.PI * 2);
      open(p, null, null);
      break;
    }
    case 'grin': {
      const p = new Path2D(); p.moveTo(-8, my - 2); p.quadraticCurveTo(0, my + 10, 8, my - 2); p.quadraticCurveTo(0, my - 1, -8, my - 2); p.closePath();
      open(p, [-8, my - 3, 16, 3.4], [0, my + 5, 4, 2.5]);
      break;
    }
    case 'shout': {
      const p = new Path2D(); p.ellipse(0, my + 2, 7, 9, 0, 0, Math.PI * 2);
      open(p, [-8, my - 8, 16, 3.6], [0, my + 7, 4.5, 3]);
      break;
    }
  }
}

function drawHat(
  ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, back: boolean, hy: number,
  sh: () => void, stroke: () => void, pose: FanPose, night: number,
) {
  const c = lit(look.hatColor);
  switch (look.hat) {
    case 'bucket':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(-19, hy - 14); ctx.lineTo(-15, hy - 34); ctx.quadraticCurveTo(0, hy - 40, 15, hy - 34); ctx.lineTo(19, hy - 14); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, hy - 13, 33, 8, 0, 0, Math.PI * 2); ctx.fill(); stroke();
      noShadow(ctx); ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(-18, hy - 22, 36, 4);
      break;
    case 'cap':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(0, hy - 14, 24, 17, 0, Math.PI, 2 * Math.PI); ctx.fill();
      if (!back) { ctx.beginPath(); ctx.ellipse(0, hy - 13, 26, 6, 0, 0, Math.PI); ctx.fill(); }
      else { ctx.fillRect(-24, hy - 15, 48, 4); }
      stroke();
      break;
    case 'beanie':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(0, hy - 13, 24, 20, 0, Math.PI, 2 * Math.PI); ctx.fill();
      rr(ctx, -25, hy - 16, 50, 9, 4); ctx.fill(); stroke();
      ctx.beginPath(); ctx.arc(0, hy - 35, 6, 0, Math.PI * 2); ctx.fillStyle = lit('#f8f1e0'); ctx.fill();
      break;
    case 'sunhat':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(0, hy - 14, 46, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, hy - 18, 21, 16, 0, Math.PI, 2 * Math.PI); ctx.fill(); stroke();
      noShadow(ctx); ctx.fillStyle = lit(look.accColor); ctx.fillRect(-21, hy - 22, 42, 5);
      break;
    case 'cowboy':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(-44, hy - 22); ctx.quadraticCurveTo(-30, hy - 8, 0, hy - 10); ctx.quadraticCurveTo(30, hy - 8, 44, hy - 22); ctx.quadraticCurveTo(30, hy - 14, 0, hy - 16); ctx.quadraticCurveTo(-30, hy - 14, -44, hy - 22); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-18, hy - 14); ctx.lineTo(-16, hy - 38); ctx.quadraticCurveTo(-8, hy - 44, 0, hy - 36); ctx.quadraticCurveTo(8, hy - 44, 16, hy - 38); ctx.lineTo(18, hy - 14); ctx.closePath(); ctx.fill(); stroke();
      noShadow(ctx); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-17, hy - 21, 34, 4);
      break;
    case 'bandana':
      sh(); ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(0, hy - 13, 25, 17, 0, Math.PI, 2 * Math.PI); ctx.fill();
      ctx.beginPath(); ctx.moveTo(back ? -4 : 20, hy - 12); ctx.lineTo(back ? -12 : 34, hy + 4); ctx.lineTo(back ? 6 : 30, hy - 14); ctx.closePath(); ctx.fill(); stroke();
      noShadow(ctx); ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-16 + i * 8, hy - 20 + (i % 2) * 4, 1.6, 0, Math.PI * 2); ctx.fill(); }
      break;
    case 'visor':
      noShadow(ctx); ctx.fillStyle = c;
      ctx.fillRect(-24, hy - 17, 48, 5);
      if (!back) { sh(); ctx.beginPath(); ctx.ellipse(0, hy - 13, 27, 7, 0, 0, Math.PI); ctx.fill(); stroke(); }
      break;
    case 'glowband': {
      // A glow-stick headband: it glows at night.
      const g = pick(GLOW, hash01(look.hatColor.length, look.hair.length, 5));
      ctx.save();
      noShadow(ctx);
      if (night > 0.2) { ctx.shadowColor = g; ctx.shadowBlur = 12 * night; }
      ctx.strokeStyle = night > 0.2 ? emissive(ctx, g) : lit(g); ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.ellipse(0, hy - 6, 25, 25, 0, Math.PI * 1.03, Math.PI * 1.97); ctx.stroke();
      ctx.restore();
      break;
    }
    case 'flowerband': {
      noShadow(ctx);
      const cols = ['#ffd166', '#ff7aa2', '#f8f1e0', '#c77dff'];
      for (let i = 0; i < 5; i++) {
        const a = Math.PI * (1.12 + i * 0.19);
        const fx = Math.cos(a) * 25, fy = hy - 6 + Math.sin(a) * 25;
        ctx.fillStyle = lit(cols[i % 4]);
        for (let k = 0; k < 5; k++) { const b = k * Math.PI * 0.4; ctx.beginPath(); ctx.arc(fx + Math.cos(b) * 3.4, fy + Math.sin(b) * 3.4, 2.6, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = lit('#e07a1f'); ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'claws': {
      // Headband with two bobbing crab claws on springs.
      noShadow(ctx);
      ctx.strokeStyle = lit('#222'); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, hy - 6, 24, 24, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      for (const s of [-1, 1]) {
        // In half-unit steps, so the springs are a few shapes the WebGL atlas can keep.
        const wob = Math.round(12 * Math.sin(pose.bob * 0.4 + s)) / 2;
        const tx = s * 22 + wob * 0.4, ty = hy - 52 - Math.abs(wob) * 0.3;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(s * 14, hy - 24);
        for (let i = 1; i <= 6; i++) { const k = i / 6; ctx.lineTo(s * 14 + (tx - s * 14) * k + (i % 2 ? 3 : -3), hy - 24 + (ty - hy + 24) * k); }
        ctx.stroke();
        sh(); ctx.fillStyle = lit(look.hatColor);
        ctx.save(); ctx.translate(tx, ty); ctx.rotate(s * 0.35);
        ctx.beginPath(); ctx.ellipse(0, 0, 9, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-8, -6); ctx.quadraticCurveTo(-12, -22, -2, -24); ctx.quadraticCurveTo(-4, -12, 0, -6); ctx.fill();
        ctx.beginPath(); ctx.moveTo(8, -6); ctx.quadraticCurveTo(12, -20, 3, -21); ctx.quadraticCurveTo(4, -11, 0, -6); ctx.fill();
        ctx.restore();
      }
      break;
    }
  }
}

function drawArm(
  ctx: CanvasRenderingContext2D, look: FanLook, lit: Lit, side: -1 | 1,
  x: number, y: number, sA: number, eA: number, sh: () => void, stroke: () => void, prop: Prop,
  opts: DrawFanOptions,
) {
  const UA = 52, FA = 48;
  ctx.save();
  ctx.translate(x, y);
  // Rotate so +y points along the upper arm.
  ctx.rotate(-side * sA);
  sh();
  const sleeveC = look.pattern === 'hivis' ? '#2b2b3a' : look.top;
  ctx.fillStyle = lit(look.skin);
  rr(ctx, -7.5, -4, 15, UA + 8, 7); ctx.fill(); stroke();
  if (look.sleeves !== 'none') {
    ctx.fillStyle = lit(sleeveC);
    rr(ctx, -9, -7, 18, look.sleeves === 'long' ? UA + 10 : UA * 0.5, 7); ctx.fill(); stroke();
  }
  ctx.translate(0, UA);
  ctx.rotate(-side * eA);
  sh();
  ctx.fillStyle = lit(look.sleeves === 'long' ? sleeveC : look.skin);
  rr(ctx, -6.5, -4, 13, FA + 4, 6); ctx.fill(); stroke();
  if (look.acc === 'wristbands') {
    noShadow(ctx);
    const cols = [look.accColor, '#ffd166', '#f8f1e0'];
    cols.forEach((c, i) => { ctx.fillStyle = lit(c); ctx.fillRect(-7, FA - 12 + i * 4, 14, 3); });
  }
  // Hand.
  sh();
  ctx.fillStyle = lit(look.skin);
  ctx.beginPath(); ctx.arc(0, FA + 4, 8.5, 0, Math.PI * 2); ctx.fill(); stroke();
  noShadow(ctx);
  drawSplitPin(ctx, 0, 0, 2.6, lit);
  if (prop !== 'none') {
    ctx.translate(0, FA + 4);
    // Undo the arm rotation so props stay roughly upright.
    ctx.rotate(side * (sA + eA));
    drawProp(ctx, prop, lit, sh, stroke, opts);
  }
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  drawSplitPin(ctx, 0, 0, 2.8, lit);
  ctx.restore();
}

function drawProp(ctx: CanvasRenderingContext2D, prop: Prop, lit: Lit, sh: () => void, stroke: () => void, opts: DrawFanOptions) {
  switch (prop) {
    case 'pint':
      sh();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.moveTo(-9, -22); ctx.lineTo(9, -22); ctx.lineTo(7, 6); ctx.lineTo(-7, 6); ctx.closePath(); ctx.fill();
      noShadow(ctx);
      ctx.fillStyle = lit('#e9a23b');
      ctx.beginPath(); ctx.moveTo(-8.4, -16); ctx.lineTo(8.4, -16); ctx.lineTo(7, 5); ctx.lineTo(-7, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = lit('#fff8e7'); ctx.fillRect(-8.6, -21, 17.2, 6);
      break;
    case 'phone':
      sh();
      ctx.fillStyle = lit('#1d1d2b');
      rr(ctx, -9, -30, 18, 32, 3); ctx.fill();
      noShadow(ctx);
      ctx.fillStyle = emissive(ctx, opts.screen ?? '#9ad1ff');
      rr(ctx, -7, -28, 14, 26, 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(-5, -26, 4, 22);
      break;
    case 'flag':
      ctx.strokeStyle = lit('#8a6a45'); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, -120); ctx.stroke();
      sh();
      ctx.fillStyle = lit('#f6ae2d');
      ctx.beginPath(); ctx.moveTo(0, -120); ctx.quadraticCurveTo(30, -126, 60, -116); ctx.lineTo(60, -80); ctx.quadraticCurveTo(30, -90, 0, -84); ctx.closePath(); ctx.fill(); stroke();
      noShadow(ctx);
      ctx.fillStyle = lit('#e63946');
      ctx.beginPath(); ctx.ellipse(30, -101, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
      break;
    case 'card':
      drawColourCard(ctx, lit, sh, 1);
      break;
    case 'crab':
      ctx.fillStyle = lit('#a27b4f');
      sh(); ctx.fillRect(-2.5, -150, 5, 165);
      noShadow(ctx);
      drawClawdia(ctx, 0, -168, 0.26, { ...CLAWDIA_REST, poles: false, clawUp: 0.7, clawOpen: 0.5 + 0.4 * Math.sin(opts.seed ?? 0), legs: (opts.seed ?? 0) }, opts.light);
      break;
  }
}

/** A fanned paint colour card held at its pivot (0, 0). */
export function drawColourCard(ctx: CanvasRenderingContext2D, lit: Lit, sh: () => void, spread = 1) {
  const strips = [
    ['#f9c6c9', '#f28b95', '#e63946'],
    ['#ffd6a5', '#ff9f5a', '#f3722c'],
    ['#ffc2d1', '#ff8fab', '#fb6f92'],
    ['#ffb3a7', '#ff6b5b', '#d62828'],
    ['#f7d6e0', '#e8a0bf', '#c2185b'],
  ];
  strips.forEach((cols, i) => {
    ctx.save();
    ctx.rotate((-0.5 + (i - 2) * 0.17) * spread);
    sh();
    ctx.fillStyle = lit('#fbf7ef');
    rr(ctx, -9, -86, 18, 92, 3); ctx.fill();
    noShadow(ctx);
    cols.forEach((c, j) => { ctx.fillStyle = lit(c); ctx.fillRect(-7, -82 + j * 22, 14, 19); });
    ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, Math.PI * 2); ctx.fillStyle = lit('#9a8c7a'); ctx.fill();
    ctx.restore();
  });
}
