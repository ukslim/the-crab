import { type RC, cutCircle, geom, glow } from '../paper';
import { css, mix, mul, type RGB } from '../color';
import { rnd } from '../rng';
import { shade, BASE, LIGHT_COLOURS } from '../palette';
import { parCans, discoBallPos } from './stage';

/** Searchlights sweeping the sky from behind the stage. Drawn in the backdrop, behind the stage. */
export function drawSkyBeams(rc: RC) {
  const { ctx, S, L, h } = rc;
  const k = rc.lights * (0.35 + 0.65 * rc.energy);
  if (k < 0.02) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const len = h * 1.1;
  const speed = 0.4 + 0.6 * rc.energy;
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const ox = L.cx + side * (i < 2 ? 150 : 330) * S;
    const oy = L.roofPeakY + 40 * S;
    const a = side * 0.22 + Math.sin(rc.t * speed + i * 1.9) * 0.42;
    const col: RGB = i < 2 ? [190, 210, 255] : LIGHT_COLOURS[(Math.floor(rc.beat / 8) + i) % LIGHT_COLOURS.length];
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, css(col, 0.32 * k));
    g.addColorStop(1, css(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-8 * S, 0);
    ctx.lineTo(8 * S, 0);
    ctx.lineTo(70 * S, -len);
    ctx.lineTo(-70 * S, -len);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** Additive show lights drawn over the crowd: stage wash, spot cones, lasers, disco reflections. */
export function drawLightsAdd(rc: RC) {
  const { ctx, w, h, S, L } = rc;
  const k = rc.lights;
  if (k < 0.01) return;
  const e = rc.energy, bp = rc.pulse;
  const bar = Math.floor(rc.beat / 4);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Wash on the stage.
  const washCol = LIGHT_COLOURS[(bar + 2) % LIGHT_COLOURS.length];
  glow(rc, L.cx, L.deckTopY - 120 * S, 520 * S, washCol, k * (0.08 + 0.1 * e) * (0.7 + 0.3 * bp));

  // Spot cones from the par cans: down onto the deck, and fanning into the crowd.
  const cans = parCans(rc);
  const spotA = k * (0.07 + 0.13 * e) * (0.7 + 0.3 * bp);
  cans.forEach(([px, py], i) => {
    const col = LIGHT_COLOURS[(i + bar) % LIGHT_COLOURS.length];
    const toCrowd = i % 2 === 1;
    const sway = Math.sin(rc.t * (0.6 + 0.9 * e) + i * 1.3) * (toCrowd ? 0.5 : 0.18);
    const len = toCrowd ? h * 0.75 : L.deckTopY - py + 10 * S;
    const spread = toCrowd ? 110 * S : 70 * S;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(sway + (toCrowd ? (px < L.cx ? 0.25 : -0.25) : 0));
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, css(col, spotA * 1.6));
    g.addColorStop(1, css(col, spotA * 0.15));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-9 * S, 0);
    ctx.lineTo(9 * S, 0);
    ctx.lineTo(spread, len);
    ctx.lineTo(-spread, len);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (!toCrowd) glow(rc, px + Math.sin(sway) * -len, L.deckTopY, 90 * S, col, spotA * 1.2);
  });

  // Lasers: count and spread grow with energy; brightness kicks on the beat.
  const laserK = k * smoothE(e);
  if (laserK > 0.01) {
    const n = Math.round(3 + 8 * e);
    const pattern = Math.floor(rc.beat / 16) % 3;
    const col = LIGHT_COLOURS[[4, 1, 0, 3][Math.floor(rc.beat / 8) % 4]];
    const origins: [number, number][] = [[L.cx, L.trussY + 8 * S], [L.cx - 230 * S, L.trussY + 8 * S], [L.cx + 230 * S, L.trussY + 8 * S]];
    const len = Math.max(w, h) * 1.6;
    const a = laserK * (0.45 + 0.55 * bp);
    origins.forEach(([ox, oy], oi) => {
      if (oi > 0 && e < 0.45) return;
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0.5 : i / (n - 1);
        let ang: number;
        if (pattern === 0) ang = Math.PI / 2 + (f - 0.5) * (0.6 + 1.6 * e) + Math.sin(rc.t * 1.1 + oi) * 0.25;
        else if (pattern === 1) ang = -Math.PI / 2 + (f - 0.5) * (1.2 + 1.4 * e) + Math.sin(rc.t * 0.8 + oi * 2) * 0.4;
        else ang = Math.PI / 2 + Math.sin(rc.t * (1.2 + e) + f * 5 + oi) * (0.6 + 0.6 * e);
        if (oi === 1) ang += 0.25;
        if (oi === 2) ang -= 0.25;
        const lc = oi === 0 ? col : LIGHT_COLOURS[(Math.floor(rc.beat / 8) + oi * 2) % LIGHT_COLOURS.length];
        // Along a rotated frame (the same line): drawn with WebGL, each beam is one cached piece.
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(ang);
        ctx.strokeStyle = css(lc, a * 0.12);
        ctx.lineWidth = 8 * S;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
        ctx.strokeStyle = css(mix(lc, [255, 255, 255], 0.3), a * 0.6);
        ctx.lineWidth = 2 * S;
        ctx.stroke();
        ctx.restore();
      }
      glow(rc, ox, oy, 40 * S, col, a);
    });
  }

  // Disco ball reflections: little squares of light drifting across everything.
  const [bx, by] = discoBallPos(rc);
  const discoA = k * (0.35 + 0.65 * e);
  glow(rc, bx, by, 80 * S, [255, 255, 255], discoA * (0.25 + 0.35 * bp));
  const ns = 70;
  for (let i = 0; i < ns; i++) {
    const speed = 0.05 + 0.03 * e;
    const u = (rnd(rc.seed, 1500, i) + rc.t * speed) % 1;
    const x = u * (w + 100 * S) - 50 * S;
    const y = h * (0.08 + 0.9 * rnd(rc.seed, 1501, i));
    const tw = rnd(rc.seed, 1502, i, rc.frame) > 0.25 ? 1 : 0.3;
    const sz = (3 + 4 * rnd(rc.seed, 1503, i)) * S;
    const col: RGB = rnd(rc.seed, 1504, i) > 0.7 ? LIGHT_COLOURS[i % LIGHT_COLOURS.length] : [255, 250, 235];
    ctx.fillStyle = css(col, discoA * 0.55 * tw * (0.6 + 0.4 * bp));
    ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
  }

  // A soft beat flash across the top of the frame when the energy is up.
  const flash = k * e * e * bp * 0.18;
  if (flash > 0.005) {
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.6);
    const fc = LIGHT_COLOURS[(bar + 4) % LIGHT_COLOURS.length];
    g.addColorStop(0, css(fc, flash));
    g.addColorStop(1, css(fc, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h * 0.6);
  }
  ctx.restore();
}

function smoothE(e: number) {
  const t = Math.max(0, Math.min(1, (e - 0.08) / 0.5));
  return t * t * (3 - 2 * t);
}

/** The disco ball itself (a solid paper object hanging in front of the canopy). Always there, sparkles at night. */
export function drawDiscoBall(rc: RC) {
  const { ctx, S, pal, L } = rc;
  const [bx, by] = discoBallPos(rc);
  const r = 30 * S;
  const ball = geom(rc, 'disco', () => cutCircle(0, 0, r, 1600, S));
  ctx.strokeStyle = shade(pal, BASE.charcoal);
  ctx.lineWidth = 2 * S;
  ctx.beginPath();
  ctx.moveTo(bx, L.roofPeakY + 30 * S);
  ctx.lineTo(bx, by - r);
  ctx.stroke();
  ctx.save();
  ctx.translate(bx, by);
  ctx.fillStyle = rc.shadowCss;
  ctx.save();
  ctx.translate(3 * S, 4 * S);
  ctx.fill(ball);
  ctx.restore();
  ctx.fillStyle = shade(pal, [176, 182, 196]);
  ctx.fill(ball);
  ctx.clip(ball);
  // Facets: a grid of small squares, a few lit up each frame.
  const f = 9 * S;
  const spin = (rc.t * 14 * S) % f;
  for (let gy = -r; gy < r; gy += f) {
    for (let gx = -r - f; gx < r; gx += f) {
      const ix = Math.round((gx + spin) / f), iy = Math.round(gy / f);
      const v = rnd(rc.seed, 1610 + ix, iy, rc.frame);
      const base = mul([150 + 90 * v, 155 + 90 * v, 175 + 80 * v], pal.ambient);
      const sparkle = rc.lights > 0.1 && v > 0.86;
      ctx.fillStyle = sparkle ? css(mix(base, LIGHT_COLOURS[(ix + iy + 60) % LIGHT_COLOURS.length], 0.4 + 0.6 * rc.lights)) : css(base);
      ctx.fillRect(gx + spin + 0.8 * S, gy + 0.8 * S, f - 1.6 * S, f - 1.6 * S);
    }
  }
  // Shade the lower right to read as a sphere.
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
  g.addColorStop(0, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.6, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,20,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}
