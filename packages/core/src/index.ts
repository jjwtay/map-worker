/**
 * Public API entry point for @map-worker/core. Re-exports only.
 */
export { MapWorkerError } from "./internal/error.js";
export { MapWorker } from "./internal/map-worker.js";
export type { ImageCacheOptions } from "./internal/cache-config.js";
export type { MapWorkerErrorCode } from "./internal/error.js";
export type {
  AddPluginOptions,
  ClientPlugin,
  MapWorkerEvents,
  MapWorkerOptions,
} from "./internal/map-worker.js";
export type { PluginHandle } from "./internal/plugin-handle.js";
export type { Protocol, ProtocolLink } from "./protocol-types.js";
export type {
  AnyContract,
  AreaInCrs,
  BoundingBox,
  OutdatedArea,
  PluginContract,
  PluginMessage,
  RequestAnswer,
  RequestMessage,
  RequestType,
} from "./types.js";
