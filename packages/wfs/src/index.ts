/**
 * Public API entry point for @map-worker/wfs. Re-exports only.
 */
export { wfs } from "./internal/wfs.js";
export type { WfsClient, WfsEvents } from "./internal/client.js";
export type { WfsOptions } from "./internal/wfs.js";
export type {
  FeatureCollection,
  FeatureType,
  GetFeatureOptions,
  SelectOptions,
  WfsFeature,
  WfsLayers,
} from "./types.js";
