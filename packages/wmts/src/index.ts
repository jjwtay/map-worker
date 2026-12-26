/**
 * Public API entry point for @map-worker/wmts. Re-exports only.
 */
export { wmts } from "./internal/wmts.js";
export type { WmtsClient, WmtsEvents, WmtsLayers } from "./internal/client.js";
export type { WmtsOptions } from "./internal/wmts.js";
export type {
  AddLayersOptions,
  GetCapabilitiesOptions,
  GetFeatureInfoOptions,
  GetTileOptions,
  LayersTileOptions,
  OneLayerTileOptions,
  WmtsLayerDetails,
} from "./types.js";
export type { FeatureInfoAnswer } from "@map-worker/core/protocol";
