// The texture atlas: pieces of paper drawn once with Canvas 2D, then drawn every frame by the GPU.
//
// Pages are the layers of one mipmapped 2048 x 2048 WebGL2 texture array (so pieces on different
// pages draw in one batch), filled with shelves left to right. A new piece is given a region at
// once (so it can be placed this frame) and queued; at the end of each slice the queued pieces are
// drawn with Canvas 2D into a CPU staging canvas, a shelf's run at a time, and each run is uploaded
// into its layer with one call. A frame that needs more room than there is gets new pages (the
// array grows); between frames, the pages used longest ago are dropped (their pieces forgotten, to
// be drawn again if they come back) until there are no more than MAX_PAGES.

export const PAGE = 2048;
/**
 * Pages kept between frames (about 21 MB of GPU memory each, with mip levels): fewer on phones and
 * tablets, whose drawing is at 1x (a frame there needs two or three), more on desktops at 2x.
 */
const MAX_PAGES = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 ? 6 : 16;
/** Mip levels kept (down to a quarter size: pieces are never shown smaller than half). */
const LEVELS = 3;

interface Shelf { y: number; h: number; x: number }

export interface AtlasPage {
  /** Layer of the texture array. */
  readonly layer: number;
  shelves: Shelf[];
  bottom: number;
  /** Frame in which a piece on this page was last used. */
  used: number;
  /** Keys of the pieces on this page (forgotten when it is dropped). */
  keys: string[];
}

export interface Region { page: AtlasPage; x: number; y: number; w: number; h: number }

interface Job { r: Region; shelf: Shelf; draw: (ctx: CanvasRenderingContext2D) => void }

export class Atlas {
  pages: AtlasPage[] = [];
  frame = 0;
  /** The texture array (replaced when it grows: read it fresh each frame). */
  tex: WebGLTexture;
  private capacity = 2;
  private freeLayers: number[] = [];
  private nextLayer = 0;
  /** Called with the keys of a dropped page, so lookups forget them. */
  onRecycle: (keys: string[]) => void = () => {};
  /** How much of a page's area recent frames have drawn from (set by the owner of the pieces). */
  liveArea: (page: AtlasPage) => number = p => p.used;
  readonly stats = { recycled: 0, uploads: 0, uploadPx: 0, grown: 0, mips: 0, mipBlits: 0 };
  private queue: Job[] = [];
  private staging: CanvasRenderingContext2D;
  /** The whole array needs its mip levels rebuilt (after it grows). */
  private mipsDirty = false;
  /** Regions uploaded since the last finishMips (layer, x, y, w, h: on the 4 px grid). */
  private dirty: number[] = [];
  private readFb: WebGLFramebuffer;
  private drawFb: WebGLFramebuffer;

  constructor(private gl: WebGL2RenderingContext) {
    const c = document.createElement('canvas');
    c.width = PAGE; c.height = 256;
    this.staging = c.getContext('2d', { willReadFrequently: true })!;
    this.tex = this.makeArray(this.capacity);
    this.readFb = gl.createFramebuffer()!;
    this.drawFb = gl.createFramebuffer()!;
  }

  private makeArray(layers: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LEVELS, gl.RGBA8, PAGE, PAGE, layers);
    // Mipmapped, so a piece held at up to twice the size it is shown still looks right.
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, LEVELS - 1);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** Doubles the array, copying the layers in use. */
  private grow() {
    const gl = this.gl;
    const old = this.tex, n = this.capacity;
    this.capacity *= 2;
    this.tex = this.makeArray(this.capacity);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    for (let l = 0; l < n; l++) {
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, old, 0, l);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, 0, 0, PAGE, PAGE);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(old);
    this.mipsDirty = true;
    this.stats.grown++;
  }

  /**
   * Starts a frame: drops the pages used longest ago while there are more than MAX_PAGES (not for
   * a warm-up frame, which must not drop pages a finished frame waiting to be shown still needs).
   */
  beginFrame(evict = true) {
    this.frame++;
    while (evict && this.pages.length > MAX_PAGES) {
      // The page whose pieces recent frames have needed least (every page holds something still
      // in use once the atlas is full, so the least recently touched page is a poor choice).
      let oldest = 0, least = Infinity;
      for (let k = 0; k < this.pages.length; k++) { const a = this.liveArea(this.pages[k]); if (a < least) { least = a; oldest = k; } }
      const p = this.pages[oldest];
      this.onRecycle(p.keys);
      this.pages.splice(oldest, 1);
      this.freeLayers.push(p.layer);
      this.queue = this.queue.filter(j => j.r.page !== p);
      this.stats.recycled++;
    }
  }

  /** Marks a page as used this frame. */
  touch(page: AtlasPage) { page.used = this.frame; }

  /**
   * A region of w x h pixels for a new piece, drawn by `draw` (in region pixels, origin at the
   * region's corner) at the next upload.
   */
  add(w: number, h: number, key: string, draw: (ctx: CanvasRenderingContext2D) => void): Region {
    w = Math.min(PAGE - 4, Math.ceil(w)); h = Math.min(PAGE - 4, Math.ceil(h));
    let r: (Region & { shelf: Shelf }) | null = null;
    // Newest pages first: they are the ones with room.
    for (let i = this.pages.length - 1; i >= 0 && !r; i--) r = this.tryAlloc(this.pages[i], w, h);
    if (!r) r = this.tryAlloc(this.addPage(), w, h)!;
    r.page.keys.push(key);
    r.page.used = this.frame;
    this.queue.push({ r, shelf: r.shelf, draw });
    return r;
  }

  private tryAlloc(p: AtlasPage, w: number, h: number): (Region & { shelf: Shelf }) | null {
    // A 2 px gutter each side, so mip levels don't bleed between neighbours; slots on a 4 px grid,
    // so each run's quarter-size copy lines up with the level-2 mip.
    const gw = (w + 4 + 3) & ~3, gh = (h + 4 + 3) & ~3;
    let best: Shelf | null = null;
    for (const s of p.shelves) if (s.h >= gh && s.h <= gh * 1.6 + 8 && PAGE - s.x >= gw && (!best || s.h < best.h)) best = s;
    if (!best) {
      if (PAGE - p.bottom < gh) return null;
      best = { y: p.bottom, h: gh, x: 0 };
      p.shelves.push(best);
      p.bottom += gh;
    }
    const r = { page: p, x: best.x + 2, y: best.y + 2, w, h, shelf: best };
    // (best.x and best.y stay on the 4 px grid: shelf heights and slot widths are multiples of 4.)
    best.x += gw;
    return r;
  }

  private addPage(): AtlasPage {
    let layer = this.freeLayers.pop();
    if (layer === undefined) {
      if (this.nextLayer >= this.capacity) this.grow();
      layer = this.nextLayer++;
    }
    // (A reused layer keeps old pixels; every region is cleared when drawn.)
    const p: AtlasPage = { layer, shelves: [], bottom: 0, used: this.frame, keys: [] };
    this.pages.push(p);
    return p;
  }

  /** Draws the queued pieces, sends them to the GPU, and brings the mip levels up to date. */
  upload() { this.flushQueue(); this.finishMips(); }

  /**
   * Brings the mip levels of what was uploaded up to date (once per frame). Only the uploaded runs
   * are redone, each level blitted from the one above at half size, which with linear filtering is
   * the same 2 x 2 average generateMipmap makes: generateMipmap redoes every layer, which was a
   * dozen times a second over all the pages, a heavy load for a tablet's GPU.
   */
  finishMips() {
    const gl = this.gl;
    if (this.mipsDirty) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      this.mipsDirty = false;
      this.dirty.length = 0;
      this.stats.mips++;
      return;
    }
    const d = this.dirty;
    if (!d.length) return;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    if (scissor) gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.readFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.drawFb);
    for (let i = 0; i < d.length; i += 5) {
      const layer = d[i], x = d[i + 1], y = d[i + 2], w = d[i + 3], h = d[i + 4];
      for (let l = 1; l < LEVELS; l++) {
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, l - 1, layer);
        gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, l, layer);
        const sx = x >> (l - 1), sy = y >> (l - 1), sw = w >> (l - 1), sh = h >> (l - 1);
        gl.blitFramebuffer(sx, sy, sx + sw, sy + sh, sx >> 1, sy >> 1, (sx + sw) >> 1, (sy + sh) >> 1, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      }
      this.stats.mipBlits++;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    d.length = 0;
  }

  /**
   * Draws the queued pieces and sends them to the GPU, a shelf's run at a time (no mip levels yet),
   * stopping after `maxMs` (the rest stay queued for the next call).
   */
  flushQueue(maxMs = Infinity) {
    const gl = this.gl;
    if (this.queue.length) {
      const st = this.staging;
      // Runs: queued pieces on the same shelf (they sit side by side, left to right).
      const runs = new Map<Shelf, Job[]>();
      for (const j of this.queue) {
        let run = runs.get(j.shelf);
        if (!run) { run = []; runs.set(j.shelf, run); }
        run.push(j);
      }
      this.queue = [];
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      const t0 = performance.now();
      for (const [shelf, run] of runs) {
        if (performance.now() - t0 > maxMs) { this.queue.push(...run); continue; }
        // The run's slots, on the 4 px grid.
        const x0 = Math.max(0, Math.min(...run.map(j => j.r.x)) - 2) & ~3;
        const x1 = Math.min(PAGE, (Math.max(...run.map(j => j.r.x + j.r.w)) + 2 + 3) & ~3);
        const y0 = shelf.y, h = Math.min(shelf.h, PAGE - y0), w = x1 - x0;
        if (st.canvas.height < h) st.canvas.height = Math.min(PAGE, Math.max(h, st.canvas.height * 2));
        st.setTransform(1, 0, 0, 1, 0, 0);
        st.clearRect(0, 0, w, h);
        for (const j of run) {
          st.save();
          st.beginPath(); st.rect(j.r.x - x0, j.r.y - y0, j.r.w, j.r.h); st.clip();
          st.translate(j.r.x - x0, j.r.y - y0);
          j.draw(st);
          st.restore();
        }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x0, y0, run[0].r.page.layer, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, st.getImageData(0, 0, w, h));
        this.dirty.push(run[0].r.page.layer, x0, y0, w, h);
        this.stats.uploads++; this.stats.uploadPx += w * h;
      }
    }
  }
}
