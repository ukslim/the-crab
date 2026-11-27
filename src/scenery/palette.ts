import { hex, lerp, mix, mul, css, smooth, clamp01, type RGB } from './color';

/**
 * All day-to-night colour tuning lives here. Four keyframes (night, dusk, golden hour, day) are
 * interpolated by `dayness`. Object colours (tents, flags, stage) are not keyframed: they are base
 * colours multiplied by `ambient`, so the whole site darkens and cools together.
 */
export interface Palette {
  skyTop: RGB; skyMid: RGB; skyHorizon: RGB;
  sun: RGB; sunRays: RGB; sunGlow: RGB; moon: RGB;
  cloud: RGB; cloudShade: RGB;
  hillFar: RGB; hillFar2: RGB; hillMid: RGB; hillMidDark: RGB;
  field: RGB; fieldLight: RGB;
  grassFg: RGB; grassFgDark: RGB;
  tree: RGB; treeDark: RGB; trunk: RGB;
  /** Multiply tint for painted objects. White by day, blue by night. */
  ambient: RGB;
  shadow: RGB;
  /** Drop shadow opacity. */
  shadowAlpha: number;
  /** Drop shadow blur, in design pixels (1080p). */
  shadowBlur: number;
  starAlpha: number;
  vignette: number;
  /** 0..1 how much emissive things (tent doors, bulbs) glow. */
  glow: number;
  /** 0..1 how present the show lights are (lasers, spots, disco). Barely there by day. */
  lights: number;
  /** Warm lamp colour for tents, festoons and stalls. */
  lamp: RGB;
}

type Key = Exclude<keyof Palette, 'lights'>;
type Stop = { [K in Key]: Palette[K] extends RGB ? string : number };

const NIGHT: Stop = {
  skyTop: '#060a24', skyMid: '#121a4c', skyHorizon: '#2e2a6c',
  sun: '#ff7a3a', sunRays: '#ff5a3a', sunGlow: '#ff6a3a', moon: '#f6f1d6',
  cloud: '#262c62', cloudShade: '#1a1f4e',
  hillFar: '#20265a', hillFar2: '#1a254c', hillMid: '#15263e', hillMidDark: '#0f1d31',
  field: '#13302f', fieldLight: '#183834',
  grassFg: '#0c2124', grassFgDark: '#071618',
  tree: '#10292e', treeDark: '#0a1b21', trunk: '#261f2e',
  ambient: '#5e6aa8', shadow: '#00000c',
  shadowAlpha: 0.55, shadowBlur: 16, starAlpha: 1, vignette: 0.55, glow: 1, lamp: '#ffc46a',
};

const DUSK: Stop = {
  skyTop: '#29307a', skyMid: '#7d4f9c', skyHorizon: '#ff9873',
  sun: '#ff6f4f', sunRays: '#ff8a5c', sunGlow: '#ff8a5c', moon: '#f6ecd0',
  cloud: '#f2a4ae', cloudShade: '#b679a6',
  hillFar: '#8b6e9f', hillFar2: '#6e688d', hillMid: '#4a6570', hillMidDark: '#3a5460',
  field: '#466c55', fieldLight: '#527a5e',
  grassFg: '#2c493d', grassFgDark: '#1f362e',
  tree: '#33574b', treeDark: '#26443c', trunk: '#593e45',
  ambient: '#d0adc8', shadow: '#2a0f3a',
  shadowAlpha: 0.42, shadowBlur: 15, starAlpha: 0.25, vignette: 0.3, glow: 0.5, lamp: '#ffc070',
};

const GOLDEN: Stop = {
  skyTop: '#5797d6', skyMid: '#a2c6df', skyHorizon: '#ffd593',
  sun: '#ffcf58', sunRays: '#ffb347', sunGlow: '#ffd27a', moon: '#fffaf0',
  cloud: '#fff3df', cloudShade: '#f2c59c',
  hillFar: '#b1c98f', hillFar2: '#93bd72', hillMid: '#6da84f', hillMidDark: '#59913f',
  field: '#7cb648', fieldLight: '#8fc45a',
  grassFg: '#4f8e31', grassFgDark: '#3a7326',
  tree: '#408936', treeDark: '#2f6f2f', trunk: '#8a5a38',
  ambient: '#fff0d6', shadow: '#3a2a10',
  shadowAlpha: 0.32, shadowBlur: 13, starAlpha: 0, vignette: 0.15, glow: 0.08, lamp: '#ffd27a',
};

const DAY: Stop = {
  skyTop: '#44a6e8', skyMid: '#86caef', skyHorizon: '#d8f2f6',
  sun: '#fff3a6', sunRays: '#ffe066', sunGlow: '#fff6c8', moon: '#ffffff',
  cloud: '#ffffff', cloudShade: '#d4e9f4',
  hillFar: '#a9d9a2', hillFar2: '#86c97a', hillMid: '#63b557', hillMidDark: '#4f9d47',
  field: '#6dc04e', fieldLight: '#80cd5f',
  grassFg: '#3f9a3a', grassFgDark: '#2e7f30',
  tree: '#3a923d', treeDark: '#2b7934', trunk: '#8b5b3a',
  ambient: '#ffffff', shadow: '#12301e',
  shadowAlpha: 0.3, shadowBlur: 12, starAlpha: 0, vignette: 0.1, glow: 0, lamp: '#ffe08a',
};

const STOPS: [number, Stop][] = [[0, NIGHT], [0.33, DUSK], [0.66, GOLDEN], [1, DAY]];

/** How present the show lights are for a given dayness. */
export function lightsFor(dayness: number): number {
  return 0.04 + 0.96 * smooth(0.62, 0.06, dayness);
}

let lastD = NaN;
let lastPal: Palette | null = null;

export function scenePalette(dayness: number): Palette {
  const d = clamp01(dayness);
  if (d === lastD && lastPal) return lastPal;
  let i = 0;
  while (i < STOPS.length - 2 && d > STOPS[i + 1][0]) i++;
  const [d0, a] = STOPS[i];
  const [d1, b] = STOPS[i + 1];
  const tl = clamp01((d - d0) / (d1 - d0));
  const t = tl * tl * (3 - 2 * tl);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(a) as Key[]) {
    const va = a[k], vb = b[k];
    out[k] = typeof va === 'number' ? lerp(va, vb as number, t) : mix(hex(va as string), hex(vb as string), t);
  }
  out.lights = lightsFor(d);
  lastD = d;
  lastPal = out as unknown as Palette;
  return lastPal;
}

/** CSS colour for a painted object of base colour `base` under the current ambient light. */
export function shade(pal: Palette, base: RGB, a = 1): string {
  return css(mul(base, pal.ambient), a);
}

/** Like shade, but also lifted toward the lamp colour by `lit` (0..1) for glowing things at night. */
export function shadeLit(pal: Palette, base: RGB, lit: number, a = 1): string {
  return css(mix(mul(base, pal.ambient), mul(base, pal.lamp), clamp01(lit)), a);
}

/** Cheerful base colours for festival objects (multiplied by ambient when drawn). */
export const BASE = {
  red: hex('#e8504a'), orange: hex('#f39a3b'), yellow: hex('#f6cf4a'), green: hex('#4fb86a'),
  teal: hex('#35b3a6'), blue: hex('#4a8fe0'), purple: hex('#9a6ad6'), pink: hex('#f27aa8'),
  cream: hex('#fbf4e4'), white: hex('#ffffff'), wood: hex('#c99a62'), darkWood: hex('#8a5f3c'),
  steel: hex('#9aa3b5'), charcoal: hex('#2c2a36'), navy: hex('#243a6b'), plum: hex('#3a2a5c'),
  plumLight: hex('#4d3a7a'), gold: hex('#f6c23f'), peacock: hex('#2f6fd0'), peacockTail: hex('#2e9a6a'),
};
export const FLAG_COLOURS: RGB[] = [BASE.red, BASE.yellow, BASE.blue, BASE.green, BASE.pink, BASE.orange, BASE.teal, BASE.purple];

/** Bright show-light colours (not ambient-shaded, they emit). */
export const LIGHT_COLOURS: RGB[] = [
  hex('#ff4fa3'), hex('#4fd8ff'), hex('#ffd84f'), hex('#8a63ff'), hex('#4fff9a'), hex('#ff7a3d'),
];
