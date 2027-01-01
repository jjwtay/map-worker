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
  Scale,
  Size,
} from "./drawing-types.js";
export { paintArea } from "./internal/area-paint.js";
export { areaPainter } from "./internal/area-painter.js";
export { areaSymbol } from "./internal/area-symbol.js";
export { overlaps, pixelBox, union } from "./internal/boxes.js";
export { contextOf, pixelsOf } from "./internal/canvas.js";
export { drawLabel, labelSize } from "./internal/label.js";
export { labelsIn } from "./internal/label-data.js";
export { drawLabels } from "./internal/label-drawing.js";
export { placeLabels } from "./internal/label-layout.js";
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
export { areaLabel, symbolLabel } from "./internal/map-label.js";
export { mapLayer } from "./internal/map-layer.js";
export {
  MapSystems,
  type MapSystemsOptions,
  type ProjectedRequest,
} from "./internal/map-systems.js";
export { NamedLayers } from "./internal/named-layers.js";
export { northOf } from "./internal/north.js";
export { OutdatedAreas } from "./internal/outdated-areas.js";
export { partsAlong, type PartsAlongOptions } from "./internal/parts-along.js";
export { pixelsAlong } from "./internal/pen.js";
export {
  type PreparedShape,
  prepareShape,
  type PrepareShapeOptions,
} from "./internal/prepare-shape.js";
export {
  DRAWABLE_CRSS,
  fromDegrees,
  projectionOf,
  toDegrees,
  WEB_MERCATOR,
} from "./internal/projection.js";
export { projectionFrom } from "./internal/projection-from.js";
export { CLICK_TOLERANCE, drawShapes, shapesAt } from "./internal/renderer.js";
export { Scales } from "./internal/scales.js";
export type { ShapePositions } from "./internal/shape-positions.js";
export { drawSymbol } from "./internal/symbol-image.js";
export { symbolPainter } from "./internal/symbol-painter.js";
export { type RuledDots, SeenArea, SeenDots, visibleShape } from "./internal/visible.js";
export { type DrawingView, resolutionOf, type World } from "./internal/view.js";
export { type GeometrySink, walkWkb } from "./internal/wkb.js";
export { drawWorlds, idsInWorlds, labelsInWorlds, worldsOf } from "./internal/worlds.js";
export type { LabeledSymbol, LabelLayout, LabelRoom, LabelSpots, MapLabel } from "./label-types.js";
export type { LabelSpot } from "@map-worker/core/plugin";
export type { Position, Projection } from "./projection-types.js";
export type {
  DrawnSymbol,
  SymbolMark,
  SymbolPainter,
  SymbolPath,
  SymbolReport,
  SymbolText,
} from "./symbol-types.js";
