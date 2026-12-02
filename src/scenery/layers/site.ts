import { type RC, type Pt, cut, cutCircle, cutRect, geom, group, fillS, glow, sagPts, strip, ellipsePts, shapeTime, shapeFrame } from '../paper';
import { css, mix, mul, type RGB } from '../color';
import { rnd } from '../rng';
import { shade, shadeLit, BASE, FLAG_COLOURS, LIGHT_COLOURS } from '../palette';
import { lollipop } from './hills';

/**
 * Festival site behind the crowd: Ferris wheel and bell tents on the left, a striped marquee,
 * helter-skelter and food stalls on the right, feather flags and festoon lights throughout.
 */
export function drawSite(rc: RC) {
  const { w, S, L } = rc;
  const gy = L.siteY;

  // Back row: trees peeking over, feather flags.
  lollipop(rc, w * 0.035, gy - 18 * S, 1.05 * S, 900);
  lollipop(rc, w * 0.7, gy - 30 * S, 0.9 * S, 905);
  lollipop(rc, w * 0.975, gy - 26 * S, 1.1 * S, 910);

  featherFlag(rc, w * 0.012, gy - 4 * S, 250 * S, BASE.pink, 920);
  featherFlag(rc, w * 0.272, gy + 4 * S, 270 * S, BASE.yellow, 921);
  featherFlag(rc, w * 0.735, gy + 2 * S, 280 * S, BASE.teal, 922);
  featherFlag(rc, w * 0.995, gy - 2 * S, 240 * S, BASE.orange, 923);

  ferrisWheel(rc, w * 0.135, gy - 6 * S, 195 * S);
  helterSkelter(rc, w * 0.925, gy - 4 * S, S);
  marquee(rc, w * 0.83, gy + 8 * S, S);

  festoon(rc, w * 0.012, gy - 190 * S, w * 0.272, gy - 210 * S, 40 * S, 960);
  festoon(rc, w * 0.735, gy - 220 * S, w * 0.995, gy - 185 * S, 38 * S, 961);

  bellTent(rc, w * 0.06, gy + 34 * S, 1.0 * S, BASE.cream, BASE.red, 930);
  bellTent(rc, w * 0.235, gy + 30 * S, 0.9 * S, BASE.cream, BASE.blue, 931);
  peacock(rc, w * 0.165, gy + 40 * S, 0.9 * S);

  stall(rc, w * 0.778, gy + 48 * S, S, BASE.red, 0, 940);
  stall(rc, w * 0.955, gy + 52 * S, S, BASE.blue, 1, 941);
}

function featherFlag(rc: RC, x: number, gy: number, hgt: number, col: RGB, id: number) {
  const { S, pal } = rc;
  const pole = geom(rc, `fp${id}`, () => cutRect(-2.5 * S, -hgt, 5 * S, hgt, id, S * 0.4));
  const t = shapeTime(rc, (2 * Math.PI) / 3.1);
  const flutter = Math.sin(t * 3.1 + id) * 0.5 + 0.5;
  const fw = (38 + 10 * flutter) * S;
  const top = -hgt + 6 * S, bot = -hgt * 0.42;
  const pts: Pt[] = [[2 * S, top], [2 * S, bot]];
  for (let i = 0; i <= 10; i++) {
    const f = 1 - i / 10;
    const yy = top + (bot - top) * f;
    const bulge = Math.sin(Math.pow(f, 0.8) * Math.PI) * fw * (0.6 + 0.4 * (1 - f)) + 4 * S;
    pts.push([2 * S + bulge + Math.sin(f * 7 + t * 4 + id) * 3 * S, yy]);
  }
  const sail = cut(pts, id + shapeFrame(rc) % 3, 0.9 * S, 20 * S);
  group(rc, id, x, gy, () => {
    fillS(rc, pole, shade(pal, BASE.steel), 0.4);
    fillS(rc, sail, shade(pal, col), 0.8);
  });
}

function ferrisWheel(rc: RC, x: number, gy: number, r: number) {
  const { ctx, S, pal } = rc;
  const hubY = gy - r - 30 * S;
  const frame = shade(pal, BASE.white);
  const legs = geom(rc, 'fwLegs', () => {
    const p = cut([[-6 * S, 0], [6 * S, 0], [-r * 0.52 + 8 * S, r + 30 * S], [-r * 0.52 - 8 * S, r + 30 * S]], 801, 0.8 * S, 1e9);
    cut([[-6 * S, 0], [6 * S, 0], [r * 0.52 + 8 * S, r + 30 * S], [r * 0.52 - 8 * S, r + 30 * S]], 802, 0.8 * S, 1e9, p);
    return p;
  });
  const rim = geom(rc, 'fwRim', () => {
    const p = new Path2D();
    const outer = ellipsePts(0, 0, r, r, 40);
    const inner = ellipsePts(0, 0, r - 9 * S, r - 9 * S, 40).reverse();
    cut(outer, 803, 0.9 * S, 1e9, p);
    cut(inner, 804, 0.9 * S, 1e9, p);
    const outer2 = ellipsePts(0, 0, r * 0.55, r * 0.55, 28);
    const inner2 = ellipsePts(0, 0, r * 0.55 - 6 * S, r * 0.55 - 6 * S, 28).reverse();
    cut(outer2, 805, 0.7 * S, 1e9, p);
    cut(inner2, 806, 0.7 * S, 1e9, p);
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a), nx = -sa * 2.2 * S, ny = ca * 2.2 * S;
      cut([[nx, ny], [ca * r + nx, sa * r + ny], [ca * r - nx, sa * r - ny], [-nx, -ny]], 810 + i, 0.5 * S, 1e9, p);
    }
    return p;
  });
  const hub = geom(rc, 'fwHub', () => cutCircle(0, 0, 16 * S, 820, S));
  const cup = geom(rc, 'fwCup', () => {
    const p = cut([[-16 * S, 6 * S], [16 * S, 6 * S], [12 * S, 30 * S], [-12 * S, 30 * S]], 821, 0.7 * S, 1e9);
    cut([[-18 * S, 2 * S], [18 * S, 2 * S], [16 * S, -6 * S], [-16 * S, -6 * S]], 822, 0.6 * S, 1e9, p);
    return p;
  });
  const hanger = geom(rc, 'fwHanger', () => cutRect(-1.5 * S, 0, 3 * S, 8 * S, 823, S * 0.3));
  const rot = rc.t * 0.12;

  group(rc, 830, x, hubY, (c) => {
    fillS(rc, legs, frame, 1);
    c.save();
    c.rotate(rot);
    fillS(rc, rim, frame, 1);
    c.restore();
  }, 0.6);

  // Gondolas hang straight down from the rim.
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const gx = x + Math.cos(a) * r, gyy = hubY + Math.sin(a) * r;
    const col = FLAG_COLOURS[i % FLAG_COLOURS.length];
    group(rc, 840 + i, gx, gyy, () => {
      fillS(rc, hanger, frame, 0);
      fillS(rc, cup, shadeLit(pal, col, pal.glow * 0.5), 0.6);
    }, 0.8);
  }
  group(rc, 831, x, hubY, () => fillS(rc, hub, shade(pal, BASE.red), 0.6), 0.6);

  // Night: chasing bulbs on the rim and spokes.
  if (pal.glow > 0.02) {
    const nb = 24;
    for (let i = 0; i < nb; i++) {
      const a = rot + (i / nb) * Math.PI * 2;
      const on = (i + rc.frame) % 3 !== 0;
      const col = LIGHT_COLOURS[(i >> 1) % LIGHT_COLOURS.length];
      const bx = x + Math.cos(a) * (r - 4 * S), by = hubY + Math.sin(a) * (r - 4 * S);
      ctx.fillStyle = css(mix(pal.ambient, col, pal.glow), on ? 1 : 0.5);
      ctx.fillRect(bx - 2.5 * S, by - 2.5 * S, 5 * S, 5 * S);
      if (on) glow(rc, bx, by, 16 * S, col, pal.glow * 0.7);
    }
    for (let i = 0; i < 12; i++) {
      const a = rot + (i / 12) * Math.PI * 2;
      const bx = x + Math.cos(a) * r * 0.55, by = hubY + Math.sin(a) * r * 0.55;
      glow(rc, bx, by, 12 * S, pal.lamp, pal.glow * 0.6);
    }
  }
}

function bellTent(rc: RC, x: number, gy: number, s: number, cloth: RGB, trim: RGB, id: number) {
  const { S, pal } = rc;
  const body = geom(rc, `bt${id}`, () => cut([
    [-78 * s, 0], [-70 * s, -48 * s], [-14 * s, -118 * s], [0, -126 * s], [14 * s, -118 * s], [70 * s, -48 * s], [78 * s, 0],
  ], id, 1.1 * S, 16 * S));
  const band = geom(rc, `bb${id}`, () => cut([[-71 * s, -44 * s], [71 * s, -44 * s], [66 * s, -56 * s], [-66 * s, -56 * s]], id + 1, 0.7 * S, 14 * S));
  const door = geom(rc, `bd${id}`, () => cut([[-22 * s, 0], [0, -74 * s], [22 * s, 0]], id + 2, 0.8 * S, 1e9));
  const flap = geom(rc, `bf${id}`, () => cut([[0, -74 * s], [-30 * s, 0], [-14 * s, 0]], id + 3, 0.7 * S, 1e9));
  const flag = geom(rc, `bfl${id}`, () => {
    const p = cutRect(-1.5 * S, -150 * s, 3 * S, 26 * s, id + 4, S * 0.3);
    return cut([[1 * S, -150 * s], [26 * s, -143 * s], [1 * S, -136 * s]], id + 5, 0.5 * S, 1e9, p);
  });
  const lit = pal.glow;
  if (lit > 0.05) glow(rc, x, gy - 50 * s, 120 * s, pal.lamp, lit * 0.35);
  group(rc, id, x, gy, (c) => {
    fillS(rc, flag, shade(pal, trim), 0.4);
    fillS(rc, body, shadeLit(pal, cloth, lit * 0.75), 1);
    c.fillStyle = shadeLit(pal, trim, lit * 0.5);
    c.fill(band);
    c.fillStyle = lit > 0.05 ? css(mix(mix(pal.ambient, [40, 30, 50], 0.7), pal.lamp, lit)) : shade(pal, [60, 50, 60]);
    c.fill(door);
    fillS(rc, flap, shadeLit(pal, mix(cloth, [200, 180, 150], 0.3), lit * 0.6), 0.5);
  });
  if (lit > 0.05) glow(rc, x + 2 * S, gy - 20 * s, 34 * s, pal.lamp, lit * 0.8);
}

function marquee(rc: RC, x: number, gy: number, S: number) {
  const { pal } = rc;
  const W = 230 * S, H = 110 * S, roofH = 80 * S;
  const lit = pal.glow;
  const body = geom(rc, 'mqBody', () => cut([[-W / 2, 0], [-W / 2, -H], [W / 2, -H], [W / 2, 0]], 860, 1.1 * S, 16 * S));
  const roof = geom(rc, 'mqRoof', () => cut([
    [-W / 2 - 14 * S, -H + 4 * S], [-W / 4, -H - roofH], [0, -H - 24 * S], [W / 4, -H - roofH], [W / 2 + 14 * S, -H + 4 * S],
  ], 861, 1.1 * S, 18 * S));
  const stripes = geom(rc, 'mqStripes', () => {
    const p = new Path2D();
    const n = 8;
    for (let i = 0; i < n; i += 2) {
      const x0 = -W / 2 + (W * i) / n, x1 = -W / 2 + (W * (i + 1)) / n;
      cut([[x0, 0], [x0, -H], [x1, -H], [x1, 0]], 862 + i, 0.8 * S, 16 * S, p);
    }
    for (const px of [-W / 4, W / 4]) {
      for (let k = -2; k <= 2; k += 2) {
        cut([[px, -H - roofH], [px + (k - 0.5) * 22 * S, -H + 2 * S], [px + (k + 0.5) * 22 * S, -H + 2 * S]], 870 + k + px, 0.6 * S, 1e9, p);
      }
    }
    return p;
  });
  const scallops = geom(rc, 'mqScallop', () => {
    const p = new Path2D();
    const n = 10;
    for (let i = 0; i < n; i++) {
      const cx = -W / 2 - 10 * S + ((W + 20 * S) * (i + 0.5)) / n;
      cut(ellipsePts(cx, -H + 2 * S, (W + 20 * S) / n / 2, 12 * S, 10, 0, Math.PI), 880 + i, 0.5 * S, 1e9, p);
    }
    return p;
  });
  const door = geom(rc, 'mqDoor', () => cut([[-30 * S, 0], [-30 * S, -70 * S], [0, -86 * S], [30 * S, -70 * S], [30 * S, 0]], 890, 0.9 * S, 14 * S));
  const pennants = geom(rc, 'mqPen', () => {
    const p = new Path2D();
    for (const px of [-W / 4, W / 4]) {
      cutRect(px - 1.5 * S, -H - roofH - 30 * S, 3 * S, 30 * S, 891 + px, S * 0.3, p);
      cut([[px + 1 * S, -H - roofH - 30 * S], [px + 26 * S, -H - roofH - 23 * S], [px + 1 * S, -H - roofH - 16 * S]], 893 + px, 0.4 * S, 1e9, p);
    }
    return p;
  });
  if (lit > 0.05) glow(rc, x, gy - H * 0.6, 200 * S, pal.lamp, lit * 0.35);
  group(rc, 895, x, gy, (c) => {
    fillS(rc, pennants, shade(pal, BASE.yellow), 0.4);
    fillS(rc, roof, shadeLit(pal, BASE.cream, lit * 0.6), 1);
    fillS(rc, body, shadeLit(pal, BASE.cream, lit * 0.7), 0);
    c.fillStyle = shadeLit(pal, BASE.red, lit * 0.6);
    c.fill(stripes);
    fillS(rc, scallops, shadeLit(pal, BASE.yellow, lit * 0.5), 0.6);
    c.fillStyle = lit > 0.05 ? css(mix(mix(pal.ambient, [60, 30, 40], 0.7), pal.lamp, lit)) : shade(pal, [90, 40, 50]);
    c.fill(door);
  }, 0.6);
  if (lit > 0.05) glow(rc, x, gy - 30 * S, 60 * S, pal.lamp, lit * 0.8);
}

function helterSkelter(rc: RC, x: number, gy: number, S: number) {
  const { pal } = rc;
  const H = 300 * S, bw = 64 * S, tw = 40 * S;
  const tower = geom(rc, 'hsTower', () => cut([[-bw, 0], [-tw, -H], [tw, -H], [bw, 0]], 1000, 1 * S, 18 * S));
  const spiral = geom(rc, 'hsSpiral', () => {
    const p = new Path2D();
    const turns = 5;
    for (let i = 0; i < turns; i++) {
      const y0 = -H + (H * i) / turns + 18 * S;
      const half = (y: number) => tw + ((bw - tw) * (y + H)) / H + 10 * S;
      cut([[-half(y0), y0 + 10 * S], [half(y0), y0 - 10 * S], [half(y0 + 16 * S), y0 + 6 * S], [-half(y0 + 16 * S), y0 + 26 * S]], 1001 + i, 0.8 * S, 16 * S, p);
    }
    return p;
  });
  const cap = geom(rc, 'hsCap', () => {
    const p = cut([[-tw - 18 * S, -H + 4 * S], [0, -H - 80 * S], [tw + 18 * S, -H + 4 * S]], 1010, 1 * S, 16 * S);
    return p;
  });
  const capStripe = geom(rc, 'hsCapS', () => cut([[-12 * S, -H + 2 * S], [0, -H - 78 * S], [12 * S, -H + 2 * S]], 1011, 0.6 * S, 1e9));
  const flag = geom(rc, 'hsFlag', () => {
    const p = cutRect(-1.5 * S, -H - 112 * S, 3 * S, 34 * S, 1012, S * 0.3);
    return cut([[1 * S, -H - 112 * S], [30 * S, -H - 104 * S], [1 * S, -H - 96 * S]], 1013, 0.5 * S, 1e9, p);
  });
  const door = geom(rc, 'hsDoor', () => cut([[-16 * S, 0], [-16 * S, -38 * S], [0, -48 * S], [16 * S, -38 * S], [16 * S, 0]], 1014, 0.7 * S, 1e9));
  group(rc, 1020, x, gy, (c) => {
    fillS(rc, flag, shade(pal, BASE.red), 0.4);
    fillS(rc, tower, shade(pal, BASE.cream), 1);
    c.save();
    c.clip(tower);
    c.fillStyle = shadeLit(pal, BASE.yellow, pal.glow * 0.3);
    c.fill(spiral);
    c.restore();
    fillS(rc, cap, shade(pal, BASE.red), 0.8);
    c.fillStyle = shade(pal, BASE.cream);
    c.fill(capStripe);
    c.fillStyle = pal.glow > 0.05 ? css(mix(mix(pal.ambient, [40, 30, 50], 0.7), pal.lamp, pal.glow)) : shade(pal, [70, 50, 60]);
    c.fill(door);
  }, 0.6);
  if (pal.glow > 0.05) {
    for (let i = 0; i < 6; i++) {
      const yy = gy - H * (i + 0.5) / 6;
      const on = (i + rc.frame) % 2 === 0;
      glow(rc, x + (i % 2 ? 1 : -1) * (tw + 6 * S), yy, 14 * S, LIGHT_COLOURS[i % LIGHT_COLOURS.length], pal.glow * (on ? 0.8 : 0.3));
    }
    glow(rc, x, gy - H - 40 * S, 30 * S, pal.lamp, pal.glow * 0.5);
  }
}

function stall(rc: RC, x: number, gy: number, S: number, awningCol: RGB, icon: number, id: number) {
  const { pal } = rc;
  const W = 150 * S, H = 70 * S, aw = 44 * S;
  const lit = pal.glow;
  const counter = geom(rc, `stc${id}`, () => cutRect(-W / 2, -H, W, H, id, S));
  const back = geom(rc, `stb${id}`, () => cutRect(-W / 2 + 6 * S, -H - 70 * S, W - 12 * S, 70 * S, id + 1, S));
  const posts = geom(rc, `stp${id}`, () => {
    const p = cutRect(-W / 2 + 2 * S, -H - 80 * S, 6 * S, 80 * S, id + 2, S * 0.5);
    return cutRect(W / 2 - 8 * S, -H - 80 * S, 6 * S, 80 * S, id + 3, S * 0.5, p);
  });
  const awning = geom(rc, `sta${id}`, () => cut([[-W / 2 - 12 * S, -H - 80 * S], [-W / 2 + 4 * S, -H - 80 * S - aw], [W / 2 - 4 * S, -H - 80 * S - aw], [W / 2 + 12 * S, -H - 80 * S]], id + 4, 1 * S, 16 * S));
  const awStripes = geom(rc, `sts${id}`, () => {
    const p = new Path2D();
    const n = 6;
    for (let i = 0; i < n; i++) {
      const cx = -W / 2 - 12 * S + ((W + 24 * S) * (i + 0.5)) / n;
      cut(ellipsePts(cx, -H - 80 * S, (W + 24 * S) / n / 2, 14 * S, 10, 0, Math.PI), id + 10 + i, 0.5 * S, 1e9, p);
      if (i % 2 === 0) {
        const x0 = cx - (W + 24 * S) / n / 2, x1 = cx + (W + 24 * S) / n / 2;
        cut([[x0, -H - 80 * S], [x0 * 0.86, -H - 80 * S - aw], [x1 * 0.86, -H - 80 * S - aw], [x1, -H - 80 * S]], id + 20 + i, 0.5 * S, 1e9, p);
      }
    }
    return p;
  });
  // Shop sign: a picture, no words. 0 = a doughnut, 1 = an ice-cream cone.
  const sign = geom(rc, `stg${id}`, () => {
    const p = new Path2D();
    if (icon === 0) {
      cutCircle(0, -H - 80 * S - aw - 22 * S, 18 * S, id + 30, S, p);
    } else {
      cut([[-11 * S, -H - 80 * S - aw - 28 * S], [11 * S, -H - 80 * S - aw - 28 * S], [0, -H - 80 * S - aw + 4 * S]], id + 31, 0.6 * S, 1e9, p);
    }
    return p;
  });
  const signTop = geom(rc, `stt${id}`, () => {
    if (icon === 0) {
      const p = new Path2D();
      cutCircle(0, -H - 80 * S - aw - 22 * S, 7 * S, id + 32, S, p);
      return p;
    }
    return cutCircle(0, -H - 80 * S - aw - 32 * S, 14 * S, id + 33, S);
  });
  if (lit > 0.05) glow(rc, x, gy - H - 30 * S, 130 * S, pal.lamp, lit * 0.45);
  group(rc, id + 40, x, gy, (c) => {
    fillS(rc, back, lit > 0.05 ? css(mix(mul(pal.ambient, [120, 80, 70]), pal.lamp, lit * 0.9)) : shade(pal, [120, 80, 70]), 0);
    fillS(rc, posts, shade(pal, BASE.darkWood), 0.4);
    fillS(rc, awning, shadeLit(pal, BASE.cream, lit * 0.4), 0.8);
    c.fillStyle = shadeLit(pal, awningCol, lit * 0.4);
    c.fill(awStripes);
    fillS(rc, counter, shade(pal, BASE.wood), 0.8);
    if (icon === 0) {
      fillS(rc, sign, shade(pal, BASE.pink), 0.5);
      c.fillStyle = shade(pal, BASE.wood);
      c.fill(signTop);
    } else {
      fillS(rc, sign, shade(pal, BASE.orange), 0.5);
      fillS(rc, signTop, shade(pal, BASE.cream), 0.4);
    }
  }, 0.7);
}

function festoon(rc: RC, x0: number, y0: number, x1: number, y1: number, sag: number, id: number) {
  const { ctx, S, pal } = rc;
  const pts = sagPts(x0, y0, x1, y1, sag, 16);
  strip(rc, pts, id, 1.6 * S, shade(pal, BASE.charcoal), 0.5);
  const n = 12;
  for (let i = 1; i < n; i++) {
    const f = i / n;
    const bx = x0 + (x1 - x0) * f, by = y0 + (y1 - y0) * f + sag * 4 * f * (1 - f) + 5 * S;
    const on = pal.glow > 0.02;
    ctx.fillStyle = on ? css(mix(mul(pal.ambient, [230, 220, 200]), pal.lamp, pal.glow)) : shade(pal, [235, 230, 215]);
    ctx.beginPath();
    ctx.arc(bx, by, 4 * S, 0, Math.PI * 2);
    ctx.fill();
    if (on) glow(rc, bx, by, 18 * S, pal.lamp, pal.glow * (0.6 + 0.3 * rnd(id, i, rc.frame >> 2)));
  }
}

/** A peacock, just standing about. */
function peacock(rc: RC, x: number, gy: number, s: number) {
  const { pal, S } = rc;
  const tail = geom(rc, 'pkTail', () => cut(ellipsePts(0, -38 * s, 62 * s, 50 * s, 18, Math.PI, Math.PI * 2), 1100, 1 * S, 1e9));
  const eyes = geom(rc, 'pkEyes', () => {
    const p = new Path2D();
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (Math.PI * (i + 0.5)) / 7;
      cutCircle(Math.cos(a) * 48 * s, -38 * s + Math.sin(a) * 38 * s, 6 * s, 1101 + i, S, p);
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI + (Math.PI * (i + 0.5)) / 4;
      cutCircle(Math.cos(a) * 26 * s, -38 * s + Math.sin(a) * 20 * s, 5 * s, 1110 + i, S, p);
    }
    return p;
  });
  const body = geom(rc, 'pkBody', () => {
    const p = cut(ellipsePts(0, -30 * s, 14 * s, 18 * s, 14), 1120, 0.6 * S, 1e9);
    cut([[-4 * s, -40 * s], [4 * s, -40 * s], [6 * s, -66 * s], [-1 * s, -68 * s]], 1121, 0.5 * S, 1e9, p);
    cutCircle(3 * s, -70 * s, 7 * s, 1122, S, p);
    return p;
  });
  const beak = geom(rc, 'pkBeak', () => cut([[9 * s, -72 * s], [18 * s, -69 * s], [9 * s, -67 * s]], 1123, 0.3 * S, 1e9));
  const crest = geom(rc, 'pkCrest', () => {
    const p = new Path2D();
    for (let i = -1; i <= 1; i++) cutCircle(2 * s + i * 4 * s, -84 * s, 2.4 * s, 1124 + i, S, p);
    return p;
  });
  const legs = geom(rc, 'pkLegs', () => {
    const p = cutRect(-5 * s, -14 * s, 2 * s, 14 * s, 1130, S * 0.3);
    return cutRect(3 * s, -14 * s, 2 * s, 14 * s, 1131, S * 0.3, p);
  });
  group(rc, 1140, x, gy, (c) => {
    fillS(rc, tail, shade(pal, BASE.peacockTail), 0.8);
    c.fillStyle = shade(pal, BASE.peacock);
    c.fill(eyes);
    c.fillStyle = shade(pal, BASE.darkWood);
    c.fill(legs);
    fillS(rc, body, shade(pal, BASE.peacock), 0.5);
    c.fillStyle = shade(pal, BASE.gold);
    c.fill(beak);
    c.fillStyle = shade(pal, BASE.peacock);
    c.fill(crest);
  });
}
