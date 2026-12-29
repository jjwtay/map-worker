/**
 * Public API entry point for @map-worker/features. Re-exports only.
 */
export { deleteSavedFeatures } from "./internal/delete-saved-features.js";
export { features, type FeaturesOptions } from "./internal/features.js";
export type {
  FeatureData,
  FeatureLayer,
  FeatureRule,
  FeaturesContract,
  FeatureStyle,
  NamedStyle,
  FoundFeature,
} from "./types.js";
