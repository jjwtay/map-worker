/**
 * Public API entry point for @map-worker/shapefile. Re-exports only.
 */
export { shapefile, type ShapefileOptions } from "./internal/shapefile.js";
export type {
  ShapefileContract,
  ShapefileFetcher,
  ShapefileLayer,
  ShapefileStatus,
} from "./types.js";
