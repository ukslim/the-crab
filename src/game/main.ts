// Lost in the Crowd: a spot-your-mate score attack in the festival crowd.
//
// Each round builds a fresh crowd from the character creator: the mate on the card, lookalikes
// that differ from them in one or two visible things (more of them, and closer, as you go), and
// strangers. Find the mate to score and buy time; wrong taps cost time. A drone comes to help when
// you are stuck (for fewer points), Clawdia pops up now and then for a time bonus, and the day
// turns to night as the rounds go by. The singer is on the big screen, lip-syncing to the song.
//
// Everything is drawn in CSS pixels on one canvas (scaled for the device), stepped at 12 fps
// like the video. Each paper frame is drawn ahead, a slice per display frame (see quality.ts), into
// off-page copies of the crowd, card and screen canvases, and copied on when its moment comes, so
// taps, the HUD and its animations never wait for the drawing. Fan positions are stored as
// fractions of the crowd area, so a resize just re-lays them out.

import { drawBackdropSteps, drawForeground, type SceneView } from '../scenery';
import { drawSinger, danceMove, paperPose, eyesWithBlink, POSES, type SingerPose, type Lighting, type DanceMove, hash01 } from '../singer';
import { drawFan, fanMove, jitterFan, type FanLook, type FanMove, type FanPose } from '../crowd/fan';
import { drawClawdia, CLAWDIA_REST, type ClawdiaPose } from '../props/clawdia';
import { drawDrone, drawDroneBeam, DRONE_IDLE, type DronePose } from '../props/drone';
import { beatAt, type Timeline } from '../timeline';
import { buildVocals, vocalAt } from '../video/vocals';
import { countEvent } from '../analytics';
import { mateLook, lookalike, strangerLook, stewardLook } from './looks';
import { sfx, initSfx, sfxState } from './sfx';
import { Governor, startCap, runSlices, runAll, SLICE_BUDGET, DrawAhead, simulateSlowness, type Slices } from '../quality';
import { Smooth } from '../rhythm/audio';
import { paperSurface } from '../gl/surface';
import { isGL, type GLRecorder } from '../gl/recorder';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- tuning

const TUNE = {
  startTime: 45,
  maxTime: 60,
  wrongCost: 3,
  crabBonus: 5,
  crabPoints: 250,
  gain: (level: number) => (level <= 8 ? 6 : level <= 16 ? 5 : 4),
  /** Crowd size for a level (also capped by what fits on the screen). */
  crowd: (level: number) => Math.min(72, 8 + 4 * (level - 1)),
  /** Lookalikes in the crowd, and how many things set them apart from the mate. */
  lookalikes: (level: number) => (level < 3 ? 0 : Math.round((level - 2) * 1.6)),
  changes: (level: number, r: number) => (level < 6 ? 2 : level < 11 ? (r < 0.5 ? 1 : 2) : r < 0.75 ? 1 : 2),
  /** Seconds into a round before the drone arrives, and before it locks on. */
  hint1: 8,
  hint2: 14,
  popIn: 0.45,
  foundHold: 0.85,
  foundOut: 0.25,
};

const FPS = 12;
const STAGE_COLOURS = ['#ff4fd8', '#4fd8ff', '#ffb347', '#7dff6a', '#b36bff', '#ff5a5a'];
/** Stage light colour for the bar (changes every 4 beats), offset by i. Safe for negative beats. */
const stageColour = (gb: number, i = 0) => STAGE_COLOURS[(((Math.floor(gb / 4) + i) % STAGE_COLOURS.length) + STAGE_COLOURS.length) % STAGE_COLOURS.length];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const clamp01 = (x: number) => clamp(x, 0, 1);
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const frac = (x: number) => x - Math.floor(x);
const up = (gb: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * gb);
const backOut = (t: number) => { const c = 1.9; const u = clamp01(t) - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

// ---------------------------------------------------------------- data and audio

const tl: Timeline = await fetch('timeline.json').then(r => r.json());
const vocals = buildVocals(tl);
const audio = new Audio(tl.audio);
audio.preload = 'auto';
audio.loop = true;
audio.volume = 0.8;

const store = {
  get best() { return +(localStorage.getItem('crab-game-best') ?? 0) || 0; },
  set best(v: number) { try { localStorage.setItem('crab-game-best', String(v)); } catch { /* private mode */ } },
  get muted() { return localStorage.getItem('crab-game-muted') === '1'; },
  set muted(v: boolean) { try { localStorage.setItem('crab-game-muted', v ? '1' : '0'); } catch { /* private mode */ } },
};

// ---------------------------------------------------------------- elements

const canvas = $<HTMLCanvasElement>('c');
/** The crowd and scenery: drawn with WebGL where it can (see gl/surface.ts), off screen first. */
const surface = paperSurface(canvas);
const mateC = $<HTMLCanvasElement>('mate');
const mateX = mateC.getContext('2d')!;
const singerC = $<HTMLCanvasElement>('singer');
const singerX = singerC.getContext('2d')!;
const fx = $('fx');
const layer = document.createElement('canvas');
const layerX = layer.getContext('2d')!;
/** Off-page copies of the three canvases, where the next paper frame is drawn. */
const offPage = () => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d')! }; };
const backCard = offPage(), backSinger = offPage();
interface Targets { main: CanvasRenderingContext2D; card: CanvasRenderingContext2D; singer: CanvasRenderingContext2D }
/** Where the next frame goes: the crowd always via the surface; the card and screen on or off page. */
const targets = (onPage: boolean): Targets => onPage
  ? { main: surface.begin(), card: mateX, singer: singerX }
  : { main: surface.begin(), card: backCard.x, singer: backSinger.x };

// ---------------------------------------------------------------- layout

interface Layout {
  cw: number; ch: number; dpr: number;
  /** The crowd area: x0..x1 across, back-row heads at y0. */
  x0: number; x1: number; y0: number;
  /** Fan scale and feet y at the back (t = 0) and front (t = 1) rows. */
  sB: number; sF: number; yB: number; yF: number;
  rows: number;
  view: SceneView;
}
let L: Layout;

function sizeCanvas(c: HTMLCanvasElement, dpr: number) {
  const r = c.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { w: r.width, h: r.height };
}

function computeLayout(): Layout {
  const cw = window.innerWidth, ch = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, cw * ch > 1.4e6 ? 1.5 : 2, gov.cap);
  const side = cw > ch * 1.3 && ch < 560;
  document.body.classList.toggle('side', side);
  const cards = $('cards').getBoundingClientRect();
  const panes = [$('card').getBoundingClientRect(), $('screen').getBoundingClientRect()];
  let x0 = 0, y0: number;
  if (side) { x0 = cards.right + 6; y0 = cards.top + 6; }
  else y0 = Math.max(...panes.map(p => p.bottom)) + 2;
  const x1 = cw;
  const hz = ch - y0;
  const rows = clamp(Math.round(hz / 115), 3, 5);
  const sF = Math.min(hz / 580, (x1 - x0) / (4.2 * 85), 1.3);
  const sB = sF * 0.5;
  const yB = y0 + 292 * sB, yF = ch + 45 * sF;
  // Scenery: the reverse angle (looking out from the stage), zoomed so the field fills the crowd area.
  const K = Math.max(cw / 1920, ch / 1080, (ch - y0 + 40) / 400);
  const view: SceneView = { scale: K * dpr, tx: (cw / 2 + 960 * K) * dpr, ty: (ch - 1080 * K) * dpr, outW: Math.round(cw * dpr), outH: Math.round(ch * dpr), flip: true };
  surface.resize(Math.round(cw * dpr), Math.round(ch * dpr));
  layer.width = canvas.width; layer.height = canvas.height;
  return { cw, ch, dpr, x0, x1, y0, sB, sF, yB, yF, rows, view };
}

// ---------------------------------------------------------------- the crowd

type Kind = 'mate' | 'lookalike' | 'stranger' | 'steward';
interface GFan {
  /** 0..1 across the crowd area, 0 (back) .. 1 (front) row. */
  u: number; t: number; dy: number;
  look: FanLook; seed: number; phase: number; kind: Kind;
  /** Seconds into the round when this fan pops up. */
  pop: number;
  wrongAt: number;
}

interface Round {
  level: number;
  seed: number;
  fans: GFan[];
  /** Fans grouped by row, back to front. */
  rows: GFan[][];
  mate: GFan;
  t0: number;
  foundAt: number;
  hinted: boolean;
}

const rowScale = (t: number) => lerp(L.sB, L.sF, t);
function fanGeo(f: { u: number; t: number; dy?: number }): { x: number; y: number; s: number } {
  const s = rowScale(f.t);
  const m = 32 * s;
  return { x: L.x0 + m + f.u * (L.x1 - L.x0 - 2 * m), y: lerp(L.yB, L.yF, f.t) + (f.dy ?? 0) * s, s };
}

function rowCapacity(t: number) {
  const s = rowScale(t);
  return Math.max(1, Math.floor((L.x1 - L.x0 - 40 * s) / (70 * s)));
}

function buildRound(level: number, seed: number, t0: number): Round {
  const R = L.rows;
  const ts = Array.from({ length: R }, (_, k) => k / (R - 1));
  const caps = ts.map(rowCapacity);
  const capTotal = caps.reduce((a, b) => a + b, 0);
  // Big screens hold more people, so the crowd also grows with what fits.
  const N = Math.max(4, Math.min(capTotal, 72, Math.max(TUNE.crowd(level), Math.round(capTotal * Math.min(1, 0.2 + 0.05 * (level - 1))))));
  // Share the people out between the rows in proportion to how many fit.
  const counts = caps.map(c => Math.min(c, Math.floor(N * c / capTotal)));
  let left = N - counts.reduce((a, b) => a + b, 0);
  for (let k = 0; left > 0 && k < 50; k++) { const i = k % R; if (counts[i] < caps[i]) { counts[i]++; left--; } }

  const fans: GFan[] = [];
  const rows: GFan[][] = [];
  ts.forEach((t, k) => {
    const n = counts[k];
    const row: GFan[] = [];
    for (let i = 0; i < n; i++) {
      const sd = seed * 1000 + k * 100 + i;
      const slot = 1 / n;
      const u = clamp(slot * (i + 0.5) + (hash01(sd, 1, 21) - 0.5) * slot * 0.55 + (k % 2 ? 0.25 : -0.25) * slot * 0.4, 0, 1);
      const f: GFan = {
        u, t, dy: (hash01(sd, 2, 21) - 0.5) * 14, look: null!, seed: sd, phase: hash01(sd, 3, 21),
        kind: 'stranger', pop: 0.04 + 0.3 * hash01(sd, 4, 21) + 0.05 * (R - 1 - k), wrongAt: -9,
      };
      row.push(f); fans.push(f);
    }
    rows.push(row);
  });

  // Pick the mate, the lookalikes and maybe a steward.
  const order = fans.map((_, i) => [i, hash01(seed, i, 77)] as const).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const mate = fans[order[0]];
  mate.kind = 'mate';
  mate.look = mateLook(seed * 31 + 5);
  const nLook = Math.min(fans.length - 1, TUNE.lookalikes(level));
  order.slice(1).forEach((i, j) => {
    const f = fans[i];
    if (j < nLook) { f.kind = 'lookalike'; f.look = lookalike(mate.look, f.seed, TUNE.changes(level, hash01(f.seed, 5, 21))); }
    else if (j === nLook && fans.length > 14) { f.kind = 'steward'; f.look = stewardLook(f.seed); }
    else f.look = strangerLook(mate.look, f.seed);
  });
  return { level, seed, fans, rows, mate, t0, foundAt: 0, hinted: false };
}

// ---------------------------------------------------------------- game state

type Mode = 'title' | 'play' | 'over';
const G = {
  mode: 'title' as Mode,
  clock: 0,
  paused: false,
  score: 0,
  found: 0,
  streak: 0,
  timeLeft: TUNE.startTime,
  lastTick: 99,
  overAt: 0,
  crabTeam: [] as { look: FanLook; seed: number }[],
  cheerUntil: 0,
  singer: { kind: '' as '' | 'cheer' | 'shrug' | 'crab', until: 0 },
  claw: null as null | { u: number; t: number; t0: number; hitAt: number },
  nextClaw: 0,
  round: null as unknown as Round,
  roundSeed: 1,
  wrongMarks: [] as { x: number; y: number; at: number }[],
};

const level = () => G.found + 1;
const dayness = () => G.mode === 'title' ? 0.85 : clamp(1 - (level() - 1) / 14, 0.1, 1);
const energy = () => G.mode === 'title' ? 0.4 : Math.min(1, 0.25 + 0.055 * level());

// ---------------------------------------------------------------- beat and poses

/**
 * The song position, smoothed: a straight line through performance time, nudged towards the
 * audio element's currentTime whenever it changes. On iPads and iPhones currentTime only moves a
 * few times a second, and the crowd stepped with it.
 */
const songClock = new Smooth();
let lastCurrentTime = -1;
function tickSongClock(now: number) {
  const a = audio.currentTime;
  if (audio.paused || a <= 0) { songClock.reset(); lastCurrentTime = -1; return; }
  if (a !== lastCurrentTime) { lastCurrentTime = a; songClock.feed(now, a, 0.2, 0.08); }
}

/** A moment on the music clock: the paper frame (step) and its beat, and the unstepped time `tau`. */
interface Music { gb: number; frame: number; t: number; live: boolean; tau: number }

/** The music at paper frame `step` (song time while the song plays, else game-clock time). */
function musicOfStep(step: number, live: boolean, tau = step / FPS): Music {
  const ts = step / FPS;
  return { gb: live ? beatAt(tl.grid, ts) : ts * 2.2, frame: step, t: ts, live, tau };
}

/** The music clock: audio time while the song plays, else a steady 132 bpm from the game clock. */
function musicTime(): Music {
  const live = !audio.paused && audio.currentTime > 0;
  const tau = !live ? G.clock : songClock.valid ? Math.max(0, songClock.at(performance.now() / 1000)) : audio.currentTime;
  return musicOfStep(Math.floor(tau * FPS), live, tau);
}

const CALM: FanMove[] = ['sway', 'bounce', 'clap', 'sway', 'hips', 'bounce'];
const LIVELY: FanMove[] = ['armsUp', 'pump'];
const WILD: FanMove[] = ['jump', 'singalong', 'cheer', 'clap'];

function fanPose(f: GFan, gb: number, frame: number, crowdShout: boolean): { pose: FanPose; look: FanLook } {
  const r = G.round;
  const lvl = G.mode === 'title' ? 4 : r.level;
  const pool = lvl >= 6 ? [...CALM, ...LIVELY, ...WILD] : lvl >= 3 ? [...CALM, ...LIVELY] : CALM;
  const slot = Math.floor(gb / 8 + f.phase);
  let move = f.kind === 'steward' ? 'hips' : pool[Math.floor(hash01(f.seed, slot, 55) * pool.length)];
  let look = f.look;
  const found = r.foundAt > 0;
  if (G.mode === 'over') move = f.kind === 'steward' ? 'hips' : hash01(f.seed, 8) < 0.5 ? 'armsUp' : 'cheer';
  if (G.clock < G.cheerUntil && f.kind !== 'steward') move = 'cheer';
  let p = fanMove(move, gb, f.phase, f.seed);
  if (found && f.kind === 'mate') {
    p = fanMove('jump', gb, 0, f.seed);
    p.mouth = 'grin'; p.eyes = 'happy';
    look = { ...look, hat: 'claws', hatColor: '#e63946' };
  } else if (found) {
    // Everyone else turns to look.
    const mx = fanGeo(r.mate).x, x = fanGeo(f).x;
    p.look = mx > x ? 0.8 : -0.8; p.eyes = 'wide'; p.mouth = 'oo';
  } else if (G.clock - f.wrongAt < 0.8) {
    // "Not me."
    p = fanMove('still', gb, 0, f.seed);
    p.head = 12 * Math.sin((G.clock - f.wrongAt) * 22); p.mouth = 'flat'; p.shoulderL = 40; p.elbowL = 60; p.shoulderR = 40; p.elbowR = 60;
  } else if (crowdShout && hash01(f.seed, 3, 9) < 0.25 + 0.06 * G.found && f.kind !== 'steward') {
    // The Crab Team shouts along with the song, and grows as you go.
    p.mouth = 'shout'; p.eyes = 'happy';
  }
  if (G.clock < G.cheerUntil) { p.mouth = 'shout'; p.eyes = 'happy'; }
  return { pose: jitterFan(p, frame, f.seed), look };
}

/** Vertical offset while a fan pops up at the start of a round or drops away at the end (null: not up yet). */
function fanLift(f: GFan, s: number): number | null {
  const r = G.round;
  const rt = G.clock - r.t0;
  if (rt < f.pop) return null;
  let off = (1 - backOut((rt - f.pop) / 0.2)) * 110 * s;
  if (r.foundAt) {
    const k = (G.clock - r.foundAt - TUNE.foundHold) / TUNE.foundOut;
    if (k > 0) off += k * k * 360 * s;
  }
  return off;
}

interface Box { x: number; y: number; s: number; sx: number; sy: number; bob: number; lift: number }
function fanBox(f: GFan, pose: FanPose): Box | null {
  const g = fanGeo(f);
  const lift = fanLift(f, g.s);
  if (lift === null) return null;
  return { x: g.x, y: g.y + lift, s: g.s, sx: g.s * (f.look.height * 0.5 + 0.5), sy: g.s * f.look.height, bob: pose.bob, lift };
}
const headOf = (b: Box) => ({ x: b.x, y: b.y - (250 + b.bob) * b.sy, r: Math.max(20, 46 * b.sx) });

// ---------------------------------------------------------------- lighting

function crowdLight(gb: number): Lighting {
  const day = dayness(), night = 1 - day, e = energy();
  return {
    dayness: day + night * 0.55 * (0.45 + 0.25 * e),
    tint: stageColour(gb),
    tintAmount: Math.min(0.22, night * 0.55 * (0.25 + 0.3 * e)),
  };
}

// ---------------------------------------------------------------- Clawdia and the drone

const CLAW_UP = 0.35, CLAW_STAY = 4.6;
function clawState(gb: number) {
  const c = G.claw;
  if (!c) return null;
  const k = G.clock - c.t0;
  const end = c.hitAt ? c.hitAt - c.t0 + 0.9 : CLAW_UP + CLAW_STAY;
  const rise = smooth(k / CLAW_UP) * (1 - smooth((k - end) / CLAW_UP));
  if (k > end + CLAW_UP) return null;
  const g = fanGeo({ u: c.u, t: c.t });
  const sc = g.s * 0.52;
  const y = g.y - 290 * g.s - 10 * sc + (1 - rise) * 420 * sc - 10 * sc * up(gb);
  const pose: ClawdiaPose = {
    ...CLAWDIA_REST, clawOpen: 0.3 + 0.3 * up(gb), clawUp: 0.4 + 0.3 * up(gb / 2), legs: gb * Math.PI,
    tilt: 6 * Math.sin(Math.PI * gb / 2), lookX: 0.5 * Math.sin(gb * 0.7), lookY: 0.4,
  };
  if (c.hitAt) { pose.clawOpen = 0.5 + 0.5 * Math.sin(G.clock * 30); pose.clawUp = 1; pose.lookY = -0.6; pose.lookX = 0; }
  return { x: g.x, y, s: sc, pose, rowT: c.t, live: !c.hitAt && rise > 0.6 };
}

function droneState(): { x: number; y: number; s: number; pose: DronePose; lock: number } | null {
  const r = G.round;
  if (G.mode !== 'play' || r.foundAt) return null;
  const rt = G.clock - r.t0;
  if (rt < TUNE.hint1) return null;
  const enter = smooth((rt - TUNE.hint1) / 1.2);
  const lock = smooth((rt - TUNE.hint2) / 1.0);
  const mg = fanGeo(r.mate);
  const mx = mg.x, my = mg.y - 200 * mg.s;
  const sd = clamp(L.sF * 0.42, 0.22, 0.55);
  const wob = Math.sin(G.clock * 1.3) * (1 - lock) * 50;
  const x = lerp(L.x1 + 120, clamp(mx + wob, L.x0 + 60 * sd, L.x1 - 60 * sd), enter);
  // Hover above the mate's head, not over the people behind them.
  const hoverY = Math.max(L.y0 - 30, mg.y - 330 * mg.s - 40 * sd);
  const y = lerp(hoverY - 120, hoverY, enter) + 5 * Math.sin(G.clock * 3);
  const sweep = Math.sin(G.clock * 2.1) * (1 - lock) * Math.max(50, 0.2 * (L.x1 - L.x0));
  const dx = mx + sweep - x, dy = my - y;
  const tilt = (1 - enter) * -16 + 3 * Math.sin(G.clock * 2);
  const pose: DronePose = {
    ...DRONE_IDLE, tilt, beam: enter > 0.9 ? 0.55 + 0.45 * lock : 0,
    // The beam is drawn rotated by tilt + beamAngle.
    beamLen: Math.hypot(dx, dy) / sd, beamAngle: Math.atan2(-dx, dy) * 180 / Math.PI - tilt,
    scan: frac(G.clock * 0.9), display: lock > 0.5 ? 'tick' : 'scan',
  };
  return { x, y, s: sd, pose, lock };
}

// ---------------------------------------------------------------- drawing the crowd

/**
 * One row of small figures drawn without per-piece shadows, then stamped with a single paper shadow.
 * Only the strip of screen the row can reach (a flag held up to the feet) is cleared and stamped:
 * full-screen copies with a blurred shadow, one per row, were most of the cost on iPads.
 */
function drawRow(ctx: CanvasRenderingContext2D, fans: GFan[], gb: number, frame: number, light: Lighting, crowdShout: boolean) {
  if (!fans.length) return;
  const { dpr } = L;
  const drawn: { f: GFan; pose: FanPose; look: FanLook; b: Box }[] = [];
  let top = Infinity, bottom = -Infinity;
  for (const f of fans) {
    const { pose, look } = fanPose(f, gb, frame, crowdShout);
    const b = fanBox(f, pose);
    if (!b) continue;
    drawn.push({ f, pose, look, b });
    top = Math.min(top, b.y - 520 * b.sy);
    bottom = Math.max(bottom, b.y + 20 * b.s);
  }
  if (!drawn.length) return;
  const day = dayness();
  const px = dpr * drawn[drawn.length - 1].b.s;
  if (isGL(ctx)) {
    // With WebGL the row's one soft shadow is a shadow group on the GPU (the same look).
    const g = ctx as GLRecorder & CanvasRenderingContext2D;
    g.beginShadowGroup(day > 0.5 ? 'rgba(70,40,20,0.35)' : 'rgba(5,5,25,0.5)', Math.max(1, 4 * px), 1.8 * px, 2.8 * px);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const { f, pose, look, b } of drawn) {
      drawFan(ctx, b.x, b.y, b.s, look, pose, { light, facing: 'front', seed: f.seed, shadow: false, night: 1 - day });
    }
    ctx.restore();
    g.endShadowGroup();
    return;
  }
  const y0 = clamp(Math.floor(top * dpr), 0, layer.height), y1 = clamp(Math.ceil(bottom * dpr), 0, layer.height);
  if (y1 <= y0) return;
  layerX.setTransform(1, 0, 0, 1, 0, 0);
  layerX.clearRect(0, y0, layer.width, y1 - y0);
  layerX.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const { f, pose, look, b } of drawn) {
    drawFan(layerX, b.x, b.y, b.s, look, pose, { light, facing: 'front', seed: f.seed, shadow: false, night: 1 - dayness() });
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = day > 0.5 ? 'rgba(70,40,20,0.35)' : 'rgba(5,5,25,0.5)';
  ctx.shadowBlur = Math.max(1, 4 * px);
  ctx.shadowOffsetX = 1.8 * px;
  ctx.shadowOffsetY = 2.8 * px;
  ctx.drawImage(layer, 0, y0, layer.width, y1 - y0, 0, y0, layer.width, y1 - y0);
  ctx.restore();
}

/**
 * Draws one paper frame of the crowd (and, in a game, the card and the big screen) for music moment
 * `m`, in slices: a layer of the backdrop, a row of the crowd, then the lights and marks, the card
 * and the screen. G.clock must read the frame's moment while each slice runs.
 */
function* renderSteps(T: Targets, m: Music): Slices {
  const ctx = T.main;
  const { gb, frame, live } = m;
  const voc = live ? vocalAt(vocals, gb) : null;
  const sp = {
    dayness: dayness(), energy: energy(), beatPulse: Math.exp(-frac(gb) * 5), time: G.clock, beat: gb, fps: 4, seed: 7,
    view: L.view, layers: { stage: false },
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  yield* drawBackdropSteps(ctx, 1920, 1080, sp);
  yield;
  const light = crowdLight(gb);
  const claw = clawState(gb);
  const { dpr } = L;
  const rows = G.round.rows;
  for (let k = 0; k < rows.length; k++) {
    // Clawdia is held up from behind this row (her poles disappear behind the people in it).
    if (claw && k === Math.round(claw.rowT * (rows.length - 1))) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawClawdia(ctx, claw.x, claw.y, claw.s, claw.pose, light, frame);
    }
    drawRow(ctx, rows[k], gb, frame, light, !!voc?.crowd);
    yield;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawCrowdLights(ctx, gb);
  drawForeground(ctx, 1920, 1080, sp);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // The mate, ringed when found or when the drone has locked on.
  const d = droneState();
  const r = G.round;
  if (G.mode === 'play' && (r.foundAt || (d && d.lock > 0.8))) {
    const pose = fanPose(r.mate, gb, frame, false).pose;
    const b = fanBox(r.mate, pose);
    if (b) {
      const h = headOf(b);
      ctx.lineWidth = Math.max(3, 6 * b.s);
      ctx.strokeStyle = r.foundAt ? '#ffe066' : '#7dffcf';
      ctx.shadowColor = '#0008'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
      const rr = h.r * (1.25 + 0.12 * Math.sin(G.clock * 12));
      ctx.beginPath(); ctx.ellipse(h.x, h.y + h.r * 0.5, rr, rr * 1.35, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowColor = 'transparent';
    }
  }
  if (d) { drawDroneBeam(ctx, d.x, d.y, d.s, d.pose); drawDrone(ctx, d.x, d.y, d.s, d.pose, undefined, frame); }
  // Wrong-tap crosses (old ones are dropped in the loop).
  for (const w of G.wrongMarks) {
    const age = G.clock - w.at;
    if (age < 0 || age >= 0.6) continue;
    const k = 14 + 6 * age;
    ctx.strokeStyle = '#e8452a'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.shadowColor = '#0009'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 2;
    ctx.beginPath(); ctx.moveTo(w.x - k, w.y - k); ctx.lineTo(w.x + k, w.y + k); ctx.moveTo(w.x + k, w.y - k); ctx.lineTo(w.x - k, w.y + k); ctx.stroke();
    ctx.shadowColor = 'transparent';
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (G.mode !== 'title') {
    yield;
    renderCard(T.card, gb, frame);
    yield T.card;
    renderSinger(T.singer, gb, m.t, live);
    yield T.singer;
  }
}

/** At night, stage light from behind the camera sweeps across the crowd (as in the video's reverse angle). */
function drawCrowdLights(ctx: CanvasRenderingContext2D, gb: number) {
  const night = 1 - dayness(), e = energy();
  const a = night * (0.25 + 0.75 * e);
  if (a < 0.03) return;
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = 3 + Math.round(4 * e);
  for (let i = 0; i < n; i++) {
    const col = stageColour(gb, i);
    const sweep = Math.sin(gb * Math.PI / 4 + i * 1.7) * 0.5;
    const ox = cw * (i + 0.5) / n, oy = ch * 1.05;
    const ang = -Math.PI / 2 + sweep, len = ch * 1.3, w = 0.13;
    // Along a rotated frame (the same wedge): drawn with WebGL, each beam is one cached piece.
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, hexA(col, 0.28 * a));
    g.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(-w) * len, Math.sin(-w) * len);
    ctx.lineTo(Math.cos(w) * len, Math.sin(w) * len);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(a).toFixed(3)})`;
}

// ---------------------------------------------------------------- the card and the big screen

let mateSize = { w: 1, h: 1 }, singerSize = { w: 1, h: 1 };

/** A fan's head and shoulders, fitted to a w x h box with its top-left at (x, y). */
function drawPortrait(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, look: FanLook, pose: FanPose, seed: number, headroom = 0) {
  const lh = look.height;
  const sc = Math.min(h / ((228 + headroom) * lh), w / (120 - headroom / 2));
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  drawFan(c, x + w / 2, y + (322 + headroom) * sc * lh, sc, look, pose, { facing: 'front', seed });
  c.restore();
}

function renderCard(c: CanvasRenderingContext2D, gb: number, frame: number) {
  const { w, h } = mateSize, { dpr } = L;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#bfe3f5'); g.addColorStop(0.7, '#e9f3e3'); g.addColorStop(1, '#9fd08a');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  const f = G.round.mate;
  const { pose, look } = fanPose(f, gb, frame, false);
  drawPortrait(c, 0, 0, w, h, look, pose, f.seed);
}

const SINGER_MOVES: DanceMove[] = ['bounce', 'sway', 'clap', 'pump', 'wave', 'bounce', 'point', 'sway'];

function renderSinger(c: CanvasRenderingContext2D, gb: number, t: number, live: boolean) {
  const { w, h } = singerSize, { dpr } = L;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#2b1747'); g.addColorStop(1, '#0f1c3a');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  // Stage lights behind her, on the beat.
  const pulse = Math.exp(-frac(gb) * 4);
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const col = stageColour(gb, i);
    const x = w * (0.1 + 0.2 * i), y = h * (0.15 + 0.1 * Math.sin(gb * 0.5 + i));
    const rg = c.createRadialGradient(x, y, 0, x, y, h * 0.45);
    rg.addColorStop(0, hexA(col, 0.35 + 0.3 * pulse)); rg.addColorStop(1, hexA(col, 0));
    c.fillStyle = rg; c.fillRect(0, 0, w, h);
  }
  c.globalCompositeOperation = 'source-over';

  const react = G.clock < G.singer.until ? G.singer.kind : '';
  let p: SingerPose;
  if (react === 'cheer') p = { ...danceMove('jump', gb), mouth: 'ah', eyes: 'happy' };
  else if (react === 'crab') p = { ...POSES.armsUp, mouth: 'ah' };
  else if (react === 'shrug') p = { ...POSES.shrug };
  else if (G.mode === 'over') p = danceMove('wave', gb);
  // (gb is negative before the first downbeat, at the start of the song.)
  else p = danceMove(SINGER_MOVES[((Math.floor(gb / 8) % SINGER_MOVES.length) + SINGER_MOVES.length) % SINGER_MOVES.length], gb);
  const voc = live ? vocalAt(vocals, gb) : null;
  if (voc?.mouth && react !== 'shrug') p = { ...p, mouth: voc.mouth };
  else if (!react && (p.mouth === 'ah' || p.mouth === 'ee')) p = { ...p, mouth: 'smile' };
  if (p.eyes === 'open') p.eyes = eyesWithBlink('open', t, 3);
  p = paperPose(p, t, 11, 1, FPS);
  const sc = h / 205;
  drawSinger(c, w / 2, h + 150 * sc, sc, p, { light: { dayness: 0.9, tint: stageColour(gb), tintAmount: 0.12 } });
}

/** A polaroid of a found mate (in their new Crab Team claws). */
function polaroid(look: FanLook, seed: number, w: number): HTMLCanvasElement {
  const h = Math.round(w * 1.2), dpr = L.dpr;
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  c.style.width = `${w}px`; c.style.height = `${h}px`;
  const x = c.getContext('2d')!;
  x.scale(dpr, dpr);
  x.fillStyle = '#fbf8f0'; x.fillRect(0, 0, w, h);
  const m = w * 0.08, iw = w - 2 * m;
  const sky = ['#9ad1ff', '#ffd6a5', '#c3b1e1', '#b5e48c', '#ffc8dd'][Math.floor(hash01(seed, 1) * 5)];
  x.fillStyle = sky; x.fillRect(m, m, iw, iw);
  const pose = { ...fanMove('cheer', 0.25, 0, seed), mouth: 'grin' as const };
  drawPortrait(x, m, m, iw, iw, { ...look, hat: 'claws', hatColor: '#e63946' }, pose, seed, 34);
  c.style.transform = `rotate(${(hash01(seed, 2) - 0.5) * 12}deg)`;
  return c;
}

// ---------------------------------------------------------------- HUD

const ui = {
  score: $('score'), secs: $('secs'), fill: $('fill'), timer: $('timer'), found: $('found'), foundN: $('foundN'), mute: $('mute'),
  stamp: $('stamp'), title: $('titlePanel'), over: $('overPanel'), pause: $('pausePanel'),
};
const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>';

function setMuted(m: boolean) {
  audio.muted = m; sfxState.muted = m; store.muted = m;
  ui.mute.innerHTML = m ? ICON_OFF : ICON_ON;
  ui.mute.setAttribute('aria-label', m ? 'Unmute' : 'Mute');
}

let shownScore = -1, shownSecs = -1, shownFill = -1;
function updateHud() {
  if (shownScore !== G.score) { shownScore = G.score; ui.score.textContent = G.score.toLocaleString(); }
  const secs = Math.max(0, Math.ceil(G.timeLeft));
  if (shownSecs !== secs) { shownSecs = secs; ui.secs.textContent = String(secs); ui.timer.classList.toggle('low', secs <= 10 && G.mode === 'play'); }
  const fill = Math.round(clamp01(G.timeLeft / TUNE.maxTime) * 200) / 2;
  if (shownFill !== fill) { shownFill = fill; ui.fill.style.width = `${fill}%`; }
}

function popup(text: string, x: number, y: number, cls = '') {
  const e = document.createElement('div');
  e.className = `pop ${cls}`;
  e.textContent = text;
  e.style.left = `${clamp(x, 40, L.cw - 40)}px`; e.style.top = `${clamp(y, 30, L.ch - 20)}px`;
  e.addEventListener('animationend', () => e.remove());
  fx.append(e);
}

function flyPolaroid(look: FanLook, seed: number, x: number, y: number) {
  const p = polaroid(look, seed, 56);
  p.classList.add('flying');
  const rot = p.style.transform;
  p.style.transform = `translate(${x - 28}px, ${y - 34}px) ${rot} scale(1.4)`;
  document.body.append(p);
  const to = ui.found.getBoundingClientRect();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    p.style.transform = `translate(${to.left + to.width / 2 - 28}px, ${to.top + to.height / 2 - 34}px) rotate(-8deg) scale(0.35)`;
  }));
  setTimeout(() => {
    p.remove();
    ui.foundN.textContent = String(G.found);
    ui.found.classList.remove('bump'); void ui.found.offsetWidth; ui.found.classList.add('bump');
  }, 620);
}

// ---------------------------------------------------------------- game flow

function newRound() {
  G.roundSeed++;
  G.round = buildRound(level(), G.roundSeed, G.clock);
  ui.stamp.classList.remove('show');
}

function startGame() {
  initSfx();
  G.mode = 'play';
  G.score = 0; G.found = 0; G.streak = 0; G.timeLeft = TUNE.startTime; G.lastTick = 99;
  G.crabTeam = []; G.claw = null; G.cheerUntil = 0; G.singer.until = 0;
  G.nextClaw = G.clock + 14 + 8 * Math.random();
  G.roundSeed = Math.floor(Math.random() * 1e6);
  ui.foundN.textContent = '0';
  document.body.classList.remove('title');
  ui.title.hidden = true; ui.over.hidden = true;
  audio.currentTime = 0;
  audio.volume = 0.8;
  void audio.play().catch(() => { /* no autoplay: the game still works without music */ });
  newRound();
  countEvent(`${base}/start`, 'Lost in the Crowd: start');
}

function gameOver() {
  G.mode = 'over';
  G.overAt = G.clock;
  G.timeLeft = 0;
  G.claw = null;
  sfx.over();
  G.singer = { kind: '', until: 0 };
  const best = store.best;
  const isBest = G.score > best;
  if (isBest) store.best = G.score;
  $('result').textContent = G.found === 0 ? 'You didn’t find anyone. They’ll turn up.' : `You found ${G.found} mate${G.found === 1 ? '' : 's'}.`;
  $('final').textContent = G.score.toLocaleString();
  const bo = $('bestOver');
  bo.className = isBest && G.score > 0 ? 'best newbest' : 'best';
  bo.textContent = isBest && G.score > 0 ? (best > 0 ? 'New best score!' : 'Your first score. Now beat it.') : `Best: ${best.toLocaleString()}`;
  const album = $('album');
  album.replaceChildren(...G.crabTeam.slice(-40).map(m => polaroid(m.look, m.seed, Math.min(64, (L.cw - 80) / 5))));
  $('albumTitle').textContent = G.crabTeam.length ? 'Your Crab Team' : '';
  const bucket = G.found >= 30 ? '30+' : `${Math.floor(G.found / 5) * 5}-${Math.floor(G.found / 5) * 5 + 4}`;
  countEvent(`${base}/over-found-${bucket}`, `Lost in the Crowd: found ${bucket}`);
}

function found(x: number, y: number) {
  const r = G.round;
  r.foundAt = G.clock;
  G.found++;
  const secs = Math.max(0, G.clock - r.t0 - TUNE.popIn);
  G.streak = r.hinted ? 0 : G.streak + 1;
  const mult = 1 + 0.5 * Math.min(Math.max(G.streak - 1, 0), 4);
  const baseP = 100 + 20 * (r.level - 1);
  const speed = r.hinted ? 0 : Math.max(0, Math.round((7 - secs) * 25));
  const pts = Math.round((r.hinted ? baseP * 0.5 : baseP + speed) * mult);
  G.score += pts;
  const gain = TUNE.gain(r.level);
  G.timeLeft = Math.min(TUNE.maxTime, G.timeLeft + gain);
  G.crabTeam.push({ look: r.mate.look, seed: r.mate.seed });
  popup(`+${pts}`, x, y - 30);
  if (mult > 1) popup(`×${mult} streak`, x, y + 2, 'small');
  const tb = ui.timer.getBoundingClientRect();
  popup(`+${gain}s`, tb.left + tb.width / 2, tb.bottom + 14, 'time');
  ui.stamp.classList.add('show');
  G.singer = { kind: 'cheer', until: G.clock + 1.2 };
  sfx.found(G.streak);
  flyPolaroid(r.mate.look, r.mate.seed, x, y);
}

function wrong(f: GFan, x: number, y: number) {
  f.wrongAt = G.clock;
  G.streak = 0;
  G.timeLeft -= TUNE.wrongCost;
  G.wrongMarks.push({ x, y, at: G.clock });
  popup(`−${TUNE.wrongCost}s`, x, y - 34, 'bad');
  G.singer = { kind: 'shrug', until: G.clock + 0.9 };
  sfx.wrong();
  if (navigator.vibrate) navigator.vibrate(60);
}

function hitClaw(x: number, y: number) {
  G.claw!.hitAt = G.clock;
  G.timeLeft = Math.min(TUNE.maxTime, G.timeLeft + TUNE.crabBonus);
  G.score += TUNE.crabPoints;
  G.cheerUntil = G.clock + 1.8;
  G.singer = { kind: 'crab', until: G.clock + 1.6 };
  popup('THE CRAB!', x, y - 40, 'shout');
  setTimeout(() => popup('CRAB TEAM!', (L.x0 + L.x1) / 2, (L.y0 + L.ch) / 2, 'shout'), 450);
  popup(`+${TUNE.crabPoints}`, x, y + 10, 'small');
  const tb = ui.timer.getBoundingClientRect();
  popup(`+${TUNE.crabBonus}s`, tb.left + tb.width / 2, tb.bottom + 14, 'time');
  sfx.crab();
}

function onTap(x: number, y: number) {
  if (G.mode !== 'play' || G.paused) return;
  const r = G.round;
  if (r.foundAt || G.clock - r.t0 < 0.2) return;
  const { gb, frame } = musicTime();
  // Clawdia first: she is the biggest thing up there and only stays a moment.
  const c = clawState(gb);
  if (c?.live && Math.hypot(x - c.x, y - (c.y - 50 * c.s)) < Math.max(30, 150 * c.s)) { hitClaw(x, y); return; }
  // The frontmost person under the finger.
  let hit: GFan | null = null, hitBox: Box | null = null;
  const boxes = new Map<GFan, Box>();
  for (let k = r.rows.length - 1; k >= 0 && !hit; k--) {
    for (const f of r.rows[k]) {
      const b = fanBox(f, fanPose(f, gb, frame, false).pose);
      if (!b) continue;
      boxes.set(f, b);
      const hw = (36 * f.look.build + 10) * b.sx;
      const top = b.y - (300 + b.bob) * b.sy, bottom = b.y - 100 * b.sy;
      if (Math.abs(x - b.x) < hw && y > top && y < bottom) { hit = f; hitBox = b; break; }
    }
  }
  // Be generous with the mate: their head (or anywhere on them that isn't someone else's head) counts.
  const mb = boxes.get(r.mate) ?? fanBox(r.mate, fanPose(r.mate, gb, frame, false).pose);
  if (mb) {
    const mh = headOf(mb);
    const onHead = Math.hypot(x - mh.x, (y - mh.y) * 0.85) < mh.r;
    const otherHead = hit && hit !== r.mate && hitBox && (() => { const h = headOf(hitBox); return Math.hypot(x - h.x, y - h.y) < h.r * 0.8; })();
    if (hit === r.mate || onHead && !otherHead) { found(mh.x, mh.y); return; }
  }
  if (hit) wrong(hit, x, y);
}

function setPaused(p: boolean) {
  if (G.paused === p) return;
  G.paused = p;
  ui.pause.hidden = !p;
  if (p) audio.pause();
  else if (G.mode !== 'title') void audio.play().catch(() => {});
}

// ---------------------------------------------------------------- the loop

let lastReal = performance.now() / 1000;
/** Redraw the current frame at once (after a resize). */
let dirty = true;

function update(dt: number) {
  if (G.mode !== 'play') {
    if (G.mode === 'over' && ui.over.hidden && G.clock - G.overAt > 1.4) ui.over.hidden = false;
    return;
  }
  const r = G.round;
  if (r.foundAt) {
    if (G.clock - r.foundAt > TUNE.foundHold + TUNE.foundOut) newRound();
  } else if (G.clock - r.t0 > TUNE.popIn) {
    G.timeLeft -= dt;
    if (G.clock - r.t0 > TUNE.hint1 + 1) r.hinted = true;
  }
  const secs = Math.ceil(G.timeLeft);
  if (secs <= 5 && secs < G.lastTick && secs > 0) sfx.tick();
  G.lastTick = secs;
  if (G.timeLeft <= 0) { gameOver(); return; }
  // Clawdia pops up every 20-30 s.
  if (!G.claw && G.clock > G.nextClaw && !r.foundAt && G.clock - r.t0 > 1) {
    G.claw = { u: 0.12 + 0.76 * Math.random(), t: 1 / (r.rows.length - 1), t0: G.clock, hitAt: 0 };
    G.nextClaw = G.clock + 20 + 10 * Math.random();
  }
  if (G.claw && !clawState(0)) G.claw = null;
}

function loop(ms: number) {
  // Queue the next frame first, so one bad frame can't stop the game.
  requestAnimationFrame(loop);
  const now = ms / 1000;
  const dt = Math.min(0.1, Math.max(0, now - lastReal));
  lastReal = now;
  if (!G.paused) G.clock += dt;
  tickSongClock(now);
  update(G.paused ? 0 : dt);
  updateHud();
  G.wrongMarks = G.wrongMarks.filter(w => G.clock - w.at < 0.6);
  if (G.paused) { if (dirty) drawNow(musicTime()); }
  else paper(now);
  if (G.paused || document.hidden) gov.pause();
  else gov.tick(now);
}

// ---------------------------------------------------------------- paper frames, drawn ahead

/** The paper frame on screen, and the one being drawn off-page (for frame `step` of the music). */
let shown = { step: -1, live: false };
let job: null | {
  gen: Slices; done: boolean; step: number; live: boolean;
  /** The game clock at the frame's moment (set while its slices run). */
  clock: number;
  round: Round; sig: string; started: number;
} = null;
const ahead = new DrawAhead();

/** What a player should see at once: a frame being drawn is dropped when this changes. */
const sig = () => `${G.mode}|${G.round.foundAt}|${G.wrongMarks.at(-1)?.at ?? 0}|${G.claw?.hitAt ?? 0}|${G.singer.until}|${G.cheerUntil}`;

/** Draws the frame for `m` straight onto the page (after a resize or a jump in time). */
function drawNow(m: Music) {
  dirty = false;
  job = null;
  runAll(renderSteps(targets(true), m));
  surface.end();
  surface.present();
  shown = { step: m.frame, live: m.live };
  gov.paperFrame();
}

function copyOn(dst: CanvasRenderingContext2D, src: HTMLCanvasElement) {
  dst.save();
  dst.setTransform(1, 0, 0, 1, 0, 0);
  dst.globalAlpha = 1;
  dst.globalCompositeOperation = 'copy';
  dst.drawImage(src, 0, 0);
  dst.restore();
}

function paper(now: number) {
  const m = musicTime();
  // A resize, the song starting or stopping, or time going back (the song loops): draw now.
  if (dirty || m.live !== shown.live || m.frame < shown.step - 1) { drawNow(m); return; }
  if (job && (job.round !== G.round || job.sig !== sig() || job.live !== m.live)) job = null;
  // A finished frame goes on when its moment comes (late, if the device couldn't keep up).
  if (job?.done && m.frame >= job.step) {
    surface.present();
    if (G.mode !== 'title') { copyOn(mateX, backCard.c); copyOn(singerX, backSinger.c); }
    shown = { step: job.step, live: job.live };
    job = null;
    simulateSlowness();
    gov.paperFrame();
  }
  if (!job) {
    // Aim at the frame that will be due when this one is ready.
    const step = Math.max(shown.step + 1, Math.ceil((m.tau + ahead.lead) * FPS + 1e-6));
    job = {
      gen: renderSteps(targets(false), musicOfStep(step, m.live)), done: false, step, live: m.live,
      clock: G.clock + (step / FPS - m.tau), round: G.round, sig: sig(), started: now,
    };
  }
  if (job.done) return;
  const clock = G.clock;
  G.clock = job.clock;
  try { runSlices(job, surface.flush, SLICE_BUDGET, surface.afterSlice); }
  catch (e) { job = null; throw e; } // never put a half-drawn frame on screen
  finally { G.clock = clock; }
  if (!job) return;
  if (job.done) { surface.end(); ahead.done(performance.now() / 1000 - job.started); }
}

// ---------------------------------------------------------------- wiring

/** Analytics paths, e.g. /the-crab/find-your-mate/start (as the video's are /the-crab/video/...). */
const base = location.pathname.replace(/\.html$/, '');

/** Drawing resolution: lower on touch devices, and lowered further if frames reach the screen too slowly. */
const gov = new Governor({ start: startCap(2), remember: 'find-your-mate', onChange: () => relayout() });

function relayout() {
  L = computeLayout();
  mateSize = sizeCanvas(mateC, L.dpr);
  singerSize = sizeCanvas(singerC, L.dpr);
  backCard.c.width = mateC.width; backCard.c.height = mateC.height;
  backSinger.c.width = singerC.width; backSinger.c.height = singerC.height;
  job = null;
  ahead.reset();
  dirty = true;
}

canvas.addEventListener('pointerdown', e => { e.preventDefault(); onTap(e.clientX, e.clientY); });
$('play').addEventListener('click', startGame);
$('again').addEventListener('click', startGame);
$('resume').addEventListener('click', () => setPaused(false));
ui.mute.addEventListener('click', () => { initSfx(); setMuted(!audio.muted); });
window.addEventListener('resize', relayout);
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'play') setPaused(true); });
window.addEventListener('keydown', e => {
  if (e.key === 'm' || e.key === 'M') { initSfx(); setMuted(!audio.muted); }
  else if ((e.key === ' ' || e.key === 'Enter') && !ui.title.hidden) { e.preventDefault(); startGame(); }
  else if ((e.key === ' ' || e.key === 'Enter') && !ui.over.hidden) { e.preventDefault(); startGame(); }
  else if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && G.mode === 'play') setPaused(!G.paused);
  else if ((e.key === ' ' || e.key === 'Enter') && G.paused) { e.preventDefault(); setPaused(false); }
});

setMuted(store.muted);
const best = store.best;
$('bestTitle').textContent = best > 0 ? `Your best: ${best.toLocaleString()}` : '';
relayout();
// For poking at from the console (like window.crab on the video page).
(window as unknown as { crabGame: unknown }).crabGame = {
  G, get L() { return L; }, audio, TUNE, gov, ahead,
  /** Where the mate's head is on screen right now. */
  mateHead() { const { gb, frame } = musicTime(); const b = fanBox(G.round.mate, fanPose(G.round.mate, gb, frame, false).pose); return b && headOf(b); },
  tap: onTap,
  /** Run the game clock forward (for testing in a background tab, where rAF barely runs). */
  advance(s: number) { for (let k = 0; k < s / 0.05; k++) { G.clock += 0.05; update(0.05); } dirty = true; },
  /** Average ms to draw a frame (crowd, card and screen; the scenery redraws every third frame as in play). */
  bench(n = 24) {
    const t0 = performance.now();
    for (let k = 0; k < n; k++) { G.clock += 1 / FPS; drawNow(musicTime()); }
    return (performance.now() - t0) / n;
  },
};
// The title screen: a crowd dancing behind the card.
G.round = buildRound(6, 4242, -1);
requestAnimationFrame(loop);
