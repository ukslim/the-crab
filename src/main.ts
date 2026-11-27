import { beatAt, beatLength, type Timeline } from './timeline';
import { makeRenderer } from './draw';
import type { ShotList } from './video/shots';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const debugEl = document.getElementById('debug')!;
const startEl = document.getElementById('start')!;

const [tl, sl]: [Timeline, ShotList] = await Promise.all([
  fetch('/timeline.json').then(r => r.json()),
  fetch('/shots.json').then(r => r.json()),
]);
const renderer = makeRenderer(tl, sl);
const audio = new Audio(`/${tl.audio}`);
const marks: number[] = [];

let lastKey = '';
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  lastKey = '';
}
addEventListener('resize', resize);
resize();

function frame() {
  const t = audio.currentTime;
  const key = renderer.key(t);
  if (key !== lastKey) {
    renderer.render(ctx, canvas.width, canvas.height, t);
    lastKey = key;
  }
  if (debugEl.style.display === 'block') {
    debugEl.textContent =
      `t=${t.toFixed(2)}s ${renderer.info(t)}\n` +
      `space play/pause · ←/→ seek 5s · ,/. seek 1 beat · M mark · C copy marks · D hide\n` +
      `marks: ${marks.map(x => x.toFixed(2)).join(', ')}`;
  }
  requestAnimationFrame(frame);
}

document.getElementById('play')!.onclick = () => {
  startEl.remove();
  audio.play();
};
requestAnimationFrame(frame);

addEventListener('keydown', e => {
  if (e.code === 'Space') {
    if (audio.ended) audio.currentTime = 0;
    audio.paused ? audio.play() : audio.pause();
    e.preventDefault();
  }
  else if (e.code === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 5);
  else if (e.code === 'ArrowRight') audio.currentTime += 5;
  else if (e.key === ',') audio.currentTime = Math.max(0, audio.currentTime - beatLength(tl.grid, beatAt(tl.grid, audio.currentTime)));
  else if (e.key === '.') audio.currentTime += beatLength(tl.grid, beatAt(tl.grid, audio.currentTime));
  else if (e.key === 'd') debugEl.style.display = debugEl.style.display === 'block' ? 'none' : 'block';
  else if (e.key === 'm') marks.push(audio.currentTime);
  else if (e.key === 'c') navigator.clipboard.writeText(JSON.stringify(marks.map(x => +x.toFixed(3))));
});

// Seek with ?t=seconds (handy for checking a shot without listening from the top).
const qt = new URLSearchParams(location.search).get('t');
if (qt) audio.currentTime = +qt;
// Expose for debugging / screenshots.
(window as unknown as { crab: unknown }).crab = { audio, renderer, canvas };
