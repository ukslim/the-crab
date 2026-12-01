// Crab Team! A score-attack rhythm game to The Crab.
//
// Paper crabs crowd-surf from the singer's feet down three lanes; bop each one as it reaches the
// ring your Crab Team holds up. When the singer calls "THE CRAB!", shout back on the CRAB! and
// TEAM! cards (any lane, or anywhere on a touch screen). Hits keep the crowd going and grow the Crab
// Team; misses drain the crowd, and if it empties they wander off and the run ends early.
//
// The chart comes from the song (chart.ts). Time comes from the audio element, smoothed against
// performance.now() so notes move evenly, minus the player's timing offset. Three canvases: the
// paper world (12 fps steps), the highway (every frame), and the catchers (12 fps steps).

import { beatAt, timeOfBeat, type Timeline } from '../timeline';
import { buildSong, keyAt, type KeyName } from '../video/song';
import { buildVocals, type Phrase } from '../video/vocals';
import { buildChart, type Chart, type Difficulty, type Lane, type Note } from './chart';
import { makeView, drawScene, drawCatchers, CROWD_JOINERS, type View, type SceneState, type CatcherState } from './scene';
import { drawHighway, project, effects, Sprites, LANE_COLOURS, type NoteView } from './highway';
import { sfx, initSfx, sfxState } from '../game/sfx';
import { countEvent } from '../analytics';

/** GoatCounter events, except from the test bot (?auto). */
const track = (path: string, title: string) => { if (!params.has('auto')) countEvent(path, title); };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- tuning

const TUNE = {
  /** Judgement windows, seconds either side. */
  perfect: 0.05,
  good: 0.095,
  ok: 0.14,
  points: { perfect: 300, good: 200, ok: 100 },
  /** Points per half beat while holding. */
  holdTick: 25,
  /** Combo needed per step of the multiplier (x1..x4). */
  multStep: 10,
  /** Crowd hype: start, and what each result does to it. */
  hype: { start: 0.55, perfect: 0.024, good: 0.018, ok: 0.008, miss: -0.075, missHard: -0.085, drop: -0.04, holdDone: 0.012 },
  /** A held note counts as complete if let go this close to the end. */
  holdSlack: 0.12,
};

const FPS = 12;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const clamp01 = (x: number) => clamp(x, 0, 1);

// ---------------------------------------------------------------- data and audio

const [tl, shots] = await Promise.all([
  fetch('timeline.json').then(r => r.json()) as Promise<Timeline>,
  fetch('shots.json').then(r => r.json()) as Promise<{ keys: Record<KeyName, [number, number][]>; endBeat: number }>,
]);
const song = buildSong(tl, shots.keys, shots.endBeat);
const vocals = buildVocals(tl);
const charts: Record<Difficulty, Chart> = { normal: buildChart(tl, 'normal'), hard: buildChart(tl, 'hard') };
const SONG_END = tl.grid.beats.length ? timeOfBeat(tl.grid, beatAt(tl.grid, tl.stab) + 4) : 181;

const audio = new Audio(tl.audio);
audio.preload = 'auto';
audio.volume = 0.9;

const params = new URLSearchParams(location.search);
const store = {
  get(k: string) { try { return localStorage.getItem(`crab-team-${k}`); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(`crab-team-${k}`, v); } catch { /* private mode */ } },
};
const best = (d: Difficulty) => +(store.get(`best-${d}`) ?? 0) || 0;

// ---------------------------------------------------------------- the song clock

/**
 * audio.currentTime moves in coarse steps on some browsers, so the clock runs on performance.now()
 * from an anchor that is nudged towards currentTime whenever it changes (and reset on a jump).
 */
const clock = {
  a0: 0, p0: 0, lastA: -1, live: false,
  sync(p: number) {
    const a = audio.currentTime;
    if (audio.paused || audio.ended || a <= 0) { this.live = false; this.a0 = a; this.p0 = p; this.lastA = a; return; }
    if (!this.live) { this.live = true; this.a0 = a; this.p0 = p; this.lastA = a; return; }
    if (a !== this.lastA) {
      this.lastA = a;
      const err = a - this.at(p);
      if (Math.abs(err) > 0.2) { this.a0 = a; this.p0 = p; } else this.a0 += err * 0.08;
    }
  },
  /** Song time at performance time p (seconds). */
  at(p: number) { return this.live ? this.a0 + (p - this.p0) * audio.playbackRate : this.a0; },
};

/** Player's timing offset, seconds (positive: the sound reaches them late, so judge later). */
let offset = (+(store.get('offset-ms') ?? 0) || 0) / 1000;

// ---------------------------------------------------------------- elements and layout

const bgC = $<HTMLCanvasElement>('bg'), playC = $<HTMLCanvasElement>('highway'), frontC = $<HTMLCanvasElement>('front');
const bgX = bgC.getContext('2d')!, playX = playC.getContext('2d')!, frontX = frontC.getContext('2d')!;
const sprites = new Sprites();
let V: View;

function relayout() {
  const cw = window.innerWidth, ch = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, cw * ch > 1.4e6 ? 1.5 : 2);
  V = makeView(cw, ch, dpr);
  for (const c of [bgC, playC, frontC]) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
  sprites.resize(V);
  // The combo counter sits beside the highway (never over the notes).
  const at = project(V, -1.5, ch < 480 ? 0.2 : 0.5);
  ui.combo.style.top = `${at.y}px`;
  ui.combo.style.left = `${Math.max(46, at.x - Math.min(70, V.laneW * 0.6))}px`;
  lastStep = '';
}

// ---------------------------------------------------------------- game state

type Mode = 'title' | 'play' | 'failed' | 'done';
type Res = '' | 'perfect' | 'good' | 'ok' | 'miss';
interface NS { res: Res; hold: '' | 'holding' | 'done' | 'dropped'; nextTick: number }

const G = {
  mode: 'title' as Mode,
  difficulty: (store.get('difficulty') === 'hard' ? 'hard' : 'normal') as Difficulty,
  chart: null as unknown as Chart,
  ns: [] as NS[],
  /** Index of the first note still to be judged. */
  first: 0,
  score: 0, combo: 0, maxCombo: 0, hype: TUNE.hype.start, team: 0,
  counts: { perfect: 0, good: 0, ok: 0, miss: 0 },
  /** Timing errors of hits (seconds, + late), for the calibration hint. */
  errors: [] as number[],
  paused: false,
  countdown: 0,
  /** Real-time clock (seconds), and when the run ended on it. */
  clock: 0, endClock: 0,
  /** Game time when the run ended. */
  endT: 0,
  lastShout: -99,
  auto: params.has('auto'),
  /** Attract mode on the title screen: the bot plays chorus 1 without sound. */
  demoT0: 21.6, demoT1: 37,
};

const lanes: { press: number; hit: number; miss: number; down: number; holding: number }[] =
  [0, 1, 2].map(() => ({ press: -99, hit: -99, miss: -99, down: 0, holding: -1 }));

function resetRun(d: Difficulty) {
  G.difficulty = d;
  G.chart = charts[d];
  G.ns = G.chart.notes.map(() => ({ res: '' as Res, hold: '' as NS['hold'], nextTick: 0 }));
  G.first = 0;
  G.score = 0; G.combo = 0; G.maxCombo = 0; G.hype = TUNE.hype.start; G.team = 0;
  G.counts = { perfect: 0, good: 0, ok: 0, miss: 0 };
  G.errors = [];
  G.lastShout = -99;
  for (const l of lanes) { l.press = l.hit = l.miss = -99; l.down = 0; l.holding = -1; }
  effects.clear();
}

/** Game time (song seconds, offset applied) at performance time p. */
function gameTime(p: number): number {
  if (G.mode === 'title') {
    const len = G.demoT1 - G.demoT0;
    return G.demoT0 + (p % len);
  }
  if (G.mode === 'failed' || G.mode === 'done') return G.endT + (G.clock - G.endClock) * (G.mode === 'failed' ? 0.2 : 1);
  return clock.at(p) - offset;
}

const mult = () => 1 + Math.min(3, Math.floor(G.combo / TUNE.multStep));

// ---------------------------------------------------------------- judging

function judge(i: number, dt: number) {
  const n = G.chart.notes[i], s = G.ns[i];
  const a = Math.abs(dt);
  const res: Res = a <= TUNE.perfect ? 'perfect' : a <= TUNE.good ? 'good' : 'ok';
  s.res = res;
  G.counts[res]++;
  G.combo++;
  G.maxCombo = Math.max(G.maxCombo, G.combo);
  G.score += TUNE.points[res] * mult() * (n.big ? 4 : 1);
  G.hype = clamp01(G.hype + TUNE.hype[res]);
  if (G.mode === 'play' && !G.auto) G.errors.push(dt);
  const now = G.clock;
  if (n.kind === 'shout') {
    G.lastShout = now;
    if (res !== 'ok' && G.team < CROWD_JOINERS) G.team += n.big ? 12 : 1 + (G.team > 20 ? 1 : 0);
    G.team = Math.min(G.team, CROWD_JOINERS);
    const p = project(V, 0, 0);
    effects.burst(now, p.x, p.y - V.laneW * 0.2, n.big ? 90 : 26, V.laneW * (n.big ? 3 : 1.6), n.id);
    if (G.mode === 'play') pop(n.word, V.xC, V.hitY - V.laneW * 1.1, 'shout');
    for (const l of lanes) l.hit = now;
  } else {
    const l = lanes[n.lane];
    l.hit = now;
    if (n.kind === 'hold') { s.hold = 'holding'; s.nextTick = n.t + (n.te - n.t) / Math.max(1, Math.round((n.be - n.b) * 2)); l.holding = i; }
    else effects.fly(now, V, n.lane, paintOf(n), sprites.base * sizeOf(n), n.id);
    if (res === 'perfect') effects.ring(now, V, n.lane, LANE_COLOURS[n.lane]);
  }
  if (G.mode === 'play') {
    const x = n.kind === 'shout' ? V.xC : V.xC + (n.lane - 1) * V.laneW;
    pop(res === 'perfect' ? 'Perfect!' : res === 'good' ? 'Good' : 'OK', x, V.hitY - V.laneW * (n.kind === 'shout' ? 0.45 : 0.62), n.kind === 'shout' ? `${res} note` : res);
    if (G.combo > 0 && G.combo % 25 === 0) { sfx.crab(); }
  }
  frontDirty = true;
}

function miss(i: number) {
  const n = G.chart.notes[i], s = G.ns[i];
  s.res = 'miss';
  G.counts.miss++;
  G.combo = 0;
  // Misses in the intro warm-up cost less, while people find their feet.
  const warm = n.b < (song.sections.find(x => x.kind === 'verse')?.b0 ?? 16) ? 0.4 : 1;
  G.hype = clamp01(G.hype + warm * (G.difficulty === 'hard' ? TUNE.hype.missHard : TUNE.hype.miss));
  const now = G.clock;
  if (n.kind !== 'shout') { lanes[n.lane].miss = now; effects.fall(now, V, n.lane, paintOf(n), sprites.base * sizeOf(n), n.id); }
  else for (const l of lanes) l.miss = now;
  if (G.mode === 'play') {
    pop('Miss', n.kind === 'shout' ? V.xC : V.xC + (n.lane - 1) * V.laneW, V.hitY - V.laneW * 0.5, 'miss');
    sfx.wrong();
  }
  frontDirty = true;
}

function endHold(i: number, T: number) {
  const n = G.chart.notes[i], s = G.ns[i];
  lanes[n.lane].holding = -1;
  if (T >= n.te - TUNE.holdSlack) {
    s.hold = 'done';
    G.hype = clamp01(G.hype + TUNE.hype.holdDone);
    G.score += TUNE.points.perfect * mult();
    effects.fly(G.clock, V, n.lane, paintOf(n), sprites.base * sizeOf(n), n.id);
    effects.ring(G.clock, V, n.lane, LANE_COLOURS[n.lane]);
  } else {
    s.hold = 'dropped';
    G.combo = 0;
    G.hype = clamp01(G.hype + TUNE.hype.drop);
    if (G.mode === 'play') pop('Let go', V.xC + (n.lane - 1) * V.laneW, V.hitY - V.laneW * 0.5, 'miss');
  }
  frontDirty = true;
}

/** A lane was pressed (lane -1: the shout key, which only answers cards). `p`: performance time of the event, seconds. */
function press(lane: Lane | -1, p: number) {
  if (lane >= 0) { lanes[lane].press = G.clock; lanes[lane].down++; effects.beam(G.clock, lane); frontDirty = true; }
  if (G.mode !== 'play' || G.paused || G.countdown > 0 || G.auto) return;
  const T = gameTime(p);
  const notes = G.chart.notes;
  let bestI = -1, bestA = Infinity;
  for (let i = G.first; i < notes.length && notes[i].t <= T + TUNE.ok; i++) {
    const n = notes[i];
    if (G.ns[i].res) continue;
    if (n.kind !== 'shout' && n.lane !== lane) continue;
    const a = Math.abs(T - n.t);
    if (a <= TUNE.ok && a < bestA) { bestA = a; bestI = i; }
  }
  if (bestI >= 0) judge(bestI, T - notes[bestI].t);
}

function release(lane: Lane, p: number) {
  const l = lanes[lane];
  l.down = Math.max(0, l.down - 1);
  if (l.down > 0 || G.auto) return;
  if (l.holding >= 0 && G.mode === 'play') endHold(l.holding, gameTime(p));
  frontDirty = true;
}

// ---------------------------------------------------------------- the run

function update(p: number) {
  if (G.mode === 'failed' || G.mode === 'done') {
    if (ui.over.hidden && G.clock - G.endClock > (G.mode === 'done' ? 2.6 : 2)) showResults();
    return;
  }
  if (G.paused) return;
  const T = gameTime(p);
  const notes = G.chart.notes;
  if (G.mode === 'title') {
    // The demo loops: start the notes afresh when it wraps.
    if (G.ns.some((s, i) => s.res && notes[i].t > T + 0.5)) resetRun(G.difficulty);
  }
  // The bot (attract mode, ?auto): every note dead on time, holds held to the end.
  if (G.mode === 'title' || G.auto) {
    for (let i = G.first; i < notes.length && notes[i].t <= T; i++) {
      if (G.ns[i].res) continue;
      judge(i, 0);
      if (notes[i].kind !== 'shout') { lanes[notes[i].lane].press = G.clock; effects.beam(G.clock, notes[i].lane); }
    }
  }
  // Holds: points while held, done at the end.
  for (const l of lanes) {
    if (l.holding < 0) continue;
    const n = notes[l.holding], s = G.ns[l.holding];
    const step = (n.te - n.t) / Math.max(1, Math.round((n.be - n.b) * 2));
    while (s.nextTick <= Math.min(T, n.te) + 1e-6) { G.score += TUNE.holdTick * mult(); s.nextTick += step; }
    if (T >= n.te) endHold(l.holding, T);
  }
  // Misses.
  for (let i = G.first; i < notes.length && notes[i].t < T - TUNE.ok; i++) if (!G.ns[i].res) miss(i);
  while (G.first < notes.length && G.ns[G.first].res && G.ns[G.first].hold !== 'holding') G.first++;

  if (G.mode !== 'play') return;
  if (G.hype <= 0) { fail(T); return; }
  const last = notes[notes.length - 1];
  if (T > last.te + 0.9 && G.first >= notes.length) finish(T);
}

function startRun() {
  initSfx();
  ui.title.hidden = true; ui.over.hidden = true; ui.pause.hidden = true;
  document.body.classList.remove('title');
  resetRun(G.difficulty);
  store.set('difficulty', G.difficulty);
  G.mode = 'play';
  G.paused = false;
  const t0 = +(params.get('t') ?? 0) || 0;
  if (t0 > 0) for (let i = 0; i < G.chart.notes.length && G.chart.notes[i].t < t0 + 0.5; i++) G.ns[i].res = 'perfect';
  audio.pause();
  audio.playbackRate = 1;
  audio.preservesPitch = true;
  audio.volume = 0.9;
  audio.currentTime = t0;
  clock.live = false; clock.a0 = t0;
  void audio.play().catch(() => { /* blocked: the first tap will try again */ });
  lyricKey = '';
  track(`${base}/start-${G.difficulty}`, `Crab Team!: start (${G.difficulty})`);
}

function fail(T: number) {
  G.mode = 'failed';
  G.endT = T; G.endClock = G.clock;
  for (const l of lanes) l.holding = -1;
  sfx.over();
  // The tape slows to a stop.
  audio.preservesPitch = false;
  const t0 = performance.now();
  const slow = () => {
    const k = (performance.now() - t0) / 1400;
    if (k >= 1 || G.mode !== 'failed') { audio.pause(); audio.playbackRate = 1; return; }
    audio.playbackRate = Math.max(0.25, 1 - 0.75 * k);
    audio.volume = 0.9 * (1 - k);
    requestAnimationFrame(slow);
  };
  requestAnimationFrame(slow);
  const sec = tl.sections.find(s => T >= s.start && T < s.end)?.id ?? 'end';
  track(`${base}/failed-${G.difficulty}-${sec}`, `Crab Team!: crowd left in ${sec} (${G.difficulty})`);
}

function finish(T: number) {
  G.mode = 'done';
  G.endT = T; G.endClock = G.clock;
  const p = project(V, 0, 0.5);
  effects.burst(G.clock, p.x, p.y, 120, V.laneW * 3.5, 7);
  track(`${base}/finished-${G.difficulty}-${accBucket()}`, `Crab Team!: finished, accuracy ${accBucket()} (${G.difficulty})`);
}

function accuracy() {
  const c = G.counts, total = c.perfect + c.good + c.ok + c.miss;
  return total ? (c.perfect + 0.7 * c.good + 0.4 * c.ok) / total : 0;
}
const accBucket = () => `${Math.min(90, Math.floor(accuracy() * 10) * 10)}`;

function showResults() {
  const done = G.mode === 'done';
  const c = G.counts;
  const acc = accuracy();
  $('overTitle').textContent = done ? "That's the set!" : 'The crowd wandered off.';
  const allHit = c.miss === 0 && G.ns.every(s => s.hold !== 'dropped');
  $('result').textContent = done
    ? (allHit ? 'Every crab, every call. Full combo!' : c.miss < 10 ? 'The Crab Team will remember this.' : 'You made it to the end of the song.')
    : `They went looking for the crab ${Math.round(100 * G.endT / SONG_END)}% of the way through the song.`;
  $('final').textContent = G.score.toLocaleString();
  const stars = !done ? Math.min(2, Math.floor(acc * 3)) : acc > 0.95 ? 5 : acc > 0.85 ? 4 : acc > 0.7 ? 3 : acc > 0.5 ? 2 : 1;
  $('claws').innerHTML = [0, 1, 2, 3, 4].map(i => `<span class="${i < stars ? '' : 'off'}">🦀</span>`).join('');
  $('sPerfect').textContent = String(c.perfect); $('sGood').textContent = String(c.good); $('sOk').textContent = String(c.ok); $('sMiss').textContent = String(c.miss);
  $('sCombo').textContent = String(G.maxCombo); $('sAcc').textContent = `${Math.round(acc * 100)}%`; $('sTeam').textContent = String(G.team);
  const prev = best(G.difficulty);
  const isBest = G.score > prev && !G.auto;
  if (isBest) store.set(`best-${G.difficulty}`, String(G.score));
  const bo = $('bestOver');
  bo.className = isBest ? 'best newbest' : 'best';
  const dn = G.difficulty === 'hard' ? 'Hard' : 'Normal';
  bo.textContent = isBest ? (prev > 0 ? `New best on ${dn}!` : `Your first score on ${dn}. Now beat it.`) : prev > 0 ? `Best on ${dn}: ${prev.toLocaleString()}` : '';
  // Timing hint: if most hits were consistently early or late, offer to shift the timing.
  const e = [...G.errors].sort((a, b) => a - b);
  const med = e.length ? e[Math.floor(e.length / 2)] : 0;
  pendingShift = 0;
  if (e.length >= 20 && Math.abs(med) >= 0.025) {
    pendingShift = Math.round(med * 1000 / 5) * 5;
    $('calibText').textContent = `You tapped about ${Math.abs(pendingShift)} ms ${pendingShift > 0 ? 'late' : 'early'} on average (often the headphones or speaker).`;
    $('calib').hidden = false;
  } else $('calib').hidden = true;
  ui.over.hidden = false;
  ($('again') as HTMLButtonElement).focus({ preventScroll: true });
}
let pendingShift = 0;

function setOffset(ms: number) {
  ms = clamp(Math.round(ms), -300, 400);
  offset = ms / 1000;
  store.set('offset-ms', String(ms));
  $('tVal').textContent = `${ms > 0 ? '+' : ''}${ms} ms`;
}

function toTitle() {
  audio.pause();
  G.mode = 'title';
  G.paused = false;
  G.auto = params.has('auto');
  ui.over.hidden = true; ui.pause.hidden = true; ui.title.hidden = false;
  document.body.classList.add('title');
  resetRun(G.difficulty);
  updateTitle();
}

function setPaused(p: boolean) {
  if (G.mode !== 'play' || G.paused === p) return;
  G.paused = p;
  ui.pause.hidden = !p;
  if (p) { audio.pause(); G.countdown = 0; ui.count.textContent = ''; }
  else {
    // Count back in (on the paused picture) before the music starts again.
    G.countdown = 3;
    const tick = () => {
      if (!G.paused && G.countdown > 0 && G.mode === 'play') {
        ui.count.textContent = String(G.countdown);
        G.countdown--;
        setTimeout(tick, 450);
      } else {
        ui.count.textContent = '';
        G.countdown = 0;
        if (!G.paused && G.mode === 'play') void audio.play().catch(() => {});
      }
    };
    tick();
  }
}

// ---------------------------------------------------------------- HUD

const ui = {
  pts: $('pts'), mult: $('mult'), fill: $('fill'), hype: $('hype'), progress: $('progress'), mute: $('mute'),
  lyric: $('lyric'), combo: $('combo'), comboN: $('comboN'), fx: $('fx'), count: $('count'),
  title: $('titlePanel'), over: $('overPanel'), pause: $('pausePanel'),
};
const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>';

function setMuted(m: boolean) {
  audio.muted = m; sfxState.muted = m; store.set('muted', m ? '1' : '0');
  ui.mute.innerHTML = m ? ICON_OFF : ICON_ON;
  ui.mute.setAttribute('aria-label', m ? 'Unmute' : 'Mute');
}

function pop(text: string, x: number, y: number, cls: string) {
  const e = document.createElement('div');
  e.className = `pop ${cls}`;
  e.textContent = text;
  e.style.left = `${clamp(x, 50, V.cw - 50)}px`; e.style.top = `${clamp(y, 30, V.ch - 20)}px`;
  e.addEventListener('animationend', () => e.remove());
  ui.fx.append(e);
  while (ui.fx.childElementCount > 12) ui.fx.firstElementChild!.remove();
}

const shown = { score: -1, mult: -1, fill: -1, combo: -1, prog: -1, low: false, high: false };
function updateHud(T: number) {
  if (shown.score !== G.score) { shown.score = G.score; ui.pts.textContent = G.score.toLocaleString(); }
  const m = mult();
  if (shown.mult !== m) { shown.mult = m; ui.mult.textContent = m > 1 ? `×${m}` : ''; }
  const fill = Math.round(G.hype * 200) / 2;
  if (shown.fill !== fill) {
    shown.fill = fill; ui.fill.style.width = `${fill}%`;
    const low = G.hype < 0.25 && G.mode === 'play', high = G.hype > 0.85;
    if (low !== shown.low) { shown.low = low; ui.hype.classList.toggle('low', low); }
    if (high !== shown.high) { shown.high = high; ui.hype.classList.toggle('high', high); }
  }
  const prog = Math.round(clamp01(T / SONG_END) * 400) / 4;
  if (shown.prog !== prog) { shown.prog = prog; ui.progress.style.width = `${prog}%`; }
  const c = G.mode === 'title' ? 0 : G.combo;
  if (shown.combo !== c) {
    if (c > shown.combo && c % 10 === 0) { ui.combo.classList.remove('bump'); void ui.combo.offsetWidth; ui.combo.classList.add('bump'); }
    shown.combo = c;
    ui.comboN.textContent = String(c);
    ui.combo.classList.toggle('hide', c < 5);
  }
}

// The lyric strip: the current line, words lighting up as they are sung, crowd parts in red.
interface Tok { text: string; b: number; crowd: boolean; el: HTMLSpanElement }
let lyricKey = '';
let toks: Tok[] = [];
function phraseTokens(p: Phrase): { text: string; b: number; crowd: boolean }[] {
  if (p.kind === 'along') return [{ text: 'Ba-da da,', b: p.b0, crowd: false }, { text: 'ba-da da…', b: p.b0 + 2, crowd: false }];
  const words = p.text.split(/\s+/);
  const syls = vocals.syls.filter(s => s.b0 >= p.b0 - 0.01 && s.b0 < p.b1);
  const out: { text: string; b: number; crowd: boolean }[] = [];
  let si = 0, crowd = false;
  for (const w of words) {
    if (w.startsWith('(')) crowd = true;
    // The first syllable that belongs to this word (syllables carry their word's text).
    const bare = w.replace(/[^\w']/g, '').toLowerCase();
    while (si < syls.length && syls[si].word.replace(/[^\w']/g, '').toLowerCase() !== bare) si++;
    const b = si < syls.length ? syls[si].b0 : (out[out.length - 1]?.b ?? p.b0) + 0.5;
    out.push({ text: w.replace(/[()]/g, ''), b, crowd });
    if (si < syls.length) si++;
    if (/\)/.test(w)) crowd = false;
  }
  return out;
}
function updateLyric(gb: number) {
  if (G.mode !== 'play') { if (lyricKey !== 'none') { lyricKey = 'none'; ui.lyric.replaceChildren(); } return; }
  const p = vocals.phrases.find(q => gb >= q.b0 - 1 && gb < q.b1 + 0.5 && !(vocals.phrases.some(r => r !== q && gb >= r.b0 - 1 && r.b0 > q.b0)));
  const key = p ? `${p.b0}` : '';
  if (key !== lyricKey) {
    lyricKey = key;
    toks = p ? phraseTokens(p).map(t => {
      const el = document.createElement('span');
      el.textContent = t.text;
      if (t.crowd) el.className = 'crowd';
      return { ...t, el };
    }) : [];
    ui.lyric.replaceChildren(...toks.flatMap((t, i) => (i ? [document.createTextNode(' '), t.el] : [t.el])));
  }
  for (const t of toks) { const on = gb >= t.b - 0.1; if (t.el.classList.contains('on') !== on) t.el.classList.toggle('on', on); }
}

// ---------------------------------------------------------------- rendering

let lastStep = '';
let frontDirty = true;

/** The stepped paper frame for game time T: 12 fps, with the step grid restarting on every beat. */
function paperStep(T: number) {
  const gbRaw = beatAt(tl.grid, T);
  const tA = timeOfBeat(tl.grid, Math.floor(gbRaw));
  const ts = tA + Math.floor(Math.max(0, T - tA) * FPS) / FPS;
  return { ts, gb: beatAt(tl.grid, ts), frame: Math.round(ts * FPS * 4) };
}

function sceneState(T: number): SceneState {
  const { ts, gb, frame } = paperStep(T);
  // Once the run is over the paper keeps wobbling on the real clock.
  const fr = G.mode === 'failed' || G.mode === 'done' ? frame + Math.floor((G.clock - G.endClock) * FPS) * 7 : frame;
  return {
    song, gb, ts, frame: fr, pulse: Math.exp(-(((gb % 1) + 1) % 1) * 5),
    hype: G.mode === 'title' ? 0.75 : G.hype, team: G.mode === 'title' ? 30 : G.team,
    sinceShout: G.clock - G.lastShout, mode: G.mode, sinceEnd: G.clock - G.endClock,
  };
}

const paintOf = (n: Note): 'red' | 'pink' => (song.ev.pink && n.b >= song.ev.pink[0] && n.b < song.ev.pink[1] ? 'pink' : 'red');
const sizeOf = (n: Note) => (song.ev.tall && n.b >= song.ev.tall[0] - 0.6 && n.b < song.ev.tall[1] ? 1.55 : 1);

function render(T: number) {
  const st = sceneState(T);
  const key = `${st.ts.toFixed(4)}|${st.frame}|${G.mode}`;
  if (key !== lastStep) {
    lastStep = key;
    drawScene(bgX, V, st);
    frontDirty = true;
  }
  if (frontDirty) {
    // Also redrawn between paper frames when a lane is pressed, so the catchers react straight away.
    frontDirty = false;
    frontX.setTransform(1, 0, 0, 1, 0, 0);
    frontX.clearRect(0, 0, frontC.width, frontC.height);
    const cs: CatcherState[] = lanes.map(l => ({
      sincePress: l.down > 0 ? 0 : G.clock - l.press, sinceHit: G.clock - l.hit, sinceMiss: G.clock - l.miss, holding: l.holding >= 0,
    }));
    drawCatchers(frontX, V, st, cs);
  }
  // The highway, every frame.
  const ap = G.chart.approach;
  const notes: NoteView[] = [];
  for (let i = Math.max(0, G.first - 4); i < G.chart.notes.length; i++) {
    const n = G.chart.notes[i];
    if (n.t > T + ap) break;
    const s = G.ns[i];
    const holdLive = n.kind === 'hold' && (s.hold === 'holding' || s.hold === 'dropped') && n.te > T - 0.3;
    if (s.res && !holdLive) continue;
    notes.push({ note: n, state: s.hold === 'holding' ? 'holding' : s.hold === 'dropped' ? 'dropped' : '', paint: paintOf(n), size: sizeOf(n) });
  }
  const beats: [number, boolean][] = [];
  for (let b = Math.ceil(beatAt(tl.grid, T)); ; b++) {
    const t = timeOfBeat(tl.grid, b);
    if (t > T + ap || b > 400) break;
    beats.push([t, b % 4 === 0]);
  }
  const night = 1 - clamp01(keyAt(song.keys.dayness, st.gb));
  drawHighway(playX, V, sprites, {
    T, approach: ap, beats, notes, pressed: lanes.map(l => l.down > 0 || G.clock - l.press < 0.08), pulse: st.pulse, frame: st.frame, night,
    alpha: G.mode === 'failed' ? Math.max(0, 1 - (G.clock - G.endClock) / 1.2) : G.mode === 'done' ? Math.max(0, 1 - (G.clock - G.endClock) / 2) : G.mode === 'title' ? 0.85 : 1,
    now: G.clock,
  });
}

// ---------------------------------------------------------------- the loop

let lastP = performance.now() / 1000;
function loop(ms: number) {
  requestAnimationFrame(loop);
  const p = ms / 1000;
  const dt = Math.min(0.1, Math.max(0, p - lastP));
  lastP = p;
  if (!G.paused) G.clock += dt;
  clock.sync(performance.now() / 1000);
  update(p);
  const T = gameTime(p);
  updateHud(T);
  updateLyric(beatAt(tl.grid, T));
  render(T);
}

// ---------------------------------------------------------------- input

const KEYS: Record<string, Lane | -1> = {
  ArrowLeft: 0, KeyA: 0, KeyJ: 0, KeyZ: 0,
  ArrowDown: 1, ArrowUp: 1, KeyS: 1, KeyK: 1, KeyX: 1,
  ArrowRight: 2, KeyD: 2, KeyL: 2, KeyC: 2,
  Space: -1,
};
const evTime = (e: Event) => (e.timeStamp > 0 && Math.abs(e.timeStamp - performance.now()) < 1000 ? e.timeStamp : performance.now()) / 1000;
const laneAt = (x: number): Lane => clamp(Math.round((x - V.xC) / V.laneW) + 1, 0, 2) as Lane;
const pointers = new Map<number, Lane>();

frontC.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (G.mode === 'play' && audio.paused && !G.paused && G.countdown === 0) void audio.play().catch(() => {});
  const lane = laneAt(e.clientX);
  pointers.set(e.pointerId, lane);
  try { frontC.setPointerCapture(e.pointerId); } catch { /* fine */ }
  press(lane, evTime(e));
});
const lift = (e: PointerEvent) => {
  const lane = pointers.get(e.pointerId);
  if (lane === undefined) return;
  pointers.delete(e.pointerId);
  release(lane, evTime(e));
};
frontC.addEventListener('pointerup', lift);
frontC.addEventListener('pointercancel', lift);
frontC.addEventListener('contextmenu', e => e.preventDefault());

const held = new Set<string>();
window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.code;
  if (k in KEYS && G.mode === 'play' && !G.paused) {
    e.preventDefault();
    if (e.repeat || held.has(k)) return;
    held.add(k);
    const lane = KEYS[k];
    press(lane, evTime(e));
    return;
  }
  if (k === 'KeyM') { initSfx(); setMuted(!audio.muted); }
  else if ((k === 'KeyP' || k === 'Escape') && G.mode === 'play') setPaused(!G.paused);
  else if ((k === 'Space' || k === 'Enter') && !ui.title.hidden) { e.preventDefault(); startRun(); }
  else if ((k === 'Space' || k === 'Enter') && !ui.over.hidden) { e.preventDefault(); startRun(); }
  else if ((k === 'Space' || k === 'Enter') && G.paused) { e.preventDefault(); setPaused(false); }
});
window.addEventListener('keyup', e => {
  const k = e.code;
  if (!held.has(k)) return;
  held.delete(k);
  const lane = KEYS[k];
  if (lane >= 0) release(lane as Lane, evTime(e));
});
window.addEventListener('blur', () => {
  for (const k of held) { const lane = KEYS[k]; if (lane >= 0) release(lane as Lane, performance.now() / 1000); }
  held.clear();
});

// ---------------------------------------------------------------- wiring

/** Analytics paths, e.g. /the-crab/crab-team/start-normal. */
const base = location.pathname.replace(/\.html$/, '');

function updateTitle() {
  $('dNormal').setAttribute('aria-pressed', String(G.difficulty === 'normal'));
  $('dHard').setAttribute('aria-pressed', String(G.difficulty === 'hard'));
  const bn = best('normal'), bh = best('hard');
  $('bestTitle').textContent = [bn ? `Best on Normal: ${bn.toLocaleString()}` : '', bh ? `Hard: ${bh.toLocaleString()}` : ''].filter(Boolean).join(' · ');
}
function pickDifficulty(d: Difficulty) {
  G.difficulty = d;
  store.set('difficulty', d);
  if (G.mode === 'title') resetRun(d);
  updateTitle();
}

$('play').addEventListener('click', startRun);
$('again').addEventListener('click', startRun);
$('toTitle').addEventListener('click', toTitle);
$('dNormal').addEventListener('click', () => pickDifficulty('normal'));
$('dHard').addEventListener('click', () => pickDifficulty('hard'));
$('tMinus').addEventListener('click', () => setOffset(offset * 1000 - 10));
$('tPlus').addEventListener('click', () => setOffset(offset * 1000 + 10));
$('calibApply').addEventListener('click', () => { setOffset(offset * 1000 + pendingShift); $('calib').hidden = true; });
$('pause').addEventListener('click', () => setPaused(true));
$('resume').addEventListener('click', () => setPaused(false));
$('restart').addEventListener('click', () => { G.paused = false; startRun(); });
$('quit').addEventListener('click', toTitle);
ui.mute.addEventListener('click', () => { initSfx(); setMuted(!audio.muted); });
window.addEventListener('resize', relayout);
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
audio.addEventListener('ended', () => { if (G.mode === 'play') finish(gameTime(performance.now() / 1000)); });

setMuted(store.get('muted') === '1');
setOffset(offset * 1000);
relayout();
resetRun(G.difficulty);
updateTitle();

// ?still=SECONDS: a still of the game at that point (for thumbnails): no panels, no sound, the bot's run so far.
const still = params.get('still');
if (still !== null) {
  const T = +still || 60;
  resetRun(G.difficulty);
  G.mode = 'play'; G.auto = true;
  document.body.classList.remove('title');
  ui.title.hidden = true;
  G.clock = 100;
  clock.a0 = T + offset;
  const notes = G.chart.notes;
  for (let i = 0; i < notes.length && notes[i].t <= T; i++) {
    if (notes[i].kind === 'hold' && notes[i].te > T) { judge(i, 0); continue; }
    G.ns[i].res = 'perfect'; G.counts.perfect++; G.combo++; G.score += TUNE.points.perfect * mult();
    if (notes[i].kind === 'shout') G.team = Math.min(CROWD_JOINERS, G.team + 1);
  }
  G.maxCombo = G.combo; G.hype = 0.9;
  G.paused = true;
  const draw = () => { updateHud(T); updateLyric(beatAt(tl.grid, T)); render(T); };
  draw();
  // Resizing clears the canvases, and nothing else redraws a still.
  window.addEventListener('resize', () => requestAnimationFrame(draw));
} else {
  requestAnimationFrame(loop);
}

// For poking at from the console (like window.crab on the video page).
(window as unknown as { crabTeam: unknown }).crabTeam = {
  G, TUNE, charts, audio, clock, get V() { return V; },
  /** Jump the song (dev): notes before the new time count as hit. */
  seek(t: number) { audio.currentTime = t; for (let i = 0; i < G.chart.notes.length && G.chart.notes[i].t < t; i++) if (!G.ns[i].res) G.ns[i].res = 'perfect'; },
  /** Average ms to draw the paper world, catchers and highway at the current time. */
  bench(n = 24) {
    const T0 = gameTime(performance.now() / 1000);
    const t0 = performance.now();
    for (let k = 0; k < n; k++) { lastStep = ''; frontDirty = true; render(T0 + k / FPS); }
    return (performance.now() - t0) / n;
  },
};
