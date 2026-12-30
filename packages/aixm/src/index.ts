/**
 * Public API entry point for @map-worker/aixm. Re-exports only.
 */
export { aixm, type AixmOptions } from "./internal/aixm.js";
export type {
  AixmContract,
  AixmFile,
  AixmFileStatus,
  AixmLayer,
  AixmStatus,
  ChartColors,
} from "./types.js";
export type { Fetcher, FileStatus, MapProjection, Projections } from "@map-worker/toolkit";
