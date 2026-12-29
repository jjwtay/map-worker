import type { FeatureSource } from "@map-worker/core/plugin";

/**
 * The `features` of a layer plugin whose features can only be read.
 *
 * @param storeOf - Gives the store of a layer, and throws when there is no such layer.
 */
export function readableFeatures(
  storeOf: (layer: string) => Pick<FeatureSource, "describe" | "query" | "count">,
): FeatureSource {
  return {
    describe: (layer) => storeOf(layer).describe(layer),
    query: async (query, signal) => storeOf(query.layer).query(query, signal),
    count: async (selection, signal) => storeOf(selection.layer).count(selection, signal),
  };
}
