/**
 * Public API entry point for @map-worker/features. Re-exports only.
 */
export { features, type FeaturesOptions } from "./internal/features.js";
export type {
  FeatureData,
  FeatureLayer,
  FeaturesContract,
  FeatureStyle,
  FoundFeature,
} from "./types.js";
