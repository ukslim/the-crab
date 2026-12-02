import { type RC, type Pt, cut, cutCircle, cutRect, geom, group, fillS, glow, ellipsePts, wobblePts, toPath, shapeTime, shapeFrame } from '../paper';
import { css, mix, mul, type RGB } from '../color';
import { shade, BASE, FLAG_COLOURS, LIGHT_COLOURS } from '../palette';

/** Number of par cans on the truss. Exported so the lights overlay can aim beams from them. */
export const PAR_COUNT = 8;

/** Positions of the par cans' lenses (where spot beams start). */
export function parCans(rc: RC): Pt[] {
  const { L, S } = rc;
  const out: Pt[] = [];
  const span = (L.stageHalfW - 70 * S) * 2;
  for (let i = 0; i < PAR_COUNT; i++) {
    out.push([L.cx - span / 2 + (span * i) / (PAR_COUNT - 1), L.trussY + 40 * S]);
  }
  return out;
}

/** Where the disco ball hangs (in front of the canopy, above the performer's head). */
export function discoBallPos(rc: RC): Pt {
  return [rc.L.cx, rc.L.roofBottomY - 16 * rc.S];
}

/** Main stage: lattice towers, arched canopy with scalloped trim, sunburst back wall, light truss, deck and speakers. */
export function drawStage(rc: RC) {
  const { ctx, S, pal, L } = rc;
  const { cx, stageHalfW: hw } = L;
  const steel = shade(pal, mix(BASE.charcoal, BASE.steel, 0.25));
  const lightOn = rc.lights;
  const bar = Math.floor(rc.beat / 4);

  // Back wall with a painted sunburst. At night it doubles as a light wall that changes colour on the bar.
  const wallX = cx - hw + 20 * S, wallW = (hw - 20 * S) * 2;
  const wall = geom(rc, 'stWall', () => cutRect(wallX, L.roofBottomY - 10 * S, wallW, L.deckTopY - L.roofBottomY + 16 * S, 1200, S));
  const rays = geom(rc, 'stRays', () => {
    const p = new Path2D();
    const ox = cx, oy = L.deckTopY - 150 * S, R = 900 * S;
    const n = 26;
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      cut([[ox, oy], [ox + Math.cos(a0) * R, oy + Math.sin(a0) * R], [ox + Math.cos(a1) * R, oy + Math.sin(a1) * R]], 1201 + i, 1.2 * S, 40 * S, p);
    }
    cutCircle(ox, oy, 70 * S, 1230, S, p);
    return p;
  });
  const ledCol = LIGHT_COLOURS[bar % LIGHT_COLOURS.length];
  const ledAmt = lightOn * (0.18 + 0.27 * rc.energy) * (0.8 + 0.2 * rc.pulse);
  group(rc, 1240, 0, 0, (c) => {
    fillS(rc, wall, shade(pal, BASE.plum), 0);
    c.save();
    c.clip(wall);
    c.fillStyle = css(mix(mul(BASE.plumLight, pal.ambient), ledCol, ledAmt));
    c.fill(rays);
    c.restore();
  }, 0.4, 0.2);

  // Towers.
  for (const side of [-1, 1]) {
    const tx = cx + side * (hw - 6 * S);
    const top = L.roofBottomY - 20 * S, bot = L.deckFrontY + 6 * S;
    const tw = 30 * S;
    const posts = geom(rc, `stTw${side}`, () => {
      const p = cutRect(tx - tw / 2, top, 6 * S, bot - top, 1250 + side, S * 0.5);
      cutRect(tx + tw / 2 - 6 * S, top, 6 * S, bot - top, 1252 + side, S * 0.5, p);
      return p;
    });
    const zig: Pt[] = [];
    for (let y = top, k = 0; y <= bot; y += tw, k++) zig.push([tx + (k % 2 ? tw / 2 - 3 * S : -tw / 2 + 3 * S), y]);
    const zigPath = geom(rc, `stZ${side}`, () => toPath(wobblePts(zig, 1254 + side, 0.6 * S, 1e9, false), new Path2D(), false));
    group(rc, 1260 + side, 0, 0, (c) => {
      c.save();
      c.translate(2.5 * S, 3.5 * S);
      c.strokeStyle = rc.shadowCss;
      c.lineWidth = 3 * S;
      c.stroke(zigPath);
      c.fillStyle = rc.shadowCss;
      c.fill(posts);
      c.restore();
      c.strokeStyle = steel;
      c.lineWidth = 3 * S;
      c.lineJoin = 'round';
      c.stroke(zigPath);
      c.fillStyle = steel;
      c.fill(posts);
    }, 0.5, 0.15);
  }

  // Light truss and par cans.
  const truss = geom(rc, 'stTruss', () => cutRect(cx - hw - 4 * S, L.trussY, (hw + 4 * S) * 2, 16 * S, 1270, S));
  const can = geom(rc, 'stCan', () => {
    const p = cut([[-11 * S, 0], [11 * S, 0], [13 * S, 30 * S], [-13 * S, 30 * S]], 1271, 0.5 * S, 1e9);
    cutRect(-2 * S, -8 * S, 4 * S, 9 * S, 1272, S * 0.3, p);
    return p;
  });
  const lens = geom(rc, 'stLens', () => cut(ellipsePts(0, 30 * S, 12 * S, 5 * S, 12), 1273, 0.4 * S, 1e9));
  group(rc, 1275, 0, 0, () => fillS(rc, truss, steel, 1), 0.5, 0.1);
  parCans(rc).forEach(([px], i) => {
    const col = LIGHT_COLOURS[(i + bar) % LIGHT_COLOURS.length];
    const on = lightOn * (0.55 + 0.45 * rc.energy) * (0.7 + 0.3 * rc.pulse);
    group(rc, 1280 + i, px, L.trussY + 12 * S, (c) => {
      fillS(rc, can, shade(pal, BASE.charcoal), 0.6);
      c.fillStyle = css(mix(mul([200, 200, 210], pal.ambient), col, Math.min(1, on * 1.4)));
      c.fill(lens);
    }, 0.6);
    glow(rc, px, L.trussY + 42 * S, 30 * S, col, on * 0.9);
  });

  // Canopy: an arched shell in panels, with gold scallops along its lower edge.
  const left = cx - hw - 46 * S, right = cx + hw + 46 * S;
  const arch = (f: number) => L.roofBottomY - (L.roofBottomY - L.roofPeakY) * Math.pow(Math.sin(Math.PI * f), 0.55) - 8 * S;
  const roof = geom(rc, 'stRoof', () => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 24; i++) {
      const f = i / 24;
      pts.push([left + (right - left) * f, arch(f)]);
    }
    pts.push([right, L.roofBottomY + 4 * S], [left, L.roofBottomY + 4 * S]);
    return cut(pts, 1290, 1.2 * S, 22 * S);
  });
  const panels = geom(rc, 'stPanels', () => {
    const p = new Path2D();
    const n = 9;
    for (let i = 1; i < n; i += 2) {
      const f0 = i / n, f1 = (i + 1) / n;
      const x0 = left + (right - left) * f0, x1 = left + (right - left) * f1;
      const bx0 = cx + (x0 - cx) * 0.8, bx1 = cx + (x1 - cx) * 0.8;
      cut([[x0, arch(f0) - 4 * S], [x1, arch(f1) - 4 * S], [bx1, L.roofBottomY + 6 * S], [bx0, L.roofBottomY + 6 * S]], 1291 + i, 0.8 * S, 20 * S, p);
    }
    return p;
  });
  const scallops = geom(rc, 'stScallops', () => {
    const p = new Path2D();
    const n = 16;
    for (let i = 0; i < n; i++) {
      const x0 = left + ((right - left) * (i + 0.5)) / n;
      cut(ellipsePts(x0, L.roofBottomY, (right - left) / n / 2, 20 * S, 10, 0, Math.PI), 1300 + i, 0.6 * S, 1e9, p);
    }
    cutRect(left, L.roofBottomY - 8 * S, right - left, 10 * S, 1320, S, p);
    return p;
  });
  const pennants = geom(rc, 'stPennants', () => {
    const p = new Path2D();
    for (const f of [0.3, 0.5, 0.7]) {
      const x = left + (right - left) * f, y = arch(f);
      const hgt = f === 0.5 ? 64 * S : 48 * S;
      cutRect(x - 2 * S, y - hgt, 4 * S, hgt + 6 * S, 1330 + f * 10, S * 0.3, p);
    }
    return p;
  });
  group(rc, 1340, 0, 0, (c) => {
    c.fillStyle = shade(pal, BASE.charcoal);
    c.fill(pennants);
    fillS(rc, roof, shade(pal, BASE.navy), 0);
    c.fillStyle = shade(pal, mix(BASE.navy, BASE.blue, 0.45));
    c.fill(panels);
    fillS(rc, scallops, shade(pal, BASE.gold), 1);
  }, 0.4, 0.1);
  [0.3, 0.5, 0.7].forEach((f, i) => {
    const x = left + (right - left) * f, y = arch(f) - (f === 0.5 ? 64 : 48) * S;
    const flutter = Math.sin(shapeTime(rc, (2 * Math.PI) / 3) * 3 + i) * 4 * S;
    const flag = cut([[x + 2 * S, y], [x + 46 * S, y + 9 * S + flutter], [x + 2 * S, y + 20 * S]], 1350 + i + (shapeFrame(rc) % 2), 0.6 * S, 1e9);
    group(rc, 1350 + i, 0, 0, () => fillS(rc, flag, shade(pal, FLAG_COLOURS[i * 2]), 0.5), 0.6);
  });

  // Speakers either side on the deck.
  for (const side of [-1, 1]) {
    const sx = cx + side * (hw - 92 * S);
    const box = geom(rc, 'stSpk', () => {
      const p = cutRect(-46 * S, -100 * S, 92 * S, 100 * S, 1360, S);
      cutRect(-46 * S, -196 * S, 92 * S, 92 * S, 1361, S, p);
      return p;
    });
    const pump = 1 + 0.07 * rc.pulse * (0.4 + 0.6 * rc.energy);
    group(rc, 1365 + side, sx, L.deckTopY + 2 * S, (c) => {
      fillS(rc, box, shade(pal, BASE.charcoal), 1);
      for (const [yy, r] of [[-52, 32], [-150, 22]] as [number, number][]) {
        c.fillStyle = shade(pal, [90, 90, 110]);
        c.beginPath();
        c.arc(0, yy * S, r * S * pump, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = shade(pal, [30, 30, 38]);
        c.beginPath();
        c.arc(0, yy * S, r * 0.45 * S * pump, 0, Math.PI * 2);
        c.fill();
      }
    }, 0.6);
  }

  // Deck: wooden top and a dark skirt with a row of little flags and footlights.
  const top = geom(rc, 'stDeck', () => cutRect(cx - hw - 20 * S, L.deckTopY - 4 * S, (hw + 20 * S) * 2, 16 * S, 1370, S));
  const skirt = geom(rc, 'stSkirt', () => cutRect(cx - hw - 12 * S, L.deckTopY + 10 * S, (hw + 12 * S) * 2, L.deckFrontY - L.deckTopY - 6 * S, 1371, S));
  const flags = geom(rc, 'stSkirtFlags', () => {
    const p = new Path2D();
    const n = 22;
    const x0 = cx - hw - 4 * S, span = (hw + 4 * S) * 2;
    for (let i = 0; i < n; i++) {
      const fx = x0 + (span * (i + 0.5)) / n;
      cut([[fx - 16 * S, L.deckTopY + 12 * S], [fx + 16 * S, L.deckTopY + 12 * S], [fx, L.deckTopY + 42 * S]], 1380 + i, 0.6 * S, 1e9, p);
    }
    return p;
  });
  group(rc, 1390, 0, 0, (c) => {
    fillS(rc, skirt, shade(pal, mix(BASE.charcoal, BASE.plum, 0.4)), 0);
    fillS(rc, top, shade(pal, BASE.wood), 1);
    c.fillStyle = shade(pal, BASE.gold);
    c.fill(flags);
  }, 0.4, 0.1);
  const nf = 22, x0 = cx - hw - 4 * S, span = (hw + 4 * S) * 2;
  for (let i = 0; i < nf; i++) {
    const fx = x0 + (span * (i + 0.5)) / nf;
    const col: RGB = FLAG_COLOURS[i % FLAG_COLOURS.length];
    const tri = geom(rc, `stFl${i}`, () => cut([[fx - 13 * S, L.deckTopY + 14 * S], [fx + 13 * S, L.deckTopY + 14 * S], [fx, L.deckTopY + 38 * S]], 1400 + i, 0.5 * S, 1e9));
    rc.ctx.fillStyle = shade(pal, col);
    rc.ctx.fill(tri);
  }
  // Footlights along the deck edge.
  const fl = 12;
  for (let i = 0; i < fl; i++) {
    const fx = cx - hw + 40 * S + ((hw * 2 - 80 * S) * i) / (fl - 1);
    const fy = L.deckFrontY - 12 * S;
    ctx.fillStyle = css(mix(mul([200, 190, 170], pal.ambient), pal.lamp, pal.glow));
    ctx.beginPath();
    ctx.arc(fx, fy, 4 * S, 0, Math.PI * 2);
    ctx.fill();
    glow(rc, fx, fy, 22 * S, pal.lamp, pal.glow * 0.7);
  }
}
