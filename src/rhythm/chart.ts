// The note chart for Crab Team!, generated from the song rather than placed by hand: the beat grid
// and the lip-sync vocal model (src/video/vocals.ts), both built from timeline.json.
//
// - Sung lines: a crab on the singer's syllables (the stresses on Normal; every syllable on Hard),
//   in lanes chosen by a seeded walk, so a repeated line repeats its pattern. Every other line
//   ends on a hold when there is room.
// - Crowd parts, in parentheses ("Very nice!", "It says so. Look."): shout cards across all lanes.
// - "THE CRAB! (CRAB TEAM!)": the singer calls on the downbeat, you answer CRAB! and TEAM! on
//   beats 2 and 3 (Hard also has the call itself as crabs).
// - Bada da da: the sing-along rhythm, rippling across the lanes.
// - The intro vamp (no vocals) is a warm-up on the beat; the final stab is one big shout.
//
// Imports carry .ts extensions so node can load it: `node tools/print-chart.ts [normal|hard]`.

import { beatAt, timeOfBeat, type Timeline } from '../timeline.ts';
import { buildVocals, type Syl } from '../video/vocals.ts';

export type Difficulty = 'normal' | 'hard';
export type Lane = 0 | 1 | 2;
export type NoteKind = 'tap' | 'hold' | 'shout';

export interface Note {
  id: number;
  kind: NoteKind;
  /** Lane for crabs and holds; shout cards span all three (lane 1 by convention). */
  lane: Lane;
  b: number;
  t: number;
  /** Hold end (equal to b / t for other notes). */
  be: number;
  te: number;
  /** Text on a shout card. */
  word: string;
  /** The final stab. */
  big: boolean;
}

export interface Chart {
  difficulty: Difficulty;
  notes: Note[];
  /** Seconds a note takes to travel from the stage to the hit line. */
  approach: number;
}

const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const rnd = (seed: number, i: number) => {
  let h = Math.imul(seed ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** A wandering lane pattern: mostly steps to a neighbour, sometimes repeats or leaps. */
class Walk {
  private i = 0;
  private dir: 1 | -1;
  private seed: number;
  lane: Lane;
  constructor(seed: number, start?: Lane) {
    this.seed = seed;
    this.lane = start ?? (Math.floor(rnd(seed, 999) * 3) as Lane);
    this.dir = rnd(seed, 998) < 0.5 ? 1 : -1;
  }
  /** The next lane, `gap` beats after the previous note. */
  next(gap: number): Lane {
    const r = rnd(this.seed, this.i++);
    if (gap >= 0.9 && r < 0.2) return this.lane;
    if (gap < 0.9 || r < 0.75) {
      let n = this.lane + this.dir;
      if (n < 0 || n > 2) { this.dir = -this.dir as 1 | -1; n = this.lane + this.dir; }
      this.lane = n as Lane;
    } else {
      this.lane = (this.lane === 1 ? (r < 0.875 ? 0 : 2) : 2 - this.lane) as Lane;
    }
    return this.lane;
  }
}

/** "(Very" -> "VERY", "nice!)" -> "NICE!". */
const cardWord = (w: string) => w.replace(/[()"“”;:,.]/g, '').replace(/^'|'$/g, '').toUpperCase();

export function buildChart(tl: Timeline, difficulty: Difficulty): Chart {
  const hard = difficulty === 'hard';
  const v = buildVocals(tl);
  const sections = tl.sections.map((s, i, a) => ({
    id: s.id,
    b0: i === 0 ? -99 : Math.round(beatAt(tl.grid, s.start)),
    b1: i === a.length - 1 ? 999 : Math.round(beatAt(tl.grid, a[i + 1].start)),
  }));
  const secAt = (b: number) => sections.find(s => b >= s.b0 && b < s.b1) ?? sections[sections.length - 1];

  type Raw = Omit<Note, 'id' | 't' | 'te'> & { tail?: boolean; line?: number };
  const raw: Raw[] = [];
  const tap = (b: number, lane: Lane, extra: Partial<Raw> = {}) => raw.push({ kind: 'tap', lane, b, be: b, word: '', big: false, ...extra });
  const shout = (b: number, word: string, big = false) => raw.push({ kind: 'shout', lane: 1, b, be: b, word, big });

  // Intro: a warm-up on the beat while the band vamps.
  const verse1 = sections.find(s => s.id === 'verse1')?.b0 ?? 16;
  const warm = new Walk(hashStr(`intro${difficulty}`), 1);
  for (let b = 4; b < verse1 - 1.5; b += hard ? 1 : 2) tap(b, b === 4 ? 1 : warm.next(hard ? 1 : 2));

  const lineNo = new Map<string, number>();
  for (const p of v.phrases) {
    const sec = secAt(p.b0 + 0.6);
    if (p.kind === 'shout') {
      const calls = v.hits.filter(h => h > p.b0 && h < p.b1);
      calls.forEach((D, j) => {
        if (hard) { tap(D - 0.5, j % 2 ? 2 : 0); tap(D, 1); }
        shout(D + 1, 'CRAB!');
        shout(D + 2, 'TEAM!');
      });
      continue;
    }
    if (p.kind === 'along') {
      // "ba-da DA": ba on the beat, da on the "and", DA on the next beat; one cell every two beats.
      const cells = v.syls.filter(s => s.word === 'ba' && s.b0 >= p.b0 && s.b0 < p.b1);
      cells.forEach((s, k) => {
        const flip = Math.floor(k / 2) % 2 === 1;
        if (hard) {
          const ls: Lane[] = flip ? [2, 1, 0] : [0, 1, 2];
          tap(s.b0, ls[0]); tap(s.b0 + 0.5, ls[1]); tap(s.b0 + 1, ls[2]);
        } else {
          tap(s.b0, k % 2 ? 2 : 0); tap(s.b0 + 1, 1);
        }
      });
      continue;
    }
    // A sung line, maybe with a crowd part at the end.
    const n = lineNo.get(sec.id) ?? 0;
    lineNo.set(sec.id, n + 1);
    const syls = v.syls.filter(s => s.b0 >= p.b0 - 0.01 && s.b0 < p.b1 - 0.01);
    const walk = new Walk(hashStr(p.text + difficulty));
    let prev = -99;
    let lastTap: Raw | null = null;
    let lastCard = { word: '', b: -99 };
    syls.forEach((s: Syl, i) => {
      if (s.who === 'crowd') {
        // One card per crowd word, on its first stress ("as-SESS-ed" is one ASSESSED!).
        if (s.stress && !(s.word === lastCard.word && s.b0 - lastCard.b < 2.5)) { shout(s.b0, cardWord(s.word)); lastCard = { word: s.word, b: s.b0 }; }
        return;
      }
      const first = i === 0;
      if (!hard && !s.stress && !(first && n === 0)) return;
      const lane = first ? walk.lane : walk.next(s.b0 - prev);
      prev = s.b0;
      tap(s.b0, lane, { line: n });
      lastTap = raw[raw.length - 1];
    });
    if (lastTap) (lastTap as Raw).tail = true;
  }

  // The final stab.
  const stab = Math.round(beatAt(tl.grid, tl.stab));
  shout(stab, 'THE CRAB!', true);

  // Tidy up: in time order, nothing crowding a shout card, no doubled crabs.
  raw.sort((a, b) => a.b - b.b);
  const kept: Raw[] = [];
  for (const r of raw) {
    const last = kept[kept.length - 1];
    if (last) {
      const gap = r.b - last.b;
      const shouty = r.kind === 'shout' || last.kind === 'shout';
      if (gap < 0.2 || (shouty && gap < 0.9)) {
        // Keep the shout (it is the call and response), else the earlier crab.
        if (r.kind === 'shout' && last.kind !== 'shout') kept[kept.length - 1] = r;
        continue;
      }
    }
    kept.push(r);
  }
  // Every other line (the end of each couplet) finishes on a hold when there is room.
  kept.forEach((r, i) => {
    if (!r.tail || (r.line ?? 0) % 2 === 0) return;
    const next = kept[i + 1];
    const gap = (next?.b ?? r.b + 8) - r.b;
    if (gap >= 2) { r.kind = 'hold'; r.be = r.b + Math.min(gap - 1, 3); }
  });

  const notes: Note[] = kept.map((r, id) => ({
    id, kind: r.kind, lane: r.lane, b: r.b, t: timeOfBeat(tl.grid, r.b), be: r.be, te: timeOfBeat(tl.grid, r.be), word: r.word, big: r.big,
  }));
  return { difficulty, notes, approach: hard ? 1.3 : 1.65 };
}
