import type { MapLayer } from "@map-worker/core/plugin";

import { DRAWABLE_CRSS } from "./projection.js";

/**
 * What `layers()` of a plugin gives for a layer that this package draws, and that has something to
 * click on.
 *
 * @param layer - Its name and title, and what else there is to say of it, such as its styles.
 */
export function mapLayer(layer: Omit<MapLayer, "crs" | "queryable">): MapLayer {
  return { ...layer, crs: DRAWABLE_CRSS, queryable: true };
}
