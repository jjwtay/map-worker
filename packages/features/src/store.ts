/**
 * Entry point for the store of features, for layer plugins of your own. Re-exports only.
 */
export { MemoryStore } from "./internal/memory-store.js";
export type {
  ChangedArea,
  FeatureStore,
  Shape,
  StoreEditAnswer,
  StoreLayer,
} from "./store-types.js";
