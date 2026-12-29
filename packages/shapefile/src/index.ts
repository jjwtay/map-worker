/**
 * Public API entry point for @map-worker/shapefile. Re-exports only.
 */
export { shapefile, type ShapefileOptions } from "./internal/shapefile.js";
export type {
  FoundRecord,
  ShapefileContract,
  ShapefileConversion,
  ShapefileData,
  ShapefileLayer,
  ShapefileLayerDetails,
  ShapefileLevel,
  ShapefileProjector,
  ShapefileRequests,
  ShapefileStatus,
} from "./types.js";
export type { Fetcher } from "@map-worker/toolkit";
