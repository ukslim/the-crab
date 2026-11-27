/** Which scenery layers to draw. Missing keys default to true. */
export interface LayerFlags {
  sky: boolean;        // paper sky bands, sun, moon, stars
  clouds: boolean;     // drifting paper clouds
  hills: boolean;      // far hills, mid hills with trees, the festival field
  site: boolean;       // Ferris wheel, tents, marquee, helter-skelter, flags, stalls, festoons
  stage: boolean;      // main stage, towers, canopy, speakers
  lights: boolean;     // sky searchlights (backdrop) plus the lights overlay (spots, lasers, disco ball)
  foreground: boolean; // grass strip, flowers, bunting, vignette
  grain: boolean;      // paper grain texture
}

export const ALL_LAYERS: LayerFlags = {
  sky: true, clouds: true, hills: true, site: true, stage: true, lights: true, foreground: true, grain: true,
};

/**
 * Everything the scenery needs to know. All scenery draw functions are functions of these values.
 * Visuals are stepped: `time` is quantised to `fps` (default 10) before use, and per-piece jitter is
 * seeded from the stepped frame number, so the same params always give the same picture.
 */
export interface SceneParams {
  /** 1 = full day, 0 = night. Continuous: golden hour around 0.66, dusk around 0.33. */
  dayness: number;
  /** 0..1, how hard the lights go (laser count, spot strength, sweep speed). */
  energy: number;
  /** 0..1, 1 on the beat decaying to 0. */
  beatPulse: number;
  /** Seconds on the audio clock. */
  time: number;
  /** Optional beat count (fractional), used to change light colours/patterns on beats and bars. Defaults to time at 125 BPM. */
  beat?: number;
  /** Seed for wobbly edges and jitter. Default 1. */
  seed?: number;
  /** Stop-motion frame rate. Default 10. */
  fps?: number;
  /** Per-frame paper jitter. Default true. */
  jitter?: boolean;
  /** Show or hide individual layers. */
  layers?: Partial<LayerFlags>;
  /**
   * Camera. When set, the scene is rendered straight into an outW x outH device-pixel image with
   * screen = world * scale + (tx, ty) (x mirrored first when flip is set), and blitted with an
   * identity transform. Lets the video zoom in without allocating huge offscreen canvases.
   */
  view?: SceneView;
  /** Opacity of the lights overlay (spots, lasers, disco ball), e.g. to calm it in close-ups. Default 1. */
  lightsAlpha?: number;
}

export interface SceneView {
  scale: number;
  tx: number;
  ty: number;
  outW: number;
  outH: number;
  /** Mirror horizontally (screen x = -world x * scale + tx). */
  flip?: boolean;
}

export const DEFAULT_FPS = 10;
