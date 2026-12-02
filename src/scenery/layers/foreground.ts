import { type RC, type Pt, cut, cutCircle, geom, group, fillS, glow, sagPts, strip, glMode } from '../paper';
import { css, mix, mul } from '../color';
import { rnd } from '../rng';
import { shade, BASE, FLAG_COLOURS } from '../palette';

/** Foreground: two strips of cut-paper grass with daisies along the bottom, bunting swags along the top. */
export function drawForeground(rc: RC) {
  drawGrass(rc);
  drawBunting(rc);
}

function grassStrip(rc: RC, salt: number, minH: number, maxH: number, bladeW: number): Path2D {
  const { w, h, S } = rc;
  const pts: Pt[] = [[-20 * S, h + 10]];
  let x = -20 * S;
  let i = 0;
  while (x < w + 20 * S) {
    const bw = bladeW * S * (0.7 + 0.6 * rnd(rc.seed, salt, i, 1));
    const bh = (minH + (maxH - minH) * Math.pow(rnd(rc.seed, salt, i, 2), 1.5)) * S;
    const lean = (rnd(rc.seed, salt, i, 3) - 0.5) * bw * 1.6;
    pts.push([x + bw * 0.5 + lean, h - bh]);
    x += bw;
    pts.push([x, h - (minH * 0.35) * S * rnd(rc.seed, salt, i, 4)]);
    i++;
  }
  pts.push([w + 20 * S, h + 10]);
  return cut(pts, rc.seed * 3 + salt, 0.6 * S, 1e9);
}

function drawGrass(rc: RC) {
  const { S, pal, w, h } = rc;
  const back = geom(rc, 'fgGrassBack', () => grassStrip(rc, 1700, 40, 110, 22));
  const front = geom(rc, 'fgGrassFront', () => grassStrip(rc, 1701, 18, 62, 16));
  group(rc, 1710, 0, 0, () => fillS(rc, back, css(pal.grassFgDark), 0), 0.8, 0);

  // Daisies and the odd buttercup poking up between the strips.
  const n = Math.round(w / (95 * S));
  const stem = css(pal.grassFgDark);
  for (let i = 0; i < n; i++) {
    if (rnd(rc.seed, 1720, i) < 0.3) continue;
    const x = (i + rnd(rc.seed, 1721, i)) * 95 * S;
    const y = h - (40 + 50 * rnd(rc.seed, 1722, i)) * S;
    const s = (0.7 + 0.5 * rnd(rc.seed, 1723, i)) * S;
    const yellow = rnd(rc.seed, 1724, i) < 0.3;
    const petals = geom(rc, `fgP${i}`, () => {
      const p = new Path2D();
      for (let k = 0; k < (yellow ? 5 : 8); k++) {
        const a = (k / (yellow ? 5 : 8)) * Math.PI * 2;
        cutCircle(Math.cos(a) * 8 * s, Math.sin(a) * 8 * s, (yellow ? 6 : 5) * s, 1730 + i * 10 + k, S, p);
      }
      return p;
    });
    const centre = geom(rc, `fgC${i}`, () => cutCircle(0, 0, 5 * s, 1800 + i, S));
    group(rc, 1900 + i, x, y, (c) => {
      c.strokeStyle = stem;
      c.lineWidth = 2.5 * s;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(2 * s, h - y + 10);
      c.stroke();
      fillS(rc, petals, shade(pal, yellow ? BASE.yellow : BASE.white), 0.5);
      c.fillStyle = shade(pal, yellow ? BASE.orange : BASE.yellow);
      c.fill(centre);
    });
  }
  group(rc, 1711, 0, 0, () => fillS(rc, front, css(pal.grassFg), 0), 0.8, 0);
}

function drawBunting(rc: RC) {
  const { ctx, w, S, pal } = rc;
  const swags: [number, number, number, number, number][] = [
    [-30 * S, 18 * S, w * 0.5, 26 * S, 95 * S],
    [w * 0.5, 26 * S, w + 30 * S, 14 * S, 85 * S],
  ];
  const string = shade(pal, [240, 235, 220]);
  swags.forEach(([x0, y0, x1, y1, sag], si) => {
    // (Held still with WebGL, where a swaying string would be a new full-width piece every frame.)
    const sway = glMode(rc) ? 0 : Math.sin(rc.t * 0.9 + si) * 5 * S;
    const pts = sagPts(x0, y0, x1, y1, sag + sway, 20);
    strip(rc, pts, 2000 + si, 2 * S, string, 0.4);
    const n = Math.max(6, Math.round((x1 - x0) / (62 * S)));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * f;
      const y = y0 + (y1 - y0) * f + (sag + sway) * 4 * f * (1 - f);
      const slope = Math.atan2(y1 - y0 + (sag + sway) * 4 * (1 - 2 * f), x1 - x0);
      const flap = Math.sin(rc.t * 2.4 + i * 0.9 + si) * 0.08;
      const col = FLAG_COLOURS[(i + si * 3) % FLAG_COLOURS.length];
      const tri = geom(rc, `bn${si}_${i}`, () => cut([[-22 * S, 0], [22 * S, 0], [0, 50 * S]], 2010 + si * 100 + i, 0.8 * S, 1e9));
      const dots = geom(rc, `bnd${si}_${i}`, () => {
        const p = new Path2D();
        if ((i + si) % 3 === 0) {
          cutCircle(-7 * S, 12 * S, 3.5 * S, 2300 + i, S, p);
          cutCircle(7 * S, 12 * S, 3.5 * S, 2301 + i, S, p);
          cutCircle(0, 26 * S, 3.5 * S, 2302 + i, S, p);
        }
        return p;
      });
      group(rc, 2100 + si * 100 + i, x, y, (c) => {
        fillS(rc, tri, shade(pal, col), 1);
        c.fillStyle = shade(pal, BASE.cream);
        c.fill(dots);
      }, 0.9, 0.9, slope + flap);
      // Festoon bulbs between flags glow at night.
      if (i < n - 1 && pal.glow > 0.02) {
        const f2 = (i + 1) / n;
        const bx = x0 + (x1 - x0) * f2;
        const by = y0 + (y1 - y0) * f2 + (sag + sway) * 4 * f2 * (1 - f2) + 4 * S;
        ctx.fillStyle = css(mix(mul([230, 220, 200], pal.ambient), pal.lamp, pal.glow));
        ctx.beginPath();
        ctx.arc(bx, by, 5 * S, 0, Math.PI * 2);
        ctx.fill();
        glow(rc, bx, by, 26 * S, pal.lamp, pal.glow * (0.55 + 0.3 * rnd(rc.seed, 2400 + i, si, rc.frame >> 2)));
      }
    }
  });
}

/** Vignette darkening the edges, stronger at night. */
export function drawVignette(rc: RC) {
  const { ctx, w, h, pal } = rc;
  const g = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.5, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, css(pal.shadow, 0));
  g.addColorStop(1, css(pal.shadow, pal.vignette));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
