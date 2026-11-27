// The song as the video sees it: sections and phrases in beats, the keyframed
// state from shots.json, lyric-driven events, and generated choreography.

import { beatAt, type Timeline } from '../timeline.ts';
import type { DanceMove } from '../singer';
import type { FanMove } from '../crowd/fan';
import { buildVocals, type Phrase, type Vocals } from './vocals.ts';

export type SingerMove = DanceMove | 'look' | 'lookUp' | 'still';
export type KeyName = 'dayness' | 'energy' | 'crab' | 'sticks' | 'team' | 'giant';

export interface SectionB { id: string; kind: string; b0: number; b1: number }

export interface Events {
  /** Clawdia rises into view (start beat). */
  crabRise: number;
  drones: { in: number; out: number; scans: number[]; blank?: [number, number]; tick?: [number, number] }[];
  peacock?: { open: number; scream: number };
  phones?: [number, number];
  photos?: [number, number];
  banner?: [number, number];
  heart?: [number, number];
  pink?: [number, number];
  tall?: [number, number];
  red: [number, number][];
}

export interface Song {
  vocals: Vocals;
  sections: SectionB[];
  keys: Record<KeyName, [number, number][]>;
  singer: [number, SingerMove][];
  crowd: [number, FanMove][];
  ev: Events;
  endBeat: number;
}

export function keyAt(keys: [number, number][], gb: number): number {
  if (gb <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (gb <= keys[i][0]) {
      const [b0, v0] = keys[i - 1], [b1, v1] = keys[i];
      return b1 === b0 ? v1 : v0 + (v1 - v0) * (gb - b0) / (b1 - b0);
    }
  }
  return keys[keys.length - 1][1];
}

const kindOf = (id: string) => id.replace(/\d+$/, '');

export function buildSong(tl: Timeline, keys: Record<KeyName, [number, number][]>, endBeat: number): Song {
  const vocals = buildVocals(tl);
  const sections: SectionB[] = tl.sections.map((s, i, a) => ({
    id: s.id, kind: kindOf(s.id),
    b0: i === 0 ? -99 : Math.round(beatAt(tl.grid, s.start)),
    b1: i === a.length - 1 ? 999 : Math.round(beatAt(tl.grid, a[i + 1].start)),
  }));
  const secAt = (b: number) => sections.find(s => b >= s.b0 && b < s.b1) ?? sections[sections.length - 1];
  const find = (re: RegExp): Phrase | undefined => vocals.phrases.find(p => re.test(p.text));
  const P = vocals.phrases;

  // ---- lyric events
  const scanLine = find(/scan our/);
  const nothing = find(/nothing/);
  const assessed = find(/assessed/);
  const ev: Events = {
    crabRise: (find(/Maker Heights/)?.b0 ?? 13.5) - 1.5,
    drones: [],
    red: P.filter(p => /is red/.test(p.text)).map(p => [p.b0, p.b1 + 1] as [number, number]),
  };
  if (scanLine) {
    const d = scanLine.b0;
    ev.drones.push({ in: d - 8, out: (nothing?.b0 ?? d + 8) + 6.5, scans: [d + 4.5, d + 6.5], blank: nothing ? [nothing.b0 + 0.5, nothing.b0 + 4] : undefined });
  }
  if (assessed) {
    ev.drones.push({ in: assessed.b0 - 5, out: assessed.b0 + 8, scans: [assessed.b0 + 0.5], tick: [assessed.b0 + 2.5, assessed.b0 + 7] });
  }
  const pea = find(/peacock/);
  if (pea) ev.peacock = { open: pea.b0 + 0.5, scream: pea.b0 + 2.5 };
  const phones = find(/phones/);
  if (phones) ev.phones = [phones.b0, phones.b1 + 1];
  const pic = find(/picture flies/), smaller = find(/smaller/);
  if (pic) ev.photos = [pic.b0 + 0.5, (smaller?.b1 ?? pic.b1 + 8) + 1];
  const team = find(/Team began/), says = find(/It says so/);
  if (team) ev.banner = [team.b0 - 0.5, (says?.b1 ?? team.b1 + 8) + 1];
  const swear = find(/hundred voices/), you = find(/You too/);
  if (swear) ev.heart = [swear.b0, (you?.b0 ?? swear.b1) + 4];
  const pink = find(/pink/);
  if (pink) ev.pink = [pink.b0, pink.b1 + 2];
  const tall = find(/metres tall/);
  if (tall) ev.tall = [tall.b0 + 0.5, tall.b1 + 1];

  // ---- singer choreography
  const singer: [number, SingerMove][] = [[-99, 'bounce'], [8, 'clap']];
  const crowd: [number, FanMove][] = [[-99, 'sway'], [8, 'bounce']];
  let verseLine = 0;
  for (const p of P) {
    const sec = secAt(p.b0 + 0.6);
    const b = p.b0, t = p.text;
    if (sec.kind === 'badada') continue;
    if (p.kind === 'shout') {
      const hits = vocals.hits.filter(h => h > p.b0 && h < p.b1);
      const deadpan = sec.id === 'chorus4' && p === P.find(q => secAt(q.b0 + 0.6).id === 'chorus4');
      for (const h of hits) {
        if (deadpan) { singer.push([h - 0.5, 'still']); continue; }
        singer.push([h - 0.5, sec.kind === 'chorus' && sec.id === 'chorus4' ? 'pump' : 'jump'], [h + 1.5, 'wave']);
      }
      crowd.push([b, deadpan ? 'still' : 'jump']);
      continue;
    }
    if (sec.kind === 'verse') {
      let m: SingerMove = (['sway', 'point', 'bounce', 'sway'] as const)[verseLine++ % 4];
      let c: FanMove = 'sway';
      if (/drones|scan/.test(t)) { m = 'lookUp'; c = 'gaze'; }
      if (/nothing/.test(t)) { singer.push([b, 'shrug'], [b + 4, 'clap']); crowd.push([b, 'sway'], [b + 4, 'clap']); continue; }
      if (/peacock/.test(t)) { m = 'lookUp'; }
      if (/phones/.test(t)) { m = 'sway'; c = 'phone'; }
      if (/picture/.test(t)) { m = 'point'; c = 'gaze'; }
      if (/smaller/.test(t)) { singer.push([b, 'shrug'], [b + 4, 'clap']); crowd.push([b, 'gaze'], [b + 4, 'clap']); continue; }
      if (/Team began/.test(t)) m = 'point';
      if (/It says so/.test(t)) { m = 'point'; c = 'bounce'; }
      if (/hundred voices/.test(t)) { m = 'serenade'; c = 'heart'; }
      if (/You too/.test(t)) { singer.push([b, 'serenade'], [b + 4, 'point']); crowd.push([b, 'heart'], [b + 4, 'pump' as FanMove]); continue; }
      singer.push([b, m]);
      crowd.push([b, c]);
    } else if (sec.kind === 'bridge') {
      singer.push([b, 'serenade']);
      crowd.push([b, /pint/.test(t) ? 'still' : 'slow']);
    } else {
      // Chorus / outro tag lines.
      if (/looking/.test(t)) {
        singer.push([b, 'look'], [b + 6, 'jump']);
        crowd.push([b, 'look'], [b + 6, 'jump']);
      } else {
        singer.push([b, 'sway'], [b + 4, 'clap']);
        crowd.push([b, 'bounce'], [b + 4, 'clap']);
      }
    }
  }
  // Gaps after the last phrase of a section fall back to a groove.
  for (const s of sections) {
    if (s.kind === 'chorus' || s.kind === 'outro') {
      const last = P.filter(p => p.b0 >= s.b0 - 1 && p.b0 < s.b1 - 1).pop();
      if (last && last.b1 + 1 < s.b1 - 1) { singer.push([last.b1 + 1, 'wave']); crowd.push([last.b1 + 1, 'armsUp']); }
    }
    if (s.kind === 'bridge') { singer.push([s.b0 - 0.5, 'serenade']); crowd.push([s.b0 - 0.5, 'slow']); }
    if (s.kind === 'badada') {
      for (let b = s.b0; b < s.b1; b += 8) {
        singer.push([b, (['wave', 'sway', 'clap', 'wave'] as const)[((b - s.b0) / 8) % 4]]);
        crowd.push([b, 'singalong']);
      }
    }
    if (s.kind === 'finish') { singer.push([s.b0 - 0.5, 'jump']); crowd.push([s.b0 - 0.5, 'jump']); singer.push([s.b0 + 2, 'wave']); crowd.push([s.b0 + 2, 'armsUp']); }
  }
  singer.sort((a, b) => a[0] - b[0]);
  crowd.sort((a, b) => a[0] - b[0]);
  return { vocals, sections, keys, singer, crowd, ev, endBeat };
}

export const inRange = (r: [number, number] | undefined, b: number) => !!r && b >= r[0] && b < r[1];
