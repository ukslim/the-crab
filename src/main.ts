// The video page: a player around the live renderer. The audio element is the clock; every frame is
// drawn in the browser from the song time (nothing is pre-rendered). While it plays, each paper
// frame is drawn ahead, a slice per display frame, into an off-page canvas and copied on when its
// moment comes, aimed at the moment it will be ready (see quality.ts), so frames land on the beat.

import { beatAt, beatLength, type Timeline } from './timeline';
import { makeRenderer } from './draw';
import { trackProgress } from './analytics';
import type { ShotList } from './video/shots';
import { Smooth } from './rhythm/audio';
import { Governor, startCap, runSlices, DrawAhead, simulateSlowness } from './quality';
import { paperSurface } from './gl/surface';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const player = $('player');
const canvas = $<HTMLCanvasElement>('stage');
/** Where the paper frames are drawn: with WebGL if it can, off screen first. */
const surface = paperSurface(canvas);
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
const audioEnd = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : songEnd);
/** The video runs past the song: after the audio ends, the end card finishes fading in and holds. */
const total = () => Math.max(audioEnd(), renderer.length);
const duration = total;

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
  t.style.left = `${(s.start / renderer.length) * 100}%`;
  rail.append(t);
}
const sectionAt = (t: number) => {
  let name = tl.sections[0].name;
  for (const s of tl.sections) if (t >= s.start) name = s.name;
  return name;
};
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---- canvas size follows the 16:9 player box, at a resolution the device manages
/** Draw the current frame straight onto the page (after a resize, a seek or a mode switch). */
let dirty = true;
const gov = new Governor({ start: startCap(Math.min(window.devicePixelRatio || 1, 2)), remember: 'video', onChange: () => resize() });
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, gov.cap);
  surface.resize(Math.round(player.clientWidth * dpr), Math.round(player.clientHeight * dpr));
  dirty = true;
}
new ResizeObserver(resize).observe(player);
resize();

// ---- playback clock: the audio while the song plays, then a timer for the silent tail (end card)
let started = false;
/** Set while in the silent tail after the audio: the tail time, and when it was last resumed (or null if paused). */
let tail: { t: number; since: number | null } | null = null;
/**
 * The song position, smoothed: a straight line through performance time, nudged towards the audio
 * element's currentTime whenever it changes. (On iPhones and iPads currentTime only moves a few
 * times a second, and the picture stepped with it.)
 */
const songClock = new Smooth();
let lastCurrentTime = -1;
function tickSongClock() {
  const a = audio.currentTime;
  if (audio.paused || tail) { songClock.reset(); lastCurrentTime = -1; return; }
  if (a !== lastCurrentTime) { lastCurrentTime = a; songClock.feed(performance.now() / 1000, a, 0.2, 0.08); }
}
audio.addEventListener('seeking', () => { songClock.reset(); lastCurrentTime = -1; dirty = true; });
const now = () => {
  if (!tail) return audio.paused || !songClock.valid ? audio.currentTime : Math.max(0, Math.min(audioEnd(), songClock.at(performance.now() / 1000)));
  const t = tail.t + (tail.since === null ? 0 : (performance.now() - tail.since) / 1000);
  return Math.min(t, total());
};
const isPaused = () => (tail ? tail.since === null : audio.paused);
const atEnd = () => now() >= total() - 0.05;

function showAgain() {
  big.innerHTML = `${ICON.replay.replace('<svg', '<svg style="width:1em;height:1em;vertical-align:-.12em;fill:currentColor"')} Again`;
  big.hidden = false;
  big.style.top = '80%'; // below the crab on the end card
  showControls();
}
function play() {
  started = true;
  big.hidden = true;
  big.style.top = '';
  if (atEnd()) { tail = null; audio.currentTime = 0; }
  if (tail) { tail.since = performance.now(); showControls(); }
  else void audio.play();
}
function pause() {
  if (tail) { tail = { t: now(), since: null }; showControls(); }
  else audio.pause();
}
const toggle = () => (isPaused() ? play() : pause());
big.onclick = play;
pp.onclick = toggle;
canvas.onclick = () => { if (started) toggle(); else play(); };
canvas.ondblclick = () => toggleFullscreen();
// When the song ends, carry on with the timer through the end card's fade and hold.
audio.addEventListener('ended', () => { tail = { t: audioEnd(), since: performance.now() }; });
audio.addEventListener('canplaythrough', () => loadingEl.remove(), { once: true });
audio.addEventListener('error', () => { loadingEl.textContent = 'Could not load the song.'; });

function seek(t: number) {
  t = Math.max(0, Math.min(total(), t));
  const wasPaused = isPaused();
  if (t < audioEnd() - 0.01) {
    tail = null;
    audio.currentTime = t;
    if (!wasPaused && audio.paused) void audio.play();
  } else {
    audio.pause();
    tail = { t, since: wasPaused ? null : performance.now() };
  }
  dirty = true;
  if (started && !atEnd()) big.hidden = true; // hide "Again" after seeking back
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
  idleTimer = window.setTimeout(() => { if (!isPaused() && !dragging) player.classList.add('idle'); }, 2500);
}
player.addEventListener('pointermove', showControls);
player.addEventListener('pointerdown', showControls);
audio.addEventListener('pause', showControls);
audio.addEventListener('play', showControls);

// ---- debug overlay (D) and marks (B, C): tools for checking timing
const marks: number[] = [];
const params = new URLSearchParams(location.search);

// ---- Live / YouTube switch
const YT_ID = 'xD7kA0Fjwpg';
type Mode = 'live' | 'youtube';
const ytBox = $('yt');
const modeBtns: Record<Mode, HTMLButtonElement> = { live: $<HTMLButtonElement>('mode-live'), youtube: $<HTMLButtonElement>('mode-youtube') };
let mode: Mode = 'live';
function setMode(m: Mode, opts: { autoplay?: boolean; remember?: boolean } = {}) {
  const at = Math.floor(now());
  mode = m;
  if (opts.remember !== false) localStorage.setItem('crab-mode', m);
  for (const k of Object.keys(modeBtns) as Mode[]) modeBtns[k].setAttribute('aria-pressed', String(k === m));
  player.classList.toggle('yt', m === 'youtube');
  if (m === 'youtube') {
    pause();
    hideNudge();
    if (document.fullscreenElement) void document.exitFullscreen();
    // Privacy-enhanced embed; start where the live version had got to.
    // enablejsapi lets us listen for the playhead (for the progress events).
    const q = new URLSearchParams({ rel: '0', playsinline: '1', autoplay: opts.autoplay ? '1' : '0', enablejsapi: '1', origin: location.origin });
    if (at > 1 && at < total() - 1) q.set('start', String(at));
    ytBox.hidden = false;
    ytBox.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${YT_ID}?${q}" title="The Crab (YouTube)"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    const iframe = ytBox.querySelector('iframe')!;
    iframe.addEventListener('load', () => {
      iframe.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    });
  } else {
    ytBox.innerHTML = ''; // stops the YouTube player
    ytBox.hidden = true;
    dirty = true;
    showControls();
  }
}
// The embed reports its state (once we've said we're listening); use its playhead for progress events.
let ytDuration = 0;
addEventListener('message', e => {
  if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || typeof e.data !== 'string') return;
  let msg: { event?: string; info?: { currentTime?: number; duration?: number } };
  try { msg = JSON.parse(e.data); } catch { return; }
  if (msg.event !== 'infoDelivery' || !msg.info) return;
  if (msg.info.duration) ytDuration = msg.info.duration;
  if (mode === 'youtube' && typeof msg.info.currentTime === 'number') trackProgress('youtube', msg.info.currentTime, ytDuration);
});
modeBtns.live.onclick = () => setMode('live');
modeBtns.youtube.onclick = () => setMode('youtube', { autoplay: started });

// ---- "struggling" nudge: watch how many paper frames per second the live render actually shows.
// The picture steps at 12 fps (more around beats), so a healthy machine draws at least 12 new frames
// per second of song. Sustained rates well below that mean frames are being skipped.
const nudge = $('nudge');
let nudgeDismissed = sessionStorage.getItem('crab-nudge') === 'dismissed';
function hideNudge() { nudge.hidden = true; }
$('nudge-yt').onclick = () => setMode('youtube', { autoplay: true });
$('nudge-stay').onclick = () => { nudgeDismissed = true; sessionStorage.setItem('crab-nudge', 'dismissed'); hideNudge(); };
const PERF_WINDOW = 3000, PERF_WARMUP = 2000, MIN_FPS = 8.5;
let perf = { from: 0, wall0: 0, song0: 0, drawn: 0, slowWindows: 0 };
/** Start a fresh measurement after a warm-up (after play, seek, a hidden tab or a hiccup). */
function resetPerf(warm = PERF_WARMUP) { perf = { from: performance.now() + warm, wall0: 0, song0: 0, drawn: 0, slowWindows: perf.slowWindows }; }
document.addEventListener('visibilitychange', () => resetPerf());
audio.addEventListener('play', () => resetPerf());
audio.addEventListener('seeking', () => resetPerf());
let lastRaf = 0;
function watchPerf(drew: boolean, t: number) {
  const wall = performance.now();
  const gap = wall - lastRaf;
  lastRaf = wall;
  if (mode !== 'live' || isPaused() || tail || document.hidden || nudgeDismissed || !nudge.hidden) return;
  // Lower the resolution first; only offer YouTube once that can't help any more.
  if (!gov.atFloor) { resetPerf(); return; }
  if (gap > 1000) { resetPerf(500); return; } // e.g. the tab was in the background
  if (wall < perf.from) return;
  if (!perf.wall0) { perf.wall0 = wall; perf.song0 = t; perf.drawn = 0; return; }
  if (drew) perf.drawn++;
  if (wall - perf.wall0 < PERF_WINDOW) return;
  const fps = perf.drawn / Math.max(0.001, t - perf.song0);
  perf.slowWindows = fps < MIN_FPS ? perf.slowWindows + 1 : 0;
  if (debugEl.style.display === 'block') console.info(`[crab] live render: ${fps.toFixed(1)} frames per song-second`);
  perf.wall0 = 0;
  if (perf.slowWindows >= 2) { nudge.hidden = false; perf.slowWindows = 0; }
}

// ---- paper frames: drawn straight on when paused, drawn ahead while playing
/** Milliseconds of drawing per display frame: generous, as nothing else on the page needs smooth motion. */
const BUDGET = 12;
let shownKey = '';
let job: null | { gen: Generator<void>; done: boolean; key: string; at: number; started: number } = null;
/** Aim each frame a little early: a music video should land on the beat. */
const ahead = new DrawAhead(-0.03);
/** For checking from the console (window.crab.paperStats): frames put up, drawn straight on, and how late (s). */
const paperStats = { swaps: 0, direct: 0, lateSum: 0, lateMax: 0 };
/** When the paper frame showing at time t began (to within a few ms). */
function frameStart(t: number) {
  const k = renderer.key(t);
  let u = t;
  while (u > t - 0.5 && renderer.key(u - 1 / 240) === k) u -= 1 / 240;
  return u;
}
/** When the paper frame after the one showing at time t begins. */
function frameAfter(t: number) {
  const k = renderer.key(t);
  for (let u = t + 1 / 240; u < t + 0.5; u += 1 / 240) if (renderer.key(u) !== k) return u;
  return t + 0.5;
}
/**
 * Warming up: with WebGL, the display frame's spare budget records frames to come (up to two
 * seconds ahead), only so their new pieces (after a cut, as a camera pushes in) are already in the
 * atlas when their moment comes. The video is the same every time, so nothing is wasted.
 */
let warmJob: null | { gen: Generator<void>; done: boolean } = null;
let warmT = 0;
function warmUp(t: number, spent: number) {
  const w = surface.warm;
  if (!w || (job && !job.done)) return;
  let left = BUDGET - spent;
  while (left > 2) {
    if (!warmJob) {
      // The next frame after the last one warmed (or after the frame being drawn, if that is later).
      warmT = frameAfter(Math.max(warmT, job ? job.at : t));
      if (warmT > t + 2 || warmT >= renderer.length) return;
      warmJob = { gen: renderer.renderSteps(w.begin(), canvas.width, canvas.height, warmT), done: false };
    }
    const s0 = performance.now();
    runSlices(warmJob, null, left, surface.afterSlice);
    left -= performance.now() - s0;
    if (warmJob.done) { w.end(); warmJob = null; }
  }
}

/** Puts the right paper frame on screen for time t; true if a new one went up. */
function paper(t: number): boolean {
  const t0 = performance.now();
  if (dirty || isPaused()) {
    const key = renderer.key(t);
    if (!dirty && key === shownKey) return false;
    dirty = false;
    job = null;
    warmJob = null;
    warmT = t;
    ahead.reset();
    renderer.render(surface.begin(), canvas.width, canvas.height, t);
    surface.end();
    surface.present();
    shownKey = key;
    paperStats.direct++;
    return true;
  }
  let drew = false;
  if (job?.done && t >= job.at - 1e-4) {
    surface.present();
    shownKey = job.key;
    paperStats.swaps++; paperStats.lateSum += t - job.at; paperStats.lateMax = Math.max(paperStats.lateMax, t - job.at);
    job = null;
    drew = true;
    simulateSlowness();
    gov.paperFrame();
  }
  if (!job) {
    // Aim at the frame that will be due when this one is ready (and never the one already up).
    let target = t + ahead.lead;
    if (renderer.key(target) === shownKey) target = frameAfter(t);
    const key = renderer.key(target);
    if (key !== shownKey) {
      // (A warm-up in progress is dropped: the recorder starts afresh for the real frame.)
      warmJob = null;
      job = { gen: renderer.renderSteps(surface.begin(), canvas.width, canvas.height, target), done: false, key, at: frameStart(target), started: performance.now() / 1000 };
    }
  }
  if (job && !job.done) {
    try { runSlices(job, surface.flush, BUDGET, surface.afterSlice); }
    catch (e) { job = null; throw e; } // never put a half-drawn frame on screen
    if (job.done) { surface.end(); ahead.done(performance.now() / 1000 - job.started); }
  }
  warmUp(t, performance.now() - t0);
  return drew;
}

// ---- frame loop
let uiKey = '', iconKey = '';
let shownAgain = false;
function frame(ms: number) {
  tickSongClock();
  if (tail && tail.since !== null && atEnd()) tail = { t: total(), since: null };
  const t = now();
  if (started && atEnd() && isPaused()) { if (!shownAgain) { shownAgain = true; showAgain(); } }
  else shownAgain = false;
  if (mode === 'youtube') { gov.pause(); requestAnimationFrame(frame); return; }
  const drew = paper(t);
  watchPerf(drew, t);
  // (The frame's own timestamp: the time after drawing would count uneven drawing as dropped frames.)
  if (!isPaused() && !document.hidden) gov.tick(ms / 1000);
  else gov.pause();
  const d = duration();
  trackProgress('live', t, d);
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
  const icons = `${isPaused()}|${audio.muted || audio.volume === 0}|${!!document.fullscreenElement}`;
  if (icons !== iconKey) {
    iconKey = icons;
    pp.innerHTML = isPaused() ? ICON.play : ICON.pause;
    pp.title = isPaused() ? 'Play (Space)' : 'Pause (Space)';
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
  if (mode === 'youtube') return; // YouTube's player has its own keys
  const k = e.key.toLowerCase();
  if (e.code === 'Space' || k === 'k') { toggle(); e.preventDefault(); }
  else if (e.code === 'ArrowLeft') { seek(now() - 5); e.preventDefault(); }
  else if (e.code === 'ArrowRight') { seek(now() + 5); e.preventDefault(); }
  else if (e.code === 'Home') seek(0);
  else if (k === ',') seek(now() - beatLength(tl.grid, beatAt(tl.grid, now())));
  else if (k === '.') seek(now() + beatLength(tl.grid, beatAt(tl.grid, now())));
  else if (k === 'm') audio.muted = !audio.muted;
  else if (k === 'f') toggleFullscreen();
  else if (k === 'd') debugEl.style.display = debugEl.style.display === 'block' ? 'none' : 'block';
  else if (k === 'b') marks.push(now());
  else if (k === 'c') void navigator.clipboard.writeText(JSON.stringify(marks.map(x => +x.toFixed(3))));
  else return;
  showControls();
});

// Seek with ?t=seconds (handy for checking a shot without listening from the top).
const qt = params.get('t');
if (qt) {
  audio.currentTime = +qt;
  audio.addEventListener('loadedmetadata', () => { audio.currentTime = +qt; }, { once: true });
}
// ?mode=youtube (or the last choice) opens straight into the YouTube player.
const startMode = params.get('mode') ?? localStorage.getItem('crab-mode');
if (startMode === 'youtube') setMode('youtube', { remember: params.get('mode') === null });
showControls();
// Expose for debugging / screenshots.
(window as unknown as { crab: unknown }).crab = { audio, renderer, canvas, gov, ahead, paperStats, surface };
