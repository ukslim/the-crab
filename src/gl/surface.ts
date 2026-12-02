// A canvas the paper world is drawn on, off screen first, then shown: with WebGL where it can
// (see recorder.ts), else Canvas 2D with an off-page copy. ?gl=0 forces Canvas 2D.

import { createGLPaper, type GLPaper } from './recorder';

export interface PaperSurface {
  /** True when drawing with WebGL. */
  readonly gl: GLPaper | null;
  /** A context to draw the next frame into (off screen until present). */
  begin(): CanvasRenderingContext2D;
  /** The frame drawn since begin() is complete. */
  end(): void;
  /** Puts the last completed frame on screen. */
  present(): void;
  /** For runSlices: the context to make finish drawing on WebKit (null under WebGL). */
  readonly flush: CanvasRenderingContext2D | null;
  /** For runSlices: work to do after each slice (with WebGL, drawing its new pieces into the atlas). */
  readonly afterSlice?: () => void;
  /** Sets the size in device pixels. */
  resize(w: number, h: number): void;
  /** With WebGL: record a frame only to fill the atlas ahead of time (never shown). */
  readonly warm?: { begin(): CanvasRenderingContext2D; end(): void };
}

const params = new URLSearchParams(location.search);

export function paperSurface(canvas: HTMLCanvasElement): PaperSurface {
  const gl = params.get('gl') === '0' ? null : createGLPaper(canvas);
  if (gl) {
    return {
      gl,
      begin: () => gl.begin(),
      end: () => gl.end(),
      present: () => gl.present(),
      flush: null,
      // (At most 4 ms of drawing new pieces after each slice; a frame's end() draws whatever is left.)
      afterSlice: () => gl.atlas.flushQueue(4),
      warm: gl.warm,
      resize(w, h) { canvas.width = w; canvas.height = h; },
    };
  }
  const ctx = canvas.getContext('2d')!;
  const back = document.createElement('canvas');
  const backX = back.getContext('2d')!;
  return {
    gl: null,
    begin: () => backX,
    end: () => {},
    present() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(back, 0, 0);
      ctx.restore();
    },
    flush: backX,
    resize(w, h) { back.width = canvas.width = w; back.height = canvas.height = h; },
  };
}
