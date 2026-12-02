// The link between puppet lighting and the WebGL recording context, kept free of GL code so the
// drawing modules can import it cheaply.
//
// Puppets light their colours with makeLight (singer/paper.ts). Drawn into the recording context,
// a lit colour comes back as the unlit colour tagged with an id for the lighting: the piece is
// drawn into the texture atlas unlit (so it is the same piece whatever the light), and the GPU
// applies the lighting, which is a per-channel multiply. Colours tagged emissive (a phone screen,
// a glow stick) are never relit.

/** Present on a recording context: returns the id for a lighting in this frame. */
export const RECORDER = Symbol.for('crab.glRecorder');

export interface LightSink {
  lightId(light: object | undefined): number;
}

/** The recorder behind a context, if it is a WebGL recording context. */
export function recorderOf(ctx: unknown): LightSink | null {
  return (ctx as { [RECORDER]?: LightSink } | undefined)?.[RECORDER] ?? null;
}

/** Separates a colour from its lighting tag: `css§id` (lit) or `css§E` (emissive). */
export const TAG = '§';
