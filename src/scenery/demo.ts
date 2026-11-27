import {
  drawBackdrop, drawForeground, drawLightsOverlay, stageSpot, crowdArea, scenePalette, ALL_LAYERS,
  type LayerFlags, type SceneParams,
} from './index';
import { mul, css, type RGB } from './color';
import { rnd } from './rng';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dayness = $<HTMLInputElement>('dayness');
const energy = $<HTMLInputElement>('energy');
const autobeat = $<HTMLInputElement>('autobeat');
const jitter = $<HTMLInputElement>('jitter');
const placeholders = $<HTMLInputElement>('placeholders');
const paused = $<HTMLInputElement>('paused');
const stats = $('stats');

const layers: LayerFlags = { ...ALL_LAYERS };
const fs = $('layers');
for (const k of Object.keys(layers) as (keyof LayerFlags)[]) {
  const l = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = true;
  cb.onchange = () => { layers[k] = cb.checked; };
  l.append(cb, ` ${k}`);
  fs.append(l);
}

$('hide').onclick = () => {
  const p = $('panel');
  p.classList.toggle('hidden');
  $('hide').textContent = p.classList.contains('hidden') ? 'show' : 'hide';
};

// Demo clock: real time unless paused.
let clock = 0;
let last = performance.now();
let sweepStart = -1;
$('sweep').onclick = () => { sweepStart = clock; dayness.value = '1'; };
dayness.oninput = () => { sweepStart = -1; };

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
}
addEventListener('resize', resize);
resize();

const BPM = 125;
let avg = 0;

function frame(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  if (!paused.checked) clock += dt;

  if (sweepStart >= 0) {
    const f = (clock - sweepStart) / 30;
    dayness.value = String(Math.max(0, 1 - f));
    if (f >= 1) sweepStart = -1;
  }
  $('daynessV').textContent = (+dayness.value).toFixed(2);
  $('energyV').textContent = (+energy.value).toFixed(2);

  const beat = (clock * BPM) / 60;
  const p: SceneParams = {
    dayness: +dayness.value,
    energy: +energy.value,
    beatPulse: autobeat.checked ? Math.exp(-(beat % 1) * 5) : 0,
    beat: autobeat.checked ? beat : 0,
    time: clock,
    jitter: jitter.checked,
    layers,
  };

  const t0 = performance.now();
  const w = canvas.width, h = canvas.height;
  drawBackdrop(ctx, w, h, p);
  if (placeholders.checked) drawPlaceholders(w, h, p);
  drawLightsOverlay(ctx, w, h, p);
  drawForeground(ctx, w, h, p);
  const ms = performance.now() - t0;
  avg = avg * 0.95 + ms * 0.05;
  stats.textContent = `${w}x${h}  draw ${avg.toFixed(1)} ms  t=${clock.toFixed(1)}s`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- placeholder figures (composition only; the real singer and crowd live elsewhere) ----------

function drawPlaceholders(w: number, h: number, p: SceneParams) {
  const pal = scenePalette(p.dayness);
  const f = Math.floor(p.time * 10);
  const bob = (i: number) => Math.round(Math.sin(f * 0.5 + i) * 2) * 0.5 * (p.beatPulse > 0.3 ? 1.5 : 1);

  // Singer at the stage spot.
  const s = stageSpot(w, h);
  figure(s.x, s.y, s.height, mul([236, 110, 150], pal.ambient), mul([250, 220, 190], pal.ambient), true, f, 7, bob(0));

  // Crowd rows, back to front.
  const c = crowdArea(w, h);
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const y = c.top + ((c.bottom - c.top) * r) / (rows - 1);
    const sc = c.scaleAt(y);
    const gap = 175 * sc;
    const off = (r % 2) * gap * 0.5;
    for (let x = c.left - gap + off; x < c.right + gap; x += gap) {
      const i = r * 100 + Math.round(x / gap);
      const jx = (rnd(5, i) - 0.5) * gap * 0.5;
      const tone = 60 + 40 * rnd(6, i);
      const body: RGB = mul([tone + 20, tone, tone + 40], pal.ambient);
      figure(x + jx, y, 270 * sc, body, body, rnd(7, i) < 0.35, f, i, bob(i));
    }
  }
}

function figure(x: number, y: number, hgt: number, body: RGB, skin: RGB, armsUp: boolean, f: number, i: number, bob: number) {
  const u = hgt / 270;
  ctx.save();
  ctx.translate(x, y + bob * u * 3);
  ctx.fillStyle = css(body);
  // Legs / wellies.
  ctx.fillRect(-16 * u, -60 * u, 12 * u, 60 * u);
  ctx.fillRect(4 * u, -60 * u, 12 * u, 60 * u);
  // Dress / torso.
  ctx.beginPath();
  ctx.moveTo(-18 * u, -200 * u);
  ctx.lineTo(18 * u, -200 * u);
  ctx.lineTo(42 * u, -62 * u);
  ctx.lineTo(-42 * u, -62 * u);
  ctx.closePath();
  ctx.fill();
  // Arms.
  const wave = Math.sin(f * 0.9 + i) * 0.4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = css(skin);
  ctx.lineWidth = 11 * u;
  for (const side of [-1, 1]) {
    const a = armsUp ? side * (0.45 + wave * side) : side * (Math.PI - 0.35);
    ctx.beginPath();
    ctx.moveTo(side * 16 * u, -190 * u);
    ctx.lineTo(side * 16 * u + Math.sin(a) * 80 * u, -190 * u - Math.cos(a) * 80 * u);
    ctx.stroke();
  }
  // Head.
  ctx.fillStyle = css(skin);
  ctx.beginPath();
  ctx.arc(0, -228 * u, 26 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
