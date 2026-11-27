/** Small seeded random helpers. Everything random in the scenery goes through these so it is stable. */

function mix32(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Integer hash of up to four integers. */
export function hash(a: number, b = 0, c = 0, d = 0): number {
  let h = 0x9e3779b9;
  h = mix32(h ^ Math.imul((a | 0) + 0x632be5ab, 0x85ebca6b));
  h = mix32(h ^ Math.imul((b | 0) + 0x1b873593, 0xcc9e2d51));
  h = mix32(h ^ Math.imul((c | 0) + 0x2f6b3a17, 0x85ebca6b));
  h = mix32(h ^ Math.imul((d | 0) + 0x5bd1e995, 0xcc9e2d51));
  return h;
}

/** Stable random number in [0, 1) from up to four integers. */
export function rnd(a: number, b = 0, c = 0, d = 0): number {
  return hash(a, b, c, d) / 4294967296;
}

/** Seeded sequential generator. */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
