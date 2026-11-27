// Generates public/shots.json: the keyframed scene state and the shot list.
//
//   node tools/make-shots.ts
//
// Shots are placed from the vocal phrases (src/video/vocals.ts) so cuts land on
// the beat and follow the singing: subject shots on the first stress of a line,
// singer or crowd on the second half, call-and-response cuts on each "THE CRAB!"
// and "CRAB TEAM!". Hand-tune by editing the rules here (or shots.json directly,
// but it is overwritten when this script runs).

import { readFileSync, writeFileSync } from 'node:fs';
import { buildSong, keyAt, type KeyName } from '../src/video/song.ts';
import type { Timeline } from '../src/timeline.ts';

const tl: Timeline = JSON.parse(readFileSync(new URL('../public/timeline.json', import.meta.url), 'utf8'));

// ---- keyframed state, in beats (section starts: verse1 16, chorus1 48, verse2 80, chorus2 112,
// verse3 144, chorus3 176, bridge 207, chorus4 239, chorus5 266, outro 328, bada 360, finish 396)
const keys: Record<KeyName, [number, number][]> = {
  dayness: [[-4, 1], [80, 1], [112, 0.8], [144, 0.62], [176, 0.45], [207, 0.2], [239, 0.06], [266, 0], [999, 0]],
  energy: [[-4, 0.15], [47, 0.25], [48, 0.6], [79, 0.6], [80, 0.3], [111, 0.3], [112, 0.7], [143, 0.7], [144, 0.35], [175, 0.4],
    [176, 0.85], [206, 0.85], [207, 0.3], [238, 0.3], [239, 0.15], [250, 0.35], [265, 0.7], [266, 0.85], [999, 0.85]],
  crab: [[0, 0.6], [80, 0.6], [112, 0.72], [144, 0.85], [176, 1], [999, 1]],
  sticks: [[0, 0], [111, 0], [112, 0.05], [175, 0.05], [176, 0.12], [206, 0.12], [207, 0.05], [255, 0.05], [264, 0.25], [266, 0.55], [999, 0.62]],
  team: [[0, 0], [111, 0], [112, 0.25], [175, 0.3], [176, 1], [999, 1]],
  giant: [[0, 0], [255, 0], [264, 1], [999, 1]],
};
const END_BEAT = 399;

const song = buildSong(tl, keys, END_BEAT);
const secAt = (b: number) => song.sections.find(s => b >= s.b0 && b < s.b1)!;

// ---- shot vocabulary
type P = { a?: string; x?: number; y?: number; dx?: number; dy?: number; z: number };
interface Shot { at: number; scene: 'stage' | 'crowd'; from: P; to: P; punch?: number; note?: string }
const shots: Shot[] = [];
const S = (at: number, scene: Shot['scene'], from: P, to: P, note: string, punch?: number) => {
  // Cuts land on whole beats (some lines start off the pickup grid).
  if (at >= 78) at = Math.round(at);
  shots.push({ at, scene, from, to, note, ...(punch ? { punch } : {}) });
};

const V = {
  stageWide: (b: number, n: string, p?: number) => S(b, 'stage', { x: 960, y: 560, z: 1 }, { x: 960, y: 575, z: 1.12 }, n, p),
  stageWideOut: (b: number, n: string) => S(b, 'stage', { x: 960, y: 570, z: 1.7 }, { x: 960, y: 545, z: 1.02 }, n),
  stageMed: (b: number, n: string, p?: number) => S(b, 'stage', { a: 'stage', z: 1.5 }, { a: 'stage', z: 1.66 }, n, p),
  singerMed: (b: number, n: string, p?: number) => S(b, 'stage', { a: 'singer', z: 2.4 }, { a: 'singer', dy: -15, z: 2.8 }, n, p),
  singerCU: (b: number, n: string, p?: number) => S(b, 'stage', { a: 'singerFace', dy: 28, z: 4.0 }, { a: 'singerFace', dy: 28, z: 4.4 }, n, p),
  crowdWide: (b: number, n: string, p?: number) => S(b, 'crowd', { x: 960, y: 780, z: 1.25 }, { x: 960, y: 780, z: 1.36 }, n, p),
  crowdPanL: (b: number, n: string) => S(b, 'crowd', { x: 560, y: 820, z: 1.7 }, { x: 860, y: 815, z: 1.78 }, n),
  crowdPanR: (b: number, n: string) => S(b, 'crowd', { x: 1420, y: 820, z: 1.7 }, { x: 1120, y: 815, z: 1.78 }, n),
  teamCU: (b: number, n: string) => S(b, 'crowd', { a: 'superfans', z: 3.0 }, { a: 'superfans', z: 3.3 }, n),
  teamBack: (b: number, n: string) => S(b, 'stage', { a: 'superfansBack', z: 2.6 }, { a: 'superfansBack', z: 2.8 }, n),
  clawCU: (b: number, n: string, p?: number) => S(b, 'crowd', { a: 'clawdia', dy: -30, z: 2.7 }, { a: 'clawdia', dy: -30, z: 3.0 }, n, p),
  clawWide: (b: number, n: string) => S(b, 'crowd', { a: 'clawdia', dy: 80, z: 1.6 }, { a: 'clawdia', dy: 80, z: 1.4 }, n),
  clawStage: (b: number, n: string) => S(b, 'stage', { a: 'clawdiaStage', dy: -60, z: 2.4 }, { a: 'clawdiaStage', dy: -60, z: 2.6 }, n),
  giant: (b: number, n: string, p?: number) => S(b, 'stage', { a: 'giant', z: 1.45 }, { a: 'giant', z: 1.6 }, n, p),
  giantCU: (b: number, n: string, p?: number) => S(b, 'stage', { a: 'giant', dy: -120, z: 2.6 }, { a: 'giant', dy: -120, z: 2.9 }, n, p),
  sticks: (b: number, n: string) => S(b, 'crowd', { x: 520, y: 700, z: 2.0 }, { x: 720, y: 690, z: 2.2 }, n),
  sticksR: (b: number, n: string) => S(b, 'crowd', { x: 1500, y: 690, z: 2.1 }, { x: 1300, y: 700, z: 2.0 }, n),
};

// ---- intro and the first verse / chorus, hand-placed
V.stageWide(-4, 'intro: establishing, slow push');
S(4, 'crowd', { x: 520, y: 830, z: 1.7 }, { x: 820, y: 820, z: 1.8 }, 'intro: pan across the faces');
S(8, 'stage', { a: 'singer', z: 2.2 }, { a: 'singer', dy: -10, z: 2.5 }, 'intro: the singer');
S(12, 'crowd', { x: 1210, y: 600, z: 2.3 }, { x: 1210, y: 560, z: 2.6 }, 'one small crab rises into frame');
V.singerMed(16, 'On Maker Heights');
S(18, 'crowd', { a: 'card', dx: 40, z: 3.6 }, { a: 'card', dx: 50, z: 4.0 }, 'a colour card');
S(22, 'crowd', { x: 1250, y: 330, z: 1.45 }, { x: 1230, y: 350, z: 1.65 }, 'the drones come humming');
S(26, 'crowd', { a: 'drone0', z: 4.2 }, { a: 'drone0', z: 4.6 }, 'working hard');
V.singerCU(28, 'gap: the singer, watching');
S(30, 'crowd', { x: 1210, y: 380, z: 1.9 }, { x: 1210, y: 390, z: 2.1 }, 'they scan our Clawdia');
S(34, 'crowd', { a: 'clawdia', dy: -30, z: 3.3 }, { a: 'clawdia', dy: -30, z: 3.6 }, 'once');
S(36, 'stage', { a: 'clawdiaStage', dy: -70, z: 2.5 }, { a: 'clawdiaStage', dy: -70, z: 2.7 }, 'then twice, from behind');
S(38, 'crowd', { a: 'drone1', z: 4.8 }, { a: 'drone1', z: 5.0 }, "they say she's nothing");
S(40, 'stage', { a: 'singer', dy: -30, z: 3.0 }, { a: 'singer', dy: -30, z: 3.2 }, 'nothing (shrug)');
V.teamCU(42, '(Very nice!)');
S(44, 'stage', { x: 960, y: 620, z: 1.0 }, { x: 960, y: 560, z: 1.6 }, 'build into the chorus');
S(48, 'crowd', { x: 960, y: 780, z: 1.25 }, { x: 960, y: 780, z: 1.3 }, 'chorus 1: THE CRAB!', 0.06);
V.teamCU(49, '(CRAB TEAM!) two voices');
V.stageMed(51, 'THE CRAB!', 0.05);
V.teamBack(52.5, '(CRAB TEAM!) from behind');
V.singerCU(55, 'THE CRAB!', 0.05);
S(57, 'crowd', { a: 'superfans', z: 2.6 }, { a: 'superfans', z: 2.4 }, '(CRAB TEAM!)');
S(59, 'crowd', { a: 'clawdia', dy: -60, z: 2.5 }, { a: 'clawdia', dy: -60, z: 2.6 }, 'THE CRAB! claws snap', 0.06);
S(62, 'crowd', { a: 'clawdia', dx: -20, dy: 10, z: 3.6 }, { a: 'clawdia', dx: -40, dy: 10, z: 4.6 }, 'the crab is made of paper, paste');
V.singerMed(66, 'paper, paste (clap)');
S(70, 'crowd', { x: 960, y: 800, z: 1.35 }, { x: 1000, y: 790, z: 1.5 }, "we're all out looking");
V.singerCU(72, 'looking');
V.stageWideOut(74, 'for the');
S(76, 'crowd', { a: 'clawdia', dy: 60, z: 2.3 }, { x: 960, y: 600, z: 1.0 }, 'CRAB! pull out', 0.05);

// ---- the rest of the song, from the phrases
let rot = 0;
const pick = <T,>(xs: T[]) => xs[rot++ % xs.length];
const giantUp = (b: number) => keyAt(keys.giant, b) > 0.6;

for (const p of song.vocals.phrases) {
  if (p.b0 < 78) continue;
  const sec = secAt(p.b0 + 0.6);
  const b = p.b0, t = p.text, s1 = b + 0.5, s2 = b + 4.5;
  if (sec.kind === 'badada') continue;
  if (p.kind === 'shout') {
    const hits = song.vocals.hits.filter(h => h > p.b0 && h < p.b1);
    const deadpan = sec.id === 'chorus4' && hits[0] < sec.b0 + 6;
    if (deadpan) {
      V.singerCU(hits[0], 'deadpan: THE CRAB.');
      V.crowdWide(hits[0] + 4, 'deadpan: the crowd, still');
      continue;
    }
    const team = keyAt(keys.team, b);
    hits.forEach((h, k) => {
      const call = giantUp(h)
        ? pick([V.giant, V.singerCU, V.stageWide, V.giantCU, V.singerMed, V.stageMed])
        : pick([V.stageMed, V.singerCU, V.clawCU, V.stageWide, V.singerMed]);
      call(h, 'THE CRAB!', 0.05);
      const resp = team < 0.1 ? [V.teamCU, V.teamBack] : team < 0.5 ? [V.teamCU, V.crowdPanL, V.teamBack, V.crowdPanR]
        : keyAt(keys.sticks, h) > 0.3 ? [V.crowdWide, V.sticks, V.crowdPanL, V.sticksR, V.teamBack] : [V.crowdWide, V.crowdPanL, V.teamBack, V.crowdPanR];
      resp[(k + rot) % resp.length](h + 1, '(CRAB TEAM!)');
    });
    continue;
  }
  if (sec.kind === 'verse') {
    if (/peacock/.test(t)) { S(s1, 'crowd', { a: 'peacock', z: 3.4 }, { a: 'peacock', z: 3.9 }, 'a peacock screams'); V.crowdWide(s2, 'into the night'); }
    else if (/phones/.test(t)) { S(s1, 'crowd', { x: 960, y: 760, z: 1.3 }, { x: 960, y: 760, z: 1.45 }, 'nobody turns; phones'); V.singerCU(s2, 'the phones hold tight'); }
    else if (/picture flies/.test(t)) { S(s1, 'crowd', { a: 'photos', z: 1.25 }, { a: 'photos', dy: -40, z: 1.15 }, 'every picture flies'); V.singerMed(s2, 'flies'); }
    else if (/smaller/.test(t)) { S(s1, 'crowd', { x: 960, y: 200, z: 2.4 }, { x: 960, y: 160, z: 3.0 }, 'it comes out smaller'); V.teamCU(s2, '(Nice surprise!)'); }
    else if (/Team began/.test(t)) { S(s1, 'crowd', { a: 'banner', z: 2.2 }, { a: 'banner', z: 2.5 }, "the Team began in 'twenty-three"); V.singerMed(s2, 'twenty-three'); }
    else if (/It says so/.test(t)) { S(s1, 'crowd', { a: 'banner', dy: 30, z: 3.0 }, { a: 'banner', dy: 30, z: 3.3 }, '(It says so. Look.)'); V.teamCU(s2, '(It says so. See?)'); }
    else if (/hundred voices/.test(t)) { V.crowdWide(s1, 'a hundred voices swear'); V.singerMed(s2, "it's true"); }
    else if (/You too/.test(t)) { V.singerCU(s1, "and now I swear it's true"); V.crowdWide(s2, '(You too!)', 0.05); }
    else { V.singerMed(s1, t); pick([V.crowdPanL, V.crowdPanR])(s2, t); }
  } else if (sec.kind === 'bridge') {
    if (/steward said/.test(t)) { S(s1, 'crowd', { a: 'steward', z: 3.0 }, { a: 'steward', z: 3.4 }, 'a steward said'); V.singerMed(s2 + 2, 'mind'); }
    else if (/weapons/.test(t)) { V.clawCU(s1, 'no weapons, please'); V.stageMed(s2 + 2, 'of any kind'); }
    else if (/knows she's red/.test(t)) { V.singerCU(s1, "at least she knows she's red"); V.clawStage(s2 + 2, 'red'); }
    else if (/pint/.test(t)) { S(s1, 'crowd', { a: 'friends', z: 3.0 }, { a: 'friends', z: 3.5 }, 'two friends, a pint, and nothing said'); }
    else { V.singerMed(s1, t); }
  } else {
    // Chorus and outro tag lines.
    if (/looking/.test(t)) {
      if (sec.id === 'chorus4') {
        S(s1, 'stage', { x: 960, y: 520, z: 1.25 }, { x: 960, y: 540, z: 1.0 }, "we're all out looking: something rises");
        V.giant(b + 6.5, 'CRAB!', 0.06);
      } else {
        V.crowdWide(s1, "we're all out looking");
        V.singerCU(b + 2.5, 'looking');
        V.stageWideOut(s2, 'for the');
        (giantUp(b) ? V.giantCU : V.clawCU)(b + 6.5, 'CRAB!', 0.06);
      }
    } else if (/pink/.test(t)) { V.clawCU(s1, 'the crab is pink'); V.singerMed(s2, 'or so they say'); }
    else if (/metres/.test(t)) { V.clawWide(s1, 'fourteen metres tall'); V.singerCU(s2, 'tall!'); }
    else if (/assessed/.test(t)) { S(s1, 'crowd', { x: 1250, y: 330, z: 1.5 }, { x: 1230, y: 340, z: 1.6 }, 'the crab has been assessed'); S(b + 2.5, 'crowd', { a: 'drone0', z: 4.2 }, { a: 'drone0', z: 4.5 }, '(Assessed!)'); }
    else if (/is red/.test(t)) { V.giant(s1, 'the crab is red!', 0.05); V.singerCU(b + 2.5, 'red!'); V.giantCU(s2, 'the crab is red!', 0.05); }
    else if (/just a crab/.test(t)) { V.giantCU(s1, 'the crab is just a crab'); V.clawCU(s2, 'a crab!'); }
    else { V.singerMed(s1, t); V.crowdWide(s2, t); }
  }
}

// ---- bridge opening, the sing-along, the finish
for (const s of song.sections) {
  if (s.kind === 'bridge') V.stageWide(s.b0 - 1, 'bridge: night falls');
  if (s.kind === 'badada') {
    const seq = [V.crowdWide, V.giant, V.singerMed, V.sticks, V.stageWide, V.teamBack, V.sticksR, V.giantCU, V.crowdPanL, V.singerCU];
    let k = 0;
    for (let b = s.b0; b < s.b1 - 1; b += 4) seq[k++ % seq.length](b, 'bada da da');
  }
  if (s.kind === 'finish') {
    V.crowdWide(s.b0, 'final shout', 0.08);
    S(s.b0 + 1, 'stage', { x: 960, y: 520, z: 1.3 }, { x: 960, y: 540, z: 1.0 }, 'pull out to the end');
  }
}

// ---- tidy: sort, drop shots that are too short, fill long gaps
shots.sort((a, b) => a.at - b.at);
const out: Shot[] = [];
for (const s of shots) {
  const prev = out[out.length - 1];
  if (prev && s.at - prev.at < 0.99) { out[out.length - 1] = s; continue; }
  out.push(s);
}
const fillers = [V.stageWide, V.crowdPanL, V.singerMed, V.crowdPanR, V.stageMed];
const filled: Shot[] = [];
for (let i = 0; i < out.length; i++) {
  filled.push(out[i]);
  const end = i + 1 < out.length ? out[i + 1].at : END_BEAT;
  for (let b = out[i].at + 8; b <= end - 4; b += 8) {
    const n = shots.length;
    fillers[Math.floor(b / 8) % fillers.length](Math.round(b), 'instrumental');
    filled.push(shots[n]);
  }
}
filled.sort((a, b) => a.at - b.at);

const json = {
  _note: 'GENERATED by tools/make-shots.ts (edit the script, then run: node tools/make-shots.ts). Beats are on the timeline.json grid. keys: scene state keyframes [beat, value]. shots: camera from/to (anchor a + dx/dy, or x/y in the 1920x1080 world) and zoom z; each runs until the next.',
  fps: 12,
  endBeat: END_BEAT,
  keys,
  shots: filled,
};
writeFileSync(new URL('../public/shots.json', import.meta.url), JSON.stringify(json, null, 1));
console.log(`${filled.length} shots, mean length ${(END_BEAT / filled.length).toFixed(2)} beats`);
