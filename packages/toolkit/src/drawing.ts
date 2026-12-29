/**
 * Entry point for drawing shapes, for layer plugins of your own. Re-exports only.
 */
export type {
  AreaPaths,
  AreaReport,
  AreaStyle,
  LabelPlace,
  Painter,
  Pixel,
  Position,
  Scale,
  Size,
} from "./drawing-types.js";
export { paintArea } from "./internal/area-paint.js";
export { areaPainter } from "./internal/area-painter.js";
export { areaSymbol } from "./internal/area-symbol.js";
export { overlaps, pixelBox, union } from "./internal/boxes.js";
export { contextOf, pixelsOf } from "./internal/canvas.js";
export { drawLabel, labelSize } from "./internal/label.js";
export { labelPlace } from "./internal/label-place.js";
export {
  checkRules,
  farthest,
  LayerStyle,
  LayerStyles,
  type ScaleStyle,
  type TitledLook,
} from "./internal/layer-style.js";
export { legendEntries, type SymbolKind } from "./internal/legend.js";
export { type Look, lookOf, reachOf } from "./internal/look.js";
export { mapLayer } from "./internal/map-layer.js";
export { NamedLayers } from "./internal/named-layers.js";
export {
  type PreparedShape,
  prepareShape,
  type PrepareShapeOptions,
} from "./internal/prepare-shape.js";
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
export { Scales } from "./internal/scales.js";
export type { ShapePositions } from "./internal/shape-positions.js";
export { drawSymbol } from "./internal/symbol-image.js";
export { symbolPainter } from "./internal/symbol-painter.js";
export { type RuledDots, SeenArea, SeenDots, visibleWkb } from "./internal/visible.js";
export { type GeometrySink, walkWkb } from "./internal/wkb.js";
export type {
  DrawnSymbol,
  SymbolMark,
  SymbolPainter,
  SymbolPath,
  SymbolReport,
  SymbolText,
} from "./symbol-types.js";
