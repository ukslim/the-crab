// Small props for lyric images: a peacock, a flying photo, the Team banner.
// All drawn as flat paper cut-outs, origin as noted per prop, y down.

import { type Lighting, makeLight, setPaperShadow, noShadow, hash01 } from '../singer/paper';

const D2R = Math.PI / 180;

/** Peacock standing, feet at origin, about 160 units tall. `fan` 0..1 opens the tail, `scream` 0..1 opens the beak. */
export function drawPeacock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, fan: number, scream: number, light?: Lighting) {
  const lit = makeLight(light, ctx);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const px = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  const sh = () => setPaperShadow(ctx, px, light);
  // Tail: closed it trails behind, open it is a fan of eyes.
  const n = 13;
  for (let i = 0; i < n; i++) {
    const a = (-90 + (i - (n - 1) / 2) * (6 + 9 * fan)) * D2R;
    const closed = (150 + (i - 6) * 2) * D2R;
    const ang = closed + (a - closed) * fan;
    const L = 120 + 40 * fan;
    ctx.save();
    ctx.translate(-10, -50);
    ctx.rotate(ang + Math.PI / 2);
    sh();
    ctx.fillStyle = lit(i % 2 ? '#1f8a70' : '#2a9d8f');
    ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(-16, -L * 0.6, 0, -L); ctx.quadraticCurveTo(16, -L * 0.6, 4, 0); ctx.closePath(); ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = lit('#f4d35e'); ctx.beginPath(); ctx.ellipse(0, -L + 16, 9, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lit('#1d3557'); ctx.beginPath(); ctx.ellipse(0, -L + 16, 5, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // Legs.
  ctx.strokeStyle = lit('#8a7a5a'); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-6, -38); ctx.lineTo(-8, 0); ctx.moveTo(6, -38); ctx.lineTo(8, 0); ctx.stroke();
  // Body.
  sh();
  ctx.fillStyle = lit('#1e5fa8');
  ctx.beginPath(); ctx.ellipse(0, -60, 26, 30, 0.2, 0, Math.PI * 2); ctx.fill();
  // Neck and head, stretched up when screaming.
  const nh = 50 + 14 * scream;
  ctx.beginPath(); ctx.moveTo(-8, -78); ctx.quadraticCurveTo(-2, -78 - nh * 0.6, 8, -80 - nh); ctx.lineTo(18, -76 - nh); ctx.quadraticCurveTo(10, -78 - nh * 0.5, 12, -74); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(13, -84 - nh, 12, 0, Math.PI * 2); ctx.fill();
  noShadow(ctx);
  // Crest.
  ctx.fillStyle = lit('#1e5fa8');
  for (let i = -1; i <= 1; i++) { ctx.save(); ctx.translate(12 + i * 4, -94 - nh); ctx.rotate(i * 0.3); ctx.fillRect(-1, -16, 2, 16); ctx.beginPath(); ctx.arc(0, -17, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  // Face patch, eye and beak.
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(17, -86 - nh, 5, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(17, -86 - nh, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = lit('#c9a227');
  const o = 0.1 + 0.6 * scream;
  ctx.save(); ctx.translate(24, -83 - nh);
  ctx.save(); ctx.rotate(-o); ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(14, 0); ctx.lineTo(0, 2); ctx.fill(); ctx.restore();
  ctx.save(); ctx.rotate(o * 0.6); ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(12, 1); ctx.lineTo(0, 3); ctx.fill(); ctx.restore();
  ctx.restore();
  // Scream lines.
  if (scream > 0.3) {
    ctx.strokeStyle = lit('#2a1a14'); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const a = i * 0.35;
      ctx.beginPath(); ctx.moveTo(44 + Math.cos(a) * 4, -84 - nh + Math.sin(a) * 18); ctx.lineTo(44 + 20 * scream + Math.cos(a) * 10, -84 - nh + Math.sin(a) * 30); ctx.stroke();
    }
  }
  ctx.restore();
}

/** An instant photo, centre at origin, 100 units wide at s = 1, showing a tiny crab. */
export function drawPhoto(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, seed: number, light?: Lighting) {
  const lit = makeLight(light, ctx);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  const px = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  setPaperShadow(ctx, px, light);
  ctx.fillStyle = lit('#fbf8f0');
  ctx.fillRect(-50, -58, 100, 116);
  noShadow(ctx);
  const sky = ['#9ad1ff', '#ffd6a5', '#c3b1e1'][Math.floor(hash01(seed, 1) * 3)];
  ctx.fillStyle = lit(sky); ctx.fillRect(-42, -50, 84, 80);
  ctx.fillStyle = lit('#7cc46a'); ctx.fillRect(-42, 10, 84, 20);
  ctx.fillStyle = lit('#e2432a');
  ctx.beginPath(); ctx.ellipse(0, 4, 18, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-20, -10, 6, 0, Math.PI * 2); ctx.arc(20, -10, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** The Team banner on two poles, centre at origin, 300 units wide. A crab and a year. */
export function drawBanner(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, wave: number, light?: Lighting) {
  const lit = makeLight(light, ctx);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const px = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  const sh = () => setPaperShadow(ctx, px, light);
  sh();
  ctx.fillStyle = lit('#a27b4f');
  ctx.fillRect(-160, -70, 8, 330); ctx.fillRect(152, -70, 8, 330);
  const path = new Path2D();
  const top = (u: number) => -60 + 6 * Math.sin(wave + u * 4);
  path.moveTo(-152, top(0));
  for (let i = 1; i <= 10; i++) { const u = i / 10; path.lineTo(-152 + 304 * u, top(u)); }
  for (let i = 10; i >= 0; i--) { const u = i / 10; path.lineTo(-152 + 304 * u, top(u) + 110); }
  path.closePath();
  ctx.fillStyle = lit('#fbf3df');
  ctx.fill(path);
  noShadow(ctx);
  ctx.save(); ctx.clip(path);
  ctx.fillStyle = lit('#e63946'); ctx.fillRect(-160, -70, 320, 14); ctx.fillRect(-160, 40, 320, 14);
  ctx.restore();
  // Hand-painted crab and "'23".
  ctx.fillStyle = lit('#e2432a');
  ctx.beginPath(); ctx.ellipse(-70, 0, 34, 20, 0, 0, Math.PI * 2); ctx.fill();
  for (const sd of [-1, 1]) {
    ctx.beginPath(); ctx.arc(-70 + sd * 40, -24, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = lit('#e2432a'); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-70 + sd * 28, -8); ctx.lineTo(-70 + sd * 38, -18); ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-78, -8, 5, 0, Math.PI * 2); ctx.arc(-62, -8, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = lit('#1d3557');
  ctx.font = 'bold 64px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('’23', 60, 4);
  ctx.restore();
}
