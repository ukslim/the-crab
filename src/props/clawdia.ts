// Clawdia: a papier-mache crab carried aloft on two poles.
// Units: origin at the centre of her body, y down, body about 220 units wide.

import { type Lighting, makeLight, setPaperShadow, noShadow, hash01 } from '../singer/paper';

export interface ClawdiaPose {
  /** 0 closed .. 1 wide open pincers. */
  clawOpen: number;
  /** Claw arms raised, 0..1. */
  clawUp: number;
  /** Leg wiggle phase (radians). */
  legs: number;
  /** Pupil offset -1..1 (x) and -1..1 (y). */
  lookX: number;
  lookY: number;
  /** Body tilt in degrees. */
  tilt: number;
  /** Show the poles underneath. */
  poles: boolean;
  /** Paint job: 'red' (default) or 'pink'. */
  paint?: 'red' | 'pink';
}

export const CLAWDIA_REST: ClawdiaPose = { clawOpen: 0.3, clawUp: 0.3, legs: 0, lookX: 0, lookY: 0, tilt: 0, poles: true };

const PAINTS = {
  red: ['#e2432a', '#b52f1d', '#f2735a'],
  pink: ['#ff8cc6', '#e0609f', '#ffb3da'],
} as const;
const NEWS = '#eee4cc';

export function drawClawdia(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, pose: ClawdiaPose, light?: Lighting, frame = 0) {
  const lit = makeLight(light, ctx);
  const [RED, RED_D, RED_L] = PAINTS[pose.paint ?? 'red'];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const px = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  const sh = () => setPaperShadow(ctx, px, light);
  const edge = () => { noShadow(ctx); ctx.strokeStyle = 'rgba(80,20,10,0.35)'; ctx.lineWidth = 2; ctx.stroke(); };

  if (pose.poles) {
    sh();
    ctx.fillStyle = lit('#a27b4f');
    for (const s of [-1, 1]) { ctx.save(); ctx.translate(s * 48, 20); ctx.rotate(s * 0.04); ctx.fillRect(-5, 0, 10, 420); ctx.restore(); }
  }
  ctx.rotate(pose.tilt * Math.PI / 180);

  // Legs, three a side.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const w = Math.sin(pose.legs + i * 1.3 + (s > 0 ? 0.6 : 0)) * 0.18;
      ctx.save();
      ctx.translate(s * (70 + i * 14), 20 + i * 6);
      ctx.rotate(s * (0.5 + i * 0.25 + w));
      sh();
      ctx.fillStyle = lit(i % 2 ? RED_D : RED);
      ctx.beginPath(); ctx.roundRect(-8, 0, 16, 56, 7); ctx.fill();
      ctx.translate(0, 52);
      ctx.rotate(s * -0.9 + w);
      ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.lineTo(1, 48); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // Claw arms and pincers.
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(s * 78, -18);
    ctx.rotate(s * (0.9 - 0.5 * pose.clawUp));
    sh();
    ctx.fillStyle = lit(RED);
    ctx.beginPath(); ctx.roundRect(-10, -62, 20, 66, 9); ctx.fill(); edge();
    ctx.translate(0, -58);
    ctx.rotate(s * (-0.8 - 0.4 * pose.clawUp));
    sh();
    ctx.beginPath(); ctx.roundRect(-9, -52, 18, 56, 8); ctx.fill(); edge();
    ctx.translate(0, -52);
    // Pincer: a fixed lower jaw and a hinged upper jaw.
    const open = 0.15 + 0.75 * pose.clawOpen;
    sh();
    ctx.fillStyle = lit(RED_L);
    ctx.beginPath(); ctx.ellipse(0, -16, 28, 24, 0, 0, Math.PI * 2); ctx.fill(); edge();
    ctx.save();
    ctx.translate(-s * 8, -30);
    ctx.rotate(s * 0.15);
    sh(); ctx.fillStyle = lit(RED);
    ctx.beginPath(); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(-16, -40, s * 6, -58); ctx.quadraticCurveTo(10, -30, 12, 0); ctx.closePath(); ctx.fill(); edge();
    ctx.restore();
    ctx.save();
    ctx.translate(s * 14, -26);
    ctx.rotate(s * open);
    sh(); ctx.fillStyle = lit(RED_D);
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-6, -32, s * 10, -46); ctx.quadraticCurveTo(12, -22, 10, 0); ctx.closePath(); ctx.fill(); edge();
    ctx.restore();
    ctx.restore();
  }

  // Eye stalks behind the shell top.
  for (const s of [-1, 1]) {
    sh(); ctx.fillStyle = lit(RED_D);
    ctx.save(); ctx.translate(s * 26, -50); ctx.rotate(s * 0.18);
    ctx.beginPath(); ctx.roundRect(-6, -48, 12, 52, 6); ctx.fill();
    ctx.restore();
  }

  // Shell: bumpy top edge, flatter underside.
  const shell = new Path2D();
  const N = 11;
  shell.moveTo(-112, 6);
  for (let i = 0; i <= N; i++) {
    const a = Math.PI + (i / N) * Math.PI;
    const r = 112, ry = 70;
    const bx = Math.cos(a) * r, by = Math.sin(a) * ry;
    const a2 = Math.PI + ((i + 0.5) / N) * Math.PI;
    if (i < N) shell.quadraticCurveTo(Math.cos(a2) * (r + 10), Math.sin(a2) * (ry + 10), Math.cos(Math.PI + ((i + 1) / N) * Math.PI) * r, Math.sin(Math.PI + ((i + 1) / N) * Math.PI) * ry);
    else shell.lineTo(bx, by);
  }
  shell.quadraticCurveTo(104, 40, 60, 46);
  shell.quadraticCurveTo(0, 56, -60, 46);
  shell.quadraticCurveTo(-104, 40, -112, 6);
  shell.closePath();
  sh();
  ctx.fillStyle = lit(RED);
  ctx.fill(shell);
  noShadow(ctx);
  ctx.save();
  ctx.clip(shell);
  // Pasted newspaper strips showing through the paint.
  for (let i = 0; i < 9; i++) {
    const r = (k: number) => hash01(i, k, 515);
    ctx.save();
    ctx.translate(-100 + 200 * r(1), -60 + 100 * r(2));
    ctx.rotate(-0.8 + 1.6 * r(3));
    const w = 50 + 40 * r(4), h = 16 + 8 * r(5);
    ctx.fillStyle = lit(NEWS);
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2 + 2); ctx.lineTo(w / 2 - 3, h / 2); ctx.lineTo(-w / 2 + 2, h / 2 - 1); ctx.closePath(); ctx.fill();
    // Tiny columns of newsprint (not legible).
    ctx.fillStyle = lit('#9c9282');
    for (let ly = -h / 2 + 4; ly < h / 2 - 2; ly += 3.4) ctx.fillRect(-w / 2 + 4, ly, w * (0.5 + 0.35 * r(6 + ly)), 1.1);
    ctx.restore();
    // Paint brushed back over most of it.
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = lit(RED);
    ctx.save();
    ctx.translate(-100 + 200 * r(1) + 10, -60 + 100 * r(2) + 4);
    ctx.rotate(-0.8 + 1.6 * r(3));
    ctx.fillRect(-w / 2 + w * 0.3 * r(7), -h, w * 0.7, h * 1.3);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // Shading under the shell rim, and a highlight.
  ctx.fillStyle = 'rgba(120,20,10,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 46, 120, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,230,210,0.28)';
  ctx.beginPath(); ctx.ellipse(-30, -36, 50, 14, -0.15, 0, Math.PI * 2); ctx.fill();
  // Glossy paste streaks.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const r = (k: number) => hash01(i, k, 616);
    ctx.beginPath(); ctx.moveTo(-70 + 140 * r(1), -40 + 50 * r(2)); ctx.quadraticCurveTo(-50 + 140 * r(3), -50 + 60 * r(4), -40 + 140 * r(5), -30 + 50 * r(6)); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(80,20,10,0.4)'; ctx.lineWidth = 2.2; ctx.stroke(shell);

  // Smile.
  ctx.strokeStyle = lit('#5a140c'); ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -2, 20, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();

  // Googly eyes.
  for (const s of [-1, 1]) {
    const ex = s * 34, ey = -104;
    sh();
    ctx.fillStyle = '#fbfbf6';
    ctx.beginPath(); ctx.arc(ex, ey, 19, 0, Math.PI * 2); ctx.fill();
    noShadow(ctx);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
    const jx = (hash01(frame, s, 7) - 0.5) * 3, jy = (hash01(frame, s, 8) - 0.5) * 3;
    // (Where the pupils look is a translation: with WebGL they are the same pieces wherever they look.)
    ctx.save();
    ctx.translate(pose.lookX * 8 + jx, pose.lookY * 8 + jy);
    ctx.fillStyle = '#151515';
    ctx.beginPath(); ctx.arc(ex, ey + 3, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ex - 3, ey, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
