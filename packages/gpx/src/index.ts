/**
 * Public API entry point for @map-worker/gpx. Re-exports only.
 */
export { gpx, type GpxOptions } from "./internal/gpx.js";
export type {
  GpxContract,
  GpxFetcher,
  GpxFile,
  GpxFileStatus,
  GpxLayer,
  GpxProfile,
  GpxStatus,
} from "./types.js";
