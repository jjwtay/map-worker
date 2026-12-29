/**
 * Public API entry point for @map-worker/aixm. Re-exports only.
 */
export { aixm, type AixmOptions } from "./internal/aixm.js";
export type {
  AixmContract,
  AixmFetcher,
  AixmFile,
  AixmFileStatus,
  AixmLayer,
  AixmStatus,
  ChartColors,
} from "./types.js";
