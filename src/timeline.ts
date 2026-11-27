export interface Line { text: string; start: number; end: number }
export interface Section { id: string; name: string; start: number; end: number; bpm: number; lines: Line[] }
/** 4/4 beat grid: beat n is at beats[n] seconds (interpolated, extrapolated past the ends). Beat 0 is a downbeat. */
export interface Grid { beats: number[]; beatsPerBar: number }
export interface Timeline { audio: string; stab: number; sections: Section[]; grid: Grid }

/** Everything the renderer needs to know about "now", derived from audio time. */
export interface Moment {
  t: number;
  /** Global beat count on the grid (fractional; integers land on beats). */
  gb: number;
  beat: number;      // beats since the current section started (tempo drifts, so phase restarts per section)
  beatPulse: number; // 1 on the beat, decaying to 0
  section: Section | null;
  line: Line | null;
  lineProgress: number; // 0-1 through the current line
}

/** Fractional beat number at time t. */
export function beatAt(g: Grid, t: number): number {
  const B = g.beats, n = B.length;
  if (t <= B[0]) return (t - B[0]) / (B[1] - B[0]);
  if (t >= B[n - 1]) return n - 1 + (t - B[n - 1]) / (B[n - 1] - B[n - 2]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B[m] <= t) lo = m; else hi = m; }
  return lo + (t - B[lo]) / (B[lo + 1] - B[lo]);
}

/** Time of a (fractional) beat number. */
export function timeOfBeat(g: Grid, b: number): number {
  const B = g.beats, n = B.length;
  if (b <= 0) return B[0] + b * (B[1] - B[0]);
  if (b >= n - 1) return B[n - 1] + (b - n + 1) * (B[n - 1] - B[n - 2]);
  const i = Math.floor(b);
  return B[i] + (b - i) * (B[i + 1] - B[i]);
}

/** Seconds per beat around beat b. */
export function beatLength(g: Grid, b: number): number {
  return timeOfBeat(g, b + 0.5) - timeOfBeat(g, b - 0.5);
}

export function momentAt(tl: Timeline, t: number): Moment {
  const section = tl.sections.find(s => t >= s.start && t < s.end) ?? null;
  const gb = beatAt(tl.grid, t);
  const beat = section ? (t - section.start) * section.bpm / 60 : 0;
  const beatPulse = Math.exp(-(((gb % 1) + 1) % 1) * 5);
  const line = section?.lines.find(l => t >= l.start && t < l.end) ?? null;
  const lineProgress = line ? (t - line.start) / (line.end - line.start) : 0;
  return { t, gb, beat, beatPulse, section, line, lineProgress };
}
