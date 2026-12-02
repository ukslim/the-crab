import { beatAt, timeOfBeat, type Timeline } from './timeline';
import { cameraAt, shotIndexAt, type ShotList } from './video/shots';
import { drawWorldSteps, type FrameInfo } from './video/world';
import { isGL } from './gl/recorder';
import { buildSong } from './video/song';
import { drawClawdia, CLAWDIA_REST } from './props/clawdia';

export interface Renderer {
  /** Changes whenever the stop-motion frame changes; redraw only then. */
  key(t: number): string;
  render(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void;
  /** render in slices (see drawWorldSteps), for drawing the next frame ahead a bit at a time. */
  renderSteps(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): Generator<void>;
  /** Debug text for the overlay. */
  info(t: number): string;
  /** Audio time at which the picture fades to the end card. */
  endTime: number;
  /** Total running time: the fade to the end card completes, then the card holds (past the end of the audio). */
  length: number;
}

/** Seconds for the fade to the end card, and how long the finished card then holds. */
const END_FADE = 1.5, END_HOLD = 1;

/**
 * Pure function of audio time -> pixels. Visuals are stepped at the shot list's fps, with the
 * step grid restarting on every beat and every cut, so hits and cuts land exactly on the beat.
 */
export function makeRenderer(tl: Timeline, sl: ShotList): Renderer {
  const song = buildSong(tl, sl.keys, sl.endBeat);
  const fps = sl.fps;
  const endTime = timeOfBeat(tl.grid, sl.endBeat);

  function step(t: number) {
    const tt = Math.min(t, endTime - 1e-3);
    const gbRaw = beatAt(tl.grid, tt);
    const i = shotIndexAt(sl, gbRaw);
    const anchorBeat = Math.max(Math.floor(gbRaw), sl.shots[i].at);
    const tA = timeOfBeat(tl.grid, anchorBeat);
    const ts = tA + Math.floor(Math.max(0, tt - tA) * fps) / fps;
    const end = t >= endTime ? Math.min(1, (t - endTime) / END_FADE) : 0;
    return { i, ts, gb: beatAt(tl.grid, ts), end: Math.round(end * 12) / 12 };
  }

  return {
    endTime,
    length: endTime + END_FADE + END_HOLD,
    key(t) {
      const s = step(t);
      return `${s.i}|${s.ts.toFixed(4)}|${s.end}`;
    },
    info(t) {
      const s = step(t);
      const sh = sl.shots[s.i];
      const sec = tl.sections.find(x => t >= x.start && t < x.end)?.name ?? '-';
      return `beat ${beatAt(tl.grid, t).toFixed(2)} · ${sec} · shot ${s.i} @${sh.at} ${sh.scene} · ${sh.note ?? ''}`;
    },
    render(ctx, w, h, t) {
      const gen = this.renderSteps(ctx, w, h, t);
      while (!gen.next().done) { /* all of it */ }
    },
    *renderSteps(ctx, w, h, t) {
      const s = step(t);
      const { scene, cam } = cameraAt(sl, song, s.i, s.gb);
      // With WebGL, draw pieces at the size this shot's tightest zoom (and beat punch) will show
      // them, so they stay the same pieces while the camera pushes in.
      if (isGL(ctx)) {
        const sh = sl.shots[s.i];
        const zMax = Math.max(1, sh.from.z, sh.to.z) * (1 + (sh.punch ?? 0));
        (ctx as unknown as { rasterBoost: number }).rasterBoost = Math.max(1, zMax / Math.max(1, cam.z));
      }
      const fi: FrameInfo = { gb: s.gb, ts: s.ts, frame: Math.round(s.ts * fps * 4), pulse: Math.exp(-(((s.gb % 1) + 1) % 1) * 5) };
      ctx.save();
      yield* drawWorldSteps(ctx, { cw: w, ch: h }, scene, cam, fi, song);
      ctx.restore();
      if (s.end > 0) drawEndCard(ctx, w, h, s.end);
    },
  };
}

/** The end: fade to Clawdia alone on white. */
function drawEndCard(ctx: CanvasRenderingContext2D, w: number, h: number, a: number) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = a;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) / 900;
  drawClawdia(ctx, w / 2, h * 0.52, s, { ...CLAWDIA_REST, poles: false, clawUp: 0.8, clawOpen: 0.6, lookY: 0.2 });
  ctx.restore();
}
