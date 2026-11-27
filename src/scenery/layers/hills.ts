import { type RC, type Pt, cut, cutCircle, geom, group, fillS, glow } from '../paper';
import { css, mix, type RGB } from '../color';
import { rnd } from '../rng';
import { shade, shadeLit, FLAG_COLOURS } from '../palette';

interface Band { base: number; amp: number; wl: number; ph: number }

function bandY(b: Band, x: number, S: number): number {
  const u = x / (b.wl * S);
  return b.base - b.amp * S * (0.55 * (0.5 + 0.5 * Math.sin(u + b.ph)) + 0.3 * (0.5 + 0.5 * Math.sin(u * 2.13 + b.ph * 1.7)) + 0.15 * Math.sin(u * 4.7 + b.ph * 0.3));
}

function bandPath(rc: RC, b: Band, salt: number): Path2D {
  const { w, h, S } = rc;
  const pts: Pt[] = [];
  const step = 30 * S;
  for (let x = -60 * S; x <= w + 60 * S + step; x += step) pts.push([x, bandY(b, x, S)]);
  pts.push([w + 80 * S, h + 10], [-80 * S, h + 10]);
  return cut(pts, rc.seed * 17 + salt, 1.3 * S, 22 * S);
}

function bands(rc: RC) {
  const { L, seed } = rc;
  return {
    far: { base: L.farY, amp: 90, wl: 260, ph: rnd(seed, 1) * 6 },
    far2: { base: L.far2Y, amp: 70, wl: 190, ph: rnd(seed, 2) * 6 },
    mid: { base: L.midY, amp: 55, wl: 230, ph: rnd(seed, 3) * 6 },
    field: { base: L.fieldY, amp: 18, wl: 420, ph: rnd(seed, 4) * 6 },
  };
}

/** Far hills: two pale rolling bands, the nearer one with a row of tiny trees on its ridge. */
export function drawHillsFar(rc: RC) {
  const { S, pal, w } = rc;
  const B = bands(rc);
  const far = geom(rc, 'hillFar', () => bandPath(rc, B.far, 1));
  group(rc, 500, 0, 0, () => fillS(rc, far, css(pal.hillFar)), 0.3, 0);

  // A few tiny trees on the farthest ridge.
  const treeCol = css(mix(pal.hillFar, pal.treeDark, 0.35));
  const n = Math.round(w / (90 * S));
  for (let i = 0; i < n; i++) {
    if (rnd(rc.seed, 510, i) < 0.45) continue;
    const x = (i + rnd(rc.seed, 511, i)) * 90 * S;
    const y = bandY(B.far, x, S);
    const r = (6 + 5 * rnd(rc.seed, 512, i)) * S;
    const path = geom(rc, `ft${i}`, () => cutCircle(0, -r, r, 520 + i, S));
    group(rc, 520 + i, x, y + 2 * S, () => fillS(rc, path, treeCol), 0.4);
  }

  const far2 = geom(rc, 'hillFar2', () => bandPath(rc, B.far2, 2));
  group(rc, 501, 0, 0, () => fillS(rc, far2, css(pal.hillFar2)), 0.3, 0);

  // Hedgerow dots along the second ridge.
  const hedge = css(mix(pal.hillFar2, pal.treeDark, 0.45));
  const m = Math.round(w / (55 * S));
  for (let i = 0; i < m; i++) {
    if (rnd(rc.seed, 530, i) < 0.3) continue;
    const x = (i + rnd(rc.seed, 531, i)) * 55 * S;
    const y = bandY(B.far2, x, S);
    const r = (8 + 7 * rnd(rc.seed, 532, i)) * S;
    const path = geom(rc, `ht${i}`, () => cutCircle(0, -r * 0.8, r, 540 + i, S));
    group(rc, 540 + i, x, y + 4 * S, () => fillS(rc, path, hedge), 0.4);
  }

  drawDrones(rc);
}

/** Mid hill with trees and a scatter of camping tents, then the festival field itself. */
export function drawHillsMid(rc: RC) {
  const { S, pal, w, L } = rc;
  const B = bands(rc);
  const mid = geom(rc, 'hillMid', () => bandPath(rc, B.mid, 3));
  group(rc, 600, 0, 0, () => fillS(rc, mid, css(pal.hillMid)), 0.3, 0);

  // Camping tents dotted on the mid hill (tiny triangles that glow a little at night).
  const nt = Math.round(w / (40 * S));
  for (let i = 0; i < nt; i++) {
    if (rnd(rc.seed, 610, i) < 0.55) continue;
    const x = (i + rnd(rc.seed, 611, i)) * 40 * S;
    const y = bandY(B.mid, x, S) + (14 + 26 * rnd(rc.seed, 612, i)) * S;
    if (y > L.fieldY + 4 * S) continue;
    const s = (9 + 6 * rnd(rc.seed, 613, i)) * S;
    const base = FLAG_COLOURS[Math.floor(rnd(rc.seed, 614, i) * FLAG_COLOURS.length)];
    const path = geom(rc, `ct${i}`, () => cut([[-s, 0], [0, -s * 0.95], [s, 0]], 620 + i, 0.6 * S, 1e9));
    const lit = pal.glow * (rnd(rc.seed, 615, i) < 0.5 ? 1 : 0.2);
    group(rc, 620 + i, x, y, () => fillS(rc, path, shadeLit(pal, base, lit * 0.8), 0.5), 0.5);
    if (lit > 0.3) glow(rc, x, y - s * 0.3, s * 2.2, pal.lamp, lit * 0.35);
  }

  // Trees on the mid hill.
  const n = Math.round(w / (120 * S));
  for (let i = 0; i < n; i++) {
    if (rnd(rc.seed, 630, i) < 0.35) continue;
    const x = (i + rnd(rc.seed, 631, i)) * 120 * S;
    const y = bandY(B.mid, x, S) + 10 * S;
    const s = (0.6 + 0.5 * rnd(rc.seed, 632, i)) * S;
    if (rnd(rc.seed, 633, i) < 0.4) pine(rc, x, y, s, 640 + i);
    else lollipop(rc, x, y, s, 640 + i);
  }

  // The field.
  const field = geom(rc, 'field', () => bandPath(rc, B.field, 4));
  group(rc, 601, 0, 0, () => fillS(rc, field, css(pal.field)), 0.3, 0);
  // Mown stripes fanning out from the stage.
  const stripes = geom(rc, 'stripes', () => {
    const p = new Path2D();
    const top = L.fieldY + 14 * S;
    for (let k = -6; k <= 6; k += 2) {
      const x0 = L.cx + k * 70 * S, x1 = L.cx + (k + 1) * 70 * S;
      const spread = 3.6;
      cut([[x0, top], [x1, top], [L.cx + (x1 - L.cx) * spread, rc.h + 10], [L.cx + (x0 - L.cx) * spread, rc.h + 10]], 650 + k, 1.2 * S, 30 * S, p);
    }
    return p;
  });
  group(rc, 602, 0, 0, () => fillS(rc, stripes, css(pal.fieldLight)), 0.3, 0);
}

export function lollipop(rc: RC, x: number, y: number, s: number, id: number) {
  const { pal, S } = rc;
  const trunk = geom(rc, `lt${id}`, () => cut([[-6 * s, 0], [-4 * s, -60 * s], [4 * s, -60 * s], [6 * s, 0]], id, 0.8 * S, 1e9));
  const back = geom(rc, `lb${id}`, () => cutCircle(6 * s, -78 * s, 36 * s, id + 1, S));
  const front = geom(rc, `lf${id}`, () => {
    const p = cutCircle(-4 * s, -84 * s, 32 * s, id + 2, S);
    return cutCircle(14 * s, -66 * s, 20 * s, id + 3, S, p);
  });
  group(rc, id, x, y, () => {
    fillS(rc, trunk, css(pal.trunk), 0.6);
    fillS(rc, back, css(pal.treeDark), 0.8);
    fillS(rc, front, css(pal.tree), 0);
  });
}

export function pine(rc: RC, x: number, y: number, s: number, id: number) {
  const { pal, S } = rc;
  const p1 = geom(rc, `pa${id}`, () => cut([[-34 * s, -10 * s], [0, -80 * s], [34 * s, -10 * s]], id, 1 * S, 1e9));
  const p2 = geom(rc, `pb${id}`, () => cut([[-26 * s, -50 * s], [0, -120 * s], [26 * s, -50 * s]], id + 1, 1 * S, 1e9));
  const trunk = geom(rc, `pt${id}`, () => cut([[-5 * s, 0], [-5 * s, -14 * s], [5 * s, -14 * s], [5 * s, 0]], id + 2, 0.6 * S, 1e9));
  group(rc, id, x, y, () => {
    fillS(rc, trunk, css(pal.trunk), 0.5);
    fillS(rc, p1, css(pal.treeDark), 0.6);
    fillS(rc, p2, css(pal.tree), 0.6);
  });
}

/** Two little survey drones bobbing over the hills, scanning with a faint cone. */
function drawDrones(rc: RC) {
  const { ctx, w, h, S, pal } = rc;
  const spots: [number, number][] = [[0.785, 0.335], [0.205, 0.105]];
  const body: RGB = [70, 74, 88];
  spots.forEach(([fx, fy], i) => {
    const x = w * fx + Math.sin(rc.t * 0.7 + i * 2) * 26 * S;
    const y = h * fy + Math.sin(rc.t * 1.9 + i) * 6 * S;
    // Scanning cone, sweeping side to side.
    const sweep = Math.sin(rc.t * 1.3 + i * 1.7) * 0.35;
    const len = 150 * S;
    const coneA = 0.1 + 0.3 * pal.glow;
    ctx.save();
    ctx.translate(x, y + 6 * S);
    ctx.rotate(sweep);
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, css([160, 255, 220], coneA));
    g.addColorStop(1, css([160, 255, 220], 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-3 * S, 0);
    ctx.lineTo(3 * S, 0);
    ctx.lineTo(34 * S, len);
    ctx.lineTo(-34 * S, len);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const shape = geom(rc, `drone${i}`, () => {
      const p = cut([[-14 * S, -3 * S], [14 * S, -3 * S], [10 * S, 5 * S], [-10 * S, 5 * S]], 700 + i, 0.6 * S, 1e9);
      cut([[-30 * S, -8 * S], [-14 * S, -8 * S], [-14 * S, -5 * S], [-30 * S, -5 * S]], 702 + i, 0.4 * S, 1e9, p);
      cut([[14 * S, -8 * S], [30 * S, -8 * S], [30 * S, -5 * S], [14 * S, -5 * S]], 704 + i, 0.4 * S, 1e9, p);
      cut([[-24 * S, -8 * S], [-21 * S, -8 * S], [-21 * S, -2 * S], [-24 * S, -2 * S]], 706 + i, 0.3 * S, 1e9, p);
      cut([[21 * S, -8 * S], [24 * S, -8 * S], [24 * S, -2 * S], [21 * S, -2 * S]], 708 + i, 0.3 * S, 1e9, p);
      return p;
    });
    group(rc, 710 + i, x, y, (c) => {
      fillS(rc, shape, shade(pal, body), 0.5);
      c.fillStyle = (rc.frame + i) % 6 < 3 ? '#ff4040' : '#40ff80';
      c.fillRect(-2 * S, -1 * S, 4 * S, 3 * S);
    });
    if (pal.glow > 0.05) glow(rc, x, y + 2 * S, 9 * S, (rc.frame + i) % 6 < 3 ? [255, 64, 64] : [64, 255, 128], pal.glow * 0.8);
  });
}
