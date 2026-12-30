import type { MapLayer } from "@map-worker/core/plugin";

import { DRAWABLE_CRSS } from "./projection.js";

/**
 * What `layers()` of a plugin gives for a layer that this package draws, and that has something to
 * click on.
 *
 * @param layer - Its name and title, and what else there is to say of it, such as its styles. Without
 * `crs`, it has the systems that are built in. `names` of `MapSystems` has those of the application too.
 */
export function mapLayer(
  layer: Omit<MapLayer, "crs" | "queryable"> & Partial<Pick<MapLayer, "crs">>,
): MapLayer {
  return { crs: DRAWABLE_CRSS, ...layer, queryable: true };
}
