import { type RC, type Pt, cut, cutCircle, geom, group, glow, fillS } from '../paper';
import { css, mix, smooth, lerp } from '../color';
import { rnd } from '../rng';

const BANDS = 7;

/** Sky: stacked tissue-paper bands from zenith to horizon, sun, moon and stars. */
export function drawSky(rc: RC) {
  const { ctx, w, h, S, pal, L } = rc;
  ctx.fillStyle = css(pal.skyTop);
  ctx.fillRect(0, 0, w, h);

  // Paper bands, each a slightly wavy strip, lighter toward the horizon.
  for (let i = 1; i <= BANDS; i++) {
    const f = i / BANDS;
    const top = lerp(-10 * S, L.horizonY, Math.pow(f, 0.8)) - 40 * S;
    const col = f < 0.55 ? mix(pal.skyTop, pal.skyMid, f / 0.55) : mix(pal.skyMid, pal.skyHorizon, (f - 0.55) / 0.45);
    const path = geom(rc, `skyband${i}`, () => {
      const pts: Pt[] = [];
      const ph = rnd(rc.seed, 70, i) * 6.28;
      const step = 60 * S;
      for (let x = -40 * S; x <= w + 40 * S + step; x += step) {
        pts.push([x, top + Math.sin(x / (380 * S) + ph) * 9 * S + Math.sin(x / (170 * S) + ph * 2) * 4 * S]);
      }
      pts.push([w + 60 * S, h + 10], [-60 * S, h + 10]);
      return cut(pts, rc.seed * 31 + i, 1.2 * S, 30 * S);
    });
    group(rc, 100 + i, 0, 0, () => fillS(rc, path, css(col)), 0.35, 0);
  }

  drawStars(rc);
  drawMoon(rc);
  drawSun(rc);
}

function drawStars(rc: RC) {
  const { ctx, w, S, pal, L } = rc;
  const a = pal.starAlpha;
  if (a < 0.01) return;
  const star = geom(rc, 'star', () => {
    const pts: Pt[] = [];
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 1 : 0.38;
      const an = (i / 8) * Math.PI * 2 - Math.PI / 2;
      pts.push([Math.cos(an) * r, Math.sin(an) * r]);
    }
    return cut(pts, 5, 0.02, 1e9);
  });
  const n = Math.round(150 * (w / (1920 * S)));
  for (let i = 0; i < n; i++) {
    const x = rnd(rc.seed, 200, i) * w;
    const y = Math.pow(rnd(rc.seed, 201, i), 1.4) * L.horizonY * 0.85;
    const big = rnd(rc.seed, 202, i) > 0.86;
    const tw = 0.55 + 0.45 * rnd(rc.seed, 203, i, rc.frame >> 1);
    const alpha = a * tw * smooth(L.horizonY * 0.9, L.horizonY * 0.4, y);
    if (alpha < 0.02) continue;
    if (big) {
      const r = (5 + 4 * rnd(rc.seed, 204, i)) * S;
      glow(rc, x, y, r * 3, pal.moon, alpha * 0.25);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(r, r);
      ctx.fillStyle = css(pal.moon, alpha);
      ctx.fill(star);
      ctx.restore();
    } else {
      ctx.fillStyle = css(pal.moon, alpha * 0.9);
      const r = (1.2 + 1.4 * rnd(rc.seed, 205, i)) * S;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
}

function drawMoon(rc: RC) {
  const { ctx, w, h, S, pal, L, p } = rc;
  const up = smooth(0.62, 0.12, p.dayness);
  if (up <= 0.001) return;
  const x = w * 0.075;
  const y = lerp(L.horizonY + 80 * S, h * 0.185, up);
  const r = 46 * S;
  glow(rc, x, y, r * 5, pal.moon, 0.35 * up);
  const disc = geom(rc, 'moon', () => cutCircle(0, 0, r, 7, S));
  const craters = geom(rc, 'moonCraters', () => {
    const p2 = new Path2D();
    cutCircle(-14 * S, -10 * S, 9 * S, 8, S, p2);
    cutCircle(12 * S, 8 * S, 12 * S, 9, S, p2);
    cutCircle(-6 * S, 18 * S, 6 * S, 10, S, p2);
    return p2;
  });
  group(rc, 300, x, y, () => {
    fillS(rc, disc, css(pal.moon), 0);
    ctx.fillStyle = css(mix(pal.moon, pal.skyMid, 0.22));
    ctx.fill(craters);
  }, 0.6);
}

function drawSun(rc: RC) {
  const { w, h, S, pal, L, p } = rc;
  const up = smooth(0.18, 1, p.dayness);
  const x = lerp(w * 0.86, w * 0.83, up);
  const y = lerp(L.horizonY + 60 * S, h * 0.14, up);
  if (y > L.horizonY + 70 * S) return;
  const r = lerp(70, 54, up) * S;
  glow(rc, x, y, r * 6, pal.sunGlow, 0.55 + 0.25 * (1 - up));
  const rays = geom(rc, 'sunRays', () => {
    const pts: Pt[] = [];
    const n = 28;
    for (let i = 0; i < n; i++) {
      const rr = i % 2 === 0 ? 1.42 : 1.12;
      const an = (i / n) * Math.PI * 2;
      pts.push([Math.cos(an) * rr, Math.sin(an) * rr]);
    }
    return cut(pts, 11, 0.025, 1e9);
  });
  const disc = geom(rc, 'sunDisc', () => cutCircle(0, 0, 1, 12, 0.012));
  group(rc, 301, x, y, (c) => {
    c.save();
    c.rotate(rc.t * 0.08);
    c.scale(r, r);
    c.fillStyle = css(pal.sunRays);
    c.fill(rays);
    c.restore();
    c.save();
    c.scale(r, r);
    c.fillStyle = css(pal.sun);
    c.fill(disc);
    c.restore();
  }, 0.6);
}

/** Drifting paper clouds: two-tone (shade piece behind, face piece in front). */
export function drawClouds(rc: RC) {
  const { w, h, S, pal } = rc;
  const n = Math.max(4, Math.round(6 * (w / (1920 * S))));
  for (let i = 0; i < n; i++) {
    const cw = (170 + 150 * rnd(rc.seed, 400, i)) * S;
    const y = h * (0.07 + 0.27 * rnd(rc.seed, 401, i));
    const speed = (6 + 8 * rnd(rc.seed, 402, i)) * S;
    const span = w + cw * 2;
    const x = ((rnd(rc.seed, 403, i) * span + rc.t * speed) % span) - cw;
    const face = geom(rc, `cloud${i}`, () => cloudPath(rc, cw, i, 0));
    const back = geom(rc, `cloudB${i}`, () => cloudPath(rc, cw * 1.04, i, 1));
    group(rc, 410 + i, x, y, (c) => {
      c.save();
      c.translate(7 * S, 7 * S);
      c.fillStyle = css(pal.cloudShade);
      c.fill(back);
      c.restore();
      c.fillStyle = css(pal.cloud);
      c.fill(face);
    }, 0.7);
  }
}

function cloudPath(rc: RC, cw: number, i: number, salt: number): Path2D {
  const S = rc.S;
  const p = new Path2D();
  const lobes = 3 + Math.floor(rnd(rc.seed, 420, i) * 3);
  const baseH = cw * 0.16;
  for (let k = 0; k < lobes; k++) {
    const f = (k + 0.5) / lobes;
    const r = cw * (0.15 + 0.16 * Math.sin(f * Math.PI)) * (0.85 + 0.3 * rnd(rc.seed, 421, i, k));
    cutCircle(cw * (f - 0.5) * 0.85, -r * 0.55, r, rc.seed * 7 + i * 13 + k + salt * 50, S, p);
  }
  const pts: Pt[] = [[-cw * 0.5, -baseH], [cw * 0.5, -baseH], [cw * 0.5 - baseH * 0.5, 0], [-cw * 0.5 + baseH * 0.5, 0]];
  cut(pts, rc.seed + i * 3 + salt, 1.2 * S, 14 * S, p);
  return p;
}
