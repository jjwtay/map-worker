/**
 * Public API entry point for @map-worker/kml. Re-exports only.
 */
export { kml, type KmlOptions } from "./internal/kml.js";
export type {
  KmlContract,
  KmlFetcher,
  KmlFile,
  KmlNode,
  KmlNodeRef,
  KmlNodes,
  KmlPlace,
  KmlStatus,
} from "./types.js";
