// The two places the camera can be, and everything that moves in them.
//
// 'stage': looking at the main stage over the backs of the crowd.
// 'crowd': the reverse angle, from the stage looking out at the crowd (the
//          scenery is mirrored and the stage hidden), with Clawdia held aloft.
//
// World units are a fixed 1920 x 1080 frame; the camera zooms into it.
// Everything is a pure function of the stepped beat `gb` and time `ts`.

import { isGL, type GLRecorder } from '../gl/recorder';
import { drawBackdropSteps, drawDiscoBallLayer, drawForeground, drawLightsOverlay, stageSpot, crowdArea, layout, type SceneView } from '../scenery';
import {
  drawSinger, danceMove, paperPose, eyesWithBlink, offsetPose, lerpPose, POSES,
  type SingerPose, type Lighting, hash01,
} from '../singer';
import {
  makeFan, fanMove, lerpFan, jitterFan, drawFan, fanHandPos, FAN_HEIGHT,
  type FanLook, type FanMove, type FanPose,
} from '../crowd/fan';
import { drawClawdia, CLAWDIA_REST, type ClawdiaPose } from '../props/clawdia';
import { drawDrone, drawDroneBeam, DRONE_IDLE, type DronePose } from '../props/drone';
import { drawPeacock, drawPhoto, drawBanner } from '../props/extras';
import { vocalAt, type VocalState } from './vocals';
import { keyAt, inRange, type Song, type SingerMove } from './song';

export const WORLD_W = 1920;
export const WORLD_H = 1080;
export type SceneId = 'stage' | 'crowd';

export interface Cam { x: number; y: number; z: number }

export interface FrameInfo {
  gb: number;     // stepped global beat
  ts: number;     // stepped time (s)
  frame: number;  // stop-motion frame id (for jitter)
  pulse: number;  // beat pulse 0..1
}

// ---------------------------------------------------------------- helpers

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const up = (gb: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * gb);

function seg<T>(list: [number, T][], gb: number): { cur: T; prev: T; since: number } {
  let i = 0;
  while (i + 1 < list.length && gb >= list[i + 1][0]) i++;
  return { cur: list[i][1], prev: list[Math.max(0, i - 1)][1], since: gb - list[i][0] };
}

/** Per-frame state shared by everything drawn in it. */
interface St {
  song: Song;
  gb: number;
  ts: number;
  frame: number;
  voc: VocalState;
  day: number;
  energy: number;
  red: number;
  barColor: string;
}

const STAGE_COLOURS = ['#ff4fd8', '#4fd8ff', '#ffb347', '#7dff6a', '#b36bff', '#ff5a5a'];

function stateAt(song: Song, fi: FrameInfo): St {
  const gb = fi.gb;
  const day = keyAt(song.keys.dayness, gb);
  const energy = keyAt(song.keys.energy, gb);
  let red = 0;
  for (const r of song.ev.red) if (gb >= r[0] && gb < r[1]) red = Math.max(red, 0.55 + 0.45 * Math.exp(-((gb % 1) + 1) % 1 * 4));
  return {
    song, gb, ts: fi.ts, frame: fi.frame, voc: vocalAt(song.vocals, gb), day, energy, red,
    barColor: red > 0 ? '#ff3030' : STAGE_COLOURS[Math.floor(gb / 4 + 1000) % STAGE_COLOURS.length],
  };
}

/** Puppet lighting: night darkens, stage light tints. `lit` is how much the stage light reaches them. */
function lighting(st: St, lit: number): Lighting {
  const night = 1 - st.day;
  return {
    dayness: st.day + night * lit * (0.45 + 0.25 * st.energy),
    tint: st.barColor,
    tintAmount: Math.min(0.6, night * lit * (0.25 + 0.3 * st.energy) + st.red * 0.35),
  };
}

// ---------------------------------------------------------------- the singer

function singerMove(m: SingerMove, gb: number): SingerPose {
  if (m === 'jump') return danceMove('jump', gb + 1);
  if (m === 'still') return { ...POSES.idle, mouth: 'smile' };
  if (m === 'look') {
    const side = Math.floor(gb) % 2 === 0 ? 1 : -1;
    const t = side * (2 * smooth((((gb % 1) + 1) % 1) / 0.35) - 1);
    return offsetPose(POSES.idle, {
      shoulderR: 150, elbowR: 112, wristR: 20, shoulderL: 30, elbowL: -60,
      head: 12 * t, lean: 5 * t, sway: 4 * t, hair: -8 * t, skirt: -4 * t, bob: 2 * up(gb),
    });
  }
  if (m === 'lookUp') {
    const p = danceMove('point', gb);
    return { ...p, head: -14, lean: -4 };
  }
  return danceMove(m, gb);
}

function singerPose(st: St): SingerPose {
  const s = seg(st.song.singer, st.gb);
  const a = singerMove(s.prev, st.gb), b = singerMove(s.cur, st.gb);
  let p = s.since < 0.3 ? lerpPose(a, b, smooth(s.since / 0.3)) : b;
  p = { ...p, mouth: st.voc.mouth ?? (p.mouth === 'ah' || p.mouth === 'ee' ? 'smile' : p.mouth) };
  if (p.eyes === 'open') p.eyes = eyesWithBlink('open', st.ts, 3);
  return paperPose(p, st.frame / 48, 11, 1, 12);
}

const SINGER_SCALE = 0.9;
const singerSpot = () => stageSpot(WORLD_W, WORLD_H);

// ---------------------------------------------------------------- the crowd

type Role = 'crowd' | 'superfan' | 'steward' | 'bearer' | 'card' | 'friend';
interface Fan { x: number; y: number; s: number; look: FanLook; seed: number; phase: number; role: Role; rank: number; rank2: number }

// Most of the crowd comes from the character creator; the story presets are mixed in.
const ARCH_MIX: [number, string][] = [[0.72, 'random'], [0.79, 'bucket'], [0.86, 'glitter'], [0.93, 'beard'], [0.965, 'claws'], [1, 'steward']];

function mk(x: number, y: number, s: number, arch: string, seed: number, role: Role, tweak?: Partial<FanLook>): Fan {
  const look = { ...makeFan(arch, seed), ...tweak };
  // Phones are an occasional thing, not the default.
  if (look.prop === 'phone' && role === 'crowd' && hash01(seed, 6, 7) > 0.3) look.prop = 'none';
  return { x, y, s, look, seed, phase: hash01(seed, 5, 7), role, rank: hash01(seed, 77, 1), rank2: hash01(seed, 78, 1) };
}

function rowFans(y: number, s: number, n: number, seed: number, skip?: (x: number) => boolean): Fan[] {
  const out: Fan[] = [];
  const x0 = -40, step = (WORLD_W + 80) / n;
  for (let i = 0; i < n; i++) {
    const sd = seed * 100 + i;
    const x = x0 + step * (i + 0.5) + (hash01(sd, 2, 7) - 0.5) * step * 0.6;
    if (skip?.(x)) continue;
    const r = hash01(sd, 1, 31);
    const arch = ARCH_MIX.find(([p]) => r < p)![1];
    out.push(mk(x, y + (hash01(sd, 3, 7) - 0.5) * 16, s * (0.94 + 0.1 * hash01(sd, 4, 7)), arch, sd, arch === 'steward' ? 'steward' : 'crowd'));
  }
  return out;
}

// Stage scene: backs of the crowd. Clawdia is held up on the right.
const STAGE_CLAW = { x: 1470, s: 0.55 };
const CA = crowdArea(WORLD_W, WORLD_H);
const stageRowY = (r: number) => CA.top + 10 + r * ((CA.bottom - CA.top - 10) / 5);
const stageRowS = (y: number) => CA.scaleAt(y) * 270 / FAN_HEIGHT;
const stageCrowd: Fan[] = (() => {
  const fans: Fan[] = [];
  for (let r = 0; r < 6; r++) {
    const y = stageRowY(r), s = stageRowS(y);
    fans.push(...rowFans(y, s, Math.round(WORLD_W / (78 * s)), 10 + r, r === 1 ? x => Math.abs(x - STAGE_CLAW.x) < 60 : undefined));
  }
  const y1 = stageRowY(1), s1 = stageRowS(y1);
  fans.push(mk(STAGE_CLAW.x - 26, y1, s1, 'beard', 901, 'bearer'));
  fans.push(mk(STAGE_CLAW.x + 30, y1 + 4, s1, 'bucket', 902, 'bearer', { prop: 'none' }));
  const y4 = stageRowY(4) - 28, s4 = stageRowS(y4);
  fans.push(mk(640, y4, s4, 'claws', 801, 'superfan'));
  fans.push(mk(1290, y4 + 6, s4, 'claws', 802, 'superfan', { hairStyle: 'bun', top: '#d62828' }));
  return fans.sort((a, b) => a.y - b.y);
})();

// Crowd scene: faces. Clawdia is held up centre-right, the Crab Team at the front.
const CROWD_CLAW = { x: 1210, s: 1 };
const crowdPersp = (y: number) => 0.42 + (y - 690) / 470 * 0.98;
const PEACOCK = { x: 380, y: 610, s: 0.62 };
const BANNER = { x: 798, y: 720, s: 1.05 };
const crowdCrowd: Fan[] = (() => {
  const fans: Fan[] = [];
  [700, 770, 845, 925, 1010].forEach((y, r) => {
    const s = crowdPersp(y);
    const skip = (x: number) => r === 3 && Math.abs(x - CROWD_CLAW.x) < 80 * s;
    fans.push(...rowFans(y, s, Math.round(WORLD_W / (80 * s)), 40 + r, skip));
  });
  const yb = 925, sb = crowdPersp(yb);
  fans.push(mk(CROWD_CLAW.x - 50, yb, sb, 'beard', 911, 'bearer'));
  fans.push(mk(CROWD_CLAW.x + 52, yb + 6, sb, 'glitter', 912, 'bearer', { prop: 'none' }));
  fans.push(mk(690, 1105, crowdPersp(1105), 'claws', 801, 'superfan'));
  fans.push(mk(905, 1125, crowdPersp(1125), 'claws', 802, 'superfan', { hairStyle: 'bun', top: '#d62828' }));
  fans.push(mk(1065, 1075, crowdPersp(1075), 'glitter', 803, 'card', { prop: 'card', glasses: 'none', hairStyle: 'bob', hair: '#2b1d14', top: '#3bb273', top2: '#ffd166' }));
  fans.push(mk(1490, 1140, crowdPersp(1140), 'bucket', 804, 'friend', { prop: 'pint' }));
  fans.push(mk(1660, 1128, crowdPersp(1128), 'bucket', 805, 'friend', { prop: 'pint', hatColor: '#3d5a80', top: '#e94f37' }));
  fans.push(mk(1860, 1150, crowdPersp(1150), 'beard', 806, 'crowd'));
  fans.push(mk(470, 1140, crowdPersp(1140), 'glitter', 807, 'crowd'));
  fans.push(mk(250, 1100, crowdPersp(1100), 'steward', 808, 'steward'));
  fans.push(mk(40, 1150, crowdPersp(1150), 'bucket', 809, 'crowd'));
  return fans.sort((a, b) => a.y - b.y);
})();

const STICKABLE = new Set<FanMove>(['sway', 'bounce', 'armsUp', 'singalong', 'jump', 'slow', 'clap']);

function fanPose(f: Fan, st: St, facing: 'front' | 'back'): { pose: FanPose; look: FanLook } {
  const { gb, voc, song } = st;
  let look = f.look;
  const s = seg(song.crowd, gb);
  const sticks = keyAt(song.keys.sticks, gb);
  const team = keyAt(song.keys.team, gb);
  // In the stage view, keep the sightline to the singer clear of crabs on sticks.
  const stick = f.role === 'crowd' && f.rank < sticks && (facing === 'front' || Math.abs(f.x - 960) > 230);
  const phones = inRange(song.ev.phones, gb);
  const banner = inRange(song.ev.banner, gb);
  const heart = inRange(song.ev.heart, gb);
  const remap = (m: FanMove): FanMove => {
    if (phones && f.role === 'crowd' && !stick) return 'phone';
    if (heart && m === 'heart' && f.rank2 > 0.75) return 'sway';
    if (stick && STICKABLE.has(m)) return 'stick';
    const r = hash01(f.seed, 9, 3);
    if (m === 'gaze' && r < 0.35) return 'sway';
    if (m === 'jump' && r < 0.3) return 'armsUp';
    if (m === 'bounce' && r < 0.3) return 'clap';
    if (m === 'look' && r < 0.15) return 'bounce';
    return m;
  };
  let p: FanPose;
  if (f.role === 'steward') p = fanMove(s.cur === 'still' || s.cur === 'slow' ? 'still' : 'hips', gb, f.phase, f.seed);
  else if (f.role === 'bearer') p = fanMove('hold', gb, f.phase * 0.2, f.seed);
  else if (f.role === 'card' && gb >= song.ev.crabRise + 1 && gb < song.ev.crabRise + 10) p = fanMove('card', gb, 0, f.seed);
  else if (f.role === 'superfan' && banner) p = fanMove('hold', gb, 0, f.seed);
  else {
    const a = fanMove(remap(s.prev), gb, f.phase, f.seed);
    const b = fanMove(remap(s.cur), gb, f.phase, f.seed);
    p = s.since < 0.3 ? lerpFan(a, b, smooth(s.since / 0.3)) : b;
    if (f.role === 'friend' && (s.cur === 'still' || s.cur === 'slow')) p = fanMove('still', gb, 0, f.seed);
    if (f.role === 'superfan' && !voc.crowd && gb < 47.5 && gb > 13) p = fanMove('pump', gb, f.phase, f.seed);
  }
  const shouting = voc.crowd && (f.role === 'superfan' || (f.rank2 < team && f.role !== 'steward' && f.role !== 'bearer'));
  if (shouting) {
    if (f.role === 'superfan' && !banner) p = fanMove('cheer', gb, 0, f.seed);
    p.mouth = 'shout'; p.eyes = 'happy';
  } else if (voc.crowd && facing === 'front' && f.role !== 'steward') {
    // Not shouting (yet): glance at the ones who are.
    p.look = f.x < 800 ? 0.8 : -0.8; p.eyes = 'wide'; p.mouth = 'oo';
  }
  if (voc.phrase?.kind === 'along' && f.role !== 'steward') p.mouth = Math.floor(gb * 2) % 2 ? 'grin' : 'shout';
  // Fans who have joined the Crab Team wear the claws.
  if (f.role === 'crowd' && f.rank2 < team * 0.35 && look.hat !== 'claws') look = { ...look, hat: 'claws', hatColor: '#e63946' };
  if (f.role === 'card' && gb >= song.ev.crabRise + 12) look = { ...look, prop: 'none' };
  if (stick && p.shoulderR > 120) look = { ...look, prop: 'crab' };
  else if (phones && f.role === 'crowd' && !stick) look = { ...look, prop: 'phone' };
  else if (look.prop === 'phone' && p.shoulderR < 100) look = { ...look, prop: 'none' };
  return { pose: jitterFan(p, st.frame, f.seed), look };
}

// ---------------------------------------------------------------- Clawdia

function crabScale(st: St): number {
  let s = keyAt(st.song.keys.crab, st.gb);
  if (st.song.ev.tall && inRange(st.song.ev.tall, st.gb)) s *= 1 + 0.9 * smooth((st.gb - st.song.ev.tall[0]) / 1.5);
  return s;
}

function clawdiaPose(st: St, scanned: boolean): ClawdiaPose {
  const { gb, voc } = st;
  const hit = Math.exp(-Math.max(0, voc.sinceHit) * 2.2);
  const chorusy = voc.phrase?.kind === 'shout' || voc.phrase?.kind === 'along';
  const p: ClawdiaPose = { ...CLAWDIA_REST };
  p.clawOpen = 0.25 + 0.2 * up(gb) + (voc.sinceHit < 4 ? 0.6 * hit : 0);
  p.clawUp = chorusy ? 0.75 + 0.25 * hit : 0.3 + 0.15 * up(gb / 2);
  p.legs = gb * Math.PI;
  p.tilt = 4 * Math.sin(Math.PI * gb / 2);
  if (scanned) { p.lookY = -1; p.lookX = 0.3; p.tilt *= 0.3; }
  else { p.lookX = 0.5 * Math.sin(gb * 0.7); p.lookY = 0.3; }
  return p;
}

const clawdiaBob = (gb: number) => -10 * up(gb);

/** Where Clawdia's body is in a scene (she rises into view at the start of verse 1). */
function clawdiaAt(scene: SceneId, st: St): { x: number; y: number; s: number; vis: boolean } {
  const base = scene === 'stage' ? STAGE_CLAW : CROWD_CLAW;
  const k = crabScale(st);
  const s = base.s * k;
  const rise = smooth((st.gb - st.song.ev.crabRise) / 2.5);
  const handsY = scene === 'stage' ? 650 : 610;
  const y = handsY - 160 * s + (1 - rise) * 500 * base.s + clawdiaBob(st.gb) * s;
  return { x: base.x, y, s, vis: rise > 0 };
}

function clawLight(st: St, lit: number): Lighting {
  return lighting(st, lit);
}

/** "The crab is pink, or so they say": she is repainted for the line (a stop-motion swap). */
const isPink = (st: St) => !!st.song.ev.pink && st.gb >= st.song.ev.pink[0] + 0.5 && st.gb < st.song.ev.pink[1];

// The giant crab on the stage (final choruses).
function giantAt(st: St): { x: number; y: number; s: number; g: number } {
  const g = smooth(keyAt(st.song.keys.giant, st.gb));
  const L = layout(WORLD_W, WORLD_H);
  return { x: 960, y: L.deckTopY - 150 + (1 - g) * 560 + 10 * up(st.gb), s: 2.3, g };
}

// ---------------------------------------------------------------- drones

interface DroneState { x: number; y: number; s: number; pose: DronePose; visible: boolean }

function drones(scene: SceneId, st: St): DroneState[] {
  const { gb } = st;
  const c = clawdiaAt(scene, st);
  const k = scene === 'stage' ? 0.55 : 1;
  const out: DroneState[] = [];
  const visit = st.song.ev.drones.find(v => gb >= v.in - 1 && gb < v.out + 5);
  for (let i = 0; i < 2; i++) {
    if (!visit) { out.push({ x: 0, y: 0, s: k, pose: DRONE_IDLE, visible: false }); continue; }
    const hx = c.x + (i ? 170 : -150) * k, hy = 230 * (scene === 'stage' ? 0.9 : 1) + (i ? 30 : 0);
    const enter = smooth((gb - visit.in - i * 0.5) / 4);
    const leave = smooth((gb - visit.out - i * 0.5) / 3.5);
    if (enter <= 0 || leave >= 1) { out.push({ x: 0, y: 0, s: k, pose: DRONE_IDLE, visible: false }); continue; }
    let x = lerp(WORLD_W + 200, hx, enter), y = lerp(-150, hy, enter);
    x = lerp(x, -250, leave); y = lerp(y, -200, leave);
    y += 8 * k * Math.sin(Math.PI * gb + i);
    const dx = c.x - x, dy = c.y - y;
    const pose: DronePose = { ...DRONE_IDLE, tilt: (1 - enter) * -18 + leave * -14, beamLen: Math.hypot(dx, dy) / k + 30 };
    pose.beamAngle = Math.atan2(-dx, dy) * 180 / Math.PI;
    if (gb >= visit.in + 6 && gb < (visit.blank?.[0] ?? visit.tick?.[0] ?? visit.out)) pose.display = 'scan';
    visit.scans.forEach((b0, j) => {
      if (j === 0 && i === 1 && visit.scans.length > 1) return;
      const t = (gb - b0 + 0.5) / 1.4;
      if (t > 0 && t < 1) { pose.beam = Math.max(pose.beam, Math.sin(Math.PI * t)); pose.scan = t; pose.beamAngle += (t - 0.5) * 16; }
    });
    if (visit.blank && gb >= visit.blank[0] && gb < visit.blank[1]) { pose.display = 'blank'; pose.tilt = 13 * Math.sin(2 * Math.PI * (gb - visit.blank[0])); }
    if (visit.tick && gb >= visit.tick[0] && gb < visit.tick[1]) { pose.display = 'tick'; pose.tilt = 8 * Math.sin(Math.PI * (gb - visit.tick[0])); }
    out.push({ x, y, s: k, pose, visible: true });
  }
  return out;
}

const scannedNow = (st: St) => st.song.ev.drones.some(v => v.scans.some(b => st.gb > b - 1 && st.gb < b + 1.5));

// ---------------------------------------------------------------- photos

function drawPhotos(ctx: CanvasRenderingContext2D, st: St, light: Lighting) {
  const r = st.song.ev.photos;
  if (!r || st.gb < r[0] || st.gb >= r[1] + 2) return;
  const T = (st.gb - r[0]) / (r[1] - r[0]);
  for (let i = 0; i < 9; i++) {
    const t = clamp01(T * 1.3 - i * 0.04);
    if (t <= 0) continue;
    const x0 = 200 + i * 190 + 40 * hash01(i, 2), y0 = 760;
    const x1 = 960 + (i - 4) * 50, y1 = 120 + 40 * hash01(i, 3);
    const x = lerp(x0, x1, smooth(t)), y = lerp(y0, y1, t) - Math.sin(Math.PI * t) * 120;
    const s = lerp(0.9, 0.12, smooth(t * 1.1));
    drawPhoto(ctx, x, y, s, (hash01(i, 4) - 0.5) * 0.8 + t * 2 * (i % 2 ? 1 : -1), i, light);
  }
}

// ---------------------------------------------------------------- for other pages

/**
 * What the video's cast is doing at a frame, for pages that stage them their own way (the rhythm
 * game draws the singer, Clawdia and the giant crab in its own scene, in step with the video).
 */
export function castAt(song: Song, fi: FrameInfo) {
  const st = stateAt(song, fi);
  return {
    singer: singerPose(st),
    singerLight: lighting(st, 0.9),
    crowdLight: lighting(st, 0.3),
    clawdia: { ...clawdiaPose(st, scannedNow(st)), paint: isPink(st) ? 'pink' : 'red' } as ClawdiaPose,
    clawdiaScale: crabScale(st),
    clawLight: lighting(st, 0.4),
    giant: giantAt(st),
    giantLight: lighting(st, 0.85),
    day: st.day, energy: st.energy, red: st.red, barColor: st.barColor, voc: st.voc,
  };
}
export type Cast = ReturnType<typeof castAt>;

// ---------------------------------------------------------------- anchors for the camera

/** Named world points the shot list can aim at. Some depend on the song (moving things). */
export function anchor(name: string, song: Song, gb: number): [number, number] {
  const st = stateAt(song, { gb, ts: 0, frame: 0, pulse: 0 });
  const sp = singerSpot();
  switch (name) {
    case 'singer': return [sp.x, sp.y - 135 * SINGER_SCALE];
    case 'singerFace': return [sp.x, sp.y - 245 * SINGER_SCALE];
    case 'stage': return [sp.x, sp.y - 150];
    case 'giant': { const g = giantAt(st); return [g.x, Math.min(g.y, 600) - 40]; }
    case 'clawdiaStage': { const c = clawdiaAt('stage', st); return [c.x, c.y]; }
    case 'clawdia': { const c = clawdiaAt('crowd', st); return [c.x, c.y]; }
    case 'drone0': case 'drone1': {
      const d = drones('crowd', st)[name === 'drone0' ? 0 : 1];
      return d.visible ? [d.x, d.y] : [CROWD_CLAW.x, 260];
    }
    case 'drones': {
      const v = drones('crowd', st).filter(x => x.visible);
      if (!v.length) return [CROWD_CLAW.x, 300];
      return [v.reduce((a, b) => a + b.x, 0) / v.length, v.reduce((a, b) => a + b.y, 0) / v.length];
    }
    case 'card': {
      const f = crowdCrowd.find(x => x.role === 'card')!;
      const [hx, hy] = fanHandPos(f.x, f.y, f.s, f.look, fanMove('card', gb, 0, f.seed), 1);
      return [hx, hy - 40 * f.s];
    }
    case 'superfans': {
      const a = crowdCrowd.filter(x => x.role === 'superfan');
      return [(a[0].x + a[1].x) / 2, a[0].y - 250 * a[0].s];
    }
    case 'superfansBack': {
      const a = stageCrowd.filter(x => x.role === 'superfan');
      return [(a[0].x + a[1].x) / 2, a[0].y - 230 * a[0].s];
    }
    case 'friends': {
      const a = crowdCrowd.filter(x => x.role === 'friend');
      return [(a[0].x + a[1].x) / 2, a[0].y - 240 * a[0].s];
    }
    case 'steward': { const f = crowdCrowd.find(x => x.role === 'steward' && x.seed === 808)!; return [f.x + 60, f.y - 250 * f.s]; }
    case 'peacock': return [PEACOCK.x + 10, PEACOCK.y - 110 * PEACOCK.s];
    case 'banner': return [BANNER.x, BANNER.y];
    case 'photos': return [960, 420];
    case 'sticks': return [560, 720];
    default: return [WORLD_W / 2, WORLD_H / 2];
  }
}


// ---------------------------------------------------------------- crowd batching
// Small figures are drawn without per-piece shadows into an offscreen layer, a row
// at a time, and each row gets one paper drop shadow. Close-up figures are drawn
// directly with full shadows. Only the strip of screen a row can reach (a flag held
// up, to the feet) is stamped and cleared: full-screen copies with a blurred shadow,
// one per row, were most of the cost on slow devices.

const batch = (() => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d')! }; })();

class Rows {
  private open = false;
  private rowY = -1e9;
  private rowS = 1;
  /** World-y extent of the open row's figures. */
  private top = Infinity;
  private bottom = -Infinity;
  /** Rows stamped so far (a caller drawing in slices can stop after each). */
  flushes = 0;
  /** With WebGL a row is a GPU shadow group: the same one soft shadow, without the batch canvas. */
  private gl: boolean;
  constructor(private ctx: CanvasRenderingContext2D, private vp: Viewport, private K: number, private m: DOMMatrix, private day: number) {
    this.gl = isGL(ctx);
    if (this.gl) return;
    if (batch.c.width !== vp.cw || batch.c.height !== vp.ch) { batch.c.width = vp.cw; batch.c.height = vp.ch; }
    batch.x.setTransform(1, 0, 0, 1, 0, 0);
    batch.x.clearRect(0, 0, vp.cw, vp.ch);
  }
  /** Context to draw a small figure at feet-y `y` into (starts a new row when y moves on). */
  small(y: number, s: number): CanvasRenderingContext2D {
    if (this.open && Math.abs(y - this.rowY) > 24) this.flush();
    if (this.gl) {
      if (!this.open) {
        const px = this.K * s, a = 0.3 + 0.25 * (1 - this.day);
        (this.ctx as GLRecorder & CanvasRenderingContext2D).beginShadowGroup(this.day > 0.5 ? `rgba(70,40,20,${a})` : `rgba(5,5,25,${a})`, Math.max(1, 4 * px), 1.6 * px, 2.6 * px);
        this.open = true; this.rowY = y; this.rowS = s;
      }
      return this.ctx;
    }
    if (!this.open) {
      batch.x.setTransform(this.m);
      this.open = true; this.rowY = y; this.rowS = s;
    }
    // Feet up past a flag held high by the tallest people.
    this.top = Math.min(this.top, y - 600 * s);
    this.bottom = Math.max(this.bottom, y + 30 * s);
    return batch.x;
  }
  flush() {
    if (!this.open) return;
    if (this.gl) {
      (this.ctx as GLRecorder & CanvasRenderingContext2D).endShadowGroup();
      this.open = false;
      this.flushes++;
      return;
    }
    const { m } = this;
    const y0 = Math.max(0, Math.floor(m.d * this.top + m.f) - 2), y1 = Math.min(this.vp.ch, Math.ceil(m.d * this.bottom + m.f) + 2);
    if (y1 > y0) {
      const c = this.ctx;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      const px = this.K * this.rowS;
      const a = 0.3 + 0.25 * (1 - this.day);
      c.shadowColor = this.day > 0.5 ? `rgba(70,40,20,${a})` : `rgba(5,5,25,${a})`;
      c.shadowBlur = Math.max(1, 4 * px);
      c.shadowOffsetX = 1.6 * px;
      c.shadowOffsetY = 2.6 * px;
      c.drawImage(batch.c, 0, y0, this.vp.cw, y1 - y0, 0, y0, this.vp.cw, y1 - y0);
      c.restore();
      batch.x.setTransform(1, 0, 0, 1, 0, 0);
      batch.x.clearRect(0, y0, this.vp.cw, y1 - y0);
    }
    this.open = false;
    this.top = Infinity; this.bottom = -Infinity;
    this.flushes++;
  }
}

// ---------------------------------------------------------------- rendering

export interface Viewport { cw: number; ch: number }

export function cameraMatrix(vp: Viewport, cam: Cam): { K: number; cx: number; cy: number } {
  const k = Math.max(vp.cw / WORLD_W, vp.ch / WORLD_H);
  const K = k * Math.max(1, cam.z);
  const hw = vp.cw / (2 * K), hh = vp.ch / (2 * K);
  const cx = Math.max(hw, Math.min(WORLD_W - hw, cam.x));
  const cy = Math.max(hh, Math.min(WORLD_H - hh, cam.y));
  return { K, cx, cy };
}

export function drawWorld(ctx: CanvasRenderingContext2D, vp: Viewport, scene: SceneId, cam: Cam, fi: FrameInfo, song: Song) {
  const gen = drawWorldSteps(ctx, vp, scene, cam, fi, song);
  while (!gen.next().done) { /* all of it */ }
}

/**
 * drawWorld in slices: it yields after each backdrop layer, after the stage, and after each row of
 * the crowd, so a player drawing the next frame ahead can spread it over several display frames.
 * Nothing else may draw into `ctx` (or use the crowd batch) until it has finished.
 */
export function* drawWorldSteps(ctx: CanvasRenderingContext2D, vp: Viewport, scene: SceneId, cam: Cam, fi: FrameInfo, song: Song): Generator<void> {
  const st = stateAt(song, fi);
  const { K, cx, cy } = cameraMatrix(vp, cam);
  const flip = scene === 'crowd';
  const view: SceneView = flip
    ? { scale: K, tx: vp.cw / 2 + (WORLD_W - cx) * K, ty: vp.ch / 2 - cy * K, outW: vp.cw, outH: vp.ch, flip: true }
    : { scale: K, tx: vp.cw / 2 - cx * K, ty: vp.ch / 2 - cy * K, outW: vp.cw, outH: vp.ch };
  const sp = {
    dayness: st.day, energy: st.energy, beatPulse: fi.pulse, time: fi.ts, beat: fi.gb, fps: 12, seed: 7, view,
    layers: flip ? { stage: false, lights: false } : undefined,
    // Lasers and spots are for the wide shots; calm them down in close.
    lightsAlpha: Math.max(0.22, Math.min(1, 1.3 - 0.32 * cam.z)),
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  yield* drawBackdropSteps(ctx, WORLD_W, WORLD_H, sp);
  yield;

  ctx.setTransform(K, 0, 0, K, vp.cw / 2 - cx * K, vp.ch / 2 - cy * K);
  const vis = (x: number, y: number, r: number) =>
    x + r > cx - vp.cw / (2 * K) && x - r < cx + vp.cw / (2 * K) && y + r * 0.2 > cy - vp.ch / (2 * K) && y - r * 1.2 < cy + vp.ch / (2 * K);
  const rows = new Rows(ctx, vp, K, ctx.getTransform(), st.day);
  const crowdLight = lighting(st, scene === 'crowd' ? 0.55 : 0.3);
  const scanned = scannedNow(st);
  const claw = clawdiaAt(scene, st);
  const drawClaw = () => {
    rows.flush();
    if (claw.vis) drawClawdia(ctx, claw.x, claw.y, claw.s, { ...clawdiaPose(st, scanned), paint: isPink(st) ? 'pink' : 'red' }, clawLight(st, scene === 'crowd' ? 0.55 : 0.4), fi.frame);
  };
  const ds = drones(scene, st);
  /** Stop for this slice after each finished row. */
  let flushes = 0;
  const rowDone = () => rows.flushes !== flushes && (flushes = rows.flushes, true);
  const isSmall = (s: number) => s * K < 1.6;

  if (scene === 'stage') {
    // The disco ball hangs in front of the canopy but behind the giant crab.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawDiscoBallLayer(ctx, WORLD_W, WORLD_H, sp);
    ctx.restore();
    const spot = singerSpot();
    const g = giantAt(st);
    if (g.g > 0) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, -2000, WORLD_W, layout(WORLD_W, WORLD_H).deckTopY + 2000); ctx.clip();
      const gp = clawdiaPose(st, false);
      drawClawdia(ctx, g.x, g.y, g.s, { ...gp, poles: false, clawUp: 0.5 + 0.5 * gp.clawUp, lookY: 0.6 }, lighting(st, 0.85), fi.frame);
      ctx.restore();
    }
    drawSinger(ctx, spot.x, spot.y, SINGER_SCALE, singerPose(st), { light: lighting(st, 0.9) });
    yield;
    let clawDone = false;
    for (const f of stageCrowd) {
      if (!clawDone && f.y > stageRowY(1) + 20) { drawClaw(); clawDone = true; }
      if (!vis(f.x, f.y, 300 * f.s)) continue;
      const { pose, look } = fanPose(f, st, 'back');
      const small = isSmall(f.s);
      if (!small) rows.flush();
      drawFan(small ? rows.small(f.y, f.s) : ctx, f.x, f.y, f.s, look, pose, { light: crowdLight, facing: 'back', seed: f.seed, shadow: !small, night: 1 - st.day });
      if (rowDone()) yield;
    }
    rows.flush();
    for (const d of ds) if (d.visible) { drawDroneBeam(ctx, d.x, d.y, d.s, d.pose); drawDrone(ctx, d.x, d.y, d.s, d.pose, crowdLight, fi.frame); }
  } else {
    for (const d of ds) if (d.visible) drawDroneBeam(ctx, d.x, d.y, d.s, d.pose);
    let clawDone = false, bannerDone = false;
    const banner = inRange(song.ev.banner, st.gb);
    let peaDone = false;
    for (const f of crowdCrowd) {
      if (!peaDone && f.y > 800) {
        // The peacock, perched on a fence post above the crowd.
        rows.flush();
        peaDone = true;
        const pea = song.ev.peacock;
        const open = pea ? smooth((st.gb - pea.open) / 1.5) * 0.85 + 0.15 : 0.1;
        const scream = pea && st.gb >= pea.scream && st.gb < pea.scream + 2 ? 1 - ((st.gb - pea.scream) % 1) * 0.4 : 0;
        ctx.fillStyle = '#8a6a45';
        ctx.fillRect(PEACOCK.x - 9, PEACOCK.y - 2, 18, 300);
        drawPeacock(ctx, PEACOCK.x, PEACOCK.y, PEACOCK.s, pea && st.gb > pea.open - 2 ? open : 0.1, scream, crowdLight);
      }
      if (!clawDone && f.y > 900) { drawClaw(); clawDone = true; }
      if (banner && !bannerDone && f.y > 1090) {
        rows.flush();
        const rise = smooth((st.gb - song.ev.banner![0]) / 1.5) * smooth((song.ev.banner![1] - st.gb) / 1.5);
        drawBanner(ctx, BANNER.x, BANNER.y + (1 - rise) * 500 + 4 * up(st.gb), BANNER.s, st.gb * 2, crowdLight);
        bannerDone = true;
      }
      if (!vis(f.x, f.y, 300 * f.s)) continue;
      const { pose, look } = fanPose(f, st, 'front');
      const small = isSmall(f.s);
      if (!small) rows.flush();
      drawFan(small ? rows.small(f.y, f.s) : ctx, f.x, f.y, f.s, look, pose, { light: crowdLight, facing: 'front', seed: f.seed, shadow: !small, night: 1 - st.day, screen: st.day < 0.5 ? '#dff4ff' : undefined });
      if (rowDone()) yield;
    }
    rows.flush();
    drawPhotos(ctx, st, crowdLight);
    for (const d of ds) if (d.visible) drawDrone(ctx, d.x, d.y, d.s, d.pose, crowdLight, fi.frame);
  }
  yield;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (scene === 'stage') drawLightsOverlay(ctx, WORLD_W, WORLD_H, sp, { ball: false });
  else drawCrowdLights(ctx, vp, st);
  drawForeground(ctx, WORLD_W, WORLD_H, sp);
  if (st.red > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(255,${Math.round(120 - 60 * st.red)},${Math.round(110 - 60 * st.red)},${0.2 * st.red})`;
    ctx.fillRect(0, 0, vp.cw, vp.ch);
    ctx.restore();
  }
}

/** Reverse angle at night: stage light from behind the camera sweeps across the crowd. */
function drawCrowdLights(ctx: CanvasRenderingContext2D, vp: Viewport, st: St) {
  const night = 1 - st.day;
  const a = night * (0.25 + 0.75 * st.energy);
  if (a < 0.03) return;
  const { cw, ch } = vp;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = 4 + Math.round(4 * st.energy);
  for (let i = 0; i < n; i++) {
    const col = st.red > 0 ? '#ff3030' : STAGE_COLOURS[(i + Math.floor(st.gb / 4)) % STAGE_COLOURS.length];
    const sweep = Math.sin(st.gb * Math.PI / 4 + i * 1.7) * 0.5;
    const ox = cw * (i + 0.5) / n, oy = ch * 1.05;
    const ang = -Math.PI / 2 + sweep;
    const L = ch * 1.3, wdt = 0.13;
    // Along a rotated frame (the same wedge): drawn with WebGL, each beam is one cached piece.
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, hexA(col, 0.32 * a));
    g.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(-wdt) * L, Math.sin(-wdt) * L);
    ctx.lineTo(Math.cos(wdt) * L, Math.sin(wdt) * L);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // A wash that pulses on the beat.
  ctx.fillStyle = hexA(st.barColor, 0.08 * a * (0.5 + Math.exp(-((st.gb % 1) + 1) % 1 * 4)));
  ctx.fillRect(0, 0, cw, ch);
  ctx.restore();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
