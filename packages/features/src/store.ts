/**
 * Entry point for the store of features, for layer plugins of your own. Re-exports only.
 */
export { PROPERTY_FILTERS, propertyTest } from "./internal/filter.js";
export { MemoryStore } from "./internal/memory-store.js";
export type {
  ChangedArea,
  FeatureStore,
  Shape,
  StoreEditAnswer,
  StoreLayer,
} from "./store-types.js";
