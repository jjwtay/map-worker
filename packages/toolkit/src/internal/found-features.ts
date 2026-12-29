import type { FoundFeatures } from "../click-types.js";
import type { FeatureStore } from "../store-types.js";

/**
 * The answer to a click: the features with some ids, as GeoJSON.
 *
 * @param store - Where they are.
 * @param found - The layer and the ids, the topmost first. The features are in the same order.
 * @param signal - Stops it.
 * @returns `undefined` when there are no ids, as a layer plugin says that there is nothing.
 */
export async function foundFeatures(
  store: Pick<FeatureStore, "query">,
  {
    layer,
    ids,
    geometry = true,
  }: {
    readonly layer: string;
    readonly ids: readonly string[];
    /** @defaultValue `true`. Without them, each `geometry` is `null`. */
    readonly geometry?: boolean;
  },
  signal: AbortSignal,
): Promise<FoundFeatures | undefined> {
  if (ids.length === 0) {
    return undefined;
  }
  const { features } = await store.query({ layer, ids, limit: ids.length, geometry }, signal);
  return {
    type: "FeatureCollection",
    features: features
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((feature) => ({ type: "Feature", ...feature })),
  };
}
