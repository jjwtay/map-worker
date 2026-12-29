/**
 * Public API entry point for @map-worker/shapefile. Re-exports only.
 */
export { shapefile, type ShapefileOptions } from "./internal/shapefile.js";
export type {
  FoundRecord,
  ShapefileContract,
  ShapefileData,
  ShapefileFetcher,
  ShapefileLayer,
  ShapefileLayerDetails,
  ShapefileLevel,
  ShapefileRequests,
  ShapefileStatus,
} from "./types.js";
