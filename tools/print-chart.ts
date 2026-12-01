// Prints the Crab Team! note charts (src/rhythm/chart.ts) for checking density and gaps.
//
//   node tools/print-chart.ts          summary of both difficulties
//   node tools/print-chart.ts normal   ...plus every note of that chart

import { readFileSync } from 'node:fs';
import { buildChart, type Difficulty, type NoteKind } from '../src/rhythm/chart.ts';
import type { Timeline } from '../src/timeline.ts';

const tl: Timeline = JSON.parse(readFileSync(new URL('../public/timeline.json', import.meta.url), 'utf8'));
for (const d of ['normal', 'hard'] as Difficulty[]) {
  const c = buildChart(tl, d);
  const by = (k: NoteKind) => c.notes.filter(n => n.kind === k).length;
  console.log(`${d}: ${c.notes.length} notes (${by('tap')} taps, ${by('hold')} holds, ${by('shout')} shouts), ${(c.notes.length / 180).toFixed(2)}/s`);
  let lastB = 0;
  const gaps: string[] = [];
  for (const n of c.notes) { if (n.b - lastB > 6) gaps.push(`${lastB}-${n.b}`); lastB = n.b; }
  console.log('  gaps > 6 beats:', gaps.join(', ') || 'none');
  if (process.argv[2] === d) {
    for (const n of c.notes) console.log(n.b.toFixed(1).padStart(6), n.kind.padEnd(5), n.kind === 'shout' ? n.word : '·'.repeat(n.lane + 1), n.kind === 'hold' ? `→${n.be}` : '');
  }
}
