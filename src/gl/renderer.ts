// Draws recorded frames with WebGL2: every piece of paper, shadow, solid fill and layer is one
// instanced quad, in order, batched while the texture and blend mode stay the same.

export const OP_NORMAL = 0, OP_ADD = 1, OP_MULTIPLY = 2;
export const MODE_TEX = 0, MODE_SHADOW = 1, MODE_SOLID = 2;

/** Floats per instance: rect 4, matrix 6, uv 4, colour 4, clip 4, mode 1, atlas layer 1 (-1: the batch's own texture). */
const STRIDE = 24;
const NO_CLIP = [-1e7, -1e7, 1e7, 1e7] as const;

interface Batch {
  tex: WebGLTexture | null; op: number; start: number; count: number;
  /** A shadow group marker (count 0): 'start' with the shadow, or 'end'. */
  group?: 'start' | 'end';
  shadow?: { r: number; g: number; b: number; a: number; x: number; y: number; blur: number };
  /** For a group: the device bounds of what it draws (x0, y0, x1, y1), so its passes stay inside them. */
  box?: number[];
}

/** One frame's quads, ready to draw. */
export class Frame {
  data = new Float32Array(STRIDE * 2048);
  n = 0;
  batches: Batch[] = [];
  width = 1;
  height = 1;

  reset(width: number, height: number) { this.n = 0; this.batches.length = 0; this.width = width; this.height = height; this.open = null; }

  /**
   * Everything drawn until groupEnd casts one soft shadow together (as a canvas layer drawn with a
   * shadow does): colour premultiplied, offset and blur in device pixels.
   */
  groupStart(r: number, g: number, b: number, a: number, x: number, y: number, blur: number) {
    this.open = { tex: null, op: -1, start: this.n, count: 0, group: 'start', shadow: { r, g, b, a, x, y, blur }, box: [Infinity, Infinity, -Infinity, -Infinity] };
    this.batches.push(this.open);
  }
  groupEnd() { this.open = null; this.batches.push({ tex: null, op: -1, start: this.n, count: 0, group: 'end' }); }
  private open: Batch | null = null;

  /**
   * Adds a quad: the local rectangle (x0, y0)-(x1, y1) through matrix (a b c d e f) to device pixels,
   * sampling uv (normalised) from `tex`, times colour (premultiplied), clipped to a device rect.
   */
  quad(tex: WebGLTexture | null, layer: number, op: number, mode: number,
    x0: number, y0: number, x1: number, y1: number,
    a: number, b: number, c: number, d: number, e: number, f: number,
    u0: number, v0: number, u1: number, v1: number,
    r: number, g: number, bl: number, al: number,
    clip: ArrayLike<number> | null) {
    const last = this.batches[this.batches.length - 1];
    if (last && !last.group && last.op === op && (tex === null || last.tex === null || last.tex === tex)) {
      if (last.tex === null) last.tex = tex;
      last.count++;
    } else this.batches.push({ tex, op, start: this.n, count: 1 });
    if ((this.n + 1) * STRIDE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    if (this.open) {
      // Grow the open group's device bounds by this quad's corners.
      const B = this.open.box!;
      for (let k = 0; k < 4; k++) {
        const lx = k & 1 ? x1 : x0, ly = k & 2 ? y1 : y0;
        const px = a * lx + c * ly + e, py = b * lx + d * ly + f;
        if (px < B[0]) B[0] = px; if (py < B[1]) B[1] = py; if (px > B[2]) B[2] = px; if (py > B[3]) B[3] = py;
      }
    }
    const D = this.data, o = this.n * STRIDE;
    const cl = clip ?? NO_CLIP;
    D[o] = x0; D[o + 1] = y0; D[o + 2] = x1; D[o + 3] = y1;
    D[o + 4] = a; D[o + 5] = b; D[o + 6] = c; D[o + 7] = d; D[o + 8] = e; D[o + 9] = f;
    D[o + 10] = u0; D[o + 11] = v0; D[o + 12] = u1; D[o + 13] = v1;
    D[o + 14] = r; D[o + 15] = g; D[o + 16] = bl; D[o + 17] = al;
    D[o + 18] = cl[0]; D[o + 19] = cl[1]; D[o + 20] = cl[2]; D[o + 21] = cl[3];
    D[o + 22] = mode; D[o + 23] = layer;
    this.n++;
  }
}

const VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iRect;
layout(location = 2) in vec4 iM;
layout(location = 3) in vec2 iT;
layout(location = 4) in vec4 iUV;
layout(location = 5) in vec4 iColor;
layout(location = 6) in vec4 iClip;
layout(location = 7) in vec2 iMode;
uniform vec2 uView;
out vec2 vUV;
out vec4 vColor;
out vec2 vPos;
flat out vec4 vClip;
flat out float vMode;
flat out float vLayer;
void main() {
  vec2 l = mix(iRect.xy, iRect.zw, aCorner);
  vec2 p = vec2(iM.x * l.x + iM.z * l.y + iT.x, iM.y * l.x + iM.w * l.y + iT.y);
  vPos = p;
  vUV = mix(iUV.xy, iUV.zw, aCorner);
  vColor = iColor;
  vClip = iClip;
  vMode = iMode.x;
  vLayer = iMode.y;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
in vec2 vUV;
in vec4 vColor;
in vec2 vPos;
flat in vec4 vClip;
flat in float vMode;
flat in float vLayer;
uniform sampler2D uTex;
uniform mediump sampler2DArray uAtlas;
out vec4 outColor;
// (The layer is the same for every pixel of a quad, so the branch is uniform within it.)
vec4 tex() { return vLayer >= 0.0 ? texture(uAtlas, vec3(vUV, vLayer)) : texture(uTex, vUV); }
void main() {
  if (vPos.x < vClip.x || vPos.y < vClip.y || vPos.x > vClip.z || vPos.y > vClip.w) discard;
  vec4 c;
  if (vMode < 0.5) {
    // Premultiplied texel, relit per channel (colour holds the lighting times alpha), clamped as
    // canvas colours are.
    c = tex() * vColor;
    c.rgb = min(c.rgb, vec3(c.a));
  } else if (vMode < 1.5) {
    c = vColor * tex().a;
  } else {
    c = vColor;
  }
  outColor = c;
}`;

const FULL_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
out vec2 vUV;
void main() { vUV = aCorner; gl_Position = vec4(aCorner * 2.0 - 1.0, 0.0, 1.0); }`;

/** A separable Gaussian on the alpha channel: 15 taps over +-3 sigma. */
const BLUR_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  float a = 0.0, wsum = 0.0;
  for (int i = -7; i <= 7; i++) {
    float x = float(i) / 7.0 * 3.0;
    float w = exp(-0.5 * x * x);
    a += texture(uTex, vUV + uStep * float(i)).a * w;
    wsum += w;
  }
  outColor = vec4(0.0, 0.0, 0.0, a / wsum);
}`;

/** Lays a blurred silhouette down as a shadow: colour times alpha, offset. */
const SHADOW_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec4 uColor;
uniform vec2 uOffset;
out vec4 outColor;
void main() { outColor = uColor * texture(uTex, vUV - uOffset).a; }`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  return prog;
}

interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
  return s;
}

interface SourceTex { tex: WebGLTexture; ver: number; w: number; h: number; frame: number }

/** Per-canvas version numbers: bump when a canvas drawn as a layer changes (see sourceVersion). */
const versions = new WeakMap<object, number>();
/** Call after redrawing a canvas that is drawn into frames, so its texture is updated. */
export function bumpCanvas(c: object) { versions.set(c, (versions.get(c) ?? 0) + 1); }
/** Declares a canvas that never changes after this call (uploaded once). */
export function staticCanvas(c: object) { versions.set(c, -1); }
/** True for a canvas declared with staticCanvas. */
export function isStatic(c: object) { return versions.get(c) === -1; }

export class GLRenderer {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private inst: WebGLBuffer;
  private uView: WebGLUniformLocation;
  /** The atlas texture array to draw from (set before draw). */
  atlasTex: WebGLTexture | null = null;
  private white: WebGLTexture;
  private sources = new WeakMap<object, SourceTex>();
  private repeats = new WeakMap<object, SourceTex>();
  private blurProg: WebGLProgram;
  private shadowProg: WebGLProgram;
  private fullVao: WebGLVertexArrayObject;
  private targets: Target[] = [];
  frame = 0;
  readonly stats = { draws: 0, quads: 0, sourceUploads: 0 };

  constructor(readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    const prog = program(gl, VS, FS);
    this.prog = prog;
    this.blurProg = program(gl, FULL_VS, BLUR_FS);
    this.shadowProg = program(gl, FULL_VS, SHADOW_FS);
    this.uView = gl.getUniformLocation(prog, 'uView')!;
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uAtlas'), 1);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    for (let i = 1; i <= 7; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.fullVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.fullVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.white = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  }

  /** The texture for a canvas or image, uploaded if it changed (see bumpCanvas); `repeat` tiles it. */
  sourceTexture(src: TexImageSource & { width: number; height: number }, repeat = false): SourceTex {
    const gl = this.gl;
    const ver = versions.get(src);
    const map = repeat ? this.repeats : this.sources;
    let s = map.get(src);
    const stale = !s || s.w !== src.width || s.h !== src.height || (ver === undefined ? s.frame !== this.frame : ver !== -1 && s.ver !== ver);
    if (!s) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      s = { tex, ver: -2, w: 0, h: 0, frame: -1 };
      map.set(src, s);
    }
    if (stale) {
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      s.ver = ver ?? 0; s.w = src.width; s.h = src.height; s.frame = this.frame;
      this.stats.sourceUploads++;
    }
    return s;
  }

  /** Draws a frame onto the canvas (cleared to black first). */
  draw(f: Frame) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!f.n) return;
    gl.useProgram(this.prog);
    gl.uniform2f(this.uView, f.width, f.height);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, f.data.subarray(0, f.n * STRIDE), gl.STREAM_DRAW);
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
    gl.activeTexture(gl.TEXTURE0);
    let op = -1;
    for (let i = 0; i < f.batches.length; i++) {
      const b = f.batches[i];
      if (b.group === 'start') {
        // Draw the group into an offscreen target, blur its alpha, lay it down as the shadow, then
        // carry on drawing the group itself as usual.
        let j = i + 1;
        while (j < f.batches.length && f.batches[j].group !== 'end') j++;
        this.groupShadow(f, i + 1, j, b.shadow!);
        op = -1;
        gl.useProgram(this.prog);
        gl.uniform2f(this.uView, f.width, f.height);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
        continue;
      }
      if (b.group) continue;
      if (b.op !== op) { op = b.op; this.blend(op); }
      this.drawBatch(b);
    }
    this.stats.quads += f.n;
    gl.bindVertexArray(null);
  }

  private blend(op: number) {
    const gl = this.gl;
    if (op === OP_ADD) gl.blendFunc(gl.ONE, gl.ONE);
    else if (op === OP_MULTIPLY) gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** An offscreen target at a fraction of the canvas size (k: 0 and 1, for ping-pong). */
  private target(k: number, w: number, h: number): Target {
    const gl = this.gl;
    let t = this.targets[k];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    t = { fb, tex, w, h };
    this.targets[k] = t;
    return t;
  }

  private groupShadow(f: Frame, from: number, to: number, sh: NonNullable<Batch['shadow']>) {
    const gl = this.gl;
    const W = this.canvas.width, H = this.canvas.height;
    // Half resolution is plenty for a soft shadow (a quarter for very soft ones).
    const k = sh.blur > 24 ? 4 : 2;
    const w = Math.max(1, Math.ceil(W / k)), h = Math.max(1, Math.ceil(H / k));
    const a = this.target(0, w, h), b = this.target(1, w, h);
    // Only the group's own area (and its shadow's spread): a row of the crowd is a thin strip.
    const box = f.batches[from - 1].box!;
    if (!(box[2] > box[0])) return;
    const spread = sh.blur * 1.5 + 2;
    const bx0 = Math.max(0, box[0] - spread), by0 = Math.max(0, box[1] - spread);
    const bx1 = Math.min(W, box[2] + spread + Math.max(0, sh.x)), by1 = Math.min(H, box[3] + spread + Math.max(0, sh.y));
    if (bx1 <= bx0 || by1 <= by0) return;
    // Scissor boxes are in pixels from the bottom left.
    const sc = (k: number, x0: number, y0: number, x1: number, y1: number, hh: number) =>
      gl.scissor(Math.floor(x0 / k), Math.floor((hh * k - y1) / k), Math.ceil((x1 - x0) / k) + 2, Math.ceil((y1 - y0) / k) + 2);
    gl.enable(gl.SCISSOR_TEST);
    // Clear both targets over a wider box than is drawn and blurred: the blur reads beyond it.
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    sc(k, Math.max(0, bx0 - spread), Math.max(0, by0 - spread), Math.min(W, bx1 + spread), Math.min(H, by1 + spread), h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.clear(gl.COLOR_BUFFER_BIT);
    sc(k, bx0, by0, bx1, by1, h);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = from; i < to; i++) if (!f.batches[i].group) this.drawBatch(f.batches[i]);
    // Blur: sigma = blur / 2 device pixels, so 3 sigma across 7 taps each side.
    const sigma = Math.max(0.5, sh.blur / 2 / k);
    const step = (3 * sigma) / 7;
    gl.useProgram(this.blurProg);
    gl.bindVertexArray(this.fullVao);
    gl.disable(gl.BLEND);
    const uStep = gl.getUniformLocation(this.blurProg, 'uStep');
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform2f(uStep, step / w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(uStep, 0, step / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Lay it down on the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    sc(1, bx0, by0, bx1, by1, H);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.shadowProg);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform4f(gl.getUniformLocation(this.shadowProg, 'uColor'), sh.r, sh.g, sh.b, sh.a);
    // (Texture v runs up the canvas.)
    gl.uniform2f(gl.getUniformLocation(this.shadowProg, 'uOffset'), sh.x / W, -sh.y / H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
  }

  private drawBatch(b: Batch) {
    const gl = this.gl;
    const B = STRIDE * 4;
    {
      const o = b.start * B;
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, B, o);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, B, o + 16);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, B, o + 32);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, B, o + 40);
      gl.vertexAttribPointer(5, 4, gl.FLOAT, false, B, o + 56);
      gl.vertexAttribPointer(6, 4, gl.FLOAT, false, B, o + 72);
      gl.vertexAttribPointer(7, 2, gl.FLOAT, false, B, o + 88);
      gl.bindTexture(gl.TEXTURE_2D, b.tex ?? this.white);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);
      this.stats.draws++;
    }
  }
}
