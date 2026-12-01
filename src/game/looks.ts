// Who's who in the game crowd: the mate you are looking for, lookalikes that differ from them in
// one or two things you can see, and everyone else (random, but never too close to the mate).
//
// Only features visible from the front at small sizes count: hat, hat colour, top colour and
// pattern, hair colour (and style when there is no hat), glasses, beard, what is in their hand and
// a lei, scarf or bumbag. Legs and shoes are mostly hidden by the people in front, so they never decide.

import { randomFan, makeFan, TOPS, type FanLook, type Hat, type TopPattern, type HairStyle, type Prop, type Accessory } from '../crowd/fan';
import { hash01 } from '../singer/paper';

const rgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** Euclidean RGB distance. */
export function colourDist(a: string, b: string): number {
  const A = rgb(a), B = rgb(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/** Colours closer than this count as the same at a glance. */
const SAME = 110;
/** A changed colour has to be at least this far from the original. */
const FAR = 150;

const HAIRS = ['#2b1d14', '#8b5a2b', '#d9a441', '#1a1a1a', '#b5452f', '#e8d6a8', '#c8c8c8', '#ff6fb5', '#4cc9f0', '#7bd389', '#9b5de5'];
const COLOUR_HATS = new Set<Hat>(['bucket', 'cap', 'beanie', 'sunhat', 'cowboy', 'bandana', 'visor']);
const NEW_HATS: Hat[] = ['bucket', 'cap', 'beanie', 'sunhat', 'cowboy', 'bandana', 'visor', 'flowerband', 'glowband'];
const BOLD: TopPattern[] = ['stripes', 'dots', 'tiedye', 'check', 'zigzag', 'star', 'band'];
const STYLES: HairStyle[] = ['long', 'bun', 'afro', 'mohawk', 'pigtails', 'curly', 'bald', 'braids', 'bob', 'spiky'];
const HAND: Prop[] = ['pint', 'flag', 'phone'];
const SHOWN_ACC = new Set<Accessory>(['lei', 'scarf', 'bumbag']);

const shownAcc = (a: Accessory) => (SHOWN_ACC.has(a) ? a : 'none');
const hairShows = (l: FanLook) => l.hairStyle !== 'bald' && l.hairStyle !== 'shaved';

/** How many visible things tell a and b apart. */
export function visibleDiff(a: FanLook, b: FanLook): number {
  let d = 0;
  if (a.hat !== b.hat) d++;
  else if (COLOUR_HATS.has(a.hat) && colourDist(a.hatColor, b.hatColor) > SAME) d++;
  if (colourDist(a.top, b.top) > SAME) d++;
  if (a.pattern !== b.pattern) d++;
  if ((hairShows(a) || hairShows(b)) && colourDist(a.hair, b.hair) > SAME) d++;
  if (a.hat === 'none' && b.hat === 'none' && a.hairStyle !== b.hairStyle) d++;
  if (a.glasses !== b.glasses) d++;
  if (a.beard !== b.beard) d++;
  if (a.prop !== b.prop) d++;
  if (shownAcc(a.acc) !== shownAcc(b.acc)) d++;
  return d;
}

type R = () => number;
const pickR = <T,>(r: R, arr: readonly T[]): T => arr[Math.floor(r() * arr.length) % arr.length];
const farColour = (r: R, from: string, pool: readonly string[]) => {
  const ok = pool.filter(c => colourDist(c, from) > FAR);
  return pickR(r, ok.length ? ok : pool);
};

/** One visible change to a look. Returns false if it does not apply to this look. */
type Mutation = (l: FanLook, r: R) => boolean;
const MUTATIONS: Mutation[] = [
  (l, r) => {
    if (l.hat === 'none') { l.hat = pickR(r, NEW_HATS); l.hatColor = farColour(r, l.top, TOPS); }
    else l.hat = r() < 0.5 ? 'none' : pickR(r, NEW_HATS.filter(h => h !== l.hat));
    return true;
  },
  (l, r) => { if (!COLOUR_HATS.has(l.hat)) return false; l.hatColor = farColour(r, l.hatColor, TOPS); return true; },
  (l, r) => { l.top = farColour(r, l.top, TOPS); if (l.top2 === l.top) l.top2 = '#f8f1e0'; return true; },
  (l, r) => {
    l.pattern = l.pattern === 'plain' ? pickR(r, BOLD) : r() < 0.5 ? 'plain' : pickR(r, BOLD.filter(p => p !== l.pattern));
    if (colourDist(l.top, l.top2) < FAR) l.top2 = farColour(r, l.top, TOPS);
    return true;
  },
  (l, r) => { if (!hairShows(l)) return false; l.hair = farColour(r, l.hair, HAIRS); return true; },
  (l, r) => { if (l.hat !== 'none') return false; l.hairStyle = pickR(r, STYLES.filter(s => s !== l.hairStyle)); return true; },
  (l, r) => { l.glasses = l.glasses === 'none' ? pickR(r, ['sun', 'round', 'heart'] as const) : 'none'; return true; },
  (l) => { l.beard = !l.beard; l.moustache = false; return true; },
  (l, r) => { l.prop = l.prop === 'none' ? pickR(r, HAND) : 'none'; return true; },
  (l, r) => { l.acc = shownAcc(l.acc) === 'none' ? pickR(r, ['lei', 'scarf', 'bumbag'] as const) : 'none'; l.accColor = farColour(r, l.top, TOPS); return true; },
];

const rng = (seed: number): R => { let k = 0; return () => hash01(seed, k++, 9191); };

/** The mate to find this round. */
export function mateLook(seed: number): FanLook {
  const l = randomFan(seed);
  if (l.prop === 'crab' || l.prop === 'card') l.prop = 'none';
  return l;
}

/**
 * A lookalike: the same person in a different outfit, with `changes` visible differences.
 * Skin stays the same, and legs, shoes and build are re-rolled (you can hardly see them).
 */
export function lookalike(mate: FanLook, seed: number, changes: number): FanLook {
  const r = rng(seed);
  const other = randomFan(seed + 7777);
  const l: FanLook = { ...mate, legs: other.legs, shoes: other.shoes, boots: other.boots, bottom: other.bottom, build: other.build, height: other.height };
  const order = MUTATIONS.map((m, i) => [m, hash01(seed, i, 313)] as const).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  let done = 0;
  for (const m of order) {
    if (done >= changes) break;
    const before = visibleDiff(l, mate);
    if (m(l, r) && visibleDiff(l, mate) > before) done++;
  }
  return l;
}

/** Someone else in the crowd: random, but at least three visible differences from the mate. */
export function strangerLook(mate: FanLook, seed: number): FanLook {
  for (let k = 0; k < 20; k++) {
    const l = randomFan(seed + k * 1013);
    if (l.prop === 'crab' || l.prop === 'card') l.prop = 'none';
    if (visibleDiff(l, mate) >= 3) return l;
  }
  return lookalike(mate, seed, 4);
}

/** A steward in hi-vis (never the mate). */
export const stewardLook = (seed: number) => makeFan('steward', seed);
