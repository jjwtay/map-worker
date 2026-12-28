/**
 * Entry point for drawing shapes, for layer plugins of your own. Re-exports only.
 */
export { type Look, lookOf, reachOf } from "./internal/look.js";
export {
  DRAWABLE_CRSS,
  fromDegrees,
  type Projection,
  projectionOf,
  toDegrees,
  WEB_MERCATOR,
} from "./internal/projection.js";
export {
  CLICK_TOLERANCE,
  type DrawingView,
  drawShapes,
  resolutionOf,
  shapesAt,
} from "./internal/renderer.js";
export { type GeometrySink, walkWkb } from "./internal/wkb.js";
