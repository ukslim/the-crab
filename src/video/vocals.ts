// Crude lip-sync from the lyric lines in timeline.json, laid on the beat grid.
//
// Sung lines are iambic: 8 syllables over 8 beats, starting on the pickup
// half a beat before a stress, with the stresses two beats apart. Shout lines
// ("THE CRAB! (CRAB TEAM!) ...") are one call-and-response pair per bar:
// THE on the "and" before the downbeat, CRAB on the downbeat, the crowd's
// CRAB TEAM! on beats 2 and 3. Words in parentheses belong to the crowd.

import type { MouthShape } from '../singer';
import { beatAt, type Timeline } from '../timeline.ts';

export interface Syl {
  b0: number;
  b1: number;
  who: 'singer' | 'crowd';
  shape: MouthShape;
  stress: boolean;
  word: string;
}

export interface Phrase { b0: number; b1: number; kind: 'sung' | 'shout' | 'along'; text: string }

export interface Vocals {
  syls: Syl[];
  phrases: Phrase[];
  /** Downbeats of "THE CRAB!" calls. */
  hits: number[];
}

function vowelGroups(word: string): string[] {
  let w = word.toLowerCase().replace(/[^a-z']/g, '');
  w = w.replace(/'(re|s|ll|ve|d)$/, '').replace(/'/g, '');
  const g = w.match(/[aeiouy]+/g) ?? ['a'];
  if (g.length > 1 && g[g.length - 1] === 'e' && /(e|es)$/.test(w) && !/le$/.test(w)) g.pop();
  return g;
}

function shapeFor(group: string): MouthShape {
  if (/^(oo|ou|o|u)/.test(group)) return 'oo';
  if (/^(a|aw)/.test(group) && !/^ai/.test(group)) return 'ah';
  return 'ee';
}

export function buildVocals(tl: Timeline): Vocals {
  const syls: Syl[] = [];
  const phrases: Phrase[] = [];
  const hits: number[] = [];
  for (const sec of tl.sections) {
    for (const line of sec.lines) {
      const lb = beatAt(tl.grid, line.start);
      if (/^THE CRAB!/.test(line.text)) {
        const D0 = Math.round(lb + 0.5);
        // Two pairs per line, unless the next line starts early (the alignment is loose in places).
        const room = beatAt(tl.grid, line.end) - D0 + 0.6;
        const pairs = Math.max(1, Math.min((line.text.match(/THE CRAB!/g) ?? []).length, Math.floor(room / 4) + (room % 4 > 2.5 ? 1 : 0)));
        for (let j = 0; j < pairs; j++) {
          const D = D0 + 4 * j;
          syls.push({ b0: D - 0.5, b1: D - 0.12, who: 'singer', shape: 'ee', stress: false, word: 'THE' });
          syls.push({ b0: D, b1: D + 0.85, who: 'singer', shape: 'ah', stress: true, word: 'CRAB' });
          syls.push({ b0: D + 1, b1: D + 1.6, who: 'crowd', shape: 'ah', stress: true, word: 'CRAB' });
          syls.push({ b0: D + 2, b1: D + 2.9, who: 'crowd', shape: 'ee', stress: true, word: 'TEAM' });
          hits.push(D);
        }
        phrases.push({ b0: D0 - 0.5, b1: D0 + 4 * pairs - 0.5, kind: 'shout', text: line.text });
        continue;
      }
      if (/^Bada/.test(line.text)) {
        // Sing-along: "ba-da da" over and over, singer and crowd together.
        const e = beatAt(tl.grid, line.end);
        for (let b = Math.round(lb); b < e - 0.5; b += 2) {
          syls.push({ b0: b, b1: b + 0.35, who: 'singer', shape: 'ah', stress: false, word: 'ba' });
          syls.push({ b0: b + 0.5, b1: b + 0.85, who: 'singer', shape: 'ah', stress: true, word: 'da' });
          syls.push({ b0: b + 1, b1: b + 1.8, who: 'singer', shape: 'ah', stress: true, word: 'da' });
        }
        phrases.push({ b0: Math.round(lb), b1: e, kind: 'along', text: line.text });
        continue;
      }
      const Ls = Math.round(lb * 2) / 2;
      let i = 0;
      let crowd = false;
      for (const raw of line.text.split(/\s+/)) {
        if (raw.startsWith('(')) crowd = true;
        for (const g of vowelGroups(raw)) {
          const k = Math.floor(i / 2);
          const stress = i % 2 === 1;
          const b0 = stress ? Ls + 0.5 + 2 * k : Ls + 2 * k;
          syls.push({ b0, b1: b0 + (stress ? 1.05 : 0.4), who: crowd ? 'crowd' : 'singer', shape: shapeFor(g), stress, word: raw });
          i++;
        }
        if (raw.endsWith(')') || raw.endsWith(')!') || /\)[.!,;]*$/.test(raw)) crowd = false;
      }
      phrases.push({ b0: Ls, b1: Ls + 2 * Math.ceil(i / 2), kind: 'sung', text: line.text });
    }
  }
  return { syls, phrases, hits };
}

export interface VocalState {
  /** Singer mouth, or null when she is not singing. */
  mouth: MouthShape | null;
  /** True while the crowd (Crab Team) is shouting. */
  crowd: boolean;
  /** The current phrase, if any. */
  phrase: Phrase | null;
  /** Beats since the most recent "THE CRAB!" hit (Infinity if none). */
  sinceHit: number;
}

export function vocalAt(v: Vocals, gb: number): VocalState {
  let mouth: MouthShape | null = null;
  let crowd = false;
  for (const s of v.syls) {
    if (gb < s.b0 || gb >= s.b1) continue;
    if (s.who === 'crowd') { crowd = true; continue; }
    const f = (gb - s.b0) / (s.b1 - s.b0);
    // Open in two steps, close a little at the tail.
    mouth = f < 0.12 && s.shape !== 'small' ? 'small' : f > 0.85 ? 'small' : s.shape;
  }
  const phrase = v.phrases.find(p => gb >= p.b0 && gb < p.b1) ?? null;
  if (!mouth && phrase && phrase.kind === 'sung') mouth = 'closed';
  let sinceHit = Infinity;
  for (const h of v.hits) if (gb >= h) sinceHit = Math.min(sinceHit, gb - h);
  return { mouth, crowd, phrase, sinceHit };
}
