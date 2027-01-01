/**
 * Entry point for the protocols of @map-worker/core. It can change until WMS, XYZ and WMTS work
 * with it. Re-exports only.
 */
export { checkDrawOptions, checkInfoOptions } from "./internal/check-options.js";
export { errorFromData, MapWorkerError } from "./internal/error.js";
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
  FeatureValue,
  MapFeature,
} from "./feature-types.js";
export type { ErrorData, MapWorkerErrorCode } from "./internal/error.js";
export type { PluginHandle } from "./internal/plugin-handle.js";
export type { LabelSpot, LayerLabel, PlacedLabel } from "./label-types.js";
export type { LegendRequest } from "./plugin-types.js";
export type {
  AddedLayers,
  DrawAnswer,
  InfoAnswer,
  InfoJob,
  LabelAnswer,
  LegendAnswer,
  LegendPart,
  LinkEvents,
  OfferedLayers,
  Protocol,
  ProtocolLink,
  RequestContext,
  RequestLimits,
  ServerHost,
  ServerPlugin,
} from "./protocol-types.js";
export type {
  AnyContract,
  AreaInCrs,
  BoundingBox,
  DimensionInterval,
  DimensionValue,
  DimensionValues,
  DrawOptions,
  FeatureInfoAnswer,
  InfoContent,
  InfoFormat,
  InfoOptions,
  InnerLayer,
  MapLayer,
  MapStyle,
  OnLayerError,
  OutdatedArea,
  PluginContract,
} from "./types.js";
