// The festival as Crab Team! sees it: the main stage over the backs of the crowd (the video's
// 'stage' angle, framed so the stage sits high and the crowd fills the rest), with the singer,
// Clawdia on her poles, the giant crab, and the lyric props (drones, peacock, banner, photos).
// The cast follows the video through castAt(); the crowd follows the video's choreography, but how
// hard it dances is up to the player (hype), and the Crab Team it recruits wears the claws.
//
// Everything here is drawn on the stepped 12 fps paper frame. The notes go on their own canvas
// on top, at full frame rate (highway.ts), and the three catchers on a third canvas above that.

import { isGL, type GLRecorder } from '../gl/recorder';
import { drawBackdropSteps, drawDiscoBallLayer, drawForeground, drawLightsOverlay, layout, crowdArea, type SceneView } from '../scenery';
import { drawSinger, danceMove, POSES, hash01, type Lighting, type SingerPose } from '../singer';
import { makeFan, fanMove, lerpFan, jitterFan, drawFan, FAN_HEIGHT, type FanLook, type FanMove, type FanPose } from '../crowd/fan';
import { drawClawdia } from '../props/clawdia';
import { drawDrone, drawDroneBeam, DRONE_IDLE, type DronePose } from '../props/drone';
import { drawPeacock, drawPhoto, drawBanner } from '../props/extras';
import { castAt, type Cast } from '../video/world';
import { inRange, type Song } from '../video/song';

const WORLD_W = 1920, WORLD_H = 1080;
/** World y at the top of the screen (when the height decides the zoom): just above the singer's crown. */
const TOP = 300;
const WL = layout(WORLD_W, WORLD_H);
const CA = crowdArea(WORLD_W, WORLD_H);
const SINGER = { x: 960, y: WL.deckTopY + 3, s: 0.9 };

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const clamp01 = (x: number) => clamp(x, 0, 1);
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const up = (gb: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * gb);

// ---------------------------------------------------------------- the view

export interface View {
  cw: number; ch: number; dpr: number;
  /** CSS px per world unit; screen = world * K + (ox, oy). */
  K: number; ox: number; oy: number;
  /** Visible world x range. */
  wx0: number; wx1: number;
  sv: SceneView;
  /** The highway: centre x, hit line, far end (at the singer's feet), lane width at the hit line, scale at the far end. */
  xC: number; hitY: number; farY: number; laneW: number; farS: number;
}

export function makeView(cw: number, ch: number, dpr: number): View {
  const K = Math.max(ch / (WORLD_H - TOP), cw / WORLD_W);
  const ox = cw / 2 - (WORLD_W / 2) * K, oy = ch - WORLD_H * K;
  const sv: SceneView = { scale: K * dpr, tx: ox * dpr, ty: oy * dpr, outW: Math.round(cw * dpr), outH: Math.round(ch * dpr) };
  const laneW = Math.min(cw * 0.3, ch * 0.22, 250);
  const hitY = ch - Math.max(64, laneW * 0.95);
  const farY = Math.min((WL.deckTopY + 14) * K + oy, hitY - ch * 0.22);
  return { cw, ch, dpr, K, ox, oy, wx0: -ox / K, wx1: (cw - ox) / K, sv, xC: cw / 2, hitY, farY, laneW, farS: 0.36 };
}

// ---------------------------------------------------------------- the crowd

interface Fan { x: number; y: number; s: number; look: FanLook; seed: number; phase: number; row: number; steward: boolean; bearer: boolean; recruit: number }

const ARCH_MIX: [number, string][] = [[0.74, 'random'], [0.81, 'bucket'], [0.88, 'glitter'], [0.95, 'beard'], [0.965, 'claws'], [1, 'steward']];
const CLAW = { x: 1470, s: 0.55 };
const ROWS = 5;
const rowY = (r: number) => CA.top + 10 + r * ((CA.bottom - CA.top - 10) / 5);
const rowS = (y: number) => CA.scaleAt(y) * 270 / FAN_HEIGHT;

const crowd: Fan[][] = (() => {
  const rows: Fan[][] = [];
  const all: Fan[] = [];
  for (let r = 0; r < ROWS; r++) {
    const y = rowY(r), s = rowS(y);
    // A little room between people (fewer figures to draw, and easier to read behind the highway).
    const n = Math.round(WORLD_W / (88 * s));
    const step = (WORLD_W + 80) / n;
    const row: Fan[] = [];
    for (let i = 0; i < n; i++) {
      const sd = (20 + r) * 100 + i;
      const x = -40 + step * (i + 0.5) + (hash01(sd, 2, 7) - 0.5) * step * 0.6;
      if (r === 1 && Math.abs(x - CLAW.x) < 60) continue;
      const k = hash01(sd, 1, 31);
      const arch = ARCH_MIX.find(([p]) => k < p)![1];
      const look = makeFan(arch, sd);
      if (look.prop === 'phone' && hash01(sd, 6, 7) > 0.3) look.prop = 'none';
      row.push({ x, y: y + (hash01(sd, 3, 7) - 0.5) * 16, s: s * (0.94 + 0.1 * hash01(sd, 4, 7)), look, seed: sd, phase: hash01(sd, 5, 7), row: r, steward: arch === 'steward', bearer: false, recruit: 0 });
    }
    if (r === 1) {
      // Clawdia's bearers.
      row.push({ x: CLAW.x - 26, y, s, look: makeFan('beard', 901), seed: 901, phase: 0, row: r, steward: false, bearer: true, recruit: 0 });
      row.push({ x: CLAW.x + 30, y: y + 4, s, look: { ...makeFan('bucket', 902), prop: 'none' }, seed: 902, phase: 0, row: r, steward: false, bearer: true, recruit: 0 });
    }
    row.sort((a, b) => a.y - b.y);
    rows.push(row);
    all.push(...row);
  }
  // The order people join the Crab Team: the middle of the crowd (on screen on any device) first.
  const joiners = all.filter(f => !f.steward && !f.bearer && f.look.hat !== 'claws');
  joiners.sort((a, b) => Math.abs(a.x - 960) * (0.6 + 0.8 * hash01(a.seed, 9, 9)) - Math.abs(b.x - 960) * (0.6 + 0.8 * hash01(b.seed, 9, 9)));
  joiners.forEach((f, i) => { f.recruit = i + 1; });
  return rows;
})();
export const CROWD_JOINERS = crowd.flat().filter(f => f.recruit > 0).length;

// ---------------------------------------------------------------- per-frame state

export interface SceneState {
  song: Song;
  gb: number; ts: number; frame: number; pulse: number;
  /** 0..1 how into it the crowd is. */
  hype: number;
  /** How many have joined the Crab Team (claws on). */
  team: number;
  /** Seconds since the player last shouted back (Infinity if never). */
  sinceShout: number;
  mode: 'title' | 'play' | 'failed' | 'done';
  /** Seconds since the run ended (failed or done). */
  sinceEnd: number;
}

function seg<T>(list: [number, T][], gb: number): { cur: T; prev: T; since: number } {
  let i = 0;
  while (i + 1 < list.length && gb >= list[i + 1][0]) i++;
  return { cur: list[i][1], prev: list[Math.max(0, i - 1)][1], since: gb - list[i][0] };
}

function fanPose(f: Fan, st: SceneState, cast: Cast): { pose: FanPose; look: FanLook } {
  const { gb, song } = st;
  let look = f.look;
  const joined = f.recruit > 0 && f.recruit <= st.team;
  if (joined && look.hat !== 'claws') look = { ...look, hat: 'claws', hatColor: '#e63946' };
  const phones = inRange(song.ev.phones, gb);
  if (f.bearer) return { pose: jitterFan(fanMove('hold', gb, f.phase * 0.2, f.seed), st.frame, f.seed), look };
  if (f.steward) return { pose: jitterFan(fanMove(st.hype < 0.25 || st.mode === 'failed' ? 'still' : 'hips', gb, f.phase, f.seed), st.frame, f.seed), look };
  const s = seg(song.crowd, gb);
  const r = hash01(f.seed, 9, 3);
  const bored = st.mode === 'failed' ? 1 : clamp01((0.32 - st.hype) / 0.25);
  const wild = st.mode === 'done' ? 1 : clamp01((st.hype - 0.7) / 0.25);
  const remap = (m: FanMove): FanMove => {
    if (r < bored) return r < bored * 0.5 ? 'still' : 'slow';
    if (phones && !joined && r < 0.6) return 'phone';
    if (r > 1 - wild * 0.6 && (m === 'sway' || m === 'bounce' || m === 'clap' || m === 'gaze' || m === 'slow')) return r > 0.85 ? 'jump' : 'armsUp';
    if (m === 'gaze' && r < 0.35) return 'sway';
    if (m === 'jump' && r < 0.3) return 'armsUp';
    if (m === 'bounce' && r < 0.3) return 'clap';
    if (m === 'look' && r < 0.15) return 'bounce';
    return m;
  };
  const a = fanMove(remap(s.prev), gb, f.phase, f.seed);
  const b = fanMove(remap(s.cur), gb, f.phase, f.seed);
  let p = s.since < 0.3 ? lerpFan(a, b, smooth(s.since / 0.3)) : b;
  // The Crab Team answers with you (and with the song).
  if (joined && st.mode !== 'failed' && (st.sinceShout < 0.45 || cast.voc.crowd)) { p = fanMove('cheer', gb, 0, f.seed); p.mouth = 'shout'; }
  if (phones && !joined) look = { ...look, prop: p.shoulderR > 100 ? 'phone' : 'none' };
  else if (look.prop === 'phone' && p.shoulderR < 100) look = { ...look, prop: 'none' };
  return { pose: jitterFan(p, st.frame, f.seed), look };
}

// ---------------------------------------------------------------- drawing

const layer = document.createElement('canvas');
const layerX = layer.getContext('2d')!;

/** One row of figures drawn without per-piece shadows, then stamped with a single paper shadow. */
function drawRow(ctx: CanvasRenderingContext2D, V: View, fans: Fan[], st: SceneState, cast: Cast, light: Lighting) {
  const m = 40 / V.K;
  const vis = fans.filter(f => f.x > V.wx0 - m - 60 * f.s && f.x < V.wx1 + m + 60 * f.s);
  if (!vis.length) return;
  const k = V.K * V.dpr;
  const night = 1 - cast.day;
  if (isGL(ctx)) {
    // With WebGL the row's one soft shadow is a shadow group on the GPU (the same look).
    const px = k * vis[0].s;
    const g = ctx as GLRecorder & CanvasRenderingContext2D;
    g.beginShadowGroup(cast.day > 0.5 ? 'rgba(70,40,20,0.35)' : 'rgba(5,5,25,0.5)', Math.max(1, 4 * px), 1.8 * px, 2.8 * px);
    ctx.save();
    ctx.setTransform(k, 0, 0, k, V.ox * V.dpr, V.oy * V.dpr);
    for (const f of vis) {
      const { pose, look } = fanPose(f, st, cast);
      drawFan(ctx, f.x, f.y, f.s, look, pose, { light, facing: 'back', seed: f.seed, shadow: false, night, screen: cast.day < 0.5 ? '#dff4ff' : undefined });
    }
    ctx.restore();
    g.endShadowGroup();
    return;
  }
  if (layer.width !== ctx.canvas.width || layer.height !== ctx.canvas.height) { layer.width = ctx.canvas.width; layer.height = ctx.canvas.height; }
  // Only the strip of screen this row can reach (a flag held up, to the feet), so the shadow pass is small.
  const y0 = Math.max(0, Math.floor((Math.min(...vis.map(f => f.y - 560 * f.s)) * V.K + V.oy) * V.dpr));
  const y1 = Math.min(layer.height, Math.ceil((Math.max(...vis.map(f => f.y + 12 * f.s)) * V.K + V.oy) * V.dpr));
  if (y1 <= y0) return;
  layerX.setTransform(1, 0, 0, 1, 0, 0);
  layerX.clearRect(0, y0, layer.width, y1 - y0);
  layerX.setTransform(k, 0, 0, k, V.ox * V.dpr, V.oy * V.dpr);
  for (const f of vis) {
    const { pose, look } = fanPose(f, st, cast);
    drawFan(layerX, f.x, f.y, f.s, look, pose, { light, facing: 'back', seed: f.seed, shadow: false, night, screen: cast.day < 0.5 ? '#dff4ff' : undefined });
  }
  const px = k * vis[0].s;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = cast.day > 0.5 ? 'rgba(70,40,20,0.35)' : 'rgba(5,5,25,0.5)';
  ctx.shadowBlur = Math.max(1, 4 * px);
  ctx.shadowOffsetX = 1.8 * px;
  ctx.shadowOffsetY = 2.8 * px;
  ctx.drawImage(layer, 0, y0, layer.width, y1 - y0, 0, y0, layer.width, y1 - y0);
  ctx.restore();
}

function singerPose(st: SceneState, cast: Cast): SingerPose {
  if (st.mode === 'failed') {
    const p = st.sinceEnd < 2.5 ? { ...POSES.shrug } : danceMove('shrug', st.gb);
    return { ...p, mouth: 'small', eyes: 'open' };
  }
  if (st.mode === 'done' && st.sinceEnd > 0.6) return { ...danceMove('wave', st.gb), mouth: 'ah', eyes: 'happy' };
  return cast.singer;
}

/** Two drones come to scan the crabs on the highway ("They scan our Clawdia once, then twice"). */
function drawDrones(ctx: CanvasRenderingContext2D, V: View, st: SceneState, light: Lighting) {
  const { gb, song } = st;
  const visit = song.ev.drones.find(v => gb >= v.in - 1 && gb < v.out + 5);
  if (!visit) return;
  const k = clamp(0.5 / V.K * Math.min(1.2, V.laneW / 140), 0.3, 0.7);
  const half = Math.min(260, (V.wx1 - V.wx0) / 2 - 90 * k);
  for (let i = 0; i < 2; i++) {
    const enter = smooth((gb - visit.in - i * 0.5) / 4);
    const leave = smooth((gb - visit.out - i * 0.5) / 3.5);
    if (enter <= 0 || leave >= 1) continue;
    const hx = 960 + (i ? half : -half), hy = 400 + (i ? 26 : 0);
    let x = lerp(i ? V.wx1 + 200 : V.wx0 - 200, hx, enter), y = lerp(200, hy, enter);
    x = lerp(x, i ? V.wx0 - 250 : V.wx1 + 250, leave); y = lerp(y, 150, leave);
    y += 8 * Math.sin(Math.PI * gb + i);
    // Aim at the middle of the highway, sweeping across the lanes.
    const tx = 960 + Math.sin(gb * Math.PI / 2 + i * 2) * 120, ty = ((V.hitY + V.farY) / 2 - V.oy) / V.K;
    const dx = tx - x, dy = ty - y;
    const pose: DronePose = { ...DRONE_IDLE, tilt: (1 - enter) * (i ? -18 : 18) + leave * -14, beamLen: Math.hypot(dx, dy) / k };
    pose.beamAngle = Math.atan2(-dx, dy) * 180 / Math.PI - pose.tilt;
    if (gb >= visit.in + 4 && gb < (visit.blank?.[0] ?? visit.tick?.[0] ?? visit.out)) pose.display = 'scan';
    for (const b0 of visit.scans) {
      const t = (gb - b0 + 0.5) / 1.4;
      if (t > 0 && t < 1) { pose.beam = Math.max(pose.beam, Math.sin(Math.PI * t)); pose.scan = t; }
    }
    if (visit.blank && gb >= visit.blank[0] && gb < visit.blank[1]) { pose.display = 'blank'; pose.tilt = 13 * Math.sin(2 * Math.PI * (gb - visit.blank[0])); }
    if (visit.tick && gb >= visit.tick[0] && gb < visit.tick[1]) { pose.display = 'tick'; pose.tilt = 8 * Math.sin(Math.PI * (gb - visit.tick[0])); }
    drawDroneBeam(ctx, x, y, k, pose);
    drawDrone(ctx, x, y, k, pose, light, st.frame);
  }
}

function drawPhotos(ctx: CanvasRenderingContext2D, V: View, st: SceneState, light: Lighting) {
  const r = st.song.ev.photos;
  if (!r || st.gb < r[0] || st.gb >= r[1] + 2) return;
  const T = (st.gb - r[0]) / (r[1] - r[0]);
  const w = V.wx1 - V.wx0;
  for (let i = 0; i < 9; i++) {
    const t = clamp01(T * 1.3 - i * 0.04);
    if (t <= 0) continue;
    const x0 = V.wx0 + w * (0.06 + i * 0.11), y0 = 900;
    const x1 = 960 + (i - 4) * w * 0.03, y1 = 320 + 40 * hash01(i, 3);
    const x = lerp(x0, x1, smooth(t)), y = lerp(y0, y1, t) - Math.sin(Math.PI * t) * 120;
    const s = lerp(0.8, 0.12, smooth(t * 1.1));
    drawPhoto(ctx, x, y, s, (hash01(i, 4) - 0.5) * 0.8 + t * 2 * (i % 2 ? 1 : -1), i, light);
  }
}

/** Draws the whole scene at once. */
export function drawScene(ctx: CanvasRenderingContext2D, V: View, st: SceneState) {
  for (const _ of drawSceneSteps(ctx, V, st)) { /* all of it */ }
}

/**
 * The scene in slices: each yield is a point where the caller may stop for this display frame and
 * carry on in the next, so the paper world can be drawn ahead into a back buffer a bit at a time and
 * never hold up the highway.
 */
export function* drawSceneSteps(ctx: CanvasRenderingContext2D, V: View, st: SceneState): Generator<void> {
  const cast = castAt(st.song, { gb: st.gb, ts: st.ts, frame: st.frame, pulse: st.pulse });
  const energy = clamp01(cast.energy * (0.55 + 0.75 * st.hype) + (st.mode === 'done' ? 0.4 : 0));
  const sp = {
    // The sky, field and stage step at 4 fps (they barely move), the lights at 6.
    dayness: cast.day, energy, beatPulse: st.pulse, time: st.ts, beat: st.gb, fps: 4, seed: 7, view: V.sv,
    lightsAlpha: st.mode === 'failed' ? Math.max(0.15, 1 - st.sinceEnd) : 0.85,
  };
  const { K, ox, oy, dpr } = V;
  const W = () => ctx.setTransform(K * dpr, 0, 0, K * dpr, ox * dpr, oy * dpr);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  yield* drawBackdropSteps(ctx, WORLD_W, WORLD_H, sp);
  drawDiscoBallLayer(ctx, WORLD_W, WORLD_H, sp);
  yield;

  W();
  const g = cast.giant;
  if (g.g > 0) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, -2000, WORLD_W, WL.deckTopY + 2000); ctx.clip();
    drawClawdia(ctx, g.x, g.y, g.s, { ...cast.clawdia, poles: false, clawUp: 0.5 + 0.5 * cast.clawdia.clawUp, lookY: 0.6 }, cast.giantLight, st.frame);
    ctx.restore();
  }
  // The peacock, on the edge of the stage ("A peacock screams into the night").
  const pea = st.song.ev.peacock;
  if (pea && st.gb > pea.open - 2 && st.gb < pea.scream + 8) {
    const rise = smooth((st.gb - pea.open + 2) / 1.2) * (1 - smooth((st.gb - pea.scream - 6) / 1.2));
    const px = Math.max(700, V.wx0 + 70), py = WL.deckTopY + (1 - rise) * 120;
    const open = smooth((st.gb - pea.open) / 1.5) * 0.85 + 0.15;
    const scream = st.gb >= pea.scream && st.gb < pea.scream + 2 ? 1 - ((st.gb - pea.scream) % 1) * 0.4 : 0;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, -2000, WORLD_W, WL.deckTopY + 2002); ctx.clip();
    drawPeacock(ctx, px, py, 0.55, open, scream, cast.singerLight);
    ctx.restore();
  }
  drawSinger(ctx, SINGER.x, SINGER.y, SINGER.s, singerPose(st, cast), { light: cast.singerLight });
  yield;

  const light = cast.crowdLight;
  const banner = st.song.ev.banner;
  for (let r = 0; r < crowd.length; r++) {
    const row = crowd[r];
    if (r === 2 && banner && inRange([banner[0], banner[1] + 2], st.gb)) {
      const rise = smooth((st.gb - banner[0]) / 1.5) * smooth((banner[1] - st.gb) / 1.5);
      const bx = Math.max(560, V.wx0 + 130);
      W();
      drawBanner(ctx, bx, 720 + (1 - rise) * 500 + 4 * up(st.gb), 0.62, st.gb * 2, light);
    }
    drawRow(ctx, V, row, st, cast, light);
    if (r === 1 && CLAW.x - 120 < V.wx1) {
      // Clawdia, held up from behind row 1 (she rises into view at the start of verse 1).
      const s = CLAW.s * cast.clawdiaScale;
      const rise = smooth((st.gb - st.song.ev.crabRise) / 2.5);
      if (rise > 0) {
        W();
        drawClawdia(ctx, CLAW.x, 650 - 160 * s + (1 - rise) * 500 * CLAW.s - 10 * up(st.gb) * s, s, cast.clawdia, cast.clawLight, st.frame);
      }
    }
    yield;
  }
  W();
  drawPhotos(ctx, V, st, light);
  drawDrones(ctx, V, st, light);
  yield;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawLightsOverlay(ctx, WORLD_W, WORLD_H, { ...sp, fps: 6 }, { ball: false });
  yield;
  drawForeground(ctx, WORLD_W, WORLD_H, sp);
  if (cast.red > 0 && st.mode !== 'failed') {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(255,${Math.round(120 - 60 * cast.red)},${Math.round(110 - 60 * cast.red)},${0.2 * cast.red})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
  if (st.mode === 'failed') {
    // The lights go down.
    ctx.fillStyle = `rgba(20,10,30,${0.45 * smooth(st.sinceEnd / 1.5)})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
}

// ---------------------------------------------------------------- the catchers

/** Your Crab Team: three fans at the front, one per lane, holding up the rings. */
const CATCHERS: FanLook[] = [
  { ...makeFan('claws', 7101), hairStyle: 'pigtails', top: '#e63946', pattern: 'plain' },
  { ...makeFan('claws', 7102), hairStyle: 'afro', top: '#f25c54', acc: 'backpack', accColor: '#3d5a80' },
  { ...makeFan('claws', 7103), hairStyle: 'bun', top: '#d62828', pattern: 'stripes', top2: '#fbf3df' },
];

export interface CatcherState {
  /** Seconds since this lane was last pressed / last scored / last missed (Infinity if never). */
  sincePress: number; sinceHit: number; sinceMiss: number;
  holding: boolean;
}

/** Feet position and scale of the catcher in a lane (CSS px). */
export function catcherSpot(V: View, lane: number) {
  const s = V.laneW / 120;
  return { x: V.xC + (lane - 1) * V.laneW, y: V.hitY + 318 * s, s };
}

export function drawCatchers(ctx: CanvasRenderingContext2D, V: View, st: SceneState, lanes: CatcherState[]) {
  const cast = castAt(st.song, { gb: st.gb, ts: st.ts, frame: st.frame, pulse: st.pulse });
  const light: Lighting = { ...cast.crowdLight, dayness: Math.min(1, (cast.crowdLight.dayness ?? 1) + 0.15) };
  ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  for (let i = 0; i < 3; i++) {
    const c = lanes[i];
    const { x, y, s } = catcherSpot(V, i);
    const gb = st.gb, b = up(gb);
    let p: FanPose = { ...fanMove('hold', gb, 0, 7101 + i), shoulderL: 160 + 4 * b, elbowL: 14, shoulderR: 160 + 4 * b, elbowR: 14, bob: 3 * b, head: -6 };
    if (st.mode === 'failed') p = fanMove('still', gb, 0, 7101 + i);
    else if (st.mode === 'done') p = fanMove('jump', gb + i * 0.2, 0, 7101 + i);
    else if (c.sinceMiss < 0.35) p = { ...p, shoulderL: 70, elbowL: -40, shoulderR: 70, elbowR: -40, head: 10, bob: -2 };
    else if (c.holding) p = { ...p, shoulderL: 172, elbowL: 4, shoulderR: 172, elbowR: 4, bob: 6 + 2 * Math.sin(st.ts * 40) };
    else if (Math.min(c.sinceHit, c.sincePress) < 0.12) p = { ...p, shoulderL: 174, elbowL: 2, shoulderR: 174, elbowR: 2, bob: 10, head: -10 };
    if (st.sinceShout < 0.3 && st.mode === 'play') p = { ...fanMove('cheer', gb, 0, 7101 + i), bob: 12 };
    // No per-piece shadows: the canvas has one CSS drop shadow (cheap to redraw on every tap).
    drawFan(ctx, x, y, s, CATCHERS[i], jitterFan(p, st.frame, 7101 + i), { light, facing: 'back', seed: 7101 + i, night: 1 - cast.day, shadow: false });
  }
}
