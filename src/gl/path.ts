// Path commands as flat number arrays, shared by the recording context and a recordable Path2D.
//
// A path is a list of commands, each an opcode followed by its numbers:
//   M x y | L x y | Q cx cy x y | C c1x c1y c2x c2y x y | A x y r a0 a1 ccw
//   E x y rx ry rot a0 a1 ccw | R x y w h | Z | RR x y w h n r1..rn | T x1 y1 x2 y2 r (arcTo)

export const M = 0, L = 1, Q = 2, C = 3, A = 4, E = 5, R = 6, Z = 7, RR = 8, T = 9;

/** Numbers after each opcode (RR is variable: 5 + n). */
const ARGS = [2, 2, 4, 6, 6, 8, 4, 0, -1, 5];

/** Calls each command of `d` on a real path or context. */
export function replayPath(d: ArrayLike<number>, p: CanvasPath) {
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    switch (op) {
      case M: p.moveTo(d[i], d[i + 1]); i += 2; break;
      case L: p.lineTo(d[i], d[i + 1]); i += 2; break;
      case Q: p.quadraticCurveTo(d[i], d[i + 1], d[i + 2], d[i + 3]); i += 4; break;
      case C: p.bezierCurveTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]); i += 6; break;
      case A: p.arc(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], !!d[i + 5]); i += 6; break;
      case E: p.ellipse(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], !!d[i + 7]); i += 8; break;
      case R: p.rect(d[i], d[i + 1], d[i + 2], d[i + 3]); i += 4; break;
      case Z: p.closePath(); break;
      case RR: {
        const n = d[i + 4];
        const radii = Array.from({ length: n }, (_, k) => d[i + 5 + k]);
        p.roundRect(d[i], d[i + 1], d[i + 2], d[i + 3], n === 1 ? radii[0] : radii);
        i += 5 + n;
        break;
      }
      case T: p.arcTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4]); i += 5; break;
      default: throw new Error(`bad path op ${op}`);
    }
  }
}

/** Number of values a command at `i` takes up, opcode included. */
export function cmdLength(d: ArrayLike<number>, i: number): number {
  const op = d[i];
  return op === RR ? 6 + d[i + 5] : 1 + ARGS[op];
}

/** Grows `b` (x0, y0, x1, y1) to hold the path's points (conservatively: control points, arc circles). */
export function pathBounds(d: ArrayLike<number>, b: number[]) {
  const pt = (x: number, y: number) => {
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  };
  for (let i = 0; i < d.length;) {
    const op = d[i];
    switch (op) {
      case M: case L: pt(d[i + 1], d[i + 2]); break;
      case Q: pt(d[i + 1], d[i + 2]); pt(d[i + 3], d[i + 4]); break;
      case C: pt(d[i + 1], d[i + 2]); pt(d[i + 3], d[i + 4]); pt(d[i + 5], d[i + 6]); break;
      case A: { const r = Math.abs(d[i + 3]); pt(d[i + 1] - r, d[i + 2] - r); pt(d[i + 1] + r, d[i + 2] + r); break; }
      case E: { const r = Math.max(Math.abs(d[i + 3]), Math.abs(d[i + 4])); pt(d[i + 1] - r, d[i + 2] - r); pt(d[i + 1] + r, d[i + 2] + r); break; }
      case R: case RR: pt(d[i + 1], d[i + 2]); pt(d[i + 1] + d[i + 3], d[i + 2] + d[i + 4]); break;
      case T: pt(d[i + 1], d[i + 2]); pt(d[i + 3], d[i + 4]); break;
    }
    i += cmdLength(d, i);
  }
}

/** Appends a roundRect command (radii as the canvas API takes them; DOMPoint radii use x). */
export function pushRoundRect(d: number[], x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
  const list: number[] = [];
  if (radii === undefined) list.push(0);
  else if (typeof radii === 'number') list.push(radii);
  else if (Symbol.iterator in Object(radii)) for (const r of radii as Iterable<number | DOMPointInit>) list.push(typeof r === 'number' ? r : r.x ?? 0);
  else list.push((radii as DOMPointInit).x ?? 0);
  d.push(RR, x, y, w, h, list.length, ...list);
}

// ---------------------------------------------------------------- a Path2D that remembers its commands

/** Where a recordable Path2D keeps its commands (undefined: built from an SVG string or another path). */
export const PATH_DATA = Symbol('pathData');

export interface RecordedPath { [PATH_DATA]?: number[] }

let installed = false;

/**
 * Replaces the global Path2D with a subclass that also records its commands, so the WebGL
 * recording context can see inside paths that drawing code builds. Drawing on a real canvas is
 * unchanged. Call before any drawing code builds a path.
 */
export function installRecordablePath2D() {
  if (installed || typeof Path2D === 'undefined') return;
  installed = true;
  const Base = Path2D;
  class RecPath2D extends Base {
    [PATH_DATA]?: number[];
    constructor(arg?: Path2D | string) {
      super(arg as string);
      if (arg === undefined) this[PATH_DATA] = [];
      else if (typeof arg !== 'string' && (arg as RecordedPath)[PATH_DATA]) this[PATH_DATA] = [...(arg as RecordedPath)[PATH_DATA]!];
    }
    moveTo(x: number, y: number) { super.moveTo(x, y); this[PATH_DATA]?.push(M, x, y); }
    lineTo(x: number, y: number) { super.lineTo(x, y); this[PATH_DATA]?.push(L, x, y); }
    quadraticCurveTo(a: number, b: number, x: number, y: number) { super.quadraticCurveTo(a, b, x, y); this[PATH_DATA]?.push(Q, a, b, x, y); }
    bezierCurveTo(a: number, b: number, c: number, e: number, x: number, y: number) { super.bezierCurveTo(a, b, c, e, x, y); this[PATH_DATA]?.push(C, a, b, c, e, x, y); }
    arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) { super.arc(x, y, r, a0, a1, ccw); this[PATH_DATA]?.push(A, x, y, r, a0, a1, ccw ? 1 : 0); }
    ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw?: boolean) { super.ellipse(x, y, rx, ry, rot, a0, a1, ccw); this[PATH_DATA]?.push(E, x, y, rx, ry, rot, a0, a1, ccw ? 1 : 0); }
    rect(x: number, y: number, w: number, h: number) { super.rect(x, y, w, h); this[PATH_DATA]?.push(R, x, y, w, h); }
    closePath() { super.closePath(); this[PATH_DATA]?.push(Z); }
    roundRect(x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
      super.roundRect(x, y, w, h, radii as number);
      if (this[PATH_DATA]) pushRoundRect(this[PATH_DATA], x, y, w, h, radii);
    }
    arcTo(x1: number, y1: number, x2: number, y2: number, r: number) { super.arcTo(x1, y1, x2, y2, r); this[PATH_DATA]?.push(T, x1, y1, x2, y2, r); }
    addPath(p: Path2D, m?: DOMMatrix2DInit) { super.addPath(p, m); this[PATH_DATA] = undefined; }
  }
  (globalThis as unknown as { Path2D: typeof Path2D }).Path2D = RecPath2D;
}
