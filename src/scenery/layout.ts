/**
 * Scene geometry. Positions are fractions of the canvas; sizes scale with S, the design scale
 * (1 at 1920x1080, and limited by whichever of width or height is tighter).
 */
export interface Layout {
  w: number; h: number;
  /** Design scale: pixels per 1080p design pixel. */
  S: number;
  cx: number;
  /** Bottom of the sky bands (hills cover from here down). */
  horizonY: number;
  farY: number; far2Y: number; midY: number;
  /** Top edge of the festival field. */
  fieldY: number;
  /** Ground line for festival-site objects either side of the stage. */
  siteY: number;
  stageHalfW: number;
  deckTopY: number; deckFrontY: number;
  roofBottomY: number; roofPeakY: number; trussY: number;
}

export function layout(w: number, h: number): Layout {
  const S = Math.min(w / 1920, h / 1080);
  const deckTopY = h * 0.605;
  const roofBottomY = deckTopY - 360 * S;
  return {
    w, h, S, cx: w / 2,
    horizonY: h * 0.6,
    farY: h * 0.5, far2Y: h * 0.55, midY: h * 0.595,
    fieldY: h * 0.63,
    siteY: h * 0.665,
    stageHalfW: 450 * S,
    deckTopY, deckFrontY: deckTopY + 85 * S,
    roofBottomY, roofPeakY: roofBottomY - 95 * S, trussY: roofBottomY + 24 * S,
  };
}

export interface StageSpot {
  /** Centre x of the performer spot. */
  x: number;
  /** Feet y (top surface of the stage deck). */
  y: number;
  /** Design scale at the spot (multiply 1080p-sized artwork by this). */
  scale: number;
  /** Suggested performer height in pixels (feet to top of head). */
  height: number;
}

/** Where the singer stands. */
export function stageSpot(w: number, h: number): StageSpot {
  const L = layout(w, h);
  return { x: L.cx, y: L.deckTopY + 3 * L.S, scale: L.S, height: 270 * L.S };
}

export interface CrowdArea {
  left: number; right: number;
  /** Feet y of the back row (just in front of the stage deck). */
  top: number;
  /** Feet y of the front row (below the bottom edge, so front figures are cropped). */
  bottom: number;
  /** Perspective scale for a figure whose feet are at y (design scale; a 270-design-px figure is about adult height). */
  scaleAt(y: number): number;
}

/** The region between the stage and the foreground where crowd and crabs go. */
export function crowdArea(w: number, h: number): CrowdArea {
  const L = layout(w, h);
  const top = L.deckFrontY + 22 * L.S;
  const bottom = h + 60 * L.S;
  return {
    left: 0, right: w, top, bottom,
    scaleAt: (y: number) => {
      const t = Math.max(0, Math.min(1.2, (y - top) / (bottom - top)));
      return L.S * (0.62 + 0.78 * t);
    },
  };
}
