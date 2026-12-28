/**
 * Public API entry point for @map-worker/avwx. Re-exports only.
 */
export { avwx, type AvwxOptions } from "./internal/avwx.js";
export type {
  AvwxAreaLayer,
  AvwxContract,
  AvwxFetcher,
  AvwxLayer,
  AvwxLayerNames,
  AvwxMetarLayer,
  AvwxPirepLayer,
  AvwxProduct,
  AvwxStatus,
  AvwxWorkerOptions,
} from "./types.js";
