// Demo page for the singer puppet (singer.html). Not used by the video.
import {
  drawSinger, POSES, POSE_NAMES, DANCE_MOVES, JOINT_NAMES, JOINT_RANGES, MOUTH_SHAPES, EYE_STATES,
  lerpPose, danceMove, mouthForSinging, eyesWithBlink, paperPose, easeInOut, stepTime, jitter2, frameOf,
  type SingerPose, type PoseName, type DanceMove, type MouthShape, type EyeState, type Lighting,
} from './index';

const stage = document.getElementById('stage') as HTMLCanvasElement;
const crowd = document.getElementById('crowd') as HTMLCanvasElement;
const panel = document.getElementById('panel')!;
const sctx = stage.getContext('2d')!;
const cctx = crowd.getContext('2d')!;

// ---------------------------------------------------------------- state

const state = {
  mode: 'pose' as 'pose' | 'move',
  poseName: 'idle' as PoseName,
  target: { ...POSES.idle } as SingerPose,
  from: { ...POSES.idle } as SingerPose,
  tweenStart: 0,
  tweenDur: 0.4,
  move: 'bounce' as DanceMove,
  moveStart: 0,
  bpm: 125,
  click: false,
  mouth: 'pose' as 'pose' | MouthShape,
  eyes: 'pose' as 'pose' | EyeState,
  autoSing: false,
  singIntensity: 0.9,
  blink: true,
  dayness: 1,
  tint: '',
  pins: true,
  skeleton: false,
  paper: true,
  fps: 10,
  flip: false,
  live: { ...POSES.idle } as SingerPose,
};

const now = () => performance.now() / 1000;

// ---------------------------------------------------------------- UI helpers

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string | boolean> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') el.setAttribute('style', String(v));
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  el.append(...kids);
  return el;
}
const section = (title: string) => panel.append(h('h2', { textContent: title }));

function check(label: string, get: () => boolean, set: (v: boolean) => void) {
  const input = h('input', { type: 'checkbox', checked: get() });
  input.onchange = () => set(input.checked);
  return h('label', { className: 'chk' }, input, label);
}

function slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) {
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()) });
  const v = h('span', { className: 'v', textContent: String(get()) });
  input.oninput = () => {
    set(parseFloat(input.value));
    v.textContent = input.value;
  };
  const row = h('label', { className: 'row' }, label, input, v);
  return { row, input, v };
}

// ---------------------------------------------------------------- poses / moves

const poseButtons = new Map<string, HTMLButtonElement>();
const moveButtons = new Map<string, HTMLButtonElement>();
function refreshButtons() {
  for (const [n, b] of poseButtons) b.classList.toggle('on', state.mode === 'pose' && state.poseName === n);
  for (const [n, b] of moveButtons) b.classList.toggle('on', state.mode === 'move' && state.move === n);
}

function goPose(name: PoseName) {
  state.from = { ...state.live };
  state.target = { ...POSES[name] };
  state.tweenStart = now();
  state.mode = 'pose';
  state.poseName = name;
  refreshButtons();
}

function goMove(name: DanceMove) {
  state.from = { ...state.live };
  state.tweenStart = now();
  state.move = name;
  state.moveStart = now();
  state.mode = 'move';
  refreshButtons();
}

section('Key poses (tween)');
const pb = h('div', { className: 'btns' });
for (const n of POSE_NAMES) {
  const b = h('button', { textContent: n });
  b.onclick = () => goPose(n);
  poseButtons.set(n, b);
  pb.append(b);
}
panel.append(pb);

section('Dance moves (loop to metronome)');
const mb = h('div', { className: 'btns' });
for (const n of DANCE_MOVES) {
  const b = h('button', { textContent: n });
  b.onclick = () => goMove(n);
  moveButtons.set(n, b);
  mb.append(b);
}
panel.append(mb);
const bpmInput = h('input', { type: 'number', value: String(state.bpm), min: '60', max: '200', style: 'width:56px' });
bpmInput.onchange = () => (state.bpm = Math.max(40, Math.min(220, parseFloat(bpmInput.value) || 125)));
const beatsEl = h('span', { id: 'beats' });
const beatDots = [0, 1, 2, 3].map(() => h('i'));
beatsEl.append(...beatDots);
panel.append(
  h('div', { style: 'margin-top:6px' }, 'BPM ', bpmInput, ' ', check('click', () => state.click, v => { state.click = v; ensureAudio(); }), beatsEl),
);

// ---------------------------------------------------------------- face

section('Face');
const mouthSel = h('select');
for (const m of ['pose', ...MOUTH_SHAPES]) mouthSel.append(h('option', { value: m, textContent: m === 'pose' ? 'mouth: from pose' : m }));
mouthSel.onchange = () => (state.mouth = mouthSel.value as typeof state.mouth);
const eyeSel = h('select');
for (const m of ['pose', ...EYE_STATES]) eyeSel.append(h('option', { value: m, textContent: m === 'pose' ? 'eyes: from pose' : m }));
eyeSel.onchange = () => (state.eyes = eyeSel.value as typeof state.eyes);
panel.append(h('div', { className: 'btns' }, mouthSel, eyeSel));
panel.append(h('div', {}, check('auto sing', () => state.autoSing, v => (state.autoSing = v)), check('blink', () => state.blink, v => (state.blink = v))));
panel.append(slider('intensity', 0, 1, 0.05, () => state.singIntensity, v => (state.singIntensity = v)).row);

// ---------------------------------------------------------------- lighting & debug

section('Lighting');
panel.append(slider('day/night', 0, 1, 0.01, () => state.dayness, v => (state.dayness = v)).row);
const tintSel = h('select');
for (const [label, value] of [['no stage tint', ''], ['magenta wash', '#ff4fd8'], ['cyan wash', '#4fe3ff'], ['amber wash', '#ffb347'], ['laser green', '#7dff6a']]) {
  tintSel.append(h('option', { value, textContent: label }));
}
tintSel.onchange = () => (state.tint = tintSel.value);
panel.append(tintSel);

section('Paper / debug');
panel.append(
  h('div', {},
    check('stepped fps + jitter', () => state.paper, v => (state.paper = v)),
    check('split pins', () => state.pins, v => (state.pins = v)),
    check('skeleton', () => state.skeleton, v => (state.skeleton = v)),
    check('mirror', () => state.flip, v => (state.flip = v)),
  ),
);
panel.append(slider('paper fps', 4, 24, 1, () => state.fps, v => (state.fps = v)).row);

// ---------------------------------------------------------------- joints

section('Joints (live posing)');
const jointInputs = new Map<string, { input: HTMLInputElement; v: HTMLSpanElement }>();
for (const j of JOINT_NAMES) {
  const [min, max] = JOINT_RANGES[j];
  const step = max - min <= 2 ? 0.01 : 1;
  const s = slider(j, min, max, step, () => state.target[j], v => {
    if (state.mode === 'move') {
      state.target = { ...state.live };
      state.mode = 'pose';
      refreshButtons();
    }
    state.target[j] = v;
    state.from = { ...state.target };
    state.tweenStart = 0;
  });
  jointInputs.set(j, s);
  panel.append(s.row);
}
const copyBtn = h('button', { textContent: 'copy pose JSON' });
copyBtn.onclick = () => {
  const p: Record<string, unknown> = {};
  for (const j of JOINT_NAMES) p[j] = Math.round(state.live[j] * 100) / 100;
  p.mouth = state.live.mouth;
  p.eyes = state.live.eyes;
  navigator.clipboard?.writeText(JSON.stringify(p));
  copyBtn.textContent = 'copied';
  setTimeout(() => (copyBtn.textContent = 'copy pose JSON'), 900);
};
panel.append(h('div', { style: 'margin-top:8px' }, copyBtn));

function syncSliders() {
  for (const [j, { input, v }] of jointInputs) {
    if (document.activeElement === input) continue;
    const val = state.live[j as keyof SingerPose] as number;
    input.value = String(val);
    v.textContent = Math.abs(val) < 2 && val % 1 ? val.toFixed(2) : String(Math.round(val));
  }
}

// ---------------------------------------------------------------- metronome

let audio: AudioContext | null = null;
function ensureAudio() {
  if (!audio) audio = new AudioContext();
  if (audio.state === 'suspended') audio.resume();
}
let lastBeat = -1;
function tick(accent: boolean) {
  if (!audio || !state.click) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.25, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.05);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.06);
}

// ---------------------------------------------------------------- pose at time

/** The demo's pose for a time t and a beat offset (crowd copies use offsets). */
function poseAt(t: number, beatOffset = 0, forceMove?: DanceMove): SingerPose {
  const beat = ((t - state.moveStart) * state.bpm) / 60 + beatOffset;
  let p: SingerPose;
  if (forceMove) p = danceMove(forceMove, beat);
  else if (state.mode === 'move') {
    const k = easeInOut((t - state.tweenStart) / 0.3);
    p = k < 1 ? lerpPose(state.from, danceMove(state.move, beat), k) : danceMove(state.move, beat);
  } else {
    const k = state.tweenStart === 0 ? 1 : easeInOut((t - state.tweenStart) / state.tweenDur);
    p = lerpPose(state.from, state.target, k);
  }
  return p;
}

function faceAt(p: SingerPose, t: number, seed: number): SingerPose {
  const out = { ...p };
  if (state.autoSing) out.mouth = mouthForSinging(t, state.singIntensity, (2.08 * state.bpm) / 125, seed);
  else if (state.mouth !== 'pose') out.mouth = state.mouth;
  if (state.eyes !== 'pose') out.eyes = state.eyes;
  if (state.blink) out.eyes = eyesWithBlink(out.eyes, t, seed);
  return out;
}

// ---------------------------------------------------------------- render

function fit(c: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(c.clientWidth * dpr);
  const hh = Math.round(c.clientHeight * dpr);
  if (c.width !== w || c.height !== hh) {
    c.width = w;
    c.height = hh;
  }
  return dpr;
}

function background(ctx: CanvasRenderingContext2D, w: number, hh: number) {
  // Plain paper; darkens with the lighting so night can be judged.
  const d = state.dayness;
  const mix = (a: number[], b: number[]) => a.map((v, i) => Math.round(b[i] + (v - b[i]) * d));
  const [r, g, b] = mix([239, 228, 204], [30, 30, 58]);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, w, hh);
  const [r2, g2, b2] = mix([226, 212, 182], [22, 22, 44]);
  ctx.fillStyle = `rgb(${r2},${g2},${b2})`;
  ctx.fillRect(0, hh * 0.86, w, hh * 0.14);
}

function lighting(): Lighting {
  return { dayness: state.dayness, tint: state.tint || undefined, tintAmount: state.tint ? 0.55 : 0 };
}

function frame() {
  const real = now();
  const t = state.paper ? stepTime(real, state.fps) : real;
  const fr = frameOf(real, state.fps);

  // metronome
  const beatF = ((real - state.moveStart) * state.bpm) / 60;
  const bi = Math.floor(beatF);
  if (bi !== lastBeat) {
    lastBeat = bi;
    if (state.mode === 'move') tick(bi % 4 === 0);
  }
  beatDots.forEach((d, i) => d.classList.toggle('on', state.mode === 'move' && ((bi % 4) + 4) % 4 === i));

  // main stage
  {
    const dpr = fit(stage);
    const w = stage.width;
    const hh = stage.height;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    background(sctx, w, hh);
    let p = faceAt(poseAt(t), t, 0);
    state.live = p;
    if (state.paper) p = paperPose(p, real, 1, 1, state.fps);
    const scale = Math.min((hh * 0.8) / 300, (w * 0.9) / 220);
    const [jx, jy] = state.paper ? jitter2(fr, 1, 1.2 * dpr) : [0, 0];
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    drawSinger(sctx, w / 2 + jx, hh * 0.92 + jy, scale, p, {
      light: lighting(), pins: state.pins, skeleton: state.skeleton, flip: state.flip,
    });
  }

  // crowd preview strip
  {
    fit(crowd);
    const w = crowd.width;
    const hh = crowd.height;
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    background(cctx, w, hh);
    const n = 9;
    const move: DanceMove = state.mode === 'move' ? state.move : 'bounce';
    for (let i = 0; i < n; i++) {
      const sc = (hh / 300) * (0.35 + 0.55 * ((i * 7) % n) / (n - 1));
      const seed = 10 + i;
      const off = (i * 0.37) % 2;
      let p = faceAt(poseAt(t, off, move), t, seed);
      if (state.paper) p = paperPose(p, real + i * 0.031, seed, 1, state.fps);
      const [jx, jy] = state.paper ? jitter2(fr, seed, 1) : [0, 0];
      drawSinger(cctx, ((i + 0.5) / n) * w + jx, hh * 0.95 + jy, sc, p, { light: lighting(), flip: i % 2 === 1 });
    }
  }

  syncSliders();
  requestAnimationFrame(frame);
}

addEventListener('keydown', e => {
  if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'number') return;
  const i = parseInt(e.key, 10);
  if (!isNaN(i) && i >= 1 && i <= DANCE_MOVES.length) goMove(DANCE_MOVES[i - 1]);
});

refreshButtons();
requestAnimationFrame(frame);
