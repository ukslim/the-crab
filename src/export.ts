// Offline render: draws every frame at a fixed frame rate (no real-time limit) and streams
// them to the dev server, which pipes them into ffmpeg with the song. See vite.config.ts.

import type { Timeline } from './timeline';
import { makeRenderer } from './draw';
import type { ShotList } from './video/shots';

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const status = document.getElementById('status')!;

const [tl, sl]: [Timeline, ShotList] = await Promise.all([
  fetch('timeline.json').then(r => r.json()),
  fetch('shots.json').then(r => r.json()),
]);
const renderer = makeRenderer(tl, sl);
// Default to the full running time, which outlasts the audio (the end card's fade and hold).
$('t1').value = renderer.length.toFixed(3);
const outName = new URLSearchParams(location.search).get('name') ?? 'the-crab';

async function run() {
  const fps = +$('fps').value, w = +$('w').value, h = +$('h').value;
  const t0 = +$('t0').value, t1 = +$('t1').value;
  canvas.width = w;
  canvas.height = h;
  const n = Math.ceil((t1 - t0) * fps);
  await fetch(`/__render/start?fps=${fps}&w=${w}&h=${h}&t0=${t0}&frames=${n}&name=${encodeURIComponent(outName)}`, { method: 'POST' });
  const started = performance.now();
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fps;
    renderer.render(ctx, w, h, t);
    const px = ctx.getImageData(0, 0, w, h).data;
    const res = await fetch('/__render/frame', { method: 'POST', body: px });
    if (!res.ok) { status.textContent = `Failed at frame ${i}: ${await res.text()}`; return; }
    if (i % 12 === 0) {
      const rate = (i + 1) / ((performance.now() - started) / 1000);
      status.textContent = `frame ${i + 1}/${n} · ${rate.toFixed(1)} fps · ~${Math.round((n - i) / rate)} s left`;
    }
  }
  const end = await fetch('/__render/end', { method: 'POST' });
  status.textContent = end.ok ? `Done: ${await end.text()}` : `Failed: ${await end.text()}`;
}

document.getElementById('go')!.onclick = () => { run().catch(e => { status.textContent = String(e); }); };
// ?auto=1 starts straight away (for scripted renders).
if (new URLSearchParams(location.search).get('auto')) {
  for (const k of ['fps', 'w', 'h', 't0', 't1']) { const v = new URLSearchParams(location.search).get(k); if (v) $(k).value = v; }
  run().catch(e => { status.textContent = String(e); });
}
