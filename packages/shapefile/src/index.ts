/**
 * Public API entry point for @map-worker/shapefile. Re-exports only.
 */
export { shapefile, type ShapefileOptions } from "./internal/shapefile.js";
export type {
  FoundRecord,
  ShapefileContract,
  ShapefileData,
  ShapefileLayer,
  ShapefileLayerDetails,
  ShapefileLevel,
  ShapefileRequests,
  ShapefileStatus,
} from "./types.js";
export type { Fetcher, MapProjection, Projections } from "@map-worker/toolkit";
