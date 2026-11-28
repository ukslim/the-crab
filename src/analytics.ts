// GoatCounter events for the video player. Page views come from the count.js tag in each page's <head>
// (it ignores localhost, so development doesn't count).
//
// Progress events fire once per page load as playback carries the playhead past 20/40/60/80/100% of the
// running time. Seeking past a mark doesn't count. The path says which player was in use, e.g.
// "/the-crab/video/live-progress-40" or ".../youtube-progress-100".

declare global {
  interface Window { goatcounter?: { count?: (o: { path: string; title?: string; event?: boolean }) => void } }
}

const MARKS = [20, 40, 60, 80, 100];
const fired = new Set<number>();
const last: Record<string, number> = {};

export function countEvent(path: string, title: string) {
  window.goatcounter?.count?.({ path, title, event: true });
}

/**
 * Report the playhead. `source` is 'live' or 'youtube'; `t` and `duration` in seconds.
 * Only steps of under 1.5 s count as playback, so seeking past a mark doesn't fire it.
 */
export function trackProgress(source: string, t: number, duration: number) {
  if (!(duration > 0)) return;
  const prev = last[source];
  last[source] = t;
  if (prev === undefined || t <= prev || t - prev > 1.5) return;
  for (const m of MARKS) {
    if (fired.has(m)) continue;
    // 100% is the very end; allow a little slack for players that stop just short of it.
    const at = m === 100 ? duration - 0.6 : (duration * m) / 100;
    if (prev < at && t >= at) {
      fired.add(m);
      const base = location.pathname.replace(/\.html$/, '');
      countEvent(`${base}/${source}-progress-${m}`, `The Crab video: ${m}% (${source})`);
    }
  }
}
