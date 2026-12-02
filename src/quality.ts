// Drawing the paper world smoothly on whatever device: resolution, and spreading the drawing over
// display frames.
//
// The paper world is many thousands of filled paths plus full-screen layer copies with soft
// shadows, and its cost grows with the pixel count. On iPads and iPhones (every browser there is
// WebKit) canvas commands are only recorded when the script calls them and are rasterised later in
// a separate process, and the next frame waits until that is done. So:
//   - The governor judges by what reaches the screen: paper frames (and display frames) per second
//     of wall-clock time, not by timing the drawing code. When they stay low, the resolution steps
//     down. iPhones and iPads start at 1x (switching is jarring, and 1x looks fine there), and a
//     step down is remembered for a while, so it happens at most once per page on a device.
//   - Paper frames are drawn ahead, a slice at a time, into an off-page canvas (runSlices), and the
//     slice budget counts the real drawing cost on WebKit by making each slice finish (a one-pixel
//     readback). DrawAhead estimates how long a frame takes to draw, so a page can aim each one at
//     the moment it will be ready: a slow device shows fewer frames, but on time.
//
// URL switches, for testing on a device without a console:
//   ?perf=1        a small readout of paper fps, display fps, long (skipped) frames and resolution
//   ?dpr=1.25      pin the resolution (turns the governor off)
//   ?slowdown=40   add 40 ms of busy work per paper frame (to see the governor step down)
//   ?flush=0|1     force the WebKit drawing-cost measurement off or on (see DEFERRED_CANVAS)

const params = new URLSearchParams(location.search);

/** Touch-first devices, including iPads whose browsers claim to be a Mac. */
export const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;

/**
 * WebKit (Safari, and every browser on iPad and iPhone) records canvas calls and draws them later,
 * in another process, and holds the next frame until it is done. The script's own timing then sees
 * only the recording, several times cheaper than the drawing. Code that spreads drawing over
 * frames by a time budget can make the drawing finish by reading back a pixel, so the budget
 * counts the real cost. (Not elsewhere: Chrome may move a canvas off the GPU if it is read often.)
 */
export const DEFERRED_CANVAS = params.has('flush')
  ? params.get('flush') !== '0'
  : /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium|Edg\/|Android/.test(navigator.userAgent);

/** iPhones and iPads: touch-first and WebKit. */
export const IOS = TOUCH && DEFERRED_CANVAS;

/** Resolution steps, highest first. */
const STEPS = [2, 1.5, 1.25, 1];

/** Starting resolution cap: 1x on iPhones and iPads, 1.5x on other touch devices, else `desktop`. */
export function startCap(desktop: number): number {
  return IOS ? 1 : TOUCH ? Math.min(1.5, desktop) : desktop;
}

const pinned = params.has('dpr') ? Math.max(0.5, Math.min(3, +params.get('dpr')! || 1)) : 0;
const slowdown = +(params.get('slowdown') ?? 0) || 0;

/** Busy work standing in for a slow device (only with ?slowdown=ms). */
export function simulateSlowness() {
  if (!slowdown) return;
  const end = performance.now() + slowdown;
  while (performance.now() < end) { /* spin */ }
}

// ---------------------------------------------------------------- drawing in slices

/** Milliseconds of paper-world drawing allowed per display frame, where smooth motion matters. */
export const SLICE_BUDGET = DEFERRED_CANVAS ? 8 : 4;

export type Slices = Generator<CanvasRenderingContext2D | void>;

/**
 * Runs slices of a drawing generator until this display frame's budget is spent. Each yield ends a
 * slice; a slice may yield the context it drew into (else `flush` is assumed) so that on WebKit it
 * can be made to finish before it is timed. On WebKit a slice is only started if the last one would
 * still fit (at least one runs per frame). Returns the worst slice time (ms); sets `job.done` at the end.
 */
export function runSlices(job: { gen: Slices; done: boolean }, flush: CanvasRenderingContext2D | null, budget: number, afterSlice?: () => void): number {
  const t0 = performance.now();
  let last = 0, worst = 0, n = 0;
  while (!job.done) {
    if (n++ > 0 && performance.now() - t0 + (DEFERRED_CANVAS ? last : 0) > budget) break;
    const s0 = performance.now();
    const r = job.gen.next();
    if (r.done) job.done = true;
    // (With WebGL: draw the slice's new pieces into the atlas now, inside the budget.)
    afterSlice?.();
    const f = r.value || flush;
    if (DEFERRED_CANVAS && f) f.getImageData(0, 0, 1, 1);
    last = performance.now() - s0;
    worst = Math.max(worst, last);
  }
  return worst;
}

/** Runs a drawing generator to the end, at once. */
export function runAll(gen: Slices) {
  while (!gen.next().done) { /* all of it */ }
}

/** How long a paper frame takes from its first slice to its last (seconds, smoothed). */
export class DrawAhead {
  private est = 0;
  /**
   * `slack`: how late (seconds) a frame may land rather than skip one. A frame about one display
   * refresh late is invisible in a game, where skipping paper frames to be safe is not; a music
   * video would rather land on the beat.
   */
  constructor(private slack = 0.012) {}
  /** Record a finished frame: wall-clock seconds from its first slice to its last. */
  done(seconds: number) { this.est = this.est ? this.est + (seconds - this.est) * 0.3 : seconds; }
  /** Forget the estimate (after a resize, say). */
  reset() { this.est = 0; }
  /**
   * How far ahead (seconds) to aim the next frame: the time a frame takes, less the slack.
   */
  get lead() { return Math.max(0, this.est - this.slack); }
  /** The estimate itself (seconds). */
  get estimate() { return this.est; }
}

// ---------------------------------------------------------------- the governor

export interface GovernorOptions {
  /** Starting cap on device pixels per CSS pixel. */
  start: number;
  /** Lowest cap it may step down to. */
  floor?: number;
  /** Paper frames per second below which it steps down (the paper world aims for 12). */
  minPaperFps?: number;
  /** Display frames per second below which it steps down. */
  minDisplayFps?: number;
  /**
   * Long display frames per second (over 1.6 times the usual frame interval, so a skipped refresh)
   * above which it steps down. Off unless given: only worth it where motion must be smooth.
   */
  maxLongPerSec?: number;
  /** Remember a step down under this name (for two weeks), so later visits start there. */
  remember?: string;
  /** Called after the cap changes, to resize the canvases. */
  onChange: (cap: number) => void;
}

const REMEMBER_MS = 14 * 24 * 3600 * 1000;

/**
 * Watches delivered frame rates in two-second windows and lowers the resolution cap when a
 * window falls short. It only steps down (never back up) within a page load.
 */
export class Governor {
  cap: number;
  private floor: number;
  private minPaper: number;
  private minDisplay: number;
  private maxLong: number;
  private key: string;
  private gaps: number[] = [];
  private onChange: (cap: number) => void;
  private t0 = -1;
  private paper = 0;
  private display = 0;
  private lastDisplay = -1;
  /**
   * Windows to ignore: the first two (with WebGL the first seconds fill the atlas, and are slow
   * only once), and one after each change (the resize and first redraws are slow).
   */
  private settle = 2;
  readonly stats = { paperFps: 0, displayFps: 0, longPerSec: 0, steps: [] as string[] };
  private hud: HTMLElement | null = null;

  constructor(o: GovernorOptions) {
    this.floor = o.floor ?? 1;
    this.key = o.remember ? `crab-res-${o.remember}` : '';
    this.cap = pinned || Math.max(this.floor, Math.min(o.start, this.recalled() ?? Infinity));
    this.minPaper = o.minPaperFps ?? 9;
    this.minDisplay = o.minDisplayFps ?? 24;
    this.maxLong = o.maxLongPerSec ?? Infinity;
    this.onChange = o.onChange;
    if (params.has('perf')) {
      this.hud = document.createElement('div');
      this.hud.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99;font:12px/1.3 ui-monospace,monospace;color:#fff;background:#000a;padding:3px 6px;border-radius:4px;pointer-events:none;white-space:pre';
      document.body.append(this.hud);
      this.showHud();
    }
  }

  /** True when it can't step down any further. */
  get atFloor() { return this.cap <= this.floor + 1e-6; }

  /** Call once per display frame while the page is running normally (not paused or hidden). */
  tick(now: number) {
    if (this.t0 < 0 || (this.lastDisplay >= 0 && now - this.lastDisplay > 0.5)) {
      // First frame, or back from a pause or a hidden tab: start a fresh window.
      this.restart(now);
      return;
    }
    this.gaps.push(now - this.lastDisplay);
    this.lastDisplay = now;
    this.display++;
    const dt = now - this.t0;
    if (dt < 2) return;
    const usual = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1];
    this.stats.paperFps = this.paper / dt;
    this.stats.displayFps = this.display / dt;
    this.stats.longPerSec = this.gaps.filter(g => g > usual * 1.6).length / dt;
    this.showHud();
    const slow = this.stats.paperFps < this.minPaper || this.stats.displayFps < this.minDisplay || this.stats.longPerSec > this.maxLong;
    this.restart(now);
    if (this.settle > 0) { this.settle--; return; }
    if (slow && !pinned) {
      const next = STEPS.find(s => s < this.cap - 1e-6 && s >= this.floor);
      if (next !== undefined) {
        this.stats.steps.push(`${this.cap}→${next} at paper ${this.stats.paperFps.toFixed(1)}, display ${this.stats.displayFps.toFixed(0)}, long ${this.stats.longPerSec.toFixed(1)}/s`);
        this.cap = next;
        this.settle = 1;
        if (this.key) { try { localStorage.setItem(this.key, `${next}|${Date.now()}`); } catch { /* private mode */ } }
        this.onChange(next);
        this.showHud();
      }
    }
  }

  /** Call when a new paper frame is put on screen. */
  paperFrame() { this.paper++; }

  /** Forget the current window (call when the page pauses, a mode ends, or the time jumps). */
  pause() { this.t0 = -1; }

  private recalled(): number | null {
    if (!this.key) return null;
    try {
      const [cap, at] = (localStorage.getItem(this.key) ?? '').split('|').map(Number);
      return cap > 0 && Date.now() - at < REMEMBER_MS ? cap : null;
    } catch { return null; }
  }

  private restart(now: number) {
    this.t0 = now; this.lastDisplay = now; this.paper = 0; this.display = 0; this.gaps = [];
  }

  private showHud() {
    if (!this.hud) return;
    const s = this.stats;
    this.hud.textContent = `paper ${s.paperFps.toFixed(1)} fps · display ${s.displayFps.toFixed(0)} fps · long ${s.longPerSec.toFixed(1)}/s · res ${this.cap}×${pinned ? ' (pinned)' : ''}${IOS ? ' · iOS' : TOUCH ? ' · touch' : ''}`;
  }
}
