/**
 * Public API entry point for @map-worker/wms. Re-exports only.
 */
export { wms } from "./internal/wms.js";
export type { WmsClient, WmsEvents, WmsLayers } from "./internal/client.js";
export type { WmsOptions } from "./internal/wms.js";
export type {
  AddLayersOptions,
  FeatureInfoResult,
  GetFeatureInfoOptions,
  GetLegendGraphicOptions,
  GetMapOptions,
  LabelsResult,
  LegendEntries,
  LegendImage,
  MapResult,
  WmsLayerDetails,
} from "./types.js";
export type {
  FeatureInfoAnswer,
  LabelSpot,
  LayerLabel,
  LegendPart,
  PlacedLabel,
} from "@map-worker/core/protocol";
