// The video page: a player around the live renderer. The audio element is the clock; every frame is
// drawn in the browser from the song time (nothing is pre-rendered).

import { beatAt, beatLength, type Timeline } from './timeline';
import { makeRenderer } from './draw';
import type { ShotList } from './video/shots';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const player = $('player');
const canvas = $<HTMLCanvasElement>('stage');
const ctx = canvas.getContext('2d')!;
const big = $<HTMLButtonElement>('big');
const pp = $<HTMLButtonElement>('pp');
const muteBtn = $<HTMLButtonElement>('mute');
const vol = $<HTMLInputElement>('vol');
const fsBtn = $<HTMLButtonElement>('fs');
const track = $('track'), rail = $('rail'), fill = $('fill'), buf = $('buf'), knob = $('knob'), tip = $('tip');
const timeEl = $('time'), sectionEl = $('section'), debugEl = $('debug'), loadingEl = $('loading');

// Data files sit next to the page (relative URLs, so the built site works from any folder).
const [tl, sl]: [Timeline, ShotList] = await Promise.all([
  fetch('timeline.json').then(r => r.json()),
  fetch('shots.json').then(r => r.json()),
]);
const renderer = makeRenderer(tl, sl);
const audio = new Audio(tl.audio);
audio.preload = 'auto';
const songEnd = tl.sections[tl.sections.length - 1].end;
const duration = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : songEnd);

// ---- icons
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  play: svg('M7 4.5v15l13-7.5z'),
  pause: svg('M6 4h4.5v16H6zM13.5 4H18v16h-4.5z'),
  replay: svg('M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z'),
  vol: svg('M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z'),
  muted: svg('M3 9v6h4l5 5V4L7 9zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z'),
  fs: svg('M4 9V4h5v2H6v3zm11-5h5v5h-2V6h-3zM4 15h2v3h3v2H4zm14 3v-3h2v5h-5v-2z'),
  unfs: svg('M7 4h2v5H4V7h3zm8 0h2v3h3v2h-5zM4 15h5v5H7v-3H4zm11 0h5v2h-3v3h-2z'),
};

// ---- section markers on the seek bar
for (const s of tl.sections.slice(1)) {
  const t = document.createElement('div');
  t.className = 'tick';
  t.style.left = `${(s.start / songEnd) * 100}%`;
  rail.append(t);
}
const sectionAt = (t: number) => {
  let name = tl.sections[0].name;
  for (const s of tl.sections) if (t >= s.start) name = s.name;
  return name;
};
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---- canvas size follows the 16:9 player box
let lastKey = '';
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(player.clientWidth * dpr);
  canvas.height = Math.round(player.clientHeight * dpr);
  lastKey = '';
}
new ResizeObserver(resize).observe(player);
resize();

// ---- playback
let started = false;
function play() {
  if (audio.ended || audio.currentTime >= duration() - 0.05) audio.currentTime = 0;
  started = true;
  big.hidden = true;
  void audio.play();
}
const toggle = () => (audio.paused ? play() : audio.pause());
big.onclick = play;
pp.onclick = toggle;
canvas.onclick = () => { if (started) toggle(); else play(); };
canvas.ondblclick = () => toggleFullscreen();
audio.addEventListener('ended', () => { big.innerHTML = `${ICON.replay.replace('<svg', '<svg style="width:1em;height:1em;vertical-align:-.12em;fill:currentColor"')} Again`; big.hidden = false; showControls(); });
audio.addEventListener('canplaythrough', () => loadingEl.remove(), { once: true });
audio.addEventListener('error', () => { loadingEl.textContent = 'Could not load the song.'; });

function seek(t: number) {
  audio.currentTime = Math.max(0, Math.min(duration() - 0.01, t));
  if (started && audio.currentTime < duration() - 0.05) big.hidden = true; // hide "Again" after seeking back
}

// After a mouse click, drop focus from the button so Space means play/pause, not "click it again".
for (const b of [big, pp, muteBtn, fsBtn]) b.addEventListener('click', e => { if (e.detail > 0) b.blur(); });

// ---- volume
const savedVol = localStorage.getItem('crab-volume');
if (savedVol !== null) audio.volume = +savedVol;
vol.value = String(audio.volume);
vol.oninput = () => { audio.volume = +vol.value; audio.muted = audio.volume === 0; localStorage.setItem('crab-volume', vol.value); };
muteBtn.onclick = () => { audio.muted = !audio.muted; };

// ---- fullscreen
function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void player.requestFullscreen?.();
}
fsBtn.onclick = toggleFullscreen;
if (!document.fullscreenEnabled) fsBtn.style.display = 'none';

// ---- seek bar (drag with pointer capture)
const fracAt = (e: PointerEvent) => {
  const r = rail.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
};
let dragging = false;
track.addEventListener('pointerdown', e => {
  dragging = true;
  track.classList.add('drag');
  track.setPointerCapture(e.pointerId);
  seek(fracAt(e) * duration());
});
track.addEventListener('pointermove', e => {
  const f = fracAt(e), t = f * duration();
  tip.textContent = `${clock(t)}  ${sectionAt(t)}`;
  tip.style.left = `${f * 100}%`;
  if (dragging) seek(t);
});
const endDrag = () => { dragging = false; track.classList.remove('drag'); };
track.addEventListener('pointerup', endDrag);
track.addEventListener('pointercancel', endDrag);

// ---- auto-hide controls while playing
let idleTimer = 0;
function showControls() {
  player.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => { if (!audio.paused && !dragging) player.classList.add('idle'); }, 2500);
}
player.addEventListener('pointermove', showControls);
player.addEventListener('pointerdown', showControls);
audio.addEventListener('pause', showControls);
audio.addEventListener('play', showControls);

// ---- debug overlay (D) and marks (B, C): tools for checking timing
const marks: number[] = [];

// ---- frame loop: redraw only when the stepped paper frame changes
let uiKey = '', iconKey = '';
function frame() {
  const t = audio.currentTime;
  const key = renderer.key(t);
  if (key !== lastKey) {
    renderer.render(ctx, canvas.width, canvas.height, t);
    lastKey = key;
  }
  const d = duration();
  const f = Math.min(1, t / d);
  const bufEnd = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0;
  const ui = `${f.toFixed(4)}|${bufEnd.toFixed(1)}|${d}`;
  if (ui !== uiKey) {
    uiKey = ui;
    fill.style.width = knob.style.left = `${f * 100}%`;
    buf.style.width = `${Math.min(1, bufEnd / d) * 100}%`;
    timeEl.textContent = `${clock(t)} / ${clock(d)}`;
    sectionEl.textContent = sectionAt(t);
    track.setAttribute('aria-valuenow', String(Math.round(t)));
  }
  // Swap button icons only when their state changes: replacing a button's contents between
  // mousedown and mouseup swallows the click.
  const icons = `${audio.paused}|${audio.muted || audio.volume === 0}|${!!document.fullscreenElement}`;
  if (icons !== iconKey) {
    iconKey = icons;
    pp.innerHTML = audio.paused ? ICON.play : ICON.pause;
    pp.title = audio.paused ? 'Play (Space)' : 'Pause (Space)';
    muteBtn.innerHTML = audio.muted || audio.volume === 0 ? ICON.muted : ICON.vol;
    fsBtn.innerHTML = document.fullscreenElement ? ICON.unfs : ICON.fs;
  }
  if (debugEl.style.display === 'block') {
    debugEl.textContent =
      `t=${t.toFixed(2)}s ${renderer.info(t)}\n` +
      `,/. seek 1 beat · B mark · C copy marks · D hide\n` +
      `marks: ${marks.map(x => x.toFixed(2)).join(', ')}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.code === 'Space' || k === 'k') { toggle(); e.preventDefault(); }
  else if (e.code === 'ArrowLeft') { seek(audio.currentTime - 5); e.preventDefault(); }
  else if (e.code === 'ArrowRight') { seek(audio.currentTime + 5); e.preventDefault(); }
  else if (e.code === 'Home') seek(0);
  else if (k === ',') seek(audio.currentTime - beatLength(tl.grid, beatAt(tl.grid, audio.currentTime)));
  else if (k === '.') seek(audio.currentTime + beatLength(tl.grid, beatAt(tl.grid, audio.currentTime)));
  else if (k === 'm') audio.muted = !audio.muted;
  else if (k === 'f') toggleFullscreen();
  else if (k === 'd') debugEl.style.display = debugEl.style.display === 'block' ? 'none' : 'block';
  else if (k === 'b') marks.push(audio.currentTime);
  else if (k === 'c') void navigator.clipboard.writeText(JSON.stringify(marks.map(x => +x.toFixed(3))));
  else return;
  showControls();
});

// Seek with ?t=seconds (handy for checking a shot without listening from the top).
const qt = new URLSearchParams(location.search).get('t');
if (qt) {
  audio.currentTime = +qt;
  audio.addEventListener('loadedmetadata', () => { audio.currentTime = +qt; }, { once: true });
}
showControls();
// Expose for debugging / screenshots.
(window as unknown as { crab: unknown }).crab = { audio, renderer, canvas };
