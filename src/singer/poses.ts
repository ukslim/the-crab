// Key poses, blending, dance moves and mouth/eye helpers for the singer.
// Everything here is a pure function of its inputs (time or beat), so the
// video can drive it straight from audio currentTime.

import { type SingerPose, type SingerJoints, type MouthShape, type EyeState, JOINT_NAMES } from './rig';
import { hash01, jitterNumbers, frameOf, PAPER_FPS } from './paper';

const BASE: SingerPose = {
  bob: 0, sway: 0, lean: 0, head: 4, hair: 0, skirt: 0, flare: 0, shrug: 0,
  shoulderL: 12, elbowL: -14, wristL: -6,
  shoulderR: 10, elbowR: -12, wristR: -4,
  hipL: 4, kneeL: -3, hipR: 4, kneeR: -3,
  mouth: 'smile', eyes: 'open',
};

const pose = (p: Partial<SingerPose>): SingerPose => ({ ...BASE, ...p });

/** Swaps left and right and mirrors sideways values. */
export function mirrorPose(p: SingerPose): SingerPose {
  return {
    ...p,
    sway: -p.sway, lean: -p.lean, head: -p.head, hair: -p.hair, skirt: -p.skirt,
    shoulderL: p.shoulderR, elbowL: p.elbowR, wristL: p.wristR,
    shoulderR: p.shoulderL, elbowR: p.elbowL, wristR: p.wristL,
    hipL: p.hipR, kneeL: p.kneeR, hipR: p.hipL, kneeR: p.kneeL,
  };
}

const swayLeft = pose({
  lean: -9, sway: 5, head: -10, hair: 8, skirt: 6,
  shoulderL: 128, elbowL: 28, wristL: 10,
  shoulderR: 176, elbowR: 18, wristR: 10,
  hipL: 12, kneeL: -8, hipR: 1, kneeR: 0,
  mouth: 'oo', eyes: 'happy',
});

export const POSES = {
  idle: BASE,
  armsUp: pose({
    bob: 3, head: 0, flare: 0.2,
    shoulderL: 152, elbowL: 14, wristL: 8, shoulderR: 152, elbowR: 14, wristR: 8,
    hipL: 6, kneeL: -4, hipR: 6, kneeR: -4, mouth: 'ah', eyes: 'happy',
  }),
  wave: pose({
    lean: -3, head: -8,
    shoulderL: 34, elbowL: -86, wristL: -25,
    shoulderR: 108, elbowR: 52, wristR: 12,
    mouth: 'ee',
  }),
  point: pose({
    lean: -6, sway: 4, head: -10,
    shoulderL: 34, elbowL: -86, wristL: -25,
    shoulderR: 138, elbowR: 0, wristR: -6,
    hipR: 12, kneeR: -6, mouth: 'small',
  }),
  clap: pose({
    bob: -2, head: 0,
    shoulderL: 24, elbowL: -124, wristL: -12, shoulderR: 24, elbowR: -124, wristR: -12,
    mouth: 'ee', eyes: 'happy',
  }),
  swayLeft,
  swayRight: mirrorPose(swayLeft),
  jump: pose({
    bob: 24, head: 0, flare: 1,
    shoulderL: 148, elbowL: 12, wristL: 12, shoulderR: 148, elbowR: 12, wristR: 12,
    hipL: 22, kneeL: 12, hipR: 22, kneeR: 12, mouth: 'ah', eyes: 'happy',
  }),
  shrug: pose({
    head: 12, shrug: 1,
    shoulderL: 30, elbowL: 96, wristL: 40, shoulderR: 30, elbowR: 96, wristR: 40,
    mouth: 'small',
  }),
  cheer: pose({
    bob: 4, head: -6, lean: -2,
    shoulderL: 26, elbowL: -40, shoulderR: 168, elbowR: -8, wristR: 0,
    hipL: 6, mouth: 'ah', eyes: 'happy',
  }),
  handsOnHips: pose({
    head: 6,
    shoulderL: 42, elbowL: -100, wristL: -30, shoulderR: 42, elbowR: -100, wristR: -30,
    hipL: 8, kneeL: -4, hipR: 8, kneeR: -4,
  }),
  serenade: pose({
    lean: -3, head: -8,
    shoulderL: 18, elbowL: -140, wristL: -20,
    shoulderR: 96, elbowR: 26, wristR: 12,
    mouth: 'oo', eyes: 'closed',
  }),
  crouch: pose({
    bob: -8, head: 0, flare: 0.3,
    shoulderL: 34, elbowL: 28, shoulderR: 34, elbowR: 28,
    hipL: 20, kneeL: -30, hipR: 20, kneeR: -30, mouth: 'small',
  }),
} satisfies Record<string, SingerPose>;

export type PoseName = keyof typeof POSES;
export const POSE_NAMES = Object.keys(POSES) as PoseName[];

/** Linear blend of two poses. Mouth and eyes switch at the halfway point. */
export function lerpPose(a: SingerPose, b: SingerPose, t: number): SingerPose {
  const out = { ...a } as SingerPose;
  for (const k of JOINT_NAMES) out[k] = a[k] + (b[k] - a[k]) * t;
  out.mouth = t < 0.5 ? a.mouth : b.mouth;
  out.eyes = t < 0.5 ? a.eyes : b.eyes;
  return out;
}

/** Weighted blend of several poses (weights need not sum to 1). */
export function blendPoses(items: [SingerPose, number][]): SingerPose {
  const total = items.reduce((s, [, w]) => s + w, 0) || 1;
  const out = { ...items[0][0] } as SingerPose;
  for (const k of JOINT_NAMES) out[k] = items.reduce((s, [p, w]) => s + p[k] * w, 0) / total;
  const top = items.reduce((m, it) => (it[1] > m[1] ? it : m), items[0]);
  out.mouth = top[0].mouth;
  out.eyes = top[0].eyes;
  return out;
}

/** Adds joint offsets to a pose. */
export function offsetPose(p: SingerPose, d: Partial<SingerJoints>): SingerPose {
  const out = { ...p };
  for (const k of Object.keys(d) as (keyof SingerJoints)[]) out[k] += d[k] ?? 0;
  return out;
}

// ---------------------------------------------------------------- easing

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const smoothstep = (a: number, b: number, x: number) => smooth((x - a) / (b - a));
const frac = (x: number) => x - Math.floor(x);
const mod = (x: number, m: number) => ((x % m) + m) % m;
export const easeInOut = smooth;

// ---------------------------------------------------------------- dance moves

export const DANCE_MOVES = ['bounce', 'sway', 'wave', 'clap', 'jump', 'point', 'pump', 'shrug', 'serenade'] as const;
export type DanceMove = (typeof DANCE_MOVES)[number];

/**
 * Pose for a looping dance move. `beat` is a continuous beat count (beat 0 is a
 * downbeat; integer values land on the beat). Moves loop every 1, 2 or 4 beats.
 */
export function danceMove(name: DanceMove, beat: number): SingerPose {
  const f = frac(beat);
  const s = Math.sin(Math.PI * beat); // 2-beat side-to-side
  const lag = Math.sin(Math.PI * (beat - 0.35)); // trailing hair and skirt
  const up = 0.5 - 0.5 * Math.cos(2 * Math.PI * beat); // 0 on the beat, 1 between
  switch (name) {
    case 'bounce':
      return offsetPose(BASE, {
        bob: -3 + 6 * up, head: 5 * s, hair: -7 * lag, skirt: -4 * lag, lean: 2 * s,
        shoulderL: 14 + 10 * Math.max(0, s), elbowL: -30 - 25 * up,
        shoulderR: 14 + 10 * Math.max(0, -s), elbowR: -30 - 25 * up,
        hipL: 3 * Math.max(0, s), hipR: 3 * Math.max(0, -s), flare: 0.15 * up,
      });
    case 'sway': {
      const p = lerpPose(POSES.swayLeft, POSES.swayRight, smooth((s + 1) / 2));
      p.hair = -10 * lag;
      p.skirt = -6 * lag;
      p.bob = 2 * Math.abs(Math.cos(Math.PI * beat));
      return p;
    }
    case 'wave':
      return offsetPose(POSES.armsUp, {
        lean: 7 * s, head: 7 * s, hair: -12 * lag, skirt: -6 * lag, sway: -3 * s,
        shoulderL: -22 * s, elbowL: 8 * s, shoulderR: 22 * s, elbowR: -8 * s,
        bob: -3 + 3 * up, hipL: 4 * Math.max(0, -s), hipR: 4 * Math.max(0, s),
      });
    case 'clap': {
      // Claps land on beats 2 and 4 (odd beat indices).
      const k = mod(beat, 2);
      const c = 1 - smoothstep(0, 0.45, Math.abs(k - 1));
      const open = offsetPose(POSES.clap, { elbowL: 40, elbowR: 40, shoulderL: 8, shoulderR: 8 });
      const p = lerpPose(open, POSES.clap, c);
      p.bob = -2 + 4 * up;
      p.head = 4 * s;
      p.hair = -5 * lag;
      p.mouth = c > 0.7 ? 'ee' : 'smile';
      return p;
    }
    case 'jump': {
      // Crouch, take off, land: one jump every two beats, airborne over the beat.
      const k = mod(beat, 2);
      if (k < 0.4) return lerpPose(POSES.idle, POSES.crouch, smooth(k / 0.4));
      if (k > 1.6) return lerpPose(POSES.crouch, POSES.idle, smooth((k - 1.6) / 0.4));
      const a = (k - 0.4) / 1.2;
      const h = Math.sin(Math.PI * a);
      const p = lerpPose(POSES.crouch, POSES.jump, Math.sqrt(h));
      p.bob = -8 + 34 * h;
      p.hair = 10 * (a - 0.5);
      p.mouth = h > 0.4 ? 'ah' : 'small';
      p.eyes = h > 0.4 ? 'happy' : 'open';
      return p;
    }
    case 'point': {
      // Disco point: up-right on even beats, down-left across the body on odd beats.
      const k = mod(beat, 2);
      const t = k < 1 ? smoothstep(0, 0.22, k) : 1 - smoothstep(1, 1.22, k);
      const low = offsetPose(POSES.point, { shoulderR: -158, elbowR: -10, lean: 10, head: 12, sway: -6, hipR: -10, hipL: 10 });
      const p = lerpPose(POSES.point, low, 1 - t);
      p.bob = -2 + 3 * up;
      p.hair = -8 * lag;
      p.mouth = t > 0.5 ? 'ee' : 'smile';
      return p;
    }
    case 'pump': {
      const u = 1 - smoothstep(0, 0.55, f);
      const p = offsetPose(POSES.cheer, {
        shoulderR: -45 * (1 - u), elbowR: -70 * (1 - u), bob: -2 + 5 * u, head: -4 * u,
        hair: -4 * u, flare: 0.2 * u,
      });
      p.mouth = u > 0.5 ? 'ah' : 'smile';
      return p;
    }
    case 'shrug': {
      const k = mod(beat, 2);
      const t = smoothstep(0, 0.3, k) * (1 - smoothstep(1.2, 1.8, k));
      const p = lerpPose(POSES.idle, POSES.shrug, t);
      p.mouth = t > 0.5 ? 'small' : 'smile';
      return p;
    }
    case 'serenade': {
      // Half-time: one gentle sway every four beats.
      const h = Math.sin((Math.PI * beat) / 2);
      const hl = Math.sin((Math.PI * (beat - 0.6)) / 2);
      return offsetPose(POSES.serenade, {
        lean: 4 * h, head: 6 * h, shoulderR: 10 * h, elbowR: 8 * h, hair: -8 * hl, skirt: -5 * hl,
        sway: -2 * h, bob: 1.5 * Math.cos(Math.PI * beat),
      });
    }
  }
}

// ---------------------------------------------------------------- mouth and eyes

/**
 * Crude lip-sync: a mouth shape for time t while singing. One syllable per
 * 1/`syllablesPerSec` seconds (the song is ~one syllable per beat, about 2.1/s
 * at 125 BPM). `intensity` 0 gives a closed smile, 1 gives big open vowels.
 */
export function mouthForSinging(t: number, intensity = 1, syllablesPerSec = 2.08, seed = 0): MouthShape {
  if (intensity <= 0.02) return 'smile';
  const pos = t * syllablesPerSec;
  const syl = Math.floor(pos);
  const f = pos - syl;
  if (f > 0.78) return hash01(syl, seed, 3) < 0.5 ? 'closed' : 'small';
  const r = hash01(syl, seed, 1);
  if (hash01(syl, seed, 2) > intensity) return f < 0.4 ? 'small' : 'closed';
  const vowel: MouthShape = r < 0.38 ? 'ah' : r < 0.6 ? 'ee' : r < 0.8 ? 'oo' : 'small';
  // Big vowels open in two steps: small first, then full.
  return f < 0.14 && vowel !== 'small' ? 'small' : vowel;
}

/** Shout shape for a call like "THE CRAB!": wide open on the hit, closing after. */
export function mouthForShout(sinceHit: number): MouthShape {
  if (sinceHit < 0) return 'smile';
  if (sinceHit < 0.05) return 'small';
  if (sinceHit < 0.32) return 'ah';
  if (sinceHit < 0.42) return 'small';
  return 'smile';
}

/** Adds occasional blinks to open eyes. Deterministic in t. */
export function eyesWithBlink(eyes: EyeState, t: number, seed = 0): EyeState {
  if (eyes !== 'open') return eyes;
  const period = 3.1;
  const tt = t + seed * 1.37;
  const i = Math.floor(tt / period);
  const at = hash01(i, seed, 77) * (period - 0.3);
  const local = tt - i * period;
  return local > at && local < at + 0.13 ? 'closed' : 'open';
}

// ---------------------------------------------------------------- paper jitter

/** Max jitter per joint for the paper stop-motion wobble. */
export const SINGER_JITTER: Partial<Record<keyof SingerJoints, number>> = {
  bob: 0.7, sway: 0.6, lean: 1.0, head: 1.6, hair: 1.8, skirt: 1.4,
  shoulderL: 1.8, elbowL: 2.0, wristL: 2.5, shoulderR: 1.8, elbowR: 2.0, wristR: 2.5,
  hipL: 0.8, kneeL: 1.0, hipR: 0.8, kneeR: 1.0,
};

/** Jitters a pose for the paper frame that contains time t. */
export function paperPose(p: SingerPose, t: number, seed = 0, amount = 1, fps = PAPER_FPS): SingerPose {
  return jitterNumbers(p, frameOf(t, fps), seed, SINGER_JITTER, amount);
}
