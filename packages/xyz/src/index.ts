/**
 * Public API entry point for @map-worker/xyz. Re-exports only.
 */
export { xyz } from "./internal/xyz.js";
export type { XyzClient, XyzEvents } from "./internal/client.js";
export type { XyzOptions } from "./internal/xyz.js";
export type { GetTileOptions, LayersTileOptions, OneLayerTileOptions, XyzLayers } from "./types.js";
