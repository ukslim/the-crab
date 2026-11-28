// Generate closed captions (SubRip .srt, e.g. for the YouTube upload) from the lyric timeline.
//   node tools/make-captions.ts            -> captions/the-crab.en.srt
//
// Cue times come from the same vocal model the lip-sync uses (src/video/vocals.ts): phrase starts
// on the beat grid, so the captions match the singer's mouth, including the choruses, where the
// raw forced-alignment times are weakest. Lyric text comes from timeline.json, which repeats the
// lyrics file per section.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildVocals } from '../src/video/vocals.ts';
import { timeOfBeat, type Timeline } from '../src/timeline.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const tl: Timeline = JSON.parse(readFileSync(`${root}public/timeline.json`, 'utf8'));
const vocals = buildVocals(tl);
const t = (b: number) => timeOfBeat(tl.grid, b);

interface Cue { start: number; end: number; text: string }
const cues: Cue[] = [];

/** Lyric cues: one per sung line; shout lines split into their two "THE CRAB! (CRAB TEAM!)" calls. */
const lyric = vocals.phrases.filter(p => p.kind !== 'along');
const firstSung = t(lyric[0].b0);
cues.push({ start: 0, end: firstSung - 0.3, text: '[upbeat music]' });

for (let i = 0; i < lyric.length; i++) {
  const p = lyric[i];
  const start = t(p.b0);
  const next = i + 1 < lyric.length ? t(lyric[i + 1].b0) : Infinity;
  // Hold until the next line starts, but no longer than the phrase plus a beat of breathing room.
  const end = Math.min(next, t(p.b1 + 1)) - 0.04;
  const text = p.kind === 'shout'
    ? p.text.replace(/\)\s+(?=THE CRAB)/, ')\n') // two calls, one per caption line
    : p.text;
  cues.push({ start, end, text: `♪ ${text.replace(/\n/, ' ♪\n♪ ')} ♪` });
}

// The wordless sing-along, then the closing synth stab.
const along = vocals.phrases.find(p => p.kind === 'along');
if (along) cues.push({ start: t(along.b0), end: t(along.b1) - 0.04, text: '♪ [wordless singalong: "bada da da"] ♪' });
const finish = tl.sections.find(s => /finish/i.test(s.name));
if (finish) cues.push({ start: finish.start, end: finish.end, text: '[synth stab, music ends]' });

// Sanity: ordered, non-overlapping, positive length.
cues.sort((a, b) => a.start - b.start);
for (let i = 0; i < cues.length; i++) {
  const c = cues[i];
  if (i + 1 < cues.length) c.end = Math.min(c.end, cues[i + 1].start - 0.04);
  if (c.end <= c.start) throw new Error(`empty cue at ${c.start.toFixed(2)}: ${c.text}`);
}

const stamp = (s: number) => {
  const ms = Math.round(s * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const srt = cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');
mkdirSync(`${root}captions`, { recursive: true });
writeFileSync(`${root}captions/the-crab.en.srt`, srt);
console.log(`captions/the-crab.en.srt: ${cues.length} cues`);
