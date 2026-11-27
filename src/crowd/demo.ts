// Crowd demo: the character creator, every part, the dance moves, and a mouth test strip.

import {
  makeFan, randomFan, drawFan, fanMove, jitterFan, ARCHETYPES, FAN_MOVES, HAIR_STYLES, HATS, PATTERNS, LEGS, SHOES, GLASSES, PAINTS,
  ACCESSORIES, PROPS, SKINS, TOPS, FAN_HEIGHT, type FanLook, type FanMouth, type FanEyes, type FanMove,
} from './fan';

const panel = document.getElementById('panel')!;
const main = document.getElementById('main') as HTMLCanvasElement;
const mouthsC = document.getElementById('mouths') as HTMLCanvasElement;
const gridC = document.getElementById('grid') as HTMLCanvasElement;

const state = {
  arch: 'random', seed: 1, look: makeFan('random', 1) as FanLook,
  move: 'sway' as FanMove, animate: true, bpm: 125, facing: 'front' as 'front' | 'back',
  mouth: 'auto' as FanMouth | 'auto', eyes: 'auto' as FanEyes | 'auto', day: 1, jitter: true, gridSeed: 100, mixed: true,
};

// ---- panel
function h2(t: string) { const e = document.createElement('h2'); e.textContent = t; panel.append(e); }
function row(label: string, el: HTMLElement) { const l = document.createElement('label'); l.append(label, el); panel.append(l); return el; }
function select<T extends string>(label: string, opts: readonly T[], get: () => T, set: (v: T) => void, shuffle?: () => void) {
  const s = document.createElement('select');
  for (const o of opts) s.append(new Option(o, o));
  s.value = get();
  s.onchange = () => { set(s.value as T); };
  if (shuffle) {
    const box = document.createElement('span'); box.className = 'pick';
    const d = document.createElement('button'); d.textContent = '🎲'; d.title = `Shuffle ${label}`;
    d.onclick = () => { shuffle(); s.value = get(); };
    box.append(s, d);
    row(label, box);
  } else row(label, s);
  return () => { s.value = get(); };
}
function check(label: string, get: () => boolean, set: (v: boolean) => void) {
  const c = document.createElement('input'); c.type = 'checkbox'; c.checked = get();
  c.onchange = () => set(c.checked);
  row(label, c);
  return () => { c.checked = get(); };
}
function button(label: string, fn: () => void) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; panel.append(b); }

const refreshers: (() => void)[] = [];
const L = state.look;
const rnd = () => Math.floor(Math.random() * 1e6);
/** Take some parts from a fresh random person (so shuffles use the same odds as the crowd). */
function shuffleParts(keys: (keyof FanLook)[]) {
  const donor = randomFan(rnd());
  for (const k of keys) (state.look as unknown as Record<string, unknown>)[k] = donor[k];
  refreshers.forEach(f => f());
}
const lookSel = <K extends keyof FanLook>(label: string, key: K, opts: readonly FanLook[K][], also: (keyof FanLook)[] = []) =>
  refreshers.push(select(label, opts as unknown as string[], () => String(state.look[key]), v => { (state.look as unknown as Record<string, unknown>)[key] = v; },
    () => shuffleParts([key, ...also])));
function lookRange(label: string, key: 'build' | 'height', min: number, max: number) {
  const r = document.createElement('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = '0.01';
  r.value = String(state.look[key]);
  r.oninput = () => { state.look[key] = +r.value; };
  row(label, r);
  refreshers.push(() => { r.value = String(state.look[key]); });
}
const lookChk = <K extends keyof FanLook>(label: string, key: K) =>
  refreshers.push(check(label, () => !!state.look[key], v => { (state.look as unknown as Record<string, unknown>)[key] = v; }));
void L;

h2('Character');
refreshers.push(select('preset', ['random', ...ARCHETYPES.map(a => a.id)], () => state.arch, v => { state.arch = v; reroll(); }));
const seedIn = document.createElement('input'); seedIn.type = 'number'; seedIn.value = String(state.seed);
seedIn.onchange = () => { state.seed = +seedIn.value; reroll(); };
row('seed', seedIn);
button('New random person', () => { state.seed = Math.floor(Math.random() * 100000); seedIn.value = String(state.seed); reroll(); });
h2('Shuffle');
button('Outfit', () => shuffleParts(['hat', 'hatColor', 'top', 'top2', 'pattern', 'sleeves', 'bottom', 'legs', 'shoes', 'boots', 'acc', 'accColor']));
button('Face and hair', () => shuffleParts(['hairStyle', 'hair', 'beard', 'moustache', 'freckles', 'earrings', 'glasses', 'paint', 'glitter']));
button('Colours', () => shuffleParts(['skin', 'hair', 'top', 'top2', 'bottom', 'boots', 'hatColor', 'accColor']));
button('Prop', () => shuffleParts(['prop']));
button('Copy look JSON', () => navigator.clipboard.writeText(JSON.stringify(state.look)));

h2('Parts');
lookSel('hair', 'hairStyle', HAIR_STYLES, ['hair']);
lookSel('hat', 'hat', HATS, ['hatColor']);
lookSel('top pattern', 'pattern', PATTERNS, ['top2']);
lookSel('sleeves', 'sleeves', ['short', 'long', 'none']);
lookSel('legs', 'legs', LEGS, ['bottom']);
lookSel('shoes', 'shoes', SHOES, ['boots']);
lookSel('glasses', 'glasses', GLASSES);
lookSel('face paint', 'paint', PAINTS);
lookSel('accessory', 'acc', ACCESSORIES, ['accColor']);
lookSel('prop', 'prop', PROPS);
lookSel('skin', 'skin', SKINS);
lookSel('top colour', 'top', TOPS);
lookChk('beard', 'beard');
lookChk('moustache', 'moustache');
lookChk('freckles', 'freckles');
lookChk('earrings', 'earrings');
lookChk('glitter', 'glitter');
lookRange('build', 'build', 0.85, 1.2);
lookRange('height', 'height', 0.88, 1.1);

h2('Pose');
select('move', FAN_MOVES, () => state.move, v => { state.move = v; });
select('tempo (bpm)', ['100', '125', '140', '170'] as const, () => String(state.bpm) as '125', v => { state.bpm = +v; });
check('animate', () => state.animate, v => { state.animate = v; });
select('mouth', ['auto', 'smile', 'grin', 'shout', 'oo', 'flat'] as const, () => state.mouth, v => { state.mouth = v; });
select('eyes', ['auto', 'open', 'happy', 'closed', 'wide'] as const, () => state.eyes, v => { state.eyes = v; });
select('facing', ['front', 'back'] as const, () => state.facing, v => { state.facing = v; });
check('paper jitter (12 fps)', () => state.jitter, v => { state.jitter = v; });
const day = document.createElement('input'); day.type = 'range'; day.min = '0'; day.max = '1'; day.step = '0.01'; day.value = '1';
day.oninput = () => { state.day = +day.value; };
row('day / night', day);

h2('Crowd grid');
button('Shuffle grid', () => { state.gridSeed = Math.floor(Math.random() * 100000); });
check('everyone does a different move', () => state.mixed, v => { state.mixed = v; });
const note = document.createElement('p'); note.textContent = 'Click a person in the grid to edit them.'; panel.append(note);

function reroll() {
  state.look = makeFan(state.arch, state.seed);
  refreshers.forEach(f => f());
}

// ---- drawing
function fit(c: HTMLCanvasElement) {
  const dpr = devicePixelRatio || 1;
  const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return [w, h] as const;
}

function bg(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  const n = 1 - state.day;
  g.addColorStop(0, n > 0.5 ? '#1c2244' : '#bfe3f2');
  g.addColorStop(1, n > 0.5 ? '#2b2f55' : '#a9d18e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

const GRID_N = 16;
const DANCES: FanMove[] = ['sway', 'bounce', 'clap', 'armsUp', 'jump', 'pump', 'hips', 'cheer', 'singalong'];
const gridLooks = () => Array.from({ length: GRID_N }, (_, i) => makeFan(i % 8 === 7 ? ARCHETYPES[(i >> 3) % ARCHETYPES.length].id : 'random', state.gridSeed + i));

function frame(now: number) {
  const beat = (now / 1000) * state.bpm / 60;
  const fr = Math.floor(now / 1000 * 12);
  const light = { dayness: state.day };
  const night = 1 - state.day;
  const poseNow = (seed: number, phase = 0, move: FanMove = state.move) => {
    let p = fanMove(move, state.animate ? (state.jitter ? Math.floor(beat * 12 * 60 / state.bpm) / (12 * 60 / state.bpm) : beat) : 0, phase, seed);
    if (state.mouth !== 'auto') p = { ...p, mouth: state.mouth };
    if (state.eyes !== 'auto') p = { ...p, eyes: state.eyes };
    return state.jitter ? jitterFan(p, fr, seed) : p;
  };

  // Main figure.
  {
    const [w, h] = fit(main);
    const ctx = main.getContext('2d')!;
    bg(ctx, w, h);
    const s = h * 0.82 / FAN_HEIGHT;
    drawFan(ctx, w * 0.5, h * 0.93, s, state.look, poseNow(state.seed), { light, facing: state.facing, seed: state.seed, night });
  }
  // Mouth test: the same head, every mouth, large.
  {
    const [w, h] = fit(mouthsC);
    const ctx = mouthsC.getContext('2d')!;
    ctx.fillStyle = '#f3ead8'; ctx.fillRect(0, 0, w, h);
    const mouths: FanMouth[] = ['smile', 'grin', 'shout', 'oo', 'flat'];
    mouths.forEach((m, i) => {
      const s = h * 3.2 / FAN_HEIGHT;
      ctx.save();
      ctx.beginPath(); ctx.rect(w * i / 5, 0, w / 5, h); ctx.clip();
      drawFan(ctx, w * (i + 0.5) / 5, h * 0.52 + 250 * s * state.look.height, s, { ...state.look, prop: 'none' }, { ...poseNow(state.seed), head: 0, mouth: m, eyes: 'open', shoulderL: 10, shoulderR: 10 }, { light, seed: state.seed, night });
      ctx.restore();
      ctx.fillStyle = '#8a6a45'; ctx.font = `${12 * devicePixelRatio}px system-ui`; ctx.fillText(m, w * i / 5 + 8, 18 * devicePixelRatio);
    });
  }
  // Grid of random people.
  {
    const [w, h] = fit(gridC);
    const ctx = gridC.getContext('2d')!;
    bg(ctx, w, h);
    const looks = gridLooks();
    const s = h * 0.85 / FAN_HEIGHT;
    looks.forEach((look, i) => {
      drawFan(ctx, w * (i + 0.5) / GRID_N, h * 0.97, s, look, poseNow(state.gridSeed + i, i / GRID_N, state.mixed ? DANCES[i % DANCES.length] : state.move), { light, facing: state.facing, seed: state.gridSeed + i, night });
    });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

gridC.onclick = e => {
  const i = Math.floor(e.offsetX / gridC.clientWidth * GRID_N);
  state.look = gridLooks()[i];
  state.seed = state.gridSeed + i;
  seedIn.value = String(state.seed);
  refreshers.forEach(f => f());
};
