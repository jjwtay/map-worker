/**
 * Public API entry point for @map-worker/wfs. Re-exports only.
 */
export { wfs } from "./internal/wfs.js";
export type { WfsClient, WfsEvents } from "./internal/client.js";
export type { WfsOptions } from "./internal/wfs.js";
export type {
  DeleteFeature,
  FeatureCollection,
  FeatureType,
  GetFeatureOptions,
  InsertFeature,
  SelectOptions,
  TransactionOptions,
  TransactionResult,
  UpdateFeature,
  WfsFeature,
  WfsLayers,
} from "./types.js";
