// A paper quadcopter drone with an optional scanning beam.
// Units: origin at the body centre, y down, about 170 units across the rotors.

import { type Lighting, makeLight, setPaperShadow, noShadow, emissive } from '../singer/paper';

export interface DronePose {
  /** Body roll in degrees. */
  tilt: number;
  /** Scan beam: 0 off .. 1 full. */
  beam: number;
  /** Beam length in drone units, and sweep angle in degrees (0 = straight down). */
  beamLen: number;
  beamAngle: number;
  /** 0..1 position of the scan line travelling down the beam. */
  scan: number;
  /** Belly display: 'off', 'scan' (busy) or 'blank' (nothing found). */
  display: 'off' | 'scan' | 'blank' | 'tick';
}

export const DRONE_IDLE: DronePose = { tilt: 0, beam: 0, beamLen: 300, beamAngle: 0, scan: 0, display: 'off' };

/** Beam only; draw it before the drone body, usually after the things it scans. */
export function drawDroneBeam(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, pose: DronePose) {
  if (pose.beam <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate((pose.tilt + pose.beamAngle) * Math.PI / 180);
  const L = pose.beamLen, W = L * 0.42;
  const g = ctx.createLinearGradient(0, 20, 0, L);
  g.addColorStop(0, `rgba(120,255,210,${0.5 * pose.beam})`);
  g.addColorStop(1, `rgba(120,255,210,${0.12 * pose.beam})`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-6, 22); ctx.lineTo(6, 22); ctx.lineTo(W, L); ctx.lineTo(-W, L); ctx.closePath(); ctx.fill();
  // Travelling scan line.
  const sy = 22 + (L - 22) * pose.scan;
  const sw = 6 + (W - 6) * pose.scan;
  ctx.strokeStyle = `rgba(200,255,235,${0.9 * pose.beam})`;
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-sw, sy); ctx.lineTo(sw, sy); ctx.stroke();
  ctx.restore();
}

export function drawDrone(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, pose: DronePose, light?: Lighting, frame = 0) {
  const lit = makeLight(light, ctx);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(pose.tilt * Math.PI / 180);
  const px = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  const sh = () => setPaperShadow(ctx, px, light);

  // Arms.
  sh();
  ctx.fillStyle = lit('#4a5263');
  for (const s of [-1, 1]) {
    ctx.save(); ctx.rotate(s * 0.12);
    ctx.fillRect(s > 0 ? 0 : -78, -5, 78, 9);
    ctx.restore();
  }
  // Rotor masts and spinning blades (stepped, so they flicker like stop-motion).
  for (const s of [-1, 1]) for (const d of [0, 1]) {
    const rx = s * (d ? 76 : 50), ry = d ? -10 : -18;
    sh();
    ctx.fillStyle = lit('#333a48');
    ctx.fillRect(rx - 3, ry, 6, 12);
    noShadow(ctx);
    ctx.fillStyle = 'rgba(230,235,245,0.45)';
    ctx.beginPath(); ctx.ellipse(rx, ry, 30, 6, 0, 0, Math.PI * 2); ctx.fill();
    const a = ((frame * 3 + s + d) % 4) / 4;
    ctx.strokeStyle = lit('#222831'); ctx.lineWidth = 3;
    const bl = 28 * Math.cos(a * Math.PI);
    ctx.beginPath(); ctx.moveTo(rx - bl, ry - 1); ctx.lineTo(rx + bl, ry + 1); ctx.stroke();
  }
  // Body.
  sh();
  ctx.fillStyle = lit('#5c6678');
  ctx.beginPath(); ctx.roundRect(-38, -16, 76, 32, 12); ctx.fill();
  noShadow(ctx);
  ctx.fillStyle = lit('#f6c945');
  ctx.fillRect(-38, -4, 76, 6);
  // Belly display.
  ctx.fillStyle = lit('#1b2230');
  ctx.beginPath(); ctx.roundRect(-18, 2, 36, 12, 3); ctx.fill();
  if (pose.display === 'scan') {
    ctx.fillStyle = emissive(ctx, '#7dffcf');
    const k = frame % 4;
    for (let i = 0; i < 4; i++) ctx.fillRect(-15 + i * 8, 5, 6, i === k ? 6 : 3);
  } else if (pose.display === 'tick') {
    ctx.strokeStyle = emissive(ctx, '#7dffcf'); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5, 8); ctx.lineTo(-1, 12); ctx.lineTo(7, 4); ctx.stroke();
  } else if (pose.display === 'blank') {
    ctx.fillStyle = '#c9ccd2';
    ctx.fillRect(-15, 7, 30, 3);
  }
  // Nav LEDs.
  const on = frame % 6 < 3;
  ctx.fillStyle = emissive(ctx, on ? '#ff4d4d' : '#7a2a2a');
  ctx.beginPath(); ctx.arc(-78, -1, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = emissive(ctx, on ? '#5cff8d' : '#2a6a3a');
  ctx.beginPath(); ctx.arc(78, -1, 4, 0, Math.PI * 2); ctx.fill();
  // Camera eye.
  sh();
  ctx.fillStyle = lit('#2b303b');
  ctx.beginPath(); ctx.arc(0, 20, 11, 0, Math.PI * 2); ctx.fill();
  noShadow(ctx);
  ctx.fillStyle = emissive(ctx, pose.beam > 0.1 ? '#9dffe0' : '#5a7bd8');
  ctx.beginPath(); ctx.arc(0, 22, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.arc(-2, 20, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
