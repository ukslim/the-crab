// The lead singer: a split-pin paper puppet.
//
// All proportions and colours live in PROPORTIONS and PALETTE below, so she
// looks the same in every scene; scenes only change her lighting.
//
// Units: puppet units, origin at the ground between her feet, y down.
// At scale 1 she is about SINGER_HEIGHT units tall.
//
// Angle conventions (degrees). "L" is the limb on the screen-left side, "R" on
// the screen-right side (when not flipped).
// - shoulder: 0 = arm hanging straight down, positive = raised outward,
//   90 = horizontal, 180 = straight up, beyond 180 crosses over the head.
// - elbow / wrist: positive continues the outward/upward rotation of the
//   segment above, negative folds it back toward the body.
// - hip: 0 = leg straight down, positive = kicked outward. knee: as elbow.
// - lean: positive tips the upper body toward screen-right. head: positive
//   tilts toward screen-right. hair / skirt: swing, positive swings the hem
//   toward screen-left.

import { type Lighting, makeLight, setPaperShadow, noShadow, drawSplitPin } from './paper';

export type MouthShape = 'closed' | 'smile' | 'small' | 'ah' | 'oo' | 'ee';
export type EyeState = 'open' | 'closed' | 'happy';

export const MOUTH_SHAPES: readonly MouthShape[] = ['closed', 'smile', 'small', 'ah', 'oo', 'ee'];
export const EYE_STATES: readonly EyeState[] = ['open', 'happy', 'closed'];

/** Numeric joint values of a pose (angles in degrees, offsets in puppet units). */
export interface SingerJoints {
  /** Whole-body vertical offset, positive = up (jumps). */
  bob: number;
  /** Hip sideways shift, positive = screen-right. */
  sway: number;
  lean: number;
  head: number;
  hair: number;
  skirt: number;
  /** Skirt flare 0..1 (twirls, jumps). */
  flare: number;
  /** Shoulder lift 0..1 (shrugs). Also raises the eyebrows. */
  shrug: number;
  shoulderL: number;
  elbowL: number;
  wristL: number;
  shoulderR: number;
  elbowR: number;
  wristR: number;
  hipL: number;
  kneeL: number;
  hipR: number;
  kneeR: number;
}

export interface SingerPose extends SingerJoints {
  mouth: MouthShape;
  eyes: EyeState;
}

export type JointName = keyof SingerJoints;

/** Slider ranges for each joint, also documents sensible limits. */
export const JOINT_RANGES: Record<JointName, [number, number]> = {
  bob: [-15, 40],
  sway: [-20, 20],
  lean: [-25, 25],
  head: [-30, 30],
  hair: [-30, 30],
  skirt: [-20, 20],
  flare: [0, 1],
  shrug: [0, 1],
  shoulderL: [-40, 220],
  elbowL: [-150, 150],
  wristL: [-60, 60],
  shoulderR: [-40, 220],
  elbowR: [-150, 150],
  wristR: [-60, 60],
  hipL: [-15, 45],
  kneeL: [-60, 60],
  hipR: [-15, 45],
  kneeR: [-60, 60],
};

export const JOINT_NAMES = Object.keys(JOINT_RANGES) as JointName[];

/** Fixed body proportions, in puppet units. */
export const PROPORTIONS = {
  hipHeight: 128, // ground to waist pivot
  thigh: 62,
  shin: 66, // knee pivot to welly sole
  hipSpread: 12,
  torsoLen: 76, // waist to base of neck
  shoulderHalf: 24,
  shoulderDrop: 7, // shoulder pivot below base of neck
  neckLen: 10,
  headRx: 29,
  headRy: 33,
  upperArm: 48,
  foreArm: 44,
  skirtLen: 64,
  skirtHem: 58, // half-width at the hem
} as const;

/** Approximate height from soles to top of the flower crown, at scale 1. */
export const SINGER_HEIGHT = 300;

/** Fixed palette (daylight colours). Lighting is applied on top at draw time. */
export const PALETTE = {
  skin: '#f2c19c',
  skinShade: '#d99a76',
  blush: '#f28b8b',
  freckle: '#b9704c',
  hair: '#c2532a',
  hairDark: '#8f3616',
  hairLight: '#e07a45',
  brow: '#7d3214',
  eye: '#2a1b18',
  mouth: '#6e1f2c',
  mouthLine: '#9a3a3a',
  tongue: '#e9707c',
  teeth: '#fffaf2',
  dress: '#f5b335',
  dressDark: '#dc9221',
  print: '#fffaf0',
  printCenter: '#e85d2a',
  sash: '#ea5a82',
  sashDark: '#c13c64',
  welly: '#3db3a6',
  wellyDark: '#24877d',
  wellyCuff: '#7ed6cb',
  wellySole: '#1f4f4b',
  wellyDot: '#fff3c4',
  wristband: '#7b4fd0',
  wristbandLight: '#b293f0',
  daisy: '#ffffff',
  daisyCenter: '#f6c12b',
  rose: '#f0709f',
  roseDark: '#c94a7a',
  bluebell: '#7cb1f2',
  leaf: '#4f9a48',
  leafDark: '#3a7a35',
  edge: '#5a3020',
} as const;

export type PaletteKey = keyof typeof PALETTE;

export interface DrawSingerOptions {
  /** Day/night/stage lighting. */
  light?: Lighting;
  /** Mirror horizontally. */
  flip?: boolean;
  /** Draw the brass split pins at joints (default true). */
  pins?: boolean;
  /** Debug overlay: skeleton lines and joint markers. */
  skeleton?: boolean;
  /** Drop shadows on pieces (default true). */
  shadow?: boolean;
  /** 'low' drops prints, freckles and small details (auto when tiny). */
  detail?: 'full' | 'low' | 'auto';
}

// ---------------------------------------------------------------- static shapes

const P = PROPORTIONS;

interface Shapes {
  hairBack: Path2D;
  hairFront: Path2D;
  face: Path2D;
  neck: Path2D;
  shoulders: Path2D;
  bodice: Path2D;
  sash: Path2D;
  bow: Path2D;
  upperArm: Path2D;
  foreArm: Path2D;
  hand: Path2D;
  thigh: Path2D;
  knee: Path2D;
  welly: Path2D;
}

let shapes: Shapes | null = null;

function getShapes(): Shapes {
  if (shapes) return shapes;

  // Back hair: big wavy copper mane behind the head and shoulders. Head frame.
  const hairBack = new Path2D();
  hairBack.moveTo(-36, 40);
  hairBack.quadraticCurveTo(-50, 32, -45, 18);
  hairBack.quadraticCurveTo(-54, 4, -45, -10);
  hairBack.quadraticCurveTo(-53, -26, -42, -40);
  hairBack.quadraticCurveTo(-42, -66, -14, -70);
  hairBack.quadraticCurveTo(0, -74, 14, -70);
  hairBack.quadraticCurveTo(42, -66, 42, -40);
  hairBack.quadraticCurveTo(53, -26, 45, -10);
  hairBack.quadraticCurveTo(54, 4, 45, 18);
  hairBack.quadraticCurveTo(50, 32, 36, 40);
  hairBack.quadraticCurveTo(28, 46, 20, 38);
  hairBack.lineTo(-20, 38);
  hairBack.quadraticCurveTo(-28, 46, -36, 40);
  hairBack.closePath();

  // Front hair: crown cap, side locks and a side-swept fringe.
  const hairFront = new Path2D();
  hairFront.moveTo(-30, -4);
  hairFront.bezierCurveTo(-38, -26, -38, -56, -16, -65);
  hairFront.quadraticCurveTo(0, -70, 16, -65);
  hairFront.bezierCurveTo(38, -56, 38, -26, 30, -4);
  hairFront.quadraticCurveTo(26, -14, 25, -28);
  hairFront.quadraticCurveTo(22, -40, 12, -44);
  hairFront.quadraticCurveTo(-2, -46, -10, -55);
  hairFront.quadraticCurveTo(-20, -48, -24, -36);
  hairFront.quadraticCurveTo(-26, -18, -30, -4);
  hairFront.closePath();

  const face = new Path2D();
  face.ellipse(0, -30, P.headRx, P.headRy, 0, 0, Math.PI * 2);

  // Neck and bare shoulders (torso frame, waist at origin, up is negative).
  const neck = new Path2D();
  neck.roundRect(-7, -P.torsoLen - 18, 14, 26, 5);
  const shoulders = new Path2D();
  shoulders.roundRect(-30, -P.torsoLen - 6, 60, 28, 13);

  // Sundress bodice with a gentle sweetheart neckline and straps.
  const bodice = new Path2D();
  bodice.moveTo(-20, 2);
  bodice.lineTo(20, 2);
  bodice.quadraticCurveTo(24, -28, 26, -56);
  bodice.quadraticCurveTo(13, -63, 0, -55);
  bodice.quadraticCurveTo(-13, -63, -26, -56);
  bodice.quadraticCurveTo(-24, -28, -20, 2);
  bodice.closePath();
  bodice.roundRect(15, -P.torsoLen + 1, 6, 22, 2.5);
  bodice.roundRect(-21, -P.torsoLen + 1, 6, 22, 2.5);

  const sash = new Path2D();
  sash.roundRect(-21.5, -6, 43, 9, 3);

  const bow = new Path2D();
  bow.moveTo(9, -1.5);
  bow.quadraticCurveTo(0, -12, -1, -4);
  bow.quadraticCurveTo(-1, 3, 9, -1.5);
  bow.moveTo(9, -1.5);
  bow.quadraticCurveTo(19, -12, 20, -4);
  bow.quadraticCurveTo(20, 3, 9, -1.5);
  bow.moveTo(8, 0);
  bow.lineTo(4, 14);
  bow.lineTo(7.5, 12.5);
  bow.lineTo(9, 0);
  bow.moveTo(10, 0);
  bow.lineTo(15, 13);
  bow.lineTo(11.5, 12.5);
  bow.lineTo(9, 0);
  bow.moveTo(12, -1.5);
  bow.arc(9, -1.5, 3, 0, Math.PI * 2);

  const upperArm = new Path2D();
  upperArm.roundRect(-6.5, -6.5, 13, P.upperArm + 12, 6.5);

  const foreArm = new Path2D();
  foreArm.roundRect(-5.5, -5.5, 11, P.foreArm + 10, 5.5);

  // Mitten hand, thumb on the inner (-x) side for a right-side piece.
  const hand = new Path2D();
  hand.ellipse(0.5, 9, 7.5, 9, 0, 0, Math.PI * 2);
  hand.ellipse(-6, 5, 2.8, 5.2, -0.6, 0, Math.PI * 2);

  const thigh = new Path2D();
  thigh.roundRect(-8, -6, 16, P.thigh + 10, 8);

  const knee = new Path2D();
  knee.roundRect(-7, -6, 14, 28, 7);

  // Welly, toe pointing outward (+x) for a right-side piece. Knee frame.
  const welly = new Path2D();
  welly.moveTo(-12, 16);
  welly.quadraticCurveTo(0, 12, 12, 16);
  welly.lineTo(11, 47);
  welly.bezierCurveTo(17, 49, 25, 54, 25, 60);
  welly.quadraticCurveTo(25.5, P.shin, 19, P.shin);
  welly.lineTo(-10, P.shin);
  welly.quadraticCurveTo(-14, P.shin, -13.5, 59);
  welly.lineTo(-12, 16);
  welly.closePath();

  shapes = { hairBack, hairFront, face, neck, shoulders, bodice, sash, bow, upperArm, foreArm, hand, thigh, knee, welly };
  return shapes;
}

function skirtPath(flare: number): { path: Path2D; w: number; h: number } {
  const w = P.skirtHem * (1 + 0.3 * flare);
  const h = P.skirtLen - 6 * flare;
  const p = new Path2D();
  p.moveTo(-20, -4);
  p.lineTo(20, -4);
  p.bezierCurveTo(27, 14, w - 12, h - 22, w, h - 3);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x0 = w - ((2 * w) / n) * i;
    const x1 = x0 - (2 * w) / n;
    p.quadraticCurveTo((x0 + x1) / 2, h + 6, x1, h - 3);
  }
  p.bezierCurveTo(-w + 12, h - 22, -27, 14, -20, -4);
  p.closePath();
  return { path: p, w, h };
}

// Fixed print positions (seeded once, so the dress pattern never shimmers).
function scatter(n: number, x0: number, y0: number, x1: number, y1: number, seed: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const cols = Math.ceil(Math.sqrt((n * (x1 - x0)) / (y1 - y0)));
  const rows = Math.ceil(n / cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + ((c + 0.5 + (r % 2 ? 0.5 : 0)) / cols) * (x1 - x0) + (rnd() - 0.5) * 5;
      const y = y0 + ((r + 0.5) / rows) * (y1 - y0) + (rnd() - 0.5) * 5;
      out.push([x, y, rnd() * Math.PI]);
    }
  }
  return out;
}
const SKIRT_PRINT = scatter(34, -80, -2, 80, 70, 7);
const BODICE_PRINT = scatter(10, -26, -60, 26, 0, 11);
const WELLY_DOTS: [number, number][] = [[-5, 26], [5, 33], [-4, 42], [6, 48], [15, 57], [-6, 55], [4, 21]];

// ---------------------------------------------------------------- drawing

type Lit = (k: PaletteKey) => string;

function daisy(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, petal: string, center: string) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = rot + (i / 5) * Math.PI * 2;
    ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.42, 0, Math.PI * 2);
  }
  ctx.fillStyle = petal;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = center;
  ctx.fill();
}

function drawEyes(ctx: CanvasRenderingContext2D, eyes: EyeState, C: Lit) {
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const ex = 11 * s;
    const ey = -28;
    if (eyes === 'open') {
      ctx.beginPath();
      ctx.ellipse(ex, ey, 3.4, 4.4, 0, 0, Math.PI * 2);
      ctx.fillStyle = C('eye');
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + 1.1, ey - 1.6, 1.25, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ex + 3 * s, ey - 2.5);
      ctx.lineTo(ex + 5.8 * s, ey - 4.6);
      ctx.strokeStyle = C('eye');
      ctx.lineWidth = 1.3;
      ctx.stroke();
    } else if (eyes === 'happy') {
      ctx.beginPath();
      ctx.moveTo(ex - 4.6, ey + 1.5);
      ctx.quadraticCurveTo(ex, ey - 5.5, ex + 4.6, ey + 1.5);
      ctx.strokeStyle = C('eye');
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(ex - 4.6, ey - 0.5);
      ctx.quadraticCurveTo(ex, ey + 4, ex + 4.6, ey - 0.5);
      ctx.strokeStyle = C('eye');
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex + 4 * s, ey + 0.5);
      ctx.lineTo(ex + 6.2 * s, ey + 2);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

function drawMouth(ctx: CanvasRenderingContext2D, mouth: MouthShape, C: Lit) {
  ctx.save();
  ctx.translate(0, -11);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const open = (path: Path2D, teeth: number, tongue: [number, number, number, number] | null) => {
    ctx.fillStyle = C('mouth');
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    if (tongue) {
      ctx.beginPath();
      ctx.ellipse(tongue[0], tongue[1], tongue[2], tongue[3], 0, 0, Math.PI * 2);
      ctx.fillStyle = C('tongue');
      ctx.fill();
    }
    if (teeth > 0) {
      ctx.fillStyle = C('teeth');
      ctx.fillRect(-12, -4, 24, teeth + 2);
    }
    ctx.restore();
  };
  switch (mouth) {
    case 'closed': {
      ctx.beginPath();
      ctx.moveTo(-4.5, 0);
      ctx.quadraticCurveTo(0, 2.2, 4.5, 0);
      ctx.strokeStyle = C('mouthLine');
      ctx.lineWidth = 1.8;
      ctx.stroke();
      break;
    }
    case 'smile': {
      ctx.beginPath();
      ctx.moveTo(-8, -1.5);
      ctx.quadraticCurveTo(0, 6.5, 8, -1.5);
      ctx.strokeStyle = C('mouthLine');
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case 'small': {
      const p = new Path2D();
      p.moveTo(-5.5, -1);
      p.quadraticCurveTo(0, 0.5, 5.5, -1);
      p.quadraticCurveTo(5, 5.5, 0, 6);
      p.quadraticCurveTo(-5, 5.5, -5.5, -1);
      open(p, 0, [0, 6, 3.5, 2.2]);
      break;
    }
    case 'ah': {
      const p = new Path2D();
      p.moveTo(-9.5, -2.5);
      p.quadraticCurveTo(0, -0.5, 9.5, -2.5);
      p.bezierCurveTo(9.5, 8, 5, 13, 0, 13);
      p.bezierCurveTo(-5, 13, -9.5, 8, -9.5, -2.5);
      open(p, 2.2, [0, 12, 6.5, 4.5]);
      break;
    }
    case 'oo': {
      const p = new Path2D();
      p.ellipse(0, 2.5, 4.4, 5.8, 0, 0, Math.PI * 2);
      open(p, 0, [0, 6.5, 2.8, 2]);
      break;
    }
    case 'ee': {
      const p = new Path2D();
      p.moveTo(-10, -2.5);
      p.quadraticCurveTo(0, 0, 10, -2.5);
      p.quadraticCurveTo(7.5, 6.5, 0, 7);
      p.quadraticCurveTo(-7.5, 6.5, -10, -2.5);
      open(p, 2.6, [0, 7, 4, 2]);
      break;
    }
  }
  ctx.restore();
}

/** Flower crown along the top of the hair (head frame). */
function drawCrown(ctx: CanvasRenderingContext2D, C: Lit, low: boolean, shadowOn: () => void) {
  const spots: [number, 'daisy' | 'rose' | 'blue'][] = [
    [200, 'blue'], [218, 'daisy'], [238, 'rose'], [258, 'daisy'], [279, 'blue'], [298, 'rose'], [318, 'daisy'], [338, 'blue'],
  ];
  const pos = (deg: number, k = 1): [number, number] => {
    const a = (deg * Math.PI) / 180;
    return [Math.cos(a) * 34 * k, -32 + Math.sin(a) * 37 * k];
  };
  // Leaves
  ctx.beginPath();
  for (let d = 196; d <= 344; d += 12) {
    const [x, y] = pos(d + 6, 1.0);
    const a = ((d + 6) * Math.PI) / 180 + Math.PI / 2 + (d % 24 === 4 ? 0.6 : -0.6);
    ctx.moveTo(x, y);
    ctx.ellipse(x, y, 6.5, 2.8, a, 0, Math.PI * 2);
  }
  shadowOn();
  ctx.fillStyle = C('leaf');
  ctx.fill();
  noShadow(ctx);
  for (const [deg, kind] of spots) {
    const [x, y] = pos(deg);
    if (kind === 'daisy') {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + deg;
        ctx.moveTo(x, y);
        ctx.ellipse(x + Math.cos(a) * 4.2, y + Math.sin(a) * 4.2, 3.6, 1.9, a, 0, Math.PI * 2);
      }
      shadowOn();
      ctx.fillStyle = C('daisy');
      ctx.fill();
      noShadow(ctx);
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = C('daisyCenter');
      ctx.fill();
    } else if (kind === 'rose') {
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      shadowOn();
      ctx.fillStyle = C('rose');
      ctx.fill();
      noShadow(ctx);
      if (!low) {
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0.3, Math.PI * 1.7);
        ctx.moveTo(x + 1.2, y);
        ctx.arc(x, y, 1.4, 0, Math.PI * 1.5);
        ctx.strokeStyle = C('roseDark');
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + deg;
        ctx.moveTo(x + Math.cos(a) * 2.6 + 2.2, y + Math.sin(a) * 2.6);
        ctx.arc(x + Math.cos(a) * 2.6, y + Math.sin(a) * 2.6, 2.2, 0, Math.PI * 2);
      }
      shadowOn();
      ctx.fillStyle = C('bluebell');
      ctx.fill();
      noShadow(ctx);
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = C('daisy');
      ctx.fill();
    }
  }
}

/**
 * Draws the singer with her feet centred on (x, y). Pure: output depends only
 * on the arguments. The caller's canvas transform is respected and restored.
 */
export function drawSinger(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  pose: SingerPose,
  opts: DrawSingerOptions = {},
): void {
  const S = getShapes();
  const lightFn = makeLight(opts.light, ctx);
  const C: Lit = k => lightFn(PALETTE[k]);
  ctx.save();
  const base = ctx.getTransform();
  const px = Math.hypot(base.a, base.b) * scale; // device px per unit
  const low = opts.detail === 'low' || ((opts.detail ?? 'auto') === 'auto' && px < 0.55);
  const useShadow = opts.shadow !== false;
  const shadowOn = () => (useShadow ? setPaperShadow(ctx, px, opts.light) : noShadow(ctx));
  const edge = C('edge');
  const edgeAlpha = 0.22;

  const skeleton: [DOMPoint, DOMPoint][] = [];
  const joints: DOMPoint[] = [];
  const pt = (M: DOMMatrix, ax = 0, ay = 0) => M.transformPoint(new DOMPoint(ax, ay));
  const bone = (A: DOMMatrix, B: DOMMatrix) => {
    if (opts.skeleton) {
      skeleton.push([pt(A), pt(B)]);
      joints.push(pt(B));
    }
  };

  /** One cut-paper piece: shadowed fill, then clipped decoration, then a faint edge. */
  const piece = (M: DOMMatrix, path: Path2D, fill: string, deco?: () => void) => {
    ctx.setTransform(M);
    shadowOn();
    ctx.fillStyle = fill;
    ctx.fill(path);
    noShadow(ctx);
    if (deco) {
      ctx.save();
      ctx.clip(path);
      deco();
      ctx.restore();
    }
    if (!low) {
      ctx.globalAlpha = edgeAlpha;
      ctx.strokeStyle = edge;
      ctx.lineWidth = 0.8;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
    }
  };
  const pin = (M: DOMMatrix, ax = 0, ay = 0, r = 2.4) => {
    if (opts.pins === false || low) return;
    ctx.setTransform(M);
    drawSplitPin(ctx, ax, ay, r, lightFn);
  };

  // ---- frames
  const root = base.translate(x, y).scale(opts.flip ? -scale : scale, scale);
  const hip = root.translate(pose.sway, -P.hipHeight - pose.bob);
  const torso = hip.rotate(pose.lean);
  const neck = torso.translate(0, -P.torsoLen).rotate(pose.head * 0.35);
  const head = neck.translate(0, -P.neckLen).rotate(pose.head * 0.65);
  const hairM = head.translate(0, -40).rotate(pose.hair).translate(0, 40);
  const skirtM = hip.rotate(pose.lean * 0.55 + pose.skirt);
  const shY = -P.torsoLen + P.shoulderDrop - pose.shrug * 7;

  const limb = (side: -1 | 1, a: number, b: number, c: number) => {
    const sgn = side === -1 ? 1 : -1;
    const A = torso.translate(side * P.shoulderHalf, shY).rotate(sgn * a);
    const B = A.translate(0, P.upperArm).rotate(sgn * b);
    const W = B.translate(0, P.foreArm).rotate(sgn * c);
    return { A, B, W };
  };
  const leg = (side: -1 | 1, a: number, b: number) => {
    const sgn = side === -1 ? 1 : -1;
    const A = hip.translate(side * P.hipSpread, 0).rotate(sgn * a);
    const B = A.translate(0, P.thigh).rotate(sgn * b);
    return { A, B };
  };
  const armL = limb(-1, pose.shoulderL, pose.elbowL, pose.wristL);
  const armR = limb(1, pose.shoulderR, pose.elbowR, pose.wristR);
  const legL = leg(-1, pose.hipL, pose.kneeL);
  const legR = leg(1, pose.hipR, pose.kneeR);
  const mirror = (M: DOMMatrix, side: -1 | 1) => (side === -1 ? M.scale(-1, 1) : M);

  // ---- 1. back hair
  piece(hairM, S.hairBack, C('hair'), low ? undefined : () => {
    ctx.strokeStyle = C('hairDark');
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.55;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(36 * s, -30);
      ctx.quadraticCurveTo(48 * s, -6, 38 * s, 30);
      ctx.moveTo(30 * s, -12);
      ctx.quadraticCurveTo(40 * s, 10, 30 * s, 34);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });

  // ---- 2. legs
  for (const [side, L] of [[-1, legL], [1, legR]] as const) {
    piece(mirror(L.A, side), S.thigh, C('skin'));
    piece(mirror(L.B, side), S.knee, C('skin'));
    piece(mirror(L.B, side), S.welly, C('welly'), () => {
      ctx.fillStyle = C('wellyCuff');
      ctx.fillRect(-16, 10, 34, 9.5);
      ctx.fillStyle = C('wellyDark');
      ctx.fillRect(-16, 19.5, 34, 1.6);
      if (!low) {
        ctx.fillStyle = C('wellyDot');
        for (const [dx, dy] of WELLY_DOTS) {
          ctx.beginPath();
          ctx.arc(dx, dy, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = C('wellySole');
      ctx.fillRect(-20, P.shin - 5, 50, 10);
    });
    pin(L.B, 0, 2);
    bone(L.A, L.B);
    bone(L.B, L.B.translate(0, P.shin));
  }

  // ---- 3. skirt
  {
    const sk = skirtPath(pose.flare);
    piece(skirtM, sk.path, C('dress'), () => {
      ctx.fillStyle = C('dressDark');
      ctx.globalAlpha = 0.55;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(7 * s, 2);
        ctx.lineTo(sk.w * 0.36 * s - 4, sk.h + 6);
        ctx.lineTo(sk.w * 0.36 * s + 5, sk.h + 6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!low) {
        const fx = sk.w / P.skirtHem;
        for (const [dx, dy, r] of SKIRT_PRINT) daisy(ctx, dx * fx * (0.45 + 0.55 * (dy / 70)), dy, 3.6, r, C('print'), C('printCenter'));
      }
      ctx.fillStyle = C('dressDark');
      ctx.fillRect(-sk.w - 5, sk.h - 4, sk.w * 2 + 10, 12);
    });
  }

  // ---- 4. torso: skin, bodice, sash
  piece(torso, S.neck, C('skinShade'));
  piece(torso, S.shoulders, C('skin'));
  piece(torso, S.bodice, C('dress'), low ? undefined : () => {
    for (const [dx, dy, r] of BODICE_PRINT) daisy(ctx, dx, dy, 3.4, r, C('print'), C('printCenter'));
  });
  piece(torso, S.sash, C('sash'));
  piece(torso, S.bow, C('sash'), () => {
    ctx.fillStyle = C('sashDark');
    ctx.beginPath();
    ctx.arc(9, -1.5, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  // ---- 5. head
  piece(head, S.face, C('skin'));
  ctx.setTransform(head);
  // cheeks, freckles, nose, brows, eyes, mouth
  ctx.fillStyle = C('blush');
  ctx.globalAlpha = 0.5;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(18 * s, -17, 5.8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!low) {
    ctx.fillStyle = C('freckle');
    for (const s of [-1, 1]) {
      for (const [fx, fy] of [[13, -21], [17, -22.5], [21, -20.5], [15, -18.5]]) {
        ctx.beginPath();
        ctx.arc(fx * s, fy, 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.beginPath();
  ctx.moveTo(-2.2, -20);
  ctx.quadraticCurveTo(0, -17.6, 2.2, -20);
  ctx.strokeStyle = C('skinShade');
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.stroke();
  const browLift = pose.shrug * 3 + (pose.mouth === 'oo' ? 1.5 : 0);
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(6.5 * s, -37 - browLift);
    ctx.quadraticCurveTo(11 * s, -40.5 - browLift * 1.3, 15.5 * s, -38 - browLift);
  }
  ctx.strokeStyle = C('brow');
  ctx.lineWidth = 1.8;
  ctx.stroke();
  drawEyes(ctx, pose.eyes, C);
  drawMouth(ctx, pose.mouth, C);

  piece(head, S.hairFront, C('hair'), low ? undefined : () => {
    ctx.strokeStyle = C('hairDark');
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(-9, -57);
    ctx.quadraticCurveTo(4, -52, 20, -44);
    ctx.moveTo(-6, -62);
    ctx.quadraticCurveTo(12, -58, 27, -40);
    ctx.moveTo(-14, -56);
    ctx.quadraticCurveTo(-22, -48, -26, -30);
    ctx.stroke();
    ctx.strokeStyle = C('hairLight');
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-24, -54);
    ctx.quadraticCurveTo(-16, -62, -6, -64);
    ctx.stroke();
    ctx.globalAlpha = 1;
  });
  ctx.setTransform(head);
  drawCrown(ctx, C, low, shadowOn);
  bone(torso, neck);
  bone(neck, head.translate(0, -30));

  // ---- 6. arms
  for (const [side, A] of [[-1, armL], [1, armR]] as const) {
    piece(mirror(A.A, side), S.upperArm, C('skin'));
    pin(A.A, 0, 0, 2.6);
    piece(mirror(A.B, side), S.foreArm, C('skin'), side === 1 ? () => {
      ctx.fillStyle = C('wristband');
      ctx.fillRect(-7, P.foreArm - 7, 14, 6);
      ctx.fillStyle = C('wristbandLight');
      ctx.fillRect(-7, P.foreArm - 5, 14, 1.4);
    } : undefined);
    pin(A.B, 0, 0);
    piece(mirror(A.W, side), S.hand, C('skin'), low ? undefined : () => {
      ctx.strokeStyle = C('skinShade');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(2, 18);
      ctx.lineTo(2, 13);
      ctx.moveTo(5.5, 16.5);
      ctx.lineTo(5, 12);
      ctx.stroke();
    });
    pin(A.W, 0, 1.5, 2);
    bone(torso.translate(0, shY), A.A);
    bone(A.A, A.B);
    bone(A.B, A.W);
    bone(A.W, A.W.translate(0, 14));
  }

  // ---- debug skeleton (device space)
  if (opts.skeleton) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = '#ff2a6d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of skeleton) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.fillStyle = '#05d9e8';
    for (const j of [pt(hip), ...joints]) {
      ctx.beginPath();
      ctx.arc(j.x, j.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
