/**
 * Entry point for the stores of features, for layer plugins of your own. Re-exports only.
 */
export { deleteSavedStore } from "./internal/delete-saved-store.js";
export { fieldsOf } from "./internal/fields-of.js";
export { PROPERTY_FILTERS, propertyTest } from "./internal/filter.js";
export { foundFeatures } from "./internal/found-features.js";
export { MemoryStore } from "./internal/memory-store.js";
export { readableFeatures } from "./internal/readable-features.js";
export { SavedStore } from "./internal/saved-store.js";
export type {
  ChangedArea,
  FeatureStore,
  SavedStoreLayer,
  Shape,
  StoreEditAnswer,
  StoreLayer,
} from "./store-types.js";
