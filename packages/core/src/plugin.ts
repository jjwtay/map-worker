/**
 * Entry point for the layer plugins and image caches of @map-worker/core. Re-exports only.
 */
export { MapWorkerError } from "./internal/error.js";
export { yieldToMessages } from "./internal/yield.js";
export type { CachedImage, ImageCache, ImageCacheFactory } from "./cache-types.js";
export type {
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeatureField,
  FeatureFilter,
  FeatureGeometry,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  FeatureSource,
  FeatureValue,
  MapFeature,
} from "./feature-types.js";
export type { MapWorkerErrorCode } from "./internal/error.js";
export type { LabelSpot, PlacedLabel } from "./label-types.js";
export type {
  InfoRequest,
  LabelRequest,
  LayerPlugin,
  LegendEntry,
  LegendRequest,
  PluginFactory,
  PluginHost,
  PluginImage,
  RenderRequest,
} from "./plugin-types.js";
export type {
  AnyContract,
  AreaInCrs,
  BoundingBox,
  DimensionInterval,
  DimensionValue,
  DimensionValues,
  InfoContent,
  InfoFormat,
  InnerLayer,
  MapLayer,
  MapStyle,
  OutdatedArea,
  PluginContract,
  PluginMessage,
  RequestAnswer,
  RequestMessage,
  RequestType,
} from "./types.js";
